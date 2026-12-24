import { useEffect, useMemo, useState } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { NAKONDE_PLACES } from '../data/nakondePlaces';
import {
  INTERNATIONAL_BORDER_LINE,
  MAP_BUILDING_FOOTPRINTS,
  MAP_RAILWAYS,
  MAP_ROADS,
  type MapPolygonFeature,
  type MapPolylineFeature,
} from '../utils/nakondeCartography';
import {
  customPlaceToNakondePlace,
  useCustomMapPlaces,
} from './useCustomMapPlaces';
import type {
  EditableBuildingKind,
  EditableRoadKind,
  MapFeatureOverride,
  MapFeatureType,
  NakondePlace,
} from '../types';

export interface EditableMapBuilding extends MapPolygonFeature {
  name: string;
  buildingKind: EditableBuildingKind;
  lat: number;
  lng: number;
  widthMeters: number;
  heightMeters: number;
  rotationDeg: number;
  isBuiltIn: boolean;
  isEdited?: boolean;
}

export interface ResolvedMapCartography {
  roads: MapPolylineFeature[];
  railways: MapPolylineFeature[];
  borderLine: MapPolylineFeature | null;
  buildings: EditableMapBuilding[];
  places: NakondePlace[];
  overrides: MapFeatureOverride[];
  overridesById: Record<string, MapFeatureOverride>;
}

const BUILTIN_BUILDING_META: Record<
  string,
  { name: string; buildingKind: EditableBuildingKind }
> = {
  'bld-zra-main': { name: 'ZRA One-Stop Border Main Hall', buildingKind: 'civic' },
  'bld-zra-north': { name: 'ZRA Customs Clearance Block', buildingKind: 'civic' },
  'bld-immig': { name: 'Immigration Control Building', buildingKind: 'civic' },
  'bld-tunduma-gate': { name: 'Tunduma Border Gate Block', buildingKind: 'civic' },
  'bld-border-lodge': { name: 'Border View Lodge', buildingKind: 'lodge' },
  'bld-market-a': { name: 'Nakonde Central Market Hall A', buildingKind: 'shop' },
  'bld-market-b': { name: 'Nakonde Central Market Hall B', buildingKind: 'shop' },
  'bld-bus-term': { name: 'Nakonde Main Bus Terminal', buildingKind: 'commercial' },
  'bld-shoprite': { name: 'Shoprite Supermarket Nakonde', buildingKind: 'shop' },
  'bld-choppies': { name: 'Choppies & Town Retail Block', buildingKind: 'shop' },
  'bld-post-office': { name: 'Nakonde Post Office', buildingKind: 'civic' },
  'bld-police-hq': { name: 'Nakonde Police Station HQ', buildingKind: 'civic' },
  'bld-zanaco': { name: 'ZANACO Bank Branch', buildingKind: 'commercial' },
  'bld-fnb': { name: 'FNB / Banking Row Building', buildingKind: 'commercial' },
  'bld-total-canopy': { name: 'TotalEnergies Service Canopy', buildingKind: 'commercial' },
  'bld-puma-canopy': { name: 'Puma Fuel Station Canopy', buildingKind: 'commercial' },
  'bld-hosp-1': { name: 'Nakonde District Hospital Wing A', buildingKind: 'civic' },
  'bld-hosp-2': { name: 'Nakonde District Hospital Wing B', buildingKind: 'civic' },
  'bld-council': { name: 'Nakonde Town Council Chambers', buildingKind: 'civic' },
  'bld-zesco': { name: 'ZESCO Customer Office', buildingKind: 'civic' },
  'bld-motel': { name: 'Nakonde Executive Motel', buildingKind: 'hotel' },
  'bld-royal-lodge': { name: 'Royal Palace Lodge', buildingKind: 'lodge' },
  'bld-new-lodge': { name: 'New Town Guest Hotel', buildingKind: 'hotel' },
  'bld-tazara-west': { name: 'TAZARA Nakonde Station Building', buildingKind: 'civic' },
  'bld-tazara-east': { name: 'TAZARA Freight Terminal Hall', buildingKind: 'commercial' },
  'bld-truck-wh1': { name: 'ZRA Truck Park Warehouse 1', buildingKind: 'commercial' },
  'bld-truck-wh2': { name: 'ZRA Truck Park Warehouse 2', buildingKind: 'commercial' },
  'bld-sec-school-1': { name: 'Nakonde Secondary Block A', buildingKind: 'civic' },
  'bld-sec-school-2': { name: 'Nakonde Secondary Block B', buildingKind: 'civic' },
  'bld-prim-school': { name: 'Nakonde Primary School', buildingKind: 'civic' },
  'bld-church': { name: 'Central Church Hall', buildingKind: 'civic' },
  'bld-mosque': { name: 'Nakonde Mosque', buildingKind: 'civic' },
  'bld-tunduma-1': { name: 'Tunduma Commercial Plaza', buildingKind: 'shop' },
  'bld-tunduma-2': { name: 'Tunduma Market Shops', buildingKind: 'shop' },
  'bld-tunduma-3': { name: 'Tunduma Border Hotel', buildingKind: 'hotel' },
};

