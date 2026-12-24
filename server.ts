import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import nodemailer from 'nodemailer';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const SOLE_ADMIN_EMAIL = 'bexpressnakonde@gmail.com';

interface FirebaseAppletConfig {
  apiKey?: string;
  projectId?: string;
  firestoreDatabaseId?: string;
}

function loadFirebaseConfig(): FirebaseAppletConfig {
  try {
    const configPath = path.join(__dirname, 'firebase-applet-config.json');
    const raw = fs.readFileSync(configPath, 'utf8');
    return JSON.parse(raw) as FirebaseAppletConfig;
  } catch {
    return {};
  }
}

const FIREBASE_CONFIG = loadFirebaseConfig();
const FIREBASE_API_KEY = typeof FIREBASE_CONFIG.apiKey === 'string' ? FIREBASE_CONFIG.apiKey : '';
const FIREBASE_PROJECT_ID =
  typeof FIREBASE_CONFIG.projectId === 'string' ? FIREBASE_CONFIG.projectId : '';
const FIREBASE_DATABASE_ID =
  typeof FIREBASE_CONFIG.firestoreDatabaseId === 'string' && FIREBASE_CONFIG.firestoreDatabaseId
    ? FIREBASE_CONFIG.firestoreDatabaseId
    : '(default)';

let geminiClient: GoogleGenAI | null = null;
function getGeminiClient(): GoogleGenAI | null {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) return null;
  if (!geminiClient) {
    geminiClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: { 'User-Agent': 'aistudio-build' },
      },
    });
  }
  return geminiClient;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

interface VerifiedFirebaseUser {
  uid: string;
  email: string;
  displayName?: string;
  isGoogleAccount: boolean;
  expiresAt: number;
}

const TOKEN_VERIFY_CACHE = new Map<string, VerifiedFirebaseUser>();
const TOKEN_CACHE_TTL_MS = 60_000;
const TOKEN_CACHE_MAX_SIZE = 500;

