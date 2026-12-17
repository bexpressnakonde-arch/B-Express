import { type FormEvent, useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  CheckCircle2,
  Clock,
  ExternalLink,
  Lock,
  Share2,
  Users,
} from 'lucide-react';
import {
  resolveSocialProfileUrl,
  sanitizePromoCode,
  sanitizeSafeHttpUrl,
} from '../data/nakondePlaces';
import { OperationType, db, handleFirestoreError } from '../firebase';
import { RealIcon } from './RealIcon';
import type { AppConfig, PromoCodeRecord } from '../types';

interface PromoCreatorsViewProps {
  user: User | null;
  config: AppConfig;
  onRequireAuth: () => void;
  onPromoCreated?: (promo: PromoCodeRecord) => void;
}

export function PromoCreatorsView({
  user,
  config,
  onRequireAuth,
  onPromoCreated,
}: PromoCreatorsViewProps) {
  const [myPromos, setMyPromos] = useState<PromoCodeRecord[]>([]);
  const [myPromosLimit, setMyPromosLimit] = useState(200);

  // Request Form State
  const [requesterName, setRequesterName] = useState(user?.displayName || '');
  const [requesterPhone, setRequesterPhone] = useState('');
  const [momoNumber, setMomoNumber] = useState('');
  const [socialPlatform, setSocialPlatform] = useState('TikTok');
  const [socialHandle, setSocialHandle] = useState('');
  const [socialLink, setSocialLink] = useState('');
  const [engagementSummary, setEngagementSummary] = useState('');
  const [followersCount, setFollowersCount] = useState('');
  const [desiredCode, setDesiredCode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formMsg, setFormMsg] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (user?.displayName && !requesterName) {
      setRequesterName(user.displayName);
    }
  }, [user?.displayName, requesterName]);

  const getCreatedAtMs = (ts: unknown): number => {
    if (typeof ts === 'number' && Number.isFinite(ts)) return ts;
    if (ts && typeof ts === 'object') {
      const maybe = ts as { toMillis?: () => number; seconds?: number };
      if (typeof maybe.toMillis === 'function') return maybe.toMillis();
      if (typeof maybe.seconds === 'number') return maybe.seconds * 1000;
    }
    return Number.MAX_SAFE_INTEGER;
  };

  // Listen to user's submitted promo codes (no composite index lag, unlimited via Load More)
  useEffect(() => {
    if (!user) {
      setMyPromos([]);
      return;
    }
    const q = query(
      collection(db, 'promo_codes'),
      where('requesterUid', '==', user.uid),
      limit(myPromosLimit)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<PromoCodeRecord, 'id'>),
        }));
        list.sort((a, b) => {
          const aPending = a.status === 'pending' ? 0 : 1;
          const bPending = b.status === 'pending' ? 0 : 1;
          if (aPending !== bPending) return aPending - bPending;
          return getCreatedAtMs(b.createdAt) - getCreatedAtMs(a.createdAt);
        });
        setMyPromos(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'promo_codes')
    );
    return unsub;
  }, [user, myPromosLimit]);

  const handleSubmitRequest = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) {
      onRequireAuth();
      return;
    }
    setFormError(null);
    setFormMsg(null);
    const cleanCode = sanitizePromoCode(desiredCode);
    const followers = Number(followersCount);

    const cleanName = requesterName.trim();
    const cleanPhone = requesterPhone.trim();
    const cleanMomo = momoNumber.trim();
    const cleanHandle = socialHandle.trim();

    if (cleanName.length < 2 || cleanPhone.length < 6 || cleanMomo.length < 6 || cleanHandle.length < 2) {
      setFormError('Please enter a valid full name, phone (6+ digits), Mobile Money number (6+ digits), and social handle.');
      return;
    }
    const cleanSocialLink = socialLink.trim() ? sanitizeSafeHttpUrl(socialLink) : null;
    if (socialLink.trim() && !cleanSocialLink) {
      setFormError('Please enter a valid profile link starting with https:// (e.g. https://tiktok.com/@yourname).');
      return;
    }
    if (cleanCode.length < 3) {
      setFormError('Promo code must be at least 3 letters/numbers (e.g. NAKONDE10).');
      return;
    }
    if (!Number.isFinite(followers) || followers < 0 || followers > 100000000) {
      setFormError('Enter a valid followers / subscribers count (0 or more).');
      return;
    }

    setSubmitting(true);
    try {
      const batch = writeBatch(db);
      const promoRef = doc(collection(db, 'promo_codes'));
      const alertRef = doc(collection(db, 'admin_alerts'));
      const safeEmail =
        user.email && user.email.trim().length >= 3
          ? user.email.trim().slice(0, 160)
          : 'creator@bexpress.zm';
      const alertReason =
        `New promo code ${cleanCode} pending approval — ${cleanName} (${socialPlatform} ${cleanHandle})`.slice(
          0,
          160
        );

      const promoBase = {
        requesterUid: user.uid,
        requesterName: cleanName.slice(0, 100),
        requesterEmail: (user.email || '').slice(0, 160),
        requesterPhone: cleanPhone.slice(0, 32),
        momoNumber: cleanMomo.slice(0, 32),
        socialPlatform,
        socialHandle: cleanHandle.slice(0, 160),
        ...(cleanSocialLink ? { socialLink: cleanSocialLink } : {}),
        ...(engagementSummary.trim()
          ? { engagementSummary: engagementSummary.trim().slice(0, 160) }
          : {}),
        followersCount: Math.round(followers),
        code: cleanCode,
        discountPercent: config.defaultPromoDiscountPercent,
        commissionPerRideZmw: config.defaultPromoCommissionZmw,
        paidOutZmw: 0,
        status: 'pending' as const,
        reviewedByAdmin: '',
      };

      const optimisticPromo: PromoCodeRecord = {
        id: promoRef.id,
        ...promoBase,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };

      batch.set(promoRef, {
        ...promoBase,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      batch.set(alertRef, {
        uid: user.uid,
        email: safeEmail,
        name: cleanName.slice(0, 100),
        photoUrl: (user.photoURL || '').slice(0, 500),
        reason: alertReason,
        alertType: 'promo_approval',
        read: false,
        createdAt: serverTimestamp(),
      });

      // Instant 0ms local & Admin pending handoff before server round-trip finishes
      setMyPromos((prev) => [optimisticPromo, ...prev.filter((p) => p.id !== optimisticPromo.id)]);
      onPromoCreated?.(optimisticPromo);

      try {
        await batch.commit();
      } catch (commitErr) {
        setMyPromos((prev) => prev.filter((p) => p.id !== optimisticPromo.id));
        throw commitErr;
      }

      setDesiredCode('');
      setFormMsg(
        `Promo code ${cleanCode} was sent instantly to Admin and now appears under Promo Codes Pending Approval. Once approved, it will turn green as Activated under Active Promo Codes Ready to Be Used.`
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'promo_codes');
    } finally {
      setSubmitting(false);
    }
  };

  const { pendingPromos, activePromos, inactivePromos } = useMemo(() => {
    const pending: PromoCodeRecord[] = [];
    const active: PromoCodeRecord[] = [];
    const inactive: PromoCodeRecord[] = [];
    for (const promo of myPromos) {
      if (promo.status === 'pending') pending.push(promo);
      else if (promo.status === 'active') active.push(promo);
      else inactive.push(promo);
    }
    return { pendingPromos: pending, activePromos: active, inactivePromos: inactive };
  }, [myPromos]);

  if (!config.promoCodesEnabled) {
    return (
      <div className="flex-1 bg-blue-50/40 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-blue-200 rounded-3xl p-8 text-center space-y-4">
          <div className="w-16 h-16 mx-auto rounded-2xl bg-white border border-blue-200 shadow-xs flex items-center justify-center p-2">
            <RealIcon name="shield" alt="Paused" tile={false} className="w-12 h-12" />
          </div>
          <h2 className="text-xl font-extrabold text-blue-950">Promo Codes Paused by Admin</h2>
          <p className="text-sm text-slate-600">
            Promo code applications and redemptions are currently paused in Admin settings.
          </p>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="flex-1 bg-blue-50/40 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-blue-200 rounded-3xl p-8 text-center space-y-5 shadow-sm">
          <div className="w-16 h-16 mx-auto rounded-2xl bg-white border border-blue-200 shadow-sm flex items-center justify-center p-2">
            <RealIcon name="promoGift" alt="Promo Creators" tile={false} className="w-12 h-12" />
          </div>
          <div>
            <h2 className="text-2xl font-extrabold text-blue-950">B-Express Promo Creators</h2>
            <p className="text-sm text-slate-600 mt-2">
              Have a large social media following in Nakonde? Sign in to request your own B-Express Promo Code for riders and drivers.
            </p>
          </div>
          <button
            type="button"
            onClick={onRequireAuth}
            className="w-full min-h-[48px] bg-blue-700 hover:bg-blue-800 text-white font-bold text-sm rounded-xl transition-colors"
          >
            Continue with Google
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 overflow-y-auto bg-blue-50/40 py-6 px-4 sm:px-6">
      <div className="max-w-5xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: Request Form */}
        <div className="lg:col-span-5 bg-white border border-blue-200 rounded-3xl p-6 space-y-4 shadow-xs h-fit">
          <div>
            <span className="text-xs font-bold uppercase tracking-wider text-blue-600">
              Influencer & Partner Program
            </span>
            <h2 className="text-xl font-extrabold text-blue-950 mt-0.5">
              Request a Promo Code
            </h2>
            <p className="text-xs text-slate-600 mt-1">
              Create unlimited promo codes — each code immediately appears as{' '}
              <span className="font-bold text-amber-800">Pending Approval</span> and sends a direct notification to Admin. Both riders and drivers get{' '}
              <span className="font-bold text-blue-800">{config.defaultPromoDiscountPercent}% off</span>. Active codes automatically deactivate after 30 days with no income generated.
            </p>
          </div>

          <form onSubmit={handleSubmitRequest} className="space-y-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Full Name *</label>
              <input
                type="text"
                required
                value={requesterName}
                onChange={(e) => setRequesterName(e.target.value)}
                className="w-full min-h-[42px] px-3.5 bg-blue-50/40 border border-blue-200 rounded-xl text-sm outline-none focus:border-blue-600"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Phone *</label>
                <input
                  type="tel"
                  required
                  value={requesterPhone}
                  onChange={(e) => setRequesterPhone(e.target.value)}
                  placeholder="0977 123 456"
                  className="w-full min-h-[42px] px-3 bg-blue-50/40 border border-blue-200 rounded-xl text-sm outline-none focus:border-blue-600"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Mobile Money No. *
                </label>
                <input
                  type="tel"
                  required
                  value={momoNumber}
                  onChange={(e) => setMomoNumber(e.target.value)}
                  placeholder="0977 123 456"
                  className="w-full min-h-[42px] px-3 bg-blue-50/40 border border-blue-200 rounded-xl text-sm outline-none focus:border-blue-600 font-mono"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Social Platform *
                </label>
                <select
                  value={socialPlatform}
                  onChange={(e) => setSocialPlatform(e.target.value)}
                  className="w-full min-h-[42px] px-3 bg-blue-50/40 border border-blue-200 rounded-xl text-sm outline-none focus:border-blue-600"
                >
                  <option value="TikTok">TikTok</option>
                  <option value="Facebook">Facebook</option>
                  <option value="Instagram">Instagram</option>
                  <option value="YouTube">YouTube</option>
                  <option value="WhatsApp / Other">WhatsApp / Other</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Followers / Subscribers *
                </label>
                <input
                  type="number"
                  required
                  min={0}
                  value={followersCount}
                  onChange={(e) => setFollowersCount(e.target.value)}
                  placeholder="e.g. 25000"
                  className="w-full min-h-[42px] px-3 bg-blue-50/40 border border-blue-200 rounded-xl text-sm outline-none focus:border-blue-600 font-mono"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Social Handle / Page Name *
              </label>
              <input
                type="text"
                required
                value={socialHandle}
                onChange={(e) => setSocialHandle(e.target.value)}
                placeholder="@nakondetrending"
                className="w-full min-h-[42px] px-3.5 bg-blue-50/40 border border-blue-200 rounded-xl text-sm outline-none focus:border-blue-600"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Social Media Profile Link (URL)
              </label>
              <input
                type="url"
                value={socialLink}
                onChange={(e) => setSocialLink(e.target.value)}
                placeholder="https://tiktok.com/@nakondetrending"
                className="w-full min-h-[42px] px-3.5 bg-blue-50/40 border border-blue-200 rounded-xl text-sm outline-none focus:border-blue-600"
              />
              <p className="text-[11px] text-slate-500 mt-0.5">
                Admin checks your live page link &amp; engagement before approval.
              </p>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Engagement Summary (Avg Views / Likes)
              </label>
              <input
                type="text"
                maxLength={160}
                value={engagementSummary}
                onChange={(e) => setEngagementSummary(e.target.value)}
                placeholder="e.g. Avg 15k views & 1,200 likes per video"
                className="w-full min-h-[42px] px-3.5 bg-blue-50/40 border border-blue-200 rounded-xl text-sm outline-none focus:border-blue-600"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Desired Promo Code *
              </label>
              <input
                type="text"
                required
                value={desiredCode}
                onChange={(e) => setDesiredCode(sanitizePromoCode(e.target.value))}
                placeholder="NAKONDE10"
                className="w-full min-h-[42px] px-3.5 bg-blue-50/40 border border-blue-200 rounded-xl text-sm font-mono font-extrabold uppercase outline-none focus:border-blue-600"
              />
              <p className="text-[11px] text-slate-500 mt-0.5">
                Note: Admin may adjust your promo code name before final approval.
              </p>
            </div>

            {formError && (
              <div className="bg-red-50 border border-red-200 text-red-800 text-xs rounded-xl px-3 py-2">
                {formError}
              </div>
            )}
            {formMsg && (
              <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold rounded-xl px-3 py-2">
                {formMsg}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full min-h-[46px] bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white font-extrabold text-sm rounded-xl transition-colors"
            >
              {submitting ? 'Submitting Request...' : 'Submit Promo Code Request'}
            </button>
          </form>
        </div>

        {/* Right: Categorized Promo Codes (Pending Approval & Active Ready to Use — Admin-Only Usage Tracking) */}
        <div className="lg:col-span-7 space-y-4">
          <div className="bg-white border border-blue-200 rounded-3xl p-6 space-y-5 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-lg font-extrabold text-blue-950">
                  Your Promo Codes ({myPromos.length})
                </h3>
                <p className="text-xs text-slate-500 mt-0.5 flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <span>
                    Usage counts and kilometers are tracked by B-Express Admins only.
                  </span>
                </p>
              </div>
              <div className="flex items-center gap-1.5 text-[11px] font-extrabold">
                <span className="px-2.5 py-1 rounded-lg bg-amber-100 text-amber-900 border border-amber-300">
                  Pending: {pendingPromos.length}
                </span>
                <span className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white">
                  Activated: {activePromos.length}
                </span>
              </div>
            </div>

            {myPromos.length === 0 ? (
              <p className="text-sm text-slate-500">
                You haven&apos;t created a promo code yet. Submit the form on the left — it goes straight to Admin under Promo Codes Pending Approval!
              </p>
            ) : (
              <div className="space-y-6">
                {/* Category 1: Promo Codes Pending Approval */}
                <div className="space-y-3">
                  <div className="flex items-center justify-between border-b border-amber-200 pb-2">
                    <h4 className="text-sm font-extrabold text-amber-950 flex items-center gap-1.5">
                      <Clock className="w-4 h-4 text-amber-700" />
                      Promo Codes Pending Approval ({pendingPromos.length})
                    </h4>
                    <span className="text-[11px] font-bold text-amber-800">
                      Sent directly to Admin
                    </span>
                  </div>

                  {pendingPromos.length === 0 ? (
                    <p className="text-xs text-slate-500 bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5">
                      No promo codes currently waiting for approval.
                    </p>
                  ) : (
                    <div className="space-y-3">
                      {pendingPromos.map((promo) => {
                        const safeUrl = resolveSocialProfileUrl(
                          promo.socialPlatform,
                          promo.socialHandle,
                          promo.socialLink
                        );
                        return (
                          <div
                            key={promo.id}
                            className="border-2 border-amber-300 bg-amber-50/50 rounded-2xl p-4 space-y-2.5"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div>
                                <div className="flex items-center gap-2 flex-wrap">
                                  <span className="text-lg font-mono font-extrabold text-blue-950">
                                    {promo.code}
                                  </span>
                                  <span className="text-[11px] font-extrabold uppercase px-2.5 py-0.5 rounded bg-amber-100 text-amber-900 border border-amber-300">
                                    Pending Approval
                                  </span>
                                </div>
                                <div className="text-xs text-slate-600 mt-1 flex flex-wrap items-center gap-2">
                                  <span className="inline-flex items-center gap-1">
                                    <Share2 className="w-3 h-3 text-blue-600" />
                                    {promo.socialPlatform} ({promo.socialHandle})
                                  </span>
                                  <span>·</span>
                                  <span className="inline-flex items-center gap-1 font-semibold text-blue-900">
                                    <Users className="w-3 h-3 text-blue-600" />
                                    {promo.followersCount.toLocaleString()} followers/subs
                                  </span>
                                  {safeUrl && (
                                    <a
                                      href={safeUrl}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="inline-flex items-center gap-1 text-blue-700 hover:underline font-semibold"
                                    >
                                      <ExternalLink className="w-3 h-3" />
                                      View Profile
                                    </a>
                                  )}
                                </div>
                              </div>
                              <div className="text-right text-xs">
                                <div className="font-bold text-blue-950">
                                  {promo.discountPercent}% Off (Riders &amp; Drivers)
                                </div>
                                <div className="text-slate-500 font-mono flex items-center justify-end gap-1 mt-0.5">
                                  <RealIcon name="phone" alt="MoMo" className="w-4 h-4" />
                                  MoMo: {promo.momoNumber}
                                </div>
                              </div>
                            </div>

                            <div className="bg-amber-100/80 border border-amber-300 rounded-xl px-3 py-2 text-xs font-semibold text-amber-950 flex items-center gap-2">
                              <Clock className="w-3.5 h-3.5 text-amber-800 shrink-0" />
                              <span>
                                Sent automatically to Admin for approval. Once approved, it turns green as Activated under Active Promo Codes Ready to Be Used.
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Category 2: Active Promo Codes — Ready to Be Used (Green) */}
                <div className="space-y-3">
                  <div className="flex items-center justify-between border-b border-emerald-200 pb-2">
                    <h4 className="text-sm font-extrabold text-emerald-900 flex items-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                      Active Promo Codes — Ready to Be Used ({activePromos.length})
                    </h4>
                    <span className="text-[11px] font-extrabold text-emerald-700">
                      Approved &amp; Live
                    </span>
                  </div>

                  {activePromos.length === 0 ? (
                    <p className="text-xs text-slate-500 bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5">
                      No activated promo codes yet. Approved codes will turn green here and be ready to share.
                    </p>
                  ) : (
                    <div className="space-y-3">
                      {activePromos.map((promo) => {
                        const safeUrl = resolveSocialProfileUrl(
                          promo.socialPlatform,
                          promo.socialHandle,
                          promo.socialLink
                        );
                        return (
                          <div
                            key={promo.id}
                            className="border-2 border-emerald-400 bg-emerald-50/75 rounded-2xl p-4 space-y-3 shadow-xs"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div>
                                <div className="flex items-center gap-2 flex-wrap">
                                  <span className="text-lg font-mono font-extrabold text-emerald-950">
                                    {promo.code}
                                  </span>
                                  <span className="text-[11px] font-extrabold uppercase px-2.5 py-0.5 rounded bg-emerald-600 text-white inline-flex items-center gap-1">
                                    <CheckCircle2 className="w-3 h-3" />
                                    Activated
                                  </span>
                                  <span className="text-[11px] font-extrabold px-2 py-0.5 rounded bg-emerald-100 text-emerald-900 border border-emerald-300">
                                    Ready to Be Used
                                  </span>
                                </div>
                                <div className="text-xs text-emerald-900/80 mt-1 flex flex-wrap items-center gap-2">
                                  <span className="inline-flex items-center gap-1">
                                    <Share2 className="w-3 h-3 text-emerald-700" />
                                    {promo.socialPlatform} ({promo.socialHandle})
                                  </span>
                                  <span>·</span>
                                  <span className="inline-flex items-center gap-1 font-semibold text-emerald-950">
                                    <Users className="w-3 h-3 text-emerald-700" />
                                    {promo.followersCount.toLocaleString()} followers/subs
                                  </span>
                                  {safeUrl && (
                                    <a
                                      href={safeUrl}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="inline-flex items-center gap-1 text-emerald-800 hover:underline font-semibold"
                                    >
                                      <ExternalLink className="w-3 h-3" />
                                      View Profile
                                    </a>
                                  )}
                                </div>
                              </div>

                              <div className="text-right text-xs">
                                <div className="font-extrabold text-emerald-900">
                                  {promo.discountPercent}% Off (Riders &amp; Drivers)
                                </div>
                                <div className="text-emerald-800/80 font-mono flex items-center justify-end gap-1 mt-0.5">
                                  <RealIcon name="phone" alt="MoMo" className="w-4 h-4" />
                                  MoMo: {promo.momoNumber}
                                </div>
                              </div>
                            </div>

                            <div className="bg-white/90 border border-emerald-300 rounded-xl px-3 py-2 text-xs text-emerald-900 font-semibold flex flex-wrap items-center justify-between gap-2">
                              <span>
                                Activated &amp; Ready to Be Used — share <span className="font-mono font-extrabold">{promo.code}</span> with riders &amp; drivers.
                              </span>
                              <span className="text-[11px] font-medium text-emerald-800">
                                Auto-deactivates after 30 days with no income
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Category 3: Deactivated / Rejected Promo Codes (Only if present) */}
                {inactivePromos.length > 0 && (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between border-b border-red-200 pb-2">
                      <h4 className="text-sm font-extrabold text-red-900">
                        Deactivated / Rejected Promo Codes ({inactivePromos.length})
                      </h4>
                    </div>
                    <div className="space-y-2.5">
                      {inactivePromos.map((promo) => (
                        <div
                          key={promo.id}
                          className="border border-red-200 bg-red-50/30 rounded-2xl p-4 space-y-2"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-base font-mono font-extrabold text-slate-900">
                                {promo.code}
                              </span>
                              <span className="text-[11px] font-extrabold uppercase px-2 py-0.5 rounded bg-red-100 text-red-800">
                                {promo.status === 'paused'
                                  ? promo.deactivationReason
                                    ? 'Deactivated (30d No Income)'
                                    : 'Deactivated / Paused'
                                  : 'Rejected'}
                              </span>
                            </div>
                            <span className="text-xs text-slate-500 font-mono">
                              MoMo: {promo.momoNumber}
                            </span>
                          </div>
                          {promo.status === 'paused' && promo.deactivationReason && (
                            <div className="text-xs font-semibold text-red-800">
                              {promo.deactivationReason}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {myPromos.length >= myPromosLimit && (
                  <button
                    type="button"
                    onClick={() => setMyPromosLimit((prev) => prev + 200)}
                    className="w-full min-h-[42px] bg-blue-50 hover:bg-blue-100 border border-blue-200 text-blue-900 font-extrabold text-xs rounded-xl transition-colors"
                  >
                    Load More Promo Codes (+200)
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
