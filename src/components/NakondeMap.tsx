import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type WheelEvent as ReactWheelEvent,
} from 'react';
import {
  Compass,
  Crosshair,
  Layers,
  Minus,
  Navigation,
  Plus,
  X,
} from 'lucide-react';
import { RealIcon } from './RealIcon';
import {
  NAKONDE_CENTER,
  NAKONDE_PLACES,
  formatVehicleTypeLabel,
  haversineKm,
} from '../data/nakondePlaces';
import type {
  DriverPublic,
  LatLngLiteral,
  NakondeCategory,
  NakondePlace,
  RouteMetrics,
  RouteStep,
  VehicleType,
} from '../types';

export type { RouteMetrics };

export interface MapPickedPlace {
  name: string;
  lat: number;
  lng: number;
  address?: string;
  category?: string;
}

interface NakondeMapProps {
  userLocation: LatLngLiteral | null;
  currentLocationLabel?: string;
  gpsAccuracyMeters?: number | null;
  gpsStatus?: 'scanning' | 'active' | 'outside_nakonde' | 'off';
  followPhoneGps?: boolean;
  onRequestPhoneGps?: () => void;
  pickup: { name: string; lat: number; lng: number } | null;
  dropoff: { name: string; lat: number; lng: number } | null;
  routeOrigin?: LatLngLiteral | null;
  routeDestination?: LatLngLiteral | null;
  isTripStarted?: boolean;
  onlineDrivers: DriverPublic[];
  assignedDriver?: {
    name: string;
    carModel: string;
    carPlate: string;
    vehicleType?: VehicleType;
    lat: number;
    lng: number;
  } | null;
  showAllLandmarks?: boolean;
  showDriverNamesOnMap?: boolean;
  focusTarget?: LatLngLiteral | null;
  onMapClickSelect?: (coords: LatLngLiteral, pickedPlace?: MapPickedPlace) => void;
  onLandmarkSelect?: (place: NakondePlace) => void;
  onRouteComputed?: (metrics: RouteMetrics) => void;
  onBoundaryNotice?: (message: string) => void;
}

type MapThemeMode = 'classic' | 'terrain' | 'night';

interface ThemePalette {
  land: string;
  urbanZone: string;
  park: string;
  parkStroke: string;
  water: string;
  waterStroke: string;
  building: string;
  buildingTop: string;
  buildingSide: string;
  buildingShadow: string;
  buildingStroke: string;
  highwayCasing: string;
  highwayFill: string;
  arterialCasing: string;
  arterialFill: string;
  streetCasing: string;
  streetFill: string;
  railLine: string;
  borderLine: string;
  roadLabel: string;
  roadLabelHalo: string;
  areaLabel: string;
  areaLabelHalo: string;
  countryLabel: string;
  contourLine: string;
}

const MAP_THEMES: Record<MapThemeMode, ThemePalette> = {
  classic: {
    land: '#EDEBE4',
    urbanZone: '#E5E3DC',
    park: '#C8E6C9',
    parkStroke: '#B2D9B4',
    water: '#9CC0F9',
    waterStroke: '#80AEF5',
    building: '#DFDCD2',
    buildingTop: '#F3F1EA',
    buildingSide: '#CCC7BA',
    buildingShadow: 'rgba(112, 117, 122, 0.22)',
    buildingStroke: '#C4C0B4',
    highwayCasing: '#E2983B',
    highwayFill: '#FCD6A4',
    arterialCasing: '#D8C782',
    arterialFill: '#FFF3B8',
    streetCasing: '#D5D1C8',
    streetFill: '#FFFFFF',
    railLine: '#7C8591',
    borderLine: '#9E9E9E',
    roadLabel: '#4A4E54',
    roadLabelHalo: '#FFFFFF',
    areaLabel: '#5F6368',
    areaLabelHalo: '#F4F3EE',
    countryLabel: '#70757A',
    contourLine: 'rgba(130, 145, 118, 0.14)',
  },
  terrain: {
    land: '#E8ECD9',
    urbanZone: '#E3E5D5',
    park: '#B8DFAF',
    parkStroke: '#9BCB91',
    water: '#89B8F6',
    waterStroke: '#6EA3EC',
    building: '#DADCC9',
    buildingTop: '#EEF0E3',
    buildingSide: '#C1C6B0',
    buildingShadow: 'rgba(84, 102, 76, 0.22)',
    buildingStroke: '#B8BDA7',
    highwayCasing: '#D98B2B',
    highwayFill: '#FBC987',
    arterialCasing: '#CCB872',
    arterialFill: '#FDF0AC',
    streetCasing: '#C9CCB9',
    streetFill: '#FAFBF7',
    railLine: '#66717D',
    borderLine: '#878E82',
    roadLabel: '#3E463C',
    roadLabelHalo: '#F5F7EE',
    areaLabel: '#4B5B47',
    areaLabelHalo: '#EFF3E4',
    countryLabel: '#5B6A57',
    contourLine: 'rgba(104, 138, 84, 0.30)',
  },
  night: {
    land: '#1B263B',
    urbanZone: '#212E47',
    park: '#1B3A3B',
    parkStroke: '#234C4D',
    water: '#10223E',
    waterStroke: '#1A345C',
    building: '#263552',
    buildingTop: '#314468',
    buildingSide: '#1C2942',
    buildingShadow: 'rgba(8, 13, 24, 0.45)',
    buildingStroke: '#3B517A',
    highwayCasing: '#A66E1E',
    highwayFill: '#D49A3A',
    arterialCasing: '#3E5378',
    arterialFill: '#516991',
    streetCasing: '#2A3B59',
    streetFill: '#374B6E',
    railLine: '#7E90AC',
    borderLine: '#7A8CA8',
    roadLabel: '#D2DFEE',
    roadLabelHalo: '#182234',
    areaLabel: '#9AB0CE',
    areaLabelHalo: '#182234',
    countryLabel: '#8CA4C4',
    contourLine: 'rgba(148, 179, 214, 0.14)',
  },
};

const CATEGORY_PIN_STYLES: Record<NakondeCategory, { color: string; short: string }> = {
  Transport: { color: '#1A73E8', short: 'T' },
  'Market & Shops': { color: '#1967D2', short: 'M' },
  'Border & Gov': { color: '#D93025', short: 'B' },
  'Health & Safety': { color: '#1E8E3E', short: '+' },
  'Banking & Telecom': { color: '#185ABC', short: '$' },
  Schools: { color: '#5E35B1', short: 'S' },
  Fuel: { color: '#E37400', short: 'F' },
  Lodges: { color: '#00838F', short: 'H' },
  'Worship & Dining': { color: '#C25E00', short: 'D' },
};

// Classic Cartographic Geometry in real Nakonde WGS84 Lat/Lng
const GREAT_NORTH_ROAD_T2: LatLngLiteral[] = [
  { lat: -9.386, lng: 32.743 },
  { lat: -9.3735, lng: 32.7505 },
  { lat: -9.3658, lng: 32.7536 }, // Wulondo Checkpoint
  { lat: -9.3575, lng: 32.7578 },
  { lat: -9.3512, lng: 32.7618 }, // Hospital Jn
  { lat: -9.3455, lng: 32.7636 },
  { lat: -9.3414, lng: 32.7648 }, // Bus Station / Market
  { lat: -9.3388, lng: 32.7684 }, // Police
  { lat: -9.3335, lng: 32.7695 },
  { lat: -9.3278, lng: 32.7715 }, // ZRA Border Post
  { lat: -9.3212, lng: 32.7758 }, // Tunduma Border Gate
  { lat: -9.3132, lng: 32.7810 }, // Tunduma Town
  { lat: -9.302, lng: 32.7895 },
];

