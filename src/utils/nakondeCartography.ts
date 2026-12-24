import type { LatLngLiteral } from '../types';

export interface MapPolygonFeature {
  id: string;
  name?: string;
  kind: 'urban' | 'park' | 'campus' | 'industrial' | 'water_body' | 'building';
  minZoom: number;
  points: [number, number][]; // [lat, lng]
}

export interface MapPolylineFeature {
  id: string;
  name?: string;
  shield?: string;
  kind:
    | 'highway'
    | 'arterial'
    | 'collector'
    | 'local'
    | 'track'
    | 'railway'
    | 'border'
    | 'stream';
  minZoom: number;
  points: [number, number][]; // [lat, lng]
}

export interface MapAreaLabel {
  id: string;
  text: string;
  lat: number;
  lng: number;
  kind: 'country' | 'town' | 'suburb' | 'water' | 'zone';
  minZoom: number;
  maxZoom?: number;
}

/**
 * Exact reference geographic center & framing copied from the embedded Nakonde–Tunduma map
 * (`-9.33302255, 32.77459135`, Nakonde, Zambia / Tunduma, Tanzania border corridor).
 */
export const INDEPENDENT_NAKONDE_DEFAULT_CENTER: LatLngLiteral = {
  lat: -9.3365,
  lng: 32.7702,
};

export const INDEPENDENT_NAKONDE_DEFAULT_ZOOM = 13.4;

/**
 * International Zambia–Tanzania border line running NW-to-SE right between
 * Nakonde Border Post (-9.3278, 32.7715) and Tunduma Border Gate (-9.3212, 32.7758).
 */
export const INTERNATIONAL_BORDER_LINE: MapPolylineFeature = {
  id: 'zambia-tanzania-border',
  name: 'Zambia – Tanzania Border',
  kind: 'border',
  minZoom: 10,
  points: [
    [-9.275, 32.705],
    [-9.292, 32.728],
    [-9.308, 32.748],
    [-9.318, 32.761],
    [-9.3245, 32.7736],
    [-9.3292, 32.7852],
    [-9.3375, 32.801],
    [-9.348, 32.821],
    [-9.362, 32.848],
  ],
};

/**
 * Natural water streams & drainage corridors across the Nakonde–Tunduma watershed.
 */
export const MAP_WATERWAYS: MapPolylineFeature[] = [
  {
    id: 'border-stream-east',
    name: 'Nakonde Stream',
    kind: 'stream',
    minZoom: 12,
    points: [
      [-9.308, 32.755],
      [-9.318, 32.764],
      [-9.3248, 32.7734],
      [-9.3315, 32.783],
      [-9.341, 32.794],
      [-9.354, 32.806],
      [-9.372, 32.818],
    ],
  },
  {
    id: 'katozi-stream',
    name: 'Katozi Creek',
    kind: 'stream',
    minZoom: 12.8,
    points: [
      [-9.334, 32.735],
      [-9.344, 32.743],
      [-9.354, 32.748],
      [-9.366, 32.746],
      [-9.381, 32.741],
    ],
  },
  {
    id: 'mwenzo-stream',
    name: 'Mwenzo River',
    kind: 'stream',
    minZoom: 12.6,
    points: [
      [-9.326, 32.798],
      [-9.339, 32.796],
      [-9.352, 32.791],
      [-9.366, 32.788],
      [-9.382, 32.784],
    ],
  },
];

/**
 * TAZARA Railway line running from Zambia SW into Nakonde Railway Station & across into Tunduma, Tanzania.
 */
export const MAP_RAILWAYS: MapPolylineFeature[] = [
  {
    id: 'tazara-mainline',
    name: 'TAZARA Railway',
    kind: 'railway',
    minZoom: 11.5,
    points: [
      [-9.392, 32.734],
      [-9.376, 32.744],
      [-9.364, 32.751],
      [-9.352, 32.755],
      [-9.3376, 32.7584], // TAZARA Nakonde Station
      [-9.3295, 32.7645],
      [-9.3228, 32.7712],
      [-9.3155, 32.7772],
      [-9.304, 32.788],
      [-9.288, 32.804],
    ],
  },
  {
    id: 'tazara-freight-spur',
    name: 'TAZARA Freight Yard Spur',
    kind: 'railway',
    minZoom: 13.2,
    points: [
      [-9.3376, 32.7584],
      [-9.346, 32.769],
      [-9.355, 32.779],
      [-9.3612, 32.7854], // Nakonde Railway Station (TAZARA Freight)
      [-9.369, 32.794],
    ],
  },
];

