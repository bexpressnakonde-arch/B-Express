export type RoleMode = 'customer' | 'driver' | 'admin';
export type AppPage = 'intro' | 'home' | 'customer' | 'driver' | 'promos' | 'admin';

export type VehicleType = 'car' | 'motorcycle' | 'truck';
export type RequestedVehicleType = 'any' | VehicleType;
export type RideCategory =
  | 'car_economy'
  | 'car_comfort'
  | 'car_executive'
  | 'moto_budget'
  | 'moto_express'
  | 'truck_pickup'
  | 'truck_canter'
  | 'truck_heavy';
export type SubscriptionPlan = 'weekly' | 'monthly';
export type PaymentMode = 'cash' | 'momo' | 'bank';

export interface LatLngLiteral {
  lat: number;
  lng: number;
}

export interface RouteStep {
  instruction: string;
  distanceText: string;
  distanceMeters?: number;
  maneuver?: string;
  startLat?: number;
  startLng?: number;
  endLat?: number;
  endLng?: number;
}

export interface RouteMetrics {
  distanceKm: number;
  durationMins: number;
  steps: RouteStep[];
  source: 'google_routes' | 'direct_estimate';
}

export type NakondeCategory =
  | 'Transport'
  | 'Market & Shops'
  | 'Border & Gov'
  | 'Health & Safety'
  | 'Banking & Telecom'
  | 'Schools'
  | 'Fuel'
  | 'Lodges'
  | 'Worship & Dining'
  | 'Community';

export type NakondeZone = 'town' | 'border' | 'tunduma' | 'suburb';

export interface NakondePlace {
  id: string;
  name: string;
  category: NakondeCategory;
  lat: number;
  lng: number;
  zone: NakondeZone;
  description: string;
  isCustom?: boolean;
  kind?: 'place' | 'area' | 'region';
  zoom?: number;
  radiusMeters?: number;
}

export type CustomMapPlaceKind = 'place' | 'area' | 'region';

