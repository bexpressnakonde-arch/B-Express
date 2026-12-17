import { useEffect, useRef, useState, useCallback } from 'react';
import {
  Map as GoogleMapView,
  AdvancedMarker,
  InfoWindow,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import { Crosshair, Navigation } from 'lucide-react';
import { RealIcon } from './RealIcon';
import {
  NAKONDE_BOUNDS,
  NAKONDE_CENTER,
  NAKONDE_PLACES,
  formatVehicleTypeLabel,
  haversineKm,
} from '../data/nakondePlaces';
import type {
  DriverPublic,
  LatLngLiteral,
  NakondePlace,
  RouteMetrics,
  RouteStep,
  VehicleType,
} from '../types';

export type { RouteMetrics };

export interface MapPickedPlace {
  name: string;
  lat: number;
  lng: number;
  address?: string;
  category?: string;
}

interface NakondeMapProps {
  userLocation: LatLngLiteral | null;
  currentLocationLabel?: string;
  gpsStatus?: 'scanning' | 'active' | 'outside_nakonde' | 'off';
  followPhoneGps?: boolean;
  onRequestPhoneGps?: () => void;
  pickup: { name: string; lat: number; lng: number } | null;
  dropoff: { name: string; lat: number; lng: number } | null;
  routeOrigin?: LatLngLiteral | null;
  routeDestination?: LatLngLiteral | null;
  isTripStarted?: boolean;
  onlineDrivers: DriverPublic[];
  assignedDriver?: {
    name: string;
    carModel: string;
    carPlate: string;
    vehicleType?: VehicleType;
    lat: number;
    lng: number;
  } | null;
  showAllLandmarks?: boolean;
  focusTarget?: LatLngLiteral | null;
  onMapClickSelect?: (coords: LatLngLiteral, pickedPlace?: MapPickedPlace) => void;
  onLandmarkSelect?: (place: NakondePlace) => void;
  onRouteComputed?: (metrics: RouteMetrics) => void;
  onBoundaryNotice?: (message: string) => void;
}

const ROUTE_BLUE = '#2563EB';
const ROUTE_GREEN = '#16A34A';
const HAS_GOOGLE_MAPS_KEY = Boolean((import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '').trim());

function projectToPercent(lat: number, lng: number): { x: number; y: number } {
  const minLng = NAKONDE_BOUNDS.west;
  const maxLng = NAKONDE_BOUNDS.east;
  const minLat = NAKONDE_BOUNDS.south;
  const maxLat = NAKONDE_BOUNDS.north;
  const x = ((lng - minLng) / (maxLng - minLng)) * 100;
  const y = ((maxLat - lat) / (maxLat - minLat)) * 100;
  return {
    x: Math.max(4, Math.min(96, x)),
    y: Math.max(6, Math.min(94, y)),
  };
}

function NakondeInteractiveFallbackMap({
  userLocation,
  pickup,
  dropoff,
  effectiveOrigin,
  effectiveDestination,
  isTripStarted,
  onlineDrivers,
  assignedDriver,
  showAllLandmarks,
  onMapClickSelect,
  onLandmarkSelect,
  onRouteComputed,
}: {
  userLocation: LatLngLiteral | null;
  pickup: { name: string; lat: number; lng: number } | null;
  dropoff: { name: string; lat: number; lng: number } | null;
  effectiveOrigin: LatLngLiteral | null;
  effectiveDestination: LatLngLiteral | null;
  isTripStarted: boolean;
  onlineDrivers: DriverPublic[];
  assignedDriver?: NakondeMapProps['assignedDriver'];
  showAllLandmarks: boolean;
  onMapClickSelect?: (coords: LatLngLiteral) => void;
  onLandmarkSelect?: (place: NakondePlace) => void;
  onRouteComputed?: (metrics: RouteMetrics) => void;
}) {
  const [selectedPlace, setSelectedPlace] = useState<NakondePlace | null>(null);
  const onRouteRef = useRef(onRouteComputed);
  onRouteRef.current = onRouteComputed;

  const originKey = effectiveOrigin
    ? `${effectiveOrigin.lat.toFixed(5)},${effectiveOrigin.lng.toFixed(5)}`
    : '';
  const destKey = effectiveDestination
    ? `${effectiveDestination.lat.toFixed(5)},${effectiveDestination.lng.toFixed(5)}`
    : '';

  useEffect(() => {
    if (!effectiveOrigin || !effectiveDestination) return;
    const directDist = Math.max(0.35, haversineKm(effectiveOrigin, effectiveDestination));
    onRouteRef.current?.({
      distanceKm: Number(directDist.toFixed(2)),
      durationMins: Math.max(3, Math.round(directDist * 3.5)),
      steps: [
        {
          instruction: 'Follow Great North Road (T2) through Nakonde toward destination',
          distanceText: `${directDist.toFixed(1)} km`,
        },
      ],
      source: 'direct_estimate',
    });
  }, [originKey, destKey]);

  const originPt = effectiveOrigin ? projectToPercent(effectiveOrigin.lat, effectiveOrigin.lng) : null;
  const destPt = effectiveDestination ? projectToPercent(effectiveDestination.lat, effectiveDestination.lng) : null;
  const routeColor = isTripStarted ? ROUTE_GREEN : ROUTE_BLUE;

  return (
    <div
      className="relative w-full h-full min-h-[380px] overflow-hidden select-none bg-gradient-to-br from-sky-50 via-blue-50 to-indigo-50"
      onClick={(e) => {
        setSelectedPlace(null);
        if (!onMapClickSelect) return;
        const rect = e.currentTarget.getBoundingClientRect();
        const relX = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
        const relY = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
        const lng = NAKONDE_BOUNDS.west + relX * (NAKONDE_BOUNDS.east - NAKONDE_BOUNDS.west);
        const lat = NAKONDE_BOUNDS.north - relY * (NAKONDE_BOUNDS.north - NAKONDE_BOUNDS.south);
        onMapClickSelect({ lat, lng });
      }}
    >
      {/* Subtle Nakonde Grid, Great North Road (T2) & Zambia-Tanzania Border Corridor */}
      <svg
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        className="absolute inset-0 w-full h-full pointer-events-none"
      >
        <defs>
          <pattern id="nakondeGrid" width="10" height="10" patternUnits="userSpaceOnUse">
            <path d="M 10 0 L 0 0 0 10" fill="none" stroke="rgba(37, 99, 235, 0.08)" strokeWidth="0.3" />
          </pattern>
        </defs>
        <rect width="100" height="100" fill="url(#nakondeGrid)" />
        {/* Great North Road (T2) to Tunduma Border */}
        <path
          d="M 8 88 Q 36 62 56 48 T 84 18"
          fill="none"
          stroke="rgba(37, 99, 235, 0.22)"
          strokeWidth="2.2"
          strokeLinecap="round"
        />
        {/* TAZARA Railway Line */}
        <path
          d="M 12 72 Q 44 58 76 34"
          fill="none"
          stroke="rgba(15, 23, 42, 0.16)"
          strokeWidth="0.8"
          strokeDasharray="2 1.5"
        />
        {/* Zambia-Tanzania Border Line */}
        <path
          d="M 54 6 Q 76 16 94 28"
          fill="none"
          stroke="rgba(22, 163, 74, 0.35)"
          strokeWidth="1.2"
          strokeDasharray="3 2"
        />
        {/* Active Pickup -> Dropoff Route */}
        {originPt && destPt && (
          <line
            x1={originPt.x}
            y1={originPt.y}
            x2={destPt.x}
            y2={destPt.y}
            stroke={routeColor}
            strokeWidth="1.5"
            strokeDasharray="2.2 1.4"
            strokeLinecap="round"
          />
        )}
      </svg>

      {/* Border Corridor Labels */}
      <div className="absolute top-3 left-3 z-10 bg-white/95 backdrop-blur-xs border border-blue-200 rounded-xl px-3 py-1.5 shadow-xs pointer-events-none">
        <div className="text-[11px] font-extrabold text-blue-950">Nakonde Town &amp; Border Interactive Map</div>
        <div className="text-[10px] text-slate-500">Tap any landmark or location to pin your route</div>
      </div>

      <div className="absolute top-3 right-3 z-10 bg-white/95 backdrop-blur-xs border border-blue-200 rounded-lg px-2.5 py-1.5 text-xs font-bold text-blue-950 shadow-xs pointer-events-none">
        Nakonde Service Zone
      </div>

      {/* Nakonde Landmarks */}
      {showAllLandmarks &&
        NAKONDE_PLACES.slice(0, 14).map((place) => {
          const isSelectedDropoff = dropoff?.name === place.name;
          const isSelectedPickup = pickup?.name === place.name;
          if (isSelectedDropoff || isSelectedPickup) return null;
          const pos = projectToPercent(place.lat, place.lng);
          const dotColor = CATEGORY_DOT_COLORS[place.category] || '#1E3A8A';
          return (
            <button
              key={place.id}
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setSelectedPlace(place);
              }}
              style={{ left: `${pos.x}%`, top: `${pos.y}%` }}
              className="absolute -translate-x-1/2 -translate-y-1/2 z-10 flex items-center gap-1 bg-white/95 hover:bg-blue-900 hover:text-white text-slate-900 border border-blue-200 shadow-xs rounded-full px-2 py-0.5 text-[10px] font-semibold transition-colors whitespace-nowrap"
            >
              <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: dotColor }} />
              <span className="max-w-[105px] truncate">{place.name}</span>
            </button>
          );
        })}

      {/* Current Location Dot */}
      {userLocation && (() => {
        const pos = projectToPercent(userLocation.lat, userLocation.lng);
        return (
          <div
            style={{ left: `${pos.x}%`, top: `${pos.y}%` }}
            className="absolute -translate-x-1/2 -translate-y-1/2 z-20 flex flex-col items-center pointer-events-none"
          >
            <span className="mb-1 bg-blue-700 text-white text-[10px] font-bold px-2 py-0.5 rounded shadow-xs whitespace-nowrap">
              Current Location
            </span>
            <span className="w-3.5 h-3.5 rounded-full bg-blue-600 border-2 border-white shadow-md" />
          </div>
        );
      })()}

      {/* Pickup Pin */}
      {pickup && (() => {
        const pos = projectToPercent(pickup.lat, pickup.lng);
        return (
          <div
            style={{ left: `${pos.x}%`, top: `${pos.y}%` }}
            className="absolute -translate-x-1/2 -translate-y-1/2 z-30 flex flex-col items-center pointer-events-none"
          >
            <span className="mb-1 bg-blue-600 text-white text-[10px] font-bold px-2 py-0.5 rounded shadow-md whitespace-nowrap max-w-[160px] truncate">
              A · {pickup.name}
            </span>
            <span className="w-4 h-4 rounded-full bg-blue-600 border-2 border-white shadow-md" />
          </div>
        );
      })()}

      {/* Dropoff Pin */}
      {dropoff && (() => {
        const pos = projectToPercent(dropoff.lat, dropoff.lng);
        return (
          <div
            style={{ left: `${pos.x}%`, top: `${pos.y}%` }}
            className="absolute -translate-x-1/2 -translate-y-1/2 z-30 flex flex-col items-center pointer-events-none"
          >
            <span className="mb-1 bg-emerald-600 text-white text-[10px] font-bold px-2 py-0.5 rounded shadow-md whitespace-nowrap max-w-[160px] truncate">
              B · {dropoff.name}
            </span>
            <RealIcon name="mapPin" alt="Destination" className="w-6 h-6" />
          </div>
        );
      })()}

      {/* Online Subscribed Drivers */}
      {onlineDrivers.map((drv) => {
        const pos = projectToPercent(drv.lat, drv.lng);
        const isMoto = drv.vehicleType === 'motorcycle';
        const isTruck = drv.vehicleType === 'truck';
        const label = formatVehicleTypeLabel(drv.vehicleType);
        return (
          <div
            key={drv.uid}
            style={{ left: `${pos.x}%`, top: `${pos.y}%` }}
            title={`${drv.displayName} · ${label} (${drv.carPlate})`}
            className="absolute -translate-x-1/2 -translate-y-1/2 z-20 pointer-events-none"
          >
            <div
              className={`w-9 h-9 rounded-xl bg-white border-2 shadow-md flex items-center justify-center overflow-hidden p-0.5 ${
                isTruck ? 'border-amber-600' : isMoto ? 'border-sky-600' : 'border-blue-800'
              }`}
            >
              <RealIcon
                name={isTruck ? 'truck' : isMoto ? 'moto' : 'car'}
                alt={label}
                tile={false}
                className="w-full h-full rounded-lg"
              />
            </div>
          </div>
        );
      })}

      {/* Assigned Driver */}
      {assignedDriver && (() => {
        const pos = projectToPercent(assignedDriver.lat, assignedDriver.lng);
        const isMoto = assignedDriver.vehicleType === 'motorcycle';
        const isTruck = assignedDriver.vehicleType === 'truck';
        return (
          <div
            style={{ left: `${pos.x}%`, top: `${pos.y}%` }}
            className="absolute -translate-x-1/2 -translate-y-1/2 z-40 flex flex-col items-center pointer-events-none"
          >
            <span className="mb-1 bg-blue-900 text-white text-[10px] font-bold px-2 py-0.5 rounded shadow-md whitespace-nowrap">
              {assignedDriver.name} · {assignedDriver.carPlate}
            </span>
            <div className="w-10 h-10 rounded-full bg-white border-2 border-emerald-600 shadow-lg p-0.5 overflow-hidden">
              <RealIcon
                name={isTruck ? 'truck' : isMoto ? 'moto' : 'car'}
                alt={formatVehicleTypeLabel(assignedDriver.vehicleType)}
                tile={false}
                className="w-full h-full rounded-full"
              />
            </div>
          </div>
        );
      })()}

      {/* Selected Landmark Popup */}
      {selectedPlace && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="absolute bottom-4 left-4 right-4 sm:right-auto sm:w-64 z-40 bg-white border border-blue-200 rounded-2xl p-3.5 shadow-xl space-y-2"
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-[10px] font-bold text-blue-700">{selectedPlace.category}</p>
              <h4 className="text-sm font-extrabold text-slate-900">{selectedPlace.name}</h4>
            </div>
            <button
              type="button"
              onClick={() => setSelectedPlace(null)}
              className="text-xs font-bold text-slate-400 hover:text-slate-700 px-1"
            >
              ✕
            </button>
          </div>
          <p className="text-xs text-slate-600">{selectedPlace.description}</p>
          {onLandmarkSelect && (
            <button
              type="button"
              onClick={() => {
                onLandmarkSelect(selectedPlace);
                setSelectedPlace(null);
              }}
              className="w-full min-h-[38px] bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl transition-colors"
            >
              Set as Destination
            </button>
          )}
        </div>
      )}
    </div>
  );
}

