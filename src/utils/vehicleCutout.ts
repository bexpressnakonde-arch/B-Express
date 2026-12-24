import mapMotorbikeUprightImg from '../assets/images/map_motorbike_upright_1798127673800.jpg';
import mapRideTruckUprightImg from '../assets/images/map_ride_truck_upright_1798127675772.jpg';
import mapTaxiSedanUprightImg from '../assets/images/map_taxi_sedan_upright_1798127673556.jpg';
import type { RideCategory, VehicleType } from '../types';

type MapVehicleKind = 'car' | 'motorcycle' | 'truck';

const MAP_VEHICLE_SOURCES: Record<MapVehicleKind, string> = {
  car: mapTaxiSedanUprightImg,
  motorcycle: mapMotorbikeUprightImg,
  truck: mapRideTruckUprightImg,
};

const cutoutCache = new Map<MapVehicleKind, string>();
const inflightCache = new Map<MapVehicleKind, Promise<string>>();

function categoryToKind(category: RideCategory | VehicleType): MapVehicleKind {
  if (
    category === 'motorcycle' ||
    category === 'moto_budget' ||
    category === 'moto_express'
  ) {
    return 'motorcycle';
  }
  if (
    category === 'truck' ||
    category === 'truck_pickup' ||
    category === 'truck_canter' ||
    category === 'truck_heavy'
  ) {
    return 'truck';
  }
  return 'car';
}

/**
 * Produces a razor-sharp, high-DPI transparent PNG cutout from our upright 3D photorealistic
 * studio renders (Taxi Car, Commuter Motorbike, and Cargo Ride Truck).
 *
 * - Strips the pure white studio backdrop with tight edge flood-fill BFS so glossy white
 *   car/truck paint remains 100% solid and realistic.
 * - For motorbikes, also clears enclosed pure-white gaps inside wheels/forks/mirrors so the
 *   map road shows cleanly through the bike frame.
 * - Tightly crops transparent margins so the vehicle stands upright & pops out of the map.
 */
