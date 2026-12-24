import { useMemo, useState } from 'react';
import { Compass, ExternalLink, LocateFixed, Maximize2, Minimize2, Navigation, Route } from 'lucide-react';
import type { LatLngLiteral, RouteMetrics } from '../types';
import { buildGoogleDirectionsEmbedUrl, KEYLESS_NAKONDE_EMBED_SRC } from '../utils/mapProjection';

interface GoogleMapsCornerAnalyzerProps {
  userLocation: LatLngLiteral | null;
  routeOrigin?: LatLngLiteral | null;
  routeDestination?: LatLngLiteral | null;
  userIsMoving?: boolean;
  userSpeedKmh?: number;
  rotationDeg: number;
  routeMetrics?: RouteMetrics | null;
  onEnableLiveGps?: () => void;
  onOpenSyncInput?: () => void;
}

function compassCardinal(deg: number): string {
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  return dirs[Math.round((((deg % 360) + 360) % 360) / 45) % 8];
}

/**
 * Compact in-app corner Google Maps Live Analyzer.
 * Stays inside the application corner (never opens a separate browser window) and feeds live
 * GPS coordinates, compass rotation/orientation, movement speed, and Google Routes distance/ETA
 * analysis directly into our independent B-Express map.
 */
export function GoogleMapsCornerAnalyzer({
  userLocation,
  routeOrigin,
  routeDestination,
  userIsMoving = false,
  userSpeedKmh = 0,
  rotationDeg,
  routeMetrics,
  onEnableLiveGps,
  onOpenSyncInput,
}: GoogleMapsCornerAnalyzerProps) {
  const [expanded, setExpanded] = useState(false);

  const mapsApiKey = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '').trim();
  const hasApiKey = Boolean(mapsApiKey && mapsApiKey !== 'MY_GOOGLE_MAPS_API_KEY');

  const cornerEmbedSrc = useMemo(() => {
    const activeCenter = userLocation ?? routeOrigin ?? { lat: -9.33302255, lng: 32.77459135 };

    if (hasApiKey && routeOrigin && routeDestination) {
      const dirUrl = buildGoogleDirectionsEmbedUrl({
        apiKey: mapsApiKey,
        origin: `${routeOrigin.lat.toFixed(6)},${routeOrigin.lng.toFixed(6)}`,
        destination: `${routeDestination.lat.toFixed(6)},${routeDestination.lng.toFixed(6)}`,
        center: activeCenter,
        zoom: 15,
      });
      if (dirUrl) return dirUrl;
    }

    if (hasApiKey && userLocation) {
      const params = new URLSearchParams({
        key: mapsApiKey,
        q: `${userLocation.lat.toFixed(6)},${userLocation.lng.toFixed(6)}`,
        center: `${userLocation.lat.toFixed(6)},${userLocation.lng.toFixed(6)}`,
        zoom: '16',
        solution_id: 'gmp_mcp_codeassist_v1_aistudio',
      });
      return `https://www.google.com/maps/embed/v1/place?${params.toString()}`;
    }

    if (userLocation) {
      return `https://maps.google.com/maps?q=${userLocation.lat.toFixed(6)},${userLocation.lng.toFixed(6)}&z=16&output=embed`;
    }

    return KEYLESS_NAKONDE_EMBED_SRC;
  }, [hasApiKey, mapsApiKey, userLocation, routeOrigin, routeDestination]);

  if (!expanded) {
    return (
      <button
        type="button"
        onClick={() => setExpanded(true)}
        data-map-ui="true"
        className="pointer-events-auto inline-flex items-center gap-1.5 bg-white/95 hover:bg-blue-50 backdrop-blur-md border border-slate-200 rounded-xl px-2.5 py-2 shadow-md text-[11px] font-bold text-slate-800 transition-colors"
        title="Open in-app Google Maps corner analyzer without leaving the app"
      >
        <Navigation className="w-3.5 h-3.5 text-blue-700 shrink-0" />
        <span className="whitespace-nowrap">Google Maps Corner</span>
        <Maximize2 className="w-3 h-3 text-slate-400 shrink-0" />
      </button>
    );
  }

  return (
    <div
      data-map-ui="true"
      className="pointer-events-auto w-64 sm:w-72 bg-white/98 backdrop-blur-md border border-slate-200 rounded-2xl shadow-2xl overflow-hidden text-slate-900"
    >
      {/* Header */}
      <div className="flex items-center justify-between px-3 py-2 bg-slate-900 text-white">
        <div className="flex items-center gap-1.5 min-w-0">
          <Navigation className="w-3.5 h-3.5 text-sky-400 shrink-0" />
          <span className="text-[11px] font-bold truncate">In-App Google Maps Feed</span>
        </div>
        <button
          type="button"
          onClick={() => setExpanded(false)}
          className="p-1 text-slate-300 hover:text-white rounded-md"
          aria-label="Minimize Google Maps corner panel"
          title="Minimize corner panel"
        >
          <Minimize2 className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Compact Live Google Maps Corner Viewport (In-App — No Separate Window) */}
      <div className="relative w-full h-36 bg-slate-100 border-b border-slate-200">
        <iframe
          title="In-App Google Maps Live Corner Reference"
          src={cornerEmbedSrc}
          className="w-full h-full border-0"
          loading="lazy"
          referrerPolicy="strict-origin-when-cross-origin"
          allowFullScreen
        />
      </div>

      {/* Live Analyzed Movement, Rotation, Orientation & Route Distance Feed */}
      <div className="p-2.5 space-y-2 text-[11px]">
        <div className="grid grid-cols-2 gap-1.5">
          <div className="bg-slate-50 border border-slate-200/80 rounded-lg px-2 py-1.5">
            <div className="text-[10px] text-slate-500 font-medium">Orientation</div>
            <div className="font-bold text-slate-900 flex items-center gap-1 tabular-nums">
              <Compass
                className="w-3 h-3 text-blue-600 shrink-0"
                style={{ transform: `rotate(${Math.round(rotationDeg)}deg)` }}
              />
              <span>
                {Math.round(rotationDeg)}° {compassCardinal(rotationDeg)}
              </span>
            </div>
          </div>
          <div className="bg-slate-50 border border-slate-200/80 rounded-lg px-2 py-1.5">
            <div className="text-[10px] text-slate-500 font-medium">Movement</div>
            <div className="font-bold text-slate-900 tabular-nums truncate">
              {userIsMoving ? `${Math.round(userSpeedKmh)} km/h` : 'Stationary'}
            </div>
          </div>
        </div>

        {routeMetrics && (
          <div className="bg-blue-50/80 border border-blue-200/80 rounded-lg px-2.5 py-1.5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-blue-950 font-bold tabular-nums">
              <Route className="w-3.5 h-3.5 text-blue-700 shrink-0" />
              <span>
                {routeMetrics.distanceKm} km · ~{routeMetrics.durationMins} min
              </span>
            </div>
            <span className="text-[10px] font-semibold text-blue-700 whitespace-nowrap">
              {routeMetrics.source === 'google_routes' ? 'Google Routes' : 'Corridor'}
            </span>
          </div>
        )}

        <div className="text-[10px] text-slate-500 font-mono tabular-nums truncate">
          {userLocation
            ? `GPS: ${userLocation.lat.toFixed(5)}, ${userLocation.lng.toFixed(5)}`
            : 'GPS: Nakonde default reference'}
        </div>

        <div className="flex items-center gap-1.5 pt-0.5">
          <button
            type="button"
            onClick={() => onEnableLiveGps?.()}
            className="flex-1 min-h-[32px] px-2 py-1 rounded-lg bg-blue-700 hover:bg-blue-800 text-white font-bold flex items-center justify-center gap-1 transition-colors"
          >
            <LocateFixed className="w-3 h-3" />
            <span>Sync Live</span>
          </button>
          <button
            type="button"
            onClick={() => onOpenSyncInput?.()}
            className="flex-1 min-h-[32px] px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold flex items-center justify-center gap-1 transition-colors"
          >
            <ExternalLink className="w-3 h-3" />
            <span>Paste Link</span>
          </button>
        </div>
      </div>
    </div>
  );
}
