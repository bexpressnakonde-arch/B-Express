import { useEffect, useState } from 'react';
import type { RideCategory, VehicleType } from '../types';
import {
  getCachedVehicleCutoutUrl,
  getRealVehicleCutoutUrl,
  preloadAllVehicleCutouts,
} from '../utils/vehicleCutout';

interface TransparentVehicleMarkerProps {
  vehicleType?: VehicleType;
  rideCategory?: RideCategory;
  alt: string;
  sizePx?: number;
  heading?: number;
  highlighted?: boolean;
  className?: string;
}

function resolveCategory(vehicleType?: VehicleType, rideCategory?: RideCategory): RideCategory {
  if (rideCategory) return rideCategory;
  if (vehicleType === 'motorcycle') return 'moto_budget';
  if (vehicleType === 'truck') return 'truck_canter';
  return 'car_comfort';
}

function TransparentSvgVehicleFallback({
  vehicleType,
  sizePx,
  highlighted,
}: {
  vehicleType: VehicleType;
  sizePx: number;
  highlighted?: boolean;
}) {
  const accent = highlighted ? '#2563EB' : '#0F172A';

  if (vehicleType === 'motorcycle') {
    return (
      <svg
        width={sizePx}
        height={sizePx}
        viewBox="0 0 64 64"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className="block select-none"
        style={{ filter: 'drop-shadow(0 3px 4px rgba(15,23,42,0.42))' }}
      >
        <circle cx="16" cy="44" r="10" stroke="#0F172A" strokeWidth="4.5" fill="none" />
        <circle cx="16" cy="44" r="3" fill="#94A3B8" />
        <circle cx="49" cy="44" r="10" stroke="#0F172A" strokeWidth="4.5" fill="none" />
        <circle cx="49" cy="44" r="3" fill="#94A3B8" />
        <path
          d="M16 44L27 29H40L49 44"
          stroke="#0EA5E9"
          strokeWidth="4.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M23 29L35 23L42 29"
          fill="#0284C7"
        />
        <path
          d="M39 20L46 18L49 27"
          stroke={accent}
          strokeWidth="3.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <rect x="19" y="25" width="12" height="5" rx="2.5" fill="#1E293B" />
        <circle cx="51" cy="26" r="3" fill="#FACC15" />
      </svg>
    );
  }

  if (vehicleType === 'truck') {
    return (
      <svg
        width={sizePx}
        height={sizePx}
        viewBox="0 0 64 64"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className="block select-none"
        style={{ filter: 'drop-shadow(0 3px 4px rgba(15,23,42,0.42))' }}
      >
        <rect x="6" y="19" width="32" height="23" rx="3" fill="#F59E0B" stroke="#92400E" strokeWidth="2" />
        <path
          d="M38 24H50L57 32V42H38V24Z"
          fill={highlighted ? '#2563EB' : '#1D4ED8'}
          stroke="#0F172A"
          strokeWidth="2"
          strokeLinejoin="round"
        />
        <path d="M41 27H49L53.5 32H41V27Z" fill="#BAE6FD" />
        <circle cx="17" cy="44" r="6" fill="#1E293B" stroke="#E2E8F0" strokeWidth="2" />
        <circle cx="48" cy="44" r="6" fill="#1E293B" stroke="#E2E8F0" strokeWidth="2" />
      </svg>
    );
  }

  // Default transparent Taxi Car SVG
  return (
    <svg
      width={sizePx}
      height={sizePx}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className="block select-none"
      style={{ filter: 'drop-shadow(0 3px 4px rgba(15,23,42,0.45))' }}
    >
      {/* Illuminated TAXI roof beacon */}
      <rect x="25" y="13" width="14" height="6" rx="2" fill="#FACC15" stroke="#0F172A" strokeWidth="1.5" />
      {/* Car body silhouette with zero background box */}
      <path
        d="M12 33L18 21C19.2 19 21.4 18 24 18H40C42.6 18 44.8 19 46 21L52 33H55C57.2 33 59 34.8 59 37V43C59 44.7 57.7 46 56 46H8C6.3 46 5 44.7 5 43V37C5 34.8 6.8 33 9 33H12Z"
        fill={highlighted ? '#2563EB' : '#0284C7'}
        stroke="#0F172A"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      {/* Windows */}
      <path d="M17 32L21.5 22.5H42.5L47 32H17Z" fill="#E0F2FE" />
      <line x1="32" y1="22.5" x2="32" y2="32" stroke="#0F172A" strokeWidth="2" />
      {/* Headlights */}
      <rect x="53" y="36" width="5" height="3.5" rx="1.5" fill="#FEF08A" />
      <rect x="6" y="36" width="4" height="3.5" rx="1.5" fill="#FCA5A5" />
      {/* Wheels */}
      <circle cx="17" cy="46" r="6" fill="#0F172A" stroke="#E2E8F0" strokeWidth="2" />
      <circle cx="47" cy="46" r="6" fill="#0F172A" stroke="#E2E8F0" strokeWidth="2" />
    </svg>
  );
}

