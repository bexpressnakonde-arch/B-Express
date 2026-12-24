import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Compass,
  Copy,
  Crosshair,
  ExternalLink,
  Hash,
  Link2,
  MapPin,
  MessageCircle,
  Navigation,
  RefreshCw,
  Send,
  Share2,
  Smartphone,
  X,
} from 'lucide-react';
import { OpenInGoogleMapsButton } from './OpenInGoogleMapsButton';
import {
  type PhoneLocationFix,
  analyzeLocationFixQuality,
  buildWhatsAppLocationShareHref,
  buildWhatsAppNativeAppHref,
  createPhoneLocationFix,
  enrichFixWithRealPlaceName,
  isValidGeoCoord,
  launchWhatsAppAppWithFallback,
  parseWhatsAppLocationText,
  readWhatsAppLocationFromClipboard,
  startWhatsAppStylePhoneGps,
} from '../utils/phoneLocation';

export type LocationSheetMode =
  | 'sync'
  | 'location_off_prompt'
  | 'whatsapp_command'
  | 'incoming_whatsapp';

type WhatsAppCommandStage =
  | 'idle'
  | 'launching'
  | 'opened_whatsapp'
  | 'returned_from_whatsapp'
  | 'no_whatsapp_phone_coords';

interface WhatsAppLocationSheetProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  accountLabel?: string;
  confirmButtonLabel?: string;
  shareContextNote?: string;
  initialFix?: PhoneLocationFix | null;
  incomingFix?: PhoneLocationFix | null;
  mode?: LocationSheetMode;
  gpsFailureReason?: string | null;
  onConfirmLocation: (fix: PhoneLocationFix) => void;
}

