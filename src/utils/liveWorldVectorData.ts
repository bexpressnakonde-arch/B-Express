import { haversineKm } from '../data/nakondePlaces';
import type { LatLngLiteral, NakondeCategory, NakondePlace, VehicleType } from '../types';

export interface LiveWorldRoadsFeature {
  type: 'Feature';
  properties: {
    tier: 'highway' | 'arterial' | 'local';
    name: string;
  };
  geometry: {
    type: 'LineString';
    coordinates: Array<[number, number]>;
  };
}

export interface LiveWorldBuildingFeature {
  type: 'Feature';
  properties: {
    height: number;
    color: string;
    name: string;
  };
  geometry: {
    type: 'Polygon';
    coordinates: Array<Array<[number, number]>>;
  };
}

export interface LiveWorldVectorBundle {
  center: LatLngLiteral;
  roads: {
    type: 'FeatureCollection';
    features: LiveWorldRoadsFeature[];
  };
  buildings: {
    type: 'FeatureCollection';
    features: LiveWorldBuildingFeature[];
  };
  places: NakondePlace[];
  fetchedAt: number;
}

interface OverpassElement {
  type: 'node' | 'way' | 'relation';
  id: number;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  geometry?: Array<{ lat: number; lon: number }>;
  tags?: Record<string, string>;
}

interface OverpassResponse {
  elements?: OverpassElement[];
}

const OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];

const CACHE_TTL_MS = 15 * 60 * 1000;
const vectorCache = new Map<string, LiveWorldVectorBundle>();
const inFlightRequests = new Map<string, Promise<LiveWorldVectorBundle | null>>();

function getCellKey(center: LatLngLiteral): string {
  return `${center.lat.toFixed(2)},${center.lng.toFixed(2)}`;
}

function classifyOsmPlaceCategory(tags: Record<string, string>): NakondeCategory | null {
  const tourism = (tags.tourism || '').toLowerCase();
  const amenity = (tags.amenity || '').toLowerCase();
  const shop = (tags.shop || '').toLowerCase();
  const office = (tags.office || '').toLowerCase();
  const building = (tags.building || '').toLowerCase();
  const name = (tags.name || '').toLowerCase();

  if (
    ['hotel', 'motel', 'guest_house', 'hostel', 'chalet', 'resort', 'apartment'].includes(tourism) ||
    building === 'hotel' ||
    /\b(lodge|hotel|motel|guest\s*house|inn|suites|resort)\b/.test(name)
  ) {
    return 'Lodges';
  }
  if (
    ['restaurant', 'cafe', 'fast_food', 'bar', 'pub', 'food_court', 'place_of_worship'].includes(
      amenity
    )
  ) {
    return 'Worship & Dining';
  }
  if (['hospital', 'clinic', 'doctors', 'pharmacy', 'police', 'fire_station'].includes(amenity)) {
    return 'Health & Safety';
  }
  if (amenity === 'fuel') {
    return 'Fuel';
  }
  if (['bank', 'atm', 'bureau_de_change'].includes(amenity) || office === 'telecommunication') {
    return 'Banking & Telecom';
  }
  if (['school', 'college', 'university', 'kindergarten'].includes(amenity)) {
    return 'Schools';
  }
  if (['bus_station', 'taxi', 'ferry_terminal', 'parking'].includes(amenity) || tags.railway === 'station') {
    return 'Transport';
  }
  if (['townhall', 'courthouse', 'customs', 'post_office', 'embassy'].includes(amenity) || office === 'government') {
    return 'Border & Gov';
  }
  if (
    amenity === 'marketplace' ||
    ['supermarket', 'mall', 'convenience', 'department_store', 'wholesale', 'hardware', 'bakery', 'clothes'].includes(
      shop
    )
  ) {
    return 'Market & Shops';
  }
  return null;
}

