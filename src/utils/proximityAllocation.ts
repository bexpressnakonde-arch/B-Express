import { haversineKm } from '../data/nakondePlaces';
import type { DriverPublic, LatLngLiteral, VehicleType } from '../types';
import { isValidGeoCoord } from './phoneLocation';

export interface VehicleLocationInput {
  id: string;
  lat: number;
  lng: number;
  vehicleType?: VehicleType;
}

export interface VehicleMatrixResult {
  vehicleId: string;
  durationSeconds: number;
  etaMinutes: number;
  distanceMeters: number;
  distanceKm: number;
  source: 'routes_matrix' | 'estimated';
}

export interface DriverProximityMatch {
  driver: DriverPublic;
  durationSeconds: number;
  etaMinutes: number;
  distanceMeters: number;
  distanceKm: number;
  source: 'routes_matrix' | 'estimated';
}

export interface ProximityAllocationResult {
  nearestDriver: DriverProximityMatch | null;
  rankedDrivers: DriverProximityMatch[];
  source: 'routes_matrix' | 'estimated';
  computedAt: number;
}

const ROAD_DETOUR_FACTOR = 1.24;

function averageSpeedKmhForVehicle(vehicleType?: VehicleType): number {
  if (vehicleType === 'motorcycle') return 36;
  if (vehicleType === 'truck') return 24;
  return 30;
}

export function estimateVehicleTravelMetric(
  target: LatLngLiteral,
  vehicle: VehicleLocationInput
): VehicleMatrixResult {
  const straightKm = haversineKm(target, { lat: vehicle.lat, lng: vehicle.lng });
  const roadKm = Math.max(0.05, straightKm * ROAD_DETOUR_FACTOR);
  const distanceMeters = Math.round(roadKm * 1000);
  const speedKmh = averageSpeedKmhForVehicle(vehicle.vehicleType);
  const durationSeconds = Math.max(30, Math.round((roadKm / speedKmh) * 3600));
  return {
    vehicleId: vehicle.id,
    durationSeconds,
    etaMinutes: Math.max(1, Math.round(durationSeconds / 60)),
    distanceMeters,
    distanceKm: Math.round((distanceMeters / 1000) * 100) / 100,
    source: 'estimated',
  };
}

/**
 * Calculates a real-time travel-time Distance Matrix from all active vehicles to a target location
 * via the server-side Google Maps Routes API proxy (`/api/routes-matrix`), with safe AbortSignal
 * cancellation and deterministic road-adjusted travel-time fallback.
 */
