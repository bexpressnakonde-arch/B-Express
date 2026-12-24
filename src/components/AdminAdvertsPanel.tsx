import { type ChangeEvent, type FormEvent, useEffect, useMemo, useState } from 'react';
import {
  addDoc,
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  Calendar,
  Film,
  Image as ImageIcon,
  PauseCircle,
  Pencil,
  PlayCircle,
  Plus,
  RefreshCw,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  DEFAULT_ADVERT_MONTHLY_FEE_ZMW,
  DEFAULT_ADVERT_WEEKLY_FEE_ZMW,
  SEVEN_DAYS_MS,
  THIRTY_DAYS_MS,
  calculateAdvertPercentFree,
  compressImageToDataUrl,
  getYouTubeEmbedUrl,
  sanitizeAdvertPhotoUrl,
  sanitizeAdvertVideoUrl,
  sanitizeSafeHttpUrl,
} from '../data/nakondePlaces';
import { OperationType, db, handleFirestoreError } from '../firebase';
import {
  commitDeletesInSafeChunks,
  formatDeleteErrorMessage,
} from '../utils/firestoreDelete';
import type {
  AdvertSubscriptionPlan,
  HomepageAdvert,
  HomepageAdvertCategory,
} from '../types';
import { SubscriptionCalendar } from './SubscriptionCalendar';

interface AdminAdvertsPanelProps {
  adverts: HomepageAdvert[];
  adminEmail: string;
  nowMs: number;
  onStatusMessage: (msg: string) => void;
}

function toDateInputValue(ms: number): string {
  const d = new Date(ms);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function parseDateInputMs(value: string): number {
  const parts = value.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) {
    return Date.now();
  }
  const now = new Date();
  const chosen = new Date(parts[0], parts[1] - 1, parts[2], now.getHours(), now.getMinutes(), 0, 0);
  return chosen.getTime();
}

