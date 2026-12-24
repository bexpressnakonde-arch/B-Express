import type { LatLngLiteral } from '../types';

export interface WorldCityLabel {
  id: string;
  name: string;
  country: string;
  lat: number;
  lng: number;
  tier: 'global' | 'regional' | 'zambia' | 'nakonde_district';
  minZoom: number;
  maxZoom: number;
  isFocus?: boolean;
}

export interface CartoRoadFeature {
  name: string;
  tier: 'highway' | 'arterial' | 'local' | 'regional_highway';
  path: LatLngLiteral[];
}

export interface CartoWaterwayFeature {
  name: string;
  path: LatLngLiteral[];
}

export interface CartoPolygonFeature {
  name: string;
  kind:
    | 'continent'
    | 'zambia'
    | 'tanzania'
    | 'neighbor'
    | 'lake'
    | 'park_light'
    | 'park_mid'
    | 'park_deep'
    | 'commercial'
    | 'hospital'
    | 'school'
    | 'customs'
    | 'residential';
  ring: Array<[number, number]>;
}

/**
 * Clean, recognizable real-world WGS84 continent & country landmass polygons
 * built directly inside B-Express (zero external map tiles required).
 */
export const WORLD_CONTINENT_POLYGONS: CartoPolygonFeature[] = [
  // North America
  {
    name: 'North America',
    kind: 'continent',
    ring: [
      [-168, 66], [-162, 55], [-141, 60], [-130, 54], [-125, 49], [-124, 40],
      [-117, 32], [-110, 23], [-105, 19], [-92, 14], [-83, 9], [-78, 8],
      [-83, 15], [-88, 21], [-97, 22], [-97, 28], [-90, 29], [-82, 25],
      [-80, 31], [-75, 35], [-70, 42], [-66, 45], [-60, 47], [-55, 52],
      [-64, 60], [-78, 62], [-84, 70], [-96, 72], [-124, 70], [-156, 71], [-168, 66],
    ],
  },
  // Greenland
  {
    name: 'Greenland',
    kind: 'continent',
    ring: [
      [-52, 60], [-44, 60], [-36, 66], [-22, 71], [-18, 81], [-40, 83],
      [-60, 80], [-72, 76], [-56, 70], [-52, 60],
    ],
  },
  // Cuba / Greater Antilles
  {
    name: 'Caribbean',
    kind: 'continent',
    ring: [
      [-84.5, 22], [-80, 23], [-74.5, 20.5], [-75.5, 19.8], [-81, 21.5], [-84.5, 22],
    ],
  },
  // South America
  {
    name: 'South America',
    kind: 'continent',
    ring: [
      [-78, 9], [-72, 11], [-62, 10], [-50, 1], [-40, -3], [-35, -8],
      [-39, -18], [-44, -23], [-53, -34], [-62, -41], [-67, -55], [-73, -53],
      [-74, -40], [-71, -30], [-71, -18], [-81, -5], [-78, 9],
    ],
  },
  // Europe (Continental)
  {
    name: 'Europe',
    kind: 'continent',
    ring: [
      [-9, 37], [-9, 43], [-2, 43.5], [-4.5, 48.5], [2, 51], [8, 54],
      [10, 57], [5, 61], [15, 69], [30, 70], [42, 67], [60, 68],
      [60, 51], [48, 46], [40, 44], [30, 46], [28, 41], [23, 37],
      [19, 40], [16, 44], [12, 45], [16, 40], [12, 42], [7, 44],
      [3, 42], [-1, 37], [-6, 36], [-9, 37],
    ],
  },
  // United Kingdom & Ireland
  {
    name: 'United Kingdom',
    kind: 'continent',
    ring: [
      [-5.6, 50.1], [1.6, 51.2], [1.7, 52.8], [-1.5, 55.5], [-3.2, 58.6],
      [-6.2, 57.6], [-5.2, 54.8], [-4.8, 51.7], [-5.6, 50.1],
    ],
  },
  {
    name: 'Ireland',
    kind: 'continent',
    ring: [
      [-10.2, 51.6], [-6.1, 52.2], [-5.9, 55.1], [-8.5, 55.2], [-10.0, 53.5], [-10.2, 51.6],
    ],
  },
  // Iceland
  {
    name: 'Iceland',
    kind: 'continent',
    ring: [
      [-24, 64], [-14, 64.5], [-15, 66.2], [-23, 66], [-24, 64],
    ],
  },
  // Africa (Mainland)
  {
    name: 'Africa',
    kind: 'continent',
    ring: [
      [-17, 15], [-16, 21], [-10, 31], [-5.5, 35.8], [3, 36.8], [10.5, 37],
      [11, 33], [20, 32], [32.5, 31.2], [34.5, 28], [41, 15], [43.5, 12],
      [51.2, 11.8], [48, 5], [41, -1.5], [39.5, -7], [40.5, -14.5], [35, -20],
      [33, -26], [28, -33], [18.4, -34.4], [15, -26], [12, -16], [12, -6],
      [9, 4], [2, 6.4], [-4, 5.2], [-11, 6.5], [-16, 12], [-17, 15],
    ],
  },
  // Madagascar
  {
    name: 'Madagascar',
    kind: 'continent',
    ring: [
      [44, -25], [47, -25], [50, -15], [49, -12], [44.5, -16], [43.5, -22], [44, -25],
    ],
  },
  // Asia & Middle East
  {
    name: 'Asia',
    kind: 'continent',
    ring: [
      [27, 41], [36, 41.5], [42, 41], [48, 46], [60, 51], [60, 68],
      [85, 73], [115, 73], [145, 70], [178, 66], [162, 58], [142, 54],
      [135, 44], [128, 35], [121, 39], [122, 31], [114, 22], [108, 16],
      [105, 9], [100, 13], [103, 1.5], [99, 8], [94, 16], [89, 22],
      [80, 13], [77, 8], [72, 20], [67, 25], [58, 25], [51, 29],
      [59, 22], [53, 16], [44, 13], [35, 29], [36, 36.5], [27, 36.8], [27, 41],
    ],
  },
  // Japan
  {
    name: 'Japan',
    kind: 'continent',
    ring: [
      [130.5, 31.5], [136, 34], [141, 36], [142, 41], [145, 43.5], [141, 45],
      [139, 39], [135, 35.5], [130, 33.5], [130.5, 31.5],
    ],
  },
  // Sumatra / Java / Borneo (Maritime SE Asia)
  {
    name: 'Indonesia West',
    kind: 'continent',
    ring: [
      [95.5, 5.5], [100, 2], [105.5, -5.8], [114, -8.5], [114, -7], [106, -6], [98, 3.5], [95.5, 5.5],
    ],
  },
  {
    name: 'Borneo',
    kind: 'continent',
    ring: [
      [109, 1.5], [115, 5.5], [119, 4.5], [116, -3.5], [111, -3], [109, 1.5],
    ],
  },
  // Australia
  {
    name: 'Australia',
    kind: 'continent',
    ring: [
      [114, -22], [122, -18], [131, -12], [136, -12], [142, -11], [146, -18],
      [153.5, -28], [150, -37.5], [140, -38], [130, -32], [115, -34], [113, -26], [114, -22],
    ],
  },
  // New Zealand
  {
    name: 'New Zealand',
    kind: 'continent',
    ring: [
      [167, -46], [172, -43.5], [178, -37.5], [174, -35.5], [173, -41], [168, -44.5], [167, -46],
    ],
  },
];

