import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Crosshair, MapPin, Navigation, Volume2 } from 'lucide-react';
import {
  ADMIN_CONTACT_PHONE,
  BRAND_MARK_IMAGE,
  DEFAULT_DRIVER_PHOTO,
  NAKONDE_CENTER,
  RIDE_CATEGORIES,
  calculateNakondeFare,
  findNearestNakondePlace,
} from '../data/nakondePlaces';
import type {
  AppConfig,
  AppPage,
  DriverPublic,
  HomepageAdvert,
  LatLngLiteral,
  PricingSettings,
  RideCategory,
  RouteMetrics,
} from '../types';
import { HomepageAdvertShowcase } from './HomepageAdvertShowcase';
import { NakondeMap, type MapPickedPlace } from './NakondeMap';
import { NakondeSearchBox, type SelectedLocation } from './NakondeSearchBox';
import { NavigationDirectionsCard } from './NavigationDirectionsCard';
import { RealIcon } from './RealIcon';
import { speakNavigationEnd, unlockVoiceNavigationAudio } from '../utils/voiceNavigation';

interface HomeViewProps {
  config: AppConfig;
  pricing: PricingSettings;
  onlineDrivers: DriverPublic[];
  homepageAdverts: HomepageAdvert[];
  userLocation: LatLngLiteral | null;
  gpsStatus: 'scanning' | 'active' | 'outside_nakonde' | 'off';
  onRequestPhoneGps: () => void;
  onNavigate: (page: AppPage, initialCategory?: RideCategory) => void;
}