export async function computeDistanceMatrixForVehicles(
  target: LatLngLiteral,
  vehicles: VehicleLocationInput[],
  options?: {
    travelMode?: 'DRIVE' | 'TWO_WHEELER';
    signal?: AbortSignal;
  }
): Promise<{
  results: VehicleMatrixResult[];
  source: 'routes_matrix' | 'estimated';
}> {
  if (!isValidGeoCoord(target)) {
    return { results: [], source: 'estimated' };
  }

  const validVehicles = vehicles.filter((v) => isValidGeoCoord({ lat: v.lat, lng: v.lng }));
  if (validVehicles.length === 0) {
    return { results: [], source: 'estimated' };
  }

  // Pre-filter to the closest 25 vehicles geographically to stay strictly within Routes Matrix limits
  const shortlisted = [...validVehicles]
    .sort(
      (a, b) =>
        haversineKm(target, { lat: a.lat, lng: a.lng }) -
        haversineKm(target, { lat: b.lat, lng: b.lng })
    )
    .slice(0, 25);

  const fallbackMap = new Map<string, VehicleMatrixResult>();
  for (const v of shortlisted) {
    fallbackMap.set(v.id, estimateVehicleTravelMetric(target, v));
  }

  try {
    const resp = await fetch('/api/routes-matrix', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        target: { lat: target.lat, lng: target.lng },
        vehicles: shortlisted.map((v) => ({
          id: v.id,
          lat: v.lat,
          lng: v.lng,
          vehicleType: v.vehicleType || 'car',
        })),
        travelMode: options?.travelMode ?? 'DRIVE',
      }),
      signal: options?.signal,
    });

    if (!resp.ok) {
      const sortedFallback = [...fallbackMap.values()].sort(
        (a, b) => a.distanceMeters - b.distanceMeters || a.durationSeconds - b.durationSeconds
      );
      return { results: sortedFallback, source: 'estimated' };
    }

    const data = (await resp.json()) as {
      ok?: boolean;
      source?: string;
      quotaExceeded?: boolean;
      results?: Array<{
        vehicleId: string;
        durationSeconds: number;
        distanceMeters: number;
      }>;
    };

    if (data?.quotaExceeded && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
    }

    if (!data?.ok || !Array.isArray(data.results) || data.results.length === 0) {
      const sortedFallback = [...fallbackMap.values()].sort(
        (a, b) => a.distanceMeters - b.distanceMeters || a.durationSeconds - b.durationSeconds
      );
      return { results: sortedFallback, source: 'estimated' };
    }

    const matrixById = new Map<string, VehicleMatrixResult>();
    for (const row of data.results) {
      if (
        typeof row?.vehicleId === 'string' &&
        Number.isFinite(row.durationSeconds) &&
        Number.isFinite(row.distanceMeters)
      ) {
        const durationSeconds = Math.max(15, Math.round(row.durationSeconds));
        const distanceMeters = Math.max(0, Math.round(row.distanceMeters));
        matrixById.set(row.vehicleId, {
          vehicleId: row.vehicleId,
          durationSeconds,
          etaMinutes: Math.max(1, Math.round(durationSeconds / 60)),
          distanceMeters,
          distanceKm: Math.round((distanceMeters / 1000) * 100) / 100,
          source: 'routes_matrix',
        });
      }
    }

    const merged: VehicleMatrixResult[] = shortlisted.map(
      (v) => matrixById.get(v.id) ?? fallbackMap.get(v.id)!
    );
    // Strict Nearest-Neighbor sorting: always rank by shortest distance first, breaking ties by travel duration
    merged.sort(
      (a, b) => a.distanceMeters - b.distanceMeters || a.durationSeconds - b.durationSeconds
    );

    return {
      results: merged,
      source: matrixById.size > 0 ? 'routes_matrix' : 'estimated',
    };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
    const sortedFallback = [...fallbackMap.values()].sort(
      (a, b) => a.distanceMeters - b.distanceMeters || a.durationSeconds - b.durationSeconds
    );
    return { results: sortedFallback, source: 'estimated' };
  }
}

/**
 * Synchronous strict nearest-neighbor dispatch helper:
 * Always ranks available vehicles strictly by shortest live geographic distance to the pickup target.
 */
export function findNearestAvailableDrivers(
  target: LatLngLiteral,
  activeDrivers: DriverPublic[],
  options?: {
    requestedVehicleType?: 'any' | VehicleType;
    excludeDriverIds?: Set<string>;
    selfUid?: string;
    maxDrivers?: number;
  }
): DriverProximityMatch[] {
  if (!isValidGeoCoord(target)) return [];
  const reqType = options?.requestedVehicleType ?? 'any';
  const excludeIds = options?.excludeDriverIds ?? new Set<string>();
  const maxDrivers = Math.max(1, Math.min(25, options?.maxDrivers ?? 5));

  const eligiblePool = activeDrivers.filter((d) => {
    if (!isValidGeoCoord({ lat: d.lat, lng: d.lng })) return false;
    if (excludeIds.has(d.uid)) return false;
    const drvType: VehicleType = d.vehicleType || 'car';
    if (reqType !== 'any' && drvType !== reqType) return false;
    return true;
  });

  const nonSelfPool = options?.selfUid
    ? eligiblePool.filter((d) => d.uid !== options.selfUid)
    : eligiblePool;
  const pool = nonSelfPool.length > 0 ? nonSelfPool : eligiblePool;

  return pool
    .map((driver) => {
      const straightMeters = Math.round(haversineKm(target, { lat: driver.lat, lng: driver.lng }) * 1000);
      const metric = estimateVehicleTravelMetric(target, {
        id: driver.uid,
        lat: driver.lat,
        lng: driver.lng,
        vehicleType: driver.vehicleType || 'car',
      });
      return {
        driver,
        straightMeters,
        durationSeconds: metric.durationSeconds,
        etaMinutes: metric.etaMinutes,
        distanceMeters: metric.distanceMeters,
        distanceKm: metric.distanceKm,
        source: 'estimated' as const,
      };
    })
    .sort((a, b) => a.straightMeters - b.straightMeters || a.durationSeconds - b.durationSeconds)
    .slice(0, maxDrivers)
    .map(({ straightMeters: _s, ...match }) => match);
}