/**
 * Distinct Southern & East African territory shading so Zambia, Tanzania, and neighboring countries
 * stand out cleanly with accurate international borders centered on Nakonde & Tunduma.
 */
export const REGIONAL_COUNTRY_POLYGONS: CartoPolygonFeature[] = [
  // Zambia (accurate multi-vertex polygon including Northern/Muchinga & Nakonde border corridor)
  {
    name: 'Zambia',
    kind: 'zambia',
    ring: [
      [22.0, -13.0], [22.0, -16.2], [23.4, -17.5], [25.2, -17.8], [26.8, -17.9],
      [28.8, -16.0], [30.4, -15.6], [32.9, -14.0], [33.2, -12.4], [33.6, -10.6],
      [33.3, -9.6], [32.95, -9.36], [32.802, -9.334], [32.786, -9.3285], [32.7742, -9.3245],
      [32.766, -9.322], [32.752, -9.319], [32.735, -9.316], [32.45, -9.24], [31.55, -8.82],
      [31.15, -8.62], [30.75, -8.35], [29.4, -8.5], [28.4, -9.3], [28.7, -11.9],
      [29.8, -12.5], [29.7, -13.4], [28.5, -12.4], [27.0, -11.9], [25.0, -11.2],
      [24.0, -10.9], [22.0, -13.0],
    ],
  },
  // Tanzania (accurate northern neighbor across the Nakonde–Tunduma border)
  {
    name: 'Tanzania',
    kind: 'tanzania',
    ring: [
      [29.6, -4.5], [30.5, -1.0], [34.0, -1.0], [37.7, -3.1], [39.2, -4.7],
      [39.5, -7.0], [40.4, -10.5], [38.0, -11.4], [35.0, -11.5], [34.5, -9.6],
      [33.8, -9.5], [32.95, -9.36], [32.802, -9.334], [32.786, -9.3285], [32.7742, -9.3245],
      [32.766, -9.322], [32.752, -9.319], [32.735, -9.316], [32.45, -9.24], [31.55, -8.82],
      [31.15, -8.62], [30.6, -8.2], [30.0, -6.5], [29.6, -4.5],
    ],
  },
  // Malawi
  {
    name: 'Malawi',
    kind: 'neighbor',
    ring: [
      [33.3, -9.6], [33.9, -9.5], [34.9, -11.5], [35.9, -14.8], [35.2, -17.1],
      [34.5, -15.6], [33.6, -14.3], [33.2, -12.4], [33.6, -10.6], [33.3, -9.6],
    ],
  },
];

