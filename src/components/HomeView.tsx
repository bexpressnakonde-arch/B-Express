import {
  ADMIN_CONTACT_PHONE,
  BRAND_MARK_IMAGE,
  DEFAULT_DRIVER_PHOTO,
  RIDE_CATEGORIES,
  calculateNakondeFare,
} from '../data/nakondePlaces';
import type {
  AppConfig,
  AppPage,
  DriverPublic,
  HomepageAdvert,
  PricingSettings,
  RideCategory,
} from '../types';
import { HomepageAdvertShowcase } from './HomepageAdvertShowcase';
import { RealIcon } from './RealIcon';

interface HomeViewProps {
  config: AppConfig;
  pricing: PricingSettings;
  onlineDrivers: DriverPublic[];
  homepageAdverts: HomepageAdvert[];
  onNavigate: (page: AppPage, initialCategory?: RideCategory) => void;
}

export function HomeView({
  config,
  pricing,
  onlineDrivers,
  homepageAdverts,
  onNavigate,
}: HomeViewProps) {
  const topDrivers = [...onlineDrivers]
    .sort((a, b) => (b.ratingAvg || 5) - (a.ratingAvg || 5))
    .slice(0, 4);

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
                Open the Customer booking page to see the live Nakonde map with online motorbikes, taxi cars &amp; ride trucks.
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
      </div>
    </div>
  );
}