function resolveBuildingHeightAndColor(tags: Record<string, string>): { height: number; color: string } {
  const rawHeight = parseFloat((tags.height || '').replace(/[^\d.]/g, ''));
  const rawLevels = parseFloat((tags['building:levels'] || '').replace(/[^\d.]/g, ''));
  const building = (tags.building || '').toLowerCase();
  const tourism = (tags.tourism || '').toLowerCase();
  const amenity = (tags.amenity || '').toLowerCase();

  let height = 10;
  if (Number.isFinite(rawHeight) && rawHeight >= 3 && rawHeight <= 180) {
    height = Math.round(rawHeight);
  } else if (Number.isFinite(rawLevels) && rawLevels >= 1 && rawLevels <= 45) {
    height = Math.round(rawLevels * 4.2);
  } else if (['hotel', 'motel', 'resort'].includes(tourism) || building === 'hotel') {
    height = 19;
  } else if (['hospital', 'clinic'].includes(amenity) || building === 'hospital') {
    height = 17;
  } else if (['commercial', 'retail', 'office', 'supermarket', 'civic', 'public'].includes(building)) {
    height = 15;
  } else if (['school', 'university', 'college', 'church', 'cathedral', 'mosque'].includes(building)) {
    height = 14;
  } else if (['industrial', 'warehouse'].includes(building)) {
    height = 12;
  } else {
    height = 9;
  }

  let color = '#E3CCB0';
  if (['hotel', 'motel', 'guest_house', 'resort'].includes(tourism) || building === 'hotel') {
    color = '#67B8C5';
  } else if (['hospital', 'clinic'].includes(amenity) || building === 'hospital') {
    color = '#F29EB3';
  } else if (['school', 'college', 'university'].includes(amenity) || building === 'school') {
    color = '#A4B8EE';
  } else if (['commercial', 'retail', 'supermarket', 'office'].includes(building) || tags.shop) {
    color = '#F2B880';
  } else if (['government', 'civic', 'public', 'train_station'].includes(building) || amenity === 'townhall') {
    color = '#7FA8D6';
  } else if (['industrial', 'warehouse'].includes(building)) {
    color = '#9DB2C9';
  }

  return { height, color };
}

function classifyRoadTier(highway: string): 'highway' | 'arterial' | 'local' {
  const h = highway.toLowerCase();
  if (['motorway', 'motorway_link', 'trunk', 'trunk_link', 'primary', 'primary_link'].includes(h)) {
    return 'highway';
  }
  if (['secondary', 'secondary_link', 'tertiary', 'tertiary_link'].includes(h)) {
    return 'arterial';
  }
  return 'local';
}

function buildPlaceDescription(tags: Record<string, string>, category: NakondeCategory): string {
  const parts: string[] = [];
  const rawType = tags.tourism || tags.amenity || tags.shop || tags.office || '';
  if (rawType) {
    parts.push(rawType.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()));
  } else {
    parts.push(category);
  }
  if (tags['addr:street']) parts.push(tags['addr:street']);
  if (tags['addr:city']) parts.push(tags['addr:city']);
  if (tags.phone) parts.push(`Tel: ${tags.phone}`);
  return parts.join(' · ');
}

/**
 * Fetches real 3D building footprints, local roads/highways, and lodges/hotels/POIs
 * directly from OpenStreetMap Overpass into B-Express's own in-app WebGL vector engine.
 * Works immediately in Nakonde AND any district or country worldwide!
 */
