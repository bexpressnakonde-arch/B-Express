import type { LatLngLiteral } from '../types';

export interface OrientationSample {
  /** Compass heading / rotation in degrees clockwise from North (0..359) */
  rotationDeg: number;
  /** True when reading comes from an absolute magnetometer / compass */
  absolute: boolean;
  timestamp: number;
}

type DeviceOrientationEventWithWebkit = DeviceOrientationEvent & {
  webkitCompassHeading?: number;
};

type DeviceOrientationEventConstructorWithPermission = typeof DeviceOrientationEvent & {
  requestPermission?: () => Promise<'granted' | 'denied'>;
};

function normalizeDeg(deg: number): number {
  return ((Math.round(deg) % 360) + 360) % 360;
}

function getScreenOrientationAngle(): number {
  if (typeof window === 'undefined') return 0;
  if (window.screen?.orientation && typeof window.screen.orientation.angle === 'number') {
    return window.screen.orientation.angle;
  }
  const legacyOrientation = (window as Window & { orientation?: number }).orientation;
  return typeof legacyOrientation === 'number' ? legacyOrientation : 0;
}

/**
 * Requests device compass/orientation sensor permission on iOS Safari when called inside
 * a user click/tap gesture. On Android / Desktop browsers this resolves immediately.
 */
export async function requestDeviceOrientationAccess(): Promise<boolean> {
  if (typeof window === 'undefined' || typeof DeviceOrientationEvent === 'undefined') {
    return false;
  }
  const ctor = DeviceOrientationEvent as DeviceOrientationEventConstructorWithPermission;
  if (typeof ctor.requestPermission === 'function') {
    try {
      const result = await ctor.requestPermission();
      return result === 'granted';
    } catch {
      return false;
    }
  }
  return true;
}

/**
 * Subscribes to live phone/device compass orientation and rotation (`deviceorientationabsolute`
 * or `deviceorientation` with iOS `webkitCompassHeading`), emitting throttled clockwise compass
 * rotation degrees (0..359) for real-time map marker orientation across devices.
 */
export function startDeviceOrientationTracker(
  onSample: (sample: OrientationSample) => void,
  options?: { minIntervalMs?: number; minDeltaDeg?: number }
): () => void {
  if (typeof window === 'undefined' || typeof DeviceOrientationEvent === 'undefined') {
    return () => {};
  }

  const minIntervalMs = options?.minIntervalMs ?? 200;
  const minDeltaDeg = options?.minDeltaDeg ?? 4;

  let lastEmitMs = 0;
  let lastDeg: number | null = null;
  let receivedAbsolute = false;

  const handleEvent = (ev: Event) => {
    const orientationEv = ev as DeviceOrientationEventWithWebkit;
    const isAbsoluteEvent = ev.type === 'deviceorientationabsolute' || orientationEv.absolute === true;

    // Prefer absolute compass readings once available so relative events don't cause jitter
    if (isAbsoluteEvent) {
      receivedAbsolute = true;
    } else if (receivedAbsolute && typeof orientationEv.webkitCompassHeading !== 'number') {
      return;
    }

    let rawHeading: number | null = null;
    if (
      typeof orientationEv.webkitCompassHeading === 'number' &&
      Number.isFinite(orientationEv.webkitCompassHeading)
    ) {
      rawHeading = orientationEv.webkitCompassHeading;
    } else if (typeof orientationEv.alpha === 'number' && Number.isFinite(orientationEv.alpha)) {
      const screenAngle = getScreenOrientationAngle();
      rawHeading = 360 - orientationEv.alpha + screenAngle;
    }

    if (rawHeading === null) return;
    const rotationDeg = normalizeDeg(rawHeading);
    const now = Date.now();

    if (lastDeg !== null) {
      const diff = Math.abs(((rotationDeg - lastDeg + 540) % 360) - 180);
      if (diff < minDeltaDeg && now - lastEmitMs < 2500) {
        return;
      }
      if (now - lastEmitMs < minIntervalMs) {
        return;
      }
    }

    lastDeg = rotationDeg;
    lastEmitMs = now;
    onSample({
      rotationDeg,
      absolute: isAbsoluteEvent || typeof orientationEv.webkitCompassHeading === 'number',
      timestamp: now,
    });
  };

  window.addEventListener('deviceorientationabsolute', handleEvent, true);
  window.addEventListener('deviceorientation', handleEvent, true);

  return () => {
    window.removeEventListener('deviceorientationabsolute', handleEvent, true);
    window.removeEventListener('deviceorientation', handleEvent, true);
  };
}

/**
 * Extracts exact latitude & longitude coordinates from a shared Google Maps URL or raw
 * coordinate string (e.g. `https://www.google.com/maps/@-9.3330,32.7746,17z`,
 * `https://maps.google.com/?q=-9.3330,32.7746`, `!3d-9.3330!4d32.7746`, or `-9.3330, 32.7746`).
 */
export function parseGoogleMapsShareInput(input: string): LatLngLiteral | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  const isValid = (lat: number, lng: number) =>
    Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;

  // 1. Google Maps embed / place data parameters: !3d<lat>!4d<lng>
  const bangMatch = trimmed.match(/!3d(-?\d{1,2}\.\d+)!4d(-?\d{1,3}\.\d+)/);
  if (bangMatch) {
    const lat = Number(bangMatch[1]);
    const lng = Number(bangMatch[2]);
    if (isValid(lat, lng)) return { lat, lng };
  }

  // 2. Google Maps viewport URL: @<lat>,<lng>
  const atMatch = trimmed.match(/@(-?\d{1,2}\.\d+),(-?\d{1,3}\.\d+)/);
  if (atMatch) {
    const lat = Number(atMatch[1]);
    const lng = Number(atMatch[2]);
    if (isValid(lat, lng)) return { lat, lng };
  }

  // 3. Query params: ?q=lat,lng or ll=lat,lng or query=lat,lng or destination=lat,lng
  const paramMatch = trimmed.match(
    /(?:[?&](?:q|ll|query|destination|origin|center)=)(-?\d{1,2}\.\d+)(?:%2C|,|\s+)(-?\d{1,3}\.\d+)/i
  );
  if (paramMatch) {
    const lat = Number(paramMatch[1]);
    const lng = Number(paramMatch[2]);
    if (isValid(lat, lng)) return { lat, lng };
  }

  // 4. Plain coordinate pair anywhere in pasted text: -9.33302, 32.77459
  const plainMatch = trimmed.match(/(-?\d{1,2}\.\d{3,})\s*[,;\s]\s*(-?\d{1,3}\.\d{3,})/);
  if (plainMatch) {
    const lat = Number(plainMatch[1]);
    const lng = Number(plainMatch[2]);
    if (isValid(lat, lng)) return { lat, lng };
  }

  return null;
}
