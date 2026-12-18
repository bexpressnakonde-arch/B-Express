import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import nodemailer from 'nodemailer';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const SOLE_ADMIN_EMAIL = 'bexpressnakonde@gmail.com';

interface FirebaseAppletConfig {
  apiKey?: string;
  projectId?: string;
}

function loadFirebaseApiKey(): string {
  try {
    const configPath = path.join(__dirname, 'firebase-applet-config.json');
    const raw = fs.readFileSync(configPath, 'utf8');
    const parsed = JSON.parse(raw) as FirebaseAppletConfig;
    return typeof parsed.apiKey === 'string' ? parsed.apiKey : '';
  } catch {
    return '';
  }
}

const FIREBASE_API_KEY = loadFirebaseApiKey();

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

async function verifyFirebaseBearerToken(authHeader: string | undefined): Promise<{ uid: string; email: string } | null> {
  if (!authHeader || !authHeader.startsWith('Bearer ') || !FIREBASE_API_KEY) {
    return null;
  }
  const idToken = authHeader.slice(7).trim();
  if (!idToken || idToken.length > 4096) {
    return null;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);
  try {
    const res = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(FIREBASE_API_KEY)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
        signal: controller.signal,
      }
    );
    if (!res.ok) return null;
    const data = (await res.json()) as {
      users?: Array<{ localId?: string; email?: string; emailVerified?: boolean }>;
    };
    const user = data.users?.[0];
    if (!user || !user.localId || !user.email || user.emailVerified !== true) {
      return null;
    }
    return { uid: user.localId, email: user.email };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

interface AdminSubEmailPayload {
  subscriptionId: string;
  driverName: string;
  driverPhone: string;
  vehicleType: 'car' | 'motorcycle' | 'truck';
  planType: 'weekly' | 'monthly';
  paymentMode: 'cash' | 'momo' | 'bank';
  amountZmw: number;
  adminCode: string;
  paymentNote: string;
}

function parseAndValidatePayload(body: unknown): AdminSubEmailPayload | null {
  if (!body || typeof body !== 'object') return null;
  const raw = body as Record<string, unknown>;

  const subscriptionId = typeof raw.subscriptionId === 'string' ? raw.subscriptionId.trim() : '';
  const driverName = typeof raw.driverName === 'string' ? raw.driverName.trim() : '';
  const driverPhone = typeof raw.driverPhone === 'string' ? raw.driverPhone.trim() : '';
  const vehicleType =
    raw.vehicleType === 'truck'
      ? 'truck'
      : raw.vehicleType === 'motorcycle'
        ? 'motorcycle'
        : raw.vehicleType === 'car'
          ? 'car'
          : null;
  const planType = raw.planType === 'monthly' ? 'monthly' : raw.planType === 'weekly' ? 'weekly' : null;
  const paymentMode =
    raw.paymentMode === 'cash' || raw.paymentMode === 'momo' || raw.paymentMode === 'bank'
      ? raw.paymentMode
      : null;
  const amountZmw = typeof raw.amountZmw === 'number' ? raw.amountZmw : Number(raw.amountZmw);
  const adminCode = typeof raw.adminCode === 'string' ? raw.adminCode.trim().toUpperCase() : '';
  const paymentNote = typeof raw.paymentNote === 'string' ? raw.paymentNote.trim().slice(0, 120) : '';

  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(subscriptionId)) return null;
  if (driverName.length < 1 || driverName.length > 100) return null;
  if (driverPhone.length > 32) return null;
  if (!vehicleType || !planType || !paymentMode) return null;
  if (!Number.isFinite(amountZmw) || amountZmw <= 0 || amountZmw > 10000) return null;
  if (!/^[A-Z0-9_-]{4,32}$/.test(adminCode)) return null;

  return {
    subscriptionId,
    driverName,
    driverPhone,
    vehicleType,
    planType,
    paymentMode,
    amountZmw: Math.round(amountZmw),
    adminCode,
    paymentNote,
  };
}