export async function fetchLiveWorldVectorData(
  center: LatLngLiteral,
  radiusMeters = 2400,
  signal?: AbortSignal
): Promise<LiveWorldVectorBundle | null> {
  const key = getCellKey(center);
  const cached = vectorCache.get(key);
  if (cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS) {
    return cached;
  }

  const existingPromise = inFlightRequests.get(key);
  if (existingPromise) {
    return existingPromise;
  }

  const safeRadius = Math.max(800, Math.min(3500, Math.round(radiusMeters)));
  const bldgRadius = Math.min(1800, safeRadius);
  const latStr = center.lat.toFixed(5);
  const lngStr = center.lng.toFixed(5);

  const query = `
[out:json][timeout:9];
(
  way["highway"~"^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street|service)$"](around:${safeRadius},${latStr},${lngStr});
  way["building"](around:${bldgRadius},${latStr},${lngStr});
  nwr["tourism"~"^(hotel|motel|guest_house|hostel|chalet|resort)$"]["name"](around:${safeRadius},${latStr},${lngStr});
  nwr["amenity"~"^(restaurant|cafe|fast_food|bar|hospital|clinic|pharmacy|bank|fuel|school|college|university|bus_station|marketplace|place_of_worship|police|townhall|post_office)$"]["name"](around:${safeRadius},${latStr},${lngStr});
  nwr["shop"~"^(supermarket|mall|convenience|department_store|hardware)$"]["name"](around:${safeRadius},${latStr},${lngStr});
);
out center geom 520;
`.trim();

  const runner = (async (): Promise<LiveWorldVectorBundle | null> => {
    for (const endpoint of OVERPASS_ENDPOINTS) {
      if (signal?.aborted) return null;
      const localCtrl = new AbortController();
      const onExternalAbort = () => localCtrl.abort();
      signal?.addEventListener('abort', onExternalAbort, { once: true });
      const timeoutId = window.setTimeout(() => localCtrl.abort(), 8500);

      try {
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
          },
          body: `data=${encodeURIComponent(query)}`,
          signal: localCtrl.signal,
        });
        window.clearTimeout(timeoutId);
        signal?.removeEventListener('abort', onExternalAbort);

        if (!res.ok) continue;
        const json = (await res.json()) as OverpassResponse;
        const elements = Array.isArray(json.elements) ? json.elements : [];

        const roadFeatures: LiveWorldRoadsFeature[] = [];
        const buildingFeatures: LiveWorldBuildingFeature[] = [];
        const discoveredPlaces: NakondePlace[] = [];
        const seenNames = new Set<string>();

        for (const el of elements) {
          const tags = el.tags || {};

          // 1. Roads / Streets
          if (el.type === 'way' && tags.highway && Array.isArray(el.geometry) && el.geometry.length >= 2) {
            if (roadFeatures.length < 340) {
              roadFeatures.push({
                type: 'Feature',
                properties: {
                  tier: classifyRoadTier(tags.highway),
                  name: tags.name || '',
                },
                geometry: {
                  type: 'LineString',
                  coordinates: el.geometry.map((pt): [number, number] => [pt.lon, pt.lat]),
                },
              });
            }
          }

          // 2. 3D Building Footprints
          if (el.type === 'way' && tags.building && Array.isArray(el.geometry) && el.geometry.length >= 4) {
            if (buildingFeatures.length < 280) {
              const coords = el.geometry.map((pt): [number, number] => [pt.lon, pt.lat]);
              const first = coords[0];
              const last = coords[coords.length - 1];
              if (first[0] !== last[0] || first[1] !== last[1]) {
                coords.push([first[0], first[1]]);
              }
              const { height, color } = resolveBuildingHeightAndColor(tags);
              buildingFeatures.push({
                type: 'Feature',
                properties: {
                  height,
                  color,
                  name: tags.name || '',
                },
                geometry: {
                  type: 'Polygon',
                  coordinates: [coords],
                },
              });
            }
          }

          // 3. Named Lodges, Hotels, Restaurants, Markets, Hospitals, Fuel, Banks & Landmarks
          const rawName = (tags.name || '').trim();
          if (rawName && discoveredPlaces.length < 90) {
            const category = classifyOsmPlaceCategory(tags);
            if (category) {
              const ptLat = typeof el.lat === 'number' ? el.lat : el.center?.lat;
              const ptLng = typeof el.lon === 'number' ? el.lon : el.center?.lon;
              if (typeof ptLat === 'number' && typeof ptLng === 'number') {
                const dedupKey = `${rawName.toLowerCase()}|${ptLat.toFixed(3)},${ptLng.toFixed(3)}`;
                if (!seenNames.has(dedupKey)) {
                  seenNames.add(dedupKey);
                  discoveredPlaces.push({
                    id: `live-osm-${el.type}-${el.id}`,
                    name: rawName.slice(0, 72),
                    category,
                    lat: ptLat,
                    lng: ptLng,
                    zone: 'town',
                    description: buildPlaceDescription(tags, category),
                  });
                }
              }
            }
          }
        }

        // Prioritize Lodges/Hotels & Restaurants first so they always show prominently
        discoveredPlaces.sort((a, b) => {
          const score = (c: NakondeCategory) =>
            c === 'Lodges' ? 0 : c === 'Worship & Dining' ? 1 : c === 'Health & Safety' ? 2 : 3;
          return score(a.category) - score(b.category);
        });

        const bundle: LiveWorldVectorBundle = {
          center,
          roads: { type: 'FeatureCollection', features: roadFeatures },
          buildings: { type: 'FeatureCollection', features: buildingFeatures },
          places: discoveredPlaces,
          fetchedAt: Date.now(),
        };

        vectorCache.set(key, bundle);
        return bundle;
      } catch {
        window.clearTimeout(timeoutId);
        signal?.removeEventListener('abort', onExternalAbort);
      }
    }
    return null;
  })();

  inFlightRequests.set(key, runner);
  try {
    return await runner;
  } finally {
    inFlightRequests.delete(key);
  }
}