/**
 * Nearest-neighbor proximity allocation function:
 * Given a pickup target and active online vehicles, computes live road distance + travel-time matrix
 * and always returns the closest available vehicle first along with the nearest-neighbor ranked queue.
 */
export async function allocateNearestDriverByTravelTime(
  target: LatLngLiteral,
  activeDrivers: DriverPublic[],
  options?: {
    requestedVehicleType?: 'any' | VehicleType;
    excludeDriverIds?: Set<string>;
    selfUid?: string;
    maxDrivers?: number;
    signal?: AbortSignal;
  }
): Promise<ProximityAllocationResult> {
  const reqType = options?.requestedVehicleType ?? 'any';
  const excludeIds = options?.excludeDriverIds ?? new Set<string>();
  const maxDrivers = Math.max(1, Math.min(25, options?.maxDrivers ?? 5));

  const eligiblePool = activeDrivers.filter((d) => {
    if (!isValidGeoCoord({ lat: d.lat, lng: d.lng })) return false;
    if (excludeIds.has(d.uid)) return false;
    const drvType: VehicleType = d.vehicleType || 'car';
    if (reqType !== 'any' && drvType !== reqType) return false;
    return true;
  });

  const nonSelfPool = options?.selfUid
    ? eligiblePool.filter((d) => d.uid !== options.selfUid)
    : eligiblePool;
  const pool = nonSelfPool.length > 0 ? nonSelfPool : eligiblePool;

  if (pool.length === 0) {
    return {
      nearestDriver: null,
      rankedDrivers: [],
      source: 'estimated',
      computedAt: Date.now(),
    };
  }

  const allMotorcycles = pool.every((d) => d.vehicleType === 'motorcycle');
  const { results, source } = await computeDistanceMatrixForVehicles(
    target,
    pool.map((d) => ({
      id: d.uid,
      lat: d.lat,
      lng: d.lng,
      vehicleType: d.vehicleType || 'car',
    })),
    {
      travelMode: allMotorcycles ? 'TWO_WHEELER' : 'DRIVE',
      signal: options?.signal,
    }
  );

  const driverMap = new Map(pool.map((d) => [d.uid, d]));
  const rankedDrivers: DriverProximityMatch[] = [];
  for (const row of results) {
    const driver = driverMap.get(row.vehicleId);
    if (!driver) continue;
    rankedDrivers.push({
      driver,
      durationSeconds: row.durationSeconds,
      etaMinutes: row.etaMinutes,
      distanceMeters: row.distanceMeters,
      distanceKm: row.distanceKm,
      source: row.source,
    });
    if (rankedDrivers.length >= maxDrivers) break;
  }

  // Final guarantee: strict nearest-neighbor order (shortest distanceMeters first)
  rankedDrivers.sort(
    (a, b) =>
      a.distanceMeters - b.distanceMeters ||
      haversineKm(target, { lat: a.driver.lat, lng: a.driver.lng }) -
        haversineKm(target, { lat: b.driver.lat, lng: b.driver.lng }) ||
      a.durationSeconds - b.durationSeconds
  );

  return {
    nearestDriver: rankedDrivers[0] ?? null,
    rankedDrivers,
    source,
    computedAt: Date.now(),
  };
}