/**
 * Real African Great Lakes & Major Water Bodies near Northern Zambia / East Africa
 */
export const REGIONAL_LAKES: CartoPolygonFeature[] = [
  // Lake Tanganyika (just NW of Nakonde / Mbala!)
  {
    name: 'Lake Tanganyika',
    kind: 'lake',
    ring: [
      [29.2, -3.4], [29.6, -3.5], [29.8, -5.0], [30.1, -6.2], [30.7, -7.4],
      [31.15, -8.75], [30.75, -8.75], [30.3, -7.6], [29.6, -6.3], [29.1, -4.8], [29.2, -3.4],
    ],
  },
  // Lake Malawi / Nyasa (SE of Nakonde)
  {
    name: 'Lake Malawi',
    kind: 'lake',
    ring: [
      [34.0, -9.5], [34.5, -9.7], [34.9, -11.5], [34.9, -13.5], [35.2, -14.4],
      [34.7, -14.3], [34.3, -13.0], [34.2, -11.4], [33.9, -10.1], [34.0, -9.5],
    ],
  },
  // Lake Rukwa (just north of Tunduma / Mbeya)
  {
    name: 'Lake Rukwa',
    kind: 'lake',
    ring: [
      [31.8, -7.6], [32.3, -7.9], [32.9, -8.45], [32.6, -8.65], [32.0, -8.2], [31.7, -7.8], [31.8, -7.6],
    ],
  },
  // Lake Victoria
  {
    name: 'Lake Victoria',
    kind: 'lake',
    ring: [
      [31.8, -0.3], [33.2, 0.3], [34.2, -0.4], [33.9, -2.1], [32.8, -2.7], [31.7, -2.2], [31.8, -0.3],
    ],
  },
  // Lake Bangweulu (Northern Zambia)
  {
    name: 'Lake Bangweulu',
    kind: 'lake',
    ring: [
      [29.55, -10.85], [30.05, -10.9], [30.15, -11.45], [29.75, -11.55], [29.5, -11.2], [29.55, -10.85],
    ],
  },
  // Lake Mweru
  {
    name: 'Lake Mweru',
    kind: 'lake',
    ring: [
      [28.5, -8.5], [29.0, -8.5], [28.9, -9.45], [28.45, -9.35], [28.5, -8.5],
    ],
  },
  // Lake Kariba
  {
    name: 'Lake Kariba',
    kind: 'lake',
    ring: [
      [27.0, -17.9], [28.0, -17.3], [28.9, -16.5], [28.7, -16.9], [27.8, -17.7], [27.1, -18.0], [27.0, -17.9],
    ],
  },
];

/**
 * Regional Trunk Highways & Railways across Zambia & Tanzania converging right through Nakonde
 */
