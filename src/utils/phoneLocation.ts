import { findNearestNakondePlace } from '../data/nakondePlaces';
import type { LatLngLiteral, NakondePlace } from '../types';

export interface PhoneLocationFix {
  lat: number;
  lng: number;
  accuracyMeters: number | null;
  heading: number | null;
  speedMps: number | null;
  timestamp: number;
  label: string;
  nearestPlaceName: string;
  nearestDistanceKm: number;
  zone: NakondePlace['zone'];
  mapsUrl: string;
  source: 'gps' | 'whatsapp_link';
}

/**
 * Build the exact Google Maps pin URL format that WhatsApp uses when sharing Current Location.
 */
export function buildWhatsAppMapsUrl(lat: number, lng: number): string {
  return `https://maps.google.com/?q=${lat.toFixed(6)},${lng.toFixed(6)}`;
}

/**
 * Build a WhatsApp share deep link (`https://wa.me/?text=...`) formatted like WhatsApp's
 * native "Send your current location" message.
 */
export function buildWhatsAppLocationShareHref(
  fix: Pick<PhoneLocationFix, 'lat' | 'lng' | 'label' | 'accuracyMeters'>,
  contextNote?: string
): string {
  const mapsUrl = buildWhatsAppMapsUrl(fix.lat, fix.lng);
  const accuracyText =
    typeof fix.accuracyMeters === 'number' && Number.isFinite(fix.accuracyMeters)
      ? ` (Accurate to ${Math.max(1, Math.round(fix.accuracyMeters))} meters)`
      : '';
  const lines = [
    contextNote || '📍 My Current Location (B-Express Nakonde)',
    `${fix.label}${accuracyText}`,
    mapsUrl,
  ];
  return `https://wa.me/?text=${encodeURIComponent(lines.join('\n'))}`;
}

/**
 * Build a formatted PhoneLocationFix object from raw coordinates & optional accuracy.
 */
export function createPhoneLocationFix(
  lat: number,
  lng: number,
  options?: {
    accuracyMeters?: number | null;
    heading?: number | null;
    speedMps?: number | null;
    timestamp?: number;
    source?: 'gps' | 'whatsapp_link';
  }
): PhoneLocationFix {
  const nearest = findNearestNakondePlace({ lat, lng });
  const roundedAcc =
    typeof options?.accuracyMeters === 'number' &&
    Number.isFinite(options.accuracyMeters) &&
    options.accuracyMeters > 0
      ? Math.max(1, Math.round(options.accuracyMeters))
      : null;

  const prefix = options?.source === 'whatsapp_link' ? 'WhatsApp Location' : 'Current Location';
  const label =
    nearest.distanceKm <= 8
      ? `${prefix} · Near ${nearest.place.name}`
      : `${prefix} (${lat.toFixed(5)}, ${lng.toFixed(5)})`;

  return {
    lat,
    lng,
    accuracyMeters: roundedAcc,
    heading:
      typeof options?.heading === 'number' && Number.isFinite(options.heading)
        ? options.heading
        : null,
    speedMps:
      typeof options?.speedMps === 'number' && Number.isFinite(options.speedMps)
        ? options.speedMps
        : null,
    timestamp: options?.timestamp ?? Date.now(),
    label,
    nearestPlaceName: nearest.place.name,
    nearestDistanceKm: nearest.distanceKm,
    zone: nearest.place.zone,
    mapsUrl: buildWhatsAppMapsUrl(lat, lng),
    source: options?.source ?? 'gps',
  };
}

/**
 * Parse a WhatsApp shared location link or raw coordinates into `{ lat, lng }`.
 * Supports:
 *  - https://maps.google.com/?q=-9.3382,32.7621
 *  - https://maps.google.com/maps?q=-9.3382%2C32.7621&z=17&hl=en
 *  - https://www.google.com/maps/search/?api=1&query=-9.3382,32.7621
 *  - https://www.google.com/maps/@-9.3382,32.7621,17z
 *  - geo:-9.3382,32.7621
 *  - Raw coordinates: "-9.3382, 32.7621"
 */
