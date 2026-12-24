import carComfortImg from '../assets/images/car_comfort_1797348378263.jpg';
import carEconomyImg from '../assets/images/car_economy_1797348377467.jpg';
import carExecutiveImg from '../assets/images/car_executive_1797348378953.jpg';
import driverPortraitImg from '../assets/images/driver_portrait_nakonde_1797337231621.jpg';
import motoBudgetImg from '../assets/images/moto_budget_1797348379353.jpg';
import motoExpressImg from '../assets/images/moto_express_1797348379072.jpg';
import nakondeSedanImg from '../assets/images/nakonde_taxi_sedan_1797337232603.jpg';
import truckCanterImg from '../assets/images/truck_canter_1797531732904.jpg';
import truckHeavyImg from '../assets/images/truck_heavy_1797531735034.jpg';
import truckPickupImg from '../assets/images/truck_pickup_1797531735494.jpg';
import type {
  AppConfig,
  DriverPublic,
  HomepageAdvert,
  LatLngLiteral,
  NakondePlace,
  PaymentMode,
  PricingSettings,
  RideCategory,
  RideRecord,
  SubscriptionPlan,
  VehicleType,
  WeeklyDriverRank,
} from '../types';

export const MAIN_ADMIN_EMAIL = 'bexpressnakonde@gmail.com';
export const ADMIN_CONTACT_PHONE = '0968598940';

export interface RideCategoryMeta {
  id: RideCategory;
  vehicleType: VehicleType;
  name: string;
  tierLabel: string;
  description: string;
  seats: string;
  image: string;
  sortOrder: number;
}

export const VEHICLE_CATEGORY_IMAGES: Record<RideCategory, string> = {
  car_economy: carEconomyImg,
  car_comfort: carComfortImg,
  car_executive: carExecutiveImg,
  moto_budget: motoBudgetImg,
  moto_express: motoExpressImg,
  truck_pickup: truckPickupImg,
  truck_canter: truckCanterImg,
  truck_heavy: truckHeavyImg,
};

export function formatVehicleTypeLabel(type?: VehicleType): string {
  if (type === 'truck') return 'Ride Truck';
  if (type === 'motorcycle') return 'Motorbike';
  return 'Taxi Car';
}

export const RIDE_CATEGORIES: RideCategoryMeta[] = [
  {
    id: 'moto_budget',
    vehicleType: 'motorcycle',
    name: 'Budget Motorbike',
    tierLabel: 'Cheapest Moto',
    description: 'Affordable everyday 125cc motorbike across Nakonde',
    seats: '1 rider',
    image: VEHICLE_CATEGORY_IMAGES.moto_budget,
    sortOrder: 1,
  },
  {
    id: 'moto_express',
    vehicleType: 'motorcycle',
    name: 'Express Motorbike',
    tierLabel: 'Premium Moto',
    description: 'Fast, comfortable 250cc express bike for quick border runs',
    seats: '1 rider',
    image: VEHICLE_CATEGORY_IMAGES.moto_express,
    sortOrder: 2,
  },
  {
    id: 'car_economy',
    vehicleType: 'car',
    name: 'Economy Car',
    tierLabel: 'Cheapest Car',
    description: 'Compact budget hatchback for everyday Nakonde rides',
    seats: '4 seats',
    image: VEHICLE_CATEGORY_IMAGES.car_economy,
    sortOrder: 1,
  },
  {
    id: 'car_comfort',
    vehicleType: 'car',
    name: 'Comfort Sedan',
    tierLabel: 'Standard',
    description: 'Spacious air-conditioned sedan for town & border trips',
    seats: '4 seats',
    image: VEHICLE_CATEGORY_IMAGES.car_comfort,
    sortOrder: 2,
  },
  {
    id: 'car_executive',
    vehicleType: 'car',
    name: 'Executive SUV',
    tierLabel: 'Most Premium',
    description: 'Luxury VIP SUV for maximum comfort & luggage space',
    seats: '5 seats',
    image: VEHICLE_CATEGORY_IMAGES.car_executive,
    sortOrder: 3,
  },
  {
    id: 'truck_pickup',
    vehicleType: 'truck',
    name: 'Pickup Utility Truck',
    tierLabel: 'Light Cargo · 1 Ton',
    description: 'Single-cab utility pickup for bags, appliances & town goods delivery',
    seats: '1 Ton · Cargo',
    image: VEHICLE_CATEGORY_IMAGES.truck_pickup,
    sortOrder: 1,
  },
  {
    id: 'truck_canter',
    vehicleType: 'truck',
    name: 'Canter Cargo Truck',
    tierLabel: 'Medium Cargo · 3 Ton',
    description: 'Dropside Canter cargo truck for furniture, market produce & house moves',
    seats: '3 Ton · Moving',
    image: VEHICLE_CATEGORY_IMAGES.truck_canter,
    sortOrder: 2,
  },
  {
    id: 'truck_heavy',
    vehicleType: 'truck',
    name: 'Heavy Box Freight Truck',
    tierLabel: 'Bulk Freight · 10 Ton',
    description: 'Closed box freight truck for wholesale stock, bulk goods & border haulage',
    seats: '10 Ton · Bulk',
    image: VEHICLE_CATEGORY_IMAGES.truck_heavy,
    sortOrder: 3,
  },
];

export function getRideCategoryMeta(category: RideCategory): RideCategoryMeta {
  return RIDE_CATEGORIES.find((c) => c.id === category) || RIDE_CATEGORIES[0];
}

export function getCategoriesForVehicleType(vehicleType: VehicleType): RideCategoryMeta[] {
  return RIDE_CATEGORIES.filter((c) => c.vehicleType === vehicleType).sort(
    (a, b) => a.sortOrder - b.sortOrder
  );
}

export function getDefaultRideCategoryForVehicleType(vehicleType: VehicleType): RideCategory {
  if (vehicleType === 'motorcycle') return 'moto_budget';
  if (vehicleType === 'truck') return 'truck_pickup';
  return 'car_comfort';
}

const VALID_RIDE_CATEGORY_SET = new Set<RideCategory>([
  'car_economy',
  'car_comfort',
  'car_executive',
  'moto_budget',
  'moto_express',
  'truck_pickup',
  'truck_canter',
  'truck_heavy',
]);

export function resolveDriverRideCategory(driver: {
  vehicleType?: VehicleType;
  rideCategory?: RideCategory;
  carModel?: string;
}): RideCategory {
  if (driver.rideCategory && VALID_RIDE_CATEGORY_SET.has(driver.rideCategory)) {
    return driver.rideCategory;
  }
  const vType: VehicleType = driver.vehicleType || 'car';
  const model = (driver.carModel || '').toLowerCase();

  if (vType === 'motorcycle') {
    if (
      /250|200|express|sport|velocity|yamaha|kawasaki|suzuki|apache|premium|fast|r250|duke|ninja/.test(
        model
      )
    ) {
      return 'moto_express';
    }
    return 'moto_budget';
  }

  if (vType === 'truck') {
    if (/10t|10\s*ton|heavy|box|freight|scania|volvo|shacman|howo|actros|bulk/.test(model)) {
      return 'truck_heavy';
    }
    if (/canter|3t|3\s*ton|fuso|dyna|elf|cargo|isuzu\s*npr|hino/.test(model)) {
      return 'truck_canter';
    }
    return 'truck_pickup';
  }

  if (
    /suv|range|rover|prado|cruiser|fortuner|harrier|vanguard|alphard|lexus|mercedes|benz|bmw|audi|vip|executive|luxury|x-trail|rav4|pajero|hilux\s*double/.test(
      model
    )
  ) {
    return 'car_executive';
  }
  if (
    /vitz|fit|demio|passo|ist|swift|march|alto|spacio|economy|budget|hatch|belta|raum|funcargo|starlet/.test(
      model
    )
  ) {
    return 'car_economy';
  }
  return 'car_comfort';
}

export interface DriverRideTierInfo {
  category: RideCategory;
  vehicleType: VehicleType;
  priceLevel: 'cheaper' | 'standard' | 'expensive';
  tierLabel: 'Cheaper Ride' | 'Standard Ride' | 'Expensive Ride';
  rideTypeLabel: string;
  shortBadge: string;
  pillBg: string;
  pillText: string;
  pillBorder: string;
  imageSrc: string;
}

