import type { LatLngLiteral } from '../types';

export interface WorldLandPolygon {
  id: string;
  name: string;
  kind: 'continent' | 'lake' | 'country_highlight';
  minZoom: number;
  maxZoom?: number;
  points: [number, number][]; // [lat, lng]
}

export interface WorldCorridorLine {
  id: string;
  name: string;
  kind: 'border' | 'regional_highway';
  minZoom: number;
  maxZoom?: number;
  points: [number, number][];
}

export interface WorldCityMarker {
  id: string;
  name: string;
  country: string;
  lat: number;
  lng: number;
  tier: 'world' | 'africa' | 'regional';
  minZoom: number;
  maxZoom?: number;
}

/**
 * Simplified high-accuracy vector continents & major landmasses for full World Map zoom (Z2.0 – Z11.5).
 */
export const WORLD_CONTINENTS: WorldLandPolygon[] = [
  {
    id: 'cont-africa',
    name: 'AFRICA',
    kind: 'continent',
    minZoom: 1,
    maxZoom: 11.8,
    points: [
      [35.8, -5.8], [37.2, 10.2], [32.8, 13.2], [31.5, 25.1], [31.2, 32.3],
      [27.8, 34.4], [22.0, 36.9], [15.6, 39.5], [11.8, 43.3], [11.9, 51.3],
      [4.5, 48.0], [2.0, 45.3], [-1.5, 41.6], [-4.7, 39.3], [-6.8, 39.3],
      [-10.5, 40.6], [-15.0, 40.7], [-19.8, 34.9], [-25.9, 32.6], [-29.8, 31.0],
      [-34.0, 25.6], [-34.8, 20.0], [-33.9, 18.4], [-28.6, 16.4], [-22.9, 14.5],
      [-17.2, 11.8], [-12.5, 13.4], [-6.0, 12.2], [-1.0, 9.3], [3.9, 9.7],
      [6.4, 3.4], [4.9, -2.0], [4.4, -7.5], [6.3, -10.8], [10.9, -15.4],
      [14.7, -17.4], [21.0, -17.0], [27.9, -13.0], [33.6, -7.6],
    ],
  },
  {
    id: 'cont-madagascar',
    name: 'Madagascar',
    kind: 'continent',
    minZoom: 1,
    maxZoom: 10.5,
    points: [
      [-12.0, 49.3], [-15.4, 50.4], [-20.0, 48.9], [-25.2, 47.0],
      [-25.5, 45.1], [-22.0, 43.3], [-16.0, 44.5], [-13.5, 48.2],
    ],
  },
  {
    id: 'cont-europe',
    name: 'EUROPE',
    kind: 'continent',
    minZoom: 1,
    maxZoom: 8.5,
    points: [
      [36.0, -9.0], [43.5, -9.2], [48.5, -4.5], [51.0, 2.0], [54.0, 8.5],
      [57.8, 10.5], [63.5, 10.0], [70.5, 25.0], [69.0, 38.0], [66.0, 44.0],
      [60.0, 58.0], [50.0, 50.0], [46.5, 40.0], [41.2, 29.0], [37.5, 24.0],
      [40.0, 18.5], [45.0, 13.5], [43.5, 7.0], [40.5, 0.5], [36.2, -5.4],
    ],
  },
  {
    id: 'cont-uk',
    name: 'UK',
    kind: 'continent',
    minZoom: 1,
    maxZoom: 8.0,
    points: [
      [50.1, -5.5], [53.4, -3.2], [58.6, -3.0], [57.5, -1.8], [52.8, 1.7], [50.8, 0.2],
    ],
  },
  {
    id: 'cont-asia',
    name: 'ASIA',
    kind: 'continent',
    minZoom: 1,
    maxZoom: 8.5,
    points: [
      [41.2, 29.0], [46.5, 40.0], [50.0, 50.0], [60.0, 58.0], [69.0, 68.0],
      [73.0, 104.0], [70.0, 140.0], [66.0, 170.0], [54.0, 156.0], [43.0, 135.0],
      [35.0, 129.0], [31.0, 121.5], [22.0, 114.0], [10.0, 106.0], [1.3, 103.8],
      [7.0, 99.5], [16.5, 96.0], [22.0, 89.0], [8.1, 77.5], [20.0, 72.8],
      [25.0, 66.5], [26.0, 56.5], [22.5, 59.8], [12.8, 45.0], [20.0, 40.5],
      [29.5, 34.9], [36.5, 36.0], [38.5, 26.5],
    ],
  },
  {
    id: 'cont-japan',
    name: 'Japan',
    kind: 'continent',
    minZoom: 1,
    maxZoom: 8.0,
    points: [
      [31.5, 130.5], [35.5, 139.8], [41.5, 141.0], [44.5, 145.0], [43.0, 140.0], [34.5, 132.0],
    ],
  },
  {
    id: 'cont-australia',
    name: 'AUSTRALIA',
    kind: 'continent',
    minZoom: 1,
    maxZoom: 8.5,
    points: [
      [-12.4, 130.8], [-11.0, 142.5], [-19.0, 146.5], [-28.0, 153.5],
      [-37.5, 150.0], [-38.5, 141.0], [-34.5, 135.0], [-32.0, 126.0],
      [-35.0, 117.8], [-32.0, 115.7], [-22.0, 114.0], [-16.0, 123.5],
    ],
  },
  {
    id: 'cont-north-america',
    name: 'NORTH AMERICA',
    kind: 'continent',
    minZoom: 1,
    maxZoom: 8.5,
    points: [
      [70.0, -162.0], [70.0, -130.0], [64.0, -90.0], [53.0, -56.0],
      [44.5, -63.5], [40.7, -74.0], [30.0, -81.4], [25.2, -80.4],
      [29.5, -90.0], [26.0, -97.2], [18.5, -94.0], [14.5, -83.5],
      [8.5, -79.5], [14.0, -92.0], [20.5, -105.5], [32.5, -117.1],
      [40.5, -124.4], [49.0, -125.0], [60.0, -149.0], [58.0, -162.0],
    ],
  },
  {
    id: 'cont-greenland',
    name: 'Greenland',
    kind: 'continent',
    minZoom: 1,
    maxZoom: 7.5,
    points: [
      [60.0, -44.0], [68.0, -32.0], [81.0, -20.0], [82.0, -48.0], [74.0, -58.0], [64.0, -52.0],
    ],
  },
  {
    id: 'cont-south-america',
    name: 'SOUTH AMERICA',
    kind: 'continent',
    minZoom: 1,
    maxZoom: 8.5,
    points: [
      [11.0, -75.0], [10.5, -62.0], [2.0, -50.0], [-5.8, -35.2],
      [-15.0, -39.0], [-23.0, -43.2], [-34.5, -53.5], [-42.0, -64.5],
      [-54.5, -68.0], [-52.0, -75.0], [-40.0, -73.5], [-18.5, -70.5],
      [-5.0, -81.3], [3.5, -77.5],
    ],
  },
  // Zambia subtle territorial highlight visible at regional Africa zoom (Z4.5 – Z10.8)
  {
    id: 'country-zambia',
    name: 'ZAMBIA',
    kind: 'country_highlight',
    minZoom: 4.5,
    maxZoom: 10.9,
    points: [
      [-8.25, 30.7], [-8.85, 31.6], [-9.33, 32.77], [-9.7, 33.4],
      [-12.2, 33.4], [-14.0, 32.9], [-15.0, 30.4], [-16.0, 28.8],
      [-17.9, 25.8], [-17.5, 23.4], [-16.2, 22.0], [-13.0, 22.0],
      [-11.0, 24.0], [-12.2, 27.5], [-13.3, 29.8], [-11.8, 28.5],
      [-9.5, 28.6], [-8.4, 29.0],
    ],
  },
];