/**
 * Landcover polygons: urban footprints, greenbelts/hills, school/hospital campuses, industrial yards.
 */
export const MAP_LANDCOVER_POLYGONS: MapPolygonFeature[] = [
  // Greenbelts & agricultural hills
  {
    id: 'green-nakonde-west-hills',
    kind: 'park',
    minZoom: 11,
    points: [
      [-9.318, 32.728],
      [-9.314, 32.748],
      [-9.331, 32.751],
      [-9.342, 32.745],
      [-9.339, 32.726],
    ],
  },
  {
    id: 'green-mwenzo-valley',
    kind: 'park',
    minZoom: 11,
    points: [
      [-9.328, 32.784],
      [-9.325, 32.808],
      [-9.349, 32.811],
      [-9.354, 32.789],
    ],
  },
  {
    id: 'green-waitwika-farmlands',
    kind: 'park',
    minZoom: 11.5,
    points: [
      [-9.355, 32.768],
      [-9.356, 32.786],
      [-9.374, 32.789],
      [-9.376, 32.769],
    ],
  },
  {
    id: 'green-tunduma-north-ridge',
    kind: 'park',
    minZoom: 11,
    points: [
      [-9.295, 32.755],
      [-9.293, 32.782],
      [-9.307, 32.784],
      [-9.311, 32.758],
    ],
  },
  // Urban built-up footprints (subtle warm-gray Google Maps style built-up shading)
  {
    id: 'urban-nakonde-cbd',
    kind: 'urban',
    minZoom: 11.5,
    points: [
      [-9.3335, 32.7615],
      [-9.3325, 32.7748],
      [-9.3495, 32.7765],
      [-9.3532, 32.7605],
      [-9.344, 32.7585],
    ],
  },
  {
    id: 'urban-border-post-zone',
    kind: 'industrial',
    minZoom: 12.2,
    points: [
      [-9.3252, 32.7668],
      [-9.3242, 32.7755],
      [-9.3328, 32.7752],
      [-9.3338, 32.7662],
    ],
  },
  {
    id: 'urban-truck-park-yard',
    kind: 'industrial',
    minZoom: 12.8,
    points: [
      [-9.3315, 32.7608],
      [-9.3312, 32.7664],
      [-9.3368, 32.7664],
      [-9.3368, 32.7605],
    ],
  },
  {
    id: 'urban-tunduma-center',
    kind: 'urban',
    minZoom: 11.5,
    points: [
      [-9.307, 32.772],
      [-9.306, 32.791],
      [-9.323, 32.788],
      [-9.3235, 32.7725],
    ],
  },
  {
    id: 'urban-katozi',
    kind: 'urban',
    minZoom: 12.6,
    points: [
      [-9.3505, 32.7535],
      [-9.3505, 32.7612],
      [-9.3585, 32.7605],
      [-9.3585, 32.753],
    ],
  },
  {
    id: 'urban-ntindi',
    kind: 'urban',
    minZoom: 12.6,
    points: [
      [-9.3455, 32.7775],
      [-9.3455, 32.7862],
      [-9.3535, 32.7858],
      [-9.3535, 32.7772],
    ],
  },
  // Institutional campuses (Hospital, Schools, Mission)
  {
    id: 'campus-hospital',
    name: 'District Hospital Grounds',
    kind: 'campus',
    minZoom: 13.5,
    points: [
      [-9.3496, 32.7602],
      [-9.3496, 32.7634],
      [-9.3526, 32.7634],
      [-9.3526, 32.7602],
    ],
  },
  {
    id: 'campus-secondary-school',
    name: 'Nakonde Secondary Campus',
    kind: 'campus',
    minZoom: 13.5,
    points: [
      [-9.3568, 32.7712],
      [-9.3568, 32.7752],
      [-9.3602, 32.7752],
      [-9.3602, 32.7712],
    ],
  },
  {
    id: 'campus-mwenzo-mission',
    name: 'Mwenzo Mission',
    kind: 'campus',
    minZoom: 13.2,
    points: [
      [-9.3345, 32.7875],
      [-9.3345, 32.7918],
      [-9.3385, 32.7918],
      [-9.3385, 32.7875],
    ],
  },
  {
    id: 'campus-trades-college',
    name: 'Trades & College Campus',
    kind: 'campus',
    minZoom: 13.5,
    points: [
      [-9.3622, 32.7776],
      [-9.3622, 32.7815],
      [-9.3658, 32.7815],
      [-9.3658, 32.7776],
    ],
  },
];