export function getDriverRideTierInfo(category: RideCategory): DriverRideTierInfo {
  const imageSrc = VEHICLE_CATEGORY_IMAGES[category] || VEHICLE_CATEGORY_IMAGES.car_comfort;
  switch (category) {
    case 'moto_budget':
      return {
        category,
        vehicleType: 'motorcycle',
        priceLevel: 'cheaper',
        tierLabel: 'Cheaper Ride',
        rideTypeLabel: 'Budget Motorbike',
        shortBadge: 'Cheaper Ride · Budget Moto',
        pillBg: '#ECFDF5',
        pillText: '#047857',
        pillBorder: '#6EE7B7',
        imageSrc,
      };
    case 'moto_express':
      return {
        category,
        vehicleType: 'motorcycle',
        priceLevel: 'expensive',
        tierLabel: 'Expensive Ride',
        rideTypeLabel: 'Express Motorbike',
        shortBadge: 'Expensive Ride · Express Moto',
        pillBg: '#FEF3C7',
        pillText: '#B45309',
        pillBorder: '#FCD34D',
        imageSrc,
      };
    case 'car_economy':
      return {
        category,
        vehicleType: 'car',
        priceLevel: 'cheaper',
        tierLabel: 'Cheaper Ride',
        rideTypeLabel: 'Economy Taxi',
        shortBadge: 'Cheaper Ride · Economy Taxi',
        pillBg: '#E0F2FE',
        pillText: '#0369A1',
        pillBorder: '#7DD3FC',
        imageSrc,
      };
    case 'car_executive':
      return {
        category,
        vehicleType: 'car',
        priceLevel: 'expensive',
        tierLabel: 'Expensive Ride',
        rideTypeLabel: 'VIP Taxi',
        shortBadge: 'Expensive Ride · VIP Taxi',
        pillBg: '#FEF3C7',
        pillText: '#92400E',
        pillBorder: '#F59E0B',
        imageSrc,
      };
    case 'truck_pickup':
      return {
        category,
        vehicleType: 'truck',
        priceLevel: 'cheaper',
        tierLabel: 'Cheaper Ride',
        rideTypeLabel: 'Pickup Truck',
        shortBadge: 'Cheaper Ride · Pickup Truck',
        pillBg: '#E0F2FE',
        pillText: '#0369A1',
        pillBorder: '#7DD3FC',
        imageSrc,
      };
    case 'truck_canter':
      return {
        category,
        vehicleType: 'truck',
        priceLevel: 'standard',
        tierLabel: 'Standard Ride',
        rideTypeLabel: 'Canter Truck',
        shortBadge: 'Standard Ride · Canter Truck',
        pillBg: '#DBEAFE',
        pillText: '#1D4ED8',
        pillBorder: '#93C5FD',
        imageSrc,
      };
    case 'truck_heavy':
      return {
        category,
        vehicleType: 'truck',
        priceLevel: 'expensive',
        tierLabel: 'Expensive Ride',
        rideTypeLabel: 'Heavy Truck',
        shortBadge: 'Expensive Ride · Heavy Truck',
        pillBg: '#FEF3C7',
        pillText: '#92400E',
        pillBorder: '#F59E0B',
        imageSrc,
      };
    case 'car_comfort':
    default:
      return {
        category: 'car_comfort',
        vehicleType: 'car',
        priceLevel: 'standard',
        tierLabel: 'Standard Ride',
        rideTypeLabel: 'Comfort Taxi',
        shortBadge: 'Standard Ride · Comfort Taxi',
        pillBg: '#DBEAFE',
        pillText: '#1D4ED8',
        pillBorder: '#93C5FD',
        imageSrc,
      };
  }
}

export const NAKONDE_BOUNDS = {
  north: -9.26,
  south: -9.46,
  west: 32.68,
  east: 32.88,
} as const;

export const NAKONDE_CENTER: LatLngLiteral = {
  lat: -9.3425,
  lng: 32.7685,
};

export const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;
export const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;

export const DEFAULT_CAR_PHOTO = nakondeSedanImg;
export const DEFAULT_DRIVER_PHOTO = driverPortraitImg;
export const BRAND_MARK_IMAGE = './assets/aistudio/B_-Express_c89a0b35.png';

export const NAKONDE_KEYWORDS = [
  'Nakonde Market',
  'Nakonde Border Post',
  'Tunduma Border Side',
  'Nakonde Bus Station',
  'Nakonde District Hospital',
  'Shoprite Nakonde',
  'Nakonde Police Station',
  'Total Fuel Station',
  'Nakonde Truck Park',
  'Nakonde Railway Station',
  'Border View Lodge',
  'ZANACO Nakonde',
] as const;

export const LOCAL_GOOGLE_MAPS_KEYWORDS = [
  'Katozi',
  'Ntindi',
  'Wulondo Checkpoint',
  'Ikawa',
  'Mwenzo',
  'Waitwika',
  'Nakonde Market',
  'Nakonde Border Post',
  'Tunduma Border',
  'TAZARA Nakonde',
] as const;

export const DEFAULT_PRICING: PricingSettings = {
  // Vehicles (Cars) Segment
  baseFare: 20,
  perKmRate: 8,
  withinTownFlat: 30,
  marketToBorderPrice: 40,
  townToTundumaPrice: 50,
  shortTripMin: 20,
  shortTripMax: 30,
  longTripMin: 60,
  longTripMax: 80,
  carEconomyMultiplier: 0.85,
  carComfortMultiplier: 1.0,
  carExecutiveMultiplier: 1.45,
  // Motorbikes Segment (separate rates)
  motoBaseFare: 15,
  motoPerKmRate: 5,
  motoWithinTownFlat: 20,
  motoMarketToBorderPrice: 25,
  motoBudgetMultiplier: 1.0,
  motoExpressMultiplier: 1.35,
  motorcycleDiscountRatio: 0.7,
  // Ride Trucks Segment (Goods & Cargo)
  truckBaseFare: 80,
  truckPerKmRate: 25,
  truckWithinTownFlat: 120,
  truckMarketToBorderPrice: 180,
  truckPickupMultiplier: 1.0,
  truckCanterMultiplier: 1.65,
  truckHeavyMultiplier: 2.6,
  // Peak Hours (+5% default)
  peakHoursEnabled: true,
  peakHoursForceActive: false,
  peakMorningStartHour: 7,
  peakMorningEndHour: 9,
  peakEveningStartHour: 17,
  peakEveningEndHour: 20,
  peakSurchargePercent: 5,
  // Driver Subscriptions
  weeklySubscriptionZmw: 100,
  monthlySubscriptionZmw: 350,
  motoWeeklySubscriptionZmw: 60,
  motoMonthlySubscriptionZmw: 200,
  truckWeeklySubscriptionZmw: 150,
  truckMonthlySubscriptionZmw: 500,
  adminMomoNumber: ADMIN_CONTACT_PHONE,
  adminMomoName: 'B-Express Nakonde Admin',
  updatedBy: MAIN_ADMIN_EMAIL,
};

export const DEFAULT_APP_CONFIG: AppConfig = {
  showIntroPage: true,
  introTitle: 'B-Express · Nakonde',
  introSubtitle:
    'Fast, safe car taxis, motorbikes & cargo ride trucks across Nakonde Town, ZRA Border Post, Tunduma Side & TAZARA Station.',
  introButtonText: 'Enter B-Express Nakonde',
  homeTitle: 'Your Nakonde Ride & Cargo Mobility Hub',
  homeSubtitle:
    'Book nearest motorbikes, taxi cars, or cargo ride trucks, navigate live routes on the Classic Nakonde Map, or partner as a driver or promo creator.',
  promoBannerEnabled: true,
  promoBannerTitle: 'Nakonde Launch Promo',
  promoBannerText:
    'Apply or use a Nakonde Promo Code for 10% off rides and driver cash subscription plans.',
  requestRideButtonText: 'REQUEST RIDE',
  carButtonText: 'Car Taxi',
  motoButtonText: 'Motorbike',
  truckButtonText: 'Ride Truck',
  driverPortalButtonText: 'Driver Portal',
  promoButtonText: 'Promo Codes',
  motorcyclesEnabled: true,
  trucksEnabled: true,
  promoCodesEnabled: true,
  allowNewDriverSignups: true,
  defaultPromoDiscountPercent: 10,
  defaultPromoCommissionZmw: 5,
  updatedBy: MAIN_ADMIN_EMAIL,
};