/**
 * Computes compass heading in degrees (0 = North, 90 = East, 180 = South, 270 = West)
 * between two GPS coordinates so moving vehicles rotate smoothly along their direction of travel.
 */
export function computeHeadingDegrees(from: LatLngLiteral, to: LatLngLiteral): number | null {
  const distKm = haversineKm(from, to);
  if (distKm < 0.003) return null; // Ignore sub-3m GPS jitter
  const lat1 = (from.lat * Math.PI) / 180;
  const lat2 = (to.lat * Math.PI) / 180;
  const dLng = ((to.lng - from.lng) * Math.PI) / 180;
  const y = Math.sin(dLng) * Math.cos(lat2);
  const x =
    Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
  const deg = (Math.atan2(y, x) * 180) / Math.PI;
  return (deg + 360) % 360;
}

/**
 * Generates a large, crisp, transparent-background SVG vehicle icon (NO circle/pill/white box)
 * for Taxi Cars, Motorbikes, and Cargo Ride Trucks — pointing UP (North = 0°) so rotating
 * by GPS heading aligns the vehicle nose accurately with its live road movement!
 */
export function createTransparentVehicleSvg(
  vehicleType: VehicleType | undefined,
  options?: {
    sizePx?: number;
    isAssigned?: boolean;
    isMoving?: boolean;
    isTripStarted?: boolean;
  }
): string {
  const size = options?.sizePx ?? (options?.isAssigned ? 54 : 46);
  const isAssigned = Boolean(options?.isAssigned);
  const isMoving = Boolean(options?.isMoving);
  const isTripStarted = Boolean(options?.isTripStarted);

  const glowColor = isTripStarted
    ? 'rgba(22, 163, 74, 0.55)'
    : isAssigned
      ? 'rgba(26, 115, 232, 0.55)'
      : isMoving
        ? 'rgba(16, 185, 129, 0.45)'
        : 'rgba(15, 23, 42, 0.35)';

  if (vehicleType === 'motorcycle') {
    const bodyColor = isTripStarted ? '#16A34A' : isAssigned ? '#1A73E8' : '#0284C7';
    const accentColor = '#F59E0B';
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 64 64" style="filter:drop-shadow(0 4px 6px ${glowColor});overflow:visible;">
      ${isMoving ? '<path d="M24 57 L24 63 M32 58 L32 64 M40 57 L40 63" stroke="#38BDF8" stroke-width="2.6" stroke-linecap="round" opacity="0.85"/>' : ''}
      <!-- Rear & Front Tyres -->
      <rect x="28.5" y="4" width="7" height="14" rx="3.5" fill="#0F172A"/>
      <rect x="28" y="45" width="8" height="14" rx="4" fill="#0F172A"/>
      <!-- Handlebars & Mirrors -->
      <path d="M16 20 Q32 14 48 20" fill="none" stroke="#1E293B" stroke-width="4" stroke-linecap="round"/>
      <circle cx="15" cy="19" r="2.8" fill="#0F172A"/>
      <circle cx="49" cy="19" r="2.8" fill="#0F172A"/>
      <!-- Headlight Glow -->
      <ellipse cx="32" cy="12" rx="4.2" ry="3" fill="#FEF08A" stroke="#F59E0B" stroke-width="1"/>
      <!-- Fairing & Fuel Tank -->
      <path d="M25 18 C25 13 39 13 39 18 L41 31 C41 37 23 37 23 31 Z" fill="${bodyColor}" stroke="#FFFFFF" stroke-width="1.8"/>
      <rect x="28.5" y="21" width="7" height="8" rx="3" fill="${accentColor}"/>
      <!-- Rider Helmet & Shoulders (Top-Down) -->
      <ellipse cx="32" cy="34" rx="9.5" ry="6.5" fill="#1E293B" stroke="#FFFFFF" stroke-width="1.3"/>
      <circle cx="32" cy="31.5" r="6.2" fill="#FFFFFF" stroke="${bodyColor}" stroke-width="2"/>
      <path d="M27.5 29 Q32 25.5 36.5 29" fill="none" stroke="#0F172A" stroke-width="2.2" stroke-linecap="round"/>
      <!-- Tail Seat & Brake Light -->
      <rect x="26.5" y="40" width="11" height="9" rx="4" fill="${bodyColor}" stroke="#FFFFFF" stroke-width="1.4"/>
      <rect x="29" y="48" width="6" height="2.4" rx="1" fill="#EF4444"/>
    </svg>`;
  }

  if (vehicleType === 'truck') {
    const cabColor = isTripStarted ? '#15803D' : isAssigned ? '#1D4ED8' : '#D97706';
    const cargoColor = '#F8FAFC';
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 64 64" style="filter:drop-shadow(0 5px 7px ${glowColor});overflow:visible;">
      ${isMoving ? '<path d="M22 60 L22 65 M32 61 L32 66 M42 60 L42 65" stroke="#F59E0B" stroke-width="2.8" stroke-linecap="round" opacity="0.85"/>' : ''}
      <!-- 6 Heavy Wheels -->
      <rect x="13" y="10" width="4" height="10" rx="1.5" fill="#0F172A"/>
      <rect x="47" y="10" width="4" height="10" rx="1.5" fill="#0F172A"/>
      <rect x="13" y="34" width="4" height="10" rx="1.5" fill="#0F172A"/>
      <rect x="47" y="34" width="4" height="10" rx="1.5" fill="#0F172A"/>
      <rect x="13" y="46" width="4" height="10" rx="1.5" fill="#0F172A"/>
      <rect x="47" y="46" width="4" height="10" rx="1.5" fill="#0F172A"/>
      <!-- Truck Cab -->
      <rect x="17" y="5" width="30" height="19" rx="6" fill="${cabColor}" stroke="#FFFFFF" stroke-width="1.8"/>
      <!-- Windshield -->
      <path d="M21 10 Q32 7 43 10 L41 16 Q32 14.5 23 16 Z" fill="#0F172A"/>
      <!-- Headlights -->
      <rect x="19" y="5" width="5" height="2.6" rx="1" fill="#FEF08A"/>
      <rect x="40" y="5" width="5" height="2.6" rx="1" fill="#FEF08A"/>
      <!-- Cargo Box / Flatbed -->
      <rect x="16" y="24" width="32" height="35" rx="3.5" fill="${cargoColor}" stroke="${cabColor}" stroke-width="2.2"/>
      <line x1="23" y1="26" x2="23" y2="57" stroke="#CBD5E1" stroke-width="1.5"/>
      <line x1="32" y1="26" x2="32" y2="57" stroke="#CBD5E1" stroke-width="1.5"/>
      <line x1="41" y1="26" x2="41" y2="57" stroke="#CBD5E1" stroke-width="1.5"/>
      <!-- Tail Lights -->
      <rect x="18" y="57.2" width="6" height="2.5" rx="1" fill="#EF4444"/>
      <rect x="40" y="57.2" width="6" height="2.5" rx="1" fill="#EF4444"/>
    </svg>`;
  }

  // Taxi Car (Top-Down sleek sedan without any circular/pill background)
  const carColor = isTripStarted ? '#16A34A' : isAssigned ? '#1A73E8' : '#2563EB';
  const roofColor = isTripStarted ? '#22C55E' : isAssigned ? '#3B82F6' : '#60A5FA';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 64 64" style="filter:drop-shadow(0 5px 7px ${glowColor});overflow:visible;">
    ${isMoving ? '<path d="M23 59 L23 64 M32 60 L32 65 M41 59 L41 64" stroke="#60A5FA" stroke-width="2.6" stroke-linecap="round" opacity="0.85"/>' : ''}
    <!-- Side Mirrors -->
    <ellipse cx="14.5" cy="23" rx="3" ry="1.8" fill="${carColor}" stroke="#FFFFFF" stroke-width="1"/>
    <ellipse cx="49.5" cy="23" rx="3" ry="1.8" fill="${carColor}" stroke="#FFFFFF" stroke-width="1"/>
    <!-- 4 Wheels -->
    <rect x="15" y="13" width="3.5" height="10" rx="1.5" fill="#0F172A"/>
    <rect x="45.5" y="13" width="3.5" height="10" rx="1.5" fill="#0F172A"/>
    <rect x="15" y="42" width="3.5" height="10" rx="1.5" fill="#0F172A"/>
    <rect x="45.5" y="42" width="3.5" height="10" rx="1.5" fill="#0F172A"/>
    <!-- Car Body -->
    <rect x="17.5" y="6" width="29" height="52" rx="11" fill="${carColor}" stroke="#FFFFFF" stroke-width="2"/>
    <!-- Headlights -->
    <ellipse cx="22.5" cy="8.5" rx="3.2" ry="1.8" fill="#FEF08A"/>
    <ellipse cx="41.5" cy="8.5" rx="3.2" ry="1.8" fill="#FEF08A"/>
    <!-- Front Windshield -->
    <path d="M21 19 Q32 15 43 19 L41 26 Q32 24 23 26 Z" fill="#0F172A"/>
    <!-- Cabin Roof + B-Express Taxi Sign -->
    <rect x="22" y="25.5" width="20" height="16.5" rx="5" fill="${roofColor}" stroke="#FFFFFF" stroke-width="1.2"/>
    <rect x="26.5" y="30" width="11" height="4.2" rx="1.5" fill="#FACC15" stroke="#0F172A" stroke-width="0.8"/>
    <!-- Rear Window -->
    <path d="M23 42.5 Q32 44.5 41 42.5 L42.5 48.5 Q32 51 21.5 48.5 Z" fill="#0F172A"/>
    <!-- Brake Lights -->
    <rect x="20" y="55" width="6" height="2.4" rx="1" fill="#EF4444"/>
    <rect x="38" y="55" width="6" height="2.4" rx="1" fill="#EF4444"/>
  </svg>`;
}

/**
 * Draws a crisp directional navigation chevron arrow onto an HTMLCanvasElement
 * for MapLibre's symbol-placement: 'line' layer (Blue before ride starts -> Green when ride starts).
 */
export function createRouteArrowImageData(colorHex: string): ImageData {
  const size = 28;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return new ImageData(size, size);
  }

  ctx.clearRect(0, 0, size, size);
  // Arrow pointing right (East = 0° for MapLibre line-placed symbols)
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  // Crisp colored outer halo for contrast
  ctx.beginPath();
  ctx.moveTo(8, 5);
  ctx.lineTo(21, 14);
  ctx.lineTo(8, 23);
  ctx.strokeStyle = colorHex;
  ctx.lineWidth = 7;
  ctx.stroke();

  // Bright white inner chevron pointing forward along route direction
  ctx.beginPath();
  ctx.moveTo(8, 5);
  ctx.lineTo(21, 14);
  ctx.lineTo(8, 23);
  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = 3.2;
  ctx.stroke();
  ctx.restore();

  return ctx.getImageData(0, 0, size, size);
}