/**
 * Great Rift & Central African Lakes for unmistakable regional realism around Zambia & Tanzania.
 */
export const REGIONAL_LAKES: WorldLandPolygon[] = [
  {
    id: 'lake-tanganyika',
    name: 'Lake Tanganyika',
    kind: 'lake',
    minZoom: 3.5,
    maxZoom: 11.6,
    points: [
      [-3.4, 29.1], [-4.8, 29.6], [-6.2, 29.8], [-7.6, 30.6],
      [-8.75, 31.15], [-8.65, 30.65], [-7.4, 30.1], [-5.8, 29.2], [-4.2, 29.0],
    ],
  },
  {
    id: 'lake-malawi',
    name: 'Lake Malawi',
    kind: 'lake',
    minZoom: 3.5,
    maxZoom: 11.4,
    points: [
      [-9.55, 33.95], [-10.3, 34.55], [-11.8, 34.8], [-13.8, 35.15],
      [-14.3, 34.7], [-13.4, 34.35], [-11.5, 34.25], [-10.1, 33.95],
    ],
  },
  {
    id: 'lake-rukwa',
    name: 'Lake Rukwa',
    kind: 'lake',
    minZoom: 5.2,
    maxZoom: 11.4,
    points: [
      [-7.7, 31.9], [-8.1, 32.5], [-8.55, 32.85], [-8.45, 32.35], [-7.95, 31.85],
    ],
  },
  {
    id: 'lake-victoria',
    name: 'Lake Victoria',
    kind: 'lake',
    minZoom: 3.2,
    maxZoom: 10.0,
    points: [
      [0.4, 32.4], [0.2, 34.0], [-1.2, 34.2], [-2.5, 33.5], [-2.5, 31.8], [-0.5, 31.7],
    ],
  },
  {
    id: 'lake-bangweulu',
    name: 'Lake Bangweulu',
    kind: 'lake',
    minZoom: 5.5,
    maxZoom: 11.2,
    points: [
      [-10.8, 29.6], [-11.1, 30.15], [-11.55, 30.0], [-11.35, 29.55],
    ],
  },
  {
    id: 'lake-mweru',
    name: 'Lake Mweru',
    kind: 'lake',
    minZoom: 5.5,
    maxZoom: 11.2,
    points: [
      [-8.55, 28.75], [-8.8, 29.15], [-9.45, 28.85], [-9.25, 28.45],
    ],
  },
];

