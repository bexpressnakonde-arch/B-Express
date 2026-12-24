import type { RouteStep } from '../types';

export type ManeuverKind =
  | 'turn_left'
  | 'slight_left'
  | 'sharp_left'
  | 'turn_right'
  | 'slight_right'
  | 'sharp_right'
  | 'uturn'
  | 'roundabout_left'
  | 'roundabout_right'
  | 'straight'
  | 'depart'
  | 'arrive';

export interface ParsedManeuver {
  kind: ManeuverKind;
  shortLabel: string;
  spokenPrefix: string;
  isTurn: boolean;
}

let sharedAudioCtx: AudioContext | null = null;
let lastSpokenKey = '';
let lastSpokenAt = 0;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  if (!sharedAudioCtx) {
    try {
      sharedAudioCtx = new AudioCtx();
    } catch {
      return null;
    }
  }
  if (sharedAudioCtx.state === 'suspended') {
    sharedAudioCtx.resume().catch(() => {});
  }
  return sharedAudioCtx;
}

/**
 * Unlocks mobile Safari / Android Chrome audio & SpeechSynthesis on a user tap
 * so subsequent automatic turn-by-turn and arrival voice notes remain audible.
 */
export function unlockVoiceNavigationAudio(): void {
  const ctx = getAudioContext();
  if (ctx && ctx.state === 'suspended') {
    ctx.resume().catch(() => {});
  }
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      window.speechSynthesis.getVoices();
    } catch {
      // Ignore browser quirks
    }
  }
}

/**
 * Audible, clean navigation tones so start, left/right turn, and arrival/end
 * voice notes are unmistakable even in road traffic.
 */
export function playNavigationChime(type: 'start' | 'turn' | 'end' | 'arrive'): void {
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  const tones: Array<{ freq: number; startOffset: number; duration: number; gain: number }> =
    type === 'start'
      ? [
          { freq: 523.25, startOffset: 0, duration: 0.13, gain: 0.24 }, // C5
          { freq: 659.25, startOffset: 0.12, duration: 0.14, gain: 0.26 }, // E5
          { freq: 783.99, startOffset: 0.24, duration: 0.22, gain: 0.28 }, // G5
        ]
      : type === 'turn'
        ? [
            { freq: 698.46, startOffset: 0, duration: 0.11, gain: 0.22 }, // F5
            { freq: 880.0, startOffset: 0.11, duration: 0.16, gain: 0.24 }, // A5
          ]
        : type === 'arrive'
          ? [
              // Celebratory, crisp arrival chime before the congratulations voice note
              { freq: 523.25, startOffset: 0, duration: 0.12, gain: 0.25 }, // C5
              { freq: 659.25, startOffset: 0.12, duration: 0.12, gain: 0.26 }, // E5
              { freq: 783.99, startOffset: 0.24, duration: 0.14, gain: 0.28 }, // G5
              { freq: 1046.5, startOffset: 0.38, duration: 0.32, gain: 0.3 }, // C6
            ]
          : [
              // Clean restricted ending cadence
              { freq: 783.99, startOffset: 0, duration: 0.14, gain: 0.26 },
              { freq: 659.25, startOffset: 0.14, duration: 0.14, gain: 0.25 },
              { freq: 523.25, startOffset: 0.28, duration: 0.32, gain: 0.28 },
            ];

  for (const tone of tones) {
    try {
      const osc = ctx.createOscillator();
      const gainNode = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(tone.freq, now + tone.startOffset);

      gainNode.gain.setValueAtTime(0.001, now + tone.startOffset);
      gainNode.gain.exponentialRampToValueAtTime(tone.gain, now + tone.startOffset + 0.02);
      gainNode.gain.exponentialRampToValueAtTime(
        0.001,
        now + tone.startOffset + tone.duration
      );

      osc.connect(gainNode);
      gainNode.connect(ctx.destination);
      osc.start(now + tone.startOffset);
      osc.stop(now + tone.startOffset + tone.duration + 0.02);
    } catch {
      // Ignore oscillator scheduling issues
    }
  }
}

/**
 * Plays a joyful, multi-bar "Congratulations on reaching your destination" celebratory song
 * synthesized via Web Audio API (bright marimba/bell melody + warm major chord harmony + bass).
 * Works reliably offline and on mobile browsers without external audio download delays.
 */