export function HomeView({
  config,
  pricing,
  onlineDrivers,
  homepageAdverts,
  userLocation,
  gpsStatus,
  onRequestPhoneGps,
  onNavigate,
}: HomeViewProps) {
  const [navOriginLocation, setNavOriginLocation] = useState<SelectedLocation | null>(null);
  const [navDestination, setNavDestination] = useState<SelectedLocation | null>(null);
  const [mapPinMode, setMapPinMode] = useState<'from' | 'going'>('from');
  const [showOriginChoicePrompt, setShowOriginChoicePrompt] = useState(true);
  const [pendingCurrentLocationPin, setPendingCurrentLocationPin] = useState(false);
  const [homeRouteMetrics, setHomeRouteMetrics] = useState<RouteMetrics | null>(null);
  const [voiceNavActive, setVoiceNavActive] = useState(false);
  const [arrivedMessage, setArrivedMessage] = useState<string | null>(null);
  const fromInputRef = useRef<HTMLInputElement | null>(null);
  const goingInputRef = useRef<HTMLInputElement | null>(null);

  const topDrivers = [...onlineDrivers]
    .sort((a, b) => (b.ratingAvg || 5) - (a.ratingAvg || 5))
    .slice(0, 4);

  const buildCurrentLocationSelection = (coords: LatLngLiteral): SelectedLocation => {
    const nearest = findNearestNakondePlace(coords);
    const label =
      nearest.distanceKm <= 8
        ? `Current Location · Near ${nearest.place.name}`
        : `Current Location (${coords.lat.toFixed(4)}, ${coords.lng.toFixed(4)})`;
    return {
      name: label,
      lat: coords.lat,
      lng: coords.lng,
      zone: nearest.place.zone,
    };
  };

  // Only pin Current Location into "From" when the user explicitly clicked "Allow & Pin My Current Location"
  useEffect(() => {
    if (!pendingCurrentLocationPin || !userLocation) return;
    setNavOriginLocation(buildCurrentLocationSelection(userLocation));
    setPendingCurrentLocationPin(false);
    setShowOriginChoicePrompt(false);
    setMapPinMode('going');
  }, [pendingCurrentLocationPin, userLocation]);

  const handleRequestPinCurrentLocation = () => {
    setShowOriginChoicePrompt(false);
    if (userLocation) {
      setNavOriginLocation(buildCurrentLocationSelection(userLocation));
      setMapPinMode('going');
      return;
    }
    setPendingCurrentLocationPin(true);
    onRequestPhoneGps();
  };

  const handleChooseManualFrom = () => {
    setPendingCurrentLocationPin(false);
    setShowOriginChoicePrompt(false);
    setMapPinMode('from');
    window.setTimeout(() => {
      fromInputRef.current?.focus();
    }, 30);
  };

  const handleMapPick = (coords: LatLngLiteral, pickedPlace?: MapPickedPlace) => {
    setArrivedMessage(null);
    const nearest = findNearestNakondePlace(coords);
    const nextLoc: SelectedLocation = pickedPlace
      ? {
          name: pickedPlace.name,
          lat: pickedPlace.lat,
          lng: pickedPlace.lng,
          zone: nearest.place.zone,
          category: pickedPlace.address || pickedPlace.category || 'Nakonde Map Landmark',
        }
      : {
          name:
            nearest.distanceKm <= 1.5
              ? `Near ${nearest.place.name}`
              : `Map Point (${coords.lat.toFixed(4)}, ${coords.lng.toFixed(4)})`,
          lat: coords.lat,
          lng: coords.lng,
          zone: nearest.place.zone,
        };

    if (mapPinMode === 'from') {
      setNavOriginLocation(nextLoc);
      setShowOriginChoicePrompt(false);
      setMapPinMode('going');
    } else {
      setNavDestination(nextLoc);
    }
  };

  const fromLabel = navOriginLocation?.name || 'Not set yet (Optional: pin Current Location or add manually)';

  return (
    <div className="flex-1 overflow-y-auto bg-blue-50/30">
      {/* Top Axis: Hero, Quick Actions, Promotions & Fare Snapshot */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-6">
        <div className="bg-white border border-blue-200 rounded-3xl p-5 sm:p-7 shadow-sm">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
            <div className="flex items-start gap-4 max-w-2xl">
              <img
                src={BRAND_MARK_IMAGE}
                alt="B-Express"
                referrerPolicy="no-referrer"
                className="w-16 h-16 sm:w-20 sm:h-20 object-contain shrink-0"
              />
              <div>
                <div className="text-xs font-extrabold uppercase tracking-wider text-blue-600">
                  B-Express Home · Classic Nakonde &amp; Border Map
                </div>
                <h1 className="text-2xl sm:text-3xl font-extrabold text-blue-950 tracking-tight font-display mt-0.5">
                  {config.homeTitle}
                </h1>
                <p className="text-sm text-slate-600 mt-1.5 leading-relaxed">
                  {config.homeSubtitle}
                </p>
              </div>
            </div>

            {/* Admin-configurable Primary Action Buttons */}
            <div className="flex flex-wrap gap-2.5 shrink-0">
              <button
                type="button"
                onClick={() => onNavigate('customer')}
                className="min-h-[48px] px-5 py-2.5 bg-blue-700 hover:bg-blue-800 text-white font-extrabold text-sm rounded-xl shadow-sm flex items-center gap-2 transition-colors"
              >
                <RealIcon name="mapPin" alt="Request Ride" className="w-5 h-5" />
                {config.requestRideButtonText}
              </button>
              <button
                type="button"
                onClick={() => onNavigate('driver')}
                className="min-h-[48px] px-4 py-2.5 bg-blue-50 hover:bg-blue-100 border border-blue-200 text-blue-950 font-bold text-sm rounded-xl flex items-center gap-2 transition-colors"
              >
                <RealIcon name="car" alt="Driver Portal" className="w-6 h-5" />
                {config.driverPortalButtonText}
              </button>
              {config.promoCodesEnabled && (
                <button
                  type="button"
                  onClick={() => onNavigate('promos')}
                  className="min-h-[48px] px-4 py-2.5 bg-white hover:bg-blue-50 border border-blue-200 text-blue-900 font-bold text-sm rounded-xl flex items-center gap-2 transition-colors"
                >
                  <RealIcon name="promoGift" alt="Promo" className="w-5 h-5" />
                  {config.promoButtonText}
                </button>
              )}
              <a
                href={`tel:${(pricing.adminMomoNumber || ADMIN_CONTACT_PHONE).replace(/\s+/g, '')}`}
                className="min-h-[48px] px-4 py-2.5 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-950 font-bold text-sm rounded-xl flex items-center gap-2 transition-colors"
              >
                <RealIcon name="phone" alt="Call Admin" className="w-5 h-5" />
                <span>
                  Admin:{' '}
                  <span className="font-mono font-extrabold">
                    {pricing.adminMomoNumber || ADMIN_CONTACT_PHONE}
                  </span>
                </span>
              </a>
            </div>
          </div>

          {/* Admin-Editable Promotion Banner */}
          {config.promoBannerEnabled && (
            <div className="mt-5 bg-gradient-to-r from-blue-900 to-blue-700 text-white rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-start gap-3">
                <div className="w-11 h-11 rounded-xl bg-white flex items-center justify-center shrink-0 p-1 shadow-xs">
                  <RealIcon name="promoGift" alt="Promotion" tile={false} className="w-9 h-9" />
                </div>
                <div>
                  <div className="text-xs font-extrabold uppercase tracking-wider text-sky-200">
                    {config.promoBannerTitle}
                  </div>
                  <p className="text-sm font-medium text-white/95 mt-0.5">
                    {config.promoBannerText}
                  </p>
                </div>
              </div>
              {config.promoCodesEnabled && (
                <button
                  type="button"
                  onClick={() => onNavigate('promos')}
                  className="min-h-[42px] px-4 bg-white hover:bg-blue-50 text-blue-950 font-extrabold text-xs rounded-xl shrink-0 transition-colors"
                >
                  Request Promo Code
                </button>
              )}
            </div>
          )}
        </div>

        {/* Automated Homepage Promotion & Local Adverts (Strictly on Home Page Only) */}
        <HomepageAdvertShowcase
          adverts={homepageAdverts}
          adminPhone={pricing.adminMomoNumber || ADMIN_CONTACT_PHONE}
        />

        {/* Three Distinct Ride Segments: Motorbikes, Taxi Cars & Ride Trucks */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-start">
          <div className="lg:col-span-2 space-y-4">
            {/* Segment 1: Motorbikes */}
            {config.motorcyclesEnabled && (
              <div className="bg-white border border-sky-200 rounded-2xl p-4 space-y-3 shadow-xs">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-extrabold text-blue-950 flex items-center gap-2">
                    <RealIcon name="moto" alt="Motorbikes" className="w-6 h-5" />
                    Motorbikes ({config.motoButtonText})
                  </h3>
                  <button
                    type="button"
                    onClick={() => onNavigate('customer', 'moto_budget')}
                    className="text-[11px] font-bold text-sky-700 hover:underline"
                  >
                    Book Bike →
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {RIDE_CATEGORIES.filter((c) => c.vehicleType === 'motorcycle').map((cat) => {
                    const quote = calculateNakondeFare(
                      'Nakonde Market',
                      'Nakonde Town Center',
                      'town',
                      1.8,
                      pricing,
                      'motorcycle',
                      cat.id
                    );
                    return (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => onNavigate('customer', cat.id)}
                        className="w-full flex items-center justify-between gap-2.5 p-2.5 rounded-xl border border-sky-100 hover:border-sky-400 hover:bg-sky-50/50 transition-colors text-left"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <img
                            src={cat.image}
                            alt={cat.name}
                            referrerPolicy="no-referrer"
                            className="w-16 h-11 rounded-lg object-contain bg-white p-0.5 border border-sky-100 shrink-0"
                          />
                          <div className="min-w-0">
                            <div className="text-xs font-extrabold text-blue-950 truncate">{cat.name}</div>
                            <div className="text-[10px] text-slate-500">
                              {cat.tierLabel} · {cat.seats}
                            </div>
                          </div>
                        </div>
                        <span className="font-mono font-extrabold text-xs text-sky-800 shrink-0">
                          K{quote.priceZmw}+
                        </span>
                      </button>
                    );
                  })}
                </div>
                <p className="text-[11px] text-slate-500">
                  10% OFF even for first-time promo code riders. Peak hours add +{pricing.peakSurchargePercent ?? 5}%.
                </p>
              </div>
            )}

            {/* Segment 2: Taxi Cars */}
            <div className="bg-white border border-blue-200 rounded-2xl p-4 space-y-3 shadow-xs">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-extrabold text-blue-950 flex items-center gap-2">
                  <RealIcon name="car" alt="Taxi Cars" className="w-6 h-5" />
                  Taxi Cars ({config.carButtonText})
                </h3>
                <button
                  type="button"
                  onClick={() => onNavigate('customer', 'car_economy')}
                  className="text-[11px] font-bold text-blue-700 hover:underline"
                >
                  Book Car →
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                {RIDE_CATEGORIES.filter((c) => c.vehicleType === 'car').map((cat) => {
                  const quote = calculateNakondeFare(
                    'Nakonde Market',
                    'Nakonde Town Center',
                    'town',
                    1.8,
                    pricing,
                    'car',
                    cat.id
                  );
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => onNavigate('customer', cat.id)}
                      className="w-full flex items-center justify-between gap-2.5 p-2.5 rounded-xl border border-blue-100 hover:border-blue-400 hover:bg-blue-50/50 transition-colors text-left"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <img
                          src={cat.image}
                          alt={cat.name}
                          referrerPolicy="no-referrer"
                          className="w-14 h-10 rounded-lg object-contain bg-white p-0.5 border border-blue-100 shrink-0"
                        />
                        <div className="min-w-0">
                          <div className="text-xs font-extrabold text-blue-950 truncate">{cat.name}</div>
                          <div className="text-[10px] text-slate-500">
                            {cat.tierLabel} · {cat.seats}
                          </div>
                        </div>
                      </div>
                      <span className="font-mono font-extrabold text-xs text-blue-950 shrink-0">
                        K{quote.priceZmw}+
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Segment 3: Ride Trucks (Goods & Cargo Hire) */}
            {(config.trucksEnabled ?? true) && (
              <div className="bg-white border border-amber-200 rounded-2xl p-4 space-y-3 shadow-xs">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-extrabold text-amber-950 flex items-center gap-2">
                    <RealIcon name="truck" alt="Ride Trucks" className="w-6 h-5" />
                    Ride Trucks — Goods &amp; Cargo ({config.truckButtonText || 'Ride Truck'})
                  </h3>
                  <button
                    type="button"
                    onClick={() => onNavigate('customer', 'truck_pickup')}
                    className="text-[11px] font-bold text-amber-700 hover:underline"
                  >
                    Hire Nearest Truck →
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  {RIDE_CATEGORIES.filter((c) => c.vehicleType === 'truck').map((cat) => {
                    const quote = calculateNakondeFare(
                      'Nakonde Market',
                      'Nakonde Town Center',
                      'town',
                      1.8,
                      pricing,
                      'truck',
                      cat.id
                    );
                    return (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => onNavigate('customer', cat.id)}
                        className="w-full flex items-center justify-between gap-2.5 p-2.5 rounded-xl border border-amber-100 hover:border-amber-400 hover:bg-amber-50/50 transition-colors text-left"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <img
                            src={cat.image}
                            alt={cat.name}
                            referrerPolicy="no-referrer"
                            className="w-14 h-10 rounded-lg object-contain bg-white p-0.5 border border-amber-100 shrink-0"
                          />
                          <div className="min-w-0">
                            <div className="text-xs font-extrabold text-amber-950 truncate">{cat.name}</div>
                            <div className="text-[10px] text-slate-500">
                              {cat.seats}
                            </div>
                          </div>
                        </div>
                        <span className="font-mono font-extrabold text-xs text-amber-900 shrink-0">
                          K{quote.priceZmw}+
                        </span>
                      </button>
                    );
                  })}
                </div>
                <p className="text-[11px] text-slate-500">
                  Carry goods, furniture, shop stock, or border cargo by booking the nearest online Ride Truck.
                </p>
              </div>
            )}
          </div>

          <div className="bg-white border border-blue-200 rounded-2xl p-5 space-y-2.5 shadow-xs">
            <div className="flex items-center justify-between">
              <span className="text-xs font-extrabold text-blue-950 flex items-center gap-1.5">
                <RealIcon name="shield" alt="Verified Drivers" className="w-5 h-5" />
                Online Favorite Drivers
              </span>
              <span className="text-xs font-mono font-bold text-emerald-700">
                {onlineDrivers.length} Online
              </span>
            </div>
            {topDrivers.length === 0 ? (
              <p className="text-xs text-slate-500 pt-1">
                Sign in and check the live Nakonde Classic Map below for active motorbikes, taxi cars &amp; ride trucks.
              </p>
            ) : (
              <div className="space-y-1.5">
                {topDrivers.map((d) => (
                  <div key={d.uid} className="flex items-center justify-between text-xs">
                    <div className="flex items-center gap-2 min-w-0">
                      <img
                        src={d.driverPhoto || DEFAULT_DRIVER_PHOTO}
                        alt={d.displayName}
                        referrerPolicy="no-referrer"
                        className="w-6 h-6 rounded-full object-cover border border-blue-200"
                      />
                      <span className="font-bold text-slate-800 truncate">{d.displayName}</span>
                    </div>
                    <span className="inline-flex items-center gap-1 font-mono font-bold text-blue-700">
                      <RealIcon name="star" alt="Rating" tile={false} className="w-4 h-4" />
                      {(d.ratingCount > 0 ? d.ratingAvg : 5).toFixed(1)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Open Google Maps in Nakonde & Neighboring Towns + Current Location Tab */}
        <div className="bg-white border border-blue-200 rounded-3xl overflow-hidden shadow-sm">
          <div className="px-5 py-4 border-b border-blue-100 bg-gradient-to-r from-blue-50 via-white to-emerald-50/60 space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-blue-700 text-white flex items-center justify-center shrink-0 shadow-xs">
                  <Navigation className="w-5 h-5" />
                </div>
                <div>
                  <div className="text-[11px] font-extrabold uppercase tracking-wider text-emerald-700">
                    Classic Street Map · Nakonde &amp; Border Corridor
                  </div>
                  <h2 className="text-base sm:text-lg font-extrabold text-blue-950 leading-tight">
                    Interactive Nakonde Map · Local Areas, Current Location &amp; Voice Directions
                  </h2>
                  <p className="text-xs text-slate-600 mt-0.5">
                    Pan, zoom, and switch between Default, Terrain, and Night layers. Search local Nakonde areas like Katozi, Ntindi, and Wulondo Checkpoint or tap any pin on the map for spoken directions.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('customer')}
                className="min-h-[38px] px-3.5 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs font-extrabold transition-colors shrink-0"
              >
                Open Full Booking Map →
              </button>
            </div>

            {/* Optional From (Blue) -> Where I'm Going (Green) Direction Panel */}
            <div className="bg-white border border-blue-200 rounded-2xl p-3.5 space-y-3 shadow-xs">
              {showOriginChoicePrompt && !navOriginLocation && (
                <div className="bg-blue-900 text-white rounded-xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="space-y-0.5">
                    <div className="text-xs font-extrabold">
                      Set where you are (From) — Optional Current Location
                    </div>
                    <p className="text-[11px] text-blue-100">
                      Choose to grant permission to pin your Current Location, or add your own starting place first and later add your Green destination.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={handleRequestPinCurrentLocation}
                      className="min-h-[38px] px-3 rounded-xl bg-white hover:bg-blue-50 text-blue-950 text-xs font-extrabold flex items-center gap-1.5 transition-colors"
                    >
                      <Crosshair className="w-3.5 h-3.5 text-blue-700 shrink-0" />
                      <span>
                        {pendingCurrentLocationPin && gpsStatus === 'scanning'
                          ? 'Asking Permission...'
                          : 'Allow & Pin Current Location'}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={handleChooseManualFrom}
                      className="min-h-[38px] px-3 rounded-xl bg-blue-800 hover:bg-blue-700 border border-blue-500 text-white text-xs font-bold flex items-center gap-1.5 transition-colors"
                    >
                      <MapPin className="w-3.5 h-3.5 shrink-0" />
                      <span>Add My Location Manually</span>
                    </button>
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-extrabold text-blue-950 min-w-0">
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-blue-700 text-white shrink-0">
                    <MapPin className="w-3.5 h-3.5" />
                    Route Planner
                  </span>
                  <span className="text-slate-600 font-semibold truncate">
                    {navOriginLocation
                      ? `From: ${navOriginLocation.name}${navDestination ? ` → ${navDestination.name}` : ' (now add Green destination)'}`
                      : 'Choose your From location (optional GPS or manual), then add where you are going'}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={handleRequestPinCurrentLocation}
                    className="min-h-[34px] px-2.5 rounded-xl border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-950 text-xs font-bold flex items-center gap-1.5 transition-colors"
                  >
                    <Crosshair className="w-3.5 h-3.5 text-blue-700 shrink-0" />
                    <span>
                      {pendingCurrentLocationPin && gpsStatus === 'scanning'
                        ? 'Asking Permission...'
                        : 'Pin Current Location'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMapPinMode('going');
                      goingInputRef.current?.focus();
                    }}
                    className="min-h-[34px] px-2.5 rounded-xl border border-emerald-600 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold flex items-center gap-1.5 transition-colors"
                  >
                    <Navigation className="w-3.5 h-3.5 shrink-0" />
                    <span>Add Green Destination</span>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 items-start">
                <NakondeSearchBox
                  inputRef={fromInputRef}
                  label="From · Where I Am (Blue Pin · Optional Current Location or Type)"
                  placeholder="Add where you are (e.g. Katozi, Nakonde Market, Ntindi) or pin Current Location..."
                  value={navOriginLocation}
                  accent="pickup"
                  showLocalKeywordHints={false}
                  onUseCurrentLocation={handleRequestPinCurrentLocation}
                  currentLocationLoading={pendingCurrentLocationPin && gpsStatus === 'scanning'}
                  onSelect={(loc) => {
                    setArrivedMessage(null);
                    setShowOriginChoicePrompt(false);
                    setNavOriginLocation(loc);
                    setMapPinMode('going');
                  }}
                  onClear={() => {
                    setNavOriginLocation(null);
                    setHomeRouteMetrics(null);
                    setVoiceNavActive(false);
                    setArrivedMessage(null);
                    setMapPinMode('from');
                  }}
                />

                <NakondeSearchBox
                  inputRef={goingInputRef}
                  label="Where I'm Going (Green Pin · Local Nakonde Keywords)"
                  placeholder="Type Katozi, Ntindi, Wulondo Checkpoint, or any Nakonde landmark..."
                  value={navDestination}
                  accent="dropoff"
                  showLocalKeywordHints={true}
                  onSelect={(loc) => {
                    setArrivedMessage(null);
                    setNavDestination(loc);
                  }}
                  onClear={() => {
                    setNavDestination(null);
                    setHomeRouteMetrics(null);
                    setVoiceNavActive(false);
                    setArrivedMessage(null);
                  }}
                />
              </div>

              {/* Tap-Map Mode Switcher (Blue From vs Green Going To) */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-blue-100">
                <span className="text-[11px] font-semibold text-slate-600">
                  Or tap any landmark or street directly on the Classic Nakonde Map below:
                </span>
                <div className="flex items-center gap-1 bg-blue-50 border border-blue-100 rounded-xl p-1">
                  <button
                    type="button"
                    onClick={() => setMapPinMode('from')}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors ${
                      mapPinMode === 'from'
                        ? 'bg-blue-600 text-white'
                        : 'text-slate-600 hover:text-blue-900'
                    }`}
                  >
                    Tap map: From (Blue)
                  </button>
                  <button
                    type="button"
                    onClick={() => setMapPinMode('going')}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors ${
                      mapPinMode === 'going'
                        ? 'bg-emerald-600 text-white'
                        : 'text-slate-600 hover:text-emerald-800'
                    }`}
                  >
                    Tap map: Where I&apos;m Going (Green)
                  </button>
                </div>
              </div>
            </div>

            {/* Celebratory Arrival Message Card on Home when reached */}
            {arrivedMessage && (
              <div className="bg-emerald-50 border-2 border-emerald-500 rounded-2xl p-3.5 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <CheckCircle2 className="w-6 h-6 text-emerald-600 shrink-0" />
                  <div>
                    <div className="text-sm font-extrabold text-emerald-950">
                      Congratulations! You have reached your destination.
                    </div>
                    <div className="text-xs text-emerald-800">{arrivedMessage}</div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    unlockVoiceNavigationAudio();
                    speakNavigationEnd(arrivedMessage, true, true);
                  }}
                  className="min-h-[36px] px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold flex items-center gap-1.5"
                >
                  <Volume2 className="w-3.5 h-3.5" />
                  <span>Play Voice Note</span>
                </button>
              </div>
            )}
          </div>

          {/* Mobile / Compact Voice Navigation Card above Map */}
          {navOriginLocation && navDestination && homeRouteMetrics && (
            <div className="p-3 bg-blue-50/70 border-b border-blue-100 sm:hidden">
              <NavigationDirectionsCard
                isTripStarted={voiceNavActive}
                title="Classic Map Voice Directions"
                subtitle={`${homeRouteMetrics.distanceKm} km · ~${homeRouteMetrics.durationMins} mins`}
                originLabel={fromLabel}
                destinationName={navDestination.name}
                destinationCoords={{ lat: navDestination.lat, lng: navDestination.lng }}
                userLocation={userLocation}
                steps={homeRouteMetrics.steps}
                routeSource={homeRouteMetrics.source}
                allowAutoVoice={false}
                onArrived={(dest) => setArrivedMessage(dest)}
                onNavigationStateChange={setVoiceNavActive}
              />
            </div>
          )}

          <div className="relative h-[560px] w-full">
            <NakondeMap
              userLocation={userLocation}
              currentLocationLabel={userLocation ? 'Your Current Location' : undefined}
              gpsStatus={gpsStatus}
              followPhoneGps={voiceNavActive}
              onRequestPhoneGps={handleRequestPinCurrentLocation}
              pickup={
                navOriginLocation
                  ? {
                      name: navOriginLocation.name,
                      lat: navOriginLocation.lat,
                      lng: navOriginLocation.lng,
                    }
                  : null
              }
              dropoff={
                navDestination
                  ? {
                      name: navDestination.name,
                      lat: navDestination.lat,
                      lng: navDestination.lng,
                    }
                  : null
              }
              routeOrigin={
                navOriginLocation && navDestination
                  ? { lat: navOriginLocation.lat, lng: navOriginLocation.lng }
                  : null
              }
              routeDestination={
                navOriginLocation && navDestination
                  ? { lat: navDestination.lat, lng: navDestination.lng }
                  : null
              }
              isTripStarted={voiceNavActive}
              onlineDrivers={onlineDrivers}
              focusTarget={
                voiceNavActive && userLocation
                  ? userLocation
                  : navDestination
                    ? { lat: navDestination.lat, lng: navDestination.lng }
                    : navOriginLocation
                      ? { lat: navOriginLocation.lat, lng: navOriginLocation.lng }
                      : userLocation ?? NAKONDE_CENTER
              }
              showAllLandmarks={true}
              onMapClickSelect={handleMapPick}
              onLandmarkSelect={(place) => {
                setArrivedMessage(null);
                const loc: SelectedLocation = {
                  name: place.name,
                  lat: place.lat,
                  lng: place.lng,
                  zone: place.zone,
                  category: place.category,
                };
                if (mapPinMode === 'from') {
                  setNavOriginLocation(loc);
                  setShowOriginChoicePrompt(false);
                  setMapPinMode('going');
                } else {
                  setNavDestination(loc);
                }
              }}
              onRouteComputed={setHomeRouteMetrics}
            />

            {/* Floating Classic Map Voice Navigation HUD on Desktop/Tablet */}
            {navOriginLocation && navDestination && homeRouteMetrics && (
              <div className="hidden sm:block absolute top-3 left-3 z-10 w-[370px] max-w-[calc(100%-250px)]">
                <NavigationDirectionsCard
                  isTripStarted={voiceNavActive}
                  title="Classic Map Voice Directions"
                  subtitle={`${homeRouteMetrics.distanceKm} km · ~${homeRouteMetrics.durationMins} mins`}
                  originLabel={fromLabel}
                  destinationName={navDestination.name}
                  destinationCoords={{ lat: navDestination.lat, lng: navDestination.lng }}
                  userLocation={userLocation}
                  steps={homeRouteMetrics.steps}
                  routeSource={homeRouteMetrics.source}
                  onArrived={(dest) => setArrivedMessage(dest)}
                  onNavigationStateChange={setVoiceNavActive}
                />
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
