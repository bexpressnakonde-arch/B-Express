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
  source: 'gps' | 'whatsapp_link' | 'phone_coords';
}

export interface WorldPlaceResult {
  id: string;
  name: string;
  subtitle: string;
  lat: number;
  lng: number;
}

export type PhoneLocationPermissionState = 'granted' | 'prompt' | 'denied' | 'unsupported';

export interface LocationFixAnalysis {
  signalTier: 'pinpoint' | 'good' | 'approximate';
  movedMeters: number;
  shouldAcceptUpdate: boolean;
  isSignificantMove: boolean;
}

const reverseGeocodeCache = new Map<string, { shortName: string; fullAddress: string } | null>();

/**
 * Haversine distance in meters between two WGS84 coordinates.
 */
export function distanceBetweenMeters(a: LatLngLiteral, b: LatLngLiteral): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h =
    sinLat * sinLat +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * sinLng * sinLng;
  return 2 * R * Math.atan2(Math.sqrt(h), Math.sqrt(Math.max(0, 1 - h)));
}

/**
 * Compute compass bearing in degrees [0..360) from coordinate `a` to `b`.
 * Returns null if points are practically identical (< 1.5m).
 */
export function computeBearingDegrees(a: LatLngLiteral, b: LatLngLiteral): number | null {
  if (distanceBetweenMeters(a, b) < 1.5) return null;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const toDeg = (rad: number) => (rad * 180) / Math.PI;
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const y = Math.sin(dLng) * Math.cos(lat2);
  const x =
    Math.cos(lat1) * Math.sin(lat2) -
    Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

/**
 * Check whether coordinates are valid global WGS84 latitude/longitude values.
 */
export function isValidGeoCoord(coords: LatLngLiteral): boolean {
  return (
    Number.isFinite(coords.lat) &&
    Number.isFinite(coords.lng) &&
    coords.lat >= -90 &&
    coords.lat <= 90 &&
    coords.lng >= -180 &&
    coords.lng <= 180
  );
}

/**
 * Backwards-compatible helper: now allows any valid real-world GPS coordinate so
 * drivers and customers everywhere (Nakonde, Tunduma, Lusaka, Windsor, worldwide)
 * sync their true live location instead of being clamped to one fixed point.
 */
export function isWithinNakondeSyncBounds(coords: LatLngLiteral): boolean {
  return isValidGeoCoord(coords);
}

/**
 * Reverse-geocode any real-world GPS coordinate into a clean human-readable town/street name
 * (e.g., "Peascod Street, Windsor" or "Nakonde Market") using OpenStreetMap Nominatim.
 * Caches by ~11m grid cell and never throws.
 */
export async function reverseGeocodeCoords(
  lat: number,
  lng: number
): Promise<{ shortName: string; fullAddress: string } | null> {
  if (!isValidGeoCoord({ lat, lng }) || typeof fetch === 'undefined') return null;

  const cacheKey = `${lat.toFixed(4)},${lng.toFixed(4)}`;
  if (reverseGeocodeCache.has(cacheKey)) {
    return reverseGeocodeCache.get(cacheKey) ?? null;
  }

  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), 4500);

  try {
    const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat.toFixed(
      6
    )}&lon=${lng.toFixed(6)}&zoom=16&addressdetails=1`;
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) {
      reverseGeocodeCache.set(cacheKey, null);
      return null;
    }
    const data = (await res.json()) as {
      name?: string;
      display_name?: string;
      address?: Record<string, string | undefined>;
    };
    const addr = data.address || {};
    const primary =
      data.name ||
      addr.road ||
      addr.neighbourhood ||
      addr.suburb ||
      addr.quarter ||
      addr.village ||
      addr.town ||
      addr.city ||
      addr.municipality ||
      '';
    const locality =
      addr.town ||
      addr.city ||
      addr.village ||
      addr.suburb ||
      addr.municipality ||
      addr.county ||
      addr.state ||
      '';
    const country = addr.country || '';

    const parts: string[] = [];
    if (primary && primary.trim()) parts.push(primary.trim());
    if (
      locality &&
      locality.trim() &&
      locality.trim().toLowerCase() !== primary.trim().toLowerCase()
    ) {
      parts.push(locality.trim());
    }
    if (parts.length === 1 && country && country.trim()) {
      parts.push(country.trim());
    }

    const shortName =
      parts.join(', ').slice(0, 90) ||
      (data.display_name ? data.display_name.split(',').slice(0, 2).join(',').trim().slice(0, 90) : '');

    if (!shortName) {
      reverseGeocodeCache.set(cacheKey, null);
      return null;
    }

    const result = {
      shortName,
      fullAddress: (data.display_name || shortName).slice(0, 160),
    };
    reverseGeocodeCache.set(cacheKey, result);
    return result;
  } catch {
    return null;
  } finally {
    window.clearTimeout(timeoutId);
  }
}

/**
 * Forward-search real-world streets, towns, and landmarks anywhere on Earth
 * (e.g., Windsor, Lusaka, Nakonde, Tunduma) via OpenStreetMap Nominatim.
 */
export async function searchWorldPlaces(
  query: string,
  near?: LatLngLiteral | null,
  signal?: AbortSignal
): Promise<WorldPlaceResult[]> {
  const trimmed = query.trim();
  if (trimmed.length < 2 || typeof fetch === 'undefined') return [];

  try {
    const params = new URLSearchParams({
      format: 'jsonv2',
      addressdetails: '1',
      limit: '6',
      q: trimmed,
    });
    if (near && isValidGeoCoord(near)) {
      const d = 0.25;
      params.set(
        'viewbox',
        `${(near.lng - d).toFixed(4)},${(near.lat + d).toFixed(4)},${(near.lng + d).toFixed(4)},${(near.lat - d).toFixed(4)}`
      );
    }
    const res = await fetch(`https://nominatim.openstreetmap.org/search?${params.toString()}`, {
      signal,
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return [];
    const items = (await res.json()) as Array<{
      place_id?: number | string;
      name?: string;
      display_name?: string;
      lat?: string;
      lon?: string;
      type?: string;
      category?: string;
    }>;

    const results: WorldPlaceResult[] = [];
    for (const item of items) {
      const lat = Number(item.lat);
      const lng = Number(item.lon);
      if (!isValidGeoCoord({ lat, lng })) continue;
      const segments = (item.display_name || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const name = (item.name && item.name.trim()) || segments[0] || trimmed;
      const subtitle =
        segments
          .filter((s) => s.toLowerCase() !== name.toLowerCase())
          .slice(0, 3)
          .join(', ') || item.category || 'Location';
      results.push({
        id: `osm-${item.place_id ?? `${lat.toFixed(5)}-${lng.toFixed(5)}`}`,
        name: name.slice(0, 90),
        subtitle: subtitle.slice(0, 120),
        lat,
        lng,
      });
    }
    return results;
  } catch {
    return [];
  }
}