const CATEGORY_DOT_COLORS: Record<string, string> = {
  Transport: '#1E3A8A',
  'Market & Shops': '#2563EB',
  'Border & Gov': '#0284C7',
  'Health & Safety': '#16A34A',
  'Banking & Telecom': '#1D4ED8',
  Schools: '#4F46E5',
  Fuel: '#0EA5E9',
  Lodges: '#0369A1',
  'Worship & Dining': '#334155',
};

function formatStepDistance(meters?: number | null): string {
  if (!meters || meters <= 0) return '';
  if (meters < 1000) return `${Math.round(meters)} m`;
  return `${(meters / 1000).toFixed(1)} km`;
}

function buildArrowIcons(color: string): google.maps.IconSequence[] {
  const arrowPath = window.google?.maps?.SymbolPath?.FORWARD_CLOSED_ARROW;
  if (arrowPath === undefined) return [];
  return [
    {
      icon: {
        path: arrowPath,
        scale: 3.3,
        strokeColor: '#FFFFFF',
        strokeWeight: 1.5,
        fillColor: color,
        fillOpacity: 1,
      },
      offset: '18px',
      repeat: '52px',
    },
  ];
}

function MapFocusController({
  focusTarget,
}: {
  focusTarget?: LatLngLiteral | null;
}) {
  const map = useMap();
  const focusLat = focusTarget?.lat ?? null;
  const focusLng = focusTarget?.lng ?? null;

  useEffect(() => {
    if (!map || focusLat === null || focusLng === null) return;
    map.panTo({ lat: focusLat, lng: focusLng });
  }, [map, focusLat, focusLng]);

  return null;
}

