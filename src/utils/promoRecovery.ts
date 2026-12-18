import { formatPromoCodeWithBX, sanitizePromoCode, sanitizeSafeHttpUrl } from '../data/nakondePlaces';
import { safeStorageGet, safeStorageRemove, safeStorageSet } from './embedCompat';
import type { AdminAlert, PromoCodeRecord } from '../types';

const QUEUED_PROMO_STORAGE_KEY = 'bexpress_queued_promo_submissions_v1';

export interface QueuedPromoSubmission {
  uid: string;
  promoId?: string;
  requesterName: string;
  requesterEmail: string;
  requesterPhone: string;
  momoNumber: string;
  socialPlatform: string;
  socialHandle: string;
  socialLink?: string;
  engagementSummary?: string;
  followersCount: number;
  code: string;
  discountPercent: number;
  commissionPerRideZmw: number;
  queuedAt: number;
}

/**
 * Returns true if a promo code record was explicitly rejected (NEVER forward rejected codes).
 */
export function isRejectedPromo(promo: Partial<PromoCodeRecord>): boolean {
  return String(promo.status || '').trim().toLowerCase() === 'rejected';
}

/**
 * Returns true if a promo code record is already approved and active.
 */
export function isActivePromo(promo: Partial<PromoCodeRecord>): boolean {
  return String(promo.status || '').trim().toLowerCase() === 'active';
}

/**
 * Returns true if a promo code was auto-deactivated after 30 days with zero income.
 */
export function isAutoDeactivatedMonthlyPromo(promo: Partial<PromoCodeRecord>): boolean {
  const status = String(promo.status || '').trim().toLowerCase();
  const reason = String(promo.deactivationReason || '').toLowerCase();
  return status === 'paused' && reason.includes('30 days');
}

/**
 * Returns true if a promo code should be forwarded to the Admin panel for approval:
 * every promo code that is NOT active and NOT rejected (and optionally includes paused codes
 * unless explicitly excluded as 30-day auto-deactivated).
 */
export function shouldForwardPromoForApproval(
  promo: Partial<PromoCodeRecord>,
  includePaused = true
): boolean {
  if (isRejectedPromo(promo) || isActivePromo(promo)) return false;
  const status = String(promo.status || '').trim().toLowerCase();
  if (status === 'paused' && !includePaused) return false;
  if (status === 'paused' && isAutoDeactivatedMonthlyPromo(promo)) return false;
  return true;
}

/**
 * Extracts a promo code & creator metadata from a historical promo_approval AdminAlert
 * so any clicked promo request whose alert arrived without a promo_codes document can be recovered.
 */
export function parsePromoAlertForRecovery(alert: AdminAlert): {
  code: string;
  requesterName: string;
  socialPlatform: string;
  socialHandle: string;
} | null {
  const reason = String(alert.reason || '').trim();
  const reasonLower = reason.toLowerCase();
  const isPromoAlert =
    alert.alertType === 'promo_approval' ||
    reasonLower.includes('promo code') ||
    reasonLower.includes('promo ');

  if (!isPromoAlert) return null;
  // Never recover or forward alerts tied to rejected/deleted/unauthorized actions
  if (
    reasonLower.includes('rejected') ||
    reasonLower.includes('deleted') ||
    reasonLower.includes('unauthorized')
  ) {
    return null;
  }

  const explicitMatch =
    reason.match(/promo\s+code\s+([A-Z0-9_-]{3,24})/i) ||
    reason.match(/\b([A-Z0-9_-]{2,22}BX)\b/i);
  if (!explicitMatch?.[1]) return null;

  const rawCode = sanitizePromoCode(explicitMatch[1]);
  const code = formatPromoCodeWithBX(rawCode);
  if (code.length < 4 || code.length > 24) return null;

  // Try to parse "— Name (Platform Handle)" suffix from standard alert reasons
  let requesterName = (alert.name || '').trim();
  let socialPlatform = 'Social Media';
  let socialHandle = '@creator';

  const detailsMatch = reason.match(/[—-]\s*([^(]+?)\s*\(([^)]+)\)\s*$/);
  if (detailsMatch) {
    if (detailsMatch[1]?.trim().length >= 2) {
      requesterName = detailsMatch[1].trim();
    }
    const socialParts = detailsMatch[2].trim().split(/\s+/);
    if (socialParts.length >= 2) {
      socialPlatform = socialParts[0].slice(0, 40);
      socialHandle = socialParts.slice(1).join(' ').slice(0, 160);
    } else if (socialParts.length === 1 && socialParts[0].length >= 2) {
      socialHandle = socialParts[0].slice(0, 160);
    }
  }

  if (requesterName.length < 2) {
    requesterName = (alert.email || 'Promo Creator').split('@')[0] || 'Promo Creator';
    if (requesterName.length < 2) requesterName = 'Promo Creator';
  }
  if (socialHandle.length < 2) {
    socialHandle = `@${requesterName.replace(/\s+/g, '').toLowerCase() || 'creator'}`;
  }

  return {
    code,
    requesterName: requesterName.slice(0, 100),
    socialPlatform: socialPlatform.slice(0, 40),
    socialHandle: socialHandle.slice(0, 160),
  };
}