/**
 * Full Nakonde–Tunduma hierarchical road network matching the embedded map geography.
 */
export const MAP_ROADS: MapPolylineFeature[] = [
  // PRIMARY HIGHWAY: Great North Road (T2 Zambia -> T1 Tanzania)
  {
    id: 'great-north-road-t2',
    name: 'Great North Rd',
    shield: 'T2',
    kind: 'highway',
    minZoom: 10,
    points: [
      [-9.392, 32.742],
      [-9.3735, 32.7525],
      [-9.3658, 32.7536], // Wulondo Checkpoint
      [-9.3595, 32.7576],
      [-9.3545, 32.761], // Mount Meru Fuel
      [-9.3498, 32.7628],
      [-9.3462, 32.7642], // Puma Fuel
      [-9.3414, 32.7648], // Nakonde Bus Station
      [-9.3395, 32.766], // Shoprite
      [-9.3375, 32.7684], // Police / ZANACO
      [-9.3348, 32.7704], // Total Fuel
      [-9.3292, 32.7708], // Immigration
      [-9.3278, 32.7715], // ZRA Border Post
      [-9.3245, 32.7736], // Border Line
    ],
  },
  {
    id: 'tanzam-highway-t1',
    name: 'Tanzam Hwy',
    shield: 'T1',
    kind: 'highway',
    minZoom: 10,
    points: [
      [-9.3245, 32.7736],
      [-9.3212, 32.7758], // Tunduma Border Side
      [-9.317, 32.7784],
      [-9.3132, 32.781], // Tunduma Town Center
      [-9.3065, 32.7865],
      [-9.298, 32.7945],
      [-9.286, 32.808],
    ],
  },
  // SECONDARY ARTERIALS
  {
    id: 'tunduma-sumbawanga-t9',
    name: 'Sumbawanga Rd',
    shield: 'T9',
    kind: 'arterial',
    minZoom: 11.5,
    points: [
      [-9.3132, 32.781],
      [-9.308, 32.7735],
      [-9.301, 32.764],
      [-9.291, 32.751],
      [-9.279, 32.738],
    ],
  },
  {
    id: 'mwenzo-mission-road',
    name: 'Mwenzo Rd',
    kind: 'arterial',
    minZoom: 12,
    points: [
      [-9.3388, 32.7684],
      [-9.3402, 32.7725],
      [-9.3422, 32.7775],
      [-9.3395, 32.7835],
      [-9.3365, 32.7895], // Mwenzo
      [-9.334, 32.799],
      [-9.331, 32.812],
    ],
  },
  {
    id: 'mbala-katozi-road',
    name: 'Katozi – Mbala Rd',
    kind: 'arterial',
    minZoom: 12,
    points: [
      [-9.3462, 32.7642],
      [-9.3485, 32.7605],
      [-9.3545, 32.7582], // Katozi
      [-9.3555, 32.748],
      [-9.353, 32.735],
      [-9.348, 32.718],
    ],
  },
  {
    id: 'ntindi-tazara-road',
    name: 'Ntindi – TAZARA Rd',
    kind: 'arterial',
    minZoom: 12.2,
    points: [
      [-9.3422, 32.7662], // Market
      [-9.3446, 32.772], // New Town
      [-9.3472, 32.7775],
      [-9.3492, 32.7815], // Ntindi
      [-9.3545, 32.7845],
      [-9.3612, 32.7854], // TAZARA Railway Station
      [-9.364, 32.7795], // Trades College
      [-9.361, 32.7755], // Waitwika
    ],
  },
  {
    id: 'ikawa-turnoff-road',
    name: 'Ikawa Rd',
    kind: 'arterial',
    minZoom: 12.2,
    points: [
      [-9.3658, 32.7536],
      [-9.3695, 32.759],
      [-9.3735, 32.764], // Ikawa
      [-9.376, 32.774],
      [-9.372, 32.784],
    ],
  },
  // COLLECTOR ROADS
  {
    id: 'truck-park-bypass',
    name: 'Truck Park Bypass',
    kind: 'collector',
    minZoom: 12.6,
    points: [
      [-9.3395, 32.766],
      [-9.3376, 32.7625],
      [-9.3335, 32.764], // Nakonde Truck Park
      [-9.3292, 32.7668],
      [-9.3278, 32.7715],
    ],
  },
  {
    id: 'tazara-station-access',
    name: 'Station Rd',
    kind: 'collector',
    minZoom: 12.8,
    points: [
      [-9.3414, 32.7648],
      [-9.3395, 32.7615],
      [-9.3376, 32.7584], // TAZARA Nakonde Station
      [-9.335, 32.754],
      [-9.332, 32.749],
    ],
  },
  {
    id: 'hospital-council-loop',
    name: 'Hospital Rd',
    kind: 'collector',
    minZoom: 12.8,
    points: [
      [-9.3455, 32.7634], // Council Offices
      [-9.3485, 32.763],
      [-9.3512, 32.7618], // District Hospital
      [-9.352, 32.7665],
      [-9.3492, 32.7688], // Primary School
      [-9.3468, 32.7712], // Churches
      [-9.3441, 32.7695], // ZESCO
    ],
  },
  {
    id: 'secondary-school-road',
    name: 'School Ave',
    kind: 'collector',
    minZoom: 13.0,
    points: [
      [-9.3492, 32.7688],
      [-9.3526, 32.7715],
      [-9.3585, 32.7732], // Nakonde Secondary School
      [-9.361, 32.7755], // Waitwika
    ],
  },
  {
    id: 'st-marys-link',
    name: 'St. Marys Rd',
    kind: 'collector',
    minZoom: 13.2,
    points: [
      [-9.3468, 32.7712],
      [-9.3502, 32.7745],
      [-9.3526, 32.7765], // St. Marys
      [-9.3555, 32.7795],
      [-9.358, 32.7835],
    ],
  },
  {
    id: 'border-view-east-road',
    name: 'Border View Rd',
    kind: 'collector',
    minZoom: 13.2,
    points: [
      [-9.3348, 32.7704],
      [-9.3318, 32.7735], // Border View Lodge
      [-9.3302, 32.7772],
      [-9.3342, 32.7798],
      [-9.3402, 32.7775],
    ],
  },
  {
    id: 'tunduma-market-loop',
    name: 'Tunduma Market Rd',
    kind: 'collector',
    minZoom: 12.8,
    points: [
      [-9.3212, 32.7758],
      [-9.319, 32.7815],
      [-9.3145, 32.7852],
      [-9.3105, 32.7845],
      [-9.3132, 32.781],
    ],
  },
  // LOCAL TOWN STREETS (Visible at medium/close zoom)
  {
    id: 'market-ring-north',
    name: 'Market St',
    kind: 'local',
    minZoom: 13.6,
    points: [
      [-9.3414, 32.7648],
      [-9.3418, 32.7668],
      [-9.3426, 32.7685],
      [-9.3432, 32.7712],
    ],
  },
  {
    id: 'market-ring-south',
    name: 'Taxi Rank Ln',
    kind: 'local',
    minZoom: 13.6,
    points: [
      [-9.3436, 32.7652],
      [-9.343, 32.767],
      [-9.3441, 32.7695],
      [-9.3458, 32.7704],
    ],
  },
  {
    id: 'post-office-lane',
    name: 'Post Office Rd',
    kind: 'local',
    minZoom: 13.8,
    points: [
      [-9.3395, 32.766],
      [-9.3402, 32.7676],
      [-9.3412, 32.7698],
      [-9.3422, 32.7722],
    ],
  },
  {
    id: 'mosque-old-nakonde-st',
    name: 'Old Nakonde St',
    kind: 'local',
    minZoom: 13.8,
    points: [
      [-9.339, 32.7632],
      [-9.3425, 32.7622],
      [-9.346, 32.7615],
      [-9.3492, 32.761],
    ],
  },
  {
    id: 'old-nakonde-cross-1',
    kind: 'local',
    minZoom: 14.2,
    points: [
      [-9.3442, 32.7595],
      [-9.3442, 32.7645],
    ],
  },
  {
    id: 'old-nakonde-cross-2',
    kind: 'local',
    minZoom: 14.2,
    points: [
      [-9.3472, 32.7592],
      [-9.3472, 32.7642],
    ],
  },
  {
    id: 'new-town-grid-1',
    name: 'New Town Cres',
    kind: 'local',
    minZoom: 13.8,
    points: [
      [-9.3428, 32.773],
      [-9.3442, 32.7748],
      [-9.3472, 32.775],
      [-9.3485, 32.7725],
    ],
  },
  {
    id: 'new-town-grid-2',
    kind: 'local',
    minZoom: 14.2,
    points: [
      [-9.3415, 32.7742],
      [-9.3465, 32.7768],
    ],
  },
  {
    id: 'civic-motel-street',
    name: 'Civic Rd',
    kind: 'local',
    minZoom: 13.8,
    points: [
      [-9.3462, 32.7642],
      [-9.3478, 32.7666],
      [-9.3478, 32.7705],
    ],
  },
  {
    id: 'bank-row-street',
    name: 'Banking Ave',
    kind: 'local',
    minZoom: 13.8,
    points: [
      [-9.3358, 32.7675],
      [-9.3362, 32.7698],
      [-9.3375, 32.7718],
      [-9.3392, 32.7732],
    ],
  },
  {
    id: 'customs-yard-lane-1',
    kind: 'local',
    minZoom: 14.4,
    points: [
      [-9.3282, 32.7685],
      [-9.3282, 32.7738],
    ],
  },
  {
    id: 'customs-yard-lane-2',
    kind: 'local',
    minZoom: 14.4,
    points: [
      [-9.3304, 32.7682],
      [-9.3304, 32.7735],
    ],
  },
  {
    id: 'tunduma-local-1',
    kind: 'local',
    minZoom: 14.0,
    points: [
      [-9.3168, 32.7748],
      [-9.3162, 32.7832],
    ],
  },
  {
    id: 'tunduma-local-2',
    kind: 'local',
    minZoom: 14.0,
    points: [
      [-9.3125, 32.7755],
      [-9.3118, 32.7858],
    ],
  },
  {
    id: 'katozi-feeder-1',
    kind: 'track',
    minZoom: 14.2,
    points: [
      [-9.3522, 32.7552],
      [-9.3575, 32.7568],
    ],
  },
  {
    id: 'ntindi-feeder-1',
    kind: 'track',
    minZoom: 14.2,
    points: [
      [-9.3468, 32.78],
      [-9.352, 32.7828],
    ],
  },
];