const METERS_PER_DEG_LAT = 111320;

export function buildRotatedRectPolygon(
  lat: number,
  lng: number,
  widthMeters: number,
  heightMeters: number,
  rotationDeg = 0
): [number, number][] {
  const safeW = Math.max(8, Math.min(5000, Number.isFinite(widthMeters) ? widthMeters : 50));
  const safeH = Math.max(8, Math.min(5000, Number.isFinite(heightMeters) ? heightMeters : 35));
  const rad = ((Number.isFinite(rotationDeg) ? rotationDeg : 0) * Math.PI) / 180;
  const cosR = Math.cos(rad);
  const sinR = Math.sin(rad);
  const metersPerDegLng = Math.max(20000, METERS_PER_DEG_LAT * Math.cos((lat * Math.PI) / 180));
  const hw = safeW / 2;
  const hh = safeH / 2;

  const corners: [number, number][] = [
    [-hw, -hh],
    [hw, -hh],
    [hw, hh],
    [-hw, hh],
  ];

  return corners.map(([dx, dy]) => {
    const rx = dx * cosR - dy * sinR;
    const ry = dx * sinR + dy * cosR;
    const pLat = Number((lat + ry / METERS_PER_DEG_LAT).toFixed(6));
    const pLng = Number((lng + rx / metersPerDegLng).toFixed(6));
    return [pLat, pLng];
  });
}

export function inferBuildingRect(points: [number, number][]): {
  lat: number;
  lng: number;
  widthMeters: number;
  heightMeters: number;
  rotationDeg: number;
} {
  if (!points || points.length === 0) {
    return { lat: -9.3365, lng: 32.7702, widthMeters: 50, heightMeters: 35, rotationDeg: 0 };
  }
  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLng = Infinity;
  let maxLng = -Infinity;
  let sumLat = 0;
  let sumLng = 0;
  for (const [pLat, pLng] of points) {
    if (pLat < minLat) minLat = pLat;
    if (pLat > maxLat) maxLat = pLat;
    if (pLng < minLng) minLng = pLng;
    if (pLng > maxLng) maxLng = pLng;
    sumLat += pLat;
    sumLng += pLng;
  }
  const lat = Number((sumLat / points.length).toFixed(6));
  const lng = Number((sumLng / points.length).toFixed(6));
  const metersPerDegLng = Math.max(20000, METERS_PER_DEG_LAT * Math.cos((lat * Math.PI) / 180));
  const heightMeters = Math.max(12, Math.round((maxLat - minLat) * METERS_PER_DEG_LAT));
  const widthMeters = Math.max(12, Math.round((maxLng - minLng) * metersPerDegLng));
  return { lat, lng, widthMeters, heightMeters, rotationDeg: 0 };
}