/**
 * Discover real nearby places (fuel stations, hospitals, markets, transport hubs, hotels, dining)
 * around ANY town or coordinate on Earth via OpenStreetMap Nominatim bounded viewbox search.
 */
export async function searchNearbyWorldPlaces(
  categoryQuery: string,
  center: LatLngLiteral,
  spanDeg = 0.08,
  signal?: AbortSignal
): Promise<WorldPlaceResult[]> {
  const trimmed = categoryQuery.trim();
  if (!trimmed || !isValidGeoCoord(center) || typeof fetch === 'undefined') return [];

  try {
    const d = Math.max(0.02, Math.min(0.45, spanDeg));
    const params = new URLSearchParams({
      format: 'jsonv2',
      addressdetails: '1',
      limit: '8',
      bounded: '1',
      viewbox: `${(center.lng - d).toFixed(4)},${(center.lat + d).toFixed(4)},${(center.lng + d).toFixed(4)},${(center.lat - d).toFixed(4)}`,
      q: trimmed,
    });
    const res = await fetch(`https://nominatim.openstreetmap.org/search?${params.toString()}`, {
      signal,
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return [];
    const items = (await res.json()) as Array<{
      place_id?: number | string;
      name?: string;
      display_name?: string;
      lat?: string;
      lon?: string;
      type?: string;
      category?: string;
    }>;

    const results: WorldPlaceResult[] = [];
    const seen = new Set<string>();
    for (const item of items) {
      const lat = Number(item.lat);
      const lng = Number(item.lon);
      if (!isValidGeoCoord({ lat, lng })) continue;
      const segments = (item.display_name || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const name = (item.name && item.name.trim()) || segments[0] || trimmed;
      const dedupeKey = `${name.toLowerCase()}-${lat.toFixed(3)}-${lng.toFixed(3)}`;
      if (seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);
      const subtitle =
        segments
          .filter((s) => s.toLowerCase() !== name.toLowerCase())
          .slice(0, 3)
          .join(', ') || item.category || trimmed;
      results.push({
        id: `nearby-${item.place_id ?? dedupeKey}`,
        name: name.slice(0, 90),
        subtitle: subtitle.slice(0, 120),
        lat,
        lng,
      });
    }
    return results;
  } catch {
    return [];
  }
}

/**
 * Inspect whether the phone/browser already has Location permission enabled.
 * Allows the app to automatically tap phone GPS when Location is already ON.
 */
export async function checkPhoneLocationPermission(): Promise<PhoneLocationPermissionState> {
  if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
    return 'unsupported';
  }
  if (!navigator.permissions || typeof navigator.permissions.query !== 'function') {
    return 'prompt';
  }
  try {
    const status = await navigator.permissions.query({
      name: 'geolocation' as PermissionName,
    });
    if (status.state === 'granted' || status.state === 'denied' || status.state === 'prompt') {
      return status.state;
    }
    return 'prompt';
  } catch {
    return 'prompt';
  }
}

/**
 * Analyze incoming GPS fix quality vs the previous fix to filter indoor drift
 * while reacting immediately when the person walks or drives from one point to another.
 */
export function analyzeLocationFixQuality(
  nextFix: PhoneLocationFix,
  prevFix: PhoneLocationFix | null
): LocationFixAnalysis {
  const acc = nextFix.accuracyMeters;
  const signalTier: LocationFixAnalysis['signalTier'] =
    acc !== null && acc <= 25
      ? 'pinpoint'
      : acc !== null && acc <= 75
        ? 'good'
        : 'approximate';

  if (!prevFix) {
    return {
      signalTier,
      movedMeters: 0,
      shouldAcceptUpdate: true,
      isSignificantMove: true,
    };
  }

  const movedMeters = Math.round(distanceBetweenMeters(prevFix, nextFix));
  const elapsedMs = Math.max(0, nextFix.timestamp - prevFix.timestamp);

  // Reject sudden coarse cell-tower regression right after a crisp satellite pinpoint
  // UNLESS the user genuinely relocated far away (>= 150m) after leaving/returning to the app
  if (
    prevFix.source === 'gps' &&
    nextFix.source === 'gps' &&
    elapsedMs < 10000 &&
    movedMeters < 150 &&
    prevFix.accuracyMeters !== null &&
    nextFix.accuracyMeters !== null &&
    prevFix.accuracyMeters <= 25 &&
    nextFix.accuracyMeters > Math.max(120, prevFix.accuracyMeters * 4.5)
  ) {
    return {
      signalTier,
      movedMeters,
      shouldAcceptUpdate: false,
      isSignificantMove: false,
    };
  }

  // If accuracy improved substantially at roughly the same spot, accept & refine pinpoint
  const accuracyImproved =
    prevFix.accuracyMeters !== null &&
    nextFix.accuracyMeters !== null &&
    nextFix.accuracyMeters <= prevFix.accuracyMeters * 0.72 &&
    prevFix.accuracyMeters - nextFix.accuracyMeters >= 5;

  // Detect even subtle walking/driving steps or slight turns (>= 2.5m) or accuracy improvements immediately
  const isSignificantMove = movedMeters >= 3 || accuracyImproved;

  return {
    signalTier,
    movedMeters,
    shouldAcceptUpdate: isSignificantMove || movedMeters >= 2 || elapsedMs >= 4500,
    isSignificantMove,
  };
}

/**
 * Build a clickable B-Express page return command URL carrying the shared coordinates
 * (`?wa_loc=lat,lng`) so tapping it from WhatsApp brings the location straight onto the page.
 */
export function buildBExpressLocationReturnUrl(lat: number, lng: number): string {
  if (typeof window === 'undefined' || !window.location?.origin) {
    return `https://maps.google.com/?q=${lat.toFixed(6)},${lng.toFixed(6)}`;
  }
  const base = `${window.location.origin}${window.location.pathname}`;
  return `${base}?wa_loc=${lat.toFixed(6)},${lng.toFixed(6)}`;
}

/**
 * Build the exact Google Maps pin URL format that WhatsApp uses when sharing Current Location.
 */
export function buildWhatsAppMapsUrl(lat: number, lng: number): string {
  return `https://maps.google.com/?q=${lat.toFixed(6)},${lng.toFixed(6)}`;
}

/**
 * Compose the WhatsApp share message text containing both the map coordinates pin
 * and the B-Express return command link back to the page.
 */
export function buildWhatsAppLocationMessageText(
  fix?: Pick<PhoneLocationFix, 'lat' | 'lng' | 'label' | 'accuracyMeters'> | null,
  contextNote?: string
): string {
  if (fix && isValidGeoCoord(fix)) {
    const mapsUrl = buildWhatsAppMapsUrl(fix.lat, fix.lng);
    const returnUrl = buildBExpressLocationReturnUrl(fix.lat, fix.lng);
    const accuracyText =
      typeof fix.accuracyMeters === 'number' && Number.isFinite(fix.accuracyMeters)
        ? ` (Accurate to ${Math.max(1, Math.round(fix.accuracyMeters))}m)`
        : '';
    const lines = [
      contextNote || '📍 My Current Account Location (B-Express)',
      `${fix.label}${accuracyText}`,
      `Coordinates: ${fix.lat.toFixed(6)}, ${fix.lng.toFixed(6)}`,
      `Open on B-Express Map: ${returnUrl}`,
      `Pin: ${mapsUrl}`,
    ];
    return lines.join('\n');
  }
  return [
    contextNote || '📍 Share My Current Location to B-Express',
    'Tap the attachment (📎) → Location → Send your current location, then copy the pin or coordinates back into B-Express.',
  ].join('\n');
}

/**
 * Build a WhatsApp Web / universal share link (`https://wa.me/?text=...`).
 */
export function buildWhatsAppLocationShareHref(
  fix: Pick<PhoneLocationFix, 'lat' | 'lng' | 'label' | 'accuracyMeters'>,
  contextNote?: string
): string {
  const text = buildWhatsAppLocationMessageText(fix, contextNote);
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}

/**
 * Build a native WhatsApp app deep-link command (`whatsapp://send?text=...`)
 * so clicking "Share WhatsApp Location" directly opens WhatsApp when installed,
 * and allows immediate detection if WhatsApp is not installed on the device.
 */
export function buildWhatsAppNativeAppHref(
  fix?: Pick<PhoneLocationFix, 'lat' | 'lng' | 'label' | 'accuracyMeters'> | null,
  contextNote?: string
): string {
  const text = buildWhatsAppLocationMessageText(fix, contextNote);
  return `whatsapp://send?text=${encodeURIComponent(text)}`;
}

/**
 * Attempt to automatically open the native WhatsApp app using a programmatic anchor click
 * (avoiding window.open). Detects whether WhatsApp actually launched by watching page visibility/blur:
 * - If WhatsApp opens, calls `onOpened()` and watches for the user to return (`onReturned()`).
 * - If WhatsApp is not installed (page stays visible after timeoutMs), calls `onUnavailable()`
 *   so the app immediately prompts the user to accept their phone's numeric coordinates instead.
 */
export function launchWhatsAppAppWithFallback(
  nativeHref: string,
  callbacks: {
    onOpened?: () => void;
    onReturned?: () => void;
    onUnavailable?: () => void;
  },
  timeoutMs = 1450
): () => void {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    callbacks.onUnavailable?.();
    return () => {};
  }

  let settled = false;
  let opened = false;
  let fallbackTimer: number | null = null;

  const cleanupReturnWatch = () => {
    document.removeEventListener('visibilitychange', handleReturn);
    window.removeEventListener('focus', handleReturn);
    window.removeEventListener('pageshow', handleReturn);
  };

  const handleReturn = () => {
    if (document.visibilityState === 'hidden') return;
    cleanupReturnWatch();
    callbacks.onReturned?.();
  };

  const markOpened = () => {
    if (settled) return;
    settled = true;
    opened = true;
    if (fallbackTimer !== null) {
      window.clearTimeout(fallbackTimer);
      fallbackTimer = null;
    }
    cleanupOpenWatch();
    callbacks.onOpened?.();
    // Watch for user returning from WhatsApp to auto-read their shared coordinates
    document.addEventListener('visibilitychange', handleReturn);
    window.addEventListener('focus', handleReturn);
    window.addEventListener('pageshow', handleReturn);
  };

  const handleVisibility = () => {
    if (document.visibilityState === 'hidden') {
      markOpened();
    }
  };

  const handleBlur = () => {
    markOpened();
  };

  const cleanupOpenWatch = () => {
    document.removeEventListener('visibilitychange', handleVisibility);
    window.removeEventListener('blur', handleBlur);
    window.removeEventListener('pagehide', handleBlur);
  };

  document.addEventListener('visibilitychange', handleVisibility);
  window.addEventListener('blur', handleBlur);
  window.addEventListener('pagehide', handleBlur);

  // Trigger native WhatsApp scheme via a hidden anchor element (never calls window.open)
  try {
    const anchor = document.createElement('a');
    anchor.href = nativeHref;
    anchor.rel = 'noopener noreferrer';
    anchor.style.display = 'none';
    document.body.appendChild(anchor);
    anchor.click();
    window.setTimeout(() => {
      if (anchor.parentNode) {
        anchor.parentNode.removeChild(anchor);
      }
    }, 100);
  } catch {
    // Fall through to timeout fallback
  }

  fallbackTimer = window.setTimeout(() => {
    if (settled || opened) return;
    settled = true;
    cleanupOpenWatch();
    callbacks.onUnavailable?.();
  }, timeoutMs);

  return () => {
    settled = true;
    if (fallbackTimer !== null) {
      window.clearTimeout(fallbackTimer);
      fallbackTimer = null;
    }
    cleanupOpenWatch();
    cleanupReturnWatch();
  };
}

/**
 * Inspect the current page URL (`?wa_loc=lat,lng`, `?loc=lat,lng`, or `?coords=lat,lng`)
 * for an incoming shared WhatsApp location command.
 */
export function parseIncomingPageLocationCommand(): LatLngLiteral | null {
  if (typeof window === 'undefined') return null;
  try {
    const params = new URLSearchParams(window.location.search);
    const raw =
      params.get('wa_loc') ||
      params.get('loc') ||
      params.get('coords') ||
      '';
    if (raw) {
      const parsed = parseWhatsAppLocationText(raw);
      if (parsed) return parsed;
    }
    if (window.location.hash && /wa_loc=|loc=|coords=/i.test(window.location.hash)) {
      const parsedHash = parseWhatsAppLocationText(window.location.hash);
      if (parsedHash) return parsedHash;
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Clean incoming `?wa_loc=` / `?loc=` / `?coords=` query parameters after accepting
 * so refreshing the page later does not replay an old coordinate command.
 */
export function clearIncomingPageLocationCommand(): void {
  if (typeof window === 'undefined' || !window.history?.replaceState) return;
  try {
    const url = new URL(window.location.href);
    let changed = false;
    for (const key of ['wa_loc', 'loc', 'coords']) {
      if (url.searchParams.has(key)) {
        url.searchParams.delete(key);
        changed = true;
      }
    }
    if (changed) {
      window.history.replaceState({}, document.title, url.toString());
    }
  } catch {
    // Non-fatal
  }
}

/**
 * Build a formatted PhoneLocationFix object from raw coordinates & optional accuracy/place name.
 */
export function createPhoneLocationFix(
  lat: number,
  lng: number,
  options?: {
    accuracyMeters?: number | null;
    heading?: number | null;
    speedMps?: number | null;
    timestamp?: number;
    source?: 'gps' | 'whatsapp_link' | 'phone_coords';
    resolvedPlaceName?: string | null;
  }
): PhoneLocationFix {
  const nearest = findNearestNakondePlace({ lat, lng });
  const roundedAcc =
    typeof options?.accuracyMeters === 'number' &&
    Number.isFinite(options.accuracyMeters) &&
    options.accuracyMeters > 0
      ? Math.max(1, Math.round(options.accuracyMeters))
      : null;

  const rawHeading = options?.heading;
  const safeHeading =
    typeof rawHeading === 'number' && Number.isFinite(rawHeading) && rawHeading >= 0 && rawHeading <= 360
      ? rawHeading
      : null;

  const rawSpeed = options?.speedMps;
  const safeSpeed =
    typeof rawSpeed === 'number' && Number.isFinite(rawSpeed) && rawSpeed >= 0 ? rawSpeed : null;

  const prefix =
    options?.source === 'whatsapp_link'
      ? 'WhatsApp Location'
      : options?.source === 'phone_coords'
        ? 'Phone Coordinates'
        : 'Current Location';
  const resolved = options?.resolvedPlaceName?.trim() || '';

  const nearestPlaceName = resolved
    ? resolved
    : nearest.distanceKm <= 0.45
      ? nearest.place.name
      : `${lat.toFixed(4)}°, ${lng.toFixed(4)}°`;

  const label = resolved
    ? `${prefix} · ${resolved}`
    : nearest.distanceKm <= 0.45
      ? `${prefix} · Near ${nearest.place.name}`
      : `${prefix} (${lat.toFixed(4)}°, ${lng.toFixed(4)}°)`;

  return {
    lat,
    lng,
    accuracyMeters: roundedAcc,
    heading: safeHeading,
    speedMps: safeSpeed,
    timestamp: options?.timestamp ?? Date.now(),
    label,
    nearestPlaceName,
    nearestDistanceKm: nearest.distanceKm,
    zone: nearest.place.zone,
    mapsUrl: buildWhatsAppMapsUrl(lat, lng),
    source: options?.source ?? 'gps',
  };
}

/**
 * Enrich a PhoneLocationFix with its real street/town name (e.g. "Windsor, Berkshire" or
 * "Katozi, Nakonde") when outside known Nakonde landmark proximity.
 */
export async function enrichFixWithRealPlaceName(
  fix: PhoneLocationFix
): Promise<PhoneLocationFix> {
  // Inside Nakonde right beside a curated landmark: keep exact landmark precision
  if (fix.nearestDistanceKm <= 0.35) {
    return fix;
  }
  const geo = await reverseGeocodeCoords(fix.lat, fix.lng);
  if (!geo?.shortName) {
    return fix;
  }
  return createPhoneLocationFix(fix.lat, fix.lng, {
    accuracyMeters: fix.accuracyMeters,
    heading: fix.heading,
    speedMps: fix.speedMps,
    timestamp: fix.timestamp,
    source: fix.source,
    resolvedPlaceName: geo.shortName,
  });
}

/**
 * Capture a fast one-shot live phone GPS fix (used on signup or quick re-check).
 * Resolves to null gracefully if GPS is off or times out.
 */
export function captureImmediatePhonePosition(timeoutMs = 7000): Promise<PhoneLocationFix | null> {
  return new Promise((resolve) => {
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      resolve(null);
      return;
    }
    let settled = false;
    const finish = (fix: PhoneLocationFix | null) => {
      if (settled) return;
      settled = true;
      resolve(fix);
    };
    const timer = window.setTimeout(() => finish(null), timeoutMs + 500);

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        window.clearTimeout(timer);
        finish(
          createPhoneLocationFix(pos.coords.latitude, pos.coords.longitude, {
            accuracyMeters: pos.coords.accuracy,
            heading: pos.coords.heading,
            speedMps: pos.coords.speed,
            timestamp: pos.timestamp || Date.now(),
            source: 'gps',
          })
        );
      },
      () => {
        // Fallback to network/Wi-Fi location if high-accuracy satellite times out
        navigator.geolocation.getCurrentPosition(
          (pos) => {
            window.clearTimeout(timer);
            finish(
              createPhoneLocationFix(pos.coords.latitude, pos.coords.longitude, {
                accuracyMeters: pos.coords.accuracy,
                heading: pos.coords.heading,
                speedMps: pos.coords.speed,
                timestamp: pos.timestamp || Date.now(),
                source: 'gps',
              })
            );
          },
          () => {
            window.clearTimeout(timer);
            finish(null);
          },
          { enableHighAccuracy: false, maximumAge: 15000, timeout: Math.min(5000, timeoutMs) }
        );
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: timeoutMs }
    );
  });
}

/**
 * Parse a WhatsApp shared location link, B-Express return URL (`?wa_loc=`),
 * compass coordinates (`9.3210° S, 32.7580° E`), or raw numeric coordinates into `{ lat, lng }`.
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

  // 1. Compass notation e.g. "9.3210° S, 32.7580° E" or "51.4839 N 0.6044 W"
  const compassMatch = decoded.match(
    /(\d{1,2}(?:\.\d+)?)\s*°?\s*([NS])\s*[,\s;]+\s*(\d{1,3}(?:\.\d+)?)\s*°?\s*([EW])/i
  );
  if (compassMatch) {
    const lat = Number(compassMatch[1]) * (compassMatch[2].toUpperCase() === 'S' ? -1 : 1);
    const lng = Number(compassMatch[3]) * (compassMatch[4].toUpperCase() === 'W' ? -1 : 1);
    if (isValidGeoCoord({ lat, lng })) {
      return { lat, lng };
    }
  }

  // 2. OpenStreetMap mlat / mlon query parameters
  const osmParamMatch = decoded.match(
    /[?&]mlat=\s*(-?\d{1,2}(?:\.\d+)?)\b[^#\s]*?[?&]mlon=\s*(-?\d{1,3}(?:\.\d+)?)/i
  );
  if (osmParamMatch) {
    const lat = Number(osmParamMatch[1]);
    const lng = Number(osmParamMatch[2]);
    if (isValidGeoCoord({ lat, lng })) {
      return { lat, lng };
    }
  }

  // 3. Explicit URL / label / numeric coordinate patterns
  const patterns = [
    /[?&#](?:wa_loc|loc|coords|q|query|ll|center)=\s*(-?\d{1,2}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)/i,
    /@(-?\d{1,2}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)/i,
    /#map=\d{1,2}\/(-?\d{1,2}\.\d+)\/(-?\d{1,3}\.\d+)/i,
    /geo:\s*(-?\d{1,2}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)/i,
    /!3d(-?\d{1,2}\.\d+)!4d(-?\d{1,3}\.\d+)/i,
    /lat(?:itude)?\s*[:=]\s*(-?\d{1,2}(?:\.\d+)?)\s*[,\s;|/]+\s*(?:lng|lon|long|longitude)\s*[:=]\s*(-?\d{1,3}(?:\.\d+)?)/i,
    /(-?\d{1,2}\.\d{2,})\s*[,\s;]+\s*(-?\d{1,3}\.\d{2,})/,
  ];

  for (const regex of patterns) {
    const match = decoded.match(regex);
    if (match) {
      const lat = Number(match[1]);
      const lng = Number(match[2]);
      if (isValidGeoCoord({ lat, lng })) {
        return { lat, lng };
      }
    }
  }
  return null;
}

/**
 * Ask browser permission to read a WhatsApp shared location link directly from the clipboard.
 */
export async function readWhatsAppLocationFromClipboard(): Promise<
  | { ok: true; fix: PhoneLocationFix }
  | { ok: false; reason: 'unsupported' | 'permission_denied' | 'empty' | 'invalid'; message: string }
> {
  if (typeof navigator === 'undefined' || !navigator.clipboard?.readText) {
    return {
      ok: false,
      reason: 'unsupported',
      message: 'Your browser does not allow automatic clipboard reading. Paste your WhatsApp location link below.',
    };
  }

  try {
    const text = await navigator.clipboard.readText();
    if (!text || !text.trim()) {
      return {
        ok: false,
        reason: 'empty',
        message: 'No WhatsApp location link found in clipboard yet. Copy your location message in WhatsApp, then tap Allow & Sync again.',
      };
    }
    const parsed = parseWhatsAppLocationText(text);
    if (!parsed) {
      return {
        ok: false,
        reason: 'invalid',
        message: 'Clipboard text does not contain a WhatsApp location pin. Copy your WhatsApp location link (maps.google.com/?q=...) or paste it below.',
      };
    }
    const baseFix = createPhoneLocationFix(parsed.lat, parsed.lng, {
      accuracyMeters: null,
      source: 'whatsapp_link',
    });
    const enriched = await enrichFixWithRealPlaceName(baseFix);
    return {
      ok: true,
      fix: enriched,
    };
  } catch {
    return {
      ok: false,
      reason: 'permission_denied',
      message: 'Clipboard permission was declined. Paste your WhatsApp location link in the box below to pinpoint instantly.',
    };
  }
}

/**
 * Convert GeolocationPositionError into a clear, actionable message for mobile users.
 */
export function formatPhoneGpsError(err: GeolocationPositionError): string {
  if (err.code === err.PERMISSION_DENIED) {
    return 'Phone Location is OFF or blocked for this app. Turn ON Location in your phone settings, or grant permission below to sync from WhatsApp.';
  }
  if (err.code === err.POSITION_UNAVAILABLE) {
    return 'Your phone Location / GPS appears switched OFF or unavailable. Turn ON Location on your phone, or pull your pin from WhatsApp below.';
  }
  if (err.code === err.TIMEOUT) {
    return 'Phone GPS is taking longer than usual to lock. Make sure your phone Location button is ON, tap Retry GPS, or pull your location from WhatsApp.';
  }
  return 'Could not detect phone Location. Turn ON Location in your phone or sync via WhatsApp below.';
}

/**
 * Start a continuous high-accuracy live phone GPS tracker:
 * - Immediately pulls a fresh pinpoint (`getCurrentPosition` + `watchPosition` with `maximumAge: 0`)
 * - Automatically resolves the real-world town/street name (e.g., Windsor, Lusaka, Nakonde)
 * - Continuously emits live updates as the person walks or drives while on the app
 * - Automatically falls back to network/cell positioning when indoors
 * Returns a cleanup function that stops watching.
 */
export function startWhatsAppStylePhoneGps(callbacks: {
  onFix: (fix: PhoneLocationFix) => void;
  onError: (message: string, code?: number) => void;
}): () => void {
  if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
    callbacks.onError('This device does not support phone GPS location.', 2);
    return () => {};
  }

  let stopped = false;
  let watchId: number | null = null;
  let fallbackWatchId: number | null = null;
  let gotHighAccuracyFix = false;
  let lastGeocodedKey = '';

  const emitPosition = (pos: GeolocationPosition, isHighAccuracy: boolean) => {
    if (stopped) return;
    if (isHighAccuracy) gotHighAccuracyFix = true;
    const lat = pos.coords.latitude;
    const lng = pos.coords.longitude;
    const cacheKey = `${lat.toFixed(4)},${lng.toFixed(4)}`;
    const cachedGeo = reverseGeocodeCache.get(cacheKey);

    const fix = createPhoneLocationFix(lat, lng, {
      accuracyMeters: pos.coords.accuracy,
      heading: pos.coords.heading,
      speedMps: pos.coords.speed,
      timestamp: pos.timestamp || Date.now(),
      source: 'gps',
      resolvedPlaceName: cachedGeo?.shortName ?? null,
    });
    callbacks.onFix(fix);

    // Resolve real place name asynchronously when outside curated Nakonde landmark radius
    if (!cachedGeo && fix.nearestDistanceKm > 0.35 && lastGeocodedKey !== cacheKey) {
      lastGeocodedKey = cacheKey;
      void reverseGeocodeCoords(lat, lng).then((geo) => {
        if (stopped || !geo?.shortName) return;
        const enriched = createPhoneLocationFix(lat, lng, {
          accuracyMeters: fix.accuracyMeters,
          heading: fix.heading,
          speedMps: fix.speedMps,
          timestamp: Date.now(),
          source: 'gps',
          resolvedPlaceName: geo.shortName,
        });
        callbacks.onFix(enriched);
      });
    }
  };

  // 1. Immediate one-shot pinpoint burst for fast initial lock
  navigator.geolocation.getCurrentPosition(
    (pos) => emitPosition(pos, true),
    () => {
      // Handled cleanly by the continuous watchPosition + indoor fallback below
    },
    { enableHighAccuracy: true, maximumAge: 0, timeout: 8000 }
  );

  // 2. Continuous live high-accuracy watch (tracks movement in real time while on app)
  watchId = navigator.geolocation.watchPosition(
    (pos) => emitPosition(pos, true),
    (err) => {
      if (stopped) return;
      if (err.code === err.PERMISSION_DENIED) {
        callbacks.onError(formatPhoneGpsError(err), err.code);
        return;
      }
      // Indoor / weak GPS fallback: try cell/Wi-Fi phone location so the user still gets a live fix
      if (!gotHighAccuracyFix && fallbackWatchId === null) {
        fallbackWatchId = navigator.geolocation.watchPosition(
          (pos) => emitPosition(pos, false),
          (fallbackErr) => {
            if (!stopped && !gotHighAccuracyFix) {
              callbacks.onError(formatPhoneGpsError(fallbackErr), fallbackErr.code);
            }
          },
          { enableHighAccuracy: false, maximumAge: 5000, timeout: 12000 }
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