const ARTERIAL_ROADS: Array<{ name: string; path: LatLngLiteral[] }> = [
  {
    name: 'Katozi Rd',
    path: [
      { lat: -9.3512, lng: 32.7618 },
      { lat: -9.3532, lng: 32.7595 },
      { lat: -9.3545, lng: 32.7582 },
      { lat: -9.3568, lng: 32.7505 },
      { lat: -9.3595, lng: 32.742 },
    ],
  },
  {
    name: 'Ntindi – Mwenzo Rd',
    path: [
      { lat: -9.3422, lng: 32.7662 },
      { lat: -9.3435, lng: 32.7715 },
      { lat: -9.3442, lng: 32.7748 },
      { lat: -9.3492, lng: 32.7815 },
      { lat: -9.3430, lng: 32.7875 },
      { lat: -9.3365, lng: 32.7895 },
      { lat: -9.3315, lng: 32.7965 },
    ],
  },
  {
    name: 'TAZARA Station Rd',
    path: [
      { lat: -9.3414, lng: 32.7648 },
      { lat: -9.3396, lng: 32.7614 },
      { lat: -9.3376, lng: 32.7584 },
      { lat: -9.3360, lng: 32.7520 },
    ],
  },
  {
    name: 'Truck Park Bypass',
    path: [
      { lat: -9.3376, lng: 32.7584 },
      { lat: -9.3335, lng: 32.7640 },
      { lat: -9.3292, lng: 32.7706 },
    ],
  },
  {
    name: 'Waitwika Rd',
    path: [
      { lat: -9.3512, lng: 32.7618 },
      { lat: -9.3555, lng: 32.7685 },
      { lat: -9.3610, lng: 32.7755 },
      { lat: -9.3675, lng: 32.7840 },
    ],
  },
  {
    name: 'Ikawa Link Rd',
    path: [
      { lat: -9.3658, lng: 32.7536 },
      { lat: -9.3702, lng: 32.7588 },
      { lat: -9.3735, lng: 32.7640 },
      { lat: -9.3785, lng: 32.7710 },
    ],
  },
  {
    name: 'Tunduma Market Ave',
    path: [
      { lat: -9.3212, lng: 32.7758 },
      { lat: -9.3182, lng: 32.7845 },
      { lat: -9.3120, lng: 32.7895 },
    ],
  },
];

const LOCAL_STREETS: LatLngLiteral[][] = [
  // Nakonde Central & Market Grid
  [{ lat: -9.3448, lng: 32.7628 }, { lat: -9.3448, lng: 32.7720 }],
  [{ lat: -9.3426, lng: 32.7634 }, { lat: -9.3426, lng: 32.7735 }],
  [{ lat: -9.3404, lng: 32.7638 }, { lat: -9.3404, lng: 32.7732 }],
  [{ lat: -9.3380, lng: 32.7652 }, { lat: -9.3380, lng: 32.7745 }],
  [{ lat: -9.3472, lng: 32.7655 }, { lat: -9.3375, lng: 32.7672 }],
  [{ lat: -9.3475, lng: 32.7695 }, { lat: -9.3382, lng: 32.7706 }],
  [{ lat: -9.3468, lng: 32.7730 }, { lat: -9.3390, lng: 32.7740 }],
  // Old Nakonde Compound streets
  [{ lat: -9.3490, lng: 32.7580 }, { lat: -9.3440, lng: 32.7602 }],
  [{ lat: -9.3470, lng: 32.7570 }, { lat: -9.3460, lng: 32.7640 }],
  // New Town residential grid
  [{ lat: -9.3465, lng: 32.7740 }, { lat: -9.3465, lng: 32.7810 }],
  [{ lat: -9.3425, lng: 32.7742 }, { lat: -9.3425, lng: 32.7805 }],
  [{ lat: -9.3488, lng: 32.7768 }, { lat: -9.3418, lng: 32.7775 }],
  // Border Commercial lanes
  [{ lat: -9.3315, lng: 32.7662 }, { lat: -9.3315, lng: 32.7742 }],
  [{ lat: -9.3270, lng: 32.7678 }, { lat: -9.3270, lng: 32.7755 }],
  // Katozi & Ntindi lanes
  [{ lat: -9.3572, lng: 32.7565 }, { lat: -9.3522, lng: 32.7572 }],
  [{ lat: -9.3515, lng: 32.7795 }, { lat: -9.3472, lng: 32.7835 }],
];

const TAZARA_RAILWAY: LatLngLiteral[] = [
  { lat: -9.356, lng: 32.735 },
  { lat: -9.347, lng: 32.747 },
  { lat: -9.3376, lng: 32.7584 },
  { lat: -9.331, lng: 32.7665 },
  { lat: -9.3235, lng: 32.7740 },
  { lat: -9.315, lng: 32.7845 },
  { lat: -9.306, lng: 32.796 },
];

const ZAMBIA_TANZANIA_BORDER: LatLngLiteral[] = [
  { lat: -9.316, lng: 32.735 },
  { lat: -9.319, lng: 32.752 },
  { lat: -9.322, lng: 32.766 },
  { lat: -9.3245, lng: 32.7742 },
  { lat: -9.3285, lng: 32.786 },
  { lat: -9.334, lng: 32.802 },
];

const PARK_POLYGONS: Array<{ name: string; points: LatLngLiteral[] }> = [
  {
    name: 'Nakonde Forest Reserve',
    points: [
      { lat: -9.334, lng: 32.744 },
      { lat: -9.327, lng: 32.754 },
      { lat: -9.333, lng: 32.760 },
      { lat: -9.341, lng: 32.752 },
    ],
  },
  {
    name: 'Katozi Green Belt',
    points: [
      { lat: -9.358, lng: 32.744 },
      { lat: -9.354, lng: 32.753 },
      { lat: -9.363, lng: 32.752 },
      { lat: -9.366, lng: 32.743 },
    ],
  },
  {
    name: 'Mwenzo Valley Park',
    points: [
      { lat: -9.339, lng: 32.780 },
      { lat: -9.334, lng: 32.788 },
      { lat: -9.343, lng: 32.794 },
      { lat: -9.348, lng: 32.786 },
    ],
  },
  {
    name: 'Hospital Grounds',
    points: [
      { lat: -9.3495, lng: 32.7595 },
      { lat: -9.3495, lng: 32.7634 },
      { lat: -9.3532, lng: 32.7634 },
      { lat: -9.3532, lng: 32.7595 },
    ],
  },
  {
    name: 'Tunduma Hills',
    points: [
      { lat: -9.314, lng: 32.760 },
      { lat: -9.307, lng: 32.772 },
      { lat: -9.315, lng: 32.775 },
      { lat: -9.319, lng: 32.764 },
    ],
  },
];

const WATERWAYS: Array<{ name: string; path: LatLngLiteral[] }> = [
  {
    name: 'Nakonde Stream',
    path: [
      { lat: -9.330, lng: 32.748 },
      { lat: -9.338, lng: 32.755 },
      { lat: -9.347, lng: 32.759 },
      { lat: -9.357, lng: 32.765 },
      { lat: -9.368, lng: 32.773 },
      { lat: -9.378, lng: 32.782 },
    ],
  },
  {
    name: 'Ntindi Stream',
    path: [
      { lat: -9.334, lng: 32.796 },
      { lat: -9.343, lng: 32.788 },
      { lat: -9.352, lng: 32.782 },
      { lat: -9.362, lng: 32.778 },
    ],
  },
];

const URBAN_BLOCKS: Array<{ lat: number; lng: number; dLat: number; dLng: number; height: number }> = [
  // Market & Town Center commercial 3D blocks
  { lat: -9.3422, lng: 32.7662, dLat: 0.0014, dLng: 0.0018, height: 8 },
  { lat: -9.3414, lng: 32.7648, dLat: 0.0012, dLng: 0.0015, height: 7 },
  { lat: -9.3435, lng: 32.7685, dLat: 0.0011, dLng: 0.0016, height: 6 },
  { lat: -9.3408, lng: 32.7676, dLat: 0.0011, dLng: 0.0014, height: 7 },
  { lat: -9.3442, lng: 32.7660, dLat: 0.0010, dLng: 0.0015, height: 5 },
  { lat: -9.3388, lng: 32.7684, dLat: 0.0013, dLng: 0.0017, height: 8 },
  { lat: -9.3428, lng: 32.7706, dLat: 0.0010, dLng: 0.0013, height: 5 },
  { lat: -9.3396, lng: 32.7712, dLat: 0.0011, dLng: 0.0015, height: 6 },
  { lat: -9.3458, lng: 32.7688, dLat: 0.0010, dLng: 0.0014, height: 5 },
  // Border Post, ZRA & Customs Yard structures
  { lat: -9.3278, lng: 32.7715, dLat: 0.0018, dLng: 0.0024, height: 10 },
  { lat: -9.3292, lng: 32.7702, dLat: 0.0012, dLng: 0.0016, height: 7 },
  { lat: -9.3335, lng: 32.7640, dLat: 0.0018, dLng: 0.0026, height: 6 },
  { lat: -9.3264, lng: 32.7736, dLat: 0.0012, dLng: 0.0018, height: 8 },
  // Hospital, TAZARA & Civic Blocks
  { lat: -9.3512, lng: 32.7618, dLat: 0.0016, dLng: 0.0020, height: 9 },
  { lat: -9.3376, lng: 32.7584, dLat: 0.0012, dLng: 0.0022, height: 7 },
  { lat: -9.3472, lng: 32.7608, dLat: 0.0011, dLng: 0.0015, height: 5 },
  // Tunduma side commercial blocks
  { lat: -9.3208, lng: 32.7764, dLat: 0.0016, dLng: 0.0022, height: 9 },
  { lat: -9.3140, lng: 32.7812, dLat: 0.0020, dLng: 0.0026, height: 10 },
  { lat: -9.3175, lng: 32.7848, dLat: 0.0013, dLng: 0.0017, height: 6 },
  // New Town, Katozi, Ntindi & Wulondo blocks
  { lat: -9.3442, lng: 32.7748, dLat: 0.0012, dLng: 0.0016, height: 5 },
  { lat: -9.3468, lng: 32.7775, dLat: 0.0011, dLng: 0.0015, height: 5 },
  { lat: -9.3545, lng: 32.7582, dLat: 0.0012, dLng: 0.0016, height: 6 },
  { lat: -9.3492, lng: 32.7815, dLat: 0.0012, dLng: 0.0016, height: 5 },
  { lat: -9.3658, lng: 32.7536, dLat: 0.0011, dLng: 0.0016, height: 6 },
];