function formatPaymentModeLabel(mode: 'cash' | 'momo' | 'bank'): string {
  if (mode === 'momo') return 'Mobile Money (MTN / Airtel MoMo)';
  if (mode === 'bank') return 'Bank Transfer';
  return 'Cash (Nakonde Desk)';
}

async function dispatchAdminEmail(payload: AdminSubEmailPayload): Promise<{
  sentViaEmail: boolean;
  provider: 'resend' | 'smtp' | 'none';
  message: string;
}> {
  const planLabel = payload.planType === 'monthly' ? 'Monthly (30 Days)' : 'Weekly (7 Days)';
  const vehLabel =
    payload.vehicleType === 'truck'
      ? 'Ride Truck'
      : payload.vehicleType === 'motorcycle'
        ? 'Motorbike'
        : 'Car';
  const modeLabel = formatPaymentModeLabel(payload.paymentMode);

  const subject = `B-Express Admin Subscription Code: ${payload.adminCode} (${payload.driverName})`;
  const textBody = [
    'B-Express Nakonde — Admin Subscription Verification Code',
    '--------------------------------------------------------',
    `Admin Verification Code: ${payload.adminCode}`,
    `Driver: ${payload.driverName}`,
    `Phone: ${payload.driverPhone || 'N/A'}`,
    `Vehicle: ${vehLabel}`,
    `Plan: ${planLabel}`,
    `Payment Mode: ${modeLabel}`,
    `Amount: K${payload.amountZmw}`,
    `Reference / Note: ${payload.paymentNote || 'N/A'}`,
    `Request ID: ${payload.subscriptionId}`,
    '',
    `Enter ${payload.adminCode} on the B-Express Admin Subscriptions page to verify payment mode and generate the single-use Driver Subscription Code.`,
  ].join('\n');

  const htmlBody = `
    <div style="font-family: Arial, sans-serif; max-width: 560px; margin: 0 auto; border: 1px solid #bfdbfe; border-radius: 16px; overflow: hidden;">
      <div style="background: #1d4ed8; color: #ffffff; padding: 20px 24px;">
        <h2 style="margin: 0; font-size: 18px;">B-Express Nakonde · Admin Verification Code</h2>
        <p style="margin: 6px 0 0; font-size: 13px; color: #dbeafe;">Sole Admin Recipient: ${escapeHtml(SOLE_ADMIN_EMAIL)}</p>
      </div>
      <div style="padding: 24px; background: #ffffff; color: #0f172a;">
        <p style="margin: 0 0 12px; font-size: 14px;">Enter this automatic code into the <strong>Admin Subscriptions</strong> verification box to generate the single-use Driver Subscription Code:</p>
        <div style="background: #eff6ff; border: 2px solid #1d4ed8; border-radius: 12px; padding: 14px; text-align: center; margin-bottom: 18px;">
          <span style="font-family: monospace; font-size: 26px; font-weight: bold; letter-spacing: 3px; color: #1e3a8a;">${escapeHtml(payload.adminCode)}</span>
        </div>
        <table style="width: 100%; border-collapse: collapse; font-size: 13px;">
          <tr><td style="padding: 6px 0; color: #475569;">Driver</td><td style="padding: 6px 0; font-weight: bold;">${escapeHtml(payload.driverName)}</td></tr>
          <tr><td style="padding: 6px 0; color: #475569;">Phone</td><td style="padding: 6px 0;">${escapeHtml(payload.driverPhone || 'N/A')}</td></tr>
          <tr><td style="padding: 6px 0; color: #475569;">Vehicle &amp; Plan</td><td style="padding: 6px 0;">${escapeHtml(vehLabel)} · ${escapeHtml(planLabel)}</td></tr>
          <tr><td style="padding: 6px 0; color: #475569;">Payment Mode</td><td style="padding: 6px 0; font-weight: bold; color: #1d4ed8;">${escapeHtml(modeLabel)}</td></tr>
          <tr><td style="padding: 6px 0; color: #475569;">Amount</td><td style="padding: 6px 0; font-weight: bold;">K${payload.amountZmw}</td></tr>
          <tr><td style="padding: 6px 0; color: #475569;">Reference Note</td><td style="padding: 6px 0;">${escapeHtml(payload.paymentNote || 'N/A')}</td></tr>
        </table>
      </div>
    </div>
  `;

  const resendApiKey = (process.env.RESEND_API_KEY || '').trim();
  const emailFrom = (process.env.EMAIL_FROM || '').trim();
  if (resendApiKey) {
    try {
      const resp = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendApiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: emailFrom || 'B-Express Nakonde <onboarding@resend.dev>',
          to: [SOLE_ADMIN_EMAIL],
          subject,
          text: textBody,
          html: htmlBody,
        }),
      });
      if (resp.ok) {
        return {
          sentViaEmail: true,
          provider: 'resend',
          message: `Subscription code sent to ${SOLE_ADMIN_EMAIL}.`,
        };
      }
      return {
        sentViaEmail: false,
        provider: 'resend',
        message: 'Email provider rejected dispatch; code saved securely for Admin verification.',
      };
    } catch {
      return {
        sentViaEmail: false,
        provider: 'resend',
        message: 'Network error reaching email provider; code saved securely for Admin verification.',
      };
    }
  }

  const smtpUser = (process.env.SMTP_USER || '').trim();
  const smtpPass = (process.env.SMTP_PASS || '').trim();
  const smtpHost = (process.env.SMTP_HOST || '').trim() || (smtpUser.endsWith('@gmail.com') ? 'smtp.gmail.com' : '');
  const smtpPort = Number(process.env.SMTP_PORT || 465);

  if (smtpHost && smtpUser && smtpPass) {
    try {
      const transporter = nodemailer.createTransport({
        host: smtpHost,
        port: smtpPort,
        secure: smtpPort === 465,
        auth: {
          user: smtpUser,
          pass: smtpPass,
        },
      });
      await transporter.sendMail({
        from: emailFrom || `B-Express Nakonde <${smtpUser}>`,
        to: SOLE_ADMIN_EMAIL,
        subject,
        text: textBody,
        html: htmlBody,
      });
      return {
        sentViaEmail: true,
        provider: 'smtp',
        message: `Subscription code sent via SMTP to ${SOLE_ADMIN_EMAIL}.`,
      };
    } catch {
      return {
        sentViaEmail: false,
        provider: 'smtp',
        message: 'SMTP delivery failed; code saved securely for Admin verification.',
      };
    }
  }

  return {
    sentViaEmail: false,
    provider: 'none',
    message: `No SMTP or Resend secret configured; code saved securely for Admin (${SOLE_ADMIN_EMAIL}).`,
  };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '16kb' }));

  // Allow free embedding inside third-party windows, iframes, and converted mobile WebView apps
  app.use((_req: Request, res: Response, next) => {
    res.removeHeader('X-Frame-Options');
    res.setHeader('Content-Security-Policy', 'frame-ancestors *');
    res.setHeader(
      'Permissions-Policy',
      'geolocation=*, camera=*, microphone=*, clipboard-write=*, web-share=*'
    );
    next();
  });

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true, adminEmail: SOLE_ADMIN_EMAIL });
  });

  app.post('/api/send-admin-subscription-code', async (req: Request, res: Response) => {
    const caller = await verifyFirebaseBearerToken(req.headers.authorization);
    if (!caller) {
      res.status(401).json({ ok: false, error: 'Verified sign-in required.' });
      return;
    }

    const payload = parseAndValidatePayload(req.body);
    if (!payload) {
      res.status(400).json({ ok: false, error: 'Invalid subscription email payload.' });
      return;
    }

    const result = await dispatchAdminEmail(payload);
    res.json({
      ok: true,
      recipient: SOLE_ADMIN_EMAIL,
      sentViaEmail: result.sentViaEmail,
      provider: result.provider,
      message: result.message,
    });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.join(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (req: Request, res: Response, next) => {
      if (req.path.startsWith('/api/')) {
        next();
        return;
      }
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`B-Express Nakonde server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err instanceof Error ? err.message : 'Unknown error');
  process.exit(1);
});