export function parsePointsJson(json: string): [number, number][] {
  if (!json) return [];
  try {
    const parsed = JSON.parse(json) as unknown;
    if (!Array.isArray(parsed)) return [];
    const pts: [number, number][] = [];
    for (const item of parsed) {
      if (
        Array.isArray(item) &&
        item.length >= 2 &&
        typeof item[0] === 'number' &&
        typeof item[1] === 'number' &&
        Number.isFinite(item[0]) &&
        Number.isFinite(item[1])
      ) {
        pts.push([Number(item[0].toFixed(6)), Number(item[1].toFixed(6))]);
      }
    }
    return pts;
  } catch {
    return [];
  }
}

export function serializePointsJson(points: [number, number][]): string {
  const compact = points.slice(0, 120).map(([lat, lng]) => [
    Number(lat.toFixed(6)),
    Number(lng.toFixed(6)),
  ]);
  return JSON.stringify(compact);
}

export function defaultMinZoomForRoadKind(kind: EditableRoadKind): number {
  switch (kind) {
    case 'highway':
      return 10;
    case 'border':
      return 10;
    case 'railway':
      return 11.2;
    case 'arterial':
      return 11.8;
    case 'collector':
      return 12.6;
    case 'local':
      return 13.5;
    case 'track':
    default:
      return 14.0;
  }
}

export function sanitizeFeatureId(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 96);
  return cleaned || `feat-${Date.now()}`;
}

type Listener = (overrides: MapFeatureOverride[]) => void;

const listeners = new Set<Listener>();
let cachedOverrides: MapFeatureOverride[] = [];
let unsubscribeFirestore: (() => void) | null = null;

function startSharedSubscription() {
  if (unsubscribeFirestore) return;
  const q = query(
    collection(db, 'map_features'),
    where('status', '==', 'active'),
    limit(300)
  );
  unsubscribeFirestore = onSnapshot(
    q,
    (snap) => {
      const next: MapFeatureOverride[] = snap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<MapFeatureOverride, 'id'>),
      }));
      cachedOverrides = next;
      listeners.forEach((fn) => fn(cachedOverrides));
    },
    () => {
      // Keep existing cache cleanly if offline or rules are still updating
    }
  );
}

function stopSharedSubscriptionIfUnused() {
  if (listeners.size === 0 && unsubscribeFirestore) {
    unsubscribeFirestore();
    unsubscribeFirestore = null;
  }
}

export function useMapFeatureOverrides(): MapFeatureOverride[] {
  const [overrides, setOverrides] = useState<MapFeatureOverride[]>(cachedOverrides);

  useEffect(() => {
    const handleUpdate: Listener = (next) => setOverrides(next);
    listeners.add(handleUpdate);
    startSharedSubscription();
    if (cachedOverrides.length > 0) {
      setOverrides(cachedOverrides);
    }
    return () => {
      listeners.delete(handleUpdate);
      stopSharedSubscriptionIfUnused();
    };
  }, []);

  return overrides;
}