/**
 * Generates realistic architectural building blocks around Nakonde CBD, Market, Border Post,
 * Hospital, Bus Terminal, and Tunduma Center for crisp street-level zoom detail (zoom >= 15.1).
 */
function rectBuilding(
  id: string,
  lat: number,
  lng: number,
  dLat: number,
  dLng: number,
  minZoom = 15.1
): MapPolygonFeature {
  return {
    id,
    kind: 'building',
    minZoom,
    points: [
      [lat - dLat / 2, lng - dLng / 2],
      [lat - dLat / 2, lng + dLng / 2],
      [lat + dLat / 2, lng + dLng / 2],
      [lat + dLat / 2, lng - dLng / 2],
    ],
  };
}

export const MAP_BUILDING_FOOTPRINTS: MapPolygonFeature[] = [
  // ZRA One-Stop Border Post & Immigration buildings
  rectBuilding('bld-zra-main', -9.3278, 32.7711, 0.00065, 0.00095, 14.8),
  rectBuilding('bld-zra-north', -9.3266, 32.7722, 0.0005, 0.00085, 14.8),
  rectBuilding('bld-immig', -9.3292, 32.7704, 0.00045, 0.00075, 14.9),
  rectBuilding('bld-tunduma-gate', -9.3212, 32.7756, 0.0006, 0.0009, 14.8),
  rectBuilding('bld-border-lodge', -9.3318, 32.7736, 0.00048, 0.00072, 15.0),
  // Nakonde Market & Bus Station commercial core
  rectBuilding('bld-market-a', -9.342, 32.7661, 0.00055, 0.00075, 14.8),
  rectBuilding('bld-market-b', -9.3426, 32.7664, 0.00045, 0.00068, 14.9),
  rectBuilding('bld-bus-term', -9.3413, 32.7646, 0.00058, 0.00082, 14.8),
  rectBuilding('bld-shoprite', -9.3395, 32.7659, 0.00062, 0.00088, 14.8),
  rectBuilding('bld-choppies', -9.3408, 32.7653, 0.00045, 0.00062, 15.0),
  rectBuilding('bld-post-office', -9.3402, 32.7676, 0.00042, 0.00055, 15.0),
  rectBuilding('bld-police-hq', -9.3388, 32.7685, 0.00055, 0.00075, 14.9),
  rectBuilding('bld-zanaco', -9.3375, 32.7692, 0.00042, 0.00058, 15.0),
  rectBuilding('bld-fnb', -9.3362, 32.7698, 0.00042, 0.00058, 15.0),
  rectBuilding('bld-total-canopy', -9.3348, 32.7704, 0.00038, 0.00055, 15.0),
  rectBuilding('bld-puma-canopy', -9.3462, 32.7642, 0.00038, 0.00055, 15.0),
  // Hospital & Council Civic Buildings
  rectBuilding('bld-hosp-1', -9.3508, 32.7615, 0.00052, 0.00092, 14.8),
  rectBuilding('bld-hosp-2', -9.3517, 32.7621, 0.00045, 0.00078, 14.9),
  rectBuilding('bld-council', -9.3455, 32.7634, 0.00052, 0.00074, 14.9),
  rectBuilding('bld-zesco', -9.3441, 32.7695, 0.00042, 0.00058, 15.1),
  rectBuilding('bld-motel', -9.3478, 32.7666, 0.00052, 0.00074, 15.0),
  rectBuilding('bld-royal-lodge', -9.3458, 32.7704, 0.00045, 0.00062, 15.1),
  rectBuilding('bld-new-lodge', -9.3446, 32.772, 0.00048, 0.00064, 15.1),
  // TAZARA Terminals & Truck Park warehouses
  rectBuilding('bld-tazara-west', -9.3376, 32.7584, 0.00062, 0.00095, 14.8),
  rectBuilding('bld-tazara-east', -9.3612, 32.7854, 0.00065, 0.00105, 14.8),
  rectBuilding('bld-truck-wh1', -9.3332, 32.7634, 0.00055, 0.0011, 14.9),
  rectBuilding('bld-truck-wh2', -9.3344, 32.7638, 0.00048, 0.00095, 15.0),
  // Schools & Churches
  rectBuilding('bld-sec-school-1', -9.3582, 32.7728, 0.00045, 0.00095, 15.0),
  rectBuilding('bld-sec-school-2', -9.359, 32.7735, 0.00042, 0.00085, 15.0),
  rectBuilding('bld-prim-school', -9.3492, 32.7688, 0.00048, 0.00082, 15.0),
  rectBuilding('bld-church', -9.3468, 32.7712, 0.00042, 0.00058, 15.1),
  rectBuilding('bld-mosque', -9.339, 32.7632, 0.00042, 0.00055, 15.1),
  // Tunduma Town commercial blocks
  rectBuilding('bld-tunduma-1', -9.3132, 32.781, 0.00058, 0.00088, 14.9),
  rectBuilding('bld-tunduma-2', -9.3144, 32.7822, 0.0005, 0.00075, 15.0),
  rectBuilding('bld-tunduma-3', -9.3122, 32.7798, 0.00048, 0.00072, 15.0),
  // Fine residential plot blocks across Old Nakonde & New Town (visible on deep zoom)
  rectBuilding('bld-res-1', -9.3434, 32.7618, 0.00032, 0.00042, 15.4),
  rectBuilding('bld-res-2', -9.3446, 32.7612, 0.00032, 0.00042, 15.4),
  rectBuilding('bld-res-3', -9.3466, 32.7618, 0.00034, 0.00044, 15.4),
  rectBuilding('bld-res-4', -9.3435, 32.7745, 0.00034, 0.00045, 15.4),
  rectBuilding('bld-res-5', -9.3449, 32.7752, 0.00034, 0.00045, 15.4),
  rectBuilding('bld-res-6', -9.3462, 32.7742, 0.00032, 0.00044, 15.4),
  rectBuilding('bld-res-7', -9.3412, 32.7712, 0.00034, 0.00048, 15.3),
  rectBuilding('bld-res-8', -9.3432, 32.7686, 0.00034, 0.00046, 15.3),
];