export function AdminAdvertsPanel({
  adverts,
  adminEmail,
  nowMs,
  onStatusMessage,
}: AdminAdvertsPanelProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<HomepageAdvertCategory>('seller_advert');
  const [formerPriceZmw, setFormerPriceZmw] = useState('');
  const [newPriceZmw, setNewPriceZmw] = useState('');
  const [priceOrOffer, setPriceOrOffer] = useState('');
  const [sellerName, setSellerName] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [locationLabel, setLocationLabel] = useState('Nakonde Town');
  const [details, setDetails] = useState('');
  const [photoUrl, setPhotoUrl] = useState('');
  const [videoUrl, setVideoUrl] = useState('');
  const [ctaLabel, setCtaLabel] = useState('');
  const [ctaUrl, setCtaUrl] = useState('');
  const [subscriptionPlan, setSubscriptionPlan] = useState<AdvertSubscriptionPlan>('weekly');
  const [subscriptionFeeZmw, setSubscriptionFeeZmw] = useState<string>(
    String(DEFAULT_ADVERT_WEEKLY_FEE_ZMW)
  );
  const [startDateInput, setStartDateInput] = useState(() => toDateInputValue(Date.now()));
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [filter, setFilter] = useState<'all' | 'active' | 'paused' | 'expired'>('all');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [confirmDeleteAllExpired, setConfirmDeleteAllExpired] = useState(false);
  const [deletingExpiredBatch, setDeletingExpiredBatch] = useState(false);

  // Auto-expire adverts once their 7-day or 30-day calendar window completes
  useEffect(() => {
    const expired = adverts.filter(
      (ad) => ad.status === 'active' && ad.endDate > 0 && nowMs >= ad.endDate
    );
    if (expired.length === 0) return;
    const batch = writeBatch(db);
    for (const ad of expired) {
      batch.update(doc(db, 'homepage_adverts', ad.id), {
        status: 'expired',
        updatedAt: serverTimestamp(),
      });
    }
    void batch.commit().catch(() => {});
  }, [adverts, nowMs]);

  const activeLiveCount = useMemo(
    () => adverts.filter((a) => a.status === 'active' && a.endDate > nowMs).length,
    [adverts, nowMs]
  );

  const advertRevenueStats = useMemo(() => {
    let activeFeeZmw = 0;
    let totalRecordedFeeZmw = 0;
    for (const ad of adverts) {
      const fee = typeof ad.subscriptionFeeZmw === 'number' && ad.subscriptionFeeZmw > 0 ? ad.subscriptionFeeZmw : 0;
      totalRecordedFeeZmw += fee;
      if (ad.status === 'active' && ad.endDate > nowMs) {
        activeFeeZmw += fee;
      }
    }
    return { activeFeeZmw, totalRecordedFeeZmw };
  }, [adverts, nowMs]);

  const filteredAdverts = useMemo(() => {
    return adverts.filter((a) => {
      const isExpired = a.status === 'expired' || (a.status === 'active' && a.endDate <= nowMs);
      if (filter === 'active') return a.status === 'active' && a.endDate > nowMs;
      if (filter === 'paused') return a.status === 'paused';
      if (filter === 'expired') return isExpired;
      return true;
    });
  }, [adverts, filter, nowMs]);

  const previewStartMs = useMemo(() => parseDateInputMs(startDateInput), [startDateInput]);
  const previewDurationMs = subscriptionPlan === 'monthly' ? THIRTY_DAYS_MS : SEVEN_DAYS_MS;
  const previewEndMs = previewStartMs + previewDurationMs;

  const livePricingPreview = useMemo(() => {
    const f = formerPriceZmw.trim() === '' ? undefined : Number(formerPriceZmw);
    const n = newPriceZmw.trim() === '' ? undefined : Number(newPriceZmw);
    const validFormer = typeof f === 'number' && Number.isFinite(f) && f >= 0 ? f : undefined;
    const validNew = typeof n === 'number' && Number.isFinite(n) && n >= 0 ? n : undefined;
    const percentFree = calculateAdvertPercentFree(validFormer, validNew);
    const savedZmw =
      validFormer !== undefined && validNew !== undefined && validFormer > validNew
        ? Math.round((validFormer - validNew) * 100) / 100
        : null;
    return { validFormer, validNew, percentFree, savedZmw };
  }, [formerPriceZmw, newPriceZmw]);

  const getDefaultFeeForPlan = (
    plan: AdvertSubscriptionPlan,
    adCategory: HomepageAdvertCategory
  ): number => {
    if (adCategory !== 'seller_advert') return 0;
    return plan === 'monthly' ? DEFAULT_ADVERT_MONTHLY_FEE_ZMW : DEFAULT_ADVERT_WEEKLY_FEE_ZMW;
  };

  const resetForm = () => {
    setEditingId(null);
    setTitle('');
    setCategory('seller_advert');
    setFormerPriceZmw('');
    setNewPriceZmw('');
    setPriceOrOffer('');
    setSellerName('');
    setContactPhone('');
    setLocationLabel('Nakonde Town');
    setDetails('');
    setPhotoUrl('');
    setVideoUrl('');
    setCtaLabel('');
    setCtaUrl('');
    setSubscriptionPlan('weekly');
    setSubscriptionFeeZmw(String(DEFAULT_ADVERT_WEEKLY_FEE_ZMW));
    setStartDateInput(toDateInputValue(Date.now()));
    setFormError(null);
  };

  const handleLoadForEdit = (ad: HomepageAdvert) => {
    setEditingId(ad.id);
    setTitle(ad.title);
    setCategory(ad.category);
    setFormerPriceZmw(
      typeof ad.formerPriceZmw === 'number' && Number.isFinite(ad.formerPriceZmw)
        ? String(ad.formerPriceZmw)
        : ''
    );
    setNewPriceZmw(
      typeof ad.newPriceZmw === 'number' && Number.isFinite(ad.newPriceZmw)
        ? String(ad.newPriceZmw)
        : ''
    );
    setPriceOrOffer(ad.priceOrOffer || '');
    setSellerName(ad.sellerName || '');
    setContactPhone(ad.contactPhone || '');
    setLocationLabel(ad.locationLabel || 'Nakonde Town');
    setDetails(ad.details || '');
    setPhotoUrl(ad.photoUrl || '');
    setVideoUrl(ad.videoUrl || '');
    setCtaLabel(ad.ctaLabel || '');
    setCtaUrl(ad.ctaUrl || '');
    const plan = ad.subscriptionPlan === 'monthly' ? 'monthly' : 'weekly';
    setSubscriptionPlan(plan);
    setSubscriptionFeeZmw(
      String(
        typeof ad.subscriptionFeeZmw === 'number'
          ? ad.subscriptionFeeZmw
          : getDefaultFeeForPlan(plan, ad.category)
      )
    );
    setStartDateInput(toDateInputValue(ad.startDate || Date.now()));
    setFormError(null);
  };

  const handlePhotoUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFormError(null);
    setUploadingMedia(true);
    try {
      let compressed = await compressImageToDataUrl(file, 720, 0.72);
      if (compressed.length > 180000) {
        compressed = await compressImageToDataUrl(file, 520, 0.56);
      }
      if (compressed.length > 200000) {
        setFormError('Photo is still too large. Please pick a smaller photo or paste a photo link.');
        return;
      }
      setPhotoUrl(compressed);
    } catch {
      setFormError('Could not read that image file. Try a JPG or PNG photo.');
    } finally {
      setUploadingMedia(false);
      e.target.value = '';
    }
  };

  const handleShortVideoUpload = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFormError(null);
    if (!file.type.startsWith('video/')) {
      setFormError('Please select a valid short MP4 or WebM video clip.');
      e.target.value = '';
      return;
    }
    // Keep uploaded video compact (< 380KB raw -> ~510KB base64) to stay safely inside Firestore's 1MB doc cap
    if (file.size > 380 * 1024) {
      setFormError(
        'Short uploaded video clips must be under 380 KB (about 3–6 seconds compressed). For longer videos, paste a direct HTTPS video or YouTube Shorts link below.'
      );
      e.target.value = '';
      return;
    }
    setUploadingMedia(true);
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      if (result.startsWith('data:video/') && result.length <= 560000) {
        setVideoUrl(result);
      } else {
        setFormError('Video clip exceeded storage limit. Paste a direct HTTPS video or YouTube Shorts link instead.');
      }
      setUploadingMedia(false);
    };
    reader.onerror = () => {
      setFormError('Failed to read the selected video file.');
      setUploadingMedia(false);
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const cleanTitle = title.trim().slice(0, 110);
    const cleanSeller = sellerName.trim().slice(0, 90);
    const cleanDetails = details.trim().slice(0, 400);
    const cleanPrice = priceOrOffer.trim().slice(0, 40);
    const cleanPhone = contactPhone.trim().slice(0, 32);
    const cleanLocation = locationLabel.trim().slice(0, 100);
    const cleanCtaLabel = ctaLabel.trim().slice(0, 40);

    if (cleanTitle.length < 3) {
      setFormError('Enter an advert or promotion title (at least 3 characters).');
      return;
    }
    if (cleanSeller.length < 2) {
      setFormError('Enter the seller, shop, or promoter name.');
      return;
    }
    if (cleanDetails.length < 8) {
      setFormError('Add short details about the item or promotion (at least 8 characters).');
      return;
    }

    const cleanPhoto = photoUrl.trim() ? sanitizeAdvertPhotoUrl(photoUrl) : '';
    if (photoUrl.trim() && !cleanPhoto) {
      setFormError('Photo must be a valid https:// image link or an uploaded photo.');
      return;
    }

    const cleanVideo = videoUrl.trim() ? sanitizeAdvertVideoUrl(videoUrl) : '';
    if (videoUrl.trim() && !cleanVideo) {
      setFormError('Short video must be a valid https:// video / YouTube Shorts link or an uploaded clip.');
      return;
    }

    const cleanCtaUrl = ctaUrl.trim() ? sanitizeSafeHttpUrl(ctaUrl) || '' : '';
    if (ctaUrl.trim() && !cleanCtaUrl) {
      setFormError('External button link must start with https:// or http://.');
      return;
    }

    let cleanFormerPrice: number | undefined;
    if (formerPriceZmw.trim() !== '') {
      const parsedFormer = Number(formerPriceZmw);
      if (!Number.isFinite(parsedFormer) || parsedFormer < 0 || parsedFormer > 10000000) {
        setFormError('Former price (Was) must be a valid amount between K0 and K10,000,000.');
        return;
      }
      cleanFormerPrice = Math.round(parsedFormer * 100) / 100;
    }

    let cleanNewPrice: number | undefined;
    if (newPriceZmw.trim() !== '') {
      const parsedNew = Number(newPriceZmw);
      if (!Number.isFinite(parsedNew) || parsedNew < 0 || parsedNew > 10000000) {
        setFormError('New price (Now) must be a valid amount between K0 and K10,000,000.');
        return;
      }
      cleanNewPrice = Math.round(parsedNew * 100) / 100;
    }

    if (
      cleanFormerPrice !== undefined &&
      cleanNewPrice !== undefined &&
      cleanNewPrice > cleanFormerPrice
    ) {
      setFormError('New price (Now) cannot be higher than the Former price (Was).');
      return;
    }

    const effectivePriceOrOffer =
      cleanPrice || (cleanNewPrice !== undefined ? `K${cleanNewPrice.toLocaleString()}` : '');

    const parsedFee = Number(subscriptionFeeZmw === '' ? 0 : subscriptionFeeZmw);
    if (!Number.isFinite(parsedFee) || parsedFee < 0 || parsedFee > 100000) {
      setFormError('Subscription fee in ZMW must be between K0 and K100,000.');
      return;
    }
    const cleanFeeZmw = Math.round(parsedFee);

    const startMs = parseDateInputMs(startDateInput);
    const endMs = startMs + (subscriptionPlan === 'monthly' ? THIRTY_DAYS_MS : SEVEN_DAYS_MS);
    const computedPct = calculateAdvertPercentFree(cleanFormerPrice, cleanNewPrice);

    setSaving(true);
    try {
      const basePayload = {
        title: cleanTitle,
        category,
        priceOrOffer: effectivePriceOrOffer,
        sellerName: cleanSeller,
        contactPhone: cleanPhone,
        locationLabel: cleanLocation,
        details: cleanDetails,
        photoUrl: cleanPhoto,
        videoUrl: cleanVideo,
        ctaLabel: cleanCtaLabel,
        ctaUrl: cleanCtaUrl,
        subscriptionPlan,
        subscriptionFeeZmw: cleanFeeZmw,
        startDate: startMs,
        endDate: endMs,
        status: 'active' as const,
        createdBy: adminEmail,
        updatedAt: serverTimestamp(),
      };

      const pctNote = computedPct !== null ? ` · ${computedPct}% FREE` : '';

      if (editingId) {
        await updateDoc(doc(db, 'homepage_adverts', editingId), {
          ...basePayload,
          formerPriceZmw: cleanFormerPrice !== undefined ? cleanFormerPrice : deleteField(),
          newPriceZmw: cleanNewPrice !== undefined ? cleanNewPrice : deleteField(),
        });
        onStatusMessage(
          `Updated promotion advert "${cleanTitle}" (${subscriptionPlan === 'monthly' ? '30 Days' : '7 Days'}${pctNote}).`
        );
      } else {
        await addDoc(collection(db, 'homepage_adverts'), {
          ...basePayload,
          ...(cleanFormerPrice !== undefined ? { formerPriceZmw: cleanFormerPrice } : {}),
          ...(cleanNewPrice !== undefined ? { newPriceZmw: cleanNewPrice } : {}),
          createdAt: serverTimestamp(),
        });
        onStatusMessage(
          `Published "${cleanTitle}" live to Promotion · Local Adverts (${subscriptionPlan === 'monthly' ? '30-Day' : '7-Day'}${pctNote})!`
        );
      }
      resetForm();
    } catch (err) {
      handleFirestoreError(err, editingId ? OperationType.UPDATE : OperationType.CREATE, 'homepage_adverts');
    } finally {
      setSaving(false);
    }
  };

  const handleTogglePause = async (ad: HomepageAdvert) => {
    const nextStatus = ad.status === 'paused' ? 'active' : 'paused';
    try {
      await updateDoc(doc(db, 'homepage_adverts', ad.id), {
        status: nextStatus,
        updatedAt: serverTimestamp(),
      });
      onStatusMessage(`Advert "${ad.title}" is now ${nextStatus.toUpperCase()}.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `homepage_adverts/${ad.id}`);
    }
  };

  const handleRenewAdvert = async (ad: HomepageAdvert, plan: AdvertSubscriptionPlan) => {
    const startMs = Date.now();
    const endMs = startMs + (plan === 'monthly' ? THIRTY_DAYS_MS : SEVEN_DAYS_MS);
    const renewedFeeZmw = getDefaultFeeForPlan(plan, ad.category);
    try {
      await updateDoc(doc(db, 'homepage_adverts', ad.id), {
        subscriptionPlan: plan,
        subscriptionFeeZmw: renewedFeeZmw,
        startDate: startMs,
        endDate: endMs,
        status: 'active',
        updatedAt: serverTimestamp(),
      });
      onStatusMessage(
        `Renewed "${ad.title}" for ${plan === 'monthly' ? '30 Days' : '7 Days'} (K${renewedFeeZmw}) starting today.`
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `homepage_adverts/${ad.id}`);
    }
  };

  const handleDeleteAdvert = async (ad: HomepageAdvert) => {
    try {
      await deleteDoc(doc(db, 'homepage_adverts', ad.id));
      setConfirmDeleteId(null);
      if (editingId === ad.id) resetForm();
      onStatusMessage(`Permanently deleted homepage advert "${ad.title}".`);
    } catch (err) {
      setConfirmDeleteId(null);
      onStatusMessage(formatDeleteErrorMessage(err, `advert "${ad.title}"`));
      console.error('Delete advert failed:', err);
    }
  };

  const expiredAdvertsList = useMemo(
    () =>
      adverts.filter(
        (a) => a.status === 'expired' || (a.status === 'active' && a.endDate <= nowMs)
      ),
    [adverts, nowMs]
  );

  const handleDeleteAllExpiredAdverts = async () => {
    setDeletingExpiredBatch(true);
    try {
      const now = Date.now();
      let totalDeleted = 0;
      const deletedIds = new Set<string>();

      for (let round = 0; round < 5; round++) {
        const snap = await getDocs(query(collection(db, 'homepage_adverts'), limit(300)));
        const expiredDocs = snap.docs.filter((d) => {
          const data = d.data() as Partial<HomepageAdvert>;
          return (
            data.status === 'expired' ||
            (data.status === 'active' && typeof data.endDate === 'number' && data.endDate <= now)
          );
        });
        if (expiredDocs.length === 0) break;
        const refs = expiredDocs.map((d) => {
          deletedIds.add(d.id);
          return doc(db, 'homepage_adverts', d.id);
        });
        const res = await commitDeletesInSafeChunks(refs);
        totalDeleted += res.deletedCount;
        if (res.deletedCount === 0 || expiredDocs.length < 300) break;
      }

      setConfirmDeleteAllExpired(false);
      if (editingId && deletedIds.has(editingId)) {
        resetForm();
      }
      onStatusMessage(
        totalDeleted > 0
          ? `Permanently deleted all ${totalDeleted} expired homepage advert${totalDeleted === 1 ? '' : 's'} from the system.`
          : 'No expired homepage adverts remain in the system.'
      );
    } catch (err) {
      setConfirmDeleteAllExpired(false);
      onStatusMessage(formatDeleteErrorMessage(err, 'expired homepage adverts'));
      console.error('Delete expired adverts failed:', err);
    } finally {
      setDeletingExpiredBatch(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header & Live Homepage Rotation Status */}
      <div className="bg-white border border-blue-200 rounded-2xl p-5 shadow-xs flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-extrabold text-blue-950">
            Homepage Adverts &amp; Rider/Customer Promotions
          </h2>
          <p className="text-xs text-slate-600 mt-1">
            Publish seller product adverts or B-Express promotions with a photo, short video, details, and a 7-day or 30-day calendar subscription. Adverts rotate automatically every 6 seconds strictly on the Home Page (never in other panels).
          </p>
        </div>
        <div className="flex flex-wrap items-stretch gap-3 shrink-0">
          <div className="bg-blue-50 border border-blue-200 rounded-xl px-4 py-2.5 text-right">
            <div className="text-[11px] font-bold text-blue-800">Home Page Rotation</div>
            <div className="text-base font-mono font-extrabold text-blue-950 tabular-nums">
              {activeLiveCount} Custom · {Math.max(3, activeLiveCount)} Live Slots
            </div>
            <div className="text-[11px] text-slate-600">
              {activeLiveCount < 3
                ? `Add ${3 - activeLiveCount} more to fill all 3 custom slots`
                : `All ${activeLiveCount} adverts rotating automatically`}
            </div>
          </div>
          <div className="bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-2.5 text-right">
            <div className="text-[11px] font-bold text-emerald-800">Advert Fees (ZMW)</div>
            <div className="text-base font-mono font-extrabold text-emerald-950 tabular-nums">
              K{advertRevenueStats.activeFeeZmw.toLocaleString()} Active
            </div>
            <div className="text-[11px] text-emerald-700 font-mono tabular-nums">
              K{advertRevenueStats.totalRecordedFeeZmw.toLocaleString()} Total Recorded
            </div>
          </div>
        </div>
      </div>

      {/* Add / Edit Advert Form */}
      <form
        onSubmit={handleSubmit}
        className="bg-white border border-blue-200 rounded-2xl p-5 shadow-xs space-y-5"
      >
        <div className="flex items-center justify-between gap-2 border-b border-blue-100 pb-3">
          <div className="flex items-center gap-2">
            <Plus className="w-4 h-4 text-blue-700" />
            <h3 className="text-sm font-extrabold text-blue-950">
              {editingId ? 'Edit Homepage Advert' : 'Add New Homepage Advert or Promotion'}
            </h3>
          </div>
          {editingId && (
            <button
              type="button"
              onClick={resetForm}
              className="text-xs font-bold text-slate-600 hover:text-blue-900 inline-flex items-center gap-1"
            >
              <X className="w-3.5 h-3.5" />
              Cancel Edit
            </button>
          )}
        </div>

        {formError && (
          <div className="bg-red-50 border border-red-200 text-red-700 text-xs font-bold rounded-xl px-3.5 py-2.5">
            {formError}
          </div>
        )}

        {/* Audience / Advert Type Selector */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          {(
            [
              {
                id: 'seller_advert',
                label: 'Seller / Item For Sale',
                desc: 'Local shops, phones, cars, goods',
              },
              {
                id: 'customer_promo',
                label: 'Customer Promotion',
                desc: 'Discounts & offers for passengers',
              },
              {
                id: 'driver_promo',
                label: 'Rider / Driver Promo',
                desc: 'Incentives for bikes, cars & trucks',
              },
            ] as const
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => {
                setCategory(opt.id);
                if (!editingId) {
                  setSubscriptionFeeZmw(String(getDefaultFeeForPlan(subscriptionPlan, opt.id)));
                }
              }}
              className={`p-3 rounded-xl border text-left transition-colors ${
                category === opt.id
                  ? 'bg-blue-700 border-blue-700 text-white shadow-xs'
                  : 'bg-blue-50/40 border-blue-200 text-blue-950 hover:bg-blue-50'
              }`}
            >
              <div className="text-xs font-extrabold">{opt.label}</div>
              <div
                className={`text-[11px] mt-0.5 ${
                  category === opt.id ? 'text-blue-100' : 'text-slate-500'
                }`}
              >
                {opt.desc}
              </div>
            </button>
          ))}
        </div>

        {/* Core Advert Details */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
          <div className="lg:col-span-2">
            <label className="block text-xs font-bold text-blue-950 mb-1">
              Advert / Promotion Title *
            </label>
            <input
              type="text"
              required
              maxLength={110}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Fresh Maize & Groceries — Wholesale Nakonde Market"
              className="w-full min-h-[42px] px-3 bg-blue-50/40 border border-blue-200 rounded-xl text-xs font-medium outline-none focus:bg-white focus:border-blue-600"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-blue-950 mb-1">
              Optional Extra Tag
            </label>
            <input
              type="text"
              maxLength={40}
              value={priceOrOffer}
              onChange={(e) => setPriceOrOffer(e.target.value)}
              placeholder="Auto-fills from New Price if blank"
              className="w-full min-h-[42px] px-3 bg-blue-50/40 border border-blue-200 rounded-xl text-xs font-mono font-bold outline-none focus:bg-white focus:border-blue-600"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-blue-950 mb-1">
              Seller / Business / Promoter Name *
            </label>
            <input
              type="text"
              required
              maxLength={90}
              value={sellerName}
              onChange={(e) => setSellerName(e.target.value)}
              placeholder="e.g. Chisomo Electronics Nakonde"
              className="w-full min-h-[42px] px-3 bg-blue-50/40 border border-blue-200 rounded-xl text-xs font-medium outline-none focus:bg-white focus:border-blue-600"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-blue-950 mb-1">
              Seller Contact Phone (Optional)
            </label>
            <input
              type="tel"
              maxLength={32}
              value={contactPhone}
              onChange={(e) => setContactPhone(e.target.value)}
              placeholder="Seller phone (Admin number is hidden on Promotion)"
              className="w-full min-h-[42px] px-3 bg-blue-50/40 border border-blue-200 rounded-xl text-xs font-mono outline-none focus:bg-white focus:border-blue-600"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-blue-950 mb-1">
              Location in Nakonde
            </label>
            <input
              type="text"
              maxLength={100}
              value={locationLabel}
              onChange={(e) => setLocationLabel(e.target.value)}
              placeholder="e.g. Nakonde Market / Border Road"
              className="w-full min-h-[42px] px-3 bg-blue-50/40 border border-blue-200 rounded-xl text-xs outline-none focus:bg-white focus:border-blue-600"
            />
          </div>
        </div>

        {/* Promotion Pricing: Former Price (Was) -> New Price (Now) with Auto % FREE Detection */}
        <div className="bg-emerald-50/60 border border-emerald-200 rounded-2xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs font-extrabold text-emerald-950">
              Promotion Pricing · Former Price (Was) &amp; New Price (Now)
            </div>
            <div className="text-[11px] font-semibold text-emerald-800">
              System automatically detects % removed (e.g. 5% FREE, 10% FREE)
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
            <div>
              <label className="block text-[11px] font-bold text-blue-950 mb-1">
                Former Price — Was (K)
              </label>
              <input
                type="number"
                min={0}
                max={10000000}
                step="any"
                value={formerPriceZmw}
                onChange={(e) => setFormerPriceZmw(e.target.value)}
                placeholder="e.g. 500"
                className="w-full min-h-[44px] px-3 bg-white border border-emerald-200 rounded-xl text-xs font-mono font-bold tabular-nums outline-none focus:border-emerald-600"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold text-blue-950 mb-1">
                New Price — Now (K)
              </label>
              <input
                type="number"
                min={0}
                max={10000000}
                step="any"
                value={newPriceZmw}
                onChange={(e) => setNewPriceZmw(e.target.value)}
                placeholder="e.g. 450"
                className="w-full min-h-[44px] px-3 bg-white border border-emerald-200 rounded-xl text-xs font-mono font-extrabold text-blue-950 tabular-nums outline-none focus:border-emerald-600"
              />
            </div>

            <div className="min-h-[44px] px-3.5 py-2 rounded-xl bg-white border border-emerald-200 flex items-center justify-between gap-2">
              {livePricingPreview.percentFree !== null ? (
                <>
                  <div>
                    <div className="text-[10px] font-bold text-slate-500 uppercase tracking-wide">
                      Auto-Detected
                    </div>
                    {livePricingPreview.savedZmw !== null && (
                      <div className="text-[11px] font-mono text-slate-600 tabular-nums">
                        Saves K{livePricingPreview.savedZmw.toLocaleString()}
                      </div>
                    )}
                  </div>
                  <span className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white font-mono font-extrabold text-xs tabular-nums whitespace-nowrap">
                    {livePricingPreview.percentFree}% FREE
                  </span>
                </>
              ) : (
                <span className="text-[11px] text-slate-500 leading-snug">
                  Enter Former Price &gt; New Price to show <strong className="text-emerald-700">% FREE</strong> automatically.
                </span>
              )}
            </div>
          </div>
        </div>

        <div>
          <label className="block text-xs font-bold text-blue-950 mb-1">
            Short Details / Description *
          </label>
          <textarea
            required
            rows={2}
            maxLength={400}
            value={details}
            onChange={(e) => setDetails(e.target.value)}
            placeholder="Describe what is being sold or the promotion terms so customers on the Home page can contact immediately..."
            className="w-full px-3 py-2.5 bg-blue-50/40 border border-blue-200 rounded-xl text-xs outline-none focus:bg-white focus:border-blue-600"
          />
        </div>

        {/* Media Uploaders: Short Photo + Short Video */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Photo Box */}
          <div className="border border-blue-200 rounded-xl p-3.5 space-y-2.5 bg-slate-50/60">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-extrabold text-blue-950 inline-flex items-center gap-1.5">
                <ImageIcon className="w-4 h-4 text-blue-700" />
                Advert Photo (Upload or Link)
              </span>
              {photoUrl && (
                <button
                  type="button"
                  onClick={() => setPhotoUrl('')}
                  className="text-[11px] font-bold text-red-600 hover:underline"
                >
                  Clear Photo
                </button>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <label className="min-h-[38px] px-3 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors">
                <Upload className="w-3.5 h-3.5" />
                <span>{uploadingMedia ? 'Processing...' : 'Upload Photo'}</span>
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) => void handlePhotoUpload(e)}
                  className="hidden"
                />
              </label>
              <input
                type="url"
                value={photoUrl.startsWith('data:image/') ? '' : photoUrl}
                onChange={(e) => setPhotoUrl(e.target.value)}
                placeholder="Or paste https:// photo URL"
                className="flex-1 min-w-[160px] min-h-[38px] px-3 bg-white border border-blue-200 rounded-lg text-xs outline-none focus:border-blue-600"
              />
            </div>
            {photoUrl && sanitizeAdvertPhotoUrl(photoUrl) && (
              <img
                src={sanitizeAdvertPhotoUrl(photoUrl)}
                alt="Advert photo preview"
                referrerPolicy="no-referrer"
                className="w-full h-32 object-cover rounded-lg border border-blue-200"
              />
            )}
          </div>

          {/* Short Video Box */}
          <div className="border border-blue-200 rounded-xl p-3.5 space-y-2.5 bg-slate-50/60">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-extrabold text-blue-950 inline-flex items-center gap-1.5">
                <Film className="w-4 h-4 text-emerald-700" />
                Short Video (Upload Clip or HTTPS / YouTube Shorts)
              </span>
              {videoUrl && (
                <button
                  type="button"
                  onClick={() => setVideoUrl('')}
                  className="text-[11px] font-bold text-red-600 hover:underline"
                >
                  Clear Video
                </button>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <label className="min-h-[38px] px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors">
                <Upload className="w-3.5 h-3.5" />
                <span>Upload Clip (&lt;380KB)</span>
                <input
                  type="file"
                  accept="video/mp4,video/webm,video/quicktime"
                  onChange={handleShortVideoUpload}
                  className="hidden"
                />
              </label>
              <input
                type="url"
                value={videoUrl.startsWith('data:video/') ? '' : videoUrl}
                onChange={(e) => setVideoUrl(e.target.value)}
                placeholder="Or paste https:// MP4 / YouTube Shorts URL"
                className="flex-1 min-w-[160px] min-h-[38px] px-3 bg-white border border-blue-200 rounded-lg text-xs outline-none focus:border-blue-600"
              />
            </div>
            {videoUrl && sanitizeAdvertVideoUrl(videoUrl) && (
              getYouTubeEmbedUrl(videoUrl) ? (
                <div className="text-[11px] font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2">
                  YouTube Shorts / Video link attached and ready for Homepage playback.
                </div>
              ) : (
                <video
                  src={sanitizeAdvertVideoUrl(videoUrl)}
                  controls
                  muted
                  playsInline
                  className="w-full h-32 object-cover rounded-lg border border-blue-200 bg-slate-950"
                />
              )
            )}
          </div>
        </div>

        {/* Optional Button & Link */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          <div>
            <label className="block text-xs font-bold text-blue-950 mb-1">
              Optional Action Button Text
            </label>
            <input
              type="text"
              maxLength={40}
              value={ctaLabel}
              onChange={(e) => setCtaLabel(e.target.value)}
              placeholder="e.g. Order on WhatsApp / View Shop"
              className="w-full min-h-[40px] px-3 bg-blue-50/40 border border-blue-200 rounded-xl text-xs outline-none focus:bg-white focus:border-blue-600"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-blue-950 mb-1">
              Optional Link (https://)
            </label>
            <input
              type="url"
              maxLength={300}
              value={ctaUrl}
              onChange={(e) => setCtaUrl(e.target.value)}
              placeholder="https://wa.me/260..."
              className="w-full min-h-[40px] px-3 bg-blue-50/40 border border-blue-200 rounded-xl text-xs outline-none focus:bg-white focus:border-blue-600"
            />
          </div>
        </div>

        {/* Subscription Duration Calendar Picker: 7 Days vs 30 Days + ZMW Fee Tracking */}
        <div className="bg-blue-50/60 border border-blue-200 rounded-2xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs font-extrabold text-blue-950 inline-flex items-center gap-1.5">
              <Calendar className="w-4 h-4 text-blue-700" />
              Advert Subscription Calendar &amp; ZMW Fee (7 Days or 30 Days)
            </div>
            <div className="text-xs font-mono font-bold text-emerald-800 tabular-nums">
              Runs {new Date(previewStartMs).toLocaleDateString()} → {new Date(previewEndMs).toLocaleDateString()}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end">
            <button
              type="button"
              onClick={() => {
                setSubscriptionPlan('weekly');
                setSubscriptionFeeZmw(String(getDefaultFeeForPlan('weekly', category)));
              }}
              className={`min-h-[46px] px-4 py-2.5 rounded-xl border text-left transition-colors ${
                subscriptionPlan === 'weekly'
                  ? 'bg-blue-700 border-blue-700 text-white'
                  : 'bg-white border-blue-200 text-blue-950 hover:bg-blue-50'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-extrabold">7 Days Plan</span>
                <span className="text-xs font-mono font-extrabold tabular-nums">
                  {category === 'seller_advert' ? `K${DEFAULT_ADVERT_WEEKLY_FEE_ZMW}` : 'K0'}
                </span>
              </div>
              <div className={`text-[11px] ${subscriptionPlan === 'weekly' ? 'text-blue-100' : 'text-slate-500'}`}>
                1 week automated Home display
              </div>
            </button>

            <button
              type="button"
              onClick={() => {
                setSubscriptionPlan('monthly');
                setSubscriptionFeeZmw(String(getDefaultFeeForPlan('monthly', category)));
              }}
              className={`min-h-[46px] px-4 py-2.5 rounded-xl border text-left transition-colors ${
                subscriptionPlan === 'monthly'
                  ? 'bg-emerald-600 border-emerald-600 text-white'
                  : 'bg-white border-blue-200 text-blue-950 hover:bg-blue-50'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-extrabold">30 Days Plan</span>
                <span className="text-xs font-mono font-extrabold tabular-nums">
                  {category === 'seller_advert' ? `K${DEFAULT_ADVERT_MONTHLY_FEE_ZMW}` : 'K0'}
                </span>
              </div>
              <div className={`text-[11px] ${subscriptionPlan === 'monthly' ? 'text-emerald-100' : 'text-slate-500'}`}>
                1 full month automated Home display
              </div>
            </button>

            <div>
              <label className="block text-[11px] font-bold text-blue-950 mb-1">
                Advert Fee Paid (ZMW)
              </label>
              <input
                type="number"
                min={0}
                max={100000}
                step={10}
                value={subscriptionFeeZmw}
                onChange={(e) => setSubscriptionFeeZmw(e.target.value)}
                placeholder="e.g. 150"
                className="w-full min-h-[46px] px-3 bg-white border border-blue-200 rounded-xl text-xs font-mono font-extrabold tabular-nums outline-none focus:border-blue-600"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold text-blue-950 mb-1">
                Subscription Start Date
              </label>
              <input
                type="date"
                value={startDateInput}
                onChange={(e) => setStartDateInput(e.target.value)}
                className="w-full min-h-[46px] px-3 bg-white border border-blue-200 rounded-xl text-xs font-mono font-bold outline-none focus:border-blue-600"
              />
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="submit"
            disabled={saving || uploadingMedia}
            className="min-h-[44px] px-5 bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white font-extrabold text-xs rounded-xl transition-colors"
          >
            {saving
              ? 'Saving Advert...'
              : editingId
                ? 'Save Advert Changes'
                : 'Publish Live to Home Page'}
          </button>
          <span className="text-[11px] text-slate-500">
            Updates the Home Page automatically as soon as you publish.
          </span>
        </div>
      </form>

      {/* Filter Bar for Published Adverts */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-sm font-extrabold text-blue-950">
          Scheduled &amp; Active Homepage Adverts ({adverts.length})
        </h3>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-1 bg-white border border-blue-200 rounded-xl">
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'active', label: `Active (${activeLiveCount})` },
                { id: 'paused', label: 'Paused' },
                { id: 'expired', label: `Expired (${expiredAdvertsList.length})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors whitespace-nowrap ${
                  filter === tab.id
                    ? 'bg-blue-700 text-white'
                    : 'text-slate-600 hover:text-blue-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {expiredAdvertsList.length > 0 && (
            confirmDeleteAllExpired ? (
              <div className="inline-flex items-center gap-1.5 bg-red-50 border border-red-200 rounded-xl px-2.5 py-1">
                <button
                  type="button"
                  disabled={deletingExpiredBatch}
                  onClick={() => void handleDeleteAllExpiredAdverts()}
                  className="px-2.5 py-1 bg-red-600 hover:bg-red-700 disabled:opacity-60 text-white rounded-lg text-xs font-extrabold inline-flex items-center gap-1 whitespace-nowrap"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  {deletingExpiredBatch
                    ? 'Deleting...'
                    : `Confirm Delete ${expiredAdvertsList.length} Expired`}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDeleteAllExpired(false)}
                  className="px-2 py-1 text-xs font-bold text-slate-600 hover:text-slate-900"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmDeleteAllExpired(true)}
                className="px-3 py-2 bg-red-50 hover:bg-red-100 border border-red-200 text-red-700 rounded-xl text-xs font-extrabold inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Delete Expired ({expiredAdvertsList.length})
              </button>
            )
          )}
        </div>
      </div>

      {/* Adverts List with Individual 7-Day / 30-Day Subscription Calendars */}
      {filteredAdverts.length === 0 ? (
        <div className="bg-white border border-dashed border-blue-200 rounded-2xl p-8 text-center text-xs text-slate-500">
          No homepage adverts in this tab yet. Add an advert above — the Home Page automatically runs at least 3 rotating adverts (combining your active adverts with built-in B-Express promos until 3+ custom adverts are active).
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          {filteredAdverts.map((ad) => {
            const isExpired =
              ad.status === 'expired' || (ad.status === 'active' && ad.endDate <= nowMs);
            const isPaused = ad.status === 'paused';
            const safePhoto = sanitizeAdvertPhotoUrl(ad.photoUrl);
            const safeVideo = sanitizeAdvertVideoUrl(ad.videoUrl);

            return (
              <div
                key={ad.id}
                className="bg-white border border-blue-200 rounded-2xl p-4 shadow-xs space-y-4 flex flex-col justify-between"
              >
                <div className="space-y-3">
                  {/* Top Info + Media Thumbnail */}
                  <div className="flex items-start gap-3">
                    {safePhoto ? (
                      <img
                        src={safePhoto}
                        alt={ad.title}
                        referrerPolicy="no-referrer"
                        className="w-20 h-20 rounded-xl object-cover border border-blue-100 shrink-0"
                      />
                    ) : (
                      <div className="w-20 h-20 rounded-xl bg-blue-50 border border-blue-100 flex items-center justify-center text-blue-700 shrink-0">
                        {safeVideo ? <Film className="w-6 h-6" /> : <ImageIcon className="w-6 h-6" />}
                      </div>
                    )}

                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500 font-semibold">
                        <span className="text-blue-700 font-bold">
                          {ad.category === 'customer_promo'
                            ? 'Customer Promo'
                            : ad.category === 'driver_promo'
                              ? 'Driver Promo'
                              : 'Seller Advert'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span
                          className={`font-bold ${
                            isExpired
                              ? 'text-red-700'
                              : isPaused
                                ? 'text-amber-700'
                                : 'text-emerald-700'
                          }`}
                        >
                          {isExpired ? 'Expired' : isPaused ? 'Paused' : 'Live on Home'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono font-bold text-slate-700 tabular-nums">
                          Fee: K{(ad.subscriptionFeeZmw ?? 0).toLocaleString()}
                        </span>
                        {safeVideo && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-emerald-700 font-bold">Includes Short Video</span>
                          </>
                        )}
                      </div>

                      <div className="flex flex-wrap items-baseline justify-between gap-2 mt-0.5">
                        <h4 className="text-sm font-extrabold text-blue-950 truncate">
                          {ad.title}
                        </h4>
                        {(() => {
                          const adPercentFree = calculateAdvertPercentFree(
                            ad.formerPriceZmw,
                            ad.newPriceZmw
                          );
                          const hasFormer =
                            typeof ad.formerPriceZmw === 'number' && ad.formerPriceZmw > 0;
                          const hasNew =
                            typeof ad.newPriceZmw === 'number' && ad.newPriceZmw >= 0;
                          if (hasFormer || hasNew) {
                            return (
                              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                                {hasFormer && (
                                  <span className="text-[11px] font-mono text-slate-400 line-through tabular-nums">
                                    Was K{ad.formerPriceZmw!.toLocaleString()}
                                  </span>
                                )}
                                {hasNew && (
                                  <span className="text-xs font-mono font-extrabold text-blue-950 tabular-nums">
                                    Now K{ad.newPriceZmw!.toLocaleString()}
                                  </span>
                                )}
                                {adPercentFree !== null && (
                                  <span className="px-2 py-0.5 rounded-md bg-emerald-600 text-white text-[10px] font-mono font-extrabold tabular-nums">
                                    {adPercentFree}% FREE
                                  </span>
                                )}
                              </div>
                            );
                          }
                          return ad.priceOrOffer ? (
                            <span className="text-xs font-mono font-extrabold text-emerald-700 shrink-0">
                              {ad.priceOrOffer}
                            </span>
                          ) : null;
                        })()}
                      </div>

                      <div className="text-xs text-slate-600 mt-0.5">
                        {ad.sellerName}
                        {ad.contactPhone ? ` · ${ad.contactPhone}` : ''}
                        {ad.locationLabel ? ` · ${ad.locationLabel}` : ''}
                      </div>
                      <p className="text-xs text-slate-500 mt-1 line-clamp-2">{ad.details}</p>
                    </div>
                  </div>

                  {/* Live 7-Day / 30-Day Subscription Calendar for this Advert */}
                  <SubscriptionCalendar
                    driverStatus={isExpired ? 'blocked' : 'active'}
                    subscriptionStatus={isExpired ? 'expired' : isPaused ? 'pending' : 'active'}
                    subscriptionPlan={ad.subscriptionPlan === 'monthly' ? 'monthly' : 'weekly'}
                    startDate={ad.startDate}
                    endDate={ad.endDate}
                    nowMs={nowMs}
                    compact={true}
                  />
                </div>

                {/* Admin Actions Row */}
                <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-blue-100">
                  <button
                    type="button"
                    onClick={() => void handleRenewAdvert(ad, 'weekly')}
                    className="min-h-[34px] px-2.5 rounded-lg bg-blue-50 hover:bg-blue-100 border border-blue-200 text-blue-950 text-[11px] font-bold inline-flex items-center gap-1"
                  >
                    <RefreshCw className="w-3 h-3" />
                    Renew 7 Days
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleRenewAdvert(ad, 'monthly')}
                    className="min-h-[34px] px-2.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-950 text-[11px] font-bold inline-flex items-center gap-1"
                  >
                    <RefreshCw className="w-3 h-3" />
                    Renew 30 Days
                  </button>
                  {!isExpired && (
                    <button
                      type="button"
                      onClick={() => void handleTogglePause(ad)}
                      className="min-h-[34px] px-2.5 rounded-lg bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-950 text-[11px] font-bold inline-flex items-center gap-1"
                    >
                      {isPaused ? (
                        <>
                          <PlayCircle className="w-3.5 h-3.5" />
                          Resume
                        </>
                      ) : (
                        <>
                          <PauseCircle className="w-3.5 h-3.5" />
                          Pause
                        </>
                      )}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => handleLoadForEdit(ad)}
                    className="min-h-[34px] px-2.5 rounded-lg border border-blue-200 hover:bg-blue-50 text-blue-900 text-[11px] font-bold inline-flex items-center gap-1"
                  >
                    <Pencil className="w-3 h-3" />
                    Edit
                  </button>

                  {confirmDeleteId === ad.id ? (
                    <div className="inline-flex items-center gap-1.5 ml-auto">
                      <button
                        type="button"
                        onClick={() => void handleDeleteAdvert(ad)}
                        className="min-h-[34px] px-2.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-[11px] font-extrabold"
                      >
                        Confirm Delete
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="min-h-[34px] px-2.5 rounded-lg border border-slate-200 text-slate-600 text-[11px] font-bold"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(ad.id)}
                      className="min-h-[34px] px-2.5 rounded-lg border border-red-200 hover:bg-red-50 text-red-700 text-[11px] font-bold inline-flex items-center gap-1 ml-auto"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Delete
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
