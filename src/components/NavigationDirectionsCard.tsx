import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUp,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  CornerUpLeft,
  CornerUpRight,
  Flag,
  Navigation,
  RotateCcw,
  Square,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { haversineKm } from '../data/nakondePlaces';
import type { LatLngLiteral, RouteStep } from '../types';
import {
  classifyManeuver,
  isVoiceSupported,
  speakNavigationEnd,
  speakNavigationStart,
  speakNavigationTurn,
  stopVoiceNavigation,
  unlockVoiceNavigationAudio,
} from '../utils/voiceNavigation';

interface NavigationDirectionsCardProps {
  isTripStarted: boolean;
  title: string;
  subtitle: string;
  originLabel?: string;
  destinationName?: string;
  destinationCoords?: LatLngLiteral | null;
  userLocation?: LatLngLiteral | null;
  steps: RouteStep[];
  routeSource?: 'google_routes' | 'direct_estimate';
  autoStartSignal?: number;
  autoEndSignal?: number;
  allowAutoVoice?: boolean;
  onArrived?: (destinationName: string) => void;
  onConfirmArrival?: () => void;
  onCancelRide?: () => void;
  actionBusy?: boolean;
  onNavigationStateChange?: (active: boolean) => void;
  className?: string;
}

function ManeuverArrow({ step, size = 'lg' }: { step?: RouteStep | null; size?: 'sm' | 'lg' }) {
  const parsed = classifyManeuver(step);
  const cls = size === 'lg' ? 'w-6 h-6' : 'w-4 h-4';

  switch (parsed.kind) {
    case 'turn_left':
    case 'slight_left':
    case 'sharp_left':
    case 'roundabout_left':
      return <CornerUpLeft className={cls} />;
    case 'turn_right':
    case 'slight_right':
    case 'sharp_right':
    case 'roundabout_right':
      return <CornerUpRight className={cls} />;
    case 'uturn':
      return <RotateCcw className={cls} />;
    case 'arrive':
      return <Flag className={cls} />;
    case 'depart':
      return <Navigation className={cls} />;
    default:
      return <ArrowUp className={cls} />;
  }
}