export const REGIONAL_TRUNK_HIGHWAYS: CartoRoadFeature[] = [
  // T2 Great North Road / TANZAM Highway (Lusaka → Chinsali → Isoka → Nakonde → Tunduma → Mbeya → Dar es Salaam)
  {
    name: 'T2 Great North Road (TANZAM Highway)',
    tier: 'regional_highway',
    path: [
      { lat: -15.4167, lng: 28.2833 }, // Lusaka
      { lat: -14.4469, lng: 28.4464 }, // Kabwe
      { lat: -13.9711, lng: 28.6697 }, // Kapiri Mposhi
      { lat: -13.2325, lng: 30.2353 }, // Serenje
      { lat: -11.8343, lng: 31.4529 }, // Mpika
      { lat: -10.5414, lng: 32.0816 }, // Chinsali
      { lat: -10.1606, lng: 32.6335 }, // Isoka
      { lat: -9.75, lng: 32.63 },
      { lat: -9.52, lng: 32.68 },
      { lat: -9.386, lng: 32.743 }, // Nakonde South Entry
      { lat: -9.3655, lng: 32.7538 }, // Wulondo
      { lat: -9.3502, lng: 32.7615 }, // Nakonde Bus Station
      { lat: -9.342, lng: 32.767 }, // Nakonde CBD / Main Market
      { lat: -9.3335, lng: 32.7708 }, // Border Approach
      { lat: -9.3258, lng: 32.7736 }, // Nakonde One-Stop Border Post
      { lat: -9.3186, lng: 32.7784 }, // Tunduma Town
      { lat: -9.302, lng: 32.7895 },
      { lat: -9.11, lng: 32.94 }, // Vwawa
      { lat: -8.9, lng: 33.45 }, // Mbeya
      { lat: -7.77, lng: 35.69 }, // Iringa
      { lat: -6.82, lng: 37.66 }, // Morogoro
      { lat: -6.7924, lng: 39.2083 }, // Dar es Salaam
    ],
  },
  // M1 / M3 Northern Corridor (Mpika → Kasama → Mbala → Nakonde link)
  {
    name: 'M1 / M3 Northern Zambia Highway',
    tier: 'regional_highway',
    path: [
      { lat: -11.8343, lng: 31.4529 }, // Mpika
      { lat: -10.2129, lng: 31.1808 }, // Kasama
      { lat: -8.8402, lng: 31.3659 }, // Mbala
      { lat: -9.12, lng: 31.85 },
      { lat: -9.34, lng: 32.45 },
      { lat: -9.3595, lng: 32.742 }, // Katozi West → Nakonde
    ],
  },
  // Copperbelt Highway (Kapiri Mposhi → Ndola → Kitwe)
  {
    name: 'T3 Copperbelt Highway',
    tier: 'regional_highway',
    path: [
      { lat: -13.9711, lng: 28.6697 },
      { lat: -12.9587, lng: 28.6366 }, // Ndola
      { lat: -12.8024, lng: 28.2132 }, // Kitwe
    ],
  },
  // Lusaka → Livingstone (T1)
  {
    name: 'T1 Livingstone Highway',
    tier: 'regional_highway',
    path: [
      { lat: -15.4167, lng: 28.2833 },
      { lat: -16.81, lng: 26.98 }, // Choma
      { lat: -17.8419, lng: 25.8543 }, // Livingstone
    ],
  },
];

/**
 * TAZARA Railway Corridor (real alignment through Nakonde Station & Border Crossing)
 */
export const TAZARA_RAILWAY_PATH: LatLngLiteral[] = [
  { lat: -13.9711, lng: 28.6697 },
  { lat: -11.8343, lng: 31.4529 },
  { lat: -10.2129, lng: 31.1808 },
  { lat: -9.62, lng: 32.25 },
  { lat: -9.385, lng: 32.712 },
  { lat: -9.354, lng: 32.743 },
  { lat: -9.338, lng: 32.7585 }, // Nakonde TAZARA Station
  { lat: -9.327, lng: 32.7695 },
  { lat: -9.314, lng: 32.785 }, // Tunduma TAZARA
  { lat: -8.9, lng: 33.45 },
  { lat: -6.7924, lng: 39.2083 },
];

/**
 * Accurate Zambia–Tanzania International Border Line across Nakonde / Tunduma
 */
