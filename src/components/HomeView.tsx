import { useState } from 'react';
import {
  Check,
  Copy,
  Download,
  Mail,
  MapPin,
  MessageCircle,
  Phone,
  X,
} from 'lucide-react';
import {
  ADMIN_CONTACT_PHONE,
  BRAND_MARK_IMAGE,
  DEFAULT_DRIVER_PHOTO,
  MAIN_ADMIN_EMAIL,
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
import { safeCopyText } from '../utils/embedCompat';
import { HomepageAdvertShowcase } from './HomepageAdvertShowcase';
import { OpenInGoogleMapsButton } from './OpenInGoogleMapsButton';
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
  const [showContactsModal, setShowContactsModal] = useState(false);
  const [contactsRevealedInPanel, setContactsRevealedInPanel] = useState(false);
  const [copiedField, setCopiedField] = useState<string | null>(null);

  const adminPhone = pricing.adminMomoNumber || ADMIN_CONTACT_PHONE;
  const cleanAdminTel = adminPhone.replace(/\s+/g, '');
  const cleanWhatsappDigits = cleanAdminTel.replace(/[^\d]/g, '').replace(/^0/, '260');
  const adminEmail = MAIN_ADMIN_EMAIL;

  const handleCopyContact = async (key: string, text: string) => {
    await safeCopyText(text);
    setCopiedField(key);
    window.setTimeout(() => {
      setCopiedField((prev) => (prev === key ? null : prev));
    }, 2200);
  };

  const handleDownloadVCard = () => {
    const vcard = [
      'BEGIN:VCARD',
      'VERSION:3.0',
      'FN:B-Express Nakonde Dispatch & Support',
      'ORG:B-Express Nakonde',
      `TEL;TYPE=CELL,VOICE:${cleanAdminTel}`,
      `EMAIL;TYPE=INTERNET:${adminEmail}`,
      'ADR;TYPE=WORK:;;Great North Road (T2);Nakonde;Muchinga;;Zambia',
      'END:VCARD',
    ].join('\r\n');
    const blob = new Blob([vcard], { type: 'text/vcard;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'B-Express-Nakonde-Contacts.vcf';
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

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
              <button
                type="button"
                onClick={() => setShowContactsModal(true)}
                className="min-h-[48px] px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-sm rounded-xl flex items-center gap-2 shadow-xs transition-colors"
              >
                <Phone className="w-4 h-4 shrink-0" />
                <span>Get Contacts</span>
              </button>
              <OpenInGoogleMapsButton className="min-h-[48px] px-4 py-2.5 bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white font-extrabold text-sm rounded-xl inline-flex items-center justify-center gap-2 shadow-xs transition-colors whitespace-nowrap" />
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
          adminPhone={adminPhone}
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

          <div className="space-y-4">
            {/* Online Favorite Drivers Card */}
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
                  Open the Customer booking page to see the live map with online motorbikes, taxi cars &amp; ride trucks.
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

            {/* Dedicated Contact Panel with "Get Contacts" Button */}
            <div className="bg-white border-2 border-emerald-200 rounded-2xl p-5 space-y-3.5 shadow-xs">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <div className="w-10 h-10 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-center shrink-0">
                    <RealIcon name="phone" alt="Contact Panel" tile={false} className="w-6 h-6" />
                  </div>
                  <div>
                    <h3 className="text-sm font-extrabold text-blue-950">
                      B-Express Contact Panel
                    </h3>
                    <p className="text-[11px] text-slate-500">
                      24/7 Dispatch, Driver Support &amp; Inquiries
                    </p>
                  </div>
                </div>
              </div>

              <p className="text-xs text-slate-600 leading-relaxed">
                Need help with a ride, driver subscription, promo code, or advert? Click below to view, call, WhatsApp, or save official B-Express contacts.
              </p>

              <button
                type="button"
                onClick={() => {
                  setContactsRevealedInPanel((prev) => !prev);
                  setShowContactsModal(true);
                }}
                className="w-full min-h-[44px] px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-xs sm:text-sm rounded-xl shadow-xs flex items-center justify-center gap-2 transition-colors"
              >
                <Phone className="w-4 h-4 shrink-0" />
                <span>Get Contacts</span>
              </button>

              {contactsRevealedInPanel && (
                <div className="pt-2 border-t border-emerald-100 space-y-2 text-xs">
                  <div className="flex items-center justify-between gap-2 bg-emerald-50/60 border border-emerald-200 rounded-xl px-3 py-2">
                    <div className="min-w-0">
                      <div className="text-[10px] font-bold uppercase text-emerald-800">
                        Phone &amp; MoMo Dispatch
                      </div>
                      <div className="font-mono font-extrabold text-slate-900 truncate">
                        {adminPhone}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleCopyContact('panel-phone', adminPhone)}
                      className="px-2.5 py-1 rounded-lg bg-white border border-emerald-200 text-emerald-800 font-bold text-[11px] inline-flex items-center gap-1 shrink-0"
                    >
                      {copiedField === 'panel-phone' ? (
                        <>
                          <Check className="w-3 h-3" />
                          Copied
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3" />
                          Copy
                        </>
                      )}
                    </button>
                  </div>

                  <div className="flex items-center justify-between gap-2 bg-blue-50/60 border border-blue-200 rounded-xl px-3 py-2">
                    <div className="min-w-0">
                      <div className="text-[10px] font-bold uppercase text-blue-800">
                        Official Email
                      </div>
                      <div className="font-mono font-bold text-slate-900 truncate text-[11px]">
                        {adminEmail}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleCopyContact('panel-email', adminEmail)}
                      className="px-2.5 py-1 rounded-lg bg-white border border-blue-200 text-blue-800 font-bold text-[11px] inline-flex items-center gap-1 shrink-0"
                    >
                      {copiedField === 'panel-email' ? (
                        <>
                          <Check className="w-3 h-3" />
                          Copied
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3" />
                          Copy
                        </>
                      )}
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-2 pt-0.5">
                    <a
                      href={`tel:${cleanAdminTel}`}
                      className="min-h-[38px] px-3 py-1.5 rounded-xl bg-blue-700 hover:bg-blue-800 text-white font-bold text-xs inline-flex items-center justify-center gap-1.5 transition-colors"
                    >
                      <Phone className="w-3.5 h-3.5" />
                      Call Now
                    </a>
                    <a
                      href={`https://wa.me/${cleanWhatsappDigits}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[38px] px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs inline-flex items-center justify-center gap-1.5 transition-colors"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      WhatsApp
                    </a>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Full B-Express Official Contacts Modal (Opened by clicking "Get Contacts") */}
      {showContactsModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setShowContactsModal(false)}
        >
          <div
            className="bg-white border-2 border-blue-200 rounded-3xl max-w-md w-full overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-gradient-to-r from-blue-950 via-blue-800 to-blue-700 text-white px-5 py-4 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-white p-1.5 flex items-center justify-center shrink-0">
                  <img
                    src={BRAND_MARK_IMAGE}
                    alt="B-Express"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-contain"
                  />
                </div>
                <div>
                  <h3 className="text-base font-extrabold leading-tight">
                    B-Express Official Contacts
                  </h3>
                  <p className="text-[11px] text-blue-100">
                    Call, WhatsApp, Email, or Save Directly to Phone
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowContactsModal(false)}
                aria-label="Close contacts panel"
                className="p-1.5 rounded-full bg-white/10 hover:bg-white/20 text-white transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-3.5">
              {/* Admin & Dispatch Phone */}
              <div className="rounded-2xl bg-emerald-50/70 border border-emerald-200 p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-[10px] font-extrabold uppercase tracking-wider text-emerald-800">
                      Admin &amp; 24/7 Dispatch Line
                    </div>
                    <div className="text-lg font-mono font-extrabold text-slate-950 mt-0.5">
                      {adminPhone}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleCopyContact('modal-phone', adminPhone)}
                    className="px-3 py-1.5 rounded-xl bg-white hover:bg-emerald-100 border border-emerald-300 text-emerald-900 text-xs font-bold inline-flex items-center gap-1.5 transition-colors"
                  >
                    {copiedField === 'modal-phone' ? (
                      <>
                        <Check className="w-3.5 h-3.5" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        Copy
                      </>
                    )}
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <a
                    href={`tel:${cleanAdminTel}`}
                    className="min-h-[40px] px-3 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <Phone className="w-3.5 h-3.5" />
                    Call Now
                  </a>
                  <a
                    href={`https://wa.me/${cleanWhatsappDigits}?text=${encodeURIComponent('Hello B-Express Nakonde, I need assistance.')}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[40px] px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    WhatsApp
                  </a>
                </div>
              </div>

              {/* Official Support Email */}
              <div className="rounded-2xl bg-blue-50/70 border border-blue-200 p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-[10px] font-extrabold uppercase tracking-wider text-blue-800">
                      Official Email Address
                    </div>
                    <div className="text-sm font-mono font-extrabold text-slate-950 truncate mt-0.5">
                      {adminEmail}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleCopyContact('modal-email', adminEmail)}
                    className="px-3 py-1.5 rounded-xl bg-white hover:bg-blue-100 border border-blue-300 text-blue-900 text-xs font-bold inline-flex items-center gap-1.5 shrink-0 transition-colors"
                  >
                    {copiedField === 'modal-email' ? (
                      <>
                        <Check className="w-3.5 h-3.5" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        Copy
                      </>
                    )}
                  </button>
                </div>
                <a
                  href={`mailto:${adminEmail}?subject=${encodeURIComponent('B-Express Inquiry')}`}
                  className="w-full min-h-[38px] px-3 py-2 rounded-xl bg-white hover:bg-blue-100 border border-blue-300 text-blue-900 text-xs font-extrabold inline-flex items-center justify-center gap-1.5 transition-colors"
                >
                  <Mail className="w-3.5 h-3.5" />
                  Send Email
                </a>
              </div>

              {/* Office Location */}
              <div className="rounded-2xl bg-slate-50 border border-slate-200 px-3.5 py-2.5 flex items-start gap-2.5 text-xs">
                <MapPin className="w-4 h-4 text-blue-700 shrink-0 mt-0.5" />
                <div>
                  <div className="font-extrabold text-slate-900">B-Express Dispatch Office</div>
                  <div className="text-slate-600">
                    Nakonde Town &amp; Zambia–Tanzania Border Post (Great North Road T2)
                  </div>
                </div>
              </div>

              {/* Save to Phone Contacts (.vcf) + Copy All */}
              <div className="grid grid-cols-2 gap-2 pt-1">
                <button
                  type="button"
                  onClick={handleDownloadVCard}
                  className="min-h-[42px] px-3 py-2 rounded-xl bg-blue-950 hover:bg-blue-900 text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 transition-colors"
                >
                  <Download className="w-3.5 h-3.5" />
                  Save Contact
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void handleCopyContact(
                      'modal-all',
                      `B-Express Nakonde Contacts\nPhone / MoMo: ${adminPhone}\nEmail: ${adminEmail}\nLocation: Nakonde Town & Border Post (T2)`
                    )
                  }
                  className="min-h-[42px] px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-900 text-xs font-extrabold inline-flex items-center justify-center gap-1.5 transition-colors"
                >
                  {copiedField === 'modal-all' ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                      All Copied!
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      Copy All
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