/**
 * Builds a Firestore-rules-compliant clean promo document payload from any partial/legacy promo doc.
 */
export function buildNormalizedPendingPromoPayload(
  promo: Partial<PromoCodeRecord>,
  defaults: {
    defaultDiscountPercent: number;
    defaultCommissionZmw: number;
  }
) {
  const safeCode = formatPromoCodeWithBX(promo.code || 'PROMOBX');
  const rawName = String(promo.requesterName || '').trim();
  const safeName = (rawName.length >= 2 ? rawName : 'Promo Creator').slice(0, 100);
  const safeEmail = String(promo.requesterEmail || '').trim().slice(0, 160);
  const rawPhone = String(promo.requesterPhone || '').trim();
  const safePhone = (rawPhone.length >= 6 ? rawPhone : 'Pending Verify').slice(0, 32);
  const rawMomo = String(promo.momoNumber || '').trim();
  const safeMomo = (rawMomo.length >= 6 ? rawMomo : safePhone).slice(0, 32);
  const rawPlatform = String(promo.socialPlatform || '').trim();
  const safePlatform = (rawPlatform.length >= 2 ? rawPlatform : 'Social Media').slice(0, 40);
  const rawHandle = String(promo.socialHandle || '').trim();
  const safeHandle = (rawHandle.length >= 2 ? rawHandle : '@creator').slice(0, 160);
  const cleanLink = sanitizeSafeHttpUrl(promo.socialLink);
  const cleanEngagement = String(promo.engagementSummary || '').trim().slice(0, 160);
  const safeFollowers = Math.max(
    0,
    Math.min(100000000, Math.round(Number(promo.followersCount) || 0))
  );
  const safeDiscount = Math.max(
    0,
    Math.min(90, Math.round(Number(promo.discountPercent ?? defaults.defaultDiscountPercent) || 0))
  );
  const safeCommission = Math.max(
    0,
    Math.min(
      500,
      Math.round(Number(promo.commissionPerRideZmw ?? defaults.defaultCommissionZmw) || 0)
    )
  );
  const safePaidOut = Math.max(0, Math.min(1000000, Number(promo.paidOutZmw || 0) || 0));

  return {
    requesterUid: String(promo.requesterUid || '').trim(),
    requesterName: safeName,
    requesterEmail: safeEmail,
    requesterPhone: safePhone,
    momoNumber: safeMomo,
    socialPlatform: safePlatform,
    socialHandle: safeHandle,
    ...(cleanLink ? { socialLink: cleanLink } : {}),
    ...(cleanEngagement ? { engagementSummary: cleanEngagement } : {}),
    followersCount: safeFollowers,
    code: safeCode,
    discountPercent: safeDiscount,
    commissionPerRideZmw: safeCommission,
    paidOutZmw: safePaidOut,
    status: 'pending' as const,
    reviewedByAdmin: '',
    deactivationReason: '',
  };
}

export function loadQueuedPromoSubmissions(uid?: string): QueuedPromoSubmission[] {
  const raw = safeStorageGet(QUEUED_PROMO_STORAGE_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const list = parsed.filter(
      (item): item is QueuedPromoSubmission =>
        Boolean(item && typeof item === 'object' && typeof (item as QueuedPromoSubmission).code === 'string')
    );
    return uid ? list.filter((item) => item.uid === uid) : list;
  } catch {
    return [];
  }
}

export function saveQueuedPromoSubmission(item: QueuedPromoSubmission): void {
  const existing = loadQueuedPromoSubmissions();
  const next = [
    item,
    ...existing.filter((entry) => entry.uid !== item.uid && entry.code !== item.code),
  ].slice(0, 10);
  safeStorageSet(QUEUED_PROMO_STORAGE_KEY, JSON.stringify(next));
}

export function clearQueuedPromoSubmission(uid: string, code?: string): void {
  const existing = loadQueuedPromoSubmissions();
  const remaining = existing.filter(
    (entry) => entry.uid !== uid && (!code || entry.code !== code)
  );
  if (remaining.length === 0) {
    safeStorageRemove(QUEUED_PROMO_STORAGE_KEY);
  } else {
    safeStorageSet(QUEUED_PROMO_STORAGE_KEY, JSON.stringify(remaining));
  }
}