export function resolveMapCartography(
  overrides: MapFeatureOverride[],
  customPlaces: NakondePlace[] = []
): ResolvedMapCartography {
  const overridesById: Record<string, MapFeatureOverride> = {};
  for (const ov of overrides) {
    overridesById[ov.targetId || ov.id] = ov;
  }

  // 1. Roads (built-in MAP_ROADS + overrides + newly added big/small roads)
  const builtInRoadIds = new Set(MAP_ROADS.map((r) => r.id));
  const roads: MapPolylineFeature[] = [];
  for (const baseRoad of MAP_ROADS) {
    const ov = overridesById[baseRoad.id];
    if (ov && ov.featureType === 'road') {
      if (ov.action === 'delete') continue;
      const pts = parsePointsJson(ov.pointsJson);
      roads.push({
        id: baseRoad.id,
        name: ov.name || baseRoad.name,
        shield: ov.shield || undefined,
        kind: (ov.roadKind || baseRoad.kind) as MapPolylineFeature['kind'],
        minZoom: ov.minZoom || baseRoad.minZoom,
        points: pts.length >= 2 ? pts : baseRoad.points,
      });
    } else {
      roads.push(baseRoad);
    }
  }
  for (const ov of overrides) {
    if (ov.featureType !== 'road' || ov.action === 'delete') continue;
    if (builtInRoadIds.has(ov.targetId)) continue;
    const pts = parsePointsJson(ov.pointsJson);
    if (pts.length < 2) continue;
    const kind = (ov.roadKind || 'local') as MapPolylineFeature['kind'];
    roads.push({
      id: ov.targetId,
      name: ov.name || undefined,
      shield: ov.shield || undefined,
      kind,
      minZoom: ov.minZoom || defaultMinZoomForRoadKind(kind as EditableRoadKind),
      points: pts,
    });
  }

  // 2. Railways (built-in TAZARA + overrides + newly added rail segments)
  const builtInRailIds = new Set(MAP_RAILWAYS.map((r) => r.id));
  const railways: MapPolylineFeature[] = [];
  for (const baseRail of MAP_RAILWAYS) {
    const ov = overridesById[baseRail.id];
    if (ov && ov.featureType === 'railway') {
      if (ov.action === 'delete') continue;
      const pts = parsePointsJson(ov.pointsJson);
      railways.push({
        id: baseRail.id,
        name: ov.name || baseRail.name,
        kind: 'railway',
        minZoom: ov.minZoom || baseRail.minZoom,
        points: pts.length >= 2 ? pts : baseRail.points,
      });
    } else {
      railways.push(baseRail);
    }
  }
  for (const ov of overrides) {
    if (ov.featureType !== 'railway' || ov.action === 'delete') continue;
    if (builtInRailIds.has(ov.targetId)) continue;
    const pts = parsePointsJson(ov.pointsJson);
    if (pts.length < 2) continue;
    railways.push({
      id: ov.targetId,
      name: ov.name || 'TAZARA Railway',
      kind: 'railway',
      minZoom: ov.minZoom || 11.2,
      points: pts,
    });
  }

  // 3. International Border Line
  let borderLine: MapPolylineFeature | null = INTERNATIONAL_BORDER_LINE;
  const borderOv = overridesById[INTERNATIONAL_BORDER_LINE.id];
  if (borderOv && borderOv.featureType === 'border') {
    if (borderOv.action === 'delete') {
      borderLine = null;
    } else {
      const pts = parsePointsJson(borderOv.pointsJson);
      borderLine = {
        ...INTERNATIONAL_BORDER_LINE,
        name: borderOv.name || INTERNATIONAL_BORDER_LINE.name,
        minZoom: borderOv.minZoom || INTERNATIONAL_BORDER_LINE.minZoom,
        points: pts.length >= 2 ? pts : INTERNATIONAL_BORDER_LINE.points,
      };
    }
  }

  // 4. Buildings (built-in footprints + overrides + newly created Hotels/Shops/Blocks)
  const builtInBldIds = new Set(MAP_BUILDING_FOOTPRINTS.map((b) => b.id));
  const buildings: EditableMapBuilding[] = [];
  for (const baseBld of MAP_BUILDING_FOOTPRINTS) {
    const ov = overridesById[baseBld.id];
    const meta = BUILTIN_BUILDING_META[baseBld.id] || {
      name: baseBld.id.replace(/^bld-/, '').replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()),
      buildingKind: baseBld.id.startsWith('bld-res') ? 'residential' : 'commercial',
    };
    if (ov && ov.featureType === 'building') {
      if (ov.action === 'delete') continue;
      const customPts = parsePointsJson(ov.pointsJson);
      const rectPts =
        customPts.length >= 3
          ? customPts
          : buildRotatedRectPolygon(
              ov.lat,
              ov.lng,
              ov.widthMeters || 50,
              ov.heightMeters || 35,
              ov.rotationDeg || 0
            );
      buildings.push({
        id: baseBld.id,
        kind: 'building',
        name: ov.name || meta.name,
        buildingKind: (ov.buildingKind || meta.buildingKind) as EditableBuildingKind,
        lat: ov.lat,
        lng: ov.lng,
        widthMeters: ov.widthMeters || 50,
        heightMeters: ov.heightMeters || 35,
        rotationDeg: ov.rotationDeg || 0,
        minZoom: ov.minZoom || 13.8,
        points: rectPts,
        isBuiltIn: true,
        isEdited: true,
      });
    } else {
      const inferred = inferBuildingRect(baseBld.points);
      buildings.push({
        id: baseBld.id,
        kind: 'building',
        name: meta.name,
        buildingKind: meta.buildingKind,
        lat: inferred.lat,
        lng: inferred.lng,
        widthMeters: inferred.widthMeters,
        heightMeters: inferred.heightMeters,
        rotationDeg: 0,
        minZoom: baseBld.minZoom,
        points: baseBld.points,
        isBuiltIn: true,
        isEdited: false,
      });
    }
  }
  for (const ov of overrides) {
    if (ov.featureType !== 'building' || ov.action === 'delete') continue;
    if (builtInBldIds.has(ov.targetId)) continue;
    const customPts = parsePointsJson(ov.pointsJson);
    const rectPts =
      customPts.length >= 3
        ? customPts
        : buildRotatedRectPolygon(
            ov.lat,
            ov.lng,
            ov.widthMeters || 55,
            ov.heightMeters || 38,
            ov.rotationDeg || 0
          );
    buildings.push({
      id: ov.targetId,
      kind: 'building',
      name: ov.name || 'Custom Building',
      buildingKind: (ov.buildingKind || 'commercial') as EditableBuildingKind,
      lat: ov.lat,
      lng: ov.lng,
      widthMeters: ov.widthMeters || 55,
      heightMeters: ov.heightMeters || 38,
      rotationDeg: ov.rotationDeg || 0,
      minZoom: ov.minZoom || 13.6,
      points: rectPts,
      isBuiltIn: false,
      isEdited: true,
    });
  }

  // 5. Places (built-in NAKONDE_PLACES + custom_places + Admin place overrides/new places)
  const seenPlaceIds = new Set<string>();
  const places: NakondePlace[] = [];

  // Process custom_places first (with optional override/delete support)
  for (const cp of customPlaces) {
    seenPlaceIds.add(cp.id);
    const ov = overridesById[cp.id];
    if (ov && ov.featureType === 'place') {
      if (ov.action === 'delete') continue;
      places.push({
        ...cp,
        name: ov.name || cp.name,
        category: (ov.category || cp.category) as NakondePlace['category'],
        lat: ov.lat,
        lng: ov.lng,
        description: ov.description || cp.description,
      });
    } else {
      places.push(cp);
    }
  }

  // Process newly added places from map_features
  const builtInPlaceIds = new Set(NAKONDE_PLACES.map((p) => p.id));
  for (const ov of overrides) {
    if (ov.featureType !== 'place' || ov.action === 'delete') continue;
    if (builtInPlaceIds.has(ov.targetId) || seenPlaceIds.has(ov.targetId)) continue;
    seenPlaceIds.add(ov.targetId);
    places.push({
      id: ov.targetId,
      name: ov.name || 'Map Place',
      category: (ov.category || 'Community') as NakondePlace['category'],
      lat: ov.lat,
      lng: ov.lng,
      zone: 'town',
      description: ov.description || 'Admin pinned location on B-Express Map',
      isCustom: true,
    });
  }

  // Process built-in NAKONDE_PLACES (applying Admin move, rename, recategorize, or hide/delete)
  for (const bp of NAKONDE_PLACES) {
    if (seenPlaceIds.has(bp.id)) continue;
    const ov = overridesById[bp.id];
    if (ov && ov.featureType === 'place') {
      if (ov.action === 'delete') continue;
      places.push({
        ...bp,
        name: ov.name || bp.name,
        category: (ov.category || bp.category) as NakondePlace['category'],
        lat: ov.lat,
        lng: ov.lng,
        description: ov.description || bp.description,
      });
    } else {
      places.push(bp);
    }
  }

  return {
    roads,
    railways,
    borderLine,
    buildings,
    places,
    overrides,
    overridesById,
  };
}

