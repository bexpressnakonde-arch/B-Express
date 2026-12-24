import { useEffect, useState } from 'react';
import { collection, limit, onSnapshot, query, where } from 'firebase/firestore';
import { db } from '../firebase';
import type { Extracted3DBuilding, ExtractedRoadLine, MapOverlayRecord } from '../types';

type Listener = (overlays: MapOverlayRecord[]) => void;

const listeners = new Set<Listener>();
let cachedOverlays: MapOverlayRecord[] = [];
let unsubscribeFirestore: (() => void) | null = null;

function startSharedSubscription() {
  if (unsubscribeFirestore) return;
  const q = query(
    collection(db, 'map_overlays'),
    where('status', '==', 'active'),
    limit(30)
  );
  unsubscribeFirestore = onSnapshot(
    q,
    (snap) => {
      cachedOverlays = snap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<MapOverlayRecord, 'id'>),
      }));
      listeners.forEach((fn) => fn(cachedOverlays));
    },
    () => {
      // Keep existing cached overlays if offline
    }
  );
}

function stopSharedSubscriptionIfUnused() {
  if (listeners.size === 0 && unsubscribeFirestore) {
    unsubscribeFirestore();
    unsubscribeFirestore = null;
  }
}

export function useMapOverlays(): MapOverlayRecord[] {
  const [overlays, setOverlays] = useState<MapOverlayRecord[]>(cachedOverlays);

  useEffect(() => {
    const handleUpdate: Listener = (next) => setOverlays(next);
    listeners.add(handleUpdate);
    startSharedSubscription();
    if (cachedOverlays.length > 0) {
      setOverlays(cachedOverlays);
    }
    return () => {
      listeners.delete(handleUpdate);
      stopSharedSubscriptionIfUnused();
    };
  }, []);

  return overlays;
}

export function parseOverlayBuildings(json: string | undefined): Extracted3DBuilding[] {
  if (!json) return [];
  try {
    const parsed = JSON.parse(json) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (b): b is Extracted3DBuilding =>
        Boolean(b) &&
        typeof b === 'object' &&
        Array.isArray((b as Extracted3DBuilding).footprint) &&
        (b as Extracted3DBuilding).footprint.length >= 4
    );
  } catch {
    return [];
  }
}

export function parseOverlayRoads(json: string | undefined): ExtractedRoadLine[] {
  if (!json) return [];
  try {
    const parsed = JSON.parse(json) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (r): r is ExtractedRoadLine =>
        Boolean(r) &&
        typeof r === 'object' &&
        Array.isArray((r as ExtractedRoadLine).coordinates) &&
        (r as ExtractedRoadLine).coordinates.length >= 2
    );
  } catch {
    return [];
  }
}

/**
 * Compute MapLibre `ImageSource` 4-corner WGS84 coordinates
 * `[topLeft, topRight, bottomRight, bottomLeft]` from center + width/height meters + rotation.
 */
export function computeOverlayImageCorners(
  centerLat: number,
  centerLng: number,
  widthMeters: number,
  heightMeters: number,
  rotationDeg = 0
): [[number, number], [number, number], [number, number], [number, number]] {
  const latDegPerMeter = 1 / 111320;
  const cosLat = Math.max(0.1, Math.cos((centerLat * Math.PI) / 180));
  const lngDegPerMeter = 1 / (111320 * cosLat);
  const rad = (rotationDeg * Math.PI) / 180;
  const cosR = Math.cos(rad);
  const sinR = Math.sin(rad);

  const halfW = widthMeters / 2;
  const halfH = heightMeters / 2;

  const project = (eastM: number, northM: number): [number, number] => {
    const rotEast = eastM * cosR - northM * sinR;
    const rotNorth = eastM * sinR + northM * cosR;
    return [
      Number((centerLng + rotEast * lngDegPerMeter).toFixed(6)),
      Number((centerLat + rotNorth * latDegPerMeter).toFixed(6)),
    ];
  };

  return [
    project(-halfW, halfH), // top-left
    project(halfW, halfH), // top-right
    project(halfW, -halfH), // bottom-right
    project(-halfW, -halfH), // bottom-left
  ];
}