async function buildTransparentVehicleCutout(kind: MapVehicleKind): Promise<string> {
  const src = MAP_VEHICLE_SOURCES[kind];
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return src;
  }

  return new Promise<string>((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const targetW = Math.min(380, img.naturalWidth || 380);
        const scale = targetW / (img.naturalWidth || targetW);
        const targetH = Math.max(120, Math.round((img.naturalHeight || 285) * scale));

        const workCanvas = document.createElement('canvas');
        workCanvas.width = targetW;
        workCanvas.height = targetH;
        const ctx = workCanvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) {
          resolve(src);
          return;
        }

        ctx.drawImage(img, 0, 0, targetW, targetH);
        const imgData = ctx.getImageData(0, 0, targetW, targetH);
        const data = imgData.data;

        const visited = new Uint8Array(targetW * targetH);
        const removed = new Uint8Array(targetW * targetH);
        const queue = new Int32Array(targetW * targetH);
        let qHead = 0;
        let qTail = 0;

        const isStudioBgPixel = (idx: number, y: number): boolean => {
          const p = idx * 4;
          const r = data[p];
          const g = data[p + 1];
          const b = data[p + 2];
          const a = data[p + 3];
          if (a < 20) return true;
          const maxC = r > g ? (r > b ? r : b) : g > b ? g : b;
          const minC = r < g ? (r < b ? r : b) : g < b ? g : b;
          const sat = maxC - minC;
          const lum = (r + g + b) / 3;

          // Pure white seamless studio background (tight threshold keeps glossy white paint intact)
          if (lum >= 242 && sat <= 14) return true;
          // Soft light studio floor haze below the tires
          if (y >= targetH * 0.72 && lum >= 210 && sat <= 12) return true;
          return false;
        };

        const trySeed = (x: number, y: number) => {
          const idx = y * targetW + x;
          if (visited[idx]) return;
          if (isStudioBgPixel(idx, y)) {
            visited[idx] = 1;
            removed[idx] = 1;
            queue[qTail++] = idx;
          }
        };

        for (let x = 0; x < targetW; x++) {
          trySeed(x, 0);
          trySeed(x, targetH - 1);
        }
        for (let y = 0; y < targetH; y++) {
          trySeed(0, y);
          trySeed(targetW - 1, y);
        }

        while (qHead < qTail) {
          const cur = queue[qHead++];
          const cx = cur % targetW;
          const cy = (cur - cx) / targetW;

          if (cx > 0) {
            const n = cur - 1;
            if (!visited[n] && isStudioBgPixel(n, cy)) {
              visited[n] = 1;
              removed[n] = 1;
              queue[qTail++] = n;
            }
          }
          if (cx + 1 < targetW) {
            const n = cur + 1;
            if (!visited[n] && isStudioBgPixel(n, cy)) {
              visited[n] = 1;
              removed[n] = 1;
              queue[qTail++] = n;
            }
          }
          if (cy > 0) {
            const n = cur - targetW;
            if (!visited[n] && isStudioBgPixel(n, cy - 1)) {
              visited[n] = 1;
              removed[n] = 1;
              queue[qTail++] = n;
            }
          }
          if (cy + 1 < targetH) {
            const n = cur + targetW;
            if (!visited[n] && isStudioBgPixel(n, cy + 1)) {
              visited[n] = 1;
              removed[n] = 1;
              queue[qTail++] = n;
            }
          }
        }

        // For motorbikes (red/black body), also knock out pure-white studio gaps inside wheels & forks
        if (kind === 'motorcycle') {
          for (let i = 0; i < targetW * targetH; i++) {
            if (removed[i]) continue;
            const p = i * 4;
            const r = data[p];
            const g = data[p + 1];
            const b = data[p + 2];
            const maxC = Math.max(r, g, b);
            const minC = Math.min(r, g, b);
            const lum = (r + g + b) / 3;
            if (lum >= 245 && maxC - minC <= 10) {
              removed[i] = 1;
            }
          }
        }

        // Apply transparency + subtle 1px anti-aliased edge feathering + compute tight crop bounds
        let minX = targetW;
        let maxX = 0;
        let minY = targetH;
        let maxY = 0;

        for (let y = 0; y < targetH; y++) {
          for (let x = 0; x < targetW; x++) {
            const idx = y * targetW + x;
            const p = idx * 4;
            if (removed[idx]) {
              data[p + 3] = 0;
              continue;
            }

            const touchesRemoved =
              (x > 0 && removed[idx - 1]) ||
              (x + 1 < targetW && removed[idx + 1]) ||
              (y > 0 && removed[idx - targetW]) ||
              (y + 1 < targetH && removed[idx + targetW]);

            if (touchesRemoved) {
              const r = data[p];
              const g = data[p + 1];
              const b = data[p + 2];
              const maxC = Math.max(r, g, b);
              const minC = Math.min(r, g, b);
              const lum = (r + g + b) / 3;
              if (lum > 228 && maxC - minC < 18) {
                data[p + 3] = Math.round(data[p + 3] * 0.25);
              } else if (lum > 206 && maxC - minC < 18) {
                data[p + 3] = Math.round(data[p + 3] * 0.68);
              }
            }

            if (data[p + 3] > 32) {
              if (x < minX) minX = x;
              if (x > maxX) maxX = x;
              if (y < minY) minY = y;
              if (y > maxY) maxY = y;
            }
          }
        }

        ctx.putImageData(imgData, 0, 0);

        if (maxX <= minX || maxY <= minY) {
          resolve(src);
          return;
        }

        const cropW = maxX - minX + 1;
        const cropH = maxY - minY + 1;
        const pad = 4;

        const outCanvas = document.createElement('canvas');
        outCanvas.width = cropW + pad * 2;
        outCanvas.height = cropH + pad * 2;
        const outCtx = outCanvas.getContext('2d');
        if (!outCtx) {
          resolve(src);
          return;
        }

        outCtx.drawImage(
          workCanvas,
          minX,
          minY,
          cropW,
          cropH,
          pad,
          pad,
          cropW,
          cropH
        );

        const dataUrl = outCanvas.toDataURL('image/png');
        cutoutCache.set(kind, dataUrl);
        resolve(dataUrl);
      } catch {
        resolve(src);
      }
    };
    img.onerror = () => resolve(src);
    img.src = src;
  });
}

export function getCachedVehicleCutoutUrl(category: RideCategory | VehicleType): string | null {
  return cutoutCache.get(categoryToKind(category)) ?? null;
}

export function getRealVehicleCutoutUrl(category: RideCategory | VehicleType): Promise<string> {
  const kind = categoryToKind(category);
  const cached = cutoutCache.get(kind);
  if (cached) return Promise.resolve(cached);

  const existingPromise = inflightCache.get(kind);
  if (existingPromise) return existingPromise;

  const promise = buildTransparentVehicleCutout(kind).finally(() => {
    inflightCache.delete(kind);
  });
  inflightCache.set(kind, promise);
  return promise;
}

export function preloadAllVehicleCutouts(): void {
  const kinds: MapVehicleKind[] = ['car', 'motorcycle', 'truck'];
  for (const kind of kinds) {
    void getRealVehicleCutoutUrl(kind);
  }
}