export function sanitizePromoCode(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '')
    .slice(0, 24);
}

/**
 * Ensures every newly created promo code ends with "BX".
 * Automatically appends "BX" if the user forgets to add it.
 */
export function formatPromoCodeWithBX(raw: string): string {
  const clean = sanitizePromoCode(raw);
  if (!clean) return '';
  if (clean.endsWith('BX')) return clean.slice(0, 24);
  return `${clean.slice(0, 22)}BX`;
}

export function sanitizeReceiptCode(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '')
    .slice(0, 32);
}

export const PAYMENT_MODE_LABELS: Record<PaymentMode, string> = {
  cash: 'Cash (Nakonde Desk)',
  momo: 'Mobile Money (MTN / Airtel MoMo)',
  bank: 'Bank Transfer',
};

export function generateAdminEmailSubCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const length = 6;
  const randomBytes =
    typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function'
      ? crypto.getRandomValues(new Uint32Array(length))
      : null;
  let suffix = '';
  for (let i = 0; i < length; i += 1) {
    const idx = randomBytes
      ? randomBytes[i] % alphabet.length
      : Math.floor(Math.random() * alphabet.length);
    suffix += alphabet[idx];
  }
  return `ADM-${suffix}`;
}

export function generateReceiptNoteCode(
  plan: SubscriptionPlan,
  vehicleType: VehicleType = 'car'
): string {
  const planChar = plan === 'monthly' ? 'M' : 'W';
  const vehChar = vehicleType === 'truck' ? 'T' : vehicleType === 'motorcycle' ? 'B' : 'C';
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const length = 6;
  const randomBytes =
    typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function'
      ? crypto.getRandomValues(new Uint32Array(length))
      : null;
  let suffix = '';
  for (let i = 0; i < length; i += 1) {
    const idx = randomBytes
      ? randomBytes[i] % alphabet.length
      : Math.floor(Math.random() * alphabet.length);
    suffix += alphabet[idx];
  }
  return `BEX-${vehChar}${planChar}-${suffix}`;
}

export function isPeakHourActive(pricing: PricingSettings, nowMs: number = Date.now()): {
  active: boolean;
  percent: number;
  windowLabel: string;
} {
  const enabled = pricing.peakHoursEnabled ?? true;
  const percent = Math.max(0, Math.min(50, Number(pricing.peakSurchargePercent ?? 5)));
  if (!enabled || percent <= 0) {
    return { active: false, percent: 0, windowLabel: 'Peak hours disabled' };
  }
  if (pricing.peakHoursForceActive) {
    return { active: true, percent, windowLabel: 'Manual Peak Override' };
  }
  const hour = new Date(nowMs).getHours();
  const mStart = Number(pricing.peakMorningStartHour ?? 7);
  const mEnd = Number(pricing.peakMorningEndHour ?? 9);
  const eStart = Number(pricing.peakEveningStartHour ?? 17);
  const eEnd = Number(pricing.peakEveningEndHour ?? 20);
  const inMorning = hour >= mStart && hour < mEnd;
  const inEvening = hour >= eStart && hour < eEnd;
  if (inMorning) {
    return {
      active: true,
      percent,
      windowLabel: `Morning Peak (${String(mStart).padStart(2, '0')}:00–${String(mEnd).padStart(2, '0')}:00)`,
    };
  }
  if (inEvening) {
    return {
      active: true,
      percent,
      windowLabel: `Evening Peak (${String(eStart).padStart(2, '0')}:00–${String(eEnd).padStart(2, '0')}:00)`,
    };
  }
  return {
    active: false,
    percent,
    windowLabel: `Peak: ${String(mStart).padStart(2, '0')}:00–${String(mEnd).padStart(2, '0')}:00 & ${String(eStart).padStart(2, '0')}:00–${String(eEnd).padStart(2, '0')}:00`,
  };
}

export function applyPromoDiscount(
  priceZmw: number,
  discountPercent: number
): { finalPriceZmw: number; discountZmw: number } {
  if (!discountPercent || discountPercent <= 0) {
    return { finalPriceZmw: priceZmw, discountZmw: 0 };
  }
  const discountZmw = Math.min(
    Math.max(0, priceZmw - 5),
    Math.max(1, Math.round((priceZmw * discountPercent) / 100))
  );
  return {
    finalPriceZmw: Math.max(5, priceZmw - discountZmw),
    discountZmw,
  };
}

export const DRIVER_REFERRAL_PAYOUT_RATIO = 0.1;

export function calculateApproxPromoPayout(params: {
  completedRideCommissionZmw: number;
  referredDriverCashZmw: number;
  paidOutZmw: number;
}): {
  rideGrantZmw: number;
  driverShareZmw: number;
  totalApproxEarnedZmw: number;
  approxDueZmw: number;
} {
  const rideGrantZmw = Math.max(0, Math.round(params.completedRideCommissionZmw));
  const driverShareZmw = Math.max(
    0,
    Math.round(params.referredDriverCashZmw * DRIVER_REFERRAL_PAYOUT_RATIO)
  );
  const totalApproxEarnedZmw = rideGrantZmw + driverShareZmw;
  const approxDueZmw = Math.max(0, totalApproxEarnedZmw - Math.max(0, Math.round(params.paidOutZmw)));
  return {
    rideGrantZmw,
    driverShareZmw,
    totalApproxEarnedZmw,
    approxDueZmw,
  };
}

export const OUTSIDE_NAKONDE_TERMS = [
  'lusaka',
  'ndola',
  'kitwe',
  'livingstone',
  'kabwe',
  'kasama',
  'mpika',
  'chinsali',
  'dar es salaam',
  'dar-es-salaam',
  'mbeya',
  'arusha',
  'dodoma',
  'mwanza',
  'iringa',
  'nairobi',
  'lilongwe',
  'harare',
  'solwezi',
  'chipata',
  'kapiri',
  'chingola',
  'mufulira',
  'luanshya',
  'mansa',
  'mongu',
  'kafue',
  'mazabuka',
];