export function playDestinationCongratulationsSong(): void {
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime + 0.02;

  // Uplifting C-major -> G-major -> F-major -> G-major -> C-major triumph melody (~3.2s)
  const melody: Array<{ freq: number; t: number; dur: number; gain: number }> = [
    // Bar 1: "Con-gra-tu-la-tions!"
    { freq: 523.25, t: 0.0, dur: 0.16, gain: 0.24 }, // C5
    { freq: 659.25, t: 0.16, dur: 0.16, gain: 0.25 }, // E5
    { freq: 783.99, t: 0.32, dur: 0.18, gain: 0.27 }, // G5
    { freq: 1046.5, t: 0.50, dur: 0.32, gain: 0.30 }, // C6
    { freq: 880.0, t: 0.84, dur: 0.16, gain: 0.25 }, // A5
    { freq: 1046.5, t: 1.00, dur: 0.36, gain: 0.28 }, // C6
    // Bar 2: "You have ar-rived!"
    { freq: 987.77, t: 1.40, dur: 0.16, gain: 0.24 }, // B5
    { freq: 880.0, t: 1.56, dur: 0.16, gain: 0.24 }, // A5
    { freq: 783.99, t: 1.72, dur: 0.22, gain: 0.26 }, // G5
    { freq: 880.0, t: 1.96, dur: 0.16, gain: 0.25 }, // A5
    { freq: 987.77, t: 2.12, dur: 0.18, gain: 0.26 }, // B5
    { freq: 1046.5, t: 2.32, dur: 0.78, gain: 0.32 }, // C6 triumphant finale
  ];

  // Warm chord pads backing the celebration song
  const chords: Array<{ freqs: number[]; t: number; dur: number; gain: number }> = [
    { freqs: [261.63, 329.63, 392.0], t: 0.0, dur: 0.82, gain: 0.11 }, // C major
    { freqs: [349.23, 440.0, 523.25], t: 0.84, dur: 0.54, gain: 0.11 }, // F major
    { freqs: [293.66, 392.0, 493.88], t: 1.40, dur: 0.90, gain: 0.11 }, // G major
    { freqs: [261.63, 329.63, 392.0, 523.25], t: 2.32, dur: 0.95, gain: 0.13 }, // C major finale
  ];

  for (const note of melody) {
    try {
      const osc = ctx.createOscillator();
      const gainNode = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(note.freq, now + note.t);

      gainNode.gain.setValueAtTime(0.001, now + note.t);
      gainNode.gain.exponentialRampToValueAtTime(note.gain, now + note.t + 0.025);
      gainNode.gain.exponentialRampToValueAtTime(0.001, now + note.t + note.dur);

      osc.connect(gainNode);
      gainNode.connect(ctx.destination);
      osc.start(now + note.t);
      osc.stop(now + note.t + note.dur + 0.03);
    } catch {
      // Ignore audio scheduling errors
    }
  }

  for (const chord of chords) {
    for (const freq of chord.freqs) {
      try {
        const osc = ctx.createOscillator();
        const gainNode = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now + chord.t);

        gainNode.gain.setValueAtTime(0.001, now + chord.t);
        gainNode.gain.exponentialRampToValueAtTime(chord.gain, now + chord.t + 0.05);
        gainNode.gain.exponentialRampToValueAtTime(0.001, now + chord.t + chord.dur);

        osc.connect(gainNode);
        gainNode.connect(ctx.destination);
        osc.start(now + chord.t);
        osc.stop(now + chord.t + chord.dur + 0.04);
      } catch {
        // Ignore audio scheduling errors
      }
    }
  }
}