export function parseWhatsAppLocationText(rawInput: string): LatLngLiteral | null {
  const text = rawInput.trim();
  if (!text) return null;

  const decoded = (() => {
    try {
      return decodeURIComponent(text);
    } catch {
      return text;
    }
  })();

  const patterns = [
    /[?&](?:q|query|ll|center)=\s*(-?\d{1,2}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)/i,
    /@(-?\d{1,2}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)/i,
    /geo:\s*(-?\d{1,2}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)/i,
    /!3d(-?\d{1,2}\.\d+)!4d(-?\d{1,3}\.\d+)/i,
    /(-?\d{1,2}\.\d{3,})\s*[,\s]\s*(-?\d{1,3}\.\d{3,})/,
  ];

  for (const regex of patterns) {
    const match = decoded.match(regex);
    if (match) {
      const lat = Number(match[1]);
      const lng = Number(match[2]);
      if (
        Number.isFinite(lat) &&
        Number.isFinite(lng) &&
        lat >= -90 &&
        lat <= 90 &&
        lng >= -180 &&
        lng <= 180
      ) {
        return { lat, lng };
      }
    }
  }
  return null;
}

/**
 * Convert GeolocationPositionError into a clear, actionable message for mobile users.
 */
export function formatPhoneGpsError(err: GeolocationPositionError): string {
  if (err.code === err.PERMISSION_DENIED) {
    return 'Location permission is blocked. Enable Location access for this browser in your phone Settings, then tap Retry GPS.';
  }
  if (err.code === err.POSITION_UNAVAILABLE) {
    return 'Your phone GPS signal is currently unavailable. Turn on Location / GPS on your phone and step near a window or outdoors.';
  }
  if (err.code === err.TIMEOUT) {
    return 'Taking longer than expected to lock onto phone GPS. Tap Retry GPS or paste a WhatsApp location link below.';
  }
  return 'Could not read your phone location. Please enable Location services and try again.';
}

/**
 * Start a WhatsApp-style fresh phone GPS watch:
 * - Requests a fresh high-accuracy GPS fix (`maximumAge: 0`) from the phone
 * - Immediately emits each live refined position with accuracy in meters
 * - Automatically falls back to standard network/cell location if indoor GPS times out
 * Returns a cleanup function that stops watching.
 */
export function startWhatsAppStylePhoneGps(callbacks: {
  onFix: (fix: PhoneLocationFix) => void;
  onError: (message: string, code?: number) => void;
}): () => void {
  if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
    callbacks.onError('This device does not support phone GPS location.');
    return () => {};
  }

  let stopped = false;
  let watchId: number | null = null;
  let fallbackWatchId: number | null = null;
  let gotHighAccuracyFix = false;

  const emitPosition = (pos: GeolocationPosition, isHighAccuracy: boolean) => {
    if (stopped) return;
    if (isHighAccuracy) gotHighAccuracyFix = true;
    const fix = createPhoneLocationFix(pos.coords.latitude, pos.coords.longitude, {
      accuracyMeters: pos.coords.accuracy,
      heading: pos.coords.heading,
      speedMps: pos.coords.speed,
      timestamp: pos.timestamp || Date.now(),
      source: 'gps',
    });
    callbacks.onFix(fix);
  };

  // Immediate fresh high-accuracy GPS pull + continuous refinement (just like WhatsApp Location)
  watchId = navigator.geolocation.watchPosition(
    (pos) => emitPosition(pos, true),
    (err) => {
      if (stopped) return;
      if (err.code === err.PERMISSION_DENIED) {
        callbacks.onError(formatPhoneGpsError(err), err.code);
        return;
      }
      // Indoor / weak GPS fallback: try cell/Wi-Fi phone location so the user still gets a fix fast
      if (!gotHighAccuracyFix && fallbackWatchId === null) {
        fallbackWatchId = navigator.geolocation.watchPosition(
          (pos) => emitPosition(pos, false),
          (fallbackErr) => {
            if (!stopped && !gotHighAccuracyFix) {
              callbacks.onError(formatPhoneGpsError(fallbackErr), fallbackErr.code);
            }
          },
          { enableHighAccuracy: false, maximumAge: 10000, timeout: 15000 }
        );
      } else if (!gotHighAccuracyFix) {
        callbacks.onError(formatPhoneGpsError(err), err.code);
      }
    },
    { enableHighAccuracy: true, maximumAge: 0, timeout: 12000 }
  );

  return () => {
    stopped = true;
    if (watchId !== null) {
      navigator.geolocation.clearWatch(watchId);
      watchId = null;
    }
    if (fallbackWatchId !== null) {
      navigator.geolocation.clearWatch(fallbackWatchId);
      fallbackWatchId = null;
    }
  };
}