/**
 * Regional Southern & East Africa borders & Trans-African Great North Highway (T2 / T1)
 * connecting Lusaka -> Mpika -> Chinsali -> Isoka -> Nakonde -> Tunduma -> Mbeya -> Dar es Salaam.
 */
export const REGIONAL_CORRIDORS: WorldCorridorLine[] = [
  {
    id: 'regional-great-north-t2-t1',
    name: 'Great North Hwy (T2 / T1)',
    kind: 'regional_highway',
    minZoom: 4.8,
    maxZoom: 11.8,
    points: [
      [-15.4167, 28.2833], // Lusaka
      [-14.4469, 28.4464], // Kabwe
      [-13.9715, 28.6699], // Kapiri Mposhi
      [-12.6667, 30.2333], // Serenje
      [-11.8343, 31.4529], // Mpika
      [-10.5414, 32.0816], // Chinsali
      [-10.1606, 32.6335], // Isoka
      [-9.3365, 32.7702], // Nakonde
      [-9.3132, 32.781], // Tunduma
      [-8.9094, 33.4608], // Mbeya
      [-7.77, 35.69], // Iringa
      [-6.8235, 37.6612], // Morogoro
      [-6.7924, 39.2083], // Dar es Salaam
    ],
  },
  {
    id: 'regional-nakonde-mbala-kasama',
    name: 'Kasama – Mbala Hwy',
    kind: 'regional_highway',
    minZoom: 6.0,
    maxZoom: 11.8,
    points: [
      [-10.2129, 31.1808], // Kasama
      [-9.38, 31.37],
      [-8.8402, 31.3659], // Mbala
      [-9.15, 32.05],
      [-9.3462, 32.7642], // Nakonde
    ],
  },
  {
    id: 'regional-tunduma-sumbawanga',
    name: 'T9 Sumbawanga Hwy',
    kind: 'regional_highway',
    minZoom: 6.2,
    maxZoom: 11.8,
    points: [
      [-9.3132, 32.781], // Tunduma
      [-8.72, 32.18],
      [-7.9667, 31.6167], // Sumbawanga
    ],
  },
  {
    id: 'regional-zm-tz-border',
    name: 'Zambia – Tanzania',
    kind: 'border',
    minZoom: 4.5,
    maxZoom: 11.4,
    points: [
      [-8.72, 31.18],
      [-8.98, 31.88],
      [-9.21, 32.55],
      [-9.3245, 32.7736],
      [-9.46, 33.08],
      [-9.72, 33.48],
    ],
  },
  {
    id: 'regional-zm-mw-border',
    name: 'Zambia – Malawi',
    kind: 'border',
    minZoom: 4.5,
    maxZoom: 11.4,
    points: [
      [-9.72, 33.48],
      [-10.6, 33.58],
      [-11.8, 33.3],
      [-13.2, 32.9],
      [-14.4, 33.2],
    ],
  },
];

/**
 * World, African, and Zambia/Tanzania cities visible progressively across zoom levels 2.0 – 11.8.
 */
