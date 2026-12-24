import type { User } from 'firebase/auth';
import type { RideCategory, VehicleType } from '../types';

export type LivePresenceRole = 'driver' | 'customer';

export interface LiveDriverStreamRecord {
  uid: string;
  role: LivePresenceRole;
  displayName: string;
  photoUrl?: string;
  lat: number;
  lng: number;
  heading: number;
  rotationDeg: number;
  speedKmh: number;
  accuracyMeters: number | null;
  isMoving: boolean;
  vehicleType: VehicleType;
  rideCategory?: RideCategory;
  carModel?: string;
  carPlate?: string;
  source?: 'gps' | 'google_maps_share';
  updatedAt: number;
}

export interface PublishLivePresenceParams {
  user: User;
  role?: LivePresenceRole;
  lat: number;
  lng: number;
  heading?: number;
  rotationDeg?: number;
  speedKmh?: number;
  accuracyMeters?: number | null;
  isMoving?: boolean;
  vehicleType?: VehicleType;
  rideCategory?: RideCategory;
  displayName?: string;
  photoUrl?: string | null;
  carModel?: string;
  carPlate?: string;
  source?: 'gps' | 'google_maps_share';
}

export type PublishDriverLocationParams = PublishLivePresenceParams;

/**
 * Sends a Google-authenticated user's (Driver or Customer) live GPS coordinates, orientation,
 * and compass rotation to our backend (`/api/live-presence`) using their Firebase Google ID token.
 * Uses `keepalive: true` so background / tab-hidden flushes complete reliably.
 */
export async function publishLivePresenceToBackend(
  params: PublishLivePresenceParams
): Promise<boolean> {
  const { user, lat, lng } = params;
  if (!user || !Number.isFinite(lat) || !Number.isFinite(lng)) {
    return false;
  }

  try {
    const idToken = await user.getIdToken();
    if (!idToken) return false;

    const safeHeading =
      typeof params.heading === 'number' && Number.isFinite(params.heading) ? params.heading : 0;
    const safeRotation =
      typeof params.rotationDeg === 'number' && Number.isFinite(params.rotationDeg)
        ? params.rotationDeg
        : safeHeading;

    const response = await fetch('/api/live-presence', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      keepalive: true,
      body: JSON.stringify({
        role: params.role || 'driver',
        lat,
        lng,
        heading: safeHeading,
        rotationDeg: safeRotation,
        speedKmh:
          typeof params.speedKmh === 'number' && Number.isFinite(params.speedKmh)
            ? params.speedKmh
            : 0,
        accuracyMeters:
          typeof params.accuracyMeters === 'number' && Number.isFinite(params.accuracyMeters)
            ? params.accuracyMeters
            : null,
        isMoving: Boolean(params.isMoving),
        vehicleType: params.vehicleType || 'car',
        rideCategory: params.rideCategory,
        displayName: params.displayName || user.displayName || (params.role === 'customer' ? 'Rider' : 'Online Driver'),
        photoUrl: params.photoUrl ?? user.photoURL ?? undefined,
        carModel: params.carModel,
        carPlate: params.carPlate,
        source: params.source || 'gps',
      }),
    });

    return response.ok;
  } catch {
    return false;
  }
}

export async function publishDriverLocationToBackend(
  params: PublishDriverLocationParams
): Promise<boolean> {
  return publishLivePresenceToBackend({ ...params, role: params.role || 'driver' });
}

/**
 * Removes an authenticated user from the live backend location stream when going offline.
 */
export async function clearDriverLocationOnBackend(user: User): Promise<void> {
  if (!user) return;
  try {
    const idToken = await user.getIdToken();
    if (!idToken) return;
    await fetch('/api/live-presence', {
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${idToken}`,
      },
      keepalive: true,
    });
  } catch {
    // Best-effort cleanup
  }
}

/**
 * Admin hard-purge: immediately expunges a deleted driver or customer from the real-time
 * live location broadcast store so no map continues displaying them.
 */
export async function purgeLivePresenceAsAdmin(adminUser: User | null, targetUid: string): Promise<void> {
  if (!adminUser || !targetUid) return;
  try {
    const idToken = await adminUser.getIdToken();
    if (!idToken) return;
    await fetch(`/api/admin/live-presence/${encodeURIComponent(targetUid)}`, {
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${idToken}`,
      },
      keepalive: true,
    });
  } catch {
    // Best-effort live stream purge
  }
}