async function verifyFirebaseBearerToken(
  authHeader: string | undefined
): Promise<{ uid: string; email: string; displayName?: string; isGoogleAccount: boolean } | null> {
  if (!authHeader || !authHeader.startsWith('Bearer ') || !FIREBASE_API_KEY) {
    return null;
  }
  const idToken = authHeader.slice(7).trim();
  if (!idToken || idToken.length > 4096) {
    return null;
  }

  const now = Date.now();
  const tokenHash = crypto.createHash('sha256').update(idToken).digest('hex');
  const cached = TOKEN_VERIFY_CACHE.get(tokenHash);
  if (cached && cached.expiresAt > now) {
    return {
      uid: cached.uid,
      email: cached.email,
      displayName: cached.displayName,
      isGoogleAccount: cached.isGoogleAccount,
    };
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
      users?: Array<{
        localId?: string;
        email?: string;
        displayName?: string;
        emailVerified?: boolean;
        providerUserInfo?: Array<{ providerId?: string }>;
      }>;
    };
    const user = data.users?.[0];
    if (!user || !user.localId || !user.email || user.emailVerified !== true) {
      return null;
    }
    const isGoogleAccount =
      Array.isArray(user.providerUserInfo) &&
      user.providerUserInfo.some((p) => p?.providerId === 'google.com');

    const verified: VerifiedFirebaseUser = {
      uid: user.localId,
      email: user.email,
      displayName: typeof user.displayName === 'string' ? user.displayName.slice(0, 80) : undefined,
      isGoogleAccount,
      expiresAt: now + TOKEN_CACHE_TTL_MS,
    };

    if (TOKEN_VERIFY_CACHE.size >= TOKEN_CACHE_MAX_SIZE) {
      const oldestKey = TOKEN_VERIFY_CACHE.keys().next().value;
      if (oldestKey) TOKEN_VERIFY_CACHE.delete(oldestKey);
    }
    TOKEN_VERIFY_CACHE.set(tokenHash, verified);

    return {
      uid: verified.uid,
      email: verified.email,
      displayName: verified.displayName,
      isGoogleAccount: verified.isGoogleAccount,
    };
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

async function isAuthorizedAdminCaller(
  authHeader: string | undefined
): Promise<{ uid: string; email: string } | null> {
  const caller = await verifyFirebaseBearerToken(authHeader);
  if (!caller) return null;
  const emailLower = caller.email.trim().toLowerCase();
  if (emailLower === SOLE_ADMIN_EMAIL) {
    return caller;
  }
  if (!FIREBASE_PROJECT_ID || !authHeader) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const docUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      FIREBASE_PROJECT_ID
    )}/databases/${encodeURIComponent(FIREBASE_DATABASE_ID)}/documents/admins/${encodeURIComponent(
      emailLower
    )}`;
    const res = await fetch(docUrl, {
      headers: { Authorization: authHeader },
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const docData = (await res.json()) as {
      fields?: {
        status?: { stringValue?: string };
        role?: { stringValue?: string };
      };
    };
    const status = docData.fields?.status?.stringValue;
    const role = docData.fields?.role?.stringValue;
    if (status === 'approved' || role === 'super_admin') {
      return caller;
    }
    return null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

interface MapMediaAnalyzePayload {
  mode: 'drone_3d' | 'map_picture';
  frames: Array<{ mimeType: string; base64Data: string }>;
  centerLat: number;
  centerLng: number;
  widthMeters: number;
  heightMeters: number;
  rotationDeg: number;
  areaHint: string;
}

const DATA_URL_REGEX = /^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=]+)$/;

function parseMapMediaAnalyzeRequest(body: unknown): MapMediaAnalyzePayload | null {
  if (!body || typeof body !== 'object') return null;
  const raw = body as Record<string, unknown>;
  const mode =
    raw.mode === 'drone_3d' || raw.mode === 'map_picture' ? raw.mode : null;
  const centerLat = Number(raw.centerLat);
  const centerLng = Number(raw.centerLng);
  const widthMeters = Number(raw.widthMeters);
  const heightMeters = Number(raw.heightMeters);
  const rotationDeg = Number(raw.rotationDeg ?? 0);
  const areaHint =
    typeof raw.areaHint === 'string' ? raw.areaHint.trim().slice(0, 240) : '';

  if (!mode) return null;
  if (!Number.isFinite(centerLat) || centerLat < -90 || centerLat > 90) return null;
  if (!Number.isFinite(centerLng) || centerLng < -180 || centerLng > 180) return null;
  if (!Number.isFinite(widthMeters) || widthMeters < 30 || widthMeters > 25000) return null;
  if (!Number.isFinite(heightMeters) || heightMeters < 30 || heightMeters > 25000) return null;
  if (!Number.isFinite(rotationDeg) || rotationDeg < -180 || rotationDeg > 180) return null;
  if (!Array.isArray(raw.frames) || raw.frames.length < 1 || raw.frames.length > 3) return null;

  const frames: Array<{ mimeType: string; base64Data: string }> = [];
  for (const item of raw.frames) {
    if (typeof item !== 'string' || item.length < 40 || item.length > 650000) return null;
    const match = DATA_URL_REGEX.exec(item);
    if (!match) return null;
    frames.push({
      mimeType: match[1] === 'image/jpg' ? 'image/jpeg' : match[1],
      base64Data: match[2],
    });
  }

  return {
    mode,
    frames,
    centerLat,
    centerLng,
    widthMeters,
    heightMeters,
    rotationDeg,
    areaHint,
  };
}

function projectNormToLngLat(
  xNorm: number,
  yNorm: number,
  centerLat: number,
  centerLng: number,
  widthMeters: number,
  heightMeters: number,
  rotationDeg: number
): [number, number] {
  const clampedX = Math.min(1, Math.max(0, xNorm));
  const clampedY = Math.min(1, Math.max(0, yNorm));
  const eastM = (clampedX - 0.5) * widthMeters;
  const northM = (0.5 - clampedY) * heightMeters;

  const rad = (rotationDeg * Math.PI) / 180;
  const cosR = Math.cos(rad);
  const sinR = Math.sin(rad);
  const rotEast = eastM * cosR - northM * sinR;
  const rotNorth = eastM * sinR + northM * cosR;

  const latDegPerMeter = 1 / 111320;
  const cosLat = Math.max(0.1, Math.cos((centerLat * Math.PI) / 180));
  const lngDegPerMeter = 1 / (111320 * cosLat);

  return [
    Number((centerLng + rotEast * lngDegPerMeter).toFixed(6)),
    Number((centerLat + rotNorth * latDegPerMeter).toFixed(6)),
  ];
}

const ALLOWED_PLACE_CATEGORIES = new Set([
  'Transport',
  'Market & Shops',
  'Border & Gov',
  'Health & Safety',
  'Banking & Telecom',
  'Schools',
  'Fuel',
  'Lodges',
  'Worship & Dining',
  'Community',
]);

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

  app.post(
    '/api/analyze-map-media',
    express.json({ limit: '6mb' }),
    async (req: Request, res: Response) => {
      const adminCaller = await isAuthorizedAdminCaller(req.headers.authorization);
      if (!adminCaller) {
        res.status(403).json({ ok: false, error: 'Approved Admin authentication required.' });
        return;
      }

      const payload = parseMapMediaAnalyzeRequest(req.body);
      if (!payload) {
        res.status(400).json({ ok: false, error: 'Invalid drone footage or map picture payload.' });
        return;
      }

      const ai = getGeminiClient();
      if (!ai) {
        res.status(503).json({
          ok: false,
          error: 'Map AI analyzer is not configured on the server yet.',
        });
        return;
      }

      const promptText =
        payload.mode === 'drone_3d'
          ? `You are a geospatial 3D cartographer analyzing aerial drone imagery of ${
              payload.areaHint || 'Nakonde Township along the Great North Road (T2), Zambia'
            }.
The image spans ${Math.round(payload.widthMeters)}m east-west by ${Math.round(
              payload.heightMeters
            )}m north-south centered at (${payload.centerLat.toFixed(5)}, ${payload.centerLng.toFixed(
              5
            )}).
Extract:
1) Up to 28 visible buildings/structures with normalized image coordinates x, y (0=left/top, 1=right/bottom), widthNorm (0.015..0.22), heightNorm (0.015..0.22), estimated 3D heightMeters (5..32), kind ('lodge'|'shop'|'commercial'|'public'|'industrial'|'residential'), and a descriptive name.
2) Up to 10 visible roads (especially the T2 highway and township feeder roads branching off T2) as polylines of 2..6 normalized points [{x, y}] with road name and isT2Branch boolean.
3) Up to 14 notable hotels, lodges, shops, markets, restaurants, and named community/township regions with normalized x, y, category (one of 'Lodges','Market & Shops','Worship & Dining','Community','Transport','Health & Safety','Fuel','Banking & Telecom','Schools','Border & Gov'), kind ('place' or 'region'), optional radiusMeters (250..1200 for regions), and short description.
Return strictly valid JSON matching the schema.`
          : `You are a cartographer analyzing a reference map picture of ${
              payload.areaHint || 'Nakonde, Zambia'
            }.