const MAJOR_JUNCTIONS: Array<{ id: string; lat: number; lng: number }> = [
  { id: 'jn-market', lat: -9.3414, lng: 32.7648 },
  { id: 'jn-hospital', lat: -9.3512, lng: 32.7618 },
  { id: 'jn-border', lat: -9.3278, lng: 32.7715 },
  { id: 'jn-wulondo', lat: -9.3658, lng: 32.7536 },
];

const AREA_LABELS: Array<{ name: string; lat: number; lng: number; minZoom: number; size?: 'lg' | 'md' | 'sm' }> = [
  { name: 'NAKONDE', lat: -9.3438, lng: 32.7676, minZoom: 11, size: 'lg' },
  { name: 'TUNDUMA', lat: -9.3145, lng: 32.7825, minZoom: 11, size: 'lg' },
  { name: 'KATOZI', lat: -9.3555, lng: 32.7562, minZoom: 12.5, size: 'md' },
  { name: 'NTINDI', lat: -9.3502, lng: 32.7822, minZoom: 12.5, size: 'md' },
  { name: 'WULONDO', lat: -9.3668, lng: 32.7525, minZoom: 12.5, size: 'md' },
  { name: 'MWENZO', lat: -9.3360, lng: 32.7905, minZoom: 12.5, size: 'md' },
  { name: 'IKAWA', lat: -9.3745, lng: 32.7645, minZoom: 12.5, size: 'md' },
  { name: 'WAITWIKA', lat: -9.3620, lng: 32.7760, minZoom: 13, size: 'sm' },
  { name: 'NEW TOWN', lat: -9.3446, lng: 32.7768, minZoom: 13.8, size: 'sm' },
  { name: 'OLD NAKONDE', lat: -9.3468, lng: 32.7605, minZoom: 13.8, size: 'sm' },
  { name: 'BORDER ZONE', lat: -9.3272, lng: 32.7745, minZoom: 13.5, size: 'sm' },
];

// Web Mercator projection helpers
function latLngToWorld(lat: number, lng: number, zoom: number): { x: number; y: number } {
  const scale = 256 * Math.pow(2, zoom);
  const clampedLat = Math.max(-85, Math.min(85, lat));
  const sinLat = Math.sin((clampedLat * Math.PI) / 180);
  const x = ((lng + 180) / 360) * scale;
  const y = (0.5 - Math.log((1 + sinLat) / (1 - sinLat)) / (4 * Math.PI)) * scale;
  return { x, y };
}