export function classifyManeuver(step?: RouteStep | null): ParsedManeuver {
  const rawManeuver = (step?.maneuver || '').toUpperCase();
  const text = (step?.instruction || '').toLowerCase();

  if (rawManeuver.includes('UTURN') || text.includes('u-turn') || text.includes('u turn')) {
    return {
      kind: 'uturn',
      shortLabel: 'Make U-Turn',
      spokenPrefix: 'Make a U-turn',
      isTurn: true,
    };
  }
  if (rawManeuver.includes('ROUNDABOUT_LEFT')) {
    return {
      kind: 'roundabout_left',
      shortLabel: 'Roundabout Left',
      spokenPrefix: 'At the roundabout, take the left exit',
      isTurn: true,
    };
  }
  if (rawManeuver.includes('ROUNDABOUT_RIGHT')) {
    return {
      kind: 'roundabout_right',
      shortLabel: 'Roundabout Right',
      spokenPrefix: 'At the roundabout, take the right exit',
      isTurn: true,
    };
  }
  if (rawManeuver.includes('SHARP_LEFT') || text.includes('sharp left')) {
    return {
      kind: 'sharp_left',
      shortLabel: 'Sharp Left',
      spokenPrefix: 'Make a sharp left turn',
      isTurn: true,
    };
  }
  if (rawManeuver.includes('SHARP_RIGHT') || text.includes('sharp right')) {
    return {
      kind: 'sharp_right',
      shortLabel: 'Sharp Right',
      spokenPrefix: 'Make a sharp right turn',
      isTurn: true,
    };
  }
  if (
    rawManeuver.includes('SLIGHT_LEFT') ||
    rawManeuver.includes('KEEP_LEFT') ||
    rawManeuver.includes('RAMP_LEFT') ||
    rawManeuver.includes('FORK_LEFT') ||
    text.includes('slight left') ||
    text.includes('keep left')
  ) {
    return {
      kind: 'slight_left',
      shortLabel: 'Keep Left',
      spokenPrefix: 'Keep left',
      isTurn: true,
    };
  }
  if (
    rawManeuver.includes('SLIGHT_RIGHT') ||
    rawManeuver.includes('KEEP_RIGHT') ||
    rawManeuver.includes('RAMP_RIGHT') ||
    rawManeuver.includes('FORK_RIGHT') ||
    text.includes('slight right') ||
    text.includes('keep right')
  ) {
    return {
      kind: 'slight_right',
      shortLabel: 'Keep Right',
      spokenPrefix: 'Keep right',
      isTurn: true,
    };
  }
  if (rawManeuver.includes('LEFT') || /\bturn left\b|\bleft onto\b|\bleft toward\b/.test(text)) {
    return {
      kind: 'turn_left',
      shortLabel: 'Turn Left',
      spokenPrefix: 'Turn left',
      isTurn: true,
    };
  }
  if (rawManeuver.includes('RIGHT') || /\bturn right\b|\bright onto\b|\bright toward\b/.test(text)) {
    return {
      kind: 'turn_right',
      shortLabel: 'Turn Right',
      spokenPrefix: 'Turn right',
      isTurn: true,
    };
  }
  if (rawManeuver === 'DEPART' || text.startsWith('head ')) {
    return {
      kind: 'depart',
      shortLabel: 'Start Route',
      spokenPrefix: 'Head straight',
      isTurn: false,
    };
  }
  if (text.includes('destination') && text.includes('will be on')) {
    return {
      kind: 'arrive',
      shortLabel: 'Arrive',
      spokenPrefix: 'Arriving at destination',
      isTurn: false,
    };
  }

  return {
    kind: 'straight',
    shortLabel: 'Go Straight',
    spokenPrefix: 'Continue straight',
    isTurn: false,
  };
}

function cleanInstructionForSpeech(raw: string): string {
  return raw
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/\bRd\b/g, 'Road')
    .replace(/\bSt\b/g, 'Street')
    .replace(/\bAve\b/g, 'Avenue')
    .replace(/\bDr\b/g, 'Drive')
    .replace(/\bN\b(?=\s|$)/g, 'North')
    .replace(/\bS\b(?=\s|$)/g, 'South')
    .replace(/\bE\b(?=\s|$)/g, 'East')
    .replace(/\bW\b(?=\s|$)/g, 'West')
    .trim();
}

export function buildSpokenStepText(step: RouteStep, distancePrefixMeters?: number): string {
  const maneuver = classifyManeuver(step);
  const cleaned = cleanInstructionForSpeech(step.instruction);
  const lower = cleaned.toLowerCase();

  let actionPhrase = cleaned;
  const alreadyMentionsTurn =
    lower.includes('left') ||
    lower.includes('right') ||
    lower.includes('u-turn') ||
    lower.includes('straight') ||
    lower.includes('head ') ||
    lower.includes('continue');

  if (!alreadyMentionsTurn && maneuver.isTurn) {
    actionPhrase = `${maneuver.spokenPrefix}. ${cleaned}`;
  }

  if (typeof distancePrefixMeters === 'number' && distancePrefixMeters >= 25) {
    const rounded =
      distancePrefixMeters < 100
        ? Math.round(distancePrefixMeters / 10) * 10
        : Math.round(distancePrefixMeters / 25) * 25;
    const distLabel =
      rounded >= 1000 ? `${(rounded / 1000).toFixed(1)} kilometers` : `${rounded} meters`;
    return `In ${distLabel}, ${actionPhrase}.`;
  }

  if (step.distanceText) {
    const spokenDist = step.distanceText
      .replace(/\bkm\b/i, 'kilometers')
      .replace(/\bm\b/i, 'meters');
    return `${actionPhrase}, for ${spokenDist}.`;
  }

  return `${actionPhrase}.`;
}