The picture spans ${Math.round(payload.widthMeters)}m east-west by ${Math.round(
              payload.heightMeters
            )}m north-south centered at (${payload.centerLat.toFixed(5)}, ${payload.centerLng.toFixed(
              5
            )}).
Read every visible map label and feature in the picture:
1) Up to 20 labeled hotels, lodges, shops, markets, restaurants, landmarks, and community/neighbourhood region names with their normalized x, y (0..1) positions, category, kind ('place' or 'region'), optional radiusMeters, and description.
2) Up to 10 major road centerlines (especially T2 and roads branching off T2) as polylines of 2..6 normalized points [{x, y}] with name and isT2Branch.
3) Up to 16 major building footprints if visible in the map picture, with normalized x, y, widthNorm, heightNorm, heightMeters, kind, and name.
Return strictly valid JSON matching the schema.`;

      const responseSchema = {
        type: 'object',
        properties: {
          summary: { type: 'string' },
          buildings: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                name: { type: 'string' },
                kind: {
                  type: 'string',
                  enum: ['lodge', 'shop', 'commercial', 'public', 'industrial', 'residential'],
                },
                x: { type: 'number' },
                y: { type: 'number' },
                widthNorm: { type: 'number' },
                heightNorm: { type: 'number' },
                heightMeters: { type: 'number' },
              },
              required: ['x', 'y', 'widthNorm', 'heightNorm', 'heightMeters'],
            },
          },
          roads: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                name: { type: 'string' },
                isT2Branch: { type: 'boolean' },
                points: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      x: { type: 'number' },
                      y: { type: 'number' },
                    },
                    required: ['x', 'y'],
                  },
                },
              },
              required: ['points'],
            },
          },
          places: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                name: { type: 'string' },
                category: { type: 'string' },
                kind: { type: 'string', enum: ['place', 'region', 'area'] },
                x: { type: 'number' },
                y: { type: 'number' },
                radiusMeters: { type: 'number' },
                description: { type: 'string' },
              },
              required: ['name', 'category', 'kind', 'x', 'y'],
            },
          },
        },
        required: ['summary', 'buildings', 'roads', 'places'],
      };

      try {
        const inputContent = [
          { type: 'text' as const, text: promptText },
          ...payload.frames.map((frame) => ({
            type: 'image' as const,
            data: frame.base64Data,
            mime_type: frame.mimeType,
          })),
        ];

        const interaction = await ai.interactions.create({
          model: 'gemini-helium',
          input: inputContent,
          store: false,
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: responseSchema,
          },
        });

        const rawJson =
          typeof interaction.output_text === 'string' && interaction.output_text.trim().length > 0
            ? interaction.output_text.trim()
            : '{}';

        const parsed = JSON.parse(rawJson) as {
          summary?: string;
          buildings?: Array<{
            name?: string;
            kind?: string;
            x?: number;
            y?: number;
            widthNorm?: number;
            heightNorm?: number;
            heightMeters?: number;
          }>;
          roads?: Array<{
            name?: string;
            isT2Branch?: boolean;
            points?: Array<{ x?: number; y?: number }>;
          }>;
          places?: Array<{
            name?: string;
            category?: string;
            kind?: string;
            x?: number;
            y?: number;
            radiusMeters?: number;
            description?: string;
          }>;
        };

        const buildings = (Array.isArray(parsed.buildings) ? parsed.buildings : [])
          .slice(0, 32)
          .map((b) => {
            const cx = Number(b.x);
            const cy = Number(b.y);
            const w = Math.min(0.25, Math.max(0.012, Number(b.widthNorm) || 0.04));
            const h = Math.min(0.25, Math.max(0.012, Number(b.heightNorm) || 0.04));
            if (!Number.isFinite(cx) || !Number.isFinite(cy)) return null;
            const tl = projectNormToLngLat(
              cx - w / 2,
              cy - h / 2,
              payload.centerLat,
              payload.centerLng,
              payload.widthMeters,
              payload.heightMeters,
              payload.rotationDeg
            );
            const tr = projectNormToLngLat(
              cx + w / 2,
              cy - h / 2,
              payload.centerLat,
              payload.centerLng,
              payload.widthMeters,
              payload.heightMeters,
              payload.rotationDeg
            );
            const br = projectNormToLngLat(
              cx + w / 2,
              cy + h / 2,
              payload.centerLat,
              payload.centerLng,
              payload.widthMeters,
              payload.heightMeters,
              payload.rotationDeg
            );
            const bl = projectNormToLngLat(
              cx - w / 2,
              cy + h / 2,
              payload.centerLat,
              payload.centerLng,
              payload.widthMeters,
              payload.heightMeters,
              payload.rotationDeg
            );
            const validKinds = new Set([
              'lodge',
              'shop',
              'commercial',
              'public',
              'industrial',
              'residential',
            ]);
            return {
              name: typeof b.name === 'string' ? b.name.trim().slice(0, 80) : '3D Structure',
              kind: validKinds.has(String(b.kind)) ? String(b.kind) : 'commercial',
              heightMeters: Math.round(
                Math.min(55, Math.max(5, Number(b.heightMeters) || 9))
              ),
              footprint: [tl, tr, br, bl, tl],
            };
          })
          .filter((item): item is NonNullable<typeof item> => item !== null);

        const roads = (Array.isArray(parsed.roads) ? parsed.roads : [])
          .slice(0, 14)
          .map((rd) => {
            const pts = (Array.isArray(rd.points) ? rd.points : [])
              .slice(0, 12)
              .map((pt) => {
                const px = Number(pt.x);
                const py = Number(pt.y);
                if (!Number.isFinite(px) || !Number.isFinite(py)) return null;
                return projectNormToLngLat(
                  px,
                  py,
                  payload.centerLat,
                  payload.centerLng,
                  payload.widthMeters,
                  payload.heightMeters,
                  payload.rotationDeg
                );
              })
              .filter((c): c is [number, number] => c !== null);
            if (pts.length < 2) return null;
            return {
              name: typeof rd.name === 'string' ? rd.name.trim().slice(0, 80) : 'T2 Branch Rd',
              isT2Branch: Boolean(rd.isT2Branch),
              coordinates: pts,
            };
          })
          .filter((item): item is NonNullable<typeof item> => item !== null);

        const places = (Array.isArray(parsed.places) ? parsed.places : [])
          .slice(0, 20)
          .map((p) => {
            const cleanName = typeof p.name === 'string' ? p.name.trim().slice(0, 100) : '';
            const px = Number(p.x);
            const py = Number(p.y);
            if (cleanName.length < 2 || !Number.isFinite(px) || !Number.isFinite(py)) {
              return null;
            }
            const [lng, lat] = projectNormToLngLat(
              px,
              py,
              payload.centerLat,
              payload.centerLng,
              payload.widthMeters,
              payload.heightMeters,
              payload.rotationDeg
            );
            const kind =
              p.kind === 'region' || p.kind === 'area' || p.kind === 'place'
                ? p.kind
                : 'place';
            const category = ALLOWED_PLACE_CATEGORIES.has(String(p.category))
              ? String(p.category)
              : kind === 'region'
                ? 'Community'
                : 'Market & Shops';
            return {
              name: cleanName,
              category,
              kind,
              lat,
              lng,
              radiusMeters:
                kind === 'region' || kind === 'area'
                  ? Math.round(Math.min(5000, Math.max(150, Number(p.radiusMeters) || 500)))
                  : 0,
              description:
                typeof p.description === 'string' && p.description.trim()
                  ? p.description.trim().slice(0, 220)
                  : `${cleanName} · Detected via ${
                      payload.mode === 'drone_3d' ? 'Drone 3D Scan' : 'Embedded Map Picture'
                    }`,
            };
          })
          .filter((item): item is NonNullable<typeof item> => item !== null);

        res.json({
          ok: true,
          summary:
            typeof parsed.summary === 'string' && parsed.summary.trim()
              ? parsed.summary.trim().slice(0, 380)
              : `Analyzed ${buildings.length} 3D structures, ${roads.length} roads, and ${places.length} places.`,
          buildings,
          roads,
          places,
        });
      } catch (err) {
        console.error(
          'Map media analysis error:',
          err instanceof Error ? err.message : 'Unknown error'
        );
        res.status(502).json({
          ok: false,
          error: 'Could not analyze uploaded media right now. Please try another frame or image.',
        });
      }
    }
  );

  // Server-side Google Maps Routes API Compute Route Matrix proxy
  // Computes real travel time (durationSeconds) and road distance from all active vehicles to a target pickup location.
  app.post('/api/routes-matrix', async (req: Request, res: Response) => {
    try {
      const body = req.body as {
        target?: { lat?: unknown; lng?: unknown };
        vehicles?: Array<{
          id?: unknown;
          lat?: unknown;
          lng?: unknown;
          vehicleType?: unknown;
        }>;
        travelMode?: unknown;
      };

      const targetLat = Number(body?.target?.lat);
      const targetLng = Number(body?.target?.lng);
      if (
        !Number.isFinite(targetLat) ||
        !Number.isFinite(targetLng) ||
        Math.abs(targetLat) > 90 ||
        Math.abs(targetLng) > 180
      ) {
        res.status(400).json({ ok: false, error: 'Valid target latitude and longitude are required.' });
        return;
      }

      const rawVehicles = Array.isArray(body?.vehicles) ? body.vehicles : [];
      const sanitizedVehicles = rawVehicles
        .slice(0, 25)
        .map((v) => {
          const id = typeof v?.id === 'string' ? v.id.trim().slice(0, 128) : '';
          const lat = Number(v?.lat);
          const lng = Number(v?.lng);
          const vehicleType =
            v?.vehicleType === 'motorcycle' || v?.vehicleType === 'truck' ? v.vehicleType : 'car';
          if (
            !id ||
            !Number.isFinite(lat) ||
            !Number.isFinite(lng) ||
            Math.abs(lat) > 90 ||
            Math.abs(lng) > 180
          ) {
            return null;
          }
          return { id, lat, lng, vehicleType };
        })
        .filter((v): v is NonNullable<typeof v> => v !== null);

      if (sanitizedVehicles.length === 0) {
        res.json({ ok: true, source: 'empty', quotaExceeded: false, results: [] });
        return;
      }

      const mapsApiKey = (
        process.env.GOOGLE_MAPS_API_KEY ||
        process.env.VITE_GOOGLE_MAPS_API_KEY ||
        ''
      ).trim();

      if (!mapsApiKey || mapsApiKey === 'MY_GOOGLE_MAPS_API_KEY') {
        res.json({
          ok: false,
          source: 'unavailable',
          quotaExceeded: false,
          error: 'Google Maps API key is not configured on the server.',
          results: [],
        });
        return;
      }

      const requestedTravelMode =
        body?.travelMode === 'TWO_WHEELER' ? 'TWO_WHEELER' : 'DRIVE';

      const matrixPayload = {
        origins: sanitizedVehicles.map((v) => ({
          waypoint: {
            location: {
              latLng: {
                latitude: v.lat,
                longitude: v.lng,
              },
            },
          },
        })),
        destinations: [
          {
            waypoint: {
              location: {
                latLng: {
                  latitude: targetLat,
                  longitude: targetLng,
                },
              },
            },
          },
        ],
        travelMode: requestedTravelMode,
        routingPreference: 'TRAFFIC_AWARE',
      };

      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 9000);
      let upstream: globalThis.Response;
      try {
        upstream = await fetch('https://routes.googleapis.com/distanceMatrix/v2:computeRouteMatrix', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Goog-Api-Key': mapsApiKey,
            'X-Goog-FieldMask': 'originIndex,destinationIndex,duration,distanceMeters,status,condition',
          },
          body: JSON.stringify(matrixPayload),
          signal: controller.signal,
        });
      } finally {
        clearTimeout(timeoutId);
      }

      const rawText = await upstream.text();
      if (!upstream.ok) {
        const isQuota =
          upstream.status === 429 ||
          rawText.includes('RESOURCE_EXHAUSTED') ||
          rawText.includes('OVER_QUERY_LIMIT') ||
          rawText.includes('Quota exceeded');

        res.json({
          ok: false,
          source: 'upstream_error',
          quotaExceeded: isQuota,
          statusCode: upstream.status,
          error: isQuota
            ? 'Google Maps Routes API quota exceeded.'
            : `Routes API returned HTTP ${upstream.status}.`,
          results: [],
        });
        return;
      }

      type MatrixElement = {
        originIndex?: number;
        destinationIndex?: number;
        duration?: string;
        distanceMeters?: number;
        condition?: string;
        status?: { code?: number; message?: string };
      };

      let elements: MatrixElement[] = [];
      try {
        const parsed = JSON.parse(rawText) as MatrixElement[] | MatrixElement;
        elements = Array.isArray(parsed) ? parsed : [parsed];
      } catch {
        elements = [];
      }

      const results = elements
        .map((el) => {
          const originIdx = typeof el.originIndex === 'number' ? el.originIndex : -1;
          const vehicle = sanitizedVehicles[originIdx];
          if (!vehicle) return null;
          if (el.condition && el.condition !== 'ROUTE_EXISTS') return null;

          const durationMatch =
            typeof el.duration === 'string' ? el.duration.match(/^(\d+(?:\.\d+)?)s$/) : null;
          const durationSeconds = durationMatch ? Math.max(1, Math.round(Number(durationMatch[1]))) : null;
          const distanceMeters =
            typeof el.distanceMeters === 'number' && Number.isFinite(el.distanceMeters)
              ? Math.max(0, Math.round(el.distanceMeters))
              : null;

          if (durationSeconds === null || distanceMeters === null) return null;
          return {
            vehicleId: vehicle.id,
            durationSeconds,
            distanceMeters,
          };
        })
        .filter((item): item is NonNullable<typeof item> => item !== null)
        .sort((a, b) => a.durationSeconds - b.durationSeconds || a.distanceMeters - b.distanceMeters);

      res.json({
        ok: true,
        source: 'routes_matrix',
        quotaExceeded: false,
        results,
      });
    } catch (err) {
      const isAbort = err instanceof Error && err.name === 'AbortError';
      res.json({
        ok: false,
        source: isAbort ? 'timeout' : 'network_error',
        quotaExceeded: false,
        error: isAbort ? 'Routes API matrix request timed out.' : 'Routes API matrix request failed.',
        results: [],
      });
    }
  });

  // ---------------------------------------------------------------------------
  // Google Maps Routes API v2 (computeRoutes) Server-Side Proxy
  // Feeds real road geometry, distance, ETA, and turn-by-turn steps to our independent map
  // ---------------------------------------------------------------------------
  function decodeGoogleEncodedPolyline(encoded: string): Array<{ lat: number; lng: number }> {
    const pts: Array<{ lat: number; lng: number }> = [];
    let index = 0;
    let lat = 0;
    let lng = 0;
    while (index < encoded.length) {
      let result = 0;
      let shift = 0;
      let byte = 0;
      do {
        byte = encoded.charCodeAt(index++) - 63;
        result |= (byte & 0x1f) << shift;
        shift += 5;
      } while (byte >= 0x20 && index < encoded.length);
      lat += result & 1 ? ~(result >> 1) : result >> 1;

      result = 0;
      shift = 0;
      do {
        byte = encoded.charCodeAt(index++) - 63;
        result |= (byte & 0x1f) << shift;
        shift += 5;
      } while (byte >= 0x20 && index < encoded.length);
      lng += result & 1 ? ~(result >> 1) : result >> 1;

      pts.push({ lat: lat / 1e5, lng: lng / 1e5 });
    }
    return pts;
  }

  const googleRouteCache = new Map<
    string,
    { expiresAt: number; payload: Record<string, unknown> }
  >();

  app.post('/api/google-route', async (req, res) => {
    try {
      const body = req.body as {
        origin?: { lat?: number; lng?: number };
        destination?: { lat?: number; lng?: number };
        travelMode?: 'DRIVE' | 'TWO_WHEELER' | 'WALK';
      };

      const oLat = Number(body?.origin?.lat);
      const oLng = Number(body?.origin?.lng);
      const dLat = Number(body?.destination?.lat);
      const dLng = Number(body?.destination?.lng);

      if (
        !Number.isFinite(oLat) ||
        !Number.isFinite(oLng) ||
        !Number.isFinite(dLat) ||
        !Number.isFinite(dLng) ||
        Math.abs(oLat) > 90 ||
        Math.abs(dLat) > 90 ||
        Math.abs(oLng) > 180 ||
        Math.abs(dLng) > 180
      ) {
        res.status(400).json({ ok: false, error: 'Valid origin and destination coordinates are required.' });
        return;
      }

      const mode =
        body?.travelMode === 'TWO_WHEELER'
          ? 'TWO_WHEELER'
          : body?.travelMode === 'WALK'
            ? 'WALK'
            : 'DRIVE';

      const cacheKey = `${oLat.toFixed(4)},${oLng.toFixed(4)}->${dLat.toFixed(4)},${dLng.toFixed(4)}|${mode}`;
      const cached = googleRouteCache.get(cacheKey);
      if (cached && cached.expiresAt > Date.now()) {
        res.json(cached.payload);
        return;
      }

      const mapsApiKey = (
        process.env.GOOGLE_MAPS_API_KEY ||
        process.env.VITE_GOOGLE_MAPS_API_KEY ||
        ''
      ).trim();

      if (!mapsApiKey || mapsApiKey === 'MY_GOOGLE_MAPS_API_KEY') {
        res.json({ ok: false, source: 'unavailable', quotaExceeded: false });
        return;
      }

      const routeReqBody = {
        origin: { location: { latLng: { latitude: oLat, longitude: oLng } } },
        destination: { location: { latLng: { latitude: dLat, longitude: dLng } } },
        travelMode: mode,
        ...(mode !== 'WALK' ? { routingPreference: 'TRAFFIC_AWARE' } : {}),
        languageCode: 'en-US',
        units: 'METRIC',
      };

      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 8000);
      let upstream: globalThis.Response;
      try {
        upstream = await fetch('https://routes.googleapis.com/directions/v2:computeRoutes', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Goog-Api-Key': mapsApiKey,
            'X-Goog-FieldMask':
              'routes.distanceMeters,routes.duration,routes.polyline.encodedPolyline,routes.legs.steps.navigationInstruction,routes.legs.steps.distanceMeters,routes.legs.steps.startLocation,routes.legs.steps.endLocation',
          },
          body: JSON.stringify(routeReqBody),
          signal: controller.signal,
        });
      } finally {
        clearTimeout(timeoutId);
      }

      const rawText = await upstream.text();
      if (!upstream.ok) {
        const isQuota =
          upstream.status === 429 ||
          rawText.includes('RESOURCE_EXHAUSTED') ||
          rawText.includes('OVER_QUERY_LIMIT');
        res.json({
          ok: false,
          source: 'upstream_error',
          quotaExceeded: isQuota,
          statusCode: upstream.status,
        });
        return;
      }

      const parsed = JSON.parse(rawText) as {
        routes?: Array<{
          distanceMeters?: number;
          duration?: string;
          polyline?: { encodedPolyline?: string };
          legs?: Array<{
            steps?: Array<{
              distanceMeters?: number;
              navigationInstruction?: { instructions?: string; maneuver?: string };
              startLocation?: { latLng?: { latitude?: number; longitude?: number } };
              endLocation?: { latLng?: { latitude?: number; longitude?: number } };
            }>;
          }>;
        }>;
      };

      const firstRoute = parsed.routes?.[0];
      if (!firstRoute) {
        res.json({ ok: false, source: 'empty', quotaExceeded: false });
        return;
      }

      const distMeters = Number(firstRoute.distanceMeters || 0);
      const durationMatch =
        typeof firstRoute.duration === 'string'
          ? firstRoute.duration.match(/^(\d+(?:\.\d+)?)s$/)
          : null;
      const durationSeconds = durationMatch ? Math.max(60, Math.round(Number(durationMatch[1]))) : 180;
      const encoded = firstRoute.polyline?.encodedPolyline || '';
      const polylinePoints = encoded ? decodeGoogleEncodedPolyline(encoded) : [];

      const rawSteps = firstRoute.legs?.[0]?.steps ?? [];
      const steps = rawSteps.slice(0, 30).map((s) => {
        const m = Number(s.distanceMeters || 0);
        const distanceText = m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m)} m`;
        return {
          instruction: s.navigationInstruction?.instructions || 'Continue along route',
          distanceText,
          distanceMeters: Math.round(m),
          maneuver: (s.navigationInstruction?.maneuver || 'STRAIGHT').toLowerCase(),
          startLat: s.startLocation?.latLng?.latitude,
          startLng: s.startLocation?.latLng?.longitude,
          endLat: s.endLocation?.latLng?.latitude,
          endLng: s.endLocation?.latLng?.longitude,
        };
      });

      const payload = {
        ok: true,
        source: 'google_routes',
        quotaExceeded: false,
        distanceKm: Number(Math.max(0.1, distMeters / 1000).toFixed(2)),
        durationMins: Math.max(1, Math.round(durationSeconds / 60)),
        polylinePoints,
        steps,
      };

      if (googleRouteCache.size > 200) {
        googleRouteCache.clear();
      }
      googleRouteCache.set(cacheKey, { expiresAt: Date.now() + 45_000, payload });
      res.json(payload);
    } catch {
      res.json({ ok: false, source: 'network_error', quotaExceeded: false });
    }
  });

  // ---------------------------------------------------------------------------
  // Real-Time Google-Authenticated Background Location & Orientation Stream
  // Supports both Drivers (car / motorcycle / truck) and Customers
  // ---------------------------------------------------------------------------
  interface LivePresenceLocationRecord {
    uid: string;
    role: 'driver' | 'customer';
    displayName: string;
    photoUrl?: string;
    lat: number;
    lng: number;
    heading: number;
    rotationDeg: number;
    speedKmh: number;
    accuracyMeters: number | null;
    isMoving: boolean;
    vehicleType: 'car' | 'motorcycle' | 'truck';
    rideCategory?: string;
    carModel?: string;
    carPlate?: string;
    source: 'gps' | 'google_maps_share';
    updatedAt: number;
  }

  const LIVE_DRIVER_TTL_MS = 15 * 60 * 1000;
  const MAX_LIVE_DRIVERS = 500;
  const MAX_SSE_CLIENTS = 200;
  const liveDriverStreamStore = new Map<string, LivePresenceLocationRecord>();
  const sseSubscribers = new Set<Response>();

  const pruneStaleLiveDrivers = (nowMs: number) => {
    for (const [uid, rec] of liveDriverStreamStore.entries()) {
      if (nowMs - rec.updatedAt > LIVE_DRIVER_TTL_MS) {
        liveDriverStreamStore.delete(uid);
      }
    }
  };

  const broadcastSseEvent = (eventName: string, payload: unknown) => {
    const serialized = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
    for (const clientRes of Array.from(sseSubscribers)) {
      try {
        clientRes.write(serialized);
      } catch {
        sseSubscribers.delete(clientRes);
      }
    }
  };

  const ALLOWED_STREAM_CATEGORIES = new Set([
    'car_economy',
    'car_comfort',
    'car_executive',
    'moto_budget',
    'moto_express',
    'truck_pickup',
    'truck_canter',
    'truck_heavy',
  ]);

  const sanitizeAvatarUrl = (raw: unknown): string | undefined => {
    if (typeof raw !== 'string') return undefined;
    const trimmed = raw.trim();
    if (!trimmed || trimmed.length > 500) return undefined;
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== 'https:') return undefined;
      return parsed.toString();
    } catch {
      return undefined;
    }
  };

  const handleUpsertLivePresence = async (req: Request, res: Response) => {
    const verified = await verifyFirebaseBearerToken(req.header('authorization'));
    if (!verified || !verified.isGoogleAccount) {
      res.status(401).json({
        ok: false,
        error: 'Google account authentication is required to stream live location and orientation.',
      });
      return;
    }

    const body = req.body as Record<string, unknown>;
    const lat = Number(body?.lat);
    const lng = Number(body?.lng);
    if (
      !Number.isFinite(lat) ||
      !Number.isFinite(lng) ||
      Math.abs(lat) > 90 ||
      Math.abs(lng) > 180
    ) {
      res.status(400).json({ ok: false, error: 'Valid latitude and longitude are required.' });
      return;
    }

    const role: 'driver' | 'customer' = body?.role === 'customer' ? 'customer' : 'driver';

    const rawHeading = Number(body?.heading);
    const heading =
      Number.isFinite(rawHeading) ? ((Math.round(rawHeading) % 360) + 360) % 360 : 0;

    const rawRotation = Number(body?.rotationDeg ?? body?.orientationDeg ?? body?.heading);
    const rotationDeg =
      Number.isFinite(rawRotation) ? ((Math.round(rawRotation) % 360) + 360) % 360 : heading;

    const rawSpeed = Number(body?.speedKmh);
    const speedKmh =
      Number.isFinite(rawSpeed) ? Math.min(250, Math.max(0, Math.round(rawSpeed * 10) / 10)) : 0;

    const rawAccuracy = Number(body?.accuracyMeters);
    const accuracyMeters =
      Number.isFinite(rawAccuracy) && rawAccuracy >= 0
        ? Math.min(5000, Math.round(rawAccuracy))
        : null;

    const vehicleType =
      body?.vehicleType === 'motorcycle' || body?.vehicleType === 'truck'
        ? body.vehicleType
        : 'car';

    const rideCategory =
      typeof body?.rideCategory === 'string' && ALLOWED_STREAM_CATEGORIES.has(body.rideCategory)
        ? body.rideCategory
        : undefined;

    const displayName =
      typeof body?.displayName === 'string' && body.displayName.trim()
        ? body.displayName.trim().slice(0, 60)
        : verified.displayName || (role === 'customer' ? 'Rider' : 'Online Driver');

    const photoUrl = sanitizeAvatarUrl(body?.photoUrl);

    const carModel =
      typeof body?.carModel === 'string' && body.carModel.trim()
        ? body.carModel.trim().slice(0, 60)
        : undefined;

    const carPlate =
      typeof body?.carPlate === 'string' && body.carPlate.trim()
        ? body.carPlate.trim().slice(0, 24)
        : undefined;

    const source: 'gps' | 'google_maps_share' =
      body?.source === 'google_maps_share' ? 'google_maps_share' : 'gps';

    const now = Date.now();
    pruneStaleLiveDrivers(now);

    if (!liveDriverStreamStore.has(verified.uid) && liveDriverStreamStore.size >= MAX_LIVE_DRIVERS) {
      const oldestUid = liveDriverStreamStore.keys().next().value;
      if (oldestUid) liveDriverStreamStore.delete(oldestUid);
    }

    // Strict PII isolation: never store or broadcast email or private contact info
    const record: LivePresenceLocationRecord = {
      uid: verified.uid,
      role,
      displayName,
      photoUrl,
      lat,
      lng,
      heading,
      rotationDeg,
      speedKmh,
      accuracyMeters,
      isMoving: Boolean(body?.isMoving) || speedKmh >= 1.5,
      vehicleType,
      rideCategory,
      carModel,
      carPlate,
      source,
      updatedAt: now,
    };

    liveDriverStreamStore.set(verified.uid, record);
    broadcastSseEvent('location_update', record);

    res.json({ ok: true, uid: verified.uid, role, updatedAt: now });
  };

  const handleDeleteLivePresence = async (req: Request, res: Response) => {
    const verified = await verifyFirebaseBearerToken(req.header('authorization'));
    if (!verified || !verified.isGoogleAccount) {
      res.status(401).json({ ok: false, error: 'Google account authentication required.' });
      return;
    }
    if (liveDriverStreamStore.delete(verified.uid)) {
      broadcastSseEvent('driver_offline', { uid: verified.uid, updatedAt: Date.now() });
    }
    res.json({ ok: true, uid: verified.uid });
  };

  // Authenticated GPS + Orientation Stream Ingest (Drivers & Customers via Google Account)
  app.post('/api/driver-location', handleUpsertLivePresence);
  app.post('/api/live-presence', handleUpsertLivePresence);

  // Authenticated Offline Cleanup
  app.delete('/api/driver-location', handleDeleteLivePresence);
  app.delete('/api/live-presence', handleDeleteLivePresence);

  // Admin Hard Purge: immediately expunge a deleted driver/customer from live SSE stream
  app.delete('/api/admin/live-presence/:uid', async (req: Request, res: Response) => {
    const adminCaller = await isAuthorizedAdminCaller(req.header('authorization'));
    if (!adminCaller) {
      res.status(403).json({ ok: false, error: 'Approved Admin authentication required.' });
      return;
    }
    const targetUid = typeof req.params.uid === 'string' ? req.params.uid.trim() : '';
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(targetUid)) {
      res.status(400).json({ ok: false, error: 'Invalid target uid.' });
      return;
    }
    if (liveDriverStreamStore.delete(targetUid)) {
      broadcastSseEvent('driver_offline', { uid: targetUid, updatedAt: Date.now() });
    }
    res.json({ ok: true, purgedUid: targetUid });
  });

  // Public Fleet & Live Presence Snapshot (only non-PII live map coordinates + orientation)
  app.get('/api/driver-locations', (_req: Request, res: Response) => {
    const now = Date.now();
    pruneStaleLiveDrivers(now);
    res.json({
      ok: true,
      serverTime: now,
      vehicles: Array.from(liveDriverStreamStore.values()),
    });
  });

  // Real-Time Server-Sent Events Stream bound directly to map markers
  app.get('/api/driver-locations/stream', (req: Request, res: Response) => {
    if (sseSubscribers.size >= MAX_SSE_CLIENTS) {
      res.status(503).json({ ok: false, error: 'Location stream capacity reached.' });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const now = Date.now();
    pruneStaleLiveDrivers(now);

    // Send initial authoritative snapshot for idempotent sync on connect/reconnect
    res.write(
      `event: snapshot\ndata: ${JSON.stringify({
        serverTime: now,
        vehicles: Array.from(liveDriverStreamStore.values()),
      })}\n\n`
    );

    sseSubscribers.add(res);
    const keepaliveTimer = setInterval(() => {
      try {
        res.write(': keepalive\n\n');
      } catch {
        clearInterval(keepaliveTimer);
        sseSubscribers.delete(res);
      }
    }, 25_000);

    req.on('close', () => {
      clearInterval(keepaliveTimer);
      sseSubscribers.delete(res);
    });
  });

  if (process.env.NODE_ENV !== 'production') {
    if (!process.env.DISABLE_HMR) {
      process.env.DISABLE_HMR = 'true';
    }
    if (process.env.DISABLE_HMR === 'true') {
      const noWsViteClientStub = `
const sheetsMap = new Map();
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  } else {
    style.textContent = content;
  }
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    document.head.removeChild(style);
    sheetsMap.delete(id);
  }
}
export function injectQuery(url, queryToInject) {
  if (url[0] !== '.' && url[0] !== '/') return url;
  const pathname = url.replace(/[?#].*$/, '');
  const { search, hash } = new URL(url, 'http://vite.dev');
  return pathname + '?' + queryToInject + (search ? '&' + search.slice(1) : '') + (hash || '');
}
export function createHotContext() {
  const data = {};
  return {
    data,
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export class ErrorOverlay extends HTMLElement {}
`;
      app.get('/@vite/client', (_req: Request, res: Response) => {
        res.type('application/javascript');
        res.setHeader('Cache-Control', 'no-store');
        res.send(noWsViteClientStub);
      });
    }
    app.get('/maplibre-gl-worker.js', (_req: Request, res: Response) => {
      res.type('application/javascript');
      res.sendFile(path.join(__dirname, 'public', 'maplibre-gl-worker.js'));
    });
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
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