export const WORLD_CITIES: WorldCityMarker[] = [
  // Global Capitals & Major Hubs (Z2.0 – Z7.5)
  { id: 'city-london', name: 'London', country: 'UK', lat: 51.5074, lng: -0.1278, tier: 'world', minZoom: 1.8, maxZoom: 8 },
  { id: 'city-newyork', name: 'New York', country: 'USA', lat: 40.7128, lng: -74.006, tier: 'world', minZoom: 1.8, maxZoom: 8 },
  { id: 'city-dubai', name: 'Dubai', country: 'UAE', lat: 25.2048, lng: 55.2708, tier: 'world', minZoom: 2.0, maxZoom: 8 },
  { id: 'city-tokyo', name: 'Tokyo', country: 'Japan', lat: 35.6762, lng: 139.6503, tier: 'world', minZoom: 1.8, maxZoom: 8 },
  { id: 'city-sydney', name: 'Sydney', country: 'Australia', lat: -33.8688, lng: 151.2093, tier: 'world', minZoom: 1.8, maxZoom: 8 },
  { id: 'city-saopaulo', name: 'São Paulo', country: 'Brazil', lat: -23.5505, lng: -46.6333, tier: 'world', minZoom: 1.8, maxZoom: 8 },
  { id: 'city-mumbai', name: 'Mumbai', country: 'India', lat: 19.076, lng: 72.8777, tier: 'world', minZoom: 2.0, maxZoom: 8 },
  { id: 'city-paris', name: 'Paris', country: 'France', lat: 48.8566, lng: 2.3522, tier: 'world', minZoom: 2.4, maxZoom: 8 },
  // Major African Cities (Z2.0 – Z10.5)
  { id: 'city-cairo', name: 'Cairo', country: 'Egypt', lat: 30.0444, lng: 31.2357, tier: 'africa', minZoom: 1.8, maxZoom: 9 },
  { id: 'city-lagos', name: 'Lagos', country: 'Nigeria', lat: 6.5244, lng: 3.3792, tier: 'africa', minZoom: 2.0, maxZoom: 9 },
  { id: 'city-nairobi', name: 'Nairobi', country: 'Kenya', lat: -1.2921, lng: 36.8219, tier: 'africa', minZoom: 2.2, maxZoom: 10 },
  { id: 'city-addis', name: 'Addis Ababa', country: 'Ethiopia', lat: 9.032, lng: 38.7469, tier: 'africa', minZoom: 2.6, maxZoom: 9 },
  { id: 'city-joburg', name: 'Johannesburg', country: 'South Africa', lat: -26.2041, lng: 28.0473, tier: 'africa', minZoom: 1.8, maxZoom: 9.5 },
  { id: 'city-capetown', name: 'Cape Town', country: 'South Africa', lat: -33.9249, lng: 18.4241, tier: 'africa', minZoom: 2.6, maxZoom: 9 },
  { id: 'city-kinshasa', name: 'Kinshasa', country: 'DRC', lat: -4.4419, lng: 15.2663, tier: 'africa', minZoom: 2.6, maxZoom: 9.5 },
  { id: 'city-harare', name: 'Harare', country: 'Zimbabwe', lat: -17.8252, lng: 31.0335, tier: 'africa', minZoom: 3.6, maxZoom: 10.5 },
  { id: 'city-dar', name: 'Dar es Salaam', country: 'Tanzania', lat: -6.7924, lng: 39.2083, tier: 'africa', minZoom: 2.5, maxZoom: 10.5 },
  { id: 'city-lusaka', name: 'Lusaka', country: 'Zambia', lat: -15.4167, lng: 28.2833, tier: 'africa', minZoom: 2.2, maxZoom: 11.0 },
  { id: 'city-lilongwe', name: 'Lilongwe', country: 'Malawi', lat: -13.9626, lng: 33.7741, tier: 'africa', minZoom: 4.5, maxZoom: 11.0 },
  // Regional Zambia & Southern Tanzania Cities around Nakonde (Z4.8 – Z11.8)
  { id: 'city-nakonde-world', name: 'Nakonde', country: 'Zambia', lat: -9.3365, lng: 32.7702, tier: 'regional', minZoom: 3.0, maxZoom: 11.6 },
  { id: 'city-tunduma-world', name: 'Tunduma', country: 'Tanzania', lat: -9.3132, lng: 32.781, tier: 'regional', minZoom: 6.5, maxZoom: 11.6 },
  { id: 'city-mbeya', name: 'Mbeya', country: 'Tanzania', lat: -8.9094, lng: 33.4608, tier: 'regional', minZoom: 5.0, maxZoom: 11.6 },
  { id: 'city-isoka', name: 'Isoka', country: 'Zambia', lat: -10.1606, lng: 32.6335, tier: 'regional', minZoom: 5.5, maxZoom: 11.6 },
  { id: 'city-chinsali', name: 'Chinsali', country: 'Zambia', lat: -10.5414, lng: 32.0816, tier: 'regional', minZoom: 5.5, maxZoom: 11.6 },
  { id: 'city-kasama', name: 'Kasama', country: 'Zambia', lat: -10.2129, lng: 31.1808, tier: 'regional', minZoom: 5.2, maxZoom: 11.6 },
  { id: 'city-mbala', name: 'Mbala', country: 'Zambia', lat: -8.8402, lng: 31.3659, tier: 'regional', minZoom: 5.8, maxZoom: 11.6 },
  { id: 'city-mpika', name: 'Mpika', country: 'Zambia', lat: -11.8343, lng: 31.4529, tier: 'regional', minZoom: 5.5, maxZoom: 11.6 },
  { id: 'city-sumbawanga', name: 'Sumbawanga', country: 'Tanzania', lat: -7.9667, lng: 31.6167, tier: 'regional', minZoom: 5.8, maxZoom: 11.6 },
  { id: 'city-ndola', name: 'Ndola', country: 'Zambia', lat: -12.9587, lng: 28.6366, tier: 'regional', minZoom: 5.2, maxZoom: 11.0 },
  { id: 'city-kitwe', name: 'Kitwe', country: 'Zambia', lat: -12.8024, lng: 28.2132, tier: 'regional', minZoom: 5.5, maxZoom: 11.0 },
  { id: 'city-livingstone', name: 'Livingstone', country: 'Zambia', lat: -17.8419, lng: 25.8543, tier: 'regional', minZoom: 5.5, maxZoom: 11.0 },
  { id: 'city-dodoma', name: 'Dodoma', country: 'Tanzania', lat: -6.163, lng: 35.7516, tier: 'regional', minZoom: 5.0, maxZoom: 10.5 },
];