export const ZAMBIA_TANZANIA_BORDER_PATH: LatLngLiteral[] = [
  { lat: -8.62, lng: 31.15 },
  { lat: -8.82, lng: 31.55 },
  { lat: -9.24, lng: 32.45 },
  { lat: -9.316, lng: 32.735 },
  { lat: -9.319, lng: 32.752 },
  { lat: -9.322, lng: 32.766 },
  { lat: -9.3245, lng: 32.7742 }, // One-Stop Border Line
  { lat: -9.3285, lng: 32.786 },
  { lat: -9.334, lng: 32.802 },
  { lat: -9.36, lng: 32.95 },
  { lat: -9.55, lng: 33.45 },
];

/**
 * Nakonde Detailed Arterial & Local Streets (High-Resolution Classic Town Grid)
 */
export const NAKONDE_ARTERIAL_ROADS: CartoRoadFeature[] = [
  // T2 Nakonde Town Stretch (Golden Highway)
  {
    name: 'T2 Great North Road',
    tier: 'highway',
    path: [
      { lat: -9.386, lng: 32.743 },
      { lat: -9.373, lng: 32.7498 },
      { lat: -9.3638, lng: 32.7546 },
      { lat: -9.3562, lng: 32.7586 },
      { lat: -9.3492, lng: 32.7624 },
      { lat: -9.342, lng: 32.7666 },
      { lat: -9.3358, lng: 32.7696 },
      { lat: -9.3292, lng: 32.7722 },
      { lat: -9.3256, lng: 32.7736 },
      { lat: -9.3192, lng: 32.7782 },
      { lat: -9.3118, lng: 32.7834 },
      { lat: -9.302, lng: 32.7895 },
    ],
  },
  // Katozi & Mbala West Road
  {
    name: 'Katozi Road',
    tier: 'arterial',
    path: [
      { lat: -9.3488, lng: 32.7624 },
      { lat: -9.3502, lng: 32.7555 },
      { lat: -9.3532, lng: 32.749 },
      { lat: -9.3595, lng: 32.742 },
    ],
  },
  // Mwenzo Mission & East Valley Road
  {
    name: 'Mwenzo Mission Road',
    tier: 'arterial',
    path: [
      { lat: -9.3395, lng: 32.768 },
      { lat: -9.3402, lng: 32.7745 },
      { lat: -9.3395, lng: 32.783 },
      { lat: -9.3375, lng: 32.792 },
    ],
  },
  // Hospital & Ntindi Avenue
  {
    name: 'Hospital Avenue',
    tier: 'arterial',
    path: [
      { lat: -9.3438, lng: 32.7656 },
      { lat: -9.3456, lng: 32.7692 },
      { lat: -9.3474, lng: 32.7748 },
      { lat: -9.3502, lng: 32.7796 },
    ],
  },
  // TAZARA Station Access Road
  {
    name: 'TAZARA Station Road',
    tier: 'arterial',
    path: [
      { lat: -9.3418, lng: 32.7664 },
      { lat: -9.3404, lng: 32.7624 },
      { lat: -9.3378, lng: 32.758 },
      { lat: -9.3342, lng: 32.7634 },
      { lat: -9.3324, lng: 32.7708 },
    ],
  },
  // Waitwika & Ikawa South-East Road
  {
    name: 'Waitwika – Ikawa Road',
    tier: 'arterial',
    path: [
      { lat: -9.3492, lng: 32.7624 },
      { lat: -9.3548, lng: 32.7678 },
      { lat: -9.3608, lng: 32.7716 },
      { lat: -9.3698, lng: 32.7672 },
      { lat: -9.3765, lng: 32.762 },
    ],
  },
  // Wulondo Bypass Road
  {
    name: 'Wulondo Avenue',
    tier: 'arterial',
    path: [
      { lat: -9.3638, lng: 32.7546 },
      { lat: -9.3632, lng: 32.7615 },
      { lat: -9.3612, lng: 32.768 },
    ],
  },
  // Tunduma Market Cross-Town Avenue
  {
    name: 'Tunduma Market Road',
    tier: 'arterial',
    path: [
      { lat: -9.322, lng: 32.772 },
      { lat: -9.3186, lng: 32.7784 },
      { lat: -9.3156, lng: 32.7858 },
    ],
  },
];

/**
 * Curated World, African, Zambian, and Nakonde District Labels
 * Rendered natively by zoom tier with zero third-party font servers.
 */