/**
 * Shared real-time hook combining Admin-edited roads, TAZARA railway, border line,
 * buildings (hotels/shops), built-in places, and custom places.
 */
export function useResolvedMapCartography(): ResolvedMapCartography {
  const overrides = useMapFeatureOverrides();
  const rawCustomPlaces = useCustomMapPlaces();
  const customPlaces = useMemo(
    () => rawCustomPlaces.map(customPlaceToNakondePlace),
    [rawCustomPlaces]
  );

  return useMemo(
    () => resolveMapCartography(overrides, customPlaces),
    [overrides, customPlaces]
  );
}

export interface SaveMapFeatureInput {
  targetId: string;
  featureType: MapFeatureType;
  action: 'upsert' | 'delete';
  name: string;
  shield?: string;
  roadKind?: EditableRoadKind | '';
  category?: string;
  buildingKind?: EditableBuildingKind | '';
  description?: string;
  lat: number;
  lng: number;
  widthMeters?: number;
  heightMeters?: number;
  rotationDeg?: number;
  minZoom?: number;
  points?: [number, number][];
  updatedBy: string;
}

/**
 * Persists an Admin map edit or newly created road/railway/place/building to Firestore `map_features`.
 * Automatically preserves `createdAt` when updating an existing override doc.
 */
export async function saveMapFeatureOverride(input: SaveMapFeatureInput): Promise<void> {
  const docId = sanitizeFeatureId(input.targetId);
  const ref = doc(db, 'map_features', docId);
  const path = `map_features/${docId}`;

  const payload = {
    targetId: docId,
    featureType: input.featureType,
    action: input.action,
    name: input.name.trim().slice(0, 120),
    shield: (input.shield ?? '').trim().slice(0, 16),
    roadKind: (input.roadKind ?? '') as EditableRoadKind | '',
    category: (input.category ?? '').trim().slice(0, 60),
    buildingKind: (input.buildingKind ?? '') as EditableBuildingKind | '',
    description: (input.description ?? '').trim().slice(0, 240),
    lat: Number((Number.isFinite(input.lat) ? input.lat : -9.3365).toFixed(6)),
    lng: Number((Number.isFinite(input.lng) ? input.lng : 32.7702).toFixed(6)),
    widthMeters: Math.max(0, Math.min(5000, Math.round(input.widthMeters ?? 0))),
    heightMeters: Math.max(0, Math.min(5000, Math.round(input.heightMeters ?? 0))),
    rotationDeg: Math.max(-180, Math.min(180, Math.round(input.rotationDeg ?? 0))),
    minZoom: Math.max(2, Math.min(19.5, Number((input.minZoom ?? 13.5).toFixed(1)))),
    pointsJson: input.points ? serializePointsJson(input.points) : '',
    status: 'active' as const,
    updatedBy: (input.updatedBy || 'bexpressnakonde@gmail.com').slice(0, 160),
    updatedAt: serverTimestamp(),
  };

  try {
    const existingSnap = await getDoc(ref);
    if (existingSnap.exists()) {
      await updateDoc(ref, payload);
    } else {
      await setDoc(ref, {
        ...payload,
        createdAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
    throw err;
  }
}

/**
 * Deletes an override document (restores a built-in road/railway/place/building to default,
 * or permanently removes a custom-created road/railway/place/building).
 */
export async function deleteMapFeatureOverride(targetId: string): Promise<void> {
  const docId = sanitizeFeatureId(targetId);
  const path = `map_features/${docId}`;
  try {
    await deleteDoc(doc(db, 'map_features', docId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
    throw err;
  }
}
