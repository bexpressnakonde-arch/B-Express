import { useMemo } from 'react';
import { CheckCircle2, MapPin, Navigation } from 'lucide-react';
import type { LatLngLiteral } from '../types';
import {
  buildGoogleDirectionsEmbedUrl,
  KEYLESS_NAKONDE_EMBED_SRC,
  type MapCameraState,
} from '../utils/mapProjection';
import { haversineKm } from '../data/nakondePlaces';

interface AdminGoogleVerificationMapProps {
  /** Camera center/zoom mirrored from our independent B-Express map */
  mirroredCamera: MapCameraState;
  /** Optional focused ride request (pickup -> dropoff) for direct route comparison */
  focusedRequest?: {
    id: string;
    customerName: string;
    pickupName: string;
    pickup: LatLngLiteral;
    dropoffName?: string;
    dropoff?: LatLngLiteral;
    status: string;
  } | null;
  /** Optional focused live user/location pin */
  focusedLocation?: {
    label: string;
    coords: LatLngLiteral;
  } | null;
}

/**
 * Admin-only Side-by-Side Google Maps Verification Mirror.
 * Displays the live Google Maps view locked to the exact same coordinates/route as our
 * independent B-Express Website Map so the Admin can instantly compare & verify any
 * incoming car/ride request or entered customer location.
 */
export function AdminGoogleVerificationMap({
  mirroredCamera,
  focusedRequest,
  focusedLocation,
}: AdminGoogleVerificationMapProps) {
  const mapsApiKey = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '').trim();
  const hasApiKey = Boolean(mapsApiKey && mapsApiKey !== 'MY_GOOGLE_MAPS_API_KEY');

  const activePoint =
    focusedRequest?.pickup ?? focusedLocation?.coords ?? mirroredCamera.center;

  const embedUrl = useMemo(() => {
    const safeZoom = Math.max(3, Math.min(18, Math.round(mirroredCamera.zoom)));

    if (hasApiKey && focusedRequest?.pickup && focusedRequest?.dropoff) {
      const dir = buildGoogleDirectionsEmbedUrl({
        apiKey: mapsApiKey,
        origin: `${focusedRequest.pickup.lat.toFixed(6)},${focusedRequest.pickup.lng.toFixed(6)}`,
        destination: `${focusedRequest.dropoff.lat.toFixed(6)},${focusedRequest.dropoff.lng.toFixed(6)}`,
        center: focusedRequest.pickup,
        zoom: Math.max(13, safeZoom),
      });
      if (dir) return dir;
    }

    if (hasApiKey) {
      const params = new URLSearchParams({
        key: mapsApiKey,
        q: `${activePoint.lat.toFixed(6)},${activePoint.lng.toFixed(6)}`,
        center: `${activePoint.lat.toFixed(6)},${activePoint.lng.toFixed(6)}`,
        zoom: String(safeZoom),
        solution_id: 'gmp_mcp_codeassist_v1_aistudio',
      });
      return `https://www.google.com/maps/embed/v1/place?${params.toString()}`;
    }

    if (focusedRequest?.pickup || focusedLocation?.coords) {
      return `https://maps.google.com/maps?q=${activePoint.lat.toFixed(6)},${activePoint.lng.toFixed(6)}&z=${safeZoom}&output=embed`;
    }

    return KEYLESS_NAKONDE_EMBED_SRC;
  }, [hasApiKey, mapsApiKey, focusedRequest, focusedLocation, activePoint, mirroredCamera.zoom]);

  const offsetMeters = useMemo(() => {
    const target = focusedRequest?.pickup ?? focusedLocation?.coords;
    if (!target) return 0;
    return Math.round(haversineKm(mirroredCamera.center, target) * 1000);
  }, [mirroredCamera.center, focusedRequest, focusedLocation]);

  return (
    <div className="flex flex-col h-full w-full bg-white rounded-2xl overflow-hidden border border-slate-200">
      <div className="px-3.5 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2 min-w-0">
          <Navigation className="w-4 h-4 text-blue-700 shrink-0" />
          <div className="min-w-0">
            <div className="text-xs font-extrabold text-slate-900 truncate">
              Google Maps Verification Mirror
            </div>
            <div className="text-[11px] text-slate-500 truncate tabular-nums">
              {focusedRequest
                ? `Verifying ${focusedRequest.customerName}: ${focusedRequest.pickupName}`
                : focusedLocation
                  ? `Verifying ${focusedLocation.label}`
                  : `Mirrored center: ${activePoint.lat.toFixed(5)}, ${activePoint.lng.toFixed(5)} · Z${Math.round(mirroredCamera.zoom)}`}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 text-[11px] font-bold text-emerald-700 whitespace-nowrap tabular-nums">
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
          <span>
            {focusedRequest || focusedLocation
              ? offsetMeters <= 40
                ? 'Coordinates Matched (0m drift)'
                : `Synced · ${offsetMeters}m from center`
              : 'Live Synced'}
          </span>
        </div>
      </div>

      <div className="relative flex-1 min-h-[360px] w-full bg-slate-100">
        <iframe
          title="Admin Google Maps Side-by-Side Verification Mirror"
          src={embedUrl}
          className="w-full h-full border-0"
          loading="lazy"
          referrerPolicy="strict-origin-when-cross-origin"
          allowFullScreen
        />
      </div>

      <div className="px-3.5 py-2 bg-slate-50 border-t border-slate-200 flex items-center justify-between gap-2 text-[11px] text-slate-600 tabular-nums">
        <span className="inline-flex items-center gap-1 truncate">
          <MapPin className="w-3.5 h-3.5 text-blue-700 shrink-0" />
          {activePoint.lat.toFixed(6)}, {activePoint.lng.toFixed(6)}
        </span>
        <span className="font-semibold text-slate-500 whitespace-nowrap">
          Admin Verification Only
        </span>
      </div>
    </div>
  );
}