export const NAKONDE_PLACES: NakondePlace[] = [
  {
    id: 'nakonde-market',
    name: 'Nakonde Market',
    category: 'Market & Shops',
    lat: -9.3422,
    lng: 32.7662,
    zone: 'town',
    description: 'Central fresh produce & traders market in Nakonde Town',
  },
  {
    id: 'nakonde-bus-station',
    name: 'Nakonde Bus Station',
    category: 'Transport',
    lat: -9.3414,
    lng: 32.7648,
    zone: 'town',
    description: 'Main intercity & local minibus terminal along Great North Road',
  },
  {
    id: 'nakonde-taxi-rank',
    name: 'Nakonde Taxi Rank',
    category: 'Transport',
    lat: -9.3430,
    lng: 32.7670,
    zone: 'town',
    description: 'Central taxi stand beside Nakonde Market',
  },
  {
    id: 'nakonde-border-post',
    name: 'Nakonde Border Post / ZRA Border',
    category: 'Border & Gov',
    lat: -9.3278,
    lng: 32.7715,
    zone: 'border',
    description: 'Zambia Revenue Authority & One-Stop Border Post',
  },
  {
    id: 'tunduma-border-side',
    name: 'Tunduma Border Side',
    category: 'Border & Gov',
    lat: -9.3212,
    lng: 32.7758,
    zone: 'tunduma',
    description: 'Tanzania-Zambia crossing gate at Tunduma border entry',
  },
  {
    id: 'nakonde-immigration',
    name: 'Nakonde Immigration Office',
    category: 'Border & Gov',
    lat: -9.3292,
    lng: 32.7706,
    zone: 'border',
    description: 'Passport & border clearance desk near ZRA yard',
  },
  {
    id: 'nakonde-district-hospital',
    name: 'Nakonde District Hospital',
    category: 'Health & Safety',
    lat: -9.3512,
    lng: 32.7618,
    zone: 'town',
    description: 'Main public district hospital & emergency ward',
  },
  {
    id: 'nakonde-police-station',
    name: 'Nakonde Police Station',
    category: 'Health & Safety',
    lat: -9.3388,
    lng: 32.7684,
    zone: 'town',
    description: 'Zambia Police Service Nakonde Central Command',
  },
  {
    id: 'nakonde-post-office',
    name: 'Nakonde Post Office',
    category: 'Border & Gov',
    lat: -9.3402,
    lng: 32.7676,
    zone: 'town',
    description: 'ZAMPOST Nakonde branch & parcel hub',
  },
  {
    id: 'nakonde-council-offices',
    name: 'Nakonde Council Offices',
    category: 'Border & Gov',
    lat: -9.3455,
    lng: 32.7634,
    zone: 'town',
    description: 'Nakonde Town Council Civic Centre',
  },
  {
    id: 'zesco-nakonde',
    name: 'ZESCO Nakonde',
    category: 'Banking & Telecom',
    lat: -9.3441,
    lng: 32.7695,
    zone: 'town',
    description: 'ZESCO Customer Service & electricity token office',
  },
  {
    id: 'zanaco-nakonde',
    name: 'ZANACO Nakonde',
    category: 'Banking & Telecom',
    lat: -9.3375,
    lng: 32.7692,
    zone: 'town',
    description: 'Zambia National Commercial Bank branch & ATM',
  },
  {
    id: 'fnb-atlas-mara',
    name: 'FNB / Atlas Mara Nakonde',
    category: 'Banking & Telecom',
    lat: -9.3362,
    lng: 32.7698,
    zone: 'town',
    description: 'Commercial banking & cross-border forex desks',
  },
  {
    id: 'mtn-airtel-booths',
    name: 'MTN / Airtel Booths',
    category: 'Banking & Telecom',
    lat: -9.3418,
    lng: 32.7668,
    zone: 'town',
    description: 'Mobile Money agents, SIM registration & airtime kiosks',
  },
  {
    id: 'shoprite-nakonde',
    name: 'Shoprite Nakonde',
    category: 'Market & Shops',
    lat: -9.3395,
    lng: 32.7660,
    zone: 'town',
    description: 'Main supermarket & retail plaza in Nakonde Town',
  },
  {
    id: 'choppies-nakonde',
    name: 'Choppies Nakonde',
    category: 'Market & Shops',
    lat: -9.3408,
    lng: 32.7654,
    zone: 'town',
    description: 'Grocery & household essentials store',
  },
  {
    id: 'local-shops-nakonde',
    name: 'Local Shops & Hardware Row',
    category: 'Market & Shops',
    lat: -9.3436,
    lng: 32.7652,
    zone: 'town',
    description: 'Town centre retail shops, wholesalers & hardware stores',
  },
  {
    id: 'total-fuel-nakonde',
    name: 'Total Fuel Station Nakonde',
    category: 'Fuel',
    lat: -9.3348,
    lng: 32.7704,
    zone: 'border',
    description: 'TotalEnergies service station on T2 border highway',
  },
  {
    id: 'puma-fuel-nakonde',
    name: 'Puma Fuel Station Nakonde',
    category: 'Fuel',
    lat: -9.3462,
    lng: 32.7642,
    zone: 'town',
    description: 'Puma Energy forecourt & convenience shop',
  },
  {
    id: 'mount-meru-fuel',
    name: 'Mount Meru Fuel Station',
    category: 'Fuel',
    lat: -9.3545,
    lng: 32.7610,
    zone: 'suburb',
    description: 'Mount Meru Petroleum station south of town',
  },
  {
    id: 'border-view-lodge',
    name: 'Border View Lodge',
    category: 'Lodges',
    lat: -9.3318,
    lng: 32.7735,
    zone: 'border',
    description: 'Traveller lodge near Nakonde Border Post',
  },
  {
    id: 'nakonde-motel',
    name: 'Nakonde Motel',
    category: 'Lodges',
    lat: -9.3478,
    lng: 32.7666,
    zone: 'town',
    description: 'Established town motel & conference rooms',
  },
  {
    id: 'new-nakonde-lodge',
    name: 'New Nakonde Guest House',
    category: 'Lodges',
    lat: -9.3446,
    lng: 32.7720,
    zone: 'town',
    description: 'Clean guest rooms & dining near town centre',
  },
  {
    id: 'nakonde-secondary-school',
    name: 'Nakonde Secondary School',
    category: 'Schools',
    lat: -9.3585,
    lng: 32.7732,
    zone: 'suburb',
    description: 'Government secondary school campus',
  },
  {
    id: 'nakonde-primary-school',
    name: 'Nakonde Primary School',
    category: 'Schools',
    lat: -9.3492,
    lng: 32.7688,
    zone: 'town',
    description: 'Central primary school near council district',
  },
  {
    id: 'st-marys-nakonde',
    name: 'St. Marys Nakonde',
    category: 'Schools',
    lat: -9.3526,
    lng: 32.7765,
    zone: 'suburb',
    description: 'St. Marys Parish & mission school',
  },
  {
    id: 'nakonde-college',
    name: 'Nakonde Trades & College',
    category: 'Schools',
    lat: -9.3640,
    lng: 32.7795,
    zone: 'suburb',
    description: 'Tertiary skills & college campus',
  },
  {
    id: 'nakonde-railway-station',
    name: 'Nakonde Railway Station (TAZARA)',
    category: 'Transport',
    lat: -9.3612,
    lng: 32.7854,
    zone: 'suburb',
    description: 'TAZARA passenger & freight rail terminal',
  },
  {
    id: 'nakonde-truck-park',
    name: 'Nakonde Truck Park',
    category: 'Transport',
    lat: -9.3335,
    lng: 32.7640,
    zone: 'border',
    description: 'Cross-border freight & clearing truck yard',
  },
  {
    id: 'nakonde-churches',
    name: 'Nakonde Central Churches (UCZ / Catholic)',
    category: 'Worship & Dining',
    lat: -9.3468,
    lng: 32.7712,
    zone: 'town',
    description: 'Main town churches & community halls',
  },
  {
    id: 'nakonde-mosque',
    name: 'Nakonde Central Mosque',
    category: 'Worship & Dining',
    lat: -9.3390,
    lng: 32.7632,
    zone: 'town',
    description: 'Central mosque near market & bus station',
  },
  {
    id: 'nakonde-bars',
    name: 'Border Bars & Nightlife Strip',
    category: 'Worship & Dining',
    lat: -9.3358,
    lng: 32.7675,
    zone: 'town',
    description: 'Popular evening lounges & taverns in Nakonde',
  },
  {
    id: 'nakonde-restaurants',
    name: 'Nakonde Restaurants & Grill',
    category: 'Worship & Dining',
    lat: -9.3426,
    lng: 32.7685,
    zone: 'town',
    description: 'Local Zambian & East African eateries in town',
  },
  {
    id: 'katozi-area',
    name: 'Katozi',
    category: 'Market & Shops',
    lat: -9.3545,
    lng: 32.7582,
    zone: 'suburb',
    description: 'Katozi local trading area & residential neighborhood south-west of town',
  },
  {
    id: 'ntindi-area',
    name: 'Ntindi',
    category: 'Market & Shops',
    lat: -9.3492,
    lng: 32.7815,
    zone: 'suburb',
    description: 'Ntindi community area, local shops & feeder road east of Nakonde Town',
  },
  {
    id: 'wulondo-checkpoint',
    name: 'Wulondo Checkpoint',
    category: 'Border & Gov',
    lat: -9.3658,
    lng: 32.7536,
    zone: 'suburb',
    description: 'Wulondo highway checkpoint & transport stop along Great North Road (T2)',
  },
  {
    id: 'ikawa-area',
    name: 'Ikawa',
    category: 'Market & Shops',
    lat: -9.3735,
    lng: 32.7640,
    zone: 'suburb',
    description: 'Ikawa settlement & market turnoff along the southern approach to Nakonde',
  },
  {
    id: 'mwenzo-mission',
    name: 'Mwenzo',
    category: 'Schools',
    lat: -9.3365,
    lng: 32.7895,
    zone: 'suburb',
    description: 'Mwenzo Mission, schools & community clinic east of Nakonde',
  },
  {
    id: 'waitwika-area',
    name: 'Waitwika',
    category: 'Market & Shops',
    lat: -9.3610,
    lng: 32.7755,
    zone: 'suburb',
    description: 'Waitwika local village & farm produce road south-east of Nakonde',
  },
  {
    id: 'tazara-nakonde-station',
    name: 'TAZARA Nakonde Station',
    category: 'Transport',
    lat: -9.3376,
    lng: 32.7584,
    zone: 'town',
    description: 'Tanzania-Zambia Railway Authority passenger & freight station',
  },
  {
    id: 'tunduma-town-center',
    name: 'Tunduma Town Center',
    category: 'Border & Gov',
    lat: -9.3132,
    lng: 32.7810,
    zone: 'tunduma',
    description: 'Neighboring Tanzanian border town market & commercial hub',
  },
  {
    id: 'old-nakonde-compound',
    name: 'Old Nakonde Compound',
    category: 'Market & Shops',
    lat: -9.3460,
    lng: 32.7615,
    zone: 'town',
    description: 'Established residential neighborhood & neighborhood shops',
  },
  {
    id: 'new-town-nakonde',
    name: 'New Town Residential',
    category: 'Lodges',
    lat: -9.3442,
    lng: 32.7748,
    zone: 'town',
    description: 'Quiet lodges, guesthouses & residential plots east of Market',
  },
  // --- Expanded Nakonde & Tunduma Hotels, Lodges & Guest Houses ---
  {
    id: 'nakonde-royal-lodge',
    name: 'Nakonde Royal Lodge',
    category: 'Lodges',
    lat: -9.3458,
    lng: 32.7704,
    zone: 'town',
    description: 'Executive rooms, secure parking & restaurant near Nakonde CBD',
  },
  {
    id: 'great-north-hotel-nakonde',
    name: 'Great North Hotel Nakonde',
    category: 'Lodges',
    lat: -9.3432,
    lng: 32.7636,
    zone: 'town',
    description: 'Full-service hotel & conference lounge along Great North Road (T2)',
  },
  {
    id: 'mukuba-executive-lodge',
    name: 'Mukuba Executive Lodge',
    category: 'Lodges',
    lat: -9.3484,
    lng: 32.7692,
    zone: 'town',
    description: 'Modern en-suite lodge & dining hall in Nakonde Town',
  },
  {
    id: 'tunduma-border-hotel',
    name: 'Tunduma Border Hotel',
    category: 'Lodges',
    lat: -9.3186,
    lng: 32.7796,
    zone: 'tunduma',
    description: 'Cross-border business hotel & travellers bar in Tunduma Center',
  },
  {
    id: 'highland-comfort-lodge',
    name: 'Highland Comfort Lodge',
    category: 'Lodges',
    lat: -9.3504,
    lng: 32.7734,
    zone: 'town',
    description: 'Quiet family & traveller guest lodge east of T2 highway',
  },
  {
    id: 'zamtan-transit-lodge',
    name: 'Zam-Tan Transit Lodge',
    category: 'Lodges',
    lat: -9.3304,
    lng: 32.7726,
    zone: 'border',
    description: 'Overnight transit accommodation minutes from ZRA Border Post',
  },
  {
    id: 'katozi-garden-lodge',
    name: 'Katozi Garden Lodge',
    category: 'Lodges',
    lat: -9.3532,
    lng: 32.7556,
    zone: 'suburb',
    description: 'Garden chalets & quiet rest lodge in Katozi neighborhood',
  },
  {
    id: 'ntindi-palm-guesthouse',
    name: 'Ntindi Palm Guest House',
    category: 'Lodges',
    lat: -9.3462,
    lng: 32.7782,
    zone: 'suburb',
    description: 'Comfortable guest rooms & courtyard dining in Ntindi',
  },
  {
    id: 'tazara-view-hotel',
    name: 'TAZARA View Hotel & Suites',
    category: 'Lodges',
    lat: -9.3396,
    lng: 32.7598,
    zone: 'town',
    description: 'Traveller hotel serving TAZARA railway passengers & freight crews',
  },
  {
    id: 'muchinga-executive-hotel',
    name: 'Muchinga Executive Hotel',
    category: 'Lodges',
    lat: -9.3410,
    lng: 32.7708,
    zone: 'town',
    description: 'Multi-storey executive hotel, Wi-Fi & conference center in Nakonde',
  },
  {
    id: 'sunrise-inn-nakonde',
    name: 'Sunrise Inn & Lodge',
    category: 'Lodges',
    lat: -9.3352,
    lng: 32.7678,
    zone: 'border',
    description: 'Clean budget lodge & breakfast café on the border approach',
  },
  {
    id: 'mwami-crossroads-lodge',
    name: 'Crossroads Executive Lodge',
    category: 'Lodges',
    lat: -9.3568,
    lng: 32.7628,
    zone: 'suburb',
    description: 'Spacious lodge with gated parking along southern Great North Road',
  },
  {
    id: 'tunduma-royal-palace-hotel',
    name: 'Tunduma Royal Palace Hotel',
    category: 'Lodges',
    lat: -9.3150,
    lng: 32.7826,
    zone: 'tunduma',
    description: 'Popular multi-storey hotel & restaurant on the Tanzania border side',
  },
  {
    id: 'silver-crest-guesthouse',
    name: 'Silver Crest Guest House',
    category: 'Lodges',
    lat: -9.3472,
    lng: 32.7646,
    zone: 'town',
    description: 'Central guest house near Nakonde Bus Station & Civic Offices',
  },
  // --- Expanded Dining, Cafés, Supermarkets, Clinics, Banks & Transport ---
  {
    id: 'nakonde-spice-kitchen',
    name: 'Nakonde Spice Kitchen & Grill',
    category: 'Worship & Dining',
    lat: -9.3416,
    lng: 32.7680,
    zone: 'town',
    description: 'Charcoal grill, nshima, pilau & takeaway meals in Nakonde CBD',
  },
  {
    id: 'border-bistro-cafe',
    name: 'Border Bistro & Coffee Lounge',
    category: 'Worship & Dining',
    lat: -9.3330,
    lng: 32.7718,
    zone: 'border',
    description: 'Fresh coffee, pastries & hot meals near ZRA Customs Plaza',
  },
  {
    id: 'tunduma-nyama-choma',
    name: 'Tunduma Nyama Choma & Eatery',
    category: 'Worship & Dining',
    lat: -9.3174,
    lng: 32.7784,
    zone: 'tunduma',
    description: 'Grilled meats, Swahili dishes & refreshments in Tunduma',
  },
  {
    id: 'indo-zambia-bank-nakonde',
    name: 'Indo-Zambia Bank Nakonde',
    category: 'Banking & Telecom',
    lat: -9.3382,
    lng: 32.7695,
    zone: 'town',
    description: 'Commercial banking, forex exchange & 24hr ATM on Great North Road',
  },
  {
    id: 'natsave-nakonde',
    name: 'NATSAVE Bank Nakonde',
    category: 'Banking & Telecom',
    lat: -9.3408,
    lng: 32.7679,
    zone: 'town',
    description: 'National Savings & Credit Bank branch & cash counter',
  },
  {
    id: 'nakonde-urban-clinic',
    name: 'Nakonde Urban Health Clinic',
    category: 'Health & Safety',
    lat: -9.3438,
    lng: 32.7642,
    zone: 'town',
    description: 'Outpatient medical clinic, maternal care & town pharmacy',
  },
  {
    id: 'nakonde-central-pharmacy',
    name: 'Nakonde Central Pharmacy',
    category: 'Health & Safety',
    lat: -9.3412,
    lng: 32.7669,
    zone: 'town',
    description: 'Dispensing chemist & medical supplies near Main Market',
  },
  {
    id: 'engenn-fuel-nakonde',
    name: 'Engen Service Station Nakonde',
    category: 'Fuel',
    lat: -9.3324,
    lng: 32.7709,
    zone: 'border',
    description: '24-hour petrol, diesel & quick shop near Border Post',
  },
  {
    id: 'oryx-fuel-nakonde',
    name: 'Oryx Energies Fuel Station',
    category: 'Fuel',
    lat: -9.3596,
    lng: 32.7574,
    zone: 'suburb',
    description: 'Highway fuel station & LPG gas depot along T2 south',
  },
  {
    id: 'nakonde-wholesale-plaza',
    name: 'Nakonde Wholesale & Electronics Plaza',
    category: 'Market & Shops',
    lat: -9.3429,
    lng: 32.7644,
    zone: 'town',
    description: 'Wholesale groceries, phones, solar gear & textiles',
  },
  {
    id: 'nakonde-stadium',
    name: 'Nakonde Community Stadium',
    category: 'Border & Gov',
    lat: -9.3474,
    lng: 32.7746,
    zone: 'town',
    description: 'District football ground & public event arena',
  },
];