export interface CustomMapPlace {
  id: string;
  name: string;
  category: NakondeCategory;
  kind: CustomMapPlaceKind;
  description: string;
  lat: number;
  lng: number;
  zoom: number;
  radiusMeters: number;
  isDefaultView: boolean;
  status: 'active' | 'hidden';
  addedBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface CustomerProfile {
  uid: string;
  name: string;
  phone: string;
  email: string;
  photoUrl: string;
  role: 'customer';
  lastLat?: number;
  lastLng?: number;
  lastLocationLabel?: string;
  lastLocationSource?: 'gps' | 'whatsapp_link' | 'phone_coords';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type DriverAccountStatus = 'pending' | 'active' | 'blocked';
export type SubscriptionStatus = 'none' | 'pending' | 'code_issued' | 'active' | 'expired' | 'rejected';

export interface DriverProfile {
  uid: string;
  name: string;
  phone: string;
  nrc: string;
  licenseNumber: string;
  vehicleType?: VehicleType;
  rideCategory?: RideCategory;
  carModel: string;
  carPlate: string;
  carPhoto: string;
  driverPhoto: string;
  momoNumber: string;
  isOnline: boolean;
  isBusy?: boolean;
  isMoving?: boolean;
  speedKmh?: number;
  status: DriverAccountStatus;
  subscriptionStatus: 'none' | 'pending' | 'code_issued' | 'active' | 'expired';
  subscriptionPlan?: 'none' | SubscriptionPlan;
  subscriptionStartDate?: number;
  subscriptionEndDate: number;
  lastReceiptCode?: string;
  lat: number;
  lng: number;
  heading: number;
  ratingAvg: number;
  ratingCount: number;
  totalRides: number;
  referralPromoCode?: string;
  referralPromoOwnerUid?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface DriverPublic {
  uid: string;
  displayName: string;
  vehicleType?: VehicleType;
  rideCategory?: RideCategory;
  carModel: string;
  carPlate: string;
  carPhoto: string;
  driverPhoto: string;
  isOnline: boolean;
  isBusy?: boolean;
  isMoving?: boolean;
  speedKmh?: number;
  status: DriverAccountStatus;
  subscriptionStatus: 'none' | 'pending' | 'code_issued' | 'active' | 'expired';
  subscriptionPlan?: 'none' | SubscriptionPlan;
  subscriptionStartDate?: number;
  subscriptionEndDate: number;
  lat: number;
  lng: number;
  heading: number;
  ratingAvg: number;
  ratingCount: number;
  totalRides: number;
  referralPromoCode?: string;
  referralPromoOwnerUid?: string;
  updatedAt?: unknown;
}

export type AdminTaskKey =
  | 'overview'
  | 'alerts'
  | 'subscriptions'
  | 'promos'
  | 'drivers'
  | 'adverts'
  | 'rides'
  | 'rankings'
  | 'pricing'
  | 'app_controls';

export interface AdminUser {
  email: string;
  addedBy: string;
  role: 'super_admin' | 'admin';
  name?: string;
  position?: string;
  assignedTasks?: AdminTaskKey[];
  status?: 'pending' | 'approved';
  approvedBy?: string;
  approvedAt?: number;
  congratsSeen?: boolean;
  createdAt?: unknown;
}

export interface AdminAlert {
  id: string;
  uid: string;
  email: string;
  name: string;
  photoUrl: string;
  reason: string;
  alertType?:
    | 'unauthorized_attempt'
    | 'admin_request'
    | 'promo_approval'
    | 'subscription_approval'
    | 'assistant_admin_approval';
  read: boolean;
  createdAt?: unknown;
}

export type PromoStatus = 'pending' | 'active' | 'rejected' | 'paused';

export interface PromoCodeRecord {
  id: string;
  requesterUid: string;
  requesterName: string;
  requesterEmail: string;
  requesterPhone: string;
  momoNumber: string;
  socialPlatform: string;
  socialHandle: string;
  socialLink?: string;
  engagementSummary?: string;
  followersCount: number;
  code: string;
  discountPercent: number;
  commissionPerRideZmw: number;
  paidOutZmw: number;
  lastPayoutMethod?: 'cash' | 'momo';
  lastPayoutAmountZmw?: number;
  status: PromoStatus;
  reviewedByAdmin: string;
  activatedAt?: number;
  lastIncomeAt?: number;
  deactivationReason?: string;
  approvalMessage?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PromoCodePublic {
  code: string;
  ownerUid: string;
  discountPercent: number;
  commissionPerRideZmw: number;
  status: 'active' | 'paused';
  updatedAt?: unknown;
}

export type RideStatus =
  | 'searching'
  | 'offered'
  | 'accepted'
  | 'arriving'
  | 'in_progress'
  | 'completed'
  | 'cancelled';

export interface RideRecord {
  id: string;
  customerId: string;
  customerName: string;
  customerPhone: string;
  customerPhoto?: string;
  requestedVehicleType?: RequestedVehicleType;
  rideCategory?: RideCategory;
  driverVehicleType?: VehicleType;
  driverId: string;
  driverName: string;
  driverPhone: string;
  driverMomo: string;
  driverCar: string;
  driverPlate: string;
  driverPhoto: string;
  pickupName: string;
  pickupLat: number;
  pickupLng: number;
  dropoffName: string;
  dropoffLat: number;
  dropoffLng: number;
  distanceKm: number;
  durationMins: number;
  priceZmw: number;
  peakHourApplied?: boolean;
  peakSurchargeZmw?: number;
  firstTimePromoApplied?: boolean;
  promoCode?: string;
  promoOwnerUid?: string;
  promoDiscountZmw?: number;
  promoCommissionZmw?: number;
  status: RideStatus;
  pickedUpAt?: number;
  completedAt?: number;
  endedLat?: number;
  endedLng?: number;
  endedLocationName?: string;
  currentOfferDriverId: string;
  offerExpiresAt: number;
  offeredDriverIds: string[];
  paymentMethod: 'pending' | 'cash' | 'momo';
  paidMarkedByDriver: boolean;
  rating: number;
  ratingComment: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface SubscriptionRecord {
  id: string;
  driverId: string;
  driverName: string;
  driverPhone: string;
  driverCar: string;
  vehicleType?: VehicleType;
  planType?: SubscriptionPlan;
  paymentMode?: PaymentMode;
  adminVerifiedPaymentMode?: PaymentMode;
  adminEmailSentTo?: string;
  amountZmw: number;
  startDate: number;
  endDate: number;
  status: 'pending' | 'code_issued' | 'active' | 'expired' | 'rejected';
  receiptCode?: string;
  receiptImage: string;
  momoReference: string;
  promoCode?: string;
  promoDiscountZmw?: number;
  approvedByAdmin: string;
  approvalMessage?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AdminSubscriptionCodeRecord {
  subscriptionId: string;
  driverId: string;
  driverName: string;
  driverPhone: string;
  vehicleType: VehicleType;
  planType: SubscriptionPlan;
  paymentMode: PaymentMode;
  amountZmw: number;
  adminCode: string;
  recipientEmail: string;
  emailDispatched: boolean;
  verified: boolean;
  verifiedAt: number;
  createdAt?: unknown;
}

export interface SubscriptionReceipt {
  code: string;
  subscriptionId: string;
  driverId: string;
  driverName: string;
  vehicleType: VehicleType;
  planType: SubscriptionPlan;
  amountZmw: number;
  status: 'issued' | 'redeemed';
  issuedByAdmin: string;
  redeemedAt: number;
  createdAt?: unknown;
}

export interface PricingSettings {
  // Vehicles (Cars) Segment
  baseFare: number;
  perKmRate: number;
  withinTownFlat: number;
  marketToBorderPrice: number;
  townToTundumaPrice: number;
  shortTripMin: number;
  shortTripMax: number;
  longTripMin: number;
  longTripMax: number;
  carEconomyMultiplier?: number;
  carComfortMultiplier?: number;
  carExecutiveMultiplier?: number;
  // Motorbikes Segment (separate from vehicles)
  motoBaseFare?: number;
  motoPerKmRate?: number;
  motoWithinTownFlat?: number;
  motoMarketToBorderPrice?: number;
  motoBudgetMultiplier?: number;
  motoExpressMultiplier?: number;
  motorcycleDiscountRatio?: number;
  // Ride Trucks Segment (Goods & Cargo)
  truckBaseFare?: number;
  truckPerKmRate?: number;
  truckWithinTownFlat?: number;
  truckMarketToBorderPrice?: number;
  truckPickupMultiplier?: number;
  truckCanterMultiplier?: number;
  truckHeavyMultiplier?: number;
  // Peak Hours Control
  peakHoursEnabled?: boolean;
  peakHoursForceActive?: boolean;
  peakMorningStartHour?: number;
  peakMorningEndHour?: number;
  peakEveningStartHour?: number;
  peakEveningEndHour?: number;
  peakSurchargePercent?: number;
  // Driver Subscriptions
  weeklySubscriptionZmw: number;
  monthlySubscriptionZmw?: number;
  motoWeeklySubscriptionZmw?: number;
  motoMonthlySubscriptionZmw?: number;
  truckWeeklySubscriptionZmw?: number;
  truckMonthlySubscriptionZmw?: number;
  adminMomoNumber: string;
  adminMomoName: string;
  updatedBy: string;
  updatedAt?: unknown;
}

export interface AppConfig {
  showIntroPage: boolean;
  introTitle: string;
  introSubtitle: string;
  introButtonText: string;
  homeTitle: string;
  homeSubtitle: string;
  promoBannerEnabled: boolean;
  promoBannerTitle: string;
  promoBannerText: string;
  requestRideButtonText: string;
  carButtonText: string;
  motoButtonText: string;
  truckButtonText?: string;
  driverPortalButtonText: string;
  promoButtonText: string;
  motorcyclesEnabled: boolean;
  trucksEnabled?: boolean;
  promoCodesEnabled: boolean;
  allowNewDriverSignups: boolean;
  defaultPromoDiscountPercent: number;
  defaultPromoCommissionZmw: number;
  updatedBy: string;
  updatedAt?: unknown;
}

export interface WeeklyDriverRank {
  driverId: string;
  name: string;
  photo: string;
  vehicleType: VehicleType;
  carModel: string;
  carPlate: string;
  weeklyRides: number;
  weeklyRatedCount: number;
  weeklyAvgRating: number;
  overallRatingAvg: number;
  priorityScore: number;
}

export type HomepageAdvertCategory = 'seller_advert' | 'customer_promo' | 'driver_promo';
export type AdvertSubscriptionPlan = 'weekly' | 'monthly';
export type AdvertStatus = 'active' | 'paused' | 'expired';

export interface HomepageAdvert {
  id: string;
  title: string;
  category: HomepageAdvertCategory;
  priceOrOffer: string;
  formerPriceZmw?: number;
  newPriceZmw?: number;
  sellerName: string;
  contactPhone: string;
  locationLabel: string;
  details: string;
  photoUrl: string;
  videoUrl: string;
  ctaLabel: string;
  ctaUrl: string;
  subscriptionPlan: AdvertSubscriptionPlan;
  subscriptionFeeZmw?: number;
  startDate: number;
  endDate: number;
  status: AdvertStatus;
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Extracted3DBuilding {
  name?: string;
  kind?: 'lodge' | 'shop' | 'commercial' | 'public' | 'industrial' | 'residential';
  heightMeters: number;
  footprint: Array<[number, number]>;
}

export interface ExtractedRoadLine {
  name?: string;
  isT2Branch?: boolean;
  coordinates: Array<[number, number]>;
}

export type MapOverlayType = 'drone_3d' | 'map_picture';

export interface MapOverlayRecord {
  id: string;
  title: string;
  overlayType: MapOverlayType;
  imageDataUrl: string;
  centerLat: number;
  centerLng: number;
  widthMeters: number;
  heightMeters: number;
  opacity: number;
  rotationDeg: number;
  summary: string;
  buildingsJson: string;
  roadsJson: string;
  detectedPlacesCount: number;
  status: 'active' | 'hidden';
  addedBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type MapFeatureType = 'road' | 'railway' | 'border' | 'place' | 'building';

export type EditableRoadKind =
  | 'highway'
  | 'arterial'
  | 'collector'
  | 'local'
  | 'track'
  | 'railway'
  | 'border';

export type EditableBuildingKind =
  | 'hotel'
  | 'lodge'
  | 'shop'
  | 'restaurant'
  | 'commercial'
  | 'civic'
  | 'residential';

export interface MapFeatureOverride {
  id: string;
  targetId: string;
  featureType: MapFeatureType;
  action: 'upsert' | 'delete';
  name: string;
  shield: string;
  roadKind: EditableRoadKind | '';
  category: string;
  buildingKind: EditableBuildingKind | '';
  description: string;
  lat: number;
  lng: number;
  widthMeters: number;
  heightMeters: number;
  rotationDeg: number;
  minZoom: number;
  pointsJson: string;
  status: 'active' | 'hidden';
  updatedBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface LocationRequestRecord {
  id: string;
  queryText: string;
  requestedByUid: string;
  requestedByName: string;
  requestedByRole: 'customer' | 'driver';
  suggestedLat: number;
  suggestedLng: number;
  status: 'pending' | 'added' | 'dismissed';
  addedPlaceName: string;
  resolvedByAdmin: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}