export const WORLD_AND_NAKONDE_LABELS: WorldCityLabel[] = [
  // Global Hubs (World Zoom 1.5 - 6.5)
  { id: 'lbl-london', name: 'London', country: 'UK', lat: 51.5074, lng: -0.1278, tier: 'global', minZoom: 1.5, maxZoom: 7.5 },
  { id: 'lbl-windsor', name: 'Windsor', country: 'UK', lat: 51.4839, lng: -0.6044, tier: 'regional', minZoom: 6.5, maxZoom: 14 },
  { id: 'lbl-paris', name: 'Paris', country: 'France', lat: 48.8566, lng: 2.3522, tier: 'global', minZoom: 1.8, maxZoom: 7 },
  { id: 'lbl-newyork', name: 'New York', country: 'USA', lat: 40.7128, lng: -74.006, tier: 'global', minZoom: 1.5, maxZoom: 7 },
  { id: 'lbl-dubai', name: 'Dubai', country: 'UAE', lat: 25.2048, lng: 55.2708, tier: 'global', minZoom: 1.8, maxZoom: 7 },
  { id: 'lbl-cairo', name: 'Cairo', country: 'Egypt', lat: 30.0444, lng: 31.2357, tier: 'global', minZoom: 1.8, maxZoom: 7 },
  { id: 'lbl-lagos', name: 'Lagos', country: 'Nigeria', lat: 6.5244, lng: 3.3792, tier: 'global', minZoom: 2.0, maxZoom: 7 },
  { id: 'lbl-nairobi', name: 'Nairobi', country: 'Kenya', lat: -1.2921, lng: 36.8219, tier: 'global', minZoom: 2.0, maxZoom: 8.5 },
  { id: 'lbl-johannesburg', name: 'Johannesburg', country: 'South Africa', lat: -26.2041, lng: 28.0473, tier: 'global', minZoom: 1.8, maxZoom: 8 },
  { id: 'lbl-capetown', name: 'Cape Town', country: 'South Africa', lat: -33.9249, lng: 18.4241, tier: 'global', minZoom: 2.2, maxZoom: 8 },
  { id: 'lbl-tokyo', name: 'Tokyo', country: 'Japan', lat: 35.6762, lng: 139.6503, tier: 'global', minZoom: 1.5, maxZoom: 7 },
  { id: 'lbl-sydney', name: 'Sydney', country: 'Australia', lat: -33.8688, lng: 151.2093, tier: 'global', minZoom: 1.5, maxZoom: 7 },
  { id: 'lbl-saopaulo', name: 'São Paulo', country: 'Brazil', lat: -23.5505, lng: -46.6333, tier: 'global', minZoom: 1.8, maxZoom: 7 },

  // Regional East & Southern Africa (Zoom 3.5 - 10.5)
  { id: 'lbl-lusaka', name: 'Lusaka', country: 'Zambia', lat: -15.4167, lng: 28.2833, tier: 'zambia', minZoom: 3.0, maxZoom: 11.5 },
  { id: 'lbl-dar', name: 'Dar es Salaam', country: 'Tanzania', lat: -6.7924, lng: 39.2083, tier: 'regional', minZoom: 3.2, maxZoom: 10.5 },
  { id: 'lbl-harare', name: 'Harare', country: 'Zimbabwe', lat: -17.8292, lng: 31.0522, tier: 'regional', minZoom: 4.0, maxZoom: 10 },
  { id: 'lbl-lilongwe', name: 'Lilongwe', country: 'Malawi', lat: -13.9626, lng: 33.7741, tier: 'regional', minZoom: 4.5, maxZoom: 10.5 },
  { id: 'lbl-mbeya', name: 'Mbeya', country: 'Tanzania', lat: -8.9, lng: 33.45, tier: 'regional', minZoom: 5.5, maxZoom: 12 },
  { id: 'lbl-ndola', name: 'Ndola', country: 'Zambia', lat: -12.9587, lng: 28.6366, tier: 'zambia', minZoom: 5.2, maxZoom: 11.5 },
  { id: 'lbl-kitwe', name: 'Kitwe', country: 'Zambia', lat: -12.8024, lng: 28.2132, tier: 'zambia', minZoom: 5.5, maxZoom: 11.5 },
  { id: 'lbl-livingstone', name: 'Livingstone', country: 'Zambia', lat: -17.8419, lng: 25.8543, tier: 'zambia', minZoom: 5.2, maxZoom: 11.5 },
  { id: 'lbl-kasama', name: 'Kasama', country: 'Zambia', lat: -10.2129, lng: 31.1808, tier: 'zambia', minZoom: 5.8, maxZoom: 12 },
  { id: 'lbl-mpika', name: 'Mpika', country: 'Zambia', lat: -11.8343, lng: 31.4529, tier: 'zambia', minZoom: 6.0, maxZoom: 11.8 },
  { id: 'lbl-chinsali', name: 'Chinsali', country: 'Zambia', lat: -10.5414, lng: 32.0816, tier: 'zambia', minZoom: 6.5, maxZoom: 12 },
  { id: 'lbl-mbala', name: 'Mbala', country: 'Zambia', lat: -8.8402, lng: 31.3659, tier: 'zambia', minZoom: 6.5, maxZoom: 12 },
  { id: 'lbl-isoka', name: 'Isoka', country: 'Zambia', lat: -10.1606, lng: 32.6335, tier: 'zambia', minZoom: 7.2, maxZoom: 12.8 },

  // Nakonde Focus Focal Anchor (Visible from Global Zoom 2.5 right into Town!)
  { id: 'lbl-nakonde-focus', name: 'NAKONDE', country: 'Zambia', lat: -9.342, lng: 32.767, tier: 'zambia', minZoom: 2.2, maxZoom: 13.6, isFocus: true },

  // Nakonde & Tunduma Classic District Labels (Zoom 12.2 - 19.5)
  { id: 'lbl-dist-cbd', name: 'Nakonde Town CBD', country: 'Zambia', lat: -9.3424, lng: 32.7662, tier: 'nakonde_district', minZoom: 12.4, maxZoom: 19.5, isFocus: true },
  { id: 'lbl-dist-border', name: 'One-Stop Border · ZRA', country: 'ZM / TZ', lat: -9.3264, lng: 32.7734, tier: 'nakonde_district', minZoom: 12.6, maxZoom: 19.5 },
  { id: 'lbl-dist-tunduma', name: 'Tunduma (Tanzania)', country: 'Tanzania', lat: -9.3168, lng: 32.7805, tier: 'nakonde_district', minZoom: 11.5, maxZoom: 19.5 },
  { id: 'lbl-dist-katozi', name: 'Katozi', country: 'Nakonde', lat: -9.3548, lng: 32.7508, tier: 'nakonde_district', minZoom: 12.8, maxZoom: 19.5 },
  { id: 'lbl-dist-ntindi', name: 'Ntindi', country: 'Nakonde', lat: -9.3446, lng: 32.7764, tier: 'nakonde_district', minZoom: 12.8, maxZoom: 19.5 },
  { id: 'lbl-dist-wulondo', name: 'Wulondo', country: 'Nakonde', lat: -9.3646, lng: 32.7568, tier: 'nakonde_district', minZoom: 12.8, maxZoom: 19.5 },
  { id: 'lbl-dist-mwenzo', name: 'Mwenzo Mission', country: 'Nakonde', lat: -9.3385, lng: 32.7905, tier: 'nakonde_district', minZoom: 12.5, maxZoom: 19.5 },
  { id: 'lbl-dist-waitwika', name: 'Waitwika', country: 'Nakonde', lat: -9.3612, lng: 32.7745, tier: 'nakonde_district', minZoom: 13.0, maxZoom: 19.5 },
  { id: 'lbl-dist-ikawa', name: 'Ikawa', country: 'Nakonde', lat: -9.3738, lng: 32.7642, tier: 'nakonde_district', minZoom: 13.0, maxZoom: 19.5 },
  { id: 'lbl-dist-tazara', name: 'TAZARA Railway Yard', country: 'Nakonde', lat: -9.3374, lng: 32.7582, tier: 'nakonde_district', minZoom: 13.4, maxZoom: 19.5 },
];

