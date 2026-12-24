import { useEffect, useRef, useState } from 'react';

export interface MovableGeoTarget {
  id: string;
  lat: number;
  lng: number;
  heading?: number;
}

export interface SmoothedGeoPoint {
  lat: number;
  lng: number;
  heading: number;
}

interface AnimationTrack {
  startLat: number;
  startLng: number;
  startHeading: number;
  targetLat: number;
  targetLng: number;
  targetHeading: number;
  currentLat: number;
  currentLng: number;
  currentHeading: number;
  startTime: number;
  durationMs: number;
}

function normalizeHeading(deg: number): number {
  if (!Number.isFinite(deg)) return 0;
  return ((deg % 360) + 360) % 360;
}

function shortestAngleDelta(fromDeg: number, toDeg: number): number {
  return ((toDeg - fromDeg + 540) % 360) - 180;
}

function easeOutCubic(t: number): number {
  const clamped = Math.max(0, Math.min(1, t));
  return 1 - Math.pow(1 - clamped, 3);
}

/**
 * Smoothly interpolates live latitude, longitude, and heading for moving map markers using
 * `requestAnimationFrame`, preventing visual jumps or broken renders during asynchronous GPS streams.
 */
export function useSmoothedCoordinates(
  targets: MovableGeoTarget[],
  durationMs = 700
): Record<string, SmoothedGeoPoint> {
  const tracksRef = useRef<Map<string, AnimationTrack>>(new Map());
  const rafRef = useRef<number | null>(null);
  const [smoothed, setSmoothed] = useState<Record<string, SmoothedGeoPoint>>(() => {
    const initial: Record<string, SmoothedGeoPoint> = {};
    for (const t of targets) {
      if (!Number.isFinite(t.lat) || !Number.isFinite(t.lng)) continue;
      initial[t.id] = {
        lat: t.lat,
        lng: t.lng,
        heading: normalizeHeading(t.heading ?? 0),
      };
    }
    return initial;
  });

  useEffect(() => {
    const now = performance.now();
    const activeIds = new Set<string>();
    const tracks = tracksRef.current;
    let needsAnimation = false;
    let immediateSnapshotNeeded = false;

    for (const item of targets) {
      if (!Number.isFinite(item.lat) || !Number.isFinite(item.lng)) continue;
      activeIds.add(item.id);
      const nextHeading = normalizeHeading(item.heading ?? 0);
      const existing = tracks.get(item.id);

      if (!existing) {
        tracks.set(item.id, {
          startLat: item.lat,
          startLng: item.lng,
          startHeading: nextHeading,
          targetLat: item.lat,
          targetLng: item.lng,
          targetHeading: nextHeading,
          currentLat: item.lat,
          currentLng: item.lng,
          currentHeading: nextHeading,
          startTime: now,
          durationMs,
        });
        immediateSnapshotNeeded = true;
        continue;
      }

      const latDelta = Math.abs(existing.targetLat - item.lat);
      const lngDelta = Math.abs(existing.targetLng - item.lng);
      const headingDelta = Math.abs(shortestAngleDelta(existing.targetHeading, nextHeading));

      // Ignore sub-millimeter GPS jitter (< ~10 cm) unless heading changed noticeably
      if (latDelta < 1e-6 && lngDelta < 1e-6 && headingDelta < 2) {
        continue;
      }

      // If the marker jumped very far (> ~5 km, e.g. manual relocate), snap immediately instead of flying across town
      if (latDelta > 0.05 || lngDelta > 0.05) {
        existing.startLat = item.lat;
        existing.startLng = item.lng;
        existing.startHeading = nextHeading;
        existing.targetLat = item.lat;
        existing.targetLng = item.lng;
        existing.targetHeading = nextHeading;
        existing.currentLat = item.lat;
        existing.currentLng = item.lng;
        existing.currentHeading = nextHeading;
        existing.startTime = now;
        immediateSnapshotNeeded = true;
      } else {
        existing.startLat = existing.currentLat;
        existing.startLng = existing.currentLng;
        existing.startHeading = existing.currentHeading;
        existing.targetLat = item.lat;
        existing.targetLng = item.lng;
        existing.targetHeading = nextHeading;
        existing.startTime = now;
        existing.durationMs = durationMs;
        needsAnimation = true;
      }
    }

    // Prune tracks for removed vehicles
    for (const id of Array.from(tracks.keys())) {
      if (!activeIds.has(id)) {
        tracks.delete(id);
        immediateSnapshotNeeded = true;
      }
    }

    const buildSnapshot = (): Record<string, SmoothedGeoPoint> => {
      const next: Record<string, SmoothedGeoPoint> = {};
      for (const [id, tr] of tracks.entries()) {
        next[id] = {
          lat: tr.currentLat,
          lng: tr.currentLng,
          heading: tr.currentHeading,
        };
      }
      return next;
    };

    if (immediateSnapshotNeeded) {
      setSmoothed(buildSnapshot());
    }

    if (!needsAnimation && rafRef.current === null) {
      return;
    }

    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }

    const step = (frameNow: number) => {
      let anyRunning = false;
      for (const tr of tracks.values()) {
        const elapsed = frameNow - tr.startTime;
        const rawProgress = tr.durationMs > 0 ? elapsed / tr.durationMs : 1;
        if (rawProgress < 1) {
          anyRunning = true;
          const eased = easeOutCubic(rawProgress);
          tr.currentLat = tr.startLat + (tr.targetLat - tr.startLat) * eased;
          tr.currentLng = tr.startLng + (tr.targetLng - tr.startLng) * eased;
          tr.currentHeading = normalizeHeading(
            tr.startHeading + shortestAngleDelta(tr.startHeading, tr.targetHeading) * eased
          );
        } else {
          tr.currentLat = tr.targetLat;
          tr.currentLng = tr.targetLng;
          tr.currentHeading = tr.targetHeading;
        }
      }

      setSmoothed(buildSnapshot());

      if (anyRunning) {
        rafRef.current = requestAnimationFrame(step);
      } else {
        rafRef.current = null;
      }
    };

    rafRef.current = requestAnimationFrame(step);

    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [targets, durationMs]);

  return smoothed;
}