/**
 * Renders a completely backgroundless, transparent vehicle icon (transparent PNG cutout with
 * alpha channel or clean transparent SVG fallback) directly on the map with zero circle/box frame.
 */
export function TransparentVehicleMarker({
  vehicleType = 'car',
  rideCategory,
  alt,
  sizePx = 68,
  heading,
  highlighted = false,
  className = '',
}: TransparentVehicleMarkerProps) {
  const category = resolveCategory(vehicleType, rideCategory);
  const [cutoutUrl, setCutoutUrl] = useState<string | null>(() =>
    getCachedVehicleCutoutUrl(category)
  );
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    preloadAllVehicleCutouts();
    const cached = getCachedVehicleCutoutUrl(category);
    if (cached) {
      setCutoutUrl(cached);
      setImgError(false);
      return;
    }

    let cancelled = false;
    getRealVehicleCutoutUrl(category)
      .then((url) => {
        if (!cancelled && url && url.startsWith('data:image/png')) {
          setCutoutUrl(url);
          setImgError(false);
        }
      })
      .catch(() => {
        if (!cancelled) setImgError(true);
      });

    return () => {
      cancelled = true;
    };
  }, [category]);

  // Vehicles stand 100% upright on top of the map (never slanting), flipping cleanly left/right
  const normalizedHeading =
    typeof heading === 'number' && Number.isFinite(heading) ? ((heading % 360) + 360) % 360 : null;
  const facingWest = normalizedHeading !== null && normalizedHeading > 180 && normalizedHeading < 360;

  // Give trucks slightly larger visual presence and preserve crisp 4:3 upright silhouette
  const effectiveWidth =
    vehicleType === 'truck'
      ? Math.round(sizePx * 1.18)
      : vehicleType === 'motorcycle'
        ? Math.round(sizePx * 0.96)
        : Math.round(sizePx * 1.1);
  const effectiveHeight = Math.round(effectiveWidth * 0.78);

  const dropShadow = highlighted
    ? 'drop-shadow(0 8px 10px rgba(15,23,42,0.52)) drop-shadow(0 0 8px rgba(37,99,235,0.75))'
    : 'drop-shadow(0 7px 8px rgba(15,23,42,0.48)) drop-shadow(0 2px 3px rgba(15,23,42,0.34))';

  return (
    <div
      className={`relative inline-flex flex-col items-center justify-end bg-transparent select-none pointer-events-none ${className}`}
      style={{
        width: `${effectiveWidth}px`,
        height: `${effectiveHeight}px`,
      }}
    >
      {/* Grounded contact shadow directly beneath tires so vehicle pops upright off the map */}
      <span
        aria-hidden="true"
        className="absolute left-1/2 -translate-x-1/2 bottom-0 rounded-full pointer-events-none"
        style={{
          width: `${Math.round(effectiveWidth * 0.78)}px`,
          height: `${Math.max(10, Math.round(effectiveHeight * 0.22))}px`,
          background: highlighted
            ? 'radial-gradient(ellipse at center, rgba(15,23,42,0.62) 0%, rgba(37,99,235,0.28) 55%, rgba(15,23,42,0) 78%)'
            : 'radial-gradient(ellipse at center, rgba(15,23,42,0.56) 0%, rgba(15,23,42,0.24) 55%, rgba(15,23,42,0) 78%)',
        }}
      />

      {cutoutUrl && cutoutUrl.startsWith('data:image/png') && !imgError ? (
        <img
          src={cutoutUrl}
          alt={alt}
          width={effectiveWidth}
          height={effectiveHeight}
          draggable={false}
          onError={() => setImgError(true)}
          style={{
            width: `${effectiveWidth}px`,
            height: `${effectiveHeight}px`,
            filter: dropShadow,
            transform: facingWest ? 'scaleX(-1)' : undefined,
          }}
          className="relative z-10 block object-contain object-bottom bg-transparent select-none pointer-events-none transition-transform duration-200 -mb-0.5"
        />
      ) : (
        <div
          style={{
            width: `${effectiveWidth}px`,
            height: `${effectiveHeight}px`,
            transform: facingWest ? 'scaleX(-1)' : undefined,
          }}
          className="relative z-10 flex items-end justify-center bg-transparent select-none pointer-events-none transition-transform duration-200"
        >
          <TransparentSvgVehicleFallback
            vehicleType={vehicleType}
            sizePx={effectiveHeight}
            highlighted={highlighted}
          />
        </div>
      )}
    </div>
  );
}