export function isInsideNakondeBounds(lat: number, lng: number): boolean {
  return (
    lat >= NAKONDE_BOUNDS.south &&
    lat <= NAKONDE_BOUNDS.north &&
    lng >= NAKONDE_BOUNDS.west &&
    lng <= NAKONDE_BOUNDS.east
  );
}

export function clampToNakonde(lat: number, lng: number, pad = 0.002): LatLngLiteral {
  const minLat = NAKONDE_BOUNDS.south + pad;
  const maxLat = NAKONDE_BOUNDS.north - pad;
  const minLng = NAKONDE_BOUNDS.west + pad;
  const maxLng = NAKONDE_BOUNDS.east - pad;
  return {
    lat: Math.min(maxLat, Math.max(minLat, lat)),
    lng: Math.min(maxLng, Math.max(minLng, lng)),
  };
}

export function haversineKm(a: LatLngLiteral, b: LatLngLiteral): number {
  const R = 6371;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h =
    sinLat * sinLat +
    Math.cos((a.lat * Math.PI) / 180) *
      Math.cos((b.lat * Math.PI) / 180) *
      sinLng *
      sinLng;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export function findNearestNakondePlace(pos: LatLngLiteral): { place: NakondePlace; distanceKm: number } {
  let best = NAKONDE_PLACES[0];
  let bestDist = Infinity;
  for (const place of NAKONDE_PLACES) {
    const d = haversineKm(pos, { lat: place.lat, lng: place.lng });
    if (d < bestDist) {
      bestDist = d;
      best = place;
    }
  }
  return { place: best, distanceKm: bestDist };
}

export function isOutsideNakondeQuery(queryText: string): boolean {
  const q = queryText.trim().toLowerCase();
  if (!q) return false;
  return OUTSIDE_NAKONDE_TERMS.some((term) => q.includes(term));
}

export function searchNakondePlaces(queryText: string): NakondePlace[] {
  const q = queryText.trim().toLowerCase();
  if (!q) return NAKONDE_PLACES;
  return NAKONDE_PLACES.filter(
    (p) =>
      p.name.toLowerCase().includes(q) ||
      p.category.toLowerCase().includes(q) ||
      p.description.toLowerCase().includes(q) ||
      p.zone.toLowerCase().includes(q)
  );
}

export function getSubscriptionDurationMs(plan: SubscriptionPlan | string | undefined): number {
  return plan === 'monthly' ? THIRTY_DAYS_MS : SEVEN_DAYS_MS;
}

export function getSubscriptionAmountZmw(
  plan: SubscriptionPlan,
  pricing: PricingSettings,
  vehicleType: VehicleType = 'car'
): number {
  if (vehicleType === 'truck') {
    return plan === 'monthly'
      ? pricing.truckMonthlySubscriptionZmw ?? 500
      : pricing.truckWeeklySubscriptionZmw ?? 150;
  }
  if (vehicleType === 'motorcycle') {
    return plan === 'monthly'
      ? pricing.motoMonthlySubscriptionZmw ?? 200
      : pricing.motoWeeklySubscriptionZmw ?? 60;
  }
  return plan === 'monthly'
    ? pricing.monthlySubscriptionZmw ?? 350
    : pricing.weeklySubscriptionZmw;
}

export function calculateNakondeFare(
  pickupName: string,
  dropoffName: string,
  dropoffZone: NakondePlace['zone'] | undefined,
  distanceKm: number,
  pricing: PricingSettings,
  vehicleType: VehicleType = 'car',
  rideCategory?: RideCategory,
  nowMs: number = Date.now()
): {
  priceZmw: number;
  baseBeforePeakZmw: number;
  peakSurchargeZmw: number;
  peakHourApplied: boolean;
  peakPercent: number;
  fareLabel: string;
} {
  const pLower = pickupName.toLowerCase();
  const dLower = dropoffName.toLowerCase();

  let basePrice = pricing.withinTownFlat;
  let fareLabel = 'Within Town Standard Rate';

  if (
    dropoffZone === 'tunduma' ||
    dLower.includes('tunduma') ||
    pLower.includes('tunduma')
  ) {
    basePrice = pricing.townToTundumaPrice;
    fareLabel = 'Town ↔ Tunduma Border Rate';
  } else if (
    dropoffZone === 'border' ||
    dLower.includes('border') ||
    dLower.includes('zra') ||
    dLower.includes('immigration')
  ) {
    basePrice = pricing.marketToBorderPrice;
    fareLabel = 'Market / Town ↔ Border Post Rate';
  } else if (distanceKm < 1.4) {
    basePrice =
      Math.round(
        Math.min(
          pricing.shortTripMax,
          Math.max(pricing.shortTripMin, pricing.baseFare + distanceKm * 5)
        ) / 5
      ) * 5;
    fareLabel = 'Short Town Hop';
  } else if (distanceKm > 3.2 || dropoffZone === 'suburb') {
    const rawBase =
      Math.round(
        Math.min(
          pricing.longTripMax,
          Math.max(pricing.longTripMin, pricing.baseFare + distanceKm * pricing.perKmRate)
        ) / 5
      ) * 5;
    basePrice = rawBase;
    fareLabel = 'Long Nakonde Route';
  }

  const peakStatus = isPeakHourActive(pricing, nowMs);
  const resolvedCategory: RideCategory =
    rideCategory ||
    (vehicleType === 'truck'
      ? 'truck_pickup'
      : vehicleType === 'motorcycle'
        ? 'moto_budget'
        : 'car_comfort');
  const categoryMeta = getRideCategoryMeta(resolvedCategory);

  let segmentBase = basePrice;
  if (categoryMeta.vehicleType === 'truck') {
    const truckBase = pricing.truckBaseFare ?? 80;
    const truckPerKm = pricing.truckPerKmRate ?? 25;
    const truckTown = pricing.truckWithinTownFlat ?? 120;
    const truckBorder = pricing.truckMarketToBorderPrice ?? 180;

    const involvesTunduma =
      pLower.includes('tunduma') || dLower.includes('tunduma') || dropoffZone === 'tunduma';
    const involvesBorder =
      pLower.includes('border') ||
      dLower.includes('border') ||
      pLower.includes('zra') ||
      dLower.includes('zra') ||
      pLower.includes('truck park') ||
      dLower.includes('truck park') ||
      dropoffZone === 'border';

    if (involvesTunduma) {
      segmentBase = Math.max(truckBorder + 50, Math.round((truckBase + distanceKm * truckPerKm) / 5) * 5);
      fareLabel = 'Cargo ↔ Tunduma Border Haul';
    } else if (involvesBorder) {
      segmentBase = Math.max(truckBorder, Math.round((truckBase + distanceKm * truckPerKm) / 5) * 5);
      fareLabel = 'Cargo ↔ Border / Truck Park';
    } else if (distanceKm <= 2.2) {
      segmentBase = truckTown;
      fareLabel = 'Within Town Goods Delivery';
    } else {
      segmentBase = Math.max(truckTown, Math.round((truckBase + distanceKm * truckPerKm) / 5) * 5);
      fareLabel = 'Distance Goods Haulage';
    }

    const truckMult =
      resolvedCategory === 'truck_heavy'
        ? pricing.truckHeavyMultiplier ?? 2.6
        : resolvedCategory === 'truck_canter'
          ? pricing.truckCanterMultiplier ?? 1.65
          : pricing.truckPickupMultiplier ?? 1.0;
    segmentBase = Math.max(80, Math.round((segmentBase * truckMult) / 5) * 5);
  } else if (categoryMeta.vehicleType === 'motorcycle') {
    const motoBase = pricing.motoBaseFare ?? 15;
    const motoPerKm = pricing.motoPerKmRate ?? 5;
    const motoTown = pricing.motoWithinTownFlat ?? 20;
    const motoBorder = pricing.motoMarketToBorderPrice ?? 25;

    const involvesTunduma =
      pLower.includes('tunduma') || dLower.includes('tunduma') || dropoffZone === 'tunduma';
    const involvesBorder =
      pLower.includes('border') ||
      dLower.includes('border') ||
      pLower.includes('zra') ||
      dLower.includes('zra') ||
      dropoffZone === 'border';

    if (involvesTunduma) {
      segmentBase = Math.max(motoBorder + 5, Math.round((pricing.townToTundumaPrice * (pricing.motorcycleDiscountRatio ?? 0.7)) / 5) * 5);
    } else if (involvesBorder) {
      segmentBase = motoBorder;
    } else if (distanceKm <= 2.2) {
      segmentBase = motoTown;
    } else {
      segmentBase = Math.max(motoTown, Math.round((motoBase + distanceKm * motoPerKm) / 5) * 5);
    }

    const motoMult =
      resolvedCategory === 'moto_express'
        ? pricing.motoExpressMultiplier ?? 1.35
        : pricing.motoBudgetMultiplier ?? 1.0;
    segmentBase = Math.max(10, Math.round((segmentBase * motoMult) / 5) * 5);
  } else {
    const carMult =
      resolvedCategory === 'car_economy'
        ? pricing.carEconomyMultiplier ?? 0.85
        : resolvedCategory === 'car_executive'
          ? pricing.carExecutiveMultiplier ?? 1.45
          : pricing.carComfortMultiplier ?? 1.0;
    segmentBase = Math.max(15, Math.round((basePrice * carMult) / 5) * 5);
  }

  const peakSurchargeZmw = peakStatus.active
    ? Math.max(1, Math.round((segmentBase * peakStatus.percent) / 100))
    : 0;

  return {
    priceZmw: segmentBase + peakSurchargeZmw,
    baseBeforePeakZmw: segmentBase,
    peakSurchargeZmw,
    peakHourApplied: peakStatus.active,
    peakPercent: peakStatus.percent,
    fareLabel: `${categoryMeta.name} · ${fareLabel}`,
  };
}

export function computeDriverMatchScore(
  distanceKm: number,
  ratingAvg: number,
  ratingCount: number
): number {
  const safeRating = ratingCount > 0 ? ratingAvg : 4.5;
  const ratingBonus = Math.max(-0.5, (safeRating - 4.0) * 0.65);
  const experienceBonus = Math.min(0.4, (ratingCount || 0) * 0.02);
  return Number((distanceKm - ratingBonus - experienceBonus).toFixed(3));
}

export function toMillis(ts: unknown): number {
  if (!ts) return 0;
  if (typeof ts === 'number') return ts;
  if (typeof ts === 'object' && ts !== null && 'toMillis' in ts) {
    const fn = (ts as { toMillis?: () => number }).toMillis;
    if (typeof fn === 'function') return fn();
  }
  return 0;
}

export function computeWeeklyDriverRankings(
  drivers: DriverPublic[],
  rides: RideRecord[],
  nowMs: number
): WeeklyDriverRank[] {
  const weekCutoff = nowMs - SEVEN_DAYS_MS;
  const statsMap = new Map<
    string,
    { weeklyRides: number; ratingSum: number; ratingCount: number }
  >();

  for (const ride of rides) {
    if (ride.status !== 'completed' || !ride.driverId) continue;
    const rideTime = ride.pickedUpAt || toMillis(ride.updatedAt) || toMillis(ride.createdAt);
    if (rideTime > 0 && rideTime < weekCutoff) continue;

    const current = statsMap.get(ride.driverId) ?? {
      weeklyRides: 0,
      ratingSum: 0,
      ratingCount: 0,
    };
    current.weeklyRides += 1;
    if (ride.rating > 0) {
      current.ratingSum += ride.rating;
      current.ratingCount += 1;
    }
    statsMap.set(ride.driverId, current);
  }

  const rankings: WeeklyDriverRank[] = drivers
    .filter((d) => d.status === 'active')
    .map((d) => {
      const stats = statsMap.get(d.uid) ?? {
        weeklyRides: 0,
        ratingSum: 0,
        ratingCount: 0,
      };
      const weeklyAvgRating =
        stats.ratingCount > 0
          ? Number((stats.ratingSum / stats.ratingCount).toFixed(2))
          : d.ratingCount > 0
            ? Number(d.ratingAvg.toFixed(2))
            : 5.0;
      const priorityScore = Number(
        (weeklyAvgRating * 20 + stats.weeklyRides * 3 + Math.min(10, d.ratingCount)).toFixed(1)
      );
      return {
        driverId: d.uid,
        name: d.displayName,
        photo: d.driverPhoto || DEFAULT_DRIVER_PHOTO,
        vehicleType: d.vehicleType || 'car',
        carModel: d.carModel,
        carPlate: d.carPlate,
        weeklyRides: stats.weeklyRides,
        weeklyRatedCount: stats.ratingCount,
        weeklyAvgRating,
        overallRatingAvg: d.ratingCount > 0 ? Number(d.ratingAvg.toFixed(2)) : 5.0,
        priorityScore,
      };
    });

  return rankings.sort((a, b) => {
    if (b.weeklyAvgRating !== a.weeklyAvgRating) {
      return b.weeklyAvgRating - a.weeklyAvgRating;
    }
    if (b.weeklyRides !== a.weeklyRides) {
      return b.weeklyRides - a.weeklyRides;
    }
    return b.priorityScore - a.priorityScore;
  });
}

export function isSubscriptionCurrentlyActive(
  subscriptionStatus: string | undefined,
  subscriptionEndDate: number | undefined,
  nowMs: number
): boolean {
  return (
    subscriptionStatus === 'active' &&
    typeof subscriptionEndDate === 'number' &&
    subscriptionEndDate > nowMs
  );
}

export function formatSubscriptionCountdown(endDateMs: number, nowMs: number): string {
  if (!endDateMs || endDateMs <= nowMs) {
    return 'Subscription Expired';
  }
  const diff = endDateMs - nowMs;
  const days = Math.floor(diff / (24 * 60 * 60 * 1000));
  const hours = Math.floor((diff % (24 * 60 * 60 * 1000)) / (60 * 60 * 1000));
  const mins = Math.floor((diff % (60 * 60 * 1000)) / (60 * 1000));
  const secs = Math.floor((diff % (60 * 1000)) / 1000);
  if (days > 0) {
    return `${days}d ${hours}h ${mins}m left`;
  }
  if (hours > 0) {
    return `${hours}h ${mins}m ${secs}s left`;
  }
  return `${mins}m ${secs}s left`;
}

export async function compressImageToDataUrl(
  file: File,
  maxDimension = 720,
  quality = 0.72
): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, maxDimension / Math.max(img.width, img.height));
        const width = Math.max(1, Math.round(img.width * scale));
        const height = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Could not initialize image canvas.'));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        const dataUrl = canvas.toDataURL('image/jpeg', quality);
        resolve(dataUrl);
      };
      img.onerror = () => reject(new Error('Invalid image file.'));
      img.src = String(reader.result);
    };
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.readAsDataURL(file);
  });
}

