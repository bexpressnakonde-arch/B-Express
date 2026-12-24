import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Film,
  Image as ImageIcon,
  MapPin,
  Pause,
  Phone,
  Play,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  ADMIN_CONTACT_PHONE,
  calculateAdvertPercentFree,
  getDefaultHomepageAdverts,
  getYouTubeEmbedUrl,
  sanitizeAdvertPhotoUrl,
  sanitizeAdvertVideoUrl,
  sanitizeSafeHttpUrl,
} from '../data/nakondePlaces';
import type { HomepageAdvert } from '../types';

interface HomepageAdvertShowcaseProps {
  adverts: HomepageAdvert[];
  adminPhone?: string;
}

const ROTATE_INTERVAL_MS = 6000;
const PROGRESS_TICK_MS = 100;

function formatCategoryLabel(category: HomepageAdvert['category']): string {
  if (category === 'customer_promo') return 'Customer Promotion';
  if (category === 'driver_promo') return 'Rider & Driver Promotion';
  return 'Local Advert';
}

function normalizePhoneTail(phone?: string): string {
  const digits = (phone || '').replace(/\D/g, '');
  if (!digits) return '';
  return digits.length > 9 ? digits.slice(-9) : digits;
}

export function HomepageAdvertShowcase({
  adverts,
  adminPhone = ADMIN_CONTACT_PHONE,
}: HomepageAdvertShowcaseProps) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [activeIndex, setActiveIndex] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const [isHovering, setIsHovering] = useState(false);
  const [mediaView, setMediaView] = useState<'video' | 'photo'>('video');
  const [videoMuted, setVideoMuted] = useState(true);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [photoFailedId, setPhotoFailedId] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  // Refresh expiry clock every 30 seconds
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 30000);
    return () => window.clearInterval(id);
  }, []);

  // Build active rotation list: all live Admin adverts, padded up to minimum 3 local adverts automatically
  const slides = useMemo<HomepageAdvert[]>(() => {
    const activeAdmin = adverts.filter(
      (ad) => ad.status === 'active' && ad.endDate > nowMs && ad.startDate <= nowMs + 86400000
    );
    if (activeAdmin.length >= 3) {
      return activeAdmin;
    }
    const defaults = getDefaultHomepageAdverts();
    const needed = 3 - activeAdmin.length;
    return [...activeAdmin, ...defaults.slice(0, needed)];
  }, [adverts, nowMs]);

  const safeIndex = slides.length > 0 ? activeIndex % slides.length : 0;
  const current = slides[safeIndex];

  const safePhoto = sanitizeAdvertPhotoUrl(current?.photoUrl);
  const safeVideo = sanitizeAdvertVideoUrl(current?.videoUrl);
  const youtubeEmbed = safeVideo ? getYouTubeEmbedUrl(safeVideo) : null;
  const hasPhoto = Boolean(safePhoto) && photoFailedId !== current?.id;
  const hasVideo = Boolean(safeVideo);

  // Choose sensible default media view and reset progress bar when switching slides
  useEffect(() => {
    setMediaView(hasVideo ? 'video' : 'photo');
    setVideoMuted(true);
    setElapsedMs(0);
  }, [current?.id, hasVideo]);

  const rotationPaused = slides.length <= 1 || isPaused || isHovering || !videoMuted;

  // Automated 6-second rotation with smooth progress bar tick (pauses on hover, manual pause, or sound on)
  useEffect(() => {
    if (rotationPaused) return;
    const timer = window.setInterval(() => {
      setElapsedMs((prev) => {
        const next = prev + PROGRESS_TICK_MS;
        if (next >= ROTATE_INTERVAL_MS) {
          setActiveIndex((idx) => (idx + 1) % slides.length);
          return 0;
        }
        return next;
      });
    }, PROGRESS_TICK_MS);
    return () => window.clearInterval(timer);
  }, [rotationPaused, slides.length]);

  if (!current) return null;

  const safeCtaUrl = sanitizeSafeHttpUrl(current.ctaUrl);
  const rawCleanPhone = (current.contactPhone || '').replace(/[^\d+]/g, '');
  const phoneTail = normalizePhoneTail(rawCleanPhone);
  const adminTails = new Set(
    [normalizePhoneTail(ADMIN_CONTACT_PHONE), normalizePhoneTail(adminPhone)].filter(Boolean)
  );
  // Strictly hide Admin contact phone on the Promotion / Local Adverts showcase
  const sellerPhoneToShow =
    rawCleanPhone && (!phoneTail || !adminTails.has(phoneTail)) ? rawCleanPhone : '';

  const hasFormerPrice =
    typeof current.formerPriceZmw === 'number' &&
    Number.isFinite(current.formerPriceZmw) &&
    current.formerPriceZmw > 0;
  const hasNewPrice =
    typeof current.newPriceZmw === 'number' &&
    Number.isFinite(current.newPriceZmw) &&
    current.newPriceZmw >= 0;
  const percentFree = calculateAdvertPercentFree(current.formerPriceZmw, current.newPriceZmw);

  const remainingDays = Math.max(
    1,
    Math.ceil((current.endDate - nowMs) / (24 * 60 * 60 * 1000))
  );
  const progressFraction = Math.min(1, Math.max(0, elapsedMs / ROTATE_INTERVAL_MS));

  const goToSlide = (nextIdx: number) => {
    setActiveIndex(nextIdx);
    setElapsedMs(0);
  };

  return (
    <section
      aria-label="Promotion and Running Local Adverts"
      onMouseEnter={() => setIsHovering(true)}
      onMouseLeave={() => setIsHovering(false)}
      className="bg-white border border-blue-200 rounded-3xl overflow-hidden shadow-sm"
    >
      {/* Clean Header Row */}
      <div className="px-5 py-3.5 border-b border-blue-100 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="px-2 py-0.5 rounded-md bg-blue-700 text-white text-[10px] font-extrabold uppercase tracking-wider">
              Promotion
            </span>
            <h2 className="text-sm sm:text-base font-extrabold text-blue-950 tracking-tight">
              Promotion · Local Adverts
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 mt-0.5">
            <span>Adverts Running</span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">{slides.length} active rotating automatically</span>
            <span aria-hidden="true">·</span>
            <span>{rotationPaused ? 'Paused while viewing' : 'Auto-switches every 6s'}</span>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <span className="text-xs font-mono font-bold text-slate-600 tabular-nums mr-1.5">
            {safeIndex + 1} / {slides.length}
          </span>
          <button
            type="button"
            onClick={() => setIsPaused((p) => !p)}
            aria-label={isPaused ? 'Resume automatic rotation' : 'Pause automatic rotation'}
            className="w-9 h-9 rounded-lg border border-blue-200 hover:bg-blue-50 text-blue-900 flex items-center justify-center transition-colors shrink-0"
          >
            {isPaused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
          </button>
          <button
            type="button"
            onClick={() => goToSlide((safeIndex - 1 + slides.length) % slides.length)}
            aria-label="Previous advert"
            className="w-9 h-9 rounded-lg border border-blue-200 hover:bg-blue-50 text-blue-900 flex items-center justify-center transition-colors shrink-0"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => goToSlide((safeIndex + 1) % slides.length)}
            aria-label="Next advert"
            className="w-9 h-9 rounded-lg border border-blue-200 hover:bg-blue-50 text-blue-900 flex items-center justify-center transition-colors shrink-0"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Compositor-Only Auto-Rotation Progress Bar */}
      <div className="h-1 w-full bg-blue-50 overflow-hidden" aria-hidden="true">
        <div
          style={{ transform: `scaleX(${progressFraction})` }}
          className="h-full w-full origin-left bg-blue-600 transition-transform duration-100 ease-linear"
        />
      </div>

      {/* Main Split Showcase: Media (Short Video / Photo) + Details */}
      <div className="grid grid-cols-1 lg:grid-cols-12 items-stretch">
        {/* Media Frame */}
        <div className="lg:col-span-6 relative bg-slate-900 min-h-[260px] sm:min-h-[300px] lg:min-h-[340px] flex items-center justify-center overflow-hidden">
          {hasVideo && mediaView === 'video' ? (
            youtubeEmbed ? (
              <iframe
                src={youtubeEmbed}
                title={current.title}
                onMouseEnter={() => setIsPaused(true)}
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                allowFullScreen
                className="w-full h-full min-h-[260px] sm:min-h-[300px] lg:min-h-[340px] border-0"
              />
            ) : (
              <div className="relative w-full h-full flex items-center justify-center bg-slate-950">
                <video
                  ref={videoRef}
                  key={safeVideo}
                  src={safeVideo}
                  poster={hasPhoto ? safePhoto : undefined}
                  autoPlay
                  loop
                  muted={videoMuted}
                  playsInline
                  controls
                  className="w-full h-full max-h-[370px] object-cover"
                />
              </div>
            )
          ) : hasPhoto ? (
            <img
              src={safePhoto}
              alt={current.title}
              referrerPolicy="no-referrer"
              onError={() => setPhotoFailedId(current.id)}
              className="w-full h-full max-h-[370px] object-cover"
            />
          ) : (
            <div className="w-full h-full min-h-[260px] bg-gradient-to-br from-blue-900 via-blue-800 to-slate-900 flex flex-col items-center justify-center p-6 text-center text-white">
              <div className="text-lg font-extrabold tracking-tight [text-wrap:balance]">
                {current.title}
              </div>
              <div className="text-xs text-blue-200 mt-1">{current.sellerName}</div>
            </div>
          )}

          {/* Measured Top Scrim for Media Overlay Controls (WCAG AA contrast on bright photos/videos) */}
          {((hasVideo && hasPhoto) || (hasVideo && !youtubeEmbed && mediaView === 'video')) && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-0 h-20 bg-gradient-to-b from-slate-950/75 via-slate-950/30 to-transparent"
            />
          )}

          {/* Media Switcher when BOTH short video & photo exist */}
          {hasVideo && hasPhoto && (
            <div className="absolute top-3 left-3 z-10 flex items-center gap-1 bg-slate-950/80 backdrop-blur-xs p-1 rounded-lg border border-white/15">
              <button
                type="button"
                onClick={() => setMediaView('video')}
                className={`min-h-[32px] px-2.5 py-1 rounded-md text-xs font-bold flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 ${
                  mediaView === 'video'
                    ? 'bg-white text-slate-900'
                    : 'text-slate-200 hover:text-white'
                }`}
              >
                <Film className="w-3.5 h-3.5 shrink-0" />
                <span>Short Video</span>
              </button>
              <button
                type="button"
                onClick={() => setMediaView('photo')}
                className={`min-h-[32px] px-2.5 py-1 rounded-md text-xs font-bold flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 ${
                  mediaView === 'photo'
                    ? 'bg-white text-slate-900'
                    : 'text-slate-200 hover:text-white'
                }`}
              >
                <ImageIcon className="w-3.5 h-3.5 shrink-0" />
                <span>Photo</span>
              </button>
            </div>
          )}

          {/* Unmute / Mute button for native short video clips */}
          {hasVideo && !youtubeEmbed && mediaView === 'video' && (
            <button
              type="button"
              onClick={() => {
                const nextMuted = !videoMuted;
                setVideoMuted(nextMuted);
                if (videoRef.current) videoRef.current.muted = nextMuted;
              }}
              aria-label={videoMuted ? 'Unmute video' : 'Mute video'}
              className="absolute top-3 right-3 z-10 min-h-[36px] px-3 rounded-lg bg-slate-950/80 hover:bg-slate-950 border border-white/15 text-white text-xs font-bold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
            >
              {videoMuted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
              <span>{videoMuted ? 'Unmute' : 'Sound On'}</span>
            </button>
          )}
        </div>

        {/* Advert Details Panel */}
        <div className="lg:col-span-6 p-5 sm:p-6 flex flex-col justify-between gap-5">
          <div className="space-y-3.5">
            {/* Clean Unboxed Metadata */}
            <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-slate-500">
              <span className="text-blue-700 font-extrabold uppercase tracking-wide">
                Promotion
              </span>
              <span aria-hidden="true">·</span>
              <span className="text-slate-700 font-bold">
                {formatCategoryLabel(current.category)}
              </span>
              <span aria-hidden="true">·</span>
              <span>{current.subscriptionPlan === 'monthly' ? '30-Day Plan' : '7-Day Plan'}</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">{remainingDays}d left</span>
            </div>

            <h3 className="text-xl sm:text-2xl font-extrabold font-display text-blue-950 tracking-tight leading-snug [text-wrap:balance]">
              {current.title}
            </h3>

            {/* Two-Price Comparison Strip: Former Price (Was) + New Price (Now) + Auto % FREE */}
            {hasFormerPrice || hasNewPrice ? (
              <div className="bg-blue-50/60 border border-blue-100 rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-baseline gap-4">
                  {hasFormerPrice && (
                    <div>
                      <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                        Former Price (Was)
                      </div>
                      <div className="text-base font-mono font-bold text-slate-400 line-through tabular-nums">
                        K{current.formerPriceZmw!.toLocaleString()}
                      </div>
                    </div>
                  )}
                  {hasNewPrice && (
                    <div>
                      <div className="text-[10px] font-bold uppercase tracking-wider text-blue-700">
                        New Price (Now)
                      </div>
                      <div className="text-2xl font-mono font-extrabold text-blue-950 tabular-nums leading-tight">
                        K{current.newPriceZmw!.toLocaleString()}
                      </div>
                    </div>
                  )}
                </div>

                {percentFree !== null && (
                  <div className="px-3 py-1.5 rounded-xl bg-emerald-600 text-white font-mono font-extrabold text-sm tracking-tight tabular-nums whitespace-nowrap shadow-xs">
                    {percentFree}% FREE
                  </div>
                )}
              </div>
            ) : current.priceOrOffer ? (
              <div className="inline-flex items-baseline gap-2 bg-blue-50/60 border border-blue-100 rounded-xl px-3.5 py-2">
                <span className="text-[10px] font-bold uppercase tracking-wider text-blue-700">
                  Offer
                </span>
                <span className="text-lg font-mono font-extrabold text-emerald-700 tabular-nums">
                  {current.priceOrOffer}
                </span>
              </div>
            ) : null}

            <p className="text-sm text-slate-600 leading-relaxed">{current.details}</p>

            {/* Seller & Nakonde Location */}
            <div className="pt-2.5 border-t border-blue-100 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-slate-600">
              <span className="font-bold text-slate-900">{current.sellerName}</span>
              {current.locationLabel && (
                <span className="inline-flex items-center gap-1">
                  <MapPin className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                  <span>{current.locationLabel}</span>
                </span>
              )}
            </div>
          </div>

          {/* Seller Contact / External Advert Link Only (No Book a Ride, No Admin Info) */}
          {(sellerPhoneToShow || safeCtaUrl) && (
            <div className="flex flex-wrap items-center gap-2.5">
              {sellerPhoneToShow && (
                <a
                  href={`tel:${sellerPhoneToShow}`}
                  className="min-h-[42px] px-4 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs font-extrabold inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0"
                >
                  <Phone className="w-3.5 h-3.5 shrink-0" />
                  <span>Call Seller · {current.contactPhone}</span>
                </a>
              )}

              {safeCtaUrl && (
                <a
                  href={safeCtaUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[42px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
                >
                  <span>{current.ctaLabel || 'View Advert'}</span>
                  <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                </a>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Bottom Slide Switcher Strip */}
      <div className="px-4 py-2.5 bg-slate-50/90 border-t border-blue-100 flex items-center gap-2 overflow-x-auto">
        {slides.map((ad, idx) => {
          const isCurrent = idx === safeIndex;
          const adPct = calculateAdvertPercentFree(ad.formerPriceZmw, ad.newPriceZmw);
          return (
            <button
              key={ad.id}
              type="button"
              onClick={() => goToSlide(idx)}
              className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-bold transition-colors whitespace-nowrap shrink-0 flex items-center gap-2 ${
                isCurrent
                  ? 'bg-blue-700 text-white shadow-xs'
                  : 'bg-white border border-blue-100 text-slate-700 hover:bg-blue-50'
              }`}
            >
              <span className="font-mono text-[10px] opacity-80 tabular-nums">{idx + 1}.</span>
              <span className="max-w-[150px] truncate">{ad.title}</span>
              {adPct !== null && (
                <span
                  className={`px-1.5 py-0.5 rounded font-mono text-[10px] font-extrabold tabular-nums ${
                    isCurrent ? 'bg-emerald-500 text-white' : 'bg-emerald-50 text-emerald-700'
                  }`}
                >
                  {adPct}% FREE
                </span>
              )}
            </button>
          );
        })}
      </div>
    </section>
  );
}