export function WhatsAppLocationSheet({
  open,
  onClose,
  title = 'Sync Live Location',
  accountLabel = 'Your Account',
  confirmButtonLabel = 'Pin & Track My Live Location',
  shareContextNote = '📍 My Current Account Location (B-Express Nakonde)',
  initialFix = null,
  incomingFix = null,
  mode = 'sync',
  gpsFailureReason = null,
  onConfirmLocation,
}: WhatsAppLocationSheetProps) {
  const [liveFix, setLiveFix] = useState<PhoneLocationFix | null>(initialFix);
  const [whatsappCandidateFix, setWhatsappCandidateFix] = useState<PhoneLocationFix | null>(
    incomingFix
  );
  const [gpsState, setGpsState] = useState<'locating' | 'locked' | 'error'>(
    mode === 'location_off_prompt' && !initialFix
      ? 'error'
      : initialFix
        ? 'locked'
        : 'locating'
  );
  const [gpsError, setGpsError] = useState<string | null>(gpsFailureReason);
  const [scanAttempt, setScanAttempt] = useState(0);
  const [copied, setCopied] = useState(false);
  const [pastedLink, setPastedLink] = useState('');
  const [pasteError, setPasteError] = useState<string | null>(null);
  const [clipboardBusy, setClipboardBusy] = useState(false);
  const [clipboardFeedback, setClipboardFeedback] = useState<string | null>(null);

  // WhatsApp Command & No-WhatsApp Phone Number Coordinates Fallback State
  const [waStage, setWaStage] = useState<WhatsAppCommandStage>('idle');
  const [coordLatInput, setCoordLatInput] = useState<string>(
    initialFix ? initialFix.lat.toFixed(6) : ''
  );
  const [coordLngInput, setCoordLngInput] = useState<string>(
    initialFix ? initialFix.lng.toFixed(6) : ''
  );
  const [coordError, setCoordError] = useState<string | null>(null);
  const [acceptingCoords, setAcceptingCoords] = useState(false);
  const userEditedCoordsRef = useRef(false);

  const stopWatchRef = useRef<(() => void) | null>(null);
  const cancelWaLaunchRef = useRef<(() => void) | null>(null);
  const liveFixRef = useRef<PhoneLocationFix | null>(initialFix);

  useEffect(() => {
    liveFixRef.current = liveFix;
  }, [liveFix]);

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
          const analysis = analyzeLocationFixQuality(nextFix, prev);
          if (!analysis.shouldAcceptUpdate && prev) {
            return prev;
          }
          return nextFix;
        });
        if (!userEditedCoordsRef.current) {
          setCoordLatInput(nextFix.lat.toFixed(6));
          setCoordLngInput(nextFix.lng.toFixed(6));
          setCoordError(null);
        }
        setGpsState('locked');
        setGpsError(null);
      },
      onError: (msg) => {
        setGpsError(msg);
        setGpsState((prev) => (prev === 'locked' ? 'locked' : 'error'));
      },
    });
  }, []);

  const silentAutoReadClipboard = useCallback(async () => {
    setClipboardBusy(true);
    const result = await readWhatsAppLocationFromClipboard();
    setClipboardBusy(false);
    if (result.ok) {
      setWhatsappCandidateFix(result.fix);
      setClipboardFeedback(null);
      return result.fix;
    }
    return null;
  }, []);

  const triggerWhatsAppCommandLaunch = useCallback(
    (fixToShare?: PhoneLocationFix | null) => {
      if (cancelWaLaunchRef.current) {
        cancelWaLaunchRef.current();
        cancelWaLaunchRef.current = null;
      }
      setWaStage('launching');
      setClipboardFeedback(null);
      setCoordError(null);

      // Automatically read clipboard first in case user already copied a WhatsApp location pin
      void silentAutoReadClipboard();

      const nativeHref = buildWhatsAppNativeAppHref(
        fixToShare ?? liveFixRef.current ?? initialFix,
        shareContextNote
      );

      cancelWaLaunchRef.current = launchWhatsAppAppWithFallback(
        nativeHref,
        {
          onOpened: () => {
            setWaStage('opened_whatsapp');
          },
          onReturned: () => {
            setWaStage('returned_from_whatsapp');
            void silentAutoReadClipboard();
          },
          onUnavailable: () => {
            // WhatsApp did not open on this device -> automatically prompt Phone Number Coordinates
            setWaStage('no_whatsapp_phone_coords');
            userEditedCoordsRef.current = false;
            startFreshPhonePull();
          },
        },
        1450
      );
    },
    [initialFix, shareContextNote, silentAutoReadClipboard, startFreshPhonePull]
  );

  // Lifecycle when sheet opens/closes
  useEffect(() => {
    if (!open) {
      if (stopWatchRef.current) {
        stopWatchRef.current();
        stopWatchRef.current = null;
      }
      if (cancelWaLaunchRef.current) {
        cancelWaLaunchRef.current();
        cancelWaLaunchRef.current = null;
      }
      setScanAttempt(0);
      setClipboardFeedback(null);
      setPasteError(null);
      setCoordError(null);
      setWaStage('idle');
      userEditedCoordsRef.current = false;
      return;
    }

    if (initialFix) {
      setLiveFix(initialFix);
      if (!userEditedCoordsRef.current) {
        setCoordLatInput(initialFix.lat.toFixed(6));
        setCoordLngInput(initialFix.lng.toFixed(6));
      }
    }

    if (mode === 'incoming_whatsapp' && incomingFix) {
      setWhatsappCandidateFix(incomingFix);
      setWaStage('returned_from_whatsapp');
      return;
    }

    if (mode === 'whatsapp_command') {
      // Immediately start reading phone GPS AND automatically open WhatsApp
      startFreshPhonePull();
      triggerWhatsAppCommandLaunch(initialFix);
      return () => {
        if (stopWatchRef.current) {
          stopWatchRef.current();
          stopWatchRef.current = null;
        }
        if (cancelWaLaunchRef.current) {
          cancelWaLaunchRef.current();
          cancelWaLaunchRef.current = null;
        }
      };
    }

    if (mode === 'location_off_prompt' && scanAttempt === 0 && !initialFix) {
      setGpsState('error');
      setGpsError(
        gpsFailureReason ||
          'Phone Location appears OFF or blocked. Switch ON Location on your phone and tap Retry GPS, or pull your location from WhatsApp or phone number coordinates below.'
      );
      return;
    }

    startFreshPhonePull();
    return () => {
      if (stopWatchRef.current) {
        stopWatchRef.current();
        stopWatchRef.current = null;
      }
    };
  }, [
    open,
    scanAttempt,
    startFreshPhonePull,
    initialFix,
    incomingFix,
    mode,
    gpsFailureReason,
    triggerWhatsAppCommandLaunch,
  ]);

  if (!open) return null;

  const activeFix = liveFix;
  const accuracyMeters = activeFix?.accuracyMeters ?? null;
  const isPhoneCoordsFallback = waStage === 'no_whatsapp_phone_coords';
  const isWhatsAppCommandView =
    mode === 'whatsapp_command' ||
    mode === 'incoming_whatsapp' ||
    waStage === 'launching' ||
    waStage === 'opened_whatsapp' ||
    waStage === 'returned_from_whatsapp' ||
    isPhoneCoordsFallback;
  const isLocationOffState =
    !isWhatsAppCommandView &&
    !activeFix &&
    (gpsState === 'error' || mode === 'location_off_prompt');

  const accuracyQuality =
    accuracyMeters === null
      ? 'text-blue-700 bg-blue-50 border-blue-200'
      : accuracyMeters <= 25
        ? 'text-emerald-800 bg-emerald-50 border-emerald-300'
        : accuracyMeters <= 75
          ? 'text-amber-800 bg-amber-50 border-amber-300'
          : 'text-blue-800 bg-blue-50 border-blue-200';

  const whatsappWebHref = activeFix
    ? buildWhatsAppLocationShareHref(activeFix, shareContextNote)
    : `https://wa.me/?text=${encodeURIComponent(
        `${shareContextNote}\nShare your current location pin in WhatsApp, then copy it back to B-Express.`
      )}`;

  const handleCopyLocation = async () => {
    if (!activeFix) return;
    const text = `${shareContextNote}\n${activeFix.label}${
      activeFix.accuracyMeters ? ` (Accurate to ${activeFix.accuracyMeters}m)` : ''
    }\nCoordinates: ${activeFix.lat.toFixed(6)}, ${activeFix.lng.toFixed(6)}\n${activeFix.mapsUrl}`;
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
          text: `${shareContextNote}\n${activeFix.label} (${activeFix.lat.toFixed(6)}, ${activeFix.lng.toFixed(6)})`,
          url: activeFix.mapsUrl,
        });
        return;
      } catch {
        // User cancelled share sheet or browser rejected; fall back to copy
      }
    }
    await handleCopyLocation();
  };

  const handleAllowWhatsAppClipboardSync = async () => {
    setClipboardBusy(true);
    setClipboardFeedback(null);
    setPasteError(null);
    const result = await readWhatsAppLocationFromClipboard();
    setClipboardBusy(false);

    if (result.ok) {
      setWhatsappCandidateFix(result.fix);
      setLiveFix(result.fix);
      setGpsState('locked');
      setGpsError(null);
      return;
    }

    setClipboardFeedback(result.message);
  };

  const handleAcceptWhatsAppFix = (fixToAccept: PhoneLocationFix) => {
    onConfirmLocation(fixToAccept);
    onClose();
  };

  const handleUsePastedWhatsAppLink = async () => {
    setPasteError(null);
    const parsed = parseWhatsAppLocationText(pastedLink);
    if (!parsed) {
      setPasteError(
        'Paste a valid WhatsApp location link (e.g. https://maps.google.com/?q=-9.3382,32.7621) or coordinates (-9.3382, 32.7621).'
      );
      return;
    }
    setAcceptingCoords(true);
    const baseFix = createPhoneLocationFix(parsed.lat, parsed.lng, {
      accuracyMeters: null,
      source: 'whatsapp_link',
    });
    const enriched = await enrichFixWithRealPlaceName(baseFix);
    setAcceptingCoords(false);
    setLiveFix(enriched);
    setWhatsappCandidateFix(enriched);
    setGpsState('locked');
    setPastedLink('');
    onConfirmLocation(enriched);
    onClose();
  };

  const handleAcceptPhoneNumberCoordinates = async () => {
    setCoordError(null);
    const lat = Number(coordLatInput.trim());
    const lng = Number(coordLngInput.trim());
    if (!coordLatInput.trim() || !coordLngInput.trim() || !isValidGeoCoord({ lat, lng })) {
      setCoordError(
        'Enter valid numeric coordinates: Latitude between -90 and 90 (e.g. -9.321045) and Longitude between -180 and 180 (e.g. 32.758120), or tap Read Phone GPS Numbers.'
      );
      return;
    }
    setAcceptingCoords(true);
    const matchesLiveGps =
      activeFix &&
      Math.abs(activeFix.lat - lat) < 0.00005 &&
      Math.abs(activeFix.lng - lng) < 0.00005;
    const baseFix = createPhoneLocationFix(lat, lng, {
      accuracyMeters: matchesLiveGps ? activeFix.accuracyMeters : null,
      heading: matchesLiveGps ? activeFix.heading : null,
      speedMps: matchesLiveGps ? activeFix.speedMps : null,
      source: matchesLiveGps ? 'gps' : 'phone_coords',
    });
    const enriched = await enrichFixWithRealPlaceName(baseFix);
    setAcceptingCoords(false);
    onConfirmLocation(enriched);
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
        {/* Header */}
        <div
          className={`text-white px-5 py-4 flex items-center justify-between gap-3 shrink-0 ${
            isPhoneCoordsFallback
              ? 'bg-blue-900'
              : isWhatsAppCommandView
                ? 'bg-[#128C7E]'
                : isLocationOffState
                  ? 'bg-blue-900'
                  : 'bg-emerald-700'
          }`}
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-full bg-white/15 border border-white/30 flex items-center justify-center shrink-0">
              {isPhoneCoordsFallback ? (
                <Hash className="w-5 h-5 text-amber-300" />
              ) : isWhatsAppCommandView ? (
                <MessageCircle className="w-5 h-5 text-white" />
              ) : isLocationOffState ? (
                <Smartphone className="w-5 h-5 text-amber-300" />
              ) : (
                <Navigation className="w-5 h-5 text-white fill-white" />
              )}
            </div>
            <div className="min-w-0">
              <h3 className="text-base font-extrabold leading-tight truncate">
                {isPhoneCoordsFallback
                  ? 'Accept Phone Number Coordinates'
                  : mode === 'incoming_whatsapp'
                    ? 'Accept Shared WhatsApp Location'
                    : isWhatsAppCommandView
                      ? 'Share WhatsApp Location'
                      : isLocationOffState
                        ? 'Turn On Location or Sync WhatsApp'
                        : title}
              </h3>
              <p className="text-[11px] text-white/85 mt-0.5 truncate">
                {isPhoneCoordsFallback
                  ? `WhatsApp not found · Sync ${accountLabel} using phone coordinates`
                  : waStage === 'launching'
                    ? 'Reading coordinates & opening WhatsApp automatically...'
                    : waStage === 'opened_whatsapp'
                      ? 'WhatsApp opened · Return here to accept your coordinates'
                      : waStage === 'returned_from_whatsapp'
                        ? `Ready to accept WhatsApp coordinates into ${accountLabel}`
                        : gpsState === 'locating' && !activeFix
                          ? 'Analyzing phone Location & satellite GPS...'
                          : activeFix?.accuracyMeters
                            ? `Live GPS Pinpoint · ±${activeFix.accuracyMeters}m · Auto-tracking ON`
                            : activeFix
                              ? 'Pinpoint Ready · Updates live as you move'
                              : 'Switch ON phone Location or sync via WhatsApp'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Location Sync"
            className="p-2 rounded-full hover:bg-white/15 text-white transition-colors shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4 overflow-y-auto">
          {/* 1. ACCEPTED WHATSAPP COORDINATES CONFIRMATION PROMPT (when auto-read from clipboard or ?wa_loc= command) */}
          {whatsappCandidateFix && (
            <div className="bg-emerald-50 border-2 border-[#25D366] rounded-2xl p-4 space-y-3 shadow-xs">
              <div className="flex items-start gap-2.5">
                <CheckCircle2 className="w-5 h-5 text-[#128C7E] shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <div className="text-xs font-extrabold uppercase tracking-wide text-[#128C7E]">
                    WhatsApp Coordinates Detected
                  </div>
                  <div className="text-sm font-extrabold text-slate-900 mt-0.5">
                    {whatsappCandidateFix.label}
                  </div>
                  <div className="text-xs font-mono font-bold text-emerald-900 mt-0.5">
                    Lat: {whatsappCandidateFix.lat.toFixed(6)} · Lng:{' '}
                    {whatsappCandidateFix.lng.toFixed(6)}
                  </div>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => handleAcceptWhatsAppFix(whatsappCandidateFix)}
                  className="min-h-[44px] px-3.5 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] text-white font-extrabold text-xs flex items-center justify-center gap-1.5 shadow-xs transition-colors"
                >
                  <Check className="w-4 h-4 shrink-0" />
                  <span>Accept to {accountLabel}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setWhatsappCandidateFix(null)}
                  className="min-h-[44px] px-3.5 rounded-xl bg-white hover:bg-slate-50 border border-slate-300 text-slate-700 font-bold text-xs flex items-center justify-center gap-1.5 transition-colors"
                >
                  <X className="w-4 h-4 shrink-0" />
                  <span>Use Different Location</span>
                </button>
              </div>
            </div>
          )}

          {/* 2. NO-WHATSAPP FALLBACK: ACCEPT PHONE LOCATION USING NUMBER COORDINATES */}
          {isPhoneCoordsFallback && (
            <div className="bg-blue-50 border-2 border-blue-400 rounded-2xl p-4 space-y-3.5">
              <div className="flex items-start gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-blue-700 text-white flex items-center justify-center shrink-0">
                  <Compass className="w-5 h-5" />
                </div>
                <div className="space-y-1 min-w-0">
                  <h4 className="text-sm font-extrabold text-blue-950">
                    WhatsApp Not Detected · Use Phone Number Coordinates
                  </h4>
                  <p className="text-[11px] text-blue-900 leading-relaxed">
                    Accept your phone&apos;s exact latitude &amp; longitude numbers below to pin{' '}
                    <span className="font-bold">{accountLabel}</span> directly on the map.
                  </p>
                </div>
              </div>

              {/* Live Phone GPS Readout Bar */}
              <div className="bg-white border border-blue-200 rounded-xl p-3 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[11px] font-extrabold text-slate-800 truncate">
                    {activeFix
                      ? activeFix.label
                      : gpsState === 'locating'
                        ? 'Reading your phone GPS coordinates...'
                        : 'Enter your phone coordinates or tap Read GPS'}
                  </div>
                  <div className="text-[11px] text-slate-600 mt-0.5">
                    {activeFix?.accuracyMeters
                      ? `Phone GPS locked (±${activeFix.accuracyMeters}m)`
                      : gpsError
                        ? 'Phone GPS off — you can type your number coordinates below'
                        : 'Auto-fills Latitude & Longitude from your phone'}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    userEditedCoordsRef.current = false;
                    startFreshPhonePull();
                  }}
                  className="px-2.5 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-[11px] font-extrabold inline-flex items-center gap-1 shrink-0 transition-colors"
                >
                  <Crosshair
                    className={`w-3.5 h-3.5 ${gpsState === 'locating' && !activeFix ? 'animate-spin' : ''}`}
                  />
                  <span>Read Phone GPS</span>
                </button>
              </div>

              {/* Editable Numeric Coordinate Inputs */}
              <div className="grid grid-cols-2 gap-2.5">
                <div className="space-y-1">
                  <label className="block text-[11px] font-extrabold text-blue-950">
                    Latitude (Number)
                  </label>
                  <input
                    type="number"
                    step="any"
                    inputMode="decimal"
                    value={coordLatInput}
                    onChange={(e) => {
                      userEditedCoordsRef.current = true;
                      setCoordLatInput(e.target.value);
                      setCoordError(null);
                    }}
                    placeholder="-9.321045"
                    className="w-full min-h-[42px] px-3 rounded-xl bg-white border border-blue-300 focus:border-blue-700 font-mono text-xs font-bold text-slate-900 outline-none"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-[11px] font-extrabold text-blue-950">
                    Longitude (Number)
                  </label>
                  <input
                    type="number"
                    step="any"
                    inputMode="decimal"
                    value={coordLngInput}
                    onChange={(e) => {
                      userEditedCoordsRef.current = true;
                      setCoordLngInput(e.target.value);
                      setCoordError(null);
                    }}
                    placeholder="32.758120"
                    className="w-full min-h-[42px] px-3 rounded-xl bg-white border border-blue-300 focus:border-blue-700 font-mono text-xs font-bold text-slate-900 outline-none"
                  />
                </div>
              </div>

              {coordError && (
                <div className="bg-red-50 border border-red-200 text-red-800 rounded-xl px-3 py-2 text-[11px] font-semibold">
                  {coordError}
                </div>
              )}

              <button
                type="button"
                disabled={acceptingCoords || !coordLatInput.trim() || !coordLngInput.trim()}
                onClick={() => void handleAcceptPhoneNumberCoordinates()}
                className="w-full min-h-[46px] px-4 rounded-xl bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-white font-extrabold text-xs sm:text-sm flex items-center justify-center gap-2 shadow-sm transition-colors"
              >
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>
                  {acceptingCoords
                    ? 'Pinning Phone Coordinates...'
                    : 'Accept Phone Number Coordinates'}
                </span>
              </button>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-blue-200 text-[11px]">
                <button
                  type="button"
                  onClick={() => triggerWhatsAppCommandLaunch(activeFix)}
                  className="font-extrabold text-[#128C7E] hover:underline inline-flex items-center gap-1"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  <span>Try Opening WhatsApp Again</span>
                </button>
                <a
                  href={whatsappWebHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-bold text-blue-800 hover:underline inline-flex items-center gap-1"
                >
                  <span>Use WhatsApp Web</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              </div>
            </div>
          )}

          {/* 3. WHATSAPP COMMAND PROMPT (Auto-opening WhatsApp + Accept Coordinates on Return) */}
          {isWhatsAppCommandView && !isPhoneCoordsFallback && (
            <div className="bg-emerald-50/90 border-2 border-[#25D366] rounded-2xl p-4 space-y-3">
              <div className="flex items-start gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-[#25D366] text-white flex items-center justify-center shrink-0">
                  <MessageCircle className="w-5 h-5" />
                </div>
                <div className="space-y-1 min-w-0">
                  <h4 className="text-sm font-extrabold text-emerald-950">
                    {waStage === 'launching'
                      ? 'Opening WhatsApp Automatically...'
                      : waStage === 'opened_whatsapp'
                        ? 'WhatsApp Opened · Share Your Coordinates'
                        : 'Accept Your Current Coordinates from WhatsApp'}
                  </h4>
                  <p className="text-[11px] text-emerald-900 leading-relaxed">
                    {waStage === 'launching'
                      ? 'Reading your location and launching WhatsApp now. If WhatsApp is not installed, phone number coordinates will open automatically.'
                      : 'In WhatsApp, share or copy your Current Location pin (📎 → Location), then tap Accept WhatsApp Coordinates below — or tap your B-Express return link.'}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={clipboardBusy}
                  onClick={() => void handleAllowWhatsAppClipboardSync()}
                  className="min-h-[44px] px-3 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] disabled:opacity-60 text-white font-extrabold text-xs flex items-center justify-center gap-1.5 shadow-xs transition-colors"
                >
                  <ClipboardCheck className="w-4 h-4 shrink-0" />
                  <span>
                    {clipboardBusy ? 'Reading WhatsApp...' : 'Accept WhatsApp Coordinates'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => triggerWhatsAppCommandLaunch(activeFix)}
                  className="min-h-[44px] px-3 rounded-xl bg-white hover:bg-emerald-50 border border-emerald-300 text-emerald-900 font-extrabold text-xs flex items-center justify-center gap-1.5 transition-colors"
                >
                  <Share2 className="w-3.5 h-3.5 shrink-0" />
                  <span>Open WhatsApp App</span>
                </button>
              </div>

              {clipboardFeedback && (
                <div className="bg-white border border-amber-300 text-amber-900 rounded-xl px-3 py-2 text-[11px] font-semibold">
                  {clipboardFeedback}
                </div>
              )}

              {/* Direct Switch to Phone Number Coordinates if user doesn't have WhatsApp */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-emerald-200/80 text-[11px]">
                <button
                  type="button"
                  onClick={() => {
                    if (cancelWaLaunchRef.current) {
                      cancelWaLaunchRef.current();
                      cancelWaLaunchRef.current = null;
                    }
                    setWaStage('no_whatsapp_phone_coords');
                    userEditedCoordsRef.current = false;
                    startFreshPhonePull();
                  }}
                  className="font-extrabold text-blue-800 hover:underline inline-flex items-center gap-1"
                >
                  <Hash className="w-3.5 h-3.5" />
                  <span>No WhatsApp? Use Phone Number Coordinates</span>
                </button>
                <a
                  href={whatsappWebHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-bold text-emerald-800 hover:underline inline-flex items-center gap-1"
                >
                  <span>WhatsApp Web</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              </div>
            </div>
          )}

          {/* Turn-On Phone Location Prompt when phone GPS is OFF / Blocked (standard sync mode) */}
          {isLocationOffState && (
            <div className="bg-amber-50 border-2 border-amber-300 rounded-2xl p-4 space-y-3">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <h4 className="text-xs sm:text-sm font-extrabold text-amber-950">
                    Phone Location Switch Is Off or Blocked
                  </h4>
                  <p className="text-[11px] text-amber-900 leading-relaxed">
                    {gpsError ||
                      'We could not detect an active Location signal on your device. Turn ON Location in your phone, share from WhatsApp, or enter your phone number coordinates.'}
                  </p>
                </div>
              </div>

              <div className="bg-white/90 border border-amber-200 rounded-xl p-3 space-y-1.5 text-[11px] text-slate-800">
                <div className="font-extrabold text-blue-950">How to turn on Phone Location:</div>
                <div>
                  <span className="font-bold text-emerald-800">Android:</span> Swipe down from top
                  of screen → tap <span className="font-bold">Location</span> ON → allow browser
                  permission.
                </div>
                <div>
                  <span className="font-bold text-blue-800">iPhone:</span> Settings → Privacy &amp;
                  Security → <span className="font-bold">Location Services</span> ON → Safari/Chrome
                  While Using.
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setScanAttempt((n) => n + 1)}
                  className="w-full min-h-[44px] px-3 rounded-xl bg-blue-700 hover:bg-blue-800 text-white font-extrabold text-xs flex items-center justify-center gap-1.5 shadow-xs transition-colors"
                >
                  <Crosshair className="w-4 h-4 shrink-0" />
                  <span>Retry Phone GPS</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setWaStage('no_whatsapp_phone_coords');
                    userEditedCoordsRef.current = false;
                  }}
                  className="w-full min-h-[44px] px-3 rounded-xl bg-white hover:bg-blue-50 border border-blue-300 text-blue-900 font-extrabold text-xs flex items-center justify-center gap-1.5 transition-colors"
                >
                  <Hash className="w-4 h-4 shrink-0" />
                  <span>Use Number Coordinates</span>
                </button>
              </div>
            </div>
          )}

          {/* Live Phone GPS Pin Card (shown when not in location-off or phone-coords fallback) */}
          {!isLocationOffState && !isPhoneCoordsFallback && (
            <div className="bg-emerald-50/60 border-2 border-emerald-300 rounded-2xl p-4 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-start gap-3 min-w-0">
                  <div className="relative flex items-center justify-center w-11 h-11 rounded-full bg-emerald-100 border border-emerald-300 shrink-0">
                    <span className="absolute inset-0 rounded-full bg-emerald-400/30 animate-ping" />
                    <Crosshair
                      className={`w-5 h-5 text-emerald-700 relative ${
                        gpsState === 'locating' && !activeFix ? 'animate-spin' : ''
                      }`}
                    />
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-extrabold text-slate-900">
                      {activeFix ? activeFix.label : 'Pinpointing your exact phone GPS...'}
                    </div>
                    <div className="text-xs text-slate-600 mt-0.5">
                      {activeFix ? (
                        <span className="font-mono font-semibold text-emerald-900">
                          {activeFix.lat.toFixed(6)}, {activeFix.lng.toFixed(6)}
                        </span>
                      ) : (
                        'Allow Location access on your phone so B-Express can pinpoint and follow you live.'
                      )}
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setScanAttempt((n) => n + 1)}
                  title="Re-sync fresh phone GPS"
                  className="px-2.5 py-1.5 rounded-xl bg-white hover:bg-emerald-100 border border-emerald-300 text-emerald-900 text-[11px] font-extrabold inline-flex items-center gap-1 shrink-0 transition-colors"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 ${gpsState === 'locating' && !activeFix ? 'animate-spin' : ''}`}
                  />
                  <span>Re-Sync</span>
                </button>
              </div>

              {activeFix && (
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-emerald-200/80">
                  <span
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-extrabold ${accuracyQuality}`}
                  >
                    <span className="w-2 h-2 rounded-full bg-emerald-600 animate-pulse" />
                    {accuracyMeters
                      ? `Pinpoint ±${accuracyMeters}m · Live Tracking Ready`
                      : 'Exact Pin Ready'}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setWaStage('no_whatsapp_phone_coords');
                      userEditedCoordsRef.current = false;
                      setCoordLatInput(activeFix.lat.toFixed(6));
                      setCoordLngInput(activeFix.lng.toFixed(6));
                    }}
                    className="text-[11px] font-bold text-blue-700 hover:underline inline-flex items-center gap-1"
                  >
                    <Hash className="w-3 h-3" />
                    <span>Edit Coordinates</span>
                  </button>
                </div>
              )}

              {gpsError && (
                <div className="bg-amber-50 border border-amber-300 text-amber-950 rounded-xl px-3 py-2 text-xs font-semibold">
                  {gpsError}
                </div>
              )}
            </div>
          )}

          {/* Primary Action when Live Fix is Locked (not in phone-coords fallback where button is inside card) */}
          {activeFix && !isPhoneCoordsFallback && (
            <button
              type="button"
              onClick={() => {
                onConfirmLocation(activeFix);
                onClose();
              }}
              className="w-full min-h-[48px] px-4 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-sm flex items-center justify-center gap-2 shadow-sm transition-colors"
            >
              <Send className="w-4 h-4 shrink-0" />
              <span>
                {`${confirmButtonLabel}${
                  activeFix.accuracyMeters ? ` (±${activeFix.accuracyMeters}m)` : ''
                }`}
              </span>
            </button>
          )}

          {/* Paste WhatsApp Location Link / Coordinates Box (always available) */}
          <div className="rounded-2xl p-4 space-y-3 border bg-slate-50 border-slate-200">
            {!isWhatsAppCommandView && (
              <div className="space-y-2 pb-2 border-b border-slate-200">
                <div className="flex items-center gap-2 text-xs font-extrabold text-emerald-950">
                  <MessageCircle className="w-4 h-4 text-[#1da851] shrink-0" />
                  <span>Share Account Location via WhatsApp</span>
                </div>
                <p className="text-[11px] text-slate-600 leading-relaxed">
                  Automatically opens WhatsApp to share or read your current coordinates. If
                  WhatsApp isn&apos;t installed, it switches to phone number coordinates.
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => triggerWhatsAppCommandLaunch(activeFix)}
                    className="min-h-[42px] px-3 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] text-white font-extrabold text-xs flex items-center justify-center gap-1.5 shadow-xs transition-colors"
                  >
                    <Share2 className="w-4 h-4 shrink-0" />
                    <span>Share WhatsApp Location</span>
                  </button>
                  <button
                    type="button"
                    disabled={clipboardBusy}
                    onClick={() => void handleAllowWhatsAppClipboardSync()}
                    className="min-h-[42px] px-3 rounded-xl bg-white hover:bg-emerald-50 border border-emerald-300 text-emerald-900 font-extrabold text-xs flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <ClipboardCheck className="w-4 h-4 shrink-0" />
                    <span>{clipboardBusy ? 'Reading...' : 'Paste from Clipboard'}</span>
                  </button>
                </div>
                {clipboardFeedback && (
                  <div className="bg-white border border-amber-300 text-amber-900 rounded-xl px-3 py-2 text-[11px] font-semibold">
                    {clipboardFeedback}
                  </div>
                )}
              </div>
            )}

            {/* Direct Paste Box for WhatsApp Location Link or Number Coordinates */}
            <div className="space-y-1.5">
              <label className="flex items-center gap-1.5 text-[11px] font-extrabold text-blue-950">
                <Link2 className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                <span>Paste WhatsApp Location Link or Coordinates</span>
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
                      void handleUsePastedWhatsAppLink();
                    }
                  }}
                  placeholder="https://maps.google.com/?q=-9.3382,32.7621 or -9.3382, 32.7621"
                  className="flex-1 min-h-[40px] px-3 rounded-xl bg-white border border-slate-300 focus:border-emerald-600 text-xs outline-none"
                />
                <button
                  type="button"
                  disabled={!pastedLink.trim() || acceptingCoords}
                  onClick={() => void handleUsePastedWhatsAppLink()}
                  className="min-h-[40px] px-3.5 rounded-xl bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-white text-xs font-extrabold inline-flex items-center gap-1 shrink-0"
                >
                  <MapPin className="w-3.5 h-3.5" />
                  <span>Accept</span>
                </button>
              </div>
              {pasteError && (
                <p className="text-[11px] font-semibold text-red-700">{pasteError}</p>
              )}
            </div>
          </div>

          {/* Share / Copy Active Pin Actions (when a fix is locked) */}
          {activeFix && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1 border-t border-slate-200">
              <a
                href={whatsappWebHref}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[42px] px-3.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 text-emerald-900 font-extrabold text-xs flex items-center justify-center gap-2 transition-colors"
              >
                <Share2 className="w-4 h-4 text-[#1da851] shrink-0" />
                <span>Send via WhatsApp Web</span>
              </a>

              <button
                type="button"
                onClick={() => void handleNativePhoneShare()}
                className="min-h-[42px] px-3.5 rounded-xl bg-blue-50 hover:bg-blue-100 border border-blue-200 text-blue-950 font-extrabold text-xs flex items-center justify-center gap-2 transition-colors"
              >
                {copied ? (
                  <>
                    <Check className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span className="text-emerald-800">Coordinates Copied!</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-4 h-4 text-blue-700 shrink-0" />
                    <span>Copy / Share Coordinates</span>
                  </>
                )}
              </button>
            </div>
          )}

          {/* Direct Geolocation -> Google Maps Query Link Button */}
          <div className="pt-2 border-t border-slate-200 flex justify-center">
            <OpenInGoogleMapsButton
              fallbackCoords={activeFix ? { lat: activeFix.lat, lng: activeFix.lng } : null}
              className="w-full min-h-[42px] px-4 bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white rounded-xl text-xs font-extrabold inline-flex items-center justify-center gap-2 shadow-xs transition-colors"
            />
          </div>
        </div>
      </div>
    </div>
  );
}