function worldToLatLng(x: number, y: number, zoom: number): LatLngLiteral {
  const scale = 256 * Math.pow(2, zoom);
  const lng = (x / scale) * 360 - 180;
  const n = Math.PI - (2 * Math.PI * y) / scale;
  const lat = (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
  return { lat, lng };
}

function buildRoadSnappedRoute(
  origin: LatLngLiteral,
  destination: LatLngLiteral
): { points: LatLngLiteral[]; distanceKm: number; durationMins: number; steps: RouteStep[] } {
  const directDist = haversineKm(origin, destination);
  // Find nearest node on Great North Road T2 for both origin and destination if within 12 km of Nakonde
  const findNearestT2Idx = (pt: LatLngLiteral) => {
    let bestIdx = 0;
    let bestD = Infinity;
    GREAT_NORTH_ROAD_T2.forEach((node, idx) => {
      const d = haversineKm(pt, node);
      if (d < bestD) {
        bestD = d;
        bestIdx = idx;
      }
    });
    return { idx: bestIdx, dist: bestD };
  };

  const nearO = findNearestT2Idx(origin);
  const nearD = findNearestT2Idx(destination);
  const points: LatLngLiteral[] = [origin];
  const steps: RouteStep[] = [];

  const usesT2 = directDist > 0.7 && nearO.dist < 8 && nearD.dist < 8 && nearO.idx !== nearD.idx;

  if (usesT2) {
    const startNode = GREAT_NORTH_ROAD_T2[nearO.idx];
    if (nearO.dist > 0.15) {
      points.push(startNode);
      steps.push({
        instruction: 'Head toward Great North Road (T2) via local connector',
        distanceText: `${Math.max(0.2, nearO.dist).toFixed(1)} km`,
        distanceMeters: Math.round(nearO.dist * 1000),
        startLat: origin.lat,
        startLng: origin.lng,
        endLat: startNode.lat,
        endLng: startNode.lng,
      });
    }

    const stepDir = nearD.idx > nearO.idx ? 1 : -1;
    let t2SegmentDist = 0;
    for (let i = nearO.idx + stepDir; stepDir > 0 ? i <= nearD.idx : i >= nearD.idx; i += stepDir) {
      const prev = points[points.length - 1];
      const curr = GREAT_NORTH_ROAD_T2[i];
      t2SegmentDist += haversineKm(prev, curr);
      points.push(curr);
    }

    const headingDir = stepDir > 0 ? 'north toward Border Post / Tunduma' : 'south along Nakonde Town / Wulondo';
    steps.push({
      instruction: `Continue ${headingDir} on Great North Road (T2)`,
      distanceText: `${Math.max(0.2, t2SegmentDist).toFixed(1)} km`,
      distanceMeters: Math.round(t2SegmentDist * 1000),
      startLat: GREAT_NORTH_ROAD_T2[nearO.idx].lat,
      startLng: GREAT_NORTH_ROAD_T2[nearO.idx].lng,
      endLat: GREAT_NORTH_ROAD_T2[nearD.idx].lat,
      endLng: GREAT_NORTH_ROAD_T2[nearD.idx].lng,
    });

    if (nearD.dist > 0.12) {
      steps.push({
        instruction: 'Turn off Great North Road (T2) and continue to your destination',
        distanceText: `${Math.max(0.1, nearD.dist).toFixed(1)} km`,
        distanceMeters: Math.round(nearD.dist * 1000),
        startLat: GREAT_NORTH_ROAD_T2[nearD.idx].lat,
        startLng: GREAT_NORTH_ROAD_T2[nearD.idx].lng,
        endLat: destination.lat,
        endLng: destination.lng,
      });
    }
    points.push(destination);
  } else {
    // Smooth two-leg street turn (realistic urban block route)
    const mid: LatLngLiteral = {
      lat: origin.lat + (destination.lat - origin.lat) * 0.55,
      lng: origin.lng + (destination.lng - origin.lng) * 0.38,
    };
    points.push(mid, destination);
    steps.push({
      instruction: 'Follow Nakonde town road toward destination',
      distanceText: `${Math.max(0.2, directDist).toFixed(1)} km`,
      distanceMeters: Math.round(directDist * 1000),
      startLat: origin.lat,
      startLng: origin.lng,
      endLat: destination.lat,
      endLng: destination.lng,
    });
  }

  let totalDist = 0;
  for (let i = 1; i < points.length; i++) {
    totalDist += haversineKm(points[i - 1], points[i]);
  }
  const distanceKm = Number(Math.max(0.3, totalDist).toFixed(2));
  const durationMins = Math.max(2, Math.round(distanceKm * 3.2));

  return { points, distanceKm, durationMins, steps };
}

function getScaleBarMetrics(lat: number, zoom: number): { widthPx: number; label: string } {
  const metersPerPx = (156543.03392 * Math.cos((lat * Math.PI) / 180)) / Math.pow(2, zoom);
  const targetMeters = metersPerPx * 92;
  const steps = [50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000];
  let chosen = steps[0];
  for (const s of steps) {
    if (s <= targetMeters * 1.35) chosen = s;
  }
  const widthPx = Math.max(42, Math.min(110, Math.round(chosen / metersPerPx)));
  const label = chosen >= 1000 ? `${chosen / 1000} km` : `${chosen} m`;
  return { widthPx, label };
}

export function NakondeMap({
  userLocation,
  currentLocationLabel,
  gpsAccuracyMeters = null,
  gpsStatus,
  followPhoneGps = false,
  onRequestPhoneGps,
  pickup,
  dropoff,
  routeOrigin,
  routeDestination,
  isTripStarted = false,
  onlineDrivers,
  assignedDriver,
  showAllLandmarks = true,
  showDriverNamesOnMap = false,
  focusTarget,
  onMapClickSelect,
  onLandmarkSelect,
  onRouteComputed,
}: NakondeMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [size, setSize] = useState({ width: 900, height: 520 });
  const [center, setCenter] = useState<LatLngLiteral>(NAKONDE_CENTER);
  const [zoom, setZoom] = useState<number>(14.6);
  const [themeMode, setThemeMode] = useState<MapThemeMode>('classic');
  const [show3DBuildings, setShow3DBuildings] = useState<boolean>(true);
  const [showLayerPicker, setShowLayerPicker] = useState(false);
  const [selectedPlace, setSelectedPlace] = useState<NakondePlace | null>(null);
  const [followEnabled, setFollowEnabled] = useState(followPhoneGps);

  const dragRef = useRef<{
    active: boolean;
    pointerId: number;
    startX: number;
    startY: number;
    startWorldX: number;
    startWorldY: number;
    moved: boolean;
  } | null>(null);

  const onRouteRef = useRef(onRouteComputed);
  onRouteRef.current = onRouteComputed;

  useEffect(() => {
    setFollowEnabled(followPhoneGps);
  }, [followPhoneGps]);

  // Measure viewport cleanly with ResizeObserver
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setSize({ width: rect.width, height: rect.height });
      }
    };
    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const effectiveOrigin = routeOrigin ?? (pickup ? { lat: pickup.lat, lng: pickup.lng } : null);
  const effectiveDestination =
    routeDestination ?? (dropoff ? { lat: dropoff.lat, lng: dropoff.lng } : null);

  const originKey = effectiveOrigin
    ? `${effectiveOrigin.lat.toFixed(5)},${effectiveOrigin.lng.toFixed(5)}`
    : '';
  const destKey = effectiveDestination
    ? `${effectiveDestination.lat.toFixed(5)},${effectiveDestination.lng.toFixed(5)}`
    : '';

  const computedRoute = useMemo(() => {
    if (!effectiveOrigin || !effectiveDestination) return null;
    return buildRoadSnappedRoute(effectiveOrigin, effectiveDestination);
  }, [originKey, destKey]);

  // Emit route metrics to parent whenever origin/destination changes
  useEffect(() => {
    if (!computedRoute) return;
    onRouteRef.current?.({
      distanceKm: computedRoute.distanceKm,
      durationMins: computedRoute.durationMins,
      steps: computedRoute.steps,
      source: 'direct_estimate',
    });
  }, [computedRoute]);

  // Auto-fit route nicely when both origin & destination exist
  useEffect(() => {
    if (!effectiveOrigin || !effectiveDestination) return;
    const midLat = (effectiveOrigin.lat + effectiveDestination.lat) / 2;
    const midLng = (effectiveOrigin.lng + effectiveDestination.lng) / 2;
    const spanKm = Math.max(0.5, haversineKm(effectiveOrigin, effectiveDestination));
    const targetZoom =
      spanKm > 12 ? 12.2 : spanKm > 6 ? 13.0 : spanKm > 3 ? 13.8 : spanKm > 1.4 ? 14.6 : 15.4;
    setCenter({ lat: midLat, lng: midLng });
    setZoom(targetZoom);
  }, [originKey, destKey]);

  // Pan smoothly to focusTarget or followed userLocation
  const focusLat = followEnabled && userLocation ? userLocation.lat : focusTarget?.lat ?? null;
  const focusLng = followEnabled && userLocation ? userLocation.lng : focusTarget?.lng ?? null;

  useEffect(() => {
    if (focusLat === null || focusLng === null) return;
    // Skip overriding route fit when both origin & dest just framed
    if (effectiveOrigin && effectiveDestination && !followEnabled) return;
    setCenter({ lat: focusLat, lng: focusLng });
  }, [focusLat, focusLng, followEnabled, effectiveOrigin, effectiveDestination]);

  const centerWorld = useMemo(
    () => latLngToWorld(center.lat, center.lng, zoom),
    [center.lat, center.lng, zoom]
  );

  const projectToPx = useCallback(
    (lat: number, lng: number): { x: number; y: number } => {
      const pt = latLngToWorld(lat, lng, zoom);
      return {
        x: size.width / 2 + (pt.x - centerWorld.x),
        y: size.height / 2 + (pt.y - centerWorld.y),
      };
    },
    [zoom, size.width, size.height, centerWorld.x, centerWorld.y]
  );

  const pxToLatLng = useCallback(
    (px: number, py: number): LatLngLiteral => {
      const wx = centerWorld.x + (px - size.width / 2);
      const wy = centerWorld.y + (py - size.height / 2);
      return worldToLatLng(wx, wy, zoom);
    },
    [centerWorld.x, centerWorld.y, size.width, size.height, zoom]
  );

  const toPolylinePoints = useCallback(
    (coords: LatLngLiteral[]) =>
      coords
        .map((c) => {
          const p = projectToPx(c.lat, c.lng);
          return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
        })
        .join(' '),
    [projectToPx]
  );

  const handlePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      active: true,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      startWorldX: centerWorld.x,
      startWorldY: centerWorld.y,
      moved: false,
    };
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || !drag.active) return;
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    if (!drag.moved && Math.hypot(dx, dy) > 6) {
      drag.moved = true;
      setFollowEnabled(false);
    }
    if (drag.moved) {
      const nextCenter = worldToLatLng(drag.startWorldX - dx, drag.startWorldY - dy, zoom);
      setCenter(nextCenter);
    }
  };

  const handlePointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    dragRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    if (!drag || drag.moved) return;

    setSelectedPlace(null);
    setShowLayerPicker(false);
    if (!onMapClickSelect) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const clickX = e.clientX - rect.left;
    const clickY = e.clientY - rect.top;
    const coords = pxToLatLng(clickX, clickY);
    onMapClickSelect(coords);
  };

  const handleWheel = (e: ReactWheelEvent<HTMLDivElement>) => {
    const delta = e.deltaY < 0 ? 0.55 : -0.55;
    setZoom((prev) => Math.max(11.5, Math.min(18.0, Number((prev + delta).toFixed(2)))));
  };

  const handleRecenter = () => {
    onRequestPhoneGps?.();
    if (userLocation) {
      setFollowEnabled(true);
      setCenter({ ...userLocation });
      setZoom((prev) => Math.max(prev, 15.2));
    } else {
      setCenter({ ...NAKONDE_CENTER });
      setZoom(14.6);
    }
  };

  const handleResetNakonde = () => {
    setFollowEnabled(false);
    setCenter({ ...NAKONDE_CENTER });
    setZoom(14.6);
  };

  const palette = MAP_THEMES[themeMode];
  const scaleBar = getScaleBarMetrics(center.lat, zoom);
  const zoomScale = Math.pow(2, zoom - 14.5);
  const highwayWidth = Math.max(5.5, Math.min(18, 9.5 * zoomScale));
  const arterialWidth = Math.max(3.5, Math.min(13, 6.2 * zoomScale));
  const streetWidth = Math.max(1.8, Math.min(8, 3.2 * zoomScale));

  // Declutter visible landmarks based on zoom & screen spacing (shows small markings as you zoom in!)
  const visibleLandmarks = useMemo(() => {
    if (!showAllLandmarks) return [];
    const minSpacingPx = zoom >= 15.5 ? 58 : zoom >= 14.3 ? 86 : 118;
    const placed: Array<{ place: NakondePlace; x: number; y: number }> = [];
    for (const place of NAKONDE_PLACES) {
      if (dropoff?.name === place.name || pickup?.name === place.name) continue;
      const p = projectToPx(place.lat, place.lng);
      if (p.x < -30 || p.x > size.width + 30 || p.y < -30 || p.y > size.height + 30) continue;
      const collides = placed.some(
        (other) => Math.abs(other.x - p.x) < minSpacingPx && Math.abs(other.y - p.y) < 28
      );
      if (!collides) {
        placed.push({ place, x: p.x, y: p.y });
      }
    }
    return placed;
  }, [showAllLandmarks, zoom, dropoff?.name, pickup?.name, projectToPx, size.width, size.height]);

  // Compute directional chevron points along active route
  const routeMidpointPx = useMemo(() => {
    if (!computedRoute || computedRoute.points.length < 2) return null;
    const midIdx = Math.floor(computedRoute.points.length / 2);
    const a = projectToPx(computedRoute.points[midIdx - 1].lat, computedRoute.points[midIdx - 1].lng);
    const b = projectToPx(computedRoute.points[midIdx].lat, computedRoute.points[midIdx].lng);
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  }, [computedRoute, projectToPx]);

  const routeColorFill = isTripStarted ? '#34A853' : '#4285F4';
  const routeColorCasing = isTripStarted ? '#137333' : '#174EA6';

  // T2 Highway shield positions
  const t2Shields = useMemo(
    () => [
      { id: 't2-south', ...projectToPx(-9.361, 32.756) },
      { id: 't2-north', ...projectToPx(-9.332, 32.770) },
    ],
    [projectToPx]
  );

  // Railway crosstie ticks
  const railTies = useMemo(() => {
    const pts = TAZARA_RAILWAY.map((c) => projectToPx(c.lat, c.lng));
    const ties: Array<{ x1: number; y1: number; x2: number; y2: number }> = [];
    for (let i = 1; i < pts.length; i++) {
      const dx = pts[i].x - pts[i - 1].x;
      const dy = pts[i].y - pts[i - 1].y;
      const len = Math.hypot(dx, dy);
      if (len < 12) continue;
      const ux = -dy / len;
      const uy = dx / len;
      const step = 14;
      for (let d = 7; d < len - 4; d += step) {
        const cx = pts[i - 1].x + (dx * d) / len;
        const cy = pts[i - 1].y + (dy * d) / len;
        ties.push({ x1: cx - ux * 3.5, y1: cy - uy * 3.5, x2: cx + ux * 3.5, y2: cy + uy * 3.5 });
      }
    }
    return ties;
  }, [projectToPx]);

  return (
    <div
      ref={containerRef}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onWheel={handleWheel}
      style={{ backgroundColor: palette.land }}
      className="relative w-full h-full min-h-[380px] overflow-hidden select-none cursor-grab active:cursor-grabbing touch-none"
    >
      {/* Classic Cartographic Vector Base Layer */}
      <svg
        width={size.width}
        height={size.height}
        viewBox={`0 0 ${size.width} ${size.height}`}
        className="absolute inset-0 pointer-events-none"
      >
        <defs>
          <marker
            id="classicRouteArrow"
            viewBox="0 0 10 10"
            refX="5"
            refY="5"
            markerWidth="4.2"
            markerHeight="4.2"
            orient="auto"
          >
            <path d="M 1 2 L 8 5 L 1 8 z" fill="#FFFFFF" />
          </marker>
        </defs>

        {/* Subtle Urban Commercial Tint around Nakonde Core */}
        {(() => {
          const core = projectToPx(-9.3418, 32.7675);
          const rx = 145 * zoomScale;
          const ry = 120 * zoomScale;
          return (
            <ellipse
              cx={core.x}
              cy={core.y}
              rx={rx}
              ry={ry}
              fill={palette.urbanZone}
              opacity={0.75}
            />
          );
        })()}

        {/* Terrain Topographic Contour Curves (especially vivid in Terrain mode) */}
        {(() => {
          const ridge1 = projectToPx(-9.354, 32.748);
          const ridge2 = projectToPx(-9.336, 32.789);
          return (
            <g fill="none" stroke={palette.contourLine} strokeWidth={themeMode === 'terrain' ? 1.4 : 0.9}>
              <ellipse cx={ridge1.x} cy={ridge1.y} rx={120 * zoomScale} ry={75 * zoomScale} />
              <ellipse cx={ridge1.x} cy={ridge1.y} rx={175 * zoomScale} ry={115 * zoomScale} />
              <ellipse cx={ridge2.x} cy={ridge2.y} rx={110 * zoomScale} ry={78 * zoomScale} />
              <ellipse cx={ridge2.x} cy={ridge2.y} rx={165 * zoomScale} ry={122 * zoomScale} />
            </g>
          );
        })()}

        {/* Parks, Reserves & Green Spaces */}
        {PARK_POLYGONS.map((park) => (
          <polygon
            key={park.name}
            points={toPolylinePoints(park.points)}
            fill={palette.park}
            stroke={palette.parkStroke}
            strokeWidth={1}
            strokeLinejoin="round"
          />
        ))}

        {/* Waterways & Streams */}
        {WATERWAYS.map((w) => (
          <g key={w.name}>
            <polyline
              points={toPolylinePoints(w.path)}
              fill="none"
              stroke={palette.waterStroke}
              strokeWidth={Math.max(4, 6.5 * zoomScale)}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <polyline
              points={toPolylinePoints(w.path)}
              fill="none"
              stroke={palette.water}
              strokeWidth={Math.max(2.6, 4.6 * zoomScale)}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </g>
        ))}

        {/* Urban 3D-Extruded Building Footprints */}
        {zoom >= 12.9 &&
          URBAN_BLOCKS.map((blk, i) => {
            const nw = projectToPx(blk.lat + blk.dLat / 2, blk.lng - blk.dLng / 2);
            const se = projectToPx(blk.lat - blk.dLat / 2, blk.lng + blk.dLng / 2);
            const w = Math.max(5, se.x - nw.x);
            const h = Math.max(5, se.y - nw.y);
            if (!show3DBuildings) {
              return (
                <rect
                  key={`blk-${i}`}
                  x={nw.x}
                  y={nw.y}
                  width={w}
                  height={h}
                  rx={1.5}
                  fill={palette.building}
                  stroke={palette.buildingStroke}
                  strokeWidth={0.8}
                />
              );
            }
            const ext = Math.max(2, Math.min(11, blk.height * 0.52 * Math.min(1.8, zoomScale)));
            const rx = nw.x;
            const ry = nw.y;
            const tx = rx - ext * 0.65;
            const ty = ry - ext;
            return (
              <g key={`blk-${i}`}>
                {/* Ground Cast Shadow */}
                <rect
                  x={rx + ext * 0.35}
                  y={ry + ext * 0.3}
                  width={w}
                  height={h}
                  rx={1.5}
                  fill={palette.buildingShadow}
                />
                {/* Base Footprint */}
                <rect
                  x={rx}
                  y={ry}
                  width={w}
                  height={h}
                  fill={palette.building}
                  stroke={palette.buildingStroke}
                  strokeWidth={0.6}
                />
                {/* Right Shaded Extrusion Wall */}
                <polygon
                  points={`${tx + w},${ty} ${rx + w},${ry} ${rx + w},${ry + h} ${tx + w},${ty + h}`}
                  fill={palette.buildingSide}
                  stroke={palette.buildingStroke}
                  strokeWidth={0.6}
                  strokeLinejoin="round"
                />
                {/* South Shaded Extrusion Wall */}
                <polygon
                  points={`${tx},${ty + h} ${tx + w},${ty + h} ${rx + w},${ry + h} ${rx},${ry + h}`}
                  fill={palette.building}
                  stroke={palette.buildingStroke}
                  strokeWidth={0.6}
                  strokeLinejoin="round"
                />
                {/* Elevated 3D Rooftop Face */}
                <rect
                  x={tx}
                  y={ty}
                  width={w}
                  height={h}
                  rx={1.2}
                  fill={palette.buildingTop}
                  stroke={palette.buildingStroke}
                  strokeWidth={0.85}
                />
              </g>
            );
          })}

        {/* Local Streets — Casing then White Fill */}
        {zoom >= 13.1 && (
          <g fill="none" strokeLinecap="round" strokeLinejoin="round">
            {LOCAL_STREETS.map((st, idx) => (
              <polyline
                key={`sc-${idx}`}
                points={toPolylinePoints(st)}
                stroke={palette.streetCasing}
                strokeWidth={streetWidth + 1.8}
              />
            ))}
            {LOCAL_STREETS.map((st, idx) => (
              <polyline
                key={`sf-${idx}`}
                points={toPolylinePoints(st)}
                stroke={palette.streetFill}
                strokeWidth={streetWidth}
              />
            ))}
          </g>
        )}

        {/* Primary Arterial Roads — Casing then Classic Pale-Yellow Fill */}
        <g fill="none" strokeLinecap="round" strokeLinejoin="round">
          {ARTERIAL_ROADS.map((rd) => (
            <polyline
              key={`ac-${rd.name}`}
              points={toPolylinePoints(rd.path)}
              stroke={palette.arterialCasing}
              strokeWidth={arterialWidth + 2.2}
            />
          ))}
          {ARTERIAL_ROADS.map((rd) => (
            <polyline
              key={`af-${rd.name}`}
              points={toPolylinePoints(rd.path)}
              stroke={palette.arterialFill}
              strokeWidth={arterialWidth}
            />
          ))}
        </g>

        {/* Great North Road (T2 National Highway) — Warm Orange Casing + Golden Fill */}
        <g fill="none" strokeLinecap="round" strokeLinejoin="round">
          <polyline
            points={toPolylinePoints(GREAT_NORTH_ROAD_T2)}
            stroke={palette.highwayCasing}
            strokeWidth={highwayWidth + 2.8}
          />
          <polyline
            points={toPolylinePoints(GREAT_NORTH_ROAD_T2)}
            stroke={palette.highwayFill}
            strokeWidth={highwayWidth}
          />
          {/* Classic Highway Junction Rings */}
          {zoom >= 13.5 &&
            MAJOR_JUNCTIONS.map((jn) => {
              const p = projectToPx(jn.lat, jn.lng);
              const r = Math.max(4.5, Math.min(9.5, 5.5 * zoomScale));
              return (
                <g key={jn.id}>
                  <circle
                    cx={p.x}
                    cy={p.y}
                    r={r + 1.5}
                    fill={palette.highwayFill}
                    stroke={palette.highwayCasing}
                    strokeWidth={1.6}
                  />
                  <circle cx={p.x} cy={p.y} r={Math.max(2, r * 0.42)} fill={palette.park} />
                </g>
              );
            })}
        </g>

        {/* TAZARA Railway Line with Classic Crossties */}
        <g>
          <polyline
            points={toPolylinePoints(TAZARA_RAILWAY)}
            fill="none"
            stroke={palette.railLine}
            strokeWidth={1.6}
          />
          {railTies.map((t, i) => (
            <line
              key={`tie-${i}`}
              x1={t.x1}
              y1={t.y1}
              x2={t.x2}
              y2={t.y2}
              stroke={palette.railLine}
              strokeWidth={1.1}
            />
          ))}
        </g>

        {/* Zambia–Tanzania International Border */}
        <polyline
          points={toPolylinePoints(ZAMBIA_TANZANIA_BORDER)}
          fill="none"
          stroke={palette.borderLine}
          strokeWidth={2.2}
          strokeDasharray="8 5 2 5"
          strokeLinecap="round"
        />

        {/* Country Frontier Labels */}
        {(() => {
          const tz = projectToPx(-9.3175, 32.758);
          const zm = projectToPx(-9.3275, 32.756);
          return (
            <g
              fontFamily="system-ui, -apple-system, sans-serif"
              fontSize={10}
              fontWeight={700}
              letterSpacing={2.2}
              fill={palette.countryLabel}
              stroke={palette.areaLabelHalo}
              strokeWidth={3}
              paintOrder="stroke"
            >
              <text x={tz.x} y={tz.y}>TANZANIA</text>
              <text x={zm.x} y={zm.y}>ZAMBIA</text>
            </g>
          );
        })()}

        {/* Road Name Labels with Crisp White Halo */}
        {zoom >= 13.4 &&
          ARTERIAL_ROADS.map((rd) => {
            const mid = rd.path[Math.floor(rd.path.length / 2)];
            const p = projectToPx(mid.lat, mid.lng);
            if (p.x < 10 || p.x > size.width - 10 || p.y < 10 || p.y > size.height - 10) return null;
            return (
              <text
                key={`rl-${rd.name}`}
                x={p.x}
                y={p.y - 6}
                textAnchor="middle"
                fontFamily="system-ui, -apple-system, sans-serif"
                fontSize={10}
                fontWeight={600}
                fill={palette.roadLabel}
                stroke={palette.roadLabelHalo}
                strokeWidth={3}
                paintOrder="stroke"
              >
                {rd.name}
              </text>
            );
          })}

        {/* Classic Green Highway T2 Shields */}
        {t2Shields.map((sh) => (
          <g key={sh.id} transform={`translate(${sh.x - 14}, ${sh.y - 9})`}>
            <rect
              width="28"
              height="18"
              rx="4"
              fill="#1E8E3E"
              stroke="#FFFFFF"
              strokeWidth="1.6"
            />
            <text
              x="14"
              y="12.5"
              textAnchor="middle"
              fontFamily="system-ui, -apple-system, sans-serif"
              fontSize="10"
              fontWeight="800"
              fill="#FFFFFF"
            >
              T2
            </text>
          </g>
        ))}

        {/* Neighborhood / Town Area Labels */}
        {AREA_LABELS.filter((lbl) => zoom >= lbl.minZoom).map((lbl) => {
          const p = projectToPx(lbl.lat, lbl.lng);
          if (p.x < 15 || p.x > size.width - 15 || p.y < 15 || p.y > size.height - 15) return null;
          const fontSize = lbl.size === 'lg' ? 13 : lbl.size === 'md' ? 10.5 : 9.5;
          return (
            <text
              key={lbl.name}
              x={p.x}
              y={p.y}
              textAnchor="middle"
              fontFamily="system-ui, -apple-system, sans-serif"
              fontSize={fontSize}
              fontWeight={lbl.size === 'lg' ? 800 : 700}
              letterSpacing={lbl.size === 'lg' ? 1.8 : 1.1}
              fill={palette.areaLabel}
              stroke={palette.areaLabelHalo}
              strokeWidth={3.5}
              paintOrder="stroke"
            >
              {lbl.name}
            </text>
          );
        })}

        {/* Active Navigation Route — Classic Google Maps Dark Casing + Bright Inner Line + Arrows */}
        {computedRoute && (
          <g fill="none" strokeLinecap="round" strokeLinejoin="round">
            <polyline
              points={toPolylinePoints(computedRoute.points)}
              stroke={routeColorCasing}
              strokeWidth={isTripStarted ? 10 : 8.5}
              opacity={0.95}
            />
            <polyline
              points={toPolylinePoints(computedRoute.points)}
              stroke={routeColorFill}
              strokeWidth={isTripStarted ? 6.5 : 5.5}
              markerMid="url(#classicRouteArrow)"
            />
          </g>
        )}
      </svg>

      {/* Classic Google Maps Floating Route ETA Bubble */}
      {computedRoute && routeMidpointPx && (
        <div
          style={{ left: `${routeMidpointPx.x}px`, top: `${routeMidpointPx.y - 24}px` }}
          className="absolute -translate-x-1/2 -translate-y-1/2 z-20 pointer-events-none"
        >
          <div
            className={`px-2.5 py-1 rounded-lg shadow-md border text-[11px] font-extrabold whitespace-nowrap tabular-nums flex items-center gap-1.5 ${
              isTripStarted
                ? 'bg-emerald-600 text-white border-white'
                : 'bg-white text-slate-900 border-slate-200'
            }`}
          >
            <Navigation className={`w-3 h-3 ${isTripStarted ? 'text-white' : 'text-blue-600'}`} />
            <span>{computedRoute.durationMins} min</span>
            <span className={isTripStarted ? 'text-emerald-100' : 'text-slate-400'}>·</span>
            <span className={isTripStarted ? 'text-emerald-50' : 'text-slate-600'}>
              {computedRoute.distanceKm} km
            </span>
          </div>
        </div>
      )}

      {/* Classic Google Maps POI Pins & Local Markings (Katozi, Ntindi, Wulondo, Shops, Border, etc.) */}
      {visibleLandmarks.map(({ place, x, y }) => {
        const pin = CATEGORY_PIN_STYLES[place.category] || { color: '#1A73E8', short: '•' };
        const isDark = themeMode === 'night';
        return (
          <button
            key={place.id}
            type="button"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              setSelectedPlace(place);
            }}
            style={{ left: `${x}px`, top: `${y}px` }}
            className="absolute -translate-x-1/2 -translate-y-1/2 z-10 group flex items-center gap-1 focus:outline-none"
            title={`${place.name} · ${place.category}`}
          >
            <span
              style={{ backgroundColor: pin.color }}
              className="w-4 h-4 rounded-full border-[1.5px] border-white shadow-sm flex items-center justify-center text-[8px] font-black text-white shrink-0 group-hover:scale-125 transition-transform"
            >
              {pin.short}
            </span>
            <span
              style={{
                textShadow: isDark
                  ? '0 0 3px #111827, 0 0 3px #111827'
                  : '0 0 3px #FFFFFF, 0 0 3px #FFFFFF, 0 1px 2px #FFFFFF',
              }}
              className={`text-[10.5px] font-bold whitespace-nowrap max-w-[130px] truncate ${
                isDark
                  ? 'text-slate-100 group-hover:text-sky-300'
                  : 'text-slate-800 group-hover:text-blue-700'
              }`}
            >
              {place.name}
            </span>
          </button>
        );
      })}

      {/* Classic Blue Current Location Dot with Live Phone GPS Accuracy Halo */}
      {userLocation && (() => {
        const p = projectToPx(userLocation.lat, userLocation.lng);
        const haloPx =
          typeof gpsAccuracyMeters === 'number' && gpsAccuracyMeters > 0
            ? Math.min(72, Math.max(32, Math.round(28 + gpsAccuracyMeters * 0.35)))
            : 36;
        return (
          <div
            style={{ left: `${p.x}px`, top: `${p.y}px` }}
            className="absolute -translate-x-1/2 -translate-y-1/2 z-20 flex flex-col items-center pointer-events-none"
          >
            <div className="mb-1 bg-blue-600 text-white border border-white text-[10px] font-bold px-2 py-0.5 rounded-md shadow-md whitespace-nowrap flex items-center gap-1 max-w-[220px]">
              <Navigation className="w-2.5 h-2.5 fill-white shrink-0" />
              <span className="truncate">
                {currentLocationLabel || 'Current Location'}
                {typeof gpsAccuracyMeters === 'number' && gpsAccuracyMeters > 0
                  ? ` · ±${gpsAccuracyMeters}m`
                  : ''}
              </span>
            </div>
            <div
              style={{ width: `${haloPx}px`, height: `${haloPx}px` }}
              className="relative flex items-center justify-center"
            >
              <span className="absolute inset-0 rounded-full bg-blue-500/20 border border-blue-500/45" />
              <span className="relative w-4 h-4 rounded-full bg-[#4285F4] border-[2.5px] border-white shadow-md" />
            </div>
          </div>
        );
      })()}

      {/* Classic Teardrop Pickup Pin — BLUE (A) */}
      {pickup && (() => {
        const p = projectToPx(pickup.lat, pickup.lng);
        return (
          <div
            style={{ left: `${p.x}px`, top: `${p.y}px` }}
            className="absolute -translate-x-1/2 -translate-y-full z-30 flex flex-col items-center pointer-events-none"
          >
            <div className="mb-1 bg-[#1A73E8] text-white border border-white text-[11px] font-bold px-2.5 py-0.5 rounded-md shadow-md whitespace-nowrap max-w-[190px] truncate">
              A · {pickup.name}
            </div>
            <svg width="26" height="34" viewBox="0 0 26 34" className="drop-shadow-md">
              <path
                d="M13 1C6.37 1 1 6.37 1 13c0 8.8 12 20 12 20s12-11.2 12-20C25 6.37 19.63 1 13 1z"
                fill="#1A73E8"
                stroke="#FFFFFF"
                strokeWidth="2"
              />
              <circle cx="13" cy="13" r="5" fill="#FFFFFF" />
            </svg>
          </div>
        );
      })()}

      {/* Classic Teardrop Destination Pin — GREEN (B) */}
      {dropoff && (() => {
        const p = projectToPx(dropoff.lat, dropoff.lng);
        return (
          <div
            style={{ left: `${p.x}px`, top: `${p.y}px` }}
            className="absolute -translate-x-1/2 -translate-y-full z-30 flex flex-col items-center pointer-events-none"
          >
            <div className="mb-1 bg-[#188038] text-white border border-white text-[11px] font-bold px-2.5 py-0.5 rounded-md shadow-md whitespace-nowrap max-w-[190px] truncate">
              B · {dropoff.name}
            </div>
            <svg width="28" height="36" viewBox="0 0 28 36" className="drop-shadow-md">
              <path
                d="M14 1C6.82 1 1 6.82 1 14c0 9.4 13 21 13 21s13-11.6 13-21C27 6.82 21.18 1 14 1z"
                fill="#188038"
                stroke="#FFFFFF"
                strokeWidth="2"
              />
              <circle cx="14" cy="14" r="5.2" fill="#FFFFFF" />
            </svg>
          </div>
        );
      })()}

      {/* Online Subscribed Drivers — Tiny Vehicle Icons with Live Online Count Per Place */}
      {(() => {
        // Group nearby online drivers (within ~34px on screen) so each place shows tiny icons + exact online counts
        type DriverPlaceCluster = {
          x: number;
          y: number;
          motos: DriverPublic[];
          cars: DriverPublic[];
          trucks: DriverPublic[];
          all: DriverPublic[];
        };
        const clusters: DriverPlaceCluster[] = [];
        const CLUSTER_RADIUS_PX = 34;

        for (const drv of onlineDrivers) {
          if (!Number.isFinite(drv.lat) || !Number.isFinite(drv.lng)) continue;
          const p = projectToPx(drv.lat, drv.lng);
          let target = clusters.find(
            (c) => Math.hypot(c.x - p.x, c.y - p.y) <= CLUSTER_RADIUS_PX
          );
          if (!target) {
            target = { x: p.x, y: p.y, motos: [], cars: [], trucks: [], all: [] };
            clusters.push(target);
          } else {
            const n = target.all.length;
            target.x = (target.x * n + p.x) / (n + 1);
            target.y = (target.y * n + p.y) / (n + 1);
          }
          target.all.push(drv);
          if (drv.vehicleType === 'motorcycle') target.motos.push(drv);
          else if (drv.vehicleType === 'truck') target.trucks.push(drv);
          else target.cars.push(drv);
        }

        return clusters.map((cluster, idx) => {
          const groups: Array<{
            key: string;
            icon: 'moto' | 'car' | 'truck';
            count: number;
            ringClass: string;
            badgeClass: string;
            label: string;
          }> = [];

          if (cluster.motos.length > 0) {
            groups.push({
              key: 'moto',
              icon: 'moto',
              count: cluster.motos.length,
              ringClass: 'border-sky-600',
              badgeClass: 'bg-sky-600 text-white',
              label: `${cluster.motos.length} Motorbike${cluster.motos.length === 1 ? '' : 's'} online`,
            });
          }
          if (cluster.cars.length > 0) {
            groups.push({
              key: 'car',
              icon: 'car',
              count: cluster.cars.length,
              ringClass: 'border-blue-800',
              badgeClass: 'bg-blue-800 text-white',
              label: `${cluster.cars.length} Taxi Car${cluster.cars.length === 1 ? '' : 's'} online`,
            });
          }
          if (cluster.trucks.length > 0) {
            groups.push({
              key: 'truck',
              icon: 'truck',
              count: cluster.trucks.length,
              ringClass: 'border-amber-600',
              badgeClass: 'bg-amber-600 text-white',
              label: `${cluster.trucks.length} Ride Truck${cluster.trucks.length === 1 ? '' : 's'} online`,
            });
          }

          const tooltipText = cluster.all
            .map(
              (d) =>
                `${d.displayName} · ${formatVehicleTypeLabel(d.vehicleType)} (${d.carPlate})${
                  d.isBusy ? ' · On Trip' : d.isMoving ? ' · Moving' : ' · Online'
                }`
            )
            .join('\n');

          const adminTag =
            cluster.all.length === 1
              ? `${cluster.all[0].displayName.split(' ')[0]} · ${cluster.all[0].carPlate}`
              : `${cluster.all.length} drivers online`;

          return (
            <div
              key={`drv-cluster-${idx}-${cluster.all[0]?.uid || idx}`}
              style={{ left: `${cluster.x}px`, top: `${cluster.y}px` }}
              title={tooltipText}
              className="absolute -translate-x-1/2 -translate-y-1/2 z-20 flex flex-col items-center pointer-events-auto"
            >
              {showDriverNamesOnMap && (
                <div className="mb-0.5 px-1.5 py-0.5 rounded bg-blue-950/90 text-white border border-white/80 text-[9px] font-extrabold shadow-sm whitespace-nowrap max-w-[140px] truncate">
                  {adminTag}
                </div>
              )}
              <div className="flex items-center gap-1 bg-white/95 backdrop-blur-xs border border-slate-200/90 rounded-full px-1 py-0.5 shadow-md">
                {groups.map((g) => (
                  <div
                    key={g.key}
                    title={g.label}
                    className="relative flex items-center gap-0.5"
                  >
                    <div
                      className={`w-6 h-6 rounded-full bg-white border-[1.5px] flex items-center justify-center overflow-hidden p-0.5 shadow-xs ${g.ringClass}`}
                    >
                      <RealIcon
                        name={g.icon}
                        alt={g.label}
                        tile={false}
                        className="w-full h-full rounded-full"
                      />
                    </div>
                    <span
                      className={`min-w-[16px] h-4 px-1 rounded-full text-[9px] font-mono font-extrabold leading-none flex items-center justify-center shadow-xs ${g.badgeClass}`}
                    >
                      {g.count}
                    </span>
                  </div>
                ))}
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0 mr-0.5" />
              </div>
            </div>
          );
        });
      })()}

      {/* Assigned Driver Live Marker */}
      {assignedDriver && (() => {
        const p = projectToPx(assignedDriver.lat, assignedDriver.lng);
        const isMoto = assignedDriver.vehicleType === 'motorcycle';
        const isTruck = assignedDriver.vehicleType === 'truck';
        return (
          <div
            style={{ left: `${p.x}px`, top: `${p.y}px` }}
            className="absolute -translate-x-1/2 -translate-y-1/2 z-40 flex flex-col items-center pointer-events-none"
          >
            <span
              className={`mb-1 text-white border border-white text-[10px] font-bold px-2 py-0.5 rounded-md shadow-md whitespace-nowrap ${
                isTripStarted ? 'bg-emerald-700' : 'bg-blue-900'
              }`}
            >
              {assignedDriver.name} · {assignedDriver.carPlate}
            </span>
            <div className="w-10 h-10 rounded-full bg-white border-2 border-emerald-600 shadow-lg p-0.5 overflow-hidden">
              <RealIcon
                name={isTruck ? 'truck' : isMoto ? 'moto' : 'car'}
                alt={formatVehicleTypeLabel(assignedDriver.vehicleType)}
                tile={false}
                className="w-full h-full rounded-full"
              />
            </div>
          </div>
        );
      })()}

      {/* Top-Right Classic Map Status + Current Location Button */}
      <div
        onPointerDown={(e) => e.stopPropagation()}
        className="absolute top-3 right-3 z-30 flex items-center gap-2"
      >
        <button
          type="button"
          onClick={handleResetNakonde}
          title="Center on Nakonde Town"
          className="min-h-[36px] px-2.5 rounded-lg bg-white/95 hover:bg-slate-50 border border-slate-300/90 text-[11px] font-bold text-slate-800 shadow-sm flex items-center gap-1.5 transition-colors whitespace-nowrap"
        >
          <Compass className="w-3.5 h-3.5 text-blue-600 shrink-0" />
          <span>Nakonde Map</span>
        </button>
        <button
          type="button"
          onClick={handleRecenter}
          title="Use and center on your Current Location"
          className={`min-h-[36px] px-2.5 rounded-lg border text-[11px] font-bold flex items-center gap-1.5 shadow-sm transition-colors whitespace-nowrap ${
            gpsStatus === 'active' || Boolean(userLocation)
              ? 'bg-[#1A73E8] hover:bg-blue-700 border-[#1A73E8] text-white'
              : 'bg-white/95 hover:bg-slate-50 border-slate-300/90 text-slate-800'
          }`}
        >
          <Crosshair className="w-3.5 h-3.5 shrink-0" />
          <span className="hidden sm:inline">My Location</span>
        </button>
      </div>

      {/* Bottom-Left Classic Street Map Layers Switcher + Scale Bar */}
      <div
        onPointerDown={(e) => e.stopPropagation()}
        className="absolute bottom-3 left-3 z-30 flex items-end gap-2.5"
      >
        <div className="relative">
          {showLayerPicker && (
            <div className="absolute bottom-full left-0 mb-2 bg-white border border-slate-200 rounded-xl shadow-lg p-2 space-y-2">
              <div className="flex items-center gap-1.5">
                {(
                  [
                    { id: 'classic', label: 'Classic', bg: '#EDEBE4', accent: '#FCD6A4' },
                    { id: 'terrain', label: 'Terrain', bg: '#D6E8C8', accent: '#EAB668' },
                    { id: 'night', label: 'Night', bg: '#1B263B', accent: '#D49A3A' },
                  ] as const
                ).map((layer) => (
                  <button
                    key={layer.id}
                    type="button"
                    onClick={() => {
                      setThemeMode(layer.id);
                      setShowLayerPicker(false);
                    }}
                    className={`flex flex-col items-center gap-1 p-1 rounded-lg border text-[10px] font-bold transition-colors ${
                      themeMode === layer.id
                        ? 'border-[#1A73E8] bg-blue-50 text-[#1A73E8]'
                        : 'border-slate-200 hover:bg-slate-50 text-slate-700'
                    }`}
                  >
                    <span
                      style={{ backgroundColor: layer.bg }}
                      className="w-11 h-8 rounded border border-slate-300/80 relative overflow-hidden block"
                    >
                      <span
                        style={{ backgroundColor: layer.accent }}
                        className="absolute inset-x-0 top-3.5 h-1.5 -rotate-12 block"
                      />
                    </span>
                    <span>{layer.label}</span>
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => setShow3DBuildings((prev) => !prev)}
                className={`w-full py-1.5 px-2 rounded-lg border text-[11px] font-bold flex items-center justify-between transition-colors ${
                  show3DBuildings
                    ? 'border-[#1A73E8] bg-blue-50 text-[#1A73E8]'
                    : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
                }`}
              >
                <span>3D Buildings</span>
                <span className="font-mono text-[10px]">{show3DBuildings ? 'ON' : 'OFF'}</span>
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={() => setShowLayerPicker((prev) => !prev)}
            className="w-[62px] h-[54px] rounded-xl bg-white border-2 border-white shadow-md overflow-hidden relative flex flex-col justify-end p-1 text-left group"
            title="Switch Map Layers"
          >
            <span
              style={{ backgroundColor: palette.land }}
              className="absolute inset-0 block"
            />
            <span
              style={{ backgroundColor: palette.highwayFill, borderColor: palette.highwayCasing }}
              className="absolute -left-2 right-0 top-3 h-2 -rotate-12 border-y block"
            />
            <span className="relative z-10 inline-flex items-center gap-1 bg-slate-900/75 text-white text-[9.5px] font-bold px-1.5 py-0.5 rounded w-fit">
              <Layers className="w-2.5 h-2.5" />
              Layers
            </span>
          </button>
        </div>

        {/* Classic Cartographic Scale Bar */}
        <div className="bg-white/90 border border-slate-300/80 rounded-md px-2 py-1 shadow-xs pointer-events-none">
          <div className="flex items-center gap-1.5 text-[10px] font-bold text-slate-700 tabular-nums">
            <span>{scaleBar.label}</span>
            <span
              style={{ width: `${scaleBar.widthPx}px` }}
              className="h-1.5 border-x-2 border-b-2 border-slate-700 block"
            />
          </div>
        </div>
      </div>

      {/* Bottom-Right Classic Stacked 3D + Zoom (+ / -) Controls */}
      <div
        onPointerDown={(e) => e.stopPropagation()}
        className="absolute bottom-3 right-3 z-30 flex flex-col items-end gap-2"
      >
        <button
          type="button"
          onClick={() => setShow3DBuildings((prev) => !prev)}
          title={show3DBuildings ? 'Switch to 2D Flat Footprint View' : 'Switch to 3D Extruded Buildings'}
          className={`w-9 h-9 rounded-xl border shadow-md font-mono text-[11px] font-extrabold flex items-center justify-center transition-colors ${
            show3DBuildings
              ? 'bg-[#1A73E8] border-[#1A73E8] text-white'
              : 'bg-white border-slate-300/90 text-slate-700 hover:bg-slate-100'
          }`}
        >
          3D
        </button>
        <div className="bg-white border border-slate-300/90 rounded-xl shadow-md overflow-hidden flex flex-col">
          <button
            type="button"
            aria-label="Zoom in"
            onClick={() => setZoom((z) => Math.min(18.0, Number((z + 0.7).toFixed(2))))}
            className="w-9 h-9 flex items-center justify-center text-slate-700 hover:bg-slate-100 transition-colors border-b border-slate-200"
          >
            <Plus className="w-4 h-4" />
          </button>
          <button
            type="button"
            aria-label="Zoom out"
            onClick={() => setZoom((z) => Math.max(11.5, Number((z - 0.7).toFixed(2))))}
            className="w-9 h-9 flex items-center justify-center text-slate-700 hover:bg-slate-100 transition-colors"
          >
            <Minus className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Selected Landmark Classic Info Card */}
      {selectedPlace && (
        <div
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
          className="absolute bottom-20 left-3 right-3 sm:right-auto sm:w-72 z-40 bg-white border border-slate-200 rounded-2xl p-3.5 shadow-xl space-y-2"
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-[11px] font-semibold text-blue-700">{selectedPlace.category}</p>
              <h4 className="text-sm font-extrabold text-slate-900">{selectedPlace.name}</h4>
            </div>
            <button
              type="button"
              onClick={() => setSelectedPlace(null)}
              aria-label="Close place details"
              className="p-1 text-slate-400 hover:text-slate-700 rounded-lg"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <p className="text-xs text-slate-600 leading-relaxed">{selectedPlace.description}</p>
          {onLandmarkSelect && (
            <button
              type="button"
              onClick={() => {
                onLandmarkSelect(selectedPlace);
                setSelectedPlace(null);
              }}
              className="w-full min-h-[38px] bg-[#188038] hover:bg-emerald-700 text-white font-bold text-xs rounded-xl transition-colors"
            >
              Navigate / Set Destination
            </button>
          )}
        </div>
      )}
    </div>
  );
}