function NativePoiResolver({
  placeId,
  fallbackCoords,
  onResolved,
}: {
  placeId: string | null;
  fallbackCoords: LatLngLiteral | null;
  onResolved: (place: MapPickedPlace | null) => void;
}) {
  const placesLib = useMapsLibrary('places');

  useEffect(() => {
    if (!placeId || !placesLib) return;
    let cancelled = false;
    const place = new placesLib.Place({ id: placeId });
    place
      .fetchFields({
        fields: ['displayName', 'formattedAddress', 'location', 'primaryTypeDisplayName'],
      })
      .then(() => {
        if (cancelled) return;
        const lat = place.location?.lat() ?? fallbackCoords?.lat;
        const lng = place.location?.lng() ?? fallbackCoords?.lng;
        if (typeof lat !== 'number' || typeof lng !== 'number') {
          onResolved(null);
          return;
        }
        onResolved({
          name: place.displayName || 'Google Maps Place',
          lat,
          lng,
          address: place.formattedAddress || undefined,
          category: place.primaryTypeDisplayName || 'Google Maps Marking',
        });
      })
      .catch(() => {
        if (!cancelled) onResolved(null);
      });

    return () => {
      cancelled = true;
    };
  }, [placeId, placesLib, fallbackCoords, onResolved]);

  return null;
}