/**
 * Build a crisp global latitude/longitude graticule (every 15° globally + 5° Africa grid)
 * so the custom world map feels like a classic precision cartographic atlas.
 */
export function buildWorldGraticuleGeoJson() {
  const features: Array<{
    type: 'Feature';
    properties: { major: boolean };
    geometry: { type: 'LineString'; coordinates: Array<[number, number]> };
  }> = [];

  for (let lng = -180; lng <= 180; lng += 15) {
    const coords: Array<[number, number]> = [];
    for (let lat = -75; lat <= 80; lat += 5) {
      coords.push([lng, lat]);
    }
    features.push({
      type: 'Feature',
      properties: { major: lng === 0 || lng === 30 },
      geometry: { type: 'LineString', coordinates: coords },
    });
  }

  for (let lat = -60; lat <= 75; lat += 15) {
    const coords: Array<[number, number]> = [];
    for (let lng = -180; lng <= 180; lng += 10) {
      coords.push([lng, lat]);
    }
    features.push({
      type: 'Feature',
      properties: { major: lat === 0 },
      geometry: { type: 'LineString', coordinates: coords },
    });
  }

  return {
    type: 'FeatureCollection' as const,
    features,
  };
}

/**
 * Generate precision local range rings & cardinal crosshair lines around ANY live GPS coordinate
 * on Earth (works equally well in Nakonde, Windsor, Lusaka, or an unnamed rural spot!).
 */