export function NavigationDirectionsCard({
  isTripStarted,
  title,
  subtitle,
  originLabel,
  destinationName,
  destinationCoords,
  userLocation,
  steps,
  routeSource,
  autoStartSignal = 0,
  autoEndSignal = 0,
  allowAutoVoice = true,
  onArrived,
  onConfirmArrival,
  onCancelRide,
  actionBusy = false,
  onNavigationStateChange,
  className = '',
}: NavigationDirectionsCardProps) {
  const [expanded, setExpanded] = useState(false);
  const [navActive, setNavActive] = useState(false);
  const [navEnded, setNavEnded] = useState(false);
  const [arrivedAtDest, setArrivedAtDest] = useState(false);
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const [activeStepIdx, setActiveStepIdx] = useState(0);
  const [liveDistanceToTurnMeters, setLiveDistanceToTurnMeters] = useState<number | null>(null);

  const announcedTurnKeysRef = useRef<Set<string>>(new Set());
  const lastStartSignalRef = useRef(autoStartSignal);
  const lastEndSignalRef = useRef(autoEndSignal);
  const voiceSupported = useMemo(() => isVoiceSupported(), []);

  const routeSignature = useMemo(
    () =>
      `${destinationName || ''}|${steps
        .map((s) => `${s.instruction}:${s.distanceText}`)
        .join('>')}`,
    [destinationName, steps]
  );

  // Reset step cursor cleanly whenever the Google Maps route changes
  useEffect(() => {
    setActiveStepIdx(0);
    setLiveDistanceToTurnMeters(null);
    announcedTurnKeysRef.current.clear();
    setNavEnded(false);
    setArrivedAtDest(false);
  }, [routeSignature]);

  // Stop speech cleanly on unmount
  useEffect(() => {
    return () => {
      stopVoiceNavigation();
    };
  }, []);

  const currentStep = steps[activeStepIdx] ?? steps[0];
  const nextStep = steps[activeStepIdx + 1] ?? null;
  const currentManeuver = classifyManeuver(currentStep);
  const resolvedDestName = destinationName?.trim() || 'your destination';

  const handleStartNavigation = useCallback(() => {
    unlockVoiceNavigationAudio();
    announcedTurnKeysRef.current.clear();
    setActiveStepIdx(0);
    setNavEnded(false);
    setArrivedAtDest(false);
    setNavActive(true);
    onNavigationStateChange?.(true);

    const firstStep = steps[0];
    if (firstStep) {
      announcedTurnKeysRef.current.add('step-0-start');
    }
    speakNavigationStart(resolvedDestName, firstStep, voiceEnabled);
  }, [steps, resolvedDestName, voiceEnabled, onNavigationStateChange]);

  const handleEndNavigation = useCallback(
    (arrived = false) => {
      unlockVoiceNavigationAudio();
      setNavActive(false);
      setNavEnded(true);
      setArrivedAtDest(arrived);
      setLiveDistanceToTurnMeters(null);
      onNavigationStateChange?.(false);
      if (arrived) {
        onArrived?.(resolvedDestName);
      }
      // Audible, strictly restricted ending: speaks final Congratulations voice note or end cue then stays silent
      speakNavigationEnd(resolvedDestName, arrived, voiceEnabled);
    },
    [resolvedDestName, voiceEnabled, onNavigationStateChange, onArrived]
  );

  // Auto-trigger voice start when parent signals trip start (e.g., motorbike/driver picks up customer)
  useEffect(() => {
    if (!allowAutoVoice) {
      lastStartSignalRef.current = autoStartSignal;
      return;
    }
    if (autoStartSignal > lastStartSignalRef.current && steps.length > 0) {
      lastStartSignalRef.current = autoStartSignal;
      handleStartNavigation();
    }
  }, [autoStartSignal, allowAutoVoice, steps.length, handleStartNavigation]);

  // Auto-trigger arrival congratulations voice note when parent signals trip completion
  useEffect(() => {
    if (!allowAutoVoice) {
      lastEndSignalRef.current = autoEndSignal;
      return;
    }
    if (autoEndSignal > lastEndSignalRef.current) {
      lastEndSignalRef.current = autoEndSignal;
      handleEndNavigation(true);
    }
  }, [autoEndSignal, allowAutoVoice, handleEndNavigation]);

  // Live Current Location Turn-by-Turn & Arrival Engine (works freely in Nakonde & neighboring towns)
  useEffect(() => {
    if (!navActive || !userLocation || steps.length === 0) return;

    // 1. Check arrival at destination (within 45 meters -> automatic Congratulations voice note + message)
    const finalStep = steps[steps.length - 1];
    const destTarget: LatLngLiteral | null =
      destinationCoords ??
      (typeof finalStep?.endLat === 'number' && typeof finalStep?.endLng === 'number'
        ? { lat: finalStep.endLat, lng: finalStep.endLng }
        : null);

    if (destTarget) {
      const distToDestMeters = haversineKm(userLocation, destTarget) * 1000;
      if (distToDestMeters <= 45) {
        handleEndNavigation(true);
        return;
      }
    }

    // 2. Track live location proximity to upcoming Google Maps turn steps
    const step = steps[activeStepIdx];
    const upcoming = steps[activeStepIdx + 1];

    if (step && typeof step.endLat === 'number' && typeof step.endLng === 'number') {
      const distToStepEndMeters = Math.round(
        haversineKm(userLocation, { lat: step.endLat, lng: step.endLng }) * 1000
      );
      setLiveDistanceToTurnMeters(distToStepEndMeters);

      // Early audible heads-up for upcoming turn left / turn right (~120m before turn)
      if (upcoming && distToStepEndMeters <= 120 && distToStepEndMeters > 35) {
        const earlyKey = `step-${activeStepIdx + 1}-approach`;
        if (!announcedTurnKeysRef.current.has(earlyKey)) {
          announcedTurnKeysRef.current.add(earlyKey);
          speakNavigationTurn(upcoming, distToStepEndMeters, voiceEnabled);
        }
      }

      // Advance to the next step as location reaches the turn point (<= 35m)
      if (upcoming && distToStepEndMeters <= 35) {
        const nextIdx = activeStepIdx + 1;
        setActiveStepIdx(nextIdx);
        const nowKey = `step-${nextIdx}-now`;
        if (!announcedTurnKeysRef.current.has(nowKey)) {
          announcedTurnKeysRef.current.add(nowKey);
          speakNavigationTurn(upcoming, undefined, voiceEnabled);
        }
      }
    }
  }, [
    navActive,
    userLocation,
    steps,
    activeStepIdx,
    destinationCoords,
    voiceEnabled,
    handleEndNavigation,
  ]);

  const handleRepeatStep = () => {
    unlockVoiceNavigationAudio();
    if (arrivedAtDest) {
      speakNavigationEnd(resolvedDestName, true, true);
      return;
    }
    if (!currentStep) return;
    speakNavigationTurn(currentStep, liveDistanceToTurnMeters ?? undefined, true);
  };

  const handleStepPreview = (targetIdx: number) => {
    if (targetIdx < 0 || targetIdx >= steps.length) return;
    unlockVoiceNavigationAudio();
    setActiveStepIdx(targetIdx);
    const chosen = steps[targetIdx];
    if (chosen) {
      speakNavigationTurn(chosen, undefined, voiceEnabled);
    }
  };

  const handleNextStep = () => {
    if (activeStepIdx < steps.length - 1) {
      handleStepPreview(activeStepIdx + 1);
    } else {
      handleEndNavigation(true);
    }
  };

  const handleToggleVoice = () => {
    unlockVoiceNavigationAudio();
    setVoiceEnabled((prev) => {
      const next = !prev;
      if (!next) {
        stopVoiceNavigation();
      }
      return next;
    });
  };

  const cardTheme = arrivedAtDest
    ? 'bg-emerald-800 text-white border-emerald-400'
    : isTripStarted
      ? 'bg-emerald-700 text-white border-emerald-500'
      : 'bg-blue-700 text-white border-blue-500';

  const secondaryBtnTheme =
    arrivedAtDest || isTripStarted
      ? 'bg-emerald-900/75 hover:bg-emerald-950 text-white border-emerald-500/70'
      : 'bg-blue-800/85 hover:bg-blue-900 text-white border-blue-500/70';

  return (
    <div
      className={`rounded-2xl shadow-lg border backdrop-blur-sm transition-colors ${cardTheme} ${className}`}
    >
      {/* Celebratory Arrival Message Banner */}
      {arrivedAtDest && (
        <div className="px-3.5 py-2.5 bg-emerald-950/60 border-b border-emerald-400/40 rounded-t-2xl flex items-start justify-between gap-2.5">
          <div className="flex items-start gap-2 min-w-0">
            <CheckCircle2 className="w-5 h-5 text-amber-300 shrink-0 mt-0.5" />
            <div className="min-w-0">
              <div className="text-xs font-extrabold text-amber-200">
                Congratulations! You have reached your destination.
              </div>
              <div className="text-[11px] text-white/90 truncate">
                Arrived at {resolvedDestName}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={handleRepeatStep}
            className="min-h-[30px] px-2 rounded-lg bg-white/15 hover:bg-white/25 text-white text-[11px] font-bold flex items-center gap-1 shrink-0"
          >
            <Volume2 className="w-3.5 h-3.5" />
            <span>Play Song</span>
          </button>
        </div>
      )}

      {/* Top Maneuver Header */}
      <div className="p-3.5 sm:p-4 space-y-3">
        {originLabel && (
          <div className="text-[11px] font-semibold text-white/90 bg-black/15 rounded-lg px-2.5 py-1 truncate">
            From: <span className="font-extrabold text-white">{originLabel}</span> →{' '}
            <span className="font-extrabold text-amber-200">{resolvedDestName}</span>
          </div>
        )}

        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <div
              className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 shadow-xs ${
                arrivedAtDest
                  ? 'bg-amber-300 text-emerald-950'
                  : currentManeuver.isTurn
                    ? 'bg-amber-400 text-slate-950'
                    : 'bg-white text-blue-900'
              }`}
              title={arrivedAtDest ? 'Arrived' : currentManeuver.shortLabel}
            >
              {arrivedAtDest ? (
                <Flag className="w-6 h-6" />
              ) : (
                <ManeuverArrow step={currentStep} size="lg" />
              )}
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-wider text-white/85">
                <span>{title}</span>
                {routeSource === 'google_routes' && (
                  <span className="px-1.5 py-0.5 rounded bg-white/15 text-white">
                    Classic Map
                  </span>
                )}
                {navActive && (
                  <span className="px-1.5 py-0.5 rounded bg-amber-400 text-slate-950">
                    Voice Live
                  </span>
                )}
                {navEnded && !navActive && (
                  <span className="px-1.5 py-0.5 rounded bg-white/20 text-white">
                    {arrivedAtDest ? 'Arrived · Audio Off' : 'Ended · Audio Off'}
                  </span>
                )}
              </div>

              <div className="text-sm font-extrabold leading-snug mt-0.5 line-clamp-2">
                {arrivedAtDest
                  ? `Congratulations! You have reached ${resolvedDestName}.`
                  : currentStep
                    ? currentStep.instruction
                    : subtitle}
              </div>

              <div className="text-xs text-white/90 font-mono tabular-nums mt-0.5 flex flex-wrap items-center gap-1.5">
                <span className="font-sans font-bold text-amber-200">
                  {arrivedAtDest ? 'Destination Reached' : currentManeuver.shortLabel}
                </span>
                <span>·</span>
                {liveDistanceToTurnMeters !== null ? (
                  <span>In {liveDistanceToTurnMeters} m</span>
                ) : currentStep?.distanceText ? (
                  <span>{currentStep.distanceText}</span>
                ) : null}
                <span>·</span>
                <span>{subtitle}</span>
              </div>
            </div>
          </div>

          {/* Voice Mute / Unmute Toggle */}
          <button
            type="button"
            onClick={handleToggleVoice}
            title={voiceEnabled ? 'Mute voice directions' : 'Unmute voice directions'}
            aria-label={voiceEnabled ? 'Mute voice directions' : 'Unmute voice directions'}
            className={`min-h-[38px] min-w-[38px] rounded-xl border flex items-center justify-center shrink-0 transition-colors ${secondaryBtnTheme}`}
          >
            {voiceEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4 text-white/65" />}
          </button>
        </div>

        {/* Next Turn Preview Strip when Active */}
        {navActive && nextStep && (
          <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl bg-black/20 text-[11px] text-white/95">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="font-bold text-amber-200 shrink-0">Then:</span>
              <ManeuverArrow step={nextStep} size="sm" />
              <span className="truncate">{nextStep.instruction}</span>
            </div>
            {nextStep.distanceText && (
              <span className="font-mono font-bold text-white/80 shrink-0">
                {nextStep.distanceText}
              </span>
            )}
          </div>
        )}

        {/* Action Controls Row */}
        <div className="flex flex-wrap items-center gap-1.5">
          {!navActive ? (
            <button
              type="button"
              onClick={handleStartNavigation}
              className="min-h-[38px] px-3 py-1.5 rounded-xl bg-white hover:bg-blue-50 text-blue-950 font-extrabold text-xs flex items-center gap-1.5 shadow-xs transition-colors"
            >
              <Navigation className="w-3.5 h-3.5 text-emerald-600 fill-emerald-600" />
              <span>{arrivedAtDest ? 'Restart Navigation' : 'Start Voice Navigation'}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => handleEndNavigation(false)}
              className="min-h-[38px] px-3 py-1.5 rounded-xl bg-red-600 hover:bg-red-700 text-white font-extrabold text-xs flex items-center gap-1.5 shadow-xs transition-colors"
            >
              <Square className="w-3 h-3 fill-white" />
              <span>End Navigation</span>
            </button>
          )}

          {currentStep && voiceSupported && (
            <button
              type="button"
              onClick={handleRepeatStep}
              className={`min-h-[38px] px-2.5 py-1.5 rounded-xl border text-xs font-bold flex items-center gap-1 transition-colors ${secondaryBtnTheme}`}
            >
              <Volume2 className="w-3.5 h-3.5" />
              <span>{arrivedAtDest ? 'Play Arrival Song' : 'Hear Turn'}</span>
            </button>
          )}

          {steps.length > 0 && !arrivedAtDest && (
            <button
              type="button"
              onClick={handleNextStep}
              className={`min-h-[38px] px-2.5 py-1.5 rounded-xl border text-xs font-bold flex items-center gap-1 transition-colors ${secondaryBtnTheme}`}
            >
              <span>{activeStepIdx < steps.length - 1 ? 'Next Turn' : 'Arrive'}</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          )}

          {isTripStarted && onConfirmArrival && (
            <button
              type="button"
              disabled={actionBusy}
              onClick={() => {
                handleEndNavigation(true);
                onConfirmArrival();
              }}
              className="min-h-[38px] px-3 py-1.5 rounded-xl bg-amber-300 hover:bg-amber-200 text-slate-950 font-extrabold text-xs flex items-center gap-1.5 shadow-xs transition-colors disabled:opacity-60 whitespace-nowrap"
            >
              <Flag className="w-3.5 h-3.5" />
              <span>{actionBusy ? 'Ending...' : 'Arrived · End Ride'}</span>
            </button>
          )}

          {onCancelRide && (
            <button
              type="button"
              disabled={actionBusy}
              onClick={() => {
                stopVoiceNavigation();
                setNavActive(false);
                onNavigationStateChange?.(false);
                onCancelRide();
              }}
              className="min-h-[38px] px-3 py-1.5 rounded-xl bg-red-600 hover:bg-red-700 text-white font-extrabold text-xs flex items-center gap-1.5 shadow-xs transition-colors disabled:opacity-60 whitespace-nowrap"
            >
              <X className="w-3.5 h-3.5" />
              <span>{actionBusy ? 'Cancelling...' : 'Cancel Ride'}</span>
            </button>
          )}

          {steps.length > 1 && (
            <button
              type="button"
              onClick={() => setExpanded((prev) => !prev)}
              aria-label={expanded ? 'Hide turn-by-turn directions' : 'Show turn-by-turn directions'}
              className={`min-h-[38px] px-2.5 py-1.5 rounded-xl border text-xs font-bold flex items-center gap-1 ml-auto transition-colors ${secondaryBtnTheme}`}
            >
              <span>
                {activeStepIdx + 1}/{steps.length}
              </span>
              {expanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>
          )}
        </div>
      </div>

      {/* Expandable Turn-by-Turn Steps List */}
      {expanded && steps.length > 0 && (
        <div
          className={`max-h-52 overflow-y-auto px-3 pb-3 pt-2 border-t space-y-1.5 ${
            arrivedAtDest || isTripStarted
              ? 'border-emerald-500/70 bg-emerald-900/45'
              : 'border-blue-500/70 bg-blue-800/45'
          } rounded-b-2xl`}
        >
          {steps.map((step, idx) => {
            const isCurrent = idx === activeStepIdx;
            const parsed = classifyManeuver(step);
            return (
              <button
                key={`${idx}-${step.instruction}`}
                type="button"
                onClick={() => handleStepPreview(idx)}
                className={`w-full text-left flex items-start justify-between gap-2 p-2 rounded-xl text-xs transition-colors ${
                  isCurrent
                    ? 'bg-white/20 ring-1 ring-white/40 font-bold'
                    : 'hover:bg-white/10 text-white/90'
                }`}
              >
                <div className="flex items-start gap-2 min-w-0">
                  <span
                    className={`w-6 h-6 rounded-lg flex items-center justify-center shrink-0 mt-0.5 ${
                      isCurrent
                        ? 'bg-amber-400 text-slate-950'
                        : 'bg-white/15 text-white'
                    }`}
                  >
                    <ManeuverArrow step={step} size="sm" />
                  </span>
                  <div className="min-w-0">
                    <div className="text-[10px] font-bold uppercase tracking-wide text-amber-200">
                      {idx + 1}. {parsed.shortLabel}
                    </div>
                    <div className="text-white leading-snug">{step.instruction}</div>
                  </div>
                </div>
                {step.distanceText && (
                  <span className="font-mono text-[11px] font-bold text-white/85 shrink-0">
                    {step.distanceText}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