type ComputeRoutesPromise = ReturnType<typeof google.maps.routes.Route.computeRoutes>;

function NakondeRouteLayer({
  origin,
  destination,
  isTripStarted = false,
  onRouteComputed,
}: {
  origin: LatLngLiteral | null;
  destination: LatLngLiteral | null;
  isTripStarted?: boolean;
  onRouteComputed?: (metrics: RouteMetrics) => void;
}) {
  const map = useMap();
  const routesLib = useMapsLibrary('routes');
  const mapsLib = useMapsLibrary('maps');

  const polylinesRef = useRef<google.maps.Polyline[]>([]);
  const lastFetchedKeyRef = useRef<string | null>(null);
  const inFlightRef = useRef<{ key: string; promise: ComputeRoutesPromise } | null>(null);
  const originRef = useRef(origin);
  const destinationRef = useRef(destination);
  const isTripStartedRef = useRef(isTripStarted);
  const onRouteRef = useRef(onRouteComputed);

  useEffect(() => {
    originRef.current = origin;
    destinationRef.current = destination;
    isTripStartedRef.current = isTripStarted;
    onRouteRef.current = onRouteComputed;
  });

  // Update existing polyline color & directional arrows dynamically when trip transitions Blue -> Green
  useEffect(() => {
    const color = isTripStarted ? ROUTE_GREEN : ROUTE_BLUE;
    const icons = buildArrowIcons(color);
    polylinesRef.current.forEach((polyline) => {
      polyline.setOptions({
        strokeColor: color,
        strokeWeight: isTripStarted ? 6 : 5,
        strokeOpacity: 0.94,
        icons,
      });
    });
  }, [isTripStarted]);

  const originKey = origin ? `${origin.lat.toFixed(5)},${origin.lng.toFixed(5)}` : '';
  const destKey = destination ? `${destination.lat.toFixed(5)},${destination.lng.toFixed(5)}` : '';

  useEffect(() => {
    const clearPolylines = () => {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
    };

    if (!originKey || !destKey) {
      clearPolylines();
      lastFetchedKeyRef.current = null;
      inFlightRef.current = null;
      return;
    }

    if (!map || !routesLib || !mapsLib) return;

    const requestKey = `${originKey}->${destKey}`;
    if (lastFetchedKeyRef.current === requestKey) {
      const activeColor = isTripStartedRef.current ? ROUTE_GREEN : ROUTE_BLUE;
      const icons = buildArrowIcons(activeColor);
      polylinesRef.current.forEach((p) => {
        p.setOptions({ strokeColor: activeColor, icons });
        if (p.getMap() !== map) p.setMap(map);
      });
      return;
    }

    const orig = originRef.current;
    const dest = destinationRef.current;
    if (!orig || !dest) return;

    let cancelled = false;
    const reusesInFlight = inFlightRef.current?.key === requestKey;
    let activePromise: ComputeRoutesPromise;

    if (reusesInFlight && inFlightRef.current) {
      activePromise = inFlightRef.current.promise;
    } else {
      clearPolylines();
      lastFetchedKeyRef.current = null;

      const request: google.maps.routes.ComputeRoutesRequest = {
        origin: { lat: orig.lat, lng: orig.lng },
        destination: { lat: dest.lat, lng: dest.lng },
        travelMode: 'DRIVING',
        fields: ['path', 'distanceMeters', 'durationMillis', 'viewport', 'legs'],
      };
      activePromise = routesLib.Route.computeRoutes(request);
      inFlightRef.current = { key: requestKey, promise: activePromise };
    }

    activePromise
      .then(({ routes }) => {
        if (cancelled) return;
        if (inFlightRef.current?.key === requestKey) {
          inFlightRef.current = null;
        }
        lastFetchedKeyRef.current = requestKey;

        const routeColor = isTripStartedRef.current ? ROUTE_GREEN : ROUTE_BLUE;
        const icons = buildArrowIcons(routeColor);

        if (routes && routes.length > 0) {
          const primaryRoute = routes[0];
          const newPolylines = primaryRoute.createPolylines();
          newPolylines.forEach((polyline) => {
            polyline.setOptions({
              strokeColor: routeColor,
              strokeWeight: isTripStartedRef.current ? 6 : 5,
              strokeOpacity: 0.94,
              icons,
            });
            polyline.setMap(map);
          });
          polylinesRef.current = newPolylines;

          if (primaryRoute.viewport) {
            map.fitBounds(primaryRoute.viewport, 60);
          }

          const rawSteps = primaryRoute.legs?.[0]?.steps ?? [];
          const parsedSteps: RouteStep[] = rawSteps
            .map((step) => {
              const startLoc = step.startLocation;
              const endLoc = step.endLocation;
              const startLat = typeof startLoc?.lat === 'number' ? startLoc.lat : undefined;
              const startLng = typeof startLoc?.lng === 'number' ? startLoc.lng : undefined;
              const endLat = typeof endLoc?.lat === 'number' ? endLoc.lat : undefined;
              const endLng = typeof endLoc?.lng === 'number' ? endLoc.lng : undefined;

              return {
                instruction:
                  step.instructions?.trim() ||
                  'Continue along Nakonde route',
                distanceText:
                  step.localizedValues?.distance || formatStepDistance(step.distanceMeters),
                distanceMeters: typeof step.distanceMeters === 'number' ? step.distanceMeters : undefined,
                maneuver: step.maneuver ? String(step.maneuver) : undefined,
                startLat,
                startLng,
                endLat,
                endLng,
              };
            })
            .filter((s) => Boolean(s.instruction));

          const distKm = Math.max(0.3, (primaryRoute.distanceMeters ?? 1200) / 1000);
          const durMins = Math.max(2, Math.round((primaryRoute.durationMillis ?? 240000) / 60000));
          onRouteRef.current?.({
            distanceKm: Number(distKm.toFixed(2)),
            durationMins: durMins,
            steps:
              parsedSteps.length > 0
                ? parsedSteps
                : [
                    {
                      instruction: 'Follow marked Nakonde route toward destination',
                      distanceText: `${distKm.toFixed(1)} km`,
                      distanceMeters: Math.round(distKm * 1000),
                      startLat: orig.lat,
                      startLng: orig.lng,
                      endLat: dest.lat,
                      endLng: dest.lng,
                    },
                  ],
            source: 'google_routes',
          });
          return;
        }

        const directDist = Math.max(0.35, haversineKm(orig, dest));
        const fallbackLine = new mapsLib.Polyline({
          path: [orig, dest],
          geodesic: true,
          strokeColor: routeColor,
          strokeOpacity: 0.9,
          strokeWeight: 5,
          icons,
          map,
        });
        polylinesRef.current = [fallbackLine];
        onRouteRef.current?.({
          distanceKm: Number(directDist.toFixed(2)),
          durationMins: Math.max(3, Math.round(directDist * 3.5)),
          steps: [
            {
              instruction: 'Proceed directly along Nakonde town road to destination',
              distanceText: `${directDist.toFixed(1)} km`,
            },
          ],
          source: 'direct_estimate',
        });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        if (inFlightRef.current?.key === requestKey) {
          inFlightRef.current = null;
        }
        lastFetchedKeyRef.current = requestKey;

        const errMsg = err instanceof Error ? err.message : String(err);
        if (errMsg.includes('RESOURCE_EXHAUSTED') || errMsg.includes('429')) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        }

        const routeColor = isTripStartedRef.current ? ROUTE_GREEN : ROUTE_BLUE;
        const icons = buildArrowIcons(routeColor);
        const directDist = Math.max(0.35, haversineKm(orig, dest));
        const fallbackLine = new mapsLib.Polyline({
          path: [orig, dest],
          geodesic: true,
          strokeColor: routeColor,
          strokeOpacity: 0.9,
          strokeWeight: 5,
          icons,
          map,
        });
        polylinesRef.current = [fallbackLine];
        onRouteRef.current?.({
          distanceKm: Number(directDist.toFixed(2)),
          durationMins: Math.max(3, Math.round(directDist * 3.5)),
          steps: [
            {
              instruction: 'Proceed directly along Nakonde town road to destination',
              distanceText: `${directDist.toFixed(1)} km`,
            },
          ],
          source: 'direct_estimate',
        });
      });

    return () => {
      cancelled = true;
    };
  }, [map, routesLib, mapsLib, originKey, destKey]);

  useEffect(() => {
    return () => {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
    };
  }, []);

  return null;
}