export function buildLocalPrecisionGridGeoJson(
  center: LatLngLiteral | null,
  accuracyMeters: number | null
) {
  if (!center || !Number.isFinite(center.lat) || !Number.isFinite(center.lng)) {
    return {
      type: 'FeatureCollection' as const,
      features: [],
    };
  }

  const makeRing = (radiusMeters: number, steps = 48): Array<[number, number]> => {
    const safeR = Math.max(15, Math.min(25000, radiusMeters));
    const latDeg = safeR / 111320;
    const cosLat = Math.max(0.15, Math.cos((center.lat * Math.PI) / 180));
    const lngDeg = safeR / (111320 * cosLat);
    const ring: Array<[number, number]> = [];
    for (let i = 0; i <= steps; i += 1) {
      const theta = (i / steps) * Math.PI * 2;
      ring.push([
        Number((center.lng + Math.cos(theta) * lngDeg).toFixed(6)),
        Number((center.lat + Math.sin(theta) * latDeg).toFixed(6)),
      ]);
    }
    return ring;
  };

  const features: Array<{
    type: 'Feature';
    properties: { kind: 'accuracy_fill' | 'ring_250' | 'ring_1000' | 'crosshair' };
    geometry:
      | { type: 'Polygon'; coordinates: Array<Array<[number, number]>> }
      | { type: 'LineString'; coordinates: Array<[number, number]> };
  }> = [];

  // True GPS accuracy halo polygon
  const accRadius =
    typeof accuracyMeters === 'number' && Number.isFinite(accuracyMeters) && accuracyMeters > 0
      ? Math.max(20, Math.min(2500, accuracyMeters))
      : 45;

  features.push({
    type: 'Feature',
    properties: { kind: 'accuracy_fill' },
    geometry: {
      type: 'Polygon',
      coordinates: [makeRing(accRadius)],
    },
  });

  // 250m & 1000m local precision reference rings (helpful in unnamed/remote locations!)
  features.push({
    type: 'Feature',
    properties: { kind: 'ring_250' },
    geometry: {
      type: 'LineString',
      coordinates: makeRing(250),
    },
  });
  features.push({
    type: 'Feature',
    properties: { kind: 'ring_1000' },
    geometry: {
      type: 'LineString',
      coordinates: makeRing(1000),
    },
  });

  // Subtle local N-S / E-W survey ticks (1.2 km span)
  const spanLat = 1200 / 111320;
  const cosLat = Math.max(0.15, Math.cos((center.lat * Math.PI) / 180));
  const spanLng = 1200 / (111320 * cosLat);

  features.push({
    type: 'Feature',
    properties: { kind: 'crosshair' },
    geometry: {
      type: 'LineString',
      coordinates: [
        [center.lng, center.lat - spanLat],
        [center.lng, center.lat + spanLat],
      ],
    },
  });
  features.push({
    type: 'Feature',
    properties: { kind: 'crosshair' },
    geometry: {
      type: 'LineString',
      coordinates: [
        [center.lng - spanLng, center.lat],
        [center.lng + spanLng, center.lat],
      ],
    },
  });

  return {
    type: 'FeatureCollection' as const,
    features,
  };
}