/**
 * Strictly validates an untrusted external URL so only safe http:// or https://
 * destinations are accepted (blocks javascript:, data:, vbscript:, file:, etc.).
 */
export function sanitizeSafeHttpUrl(raw: string | undefined | null): string | null {
  const trimmed = (raw || '').trim();
  if (!trimmed || trimmed.length > 300) return null;
  if (/[\s<>'"]/.test(trimmed)) return null;

  const hasScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed);
  const candidate = hasScheme
    ? trimmed
    : trimmed.includes('.')
      ? `https://${trimmed}`
      : '';
  if (!candidate) return null;

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }
    if (!parsed.hostname || !parsed.hostname.includes('.')) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

/**
 * Resolves a safe clickable social media profile link from an explicit link or handle.
 */
export function resolveSocialProfileUrl(
  platform: string | undefined,
  handle: string | undefined,
  explicitLink?: string | undefined
): string | null {
  const direct = sanitizeSafeHttpUrl(explicitLink);
  if (direct) return direct;

  const handleAsUrl = sanitizeSafeHttpUrl(handle);
  if (handleAsUrl) return handleAsUrl;

  const cleanHandle = (handle || '').trim().replace(/^@+/, '').replace(/\s+/g, '');
  if (!cleanHandle || cleanHandle.length < 2) return null;
  const encoded = encodeURIComponent(cleanHandle);
  const plat = (platform || '').toLowerCase();
  if (plat.includes('tiktok')) return `https://www.tiktok.com/@${encoded}`;
  if (plat.includes('instagram')) return `https://www.instagram.com/${encoded}`;
  if (plat.includes('facebook')) return `https://www.facebook.com/${encoded}`;
  if (plat.includes('youtube')) return `https://www.youtube.com/@${encoded}`;
  return null;
}

/**
 * Formats actual or estimated ride duration for Admin Rides & Pickups ledger.
 */
export function formatRideDurationLabel(
  ride: Pick<RideRecord, 'status' | 'pickedUpAt' | 'completedAt' | 'durationMins'>,
  nowMs: number
): { primary: string; secondary?: string } {
  const est = Math.max(1, Math.round(ride.durationMins || 0));
  if (ride.pickedUpAt && ride.pickedUpAt > 0) {
    if (ride.completedAt && ride.completedAt > ride.pickedUpAt) {
      const elapsedSec = Math.max(1, Math.round((ride.completedAt - ride.pickedUpAt) / 1000));
      const mins = Math.floor(elapsedSec / 60);
      const secs = elapsedSec % 60;
      const primary = mins >= 1 ? `${mins} min${secs >= 15 ? ` ${secs}s` : ''}` : `${secs} sec`;
      return { primary, secondary: `Est. ${est} min` };
    }
    if (ride.status === 'in_progress') {
      const elapsedMins = Math.max(1, Math.round((nowMs - ride.pickedUpAt) / 60000));
      return { primary: `${elapsedMins} min (live)`, secondary: `Est. ${est} min` };
    }
  }
  return {
    primary: `${est} min`,
    secondary: ride.status === 'completed' ? 'Route duration' : 'Estimated',
  };
}

/**
 * Validates an advert photo URL (either safe https:// URL or compressed data:image/* payload).
 */
export function sanitizeAdvertPhotoUrl(raw: string | undefined | null): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('data:image/')) {
    return trimmed.length <= 210000 ? trimmed : '';
  }
  return sanitizeSafeHttpUrl(trimmed) || '';
}