function pickBestVoice(): SpeechSynthesisVoice | null {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
  const voices = window.speechSynthesis.getVoices();
  if (!voices || voices.length === 0) return null;
  return (
    voices.find((v) => /google/i.test(v.name) && /^en/i.test(v.lang)) ||
    voices.find((v) => /^en-(GB|ZA|US)/i.test(v.lang)) ||
    voices.find((v) => /^en/i.test(v.lang)) ||
    voices[0]
  );
}

/**
 * Speaks a strict, crisp, full-volume Google Maps navigation voice note.
 * Cancels any stale speech immediately so turn and arrival cues never overlap.
 */
export function speakNavigationText(
  text: string,
  options?: {
    enabled?: boolean;
    chime?: 'start' | 'turn' | 'end' | 'arrive';
    force?: boolean;
    onEnd?: () => void;
  }
): void {
  const enabled = options?.enabled ?? true;
  if (!enabled || typeof window === 'undefined') return;

  const trimmed = text.trim();
  if (!trimmed) return;

  const now = Date.now();
  if (!options?.force && trimmed === lastSpokenKey && now - lastSpokenAt < 1800) {
    return;
  }
  lastSpokenKey = trimmed;
  lastSpokenAt = now;

  if (options?.chime === 'arrive') {
    playDestinationCongratulationsSong();
  } else if (options?.chime) {
    playNavigationChime(options.chime);
  }

  if (!('speechSynthesis' in window)) {
    options?.onEnd?.();
    return;
  }

  try {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(trimmed);
    const voice = pickBestVoice();
    if (voice) utterance.voice = voice;
    utterance.lang = voice?.lang || 'en-US';
    utterance.volume = 1.0;
    utterance.rate = 0.96;
    utterance.pitch = 1.0;
    if (options?.onEnd) {
      utterance.onend = options.onEnd;
    }
    if (options?.chime === 'arrive') {
      // Let the celebratory song opening ring out cleanly before the spoken Congratulations message
      window.setTimeout(() => {
        try {
          window.speechSynthesis.speak(utterance);
        } catch {
          options?.onEnd?.();
        }
      }, 650);
    } else {
      window.speechSynthesis.speak(utterance);
    }
  } catch {
    options?.onEnd?.();
  }
}

export function stopVoiceNavigation(): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try {
    window.speechSynthesis.cancel();
  } catch {
    // Ignore
  }
}

export function speakNavigationStart(
  destinationName: string,
  firstStep?: RouteStep,
  enabled = true
): void {
  const dest = destinationName.trim() || 'your destination';
  const firstCue = firstStep ? ` ${buildSpokenStepText(firstStep)}` : '';
  speakNavigationText(`Ride navigation started to ${dest}.${firstCue}`, {
    enabled,
    chime: 'start',
    force: true,
  });
}

export function speakApproachingDriver(
  vehicleLabel: string,
  driverName: string,
  etaMins: number,
  enabled = true
): void {
  const minsText = etaMins <= 1 ? '1 minute' : `${etaMins} minutes`;
  const namePart = driverName.trim() ? `, ${driverName.trim()},` : '';
  speakNavigationText(
    `Your ${vehicleLabel}${namePart} is approaching you now. About ${minsText} remaining for pickup.`,
    { enabled, chime: 'start', force: true }
  );
}

export function speakPickupStarted(
  vehicleLabel: string,
  destinationName: string,
  firstStep?: RouteStep,
  enabled = true
): void {
  const dest = destinationName.trim() || 'your destination';
  const firstCue = firstStep ? ` ${buildSpokenStepText(firstStep)}` : '';
  speakNavigationText(
    `Your ride has started! Your ${vehicleLabel} has picked you up. Navigating to ${dest}.${firstCue}`,
    { enabled, chime: 'start', force: true }
  );
}

export function speakNavigationTurn(
  step: RouteStep,
  distancePrefixMeters?: number,
  enabled = true
): void {
  const phrase = buildSpokenStepText(step, distancePrefixMeters);
  speakNavigationText(phrase, { enabled, chime: 'turn' });
}

/**
 * Audible, celebratory navigation ending.
 * On arrival, plays the Congratulations arrival song and speaks the Congratulations voice note,
 * announcing that the ride has ended.
 */