/**
 * Geographic area, country, town, and neighborhood labels matching the Nakonde–Tunduma reference map.
 */
export const MAP_AREA_LABELS: MapAreaLabel[] = [
  { id: 'lbl-zambia', text: 'ZAMBIA', lat: -9.354, lng: 32.742, kind: 'country', minZoom: 10, maxZoom: 14.3 },
  { id: 'lbl-tanzania', text: 'TANZANIA', lat: -9.304, lng: 32.796, kind: 'country', minZoom: 10, maxZoom: 14.3 },
  { id: 'lbl-nakonde', text: 'Nakonde', lat: -9.3422, lng: 32.7664, kind: 'town', minZoom: 10, maxZoom: 15.6 },
  { id: 'lbl-tunduma', text: 'Tunduma', lat: -9.3135, lng: 32.7812, kind: 'town', minZoom: 10, maxZoom: 15.6 },
  { id: 'lbl-old-nakonde', text: 'Old Nakonde', lat: -9.346, lng: 32.7606, kind: 'suburb', minZoom: 13.2 },
  { id: 'lbl-new-town', text: 'New Town', lat: -9.3442, lng: 32.7752, kind: 'suburb', minZoom: 13.2 },
  { id: 'lbl-katozi', text: 'Katozi', lat: -9.3545, lng: 32.7575, kind: 'suburb', minZoom: 12.2 },
  { id: 'lbl-ntindi', text: 'Ntindi', lat: -9.3492, lng: 32.782, kind: 'suburb', minZoom: 12.2 },
  { id: 'lbl-mwenzo', text: 'Mwenzo', lat: -9.3365, lng: 32.7895, kind: 'suburb', minZoom: 12.0 },
  { id: 'lbl-waitwika', text: 'Waitwika', lat: -9.3612, lng: 32.7755, kind: 'suburb', minZoom: 12.4 },
  { id: 'lbl-ikawa', text: 'Ikawa', lat: -9.3735, lng: 32.764, kind: 'suburb', minZoom: 12.0 },
  { id: 'lbl-wulondo', text: 'Wulondo', lat: -9.3658, lng: 32.7536, kind: 'suburb', minZoom: 12.2 },
  { id: 'lbl-truck-park-zone', text: 'ZRA Truck Park', lat: -9.3338, lng: 32.7636, kind: 'zone', minZoom: 13.4 },
  { id: 'lbl-border-zone', text: 'One-Stop Border', lat: -9.3272, lng: 32.7716, kind: 'zone', minZoom: 13.2 },
  { id: 'lbl-nakonde-stream', text: 'Nakonde Stream', lat: -9.336, lng: 32.789, kind: 'water', minZoom: 13.6 },
];