/**
 * Validates an advert short video URL (either safe https:// URL or short base64 data:video/* clip).
 */
export function sanitizeAdvertVideoUrl(raw: string | undefined | null): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('data:video/')) {
    return trimmed.length <= 580000 ? trimmed : '';
  }
  return sanitizeSafeHttpUrl(trimmed) || '';
}

/**
 * Extracts an embeddable YouTube Shorts / YouTube URL if the admin pasted a YouTube link.
 */
export function getYouTubeEmbedUrl(url: string): string | null {
  const safe = sanitizeSafeHttpUrl(url);
  if (!safe) return null;
  try {
    const parsed = new URL(safe);
    const host = parsed.hostname.replace(/^www\./, '').toLowerCase();
    let videoId = '';
    if (host === 'youtu.be') {
      videoId = parsed.pathname.slice(1).split('/')[0];
    } else if (host === 'youtube.com' || host === 'm.youtube.com') {
      if (parsed.pathname.startsWith('/shorts/')) {
        videoId = parsed.pathname.split('/')[2] || '';
      } else if (parsed.pathname.startsWith('/embed/')) {
        videoId = parsed.pathname.split('/')[2] || '';
      } else {
        videoId = parsed.searchParams.get('v') || '';
      }
    }
    if (!videoId || !/^[a-zA-Z0-9_-]{6,20}$/.test(videoId)) return null;
    return `https://www.youtube.com/embed/${videoId}?autoplay=0&mute=1&rel=0&modestbranding=1`;
  } catch {
    return null;
  }
}