/**
 * Fetches the current authoritative snapshot of live streaming users from the backend.
 */
export async function fetchLiveDriverSnapshot(
  signal?: AbortSignal
): Promise<LiveDriverStreamRecord[]> {
  try {
    const res = await fetch('/api/driver-locations', { signal });
    if (!res.ok) return [];
    const data = (await res.json()) as { ok?: boolean; vehicles?: LiveDriverStreamRecord[] };
    return data?.ok && Array.isArray(data.vehicles) ? data.vehicles : [];
  } catch {
    return [];
  }
}

export interface LiveDriverStreamHandlers {
  onSnapshot?: (vehicles: LiveDriverStreamRecord[]) => void;
  onLocationUpdate?: (vehicle: LiveDriverStreamRecord) => void;
  onDriverOffline?: (uid: string) => void;
  onConnectionState?: (connected: boolean) => void;
}

/**
 * Subscribes to the real-time backend Server-Sent Events location stream (`/api/driver-locations/stream`)
 * with automatic reconnection and idempotent snapshot synchronization.
 */
export function subscribeToLiveDriverStream(handlers: LiveDriverStreamHandlers): () => void {
  if (typeof window === 'undefined' || typeof EventSource === 'undefined') {
    return () => {};
  }

  let closed = false;
  let source: EventSource | null = null;
  let reconnectTimer: number | null = null;
  let retryDelayMs = 1500;

  const connect = () => {
    if (closed) return;
    try {
      source = new EventSource('/api/driver-locations/stream');

      source.onopen = () => {
        retryDelayMs = 1500;
        handlers.onConnectionState?.(true);
      };

      source.addEventListener('snapshot', (ev) => {
        if (closed) return;
        try {
          const parsed = JSON.parse((ev as MessageEvent).data) as {
            vehicles?: LiveDriverStreamRecord[];
          };
          if (Array.isArray(parsed.vehicles)) {
            handlers.onSnapshot?.(parsed.vehicles);
          }
        } catch {
          // Ignore malformed event
        }
      });

      source.addEventListener('location_update', (ev) => {
        if (closed) return;
        try {
          const parsed = JSON.parse((ev as MessageEvent).data) as LiveDriverStreamRecord;
          if (
            parsed &&
            typeof parsed.uid === 'string' &&
            Number.isFinite(parsed.lat) &&
            Number.isFinite(parsed.lng)
          ) {
            handlers.onLocationUpdate?.({
              ...parsed,
              role: parsed.role === 'customer' ? 'customer' : 'driver',
              rotationDeg:
                typeof parsed.rotationDeg === 'number' && Number.isFinite(parsed.rotationDeg)
                  ? parsed.rotationDeg
                  : parsed.heading || 0,
            });
          }
        } catch {
          // Ignore malformed event
        }
      });

      source.addEventListener('driver_offline', (ev) => {
        if (closed) return;
        try {
          const parsed = JSON.parse((ev as MessageEvent).data) as { uid?: string };
          if (parsed && typeof parsed.uid === 'string') {
            handlers.onDriverOffline?.(parsed.uid);
          }
        } catch {
          // Ignore malformed event
        }
      });

      source.onerror = () => {
        handlers.onConnectionState?.(false);
        if (source) {
          source.close();
          source = null;
        }
        if (!closed) {
          reconnectTimer = window.setTimeout(() => {
            retryDelayMs = Math.min(15000, retryDelayMs * 1.6);
            connect();
          }, retryDelayMs);
        }
      };
    } catch {
      handlers.onConnectionState?.(false);
    }
  };

  connect();

  return () => {
    closed = true;
    if (reconnectTimer !== null) {
      window.clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    if (source) {
      source.close();
      source = null;
    }
    handlers.onConnectionState?.(false);
  };
}
