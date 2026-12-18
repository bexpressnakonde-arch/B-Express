import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Crosshair,
  ExternalLink,
  Link2,
  MapPin,
  Navigation,
  RefreshCw,
  Send,
  Share2,
  X,
} from 'lucide-react';
import {
  type PhoneLocationFix,
  buildWhatsAppLocationShareHref,
  createPhoneLocationFix,
  parseWhatsAppLocationText,
  startWhatsAppStylePhoneGps,
} from '../utils/phoneLocation';

interface WhatsAppLocationSheetProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  confirmButtonLabel?: string;
  shareContextNote?: string;
  initialFix?: PhoneLocationFix | null;
  onConfirmLocation: (fix: PhoneLocationFix) => void;
}

export function WhatsAppLocationSheet({
  open,
  onClose,
  title = 'Share Current Location',
  confirmButtonLabel = 'Send Your Current Location to Map',
  shareContextNote = '📍 My Current Location (B-Express Nakonde)',
  initialFix = null,
  onConfirmLocation,
}: WhatsAppLocationSheetProps) {
  const [liveFix, setLiveFix] = useState<PhoneLocationFix | null>(initialFix);
  const [gpsState, setGpsState] = useState<'locating' | 'locked' | 'error'>(
    initialFix ? 'locked' : 'locating'
  );
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [scanAttempt, setScanAttempt] = useState(0);
  const [copied, setCopied] = useState(false);
  const [pastedLink, setPastedLink] = useState('');
  const [pasteError, setPasteError] = useState<string | null>(null);
  const stopWatchRef = useRef<(() => void) | null>(null);

  const startFreshPhonePull = useCallback(() => {
    if (stopWatchRef.current) {
      stopWatchRef.current();
      stopWatchRef.current = null;
    }
    setGpsError(null);
    setGpsState('locating');
    stopWatchRef.current = startWhatsAppStylePhoneGps({
      onFix: (nextFix) => {
        setLiveFix((prev) => {
          // Prefer fresher fix, or tighter accuracy when arriving within 2s
          if (
            prev &&
            prev.accuracyMeters &&
            nextFix.accuracyMeters &&
            nextFix.timestamp - prev.timestamp < 2000 &&
            nextFix.accuracyMeters > prev.accuracyMeters * 1.5
          ) {
            return prev;
          }
          return nextFix;
        });
        setGpsState('locked');
        setGpsError(null);
      },
      onError: (msg) => {
        setGpsError(msg);
        setGpsState((prev) => (prev === 'locked' ? 'locked' : 'error'));
      },
    });
  }, []);

  useEffect(() => {
    if (!open) {
      if (stopWatchRef.current) {
        stopWatchRef.current();
        stopWatchRef.current = null;
      }
      return;
    }
    if (initialFix) {
      setLiveFix(initialFix);
    }
    startFreshPhonePull();
    return () => {
      if (stopWatchRef.current) {
        stopWatchRef.current();
        stopWatchRef.current = null;
      }
    };
  }, [open, scanAttempt, startFreshPhonePull, initialFix]);

  if (!open) return null;

  const activeFix = liveFix;
  const accuracyMeters = activeFix?.accuracyMeters ?? null;
  const accuracyQuality =
    accuracyMeters === null
      ? 'text-blue-700 bg-blue-50 border-blue-200'
      : accuracyMeters <= 25
        ? 'text-emerald-800 bg-emerald-50 border-emerald-300'
        : accuracyMeters <= 80
          ? 'text-amber-800 bg-amber-50 border-amber-300'
          : 'text-blue-800 bg-blue-50 border-blue-200';

  const whatsappHref = activeFix
    ? buildWhatsAppLocationShareHref(activeFix, shareContextNote)
    : undefined;

  const handleCopyLocation = async () => {
    if (!activeFix) return;
    const text = `${shareContextNote}\n${activeFix.label}${
      activeFix.accuracyMeters ? ` (Accurate to ${activeFix.accuracyMeters}m)` : ''
    }\n${activeFix.mapsUrl}`;
    if (navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(text);
        setCopied(true);
        window.setTimeout(() => setCopied(false), 2500);
        return;
      } catch {
        // Fallback below
      }
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2500);
  };

  const handleNativePhoneShare = async () => {
    if (!activeFix) return;
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: 'B-Express Current Location',
          text: `${shareContextNote}\n${activeFix.label}${
            activeFix.accuracyMeters ? ` (Accurate to ${activeFix.accuracyMeters}m)` : ''
          }`,
          url: activeFix.mapsUrl,
        });
        return;
      } catch {
        // User cancelled share sheet or browser rejected; fall back to copy
      }
    }
    await handleCopyLocation();
  };

  const handleUsePastedWhatsAppLink = () => {
    setPasteError(null);
    const parsed = parseWhatsAppLocationText(pastedLink);
    if (!parsed) {
      setPasteError(
        'Paste a valid WhatsApp / Google Maps link (e.g. https://maps.google.com/?q=-9.3382,32.7621) or coordinates (-9.3382, 32.7621).'
      );
      return;
    }
    const parsedFix = createPhoneLocationFix(parsed.lat, parsed.lng, {
      accuracyMeters: null,
      source: 'whatsapp_link',
    });
    setLiveFix(parsedFix);
    setGpsState('locked');
    setPastedLink('');
    onConfirmLocation(parsedFix);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="bg-white w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl border border-emerald-200 shadow-2xl overflow-hidden max-h-[92vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* WhatsApp-style Location Header */}
        <div className="bg-emerald-700 text-white px-5 py-4 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-full bg-white/15 border border-white/30 flex items-center justify-center shrink-0">
              <Navigation className="w-5 h-5 text-white fill-white" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base font-extrabold leading-tight truncate">{title}</h3>
              <p className="text-[11px] text-emerald-100 mt-0.5 truncate">
                {gpsState === 'locating' && !activeFix
                  ? 'Pulling real-time GPS from your phone...'
                  : activeFix?.accuracyMeters
                    ? `Phone GPS · Accurate to ${activeFix.accuracyMeters} meters`
                    : activeFix
                      ? 'Phone Location Ready to Share'
                      : 'Enable phone Location to pull your pin'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Share Current Location"
            className="p-2 rounded-full hover:bg-white/15 text-white transition-colors shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4 overflow-y-auto">
          {/* Live Phone GPS Pin Card (WhatsApp "Send your current location" style) */}
          <div className="bg-emerald-50/60 border-2 border-emerald-300 rounded-2xl p-4 space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-start gap-3 min-w-0">
                <div className="relative flex items-center justify-center w-11 h-11 rounded-full bg-emerald-100 border border-emerald-300 shrink-0">
                  {gpsState === 'locating' && (
                    <span className="absolute inset-0 rounded-full bg-emerald-400/30 animate-ping" />
                  )}
                  <Crosshair
                    className={`w-5 h-5 text-emerald-700 relative ${
                      gpsState === 'locating' && !activeFix ? 'animate-spin' : ''
                    }`}
                  />
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-extrabold text-slate-900">
                    {activeFix ? activeFix.label : 'Locating your phone GPS...'}
                  </div>
                  <div className="text-xs text-slate-600 mt-0.5">
                    {activeFix ? (
                      <span className="font-mono font-semibold text-emerald-900">
                        {activeFix.lat.toFixed(6)}, {activeFix.lng.toFixed(6)}
                      </span>
                    ) : (
                      'Allow Location access on your phone so B-Express can pull your exact pin.'
                    )}
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setScanAttempt((n) => n + 1)}
                title="Refresh phone GPS"
                className="px-2.5 py-1.5 rounded-xl bg-white hover:bg-emerald-100 border border-emerald-300 text-emerald-900 text-[11px] font-extrabold inline-flex items-center gap-1 shrink-0 transition-colors"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${gpsState === 'locating' && !activeFix ? 'animate-spin' : ''}`}
                />
                <span>Refresh</span>
              </button>
            </div>

            {activeFix && (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-emerald-200/80">
                <span
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-extrabold ${accuracyQuality}`}
                >
                  <span className="w-2 h-2 rounded-full bg-emerald-600" />
                  {accuracyMeters
                    ? `Accurate to ${accuracyMeters} meter${accuracyMeters === 1 ? '' : 's'}`
                    : 'Exact Pin Ready'}
                </span>
                <a
                  href={activeFix.mapsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[11px] font-bold text-blue-700 hover:underline inline-flex items-center gap-1"
                >
                  <span>Preview Pin</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              </div>
            )}

            {gpsError && (
              <div className="bg-amber-50 border border-amber-300 text-amber-950 rounded-xl px-3 py-2 text-xs font-semibold">
                {gpsError}
              </div>
            )}
          </div>

          {/* Primary Action: Send Phone Current Location to B-Express Map (WhatsApp style) */}
          <button
            type="button"
            disabled={!activeFix}
            onClick={() => {
              if (!activeFix) return;
              onConfirmLocation(activeFix);
              onClose();
            }}
            className="w-full min-h-[48px] px-4 rounded-2xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-extrabold text-sm flex items-center justify-center gap-2 shadow-sm transition-colors"
          >
            <Send className="w-4 h-4 shrink-0" />
            <span>
              {activeFix
                ? `${confirmButtonLabel}${
                    activeFix.accuracyMeters ? ` (±${activeFix.accuracyMeters}m)` : ''
                  }`
                : 'Waiting for Phone GPS Lock...'}
            </span>
          </button>

          {/* Direct WhatsApp Share & Phone Share / Copy Actions */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {whatsappHref ? (
              <a
                href={whatsappHref}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[44px] px-3.5 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] text-white font-extrabold text-xs flex items-center justify-center gap-2 shadow-xs transition-colors"
              >
                <Share2 className="w-4 h-4 shrink-0" />
                <span>Share on WhatsApp</span>
              </a>
            ) : (
              <button
                type="button"
                disabled
                className="min-h-[44px] px-3.5 rounded-xl bg-[#25D366]/50 text-white font-extrabold text-xs flex items-center justify-center gap-2"
              >
                <Share2 className="w-4 h-4 shrink-0" />
                <span>Share on WhatsApp</span>
              </button>
            )}

            <button
              type="button"
              disabled={!activeFix}
              onClick={() => void handleNativePhoneShare()}
              className="min-h-[44px] px-3.5 rounded-xl bg-blue-50 hover:bg-blue-100 disabled:opacity-50 border border-blue-200 text-blue-950 font-extrabold text-xs flex items-center justify-center gap-2 transition-colors"
            >
              {copied ? (
                <>
                  <Check className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span className="text-emerald-800">Location Link Copied!</span>
                </>
              ) : (
                <>
                  <Copy className="w-4 h-4 text-blue-700 shrink-0" />
                  <span>Copy / Share Pin Link</span>
                </>
              )}
            </button>
          </div>

          {/* Paste a WhatsApp Location Link directly into the App */}
          <div className="pt-3 border-t border-slate-200 space-y-2">
            <label className="flex items-center gap-1.5 text-xs font-extrabold text-blue-950">
              <Link2 className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
              <span>Or Paste a WhatsApp Location Link</span>
            </label>
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={pastedLink}
                onChange={(e) => {
                  setPastedLink(e.target.value);
                  setPasteError(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleUsePastedWhatsAppLink();
                  }
                }}
                placeholder="https://maps.google.com/?q=-9.3382,32.7621"
                className="flex-1 min-h-[40px] px-3 rounded-xl bg-slate-50 border border-slate-300 focus:bg-white focus:border-emerald-600 text-xs outline-none"
              />
              <button
                type="button"
                disabled={!pastedLink.trim()}
                onClick={handleUsePastedWhatsAppLink}
                className="min-h-[40px] px-3.5 rounded-xl bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-white text-xs font-extrabold inline-flex items-center gap-1 shrink-0"
              >
                <MapPin className="w-3.5 h-3.5" />
                <span>Pin</span>
              </button>
            </div>
            {pasteError && (
              <p className="text-[11px] font-semibold text-red-700">{pasteError}</p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