export const DEFAULT_ADVERT_WEEKLY_FEE_ZMW = 150;
export const DEFAULT_ADVERT_MONTHLY_FEE_ZMW = 450;

/**
 * Automatically detects the percentage removed between a former price and a new price.
 * Returns a positive rounded integer percentage (e.g., 5 for "5% FREE", 10 for "10% FREE"),
 * or null when prices are missing or no reduction occurred.
 */
export function calculateAdvertPercentFree(
  formerPriceZmw?: number,
  newPriceZmw?: number
): number | null {
  if (
    typeof formerPriceZmw !== 'number' ||
    typeof newPriceZmw !== 'number' ||
    !Number.isFinite(formerPriceZmw) ||
    !Number.isFinite(newPriceZmw) ||
    formerPriceZmw <= 0 ||
    newPriceZmw < 0 ||
    newPriceZmw >= formerPriceZmw
  ) {
    return null;
  }
  const rawPct = ((formerPriceZmw - newPriceZmw) / formerPriceZmw) * 100;
  const rounded = Math.round(rawPct);
  if (rounded <= 0) return rawPct > 0 ? 1 : null;
  return Math.min(100, rounded);
}

/**
 * Built-in local Nakonde advert examples used only to ensure the Home Promotions
 * showcase always rotates a minimum of 3 automated local adverts before Admin adds 3+ custom adverts.
 */
export function getDefaultHomepageAdverts(): HomepageAdvert[] {
  const now = Date.now();
  return [
    {
      id: 'default-local-advert-1',
      title: 'Nakonde Town Grocery & Maize Wholesale Combo',
      category: 'seller_advert',
      priceOrOffer: 'K450',
      formerPriceZmw: 500,
      newPriceZmw: 450,
      sellerName: 'Nakonde Central Traders',
      contactPhone: '',
      locationLabel: 'Nakonde Main Market · Town Center',
      details:
        'Fresh wholesale 50kg mealie meal, cooking oil, and sugar bundle available daily at Nakonde Main Market.',
      photoUrl: carComfortImg,
      videoUrl: '',
      ctaLabel: '',
      ctaUrl: '',
      subscriptionPlan: 'monthly',
      subscriptionFeeZmw: 0,
      startDate: now,
      endDate: now + THIRTY_DAYS_MS,
      status: 'active',
      createdBy: MAIN_ADMIN_EMAIL,
    },
    {
      id: 'default-local-advert-2',
      title: 'Hardware, Cement & Building Materials Deal',
      category: 'seller_advert',
      priceOrOffer: 'K1,900',
      formerPriceZmw: 2000,
      newPriceZmw: 1900,
      sellerName: 'Border Road Hardware Supply',
      contactPhone: '',
      locationLabel: 'Great North Road · Katozi Junction',
      details:
        'Quality cement bags, roofing sheets, and timber stock on promotion for builders across Nakonde.',
      photoUrl: truckCanterImg,
      videoUrl: '',
      ctaLabel: '',
      ctaUrl: '',
      subscriptionPlan: 'monthly',
      subscriptionFeeZmw: 0,
      startDate: now,
      endDate: now + THIRTY_DAYS_MS,
      status: 'active',
      createdBy: MAIN_ADMIN_EMAIL,
    },
    {
      id: 'default-local-advert-3',
      title: 'Smartphones, Solar Kits & Electronics Sale',
      category: 'seller_advert',
      priceOrOffer: 'K1,275',
      formerPriceZmw: 1500,
      newPriceZmw: 1275,
      sellerName: 'Ntindi Tech & Solar Shop',
      contactPhone: '',
      locationLabel: 'Nakonde Bus Station · Border Plaza',
      details:
        'Solar home lighting kits, power banks, and brand-new smartphones on local promotional discount in Nakonde.',
      photoUrl: motoExpressImg,
      videoUrl: '',
      ctaLabel: '',
      ctaUrl: '',
      subscriptionPlan: 'weekly',
      subscriptionFeeZmw: 0,
      startDate: now,
      endDate: now + SEVEN_DAYS_MS,
      status: 'active',
      createdBy: MAIN_ADMIN_EMAIL,
    },
  ];
}


