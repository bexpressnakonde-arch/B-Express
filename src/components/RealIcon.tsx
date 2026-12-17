import iconMapPinRed from '../assets/images/icon_map_pin_red_1797369825040.jpg';
import iconPromoGiftPurple from '../assets/images/icon_promo_gift_purple_1797369825545.jpg';
import iconShieldBadge from '../assets/images/icon_shield_badge_1797355871479.jpg';
import iconPhoneOrange from '../assets/images/icon_phone_orange_1797369825665.jpg';
import iconCashMoney from '../assets/images/icon_cash_money_1797355873178.jpg';
import iconGoldStar from '../assets/images/icon_gold_star_1797355872696.jpg';
import iconHomeTeal from '../assets/images/icon_home_teal_1797369826078.jpg';
import iconSettingsViolet from '../assets/images/icon_settings_violet_1797369826691.jpg';
import iconClockCoral from '../assets/images/icon_clock_coral_1797369827319.jpg';
import { BRAND_MARK_IMAGE, VEHICLE_CATEGORY_IMAGES } from '../data/nakondePlaces';

export type RealIconName =
  | 'home'
  | 'mapPin'
  | 'promoGift'
  | 'shield'
  | 'phone'
  | 'cash'
  | 'star'
  | 'settings'
  | 'clock'
  | 'car'
  | 'carEconomy'
  | 'carExecutive'
  | 'moto'
  | 'motoExpress'
  | 'truck'
  | 'truckPickup'
  | 'truckHeavy'
  | 'brand';

export const REAL_ICON_SRC: Record<RealIconName, string> = {
  home: iconHomeTeal,
  mapPin: iconMapPinRed,
  promoGift: iconPromoGiftPurple,
  shield: iconShieldBadge,
  phone: iconPhoneOrange,
  cash: iconCashMoney,
  star: iconGoldStar,
  settings: iconSettingsViolet,
  clock: iconClockCoral,
  car: VEHICLE_CATEGORY_IMAGES.car_comfort,
  carEconomy: VEHICLE_CATEGORY_IMAGES.car_economy,
  carExecutive: VEHICLE_CATEGORY_IMAGES.car_executive,
  moto: VEHICLE_CATEGORY_IMAGES.moto_budget,
  motoExpress: VEHICLE_CATEGORY_IMAGES.moto_express,
  truck: VEHICLE_CATEGORY_IMAGES.truck_canter,
  truckPickup: VEHICLE_CATEGORY_IMAGES.truck_pickup,
  truckHeavy: VEHICLE_CATEGORY_IMAGES.truck_heavy,
  brand: BRAND_MARK_IMAGE,
};

/** Distinct color-coded tile frame for each icon so every category pops in its own vibrant color */
const REAL_ICON_TILE_STYLE: Record<RealIconName, string> = {
  home: 'bg-teal-50 ring-teal-400/80',
  mapPin: 'bg-red-50 ring-red-400/80',
  promoGift: 'bg-fuchsia-50 ring-fuchsia-400/80',
  shield: 'bg-emerald-50 ring-emerald-400/80',
  phone: 'bg-orange-50 ring-orange-400/80',
  cash: 'bg-lime-50 ring-lime-500/80',
  star: 'bg-amber-50 ring-amber-400/80',
  settings: 'bg-violet-50 ring-violet-400/80',
  clock: 'bg-rose-50 ring-rose-400/80',
  car: 'bg-blue-50 ring-blue-400/80',
  carEconomy: 'bg-sky-50 ring-sky-400/80',
  carExecutive: 'bg-indigo-50 ring-indigo-400/80',
  moto: 'bg-cyan-50 ring-cyan-400/80',
  motoExpress: 'bg-amber-50 ring-orange-500/80',
  truck: 'bg-amber-50 ring-amber-500/80',
  truckPickup: 'bg-orange-50 ring-orange-400/80',
  truckHeavy: 'bg-indigo-50 ring-amber-500/80',
  brand: 'bg-blue-50 ring-blue-500/80',
};

interface RealIconProps {
  name: RealIconName;
  alt?: string;
  className?: string;
  /** Default true wraps the photorealistic icon in a distinct color-coded tile frame */
  tile?: boolean;
}

export function RealIcon({ name, alt = '', className = 'w-5 h-5', tile = true }: RealIconProps) {
  const isVehicle =
    name === 'car' ||
    name === 'carEconomy' ||
    name === 'carExecutive' ||
    name === 'moto' ||
    name === 'motoExpress' ||
    name === 'truck' ||
    name === 'truckPickup' ||
    name === 'truckHeavy';

  return (
    <img
      src={REAL_ICON_SRC[name]}
      alt={alt}
      referrerPolicy="no-referrer"
      className={`inline-block shrink-0 select-none ${
        isVehicle ? 'object-cover' : 'object-contain'
      } ${
        tile
          ? `rounded-md p-[1.5px] shadow-2xs ring-[1.5px] ${REAL_ICON_TILE_STYLE[name]}`
          : ''
      } ${className}`}
    />
  );
}