export const WORLD_COUNTRY_LABELS: Array<{ text: string; lat: number; lng: number; minZoom: number; maxZoom: number }> = [
  { text: 'AFRICA', lat: 4.0, lng: 20.0, minZoom: 1.5, maxZoom: 4.4 },
  { text: 'EUROPE', lat: 51.0, lng: 14.0, minZoom: 1.5, maxZoom: 4.8 },
  { text: 'ASIA', lat: 42.0, lng: 92.0, minZoom: 1.5, maxZoom: 4.8 },
  { text: 'NORTH AMERICA', lat: 46.0, lng: -102.0, minZoom: 1.5, maxZoom: 4.8 },
  { text: 'SOUTH AMERICA', lat: -15.0, lng: -58.0, minZoom: 1.5, maxZoom: 4.8 },
  { text: 'AUSTRALIA', lat: -25.0, lng: 134.0, minZoom: 1.5, maxZoom: 4.8 },
  { text: 'ZAMBIA', lat: -13.4, lng: 27.9, minZoom: 4.2, maxZoom: 9.8 },
  { text: 'TANZANIA', lat: -6.4, lng: 34.8, minZoom: 4.2, maxZoom: 9.8 },
  { text: 'MALAWI', lat: -13.2, lng: 34.1, minZoom: 4.8, maxZoom: 9.8 },
  { text: 'D.R. CONGO', lat: -4.0, lng: 23.6, minZoom: 4.2, maxZoom: 8.5 },
  { text: 'MOZAMBIQUE', lat: -17.5, lng: 35.5, minZoom: 4.6, maxZoom: 8.5 },
  { text: 'ZIMBABWE', lat: -19.0, lng: 29.8, minZoom: 4.6, maxZoom: 8.5 },
  { text: 'KENYA', lat: 0.4, lng: 37.9, minZoom: 4.4, maxZoom: 8.5 },
];

export function isPointInNakondeCorridor(point: LatLngLiteral): boolean {
  return (
    point.lat >= -9.45 &&
    point.lat <= -9.2 &&
    point.lng >= 32.65 &&
    point.lng <= 32.9
  );
}