export function speakNavigationEnd(
  destinationName: string,
  arrived: boolean,
  enabled = true
): void {
  const dest = destinationName.trim();
  const message = arrived
    ? dest
      ? `Congratulations! You have reached your destination, ${dest}. Your ride has ended. Thank you for riding with B-Express!`
      : 'Congratulations! You have reached your destination. Your ride has ended. Thank you for riding with B-Express!'
    : 'Your ride navigation has ended.';
  speakNavigationText(message, {
    enabled,
    chime: arrived ? 'arrive' : 'end',
    force: true,
  });
}

export function isVoiceSupported(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window;
}

// --- Repeating Phone Ringtone & Mobile Vibration for Incoming Driver Ride Offers ---
let ringtoneIntervalId: number | null = null;
let ringtoneActive = false;

function playSinglePhoneRingBurst(): void {
  const ctx = getAudioContext();
  if (ctx) {
    const now = ctx.currentTime + 0.02;
    // Dual-pulse realistic phone ring cadence (ring-ring ... pause) using warm dual-tone bells
    const pulses = [
      { start: 0.0, dur: 0.34, f1: 784, f2: 987.77 }, // G5 + B5
      { start: 0.44, dur: 0.38, f1: 880, f2: 1174.66 }, // A5 + D6
    ];
    for (const pulse of pulses) {
      for (const freq of [pulse.f1, pulse.f2]) {
        try {
          const osc = ctx.createOscillator();
          const gainNode = ctx.createGain();
          osc.type = 'triangle';
          osc.frequency.setValueAtTime(freq, now + pulse.start);
          // Subtle phone-bell vibrato modulation
          osc.frequency.setValueAtTime(freq * 1.015, now + pulse.start + pulse.dur * 0.35);
          osc.frequency.setValueAtTime(freq, now + pulse.start + pulse.dur * 0.7);

          gainNode.gain.setValueAtTime(0.001, now + pulse.start);
          gainNode.gain.exponentialRampToValueAtTime(0.26, now + pulse.start + 0.025);
          gainNode.gain.exponentialRampToValueAtTime(0.001, now + pulse.start + pulse.dur);

          osc.connect(gainNode);
          gainNode.connect(ctx.destination);
          osc.start(now + pulse.start);
          osc.stop(now + pulse.start + pulse.dur + 0.03);
        } catch {
          // Ignore oscillator scheduling errors
        }
      }
    }
  }

  // Trigger mobile phone vibration pattern when supported
  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    try {
      navigator.vibrate([380, 140, 380, 600]);
    } catch {
      // Ignore browser vibration restrictions
    }
  }
}

/**
 * Starts a loud repeating phone ringtone + vibration until stopDriverRideRingtone() is called.
 * Also speaks a brief incoming ride alert on the first ring.
 */
export function startDriverRideRingtone(passengerName?: string): void {
  stopDriverRideRingtone();
  ringtoneActive = true;
  playSinglePhoneRingBurst();

  if (passengerName && typeof window !== 'undefined' && 'speechSynthesis' in window) {
    window.setTimeout(() => {
      if (!ringtoneActive) return;
      speakNavigationText(
        `New ride request from ${passengerName.trim()}. Tap accept or deny now.`,
        { enabled: true, force: true }
      );
    }, 950);
  }

  if (typeof window !== 'undefined') {
    ringtoneIntervalId = window.setInterval(() => {
      if (!ringtoneActive) return;
      playSinglePhoneRingBurst();
    }, 2200);
  }
}

/**
 * Immediately silences the incoming ride phone ringtone and stops mobile vibration.
 */
export function stopDriverRideRingtone(): void {
  ringtoneActive = false;
  if (ringtoneIntervalId !== null && typeof window !== 'undefined') {
    window.clearInterval(ringtoneIntervalId);
    ringtoneIntervalId = null;
  }
  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    try {
      navigator.vibrate(0);
    } catch {
      // Ignore
    }
  }
}

/**
 * Announced immediately to the driver upon tapping ACCEPT:
 * confirms acceptance, connects driver to passenger, and launches pickup navigation.
 */
export function speakDriverRideAccepted(
  passengerName: string,
  pickupName: string,
  enabled = true
): void {
  const passenger = passengerName.trim() || 'your passenger';
  const pickup = pickupName.trim() || 'the pickup point';
  speakNavigationText(
    `Ride accepted! Connecting you to ${passenger}. Navigation started to pickup at ${pickup}.`,
    { enabled, chime: 'start', force: true }
  );
}