/**
 * Pure transparent directional compass cone showing live phone/device orientation and rotation (0..359 deg)
 * pointing upward at 0 deg (North) and rotated imperatively by `ImperativeMapMarker.setPosition`.
 */
export function OrientationCompassCone({
  color = '#2563EB',
  sizePx = 68,
}: {
  color?: string;
  sizePx?: number;
}) {
  return (
    <svg
      width={sizePx}
      height={sizePx}
      viewBox="0 0 80 80"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className="block pointer-events-none select-none bg-transparent"
    >
      <path
        d="M40 40 L22 10 A34 34 0 0 1 58 10 Z"
        fill={color}
        fillOpacity="0.28"
      />
      <path
        d="M40 7 L45 17 H35 L40 7 Z"
        fill={color}
        stroke="#FFFFFF"
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/**
 * Pure transparent customer/rider marker icon sitting directly on the map with zero boxed container.
 */
export function TransparentCustomerMarker({
  alt,
  photoUrl,
  sizePx = 38,
  isMoving = false,
}: {
  alt: string;
  photoUrl?: string;
  sizePx?: number;
  isMoving?: boolean;
}) {
  const [imgFailed, setImgFailed] = useState(false);
  const safePhoto =
    photoUrl && photoUrl.startsWith('https://') && !imgFailed ? photoUrl : null;

  if (safePhoto) {
    return (
      <div className="relative inline-flex items-center justify-center bg-transparent pointer-events-none select-none">
        {isMoving && (
          <span
            aria-hidden="true"
            className="absolute -inset-1.5 rounded-full border-2 border-blue-500/75 animate-ping"
          />
        )}
        <img
          src={safePhoto}
          alt={alt}
          width={sizePx}
          height={sizePx}
          referrerPolicy="no-referrer"
          draggable={false}
          onError={() => setImgFailed(true)}
          style={{
            width: `${sizePx}px`,
            height: `${sizePx}px`,
            filter: isMoving
              ? 'drop-shadow(0 0 8px rgba(37,99,235,0.75)) drop-shadow(0 3px 5px rgba(15,23,42,0.45))'
              : 'drop-shadow(0 3px 5px rgba(15,23,42,0.45))',
          }}
          className="relative block rounded-full object-cover ring-2 ring-white bg-transparent select-none pointer-events-none"
        />
      </div>
    );
  }

  return (
    <div className="relative inline-flex items-center justify-center bg-transparent pointer-events-none select-none">
      {isMoving && (
        <span
          aria-hidden="true"
          className="absolute -inset-1.5 rounded-full border-2 border-blue-500/75 animate-ping"
        />
      )}
      <svg
        width={sizePx}
        height={sizePx}
        viewBox="0 0 48 48"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-label={alt}
        className="relative block bg-transparent select-none pointer-events-none"
        style={{
          filter: isMoving
            ? 'drop-shadow(0 0 8px rgba(37,99,235,0.75)) drop-shadow(0 3px 5px rgba(15,23,42,0.45))'
            : 'drop-shadow(0 3px 5px rgba(15,23,42,0.45))',
        }}
      >
        <circle cx="24" cy="14" r="7.5" fill="#2563EB" stroke="#FFFFFF" strokeWidth="2.4" />
        <path
          d="M11 39C11 31.82 16.82 26 24 26C31.18 26 37 31.82 37 39"
          fill="#2563EB"
          stroke="#FFFFFF"
          strokeWidth="2.4"
          strokeLinecap="round"
        />
      </svg>
    </div>
  );
}