export function NakondeMap({
  userLocation,
  currentLocationLabel,
  gpsStatus,
  followPhoneGps = false,
  onRequestPhoneGps,
  pickup,
  dropoff,
  routeOrigin,
  routeDestination,
  isTripStarted = false,
  onlineDrivers,
  assignedDriver,
  showAllLandmarks = true,
  focusTarget,
  onMapClickSelect,
  onLandmarkSelect,
  onRouteComputed,
}: NakondeMapProps) {
  const [selectedPlace, setSelectedPlace] = useState<NakondePlace | null>(null);
  const [selectedGooglePoi, setSelectedGooglePoi] = useState<MapPickedPlace | null>(null);
  const [pendingPoiLookup, setPendingPoiLookup] = useState<{
    placeId: string;
    coords: LatLngLiteral;
  } | null>(null);
  const [selectedAnchor, setSelectedAnchor] = useState<google.maps.marker.AdvancedMarkerElement | null>(null);
  const [recenterTarget, setRecenterTarget] = useState<LatLngLiteral | null>(null);
  const [followEnabled, setFollowEnabled] = useState(followPhoneGps);
  const [mapsAuthFailed, setMapsAuthFailed] = useState(false);

  useEffect(() => {
    setFollowEnabled(followPhoneGps);
  }, [followPhoneGps]);

  useEffect(() => {
    const onAuthFailure = () => setMapsAuthFailed(true);
    window.addEventListener('gmp-quota-exceeded', onAuthFailure);
    return () => window.removeEventListener('gmp-quota-exceeded', onAuthFailure);
  }, []);

  const effectiveOrigin = routeOrigin ?? (pickup ? { lat: pickup.lat, lng: pickup.lng } : null);
  const effectiveDestination =
    routeDestination ?? (dropoff ? { lat: dropoff.lat, lng: dropoff.lng } : null);

  const handleRecenter = useCallback(() => {
    onRequestPhoneGps?.();
    if (userLocation) {
      setFollowEnabled(true);
      setRecenterTarget({ ...userLocation });
    } else {
      setRecenterTarget({ ...NAKONDE_CENTER });
    }
  }, [userLocation, onRequestPhoneGps]);

  const handlePoiResolved = useCallback((place: MapPickedPlace | null) => {
    setPendingPoiLookup(null);
    if (place) {
      setSelectedPlace(null);
      setSelectedGooglePoi(place);
    }
  }, []);

  const effectiveFocusTarget =
    followEnabled && userLocation
      ? userLocation
      : recenterTarget ?? focusTarget;

  if (!HAS_GOOGLE_MAPS_KEY || mapsAuthFailed) {
    return (
      <NakondeInteractiveFallbackMap
        userLocation={userLocation}
        pickup={pickup}
        dropoff={dropoff}
        effectiveOrigin={effectiveOrigin}
        effectiveDestination={effectiveDestination}
        isTripStarted={isTripStarted}
        onlineDrivers={onlineDrivers}
        assignedDriver={assignedDriver}
        showAllLandmarks={showAllLandmarks}
        onMapClickSelect={onMapClickSelect}
        onLandmarkSelect={onLandmarkSelect}
        onRouteComputed={onRouteComputed}
      />
    );
  }

  return (
    <div className="relative w-full h-full min-h-[380px] bg-blue-50">
      <GoogleMapView
        defaultCenter={NAKONDE_CENTER}
        defaultZoom={15}
        minZoom={5}
        maxZoom={21}
        mapId="DEMO_MAP_ID"
        gestureHandling="greedy"
        clickableIcons={true}
        disableDefaultUI={false}
        zoomControl={true}
        mapTypeControl={true}
        streetViewControl={false}
        fullscreenControl={false}
        internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
        style={{ width: '100%', height: '100%' }}
        onClick={(ev) => {
          setSelectedPlace(null);
          setSelectedGooglePoi(null);
          const latLng = ev.detail?.latLng;
          if (!latLng) return;
          const clickedPlaceId = (ev.detail as { placeId?: string } | undefined)?.placeId;
          if (clickedPlaceId) {
            // Stop default Google popup so our clean action InfoWindow lets the user navigate/select this small POI
            ev.stop();
            setPendingPoiLookup({
              placeId: clickedPlaceId,
              coords: { lat: latLng.lat, lng: latLng.lng },
            });
            return;
          }
          onMapClickSelect?.({ lat: latLng.lat, lng: latLng.lng });
        }}
      >
        <MapFocusController focusTarget={effectiveFocusTarget} />

        <NativePoiResolver
          placeId={pendingPoiLookup?.placeId ?? null}
          fallbackCoords={pendingPoiLookup?.coords ?? null}
          onResolved={handlePoiResolved}
        />

        <NakondeRouteLayer
          origin={effectiveOrigin}
          destination={effectiveDestination}
          isTripStarted={isTripStarted}
          onRouteComputed={onRouteComputed}
        />

        {/* Nakonde Keyword Highlights (subtle pills so native Google Maps small markings remain clearly visible) */}
        {showAllLandmarks &&
          NAKONDE_PLACES.map((place) => {
            const isSelectedDropoff = dropoff?.name === place.name;
            const isSelectedPickup = pickup?.name === place.name;
            if (isSelectedDropoff || isSelectedPickup) return null;

            const dotColor = CATEGORY_DOT_COLORS[place.category] || '#1E3A8A';
            return (
              <AdvancedMarker
                key={place.id}
                position={{ lat: place.lat, lng: place.lng }}
                title={place.name}
                zIndex={10}
                onClick={() => {
                  setSelectedGooglePoi(null);
                  setSelectedPlace(place);
                  setSelectedAnchor(null);
                }}
              >
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setSelectedGooglePoi(null);
                    setSelectedPlace(place);
                    setSelectedAnchor(null);
                  }}
                  className="group flex items-center gap-1 bg-white/90 hover:bg-blue-900 hover:text-white text-slate-900 border border-blue-200/90 shadow-xs rounded-full px-1.5 py-0.5 text-[10px] font-semibold transition-colors whitespace-nowrap"
                >
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: dotColor }}
                  />
                  <span className="max-w-[110px] truncate">{place.name}</span>
                </button>
              </AdvancedMarker>
            );
          })}

        {/* Live Current Location Blue Beacon (Works Anywhere — Nakonde & Neighboring Towns) */}
        {userLocation && (
          <AdvancedMarker
            position={userLocation}
            title={currentLocationLabel || 'Your Current Location'}
            zIndex={260}
          >
            <div className="relative flex flex-col items-center">
              <div className="mb-1 bg-blue-700 text-white border border-white text-[10px] font-extrabold px-2.5 py-0.5 rounded-md shadow-md whitespace-nowrap flex items-center gap-1 max-w-[200px]">
                <Navigation className="w-2.5 h-2.5 fill-white shrink-0" />
                <span className="truncate">{currentLocationLabel || 'Current Location'}</span>
              </div>
              <div className="relative flex items-center justify-center w-9 h-9">
                <span className="absolute inset-0 rounded-full bg-blue-500/30 animate-ping" />
                <span className="absolute inset-1 rounded-full bg-blue-400/25 border border-blue-500/40" />
                <span className="relative w-4 h-4 rounded-full bg-blue-600 border-[2.5px] border-white shadow-lg" />
              </div>
            </div>
          </AdvancedMarker>
        )}

        {/* Pickup Marker — BLUE */}
        {pickup && (
          <AdvancedMarker
            position={{ lat: pickup.lat, lng: pickup.lng }}
            title={`Pickup: ${pickup.name}`}
            zIndex={300}
          >
            <div className="flex flex-col items-center">
              <div className="mb-1 bg-blue-600 text-white border border-white text-[11px] font-bold px-2.5 py-0.5 rounded-md shadow-md whitespace-nowrap max-w-[190px] truncate">
                A · {pickup.name}
              </div>
              <div className="w-5 h-5 rounded-full bg-blue-600 border-[3px] border-white shadow-md ring-2 ring-blue-300" />
            </div>
          </AdvancedMarker>
        )}

        {/* Drop-off Destination Marker — GREEN */}
        {dropoff && (
          <AdvancedMarker
            position={{ lat: dropoff.lat, lng: dropoff.lng }}
            title={`Destination: ${dropoff.name}`}
            zIndex={310}
          >
            <div className="flex flex-col items-center">
              <div className="mb-1 bg-emerald-600 text-white border border-white text-[11px] font-bold px-2.5 py-0.5 rounded-md shadow-md whitespace-nowrap max-w-[190px] truncate">
                B · {dropoff.name}
              </div>
              <div className="w-8 h-8 rounded-full bg-white border-2 border-emerald-600 flex items-center justify-center shadow-lg ring-2 ring-emerald-200 p-0.5 overflow-hidden">
                <RealIcon name="mapPin" alt="Destination" tile={false} className="w-6 h-6" />
              </div>
            </div>
          </AdvancedMarker>
        )}

        {/* Online Subscribed Drivers (Real Motorbike, Car & Ride Truck Photos) */}
        {onlineDrivers.map((drv) => {
          const isMoto = drv.vehicleType === 'motorcycle';
          const isTruck = drv.vehicleType === 'truck';
          const label = formatVehicleTypeLabel(drv.vehicleType);
          return (
            <AdvancedMarker
              key={drv.uid}
              position={{ lat: drv.lat, lng: drv.lng }}
              title={`${drv.displayName} · ${label} · ${drv.carModel} (${drv.carPlate})`}
              zIndex={250}
            >
              <div className="flex flex-col items-center">
                <div
                  className={`w-10 h-10 rounded-2xl bg-white border-2 shadow-lg flex items-center justify-center overflow-hidden p-0.5 ${
                    isTruck
                      ? 'border-amber-600 ring-2 ring-amber-200'
                      : isMoto
                        ? 'border-sky-600 ring-2 ring-sky-200'
                        : 'border-blue-900 ring-2 ring-blue-200'
                  }`}
                >
                  <RealIcon
                    name={isTruck ? 'truck' : isMoto ? 'moto' : 'car'}
                    alt={label}
                    tile={false}
                    className="w-full h-full rounded-xl"
                  />
                </div>
              </div>
            </AdvancedMarker>
          );
        })}

        {/* Assigned Driver / Motorbike / Ride Truck Live Marker */}
        {assignedDriver && (
          <AdvancedMarker
            position={{ lat: assignedDriver.lat, lng: assignedDriver.lng }}
            title={`${assignedDriver.name} · ${assignedDriver.carPlate}`}
            zIndex={400}
          >
            <div className="flex flex-col items-center">
              <div
                className={`mb-1 text-white border border-white text-[11px] font-bold px-2.5 py-0.5 rounded-md shadow-md whitespace-nowrap ${
                  isTripStarted ? 'bg-emerald-700' : 'bg-blue-900'
                }`}
              >
                {assignedDriver.name} · {assignedDriver.carPlate}
              </div>
              <div
                className={`w-11 h-11 rounded-full bg-white border-2 shadow-xl flex items-center justify-center overflow-hidden p-0.5 ${
                  isTripStarted
                    ? 'border-emerald-600 ring-2 ring-emerald-300'
                    : 'border-blue-600 ring-2 ring-blue-300'
                }`}
              >
                <RealIcon
                  name={
                    assignedDriver.vehicleType === 'truck'
                      ? 'truck'
                      : assignedDriver.vehicleType === 'motorcycle'
                        ? 'moto'
                        : 'car'
                  }
                  alt={formatVehicleTypeLabel(assignedDriver.vehicleType)}
                  tile={false}
                  className="w-full h-full rounded-full"
                />
              </div>
            </div>
          </AdvancedMarker>
        )}

        {/* Nakonde Keyword InfoWindow */}
        {selectedPlace && (
          <InfoWindow
            anchor={selectedAnchor ?? undefined}
            position={selectedAnchor ? undefined : { lat: selectedPlace.lat, lng: selectedPlace.lng }}
            onCloseClick={() => {
              setSelectedPlace(null);
              setSelectedAnchor(null);
            }}
          >
            <div className="p-1 max-w-[220px]">
              <p className="text-[11px] font-semibold text-blue-700">{selectedPlace.category}</p>
              <h4 className="text-sm font-bold text-slate-900 mt-0.5">{selectedPlace.name}</h4>
              <p className="text-xs text-slate-600 mt-1">{selectedPlace.description}</p>
              {onLandmarkSelect && (
                <button
                  type="button"
                  onClick={() => {
                    onLandmarkSelect(selectedPlace);
                    setSelectedPlace(null);
                    setSelectedAnchor(null);
                  }}
                  className="mt-2.5 w-full bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs px-3 py-1.5 rounded-lg transition-colors"
                >
                  Navigate / Set Destination
                </button>
              )}
            </div>
          </InfoWindow>
        )}

        {/* Native Google Maps Small Marking / POI InfoWindow */}
        {selectedGooglePoi && (
          <InfoWindow
            position={{ lat: selectedGooglePoi.lat, lng: selectedGooglePoi.lng }}
            onCloseClick={() => setSelectedGooglePoi(null)}
          >
            <div className="p-1 max-w-[230px]">
              <p className="text-[11px] font-semibold text-emerald-700">
                {selectedGooglePoi.category || 'Google Maps Place'}
              </p>
              <h4 className="text-sm font-bold text-slate-900 mt-0.5">
                {selectedGooglePoi.name}
              </h4>
              {selectedGooglePoi.address && (
                <p className="text-xs text-slate-600 mt-1">{selectedGooglePoi.address}</p>
              )}
              <button
                type="button"
                onClick={() => {
                  const picked = selectedGooglePoi;
                  if (onMapClickSelect) {
                    onMapClickSelect({ lat: picked.lat, lng: picked.lng }, picked);
                  } else if (onLandmarkSelect) {
                    onLandmarkSelect({
                      id: `poi-${picked.lat.toFixed(5)}-${picked.lng.toFixed(5)}`,
                      name: picked.name,
                      category: 'Market & Shops',
                      lat: picked.lat,
                      lng: picked.lng,
                      zone: 'town',
                      description: picked.address || 'Google Maps location',
                    });
                  }
                  setSelectedGooglePoi(null);
                }}
                className="mt-2.5 w-full bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs px-3 py-1.5 rounded-lg transition-colors"
              >
                Navigate / Set Destination
              </button>
            </div>
          </InfoWindow>
        )}
      </GoogleMapView>

      {/* Top-right Open Google Maps Indicator + Current Location Button */}
      <div className="absolute top-3 right-3 z-10 flex items-center gap-2">
        <div className="bg-white/95 backdrop-blur-sm border border-blue-200 rounded-lg px-2.5 py-1.5 text-[11px] font-extrabold text-blue-950 shadow-sm whitespace-nowrap flex items-center gap-1.5">
          <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
          <span>Google Maps · All Areas</span>
        </div>
        <button
          type="button"
          onClick={handleRecenter}
          title="Use and center on your Current Location"
          className={`min-h-[36px] px-2.5 rounded-lg border text-[11px] font-extrabold flex items-center gap-1.5 shadow-sm transition-colors whitespace-nowrap ${
            gpsStatus === 'active' || Boolean(userLocation)
              ? 'bg-blue-700 hover:bg-blue-800 border-blue-600 text-white'
              : 'bg-white hover:bg-blue-50 border-blue-200 text-blue-900'
          }`}
        >
          <Crosshair className="w-3.5 h-3.5 shrink-0" />
          <span className="hidden sm:inline">Current Location</span>
        </button>
      </div>
    </div>
  );
}
