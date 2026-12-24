import type { LatLngLiteral } from '../types';

/**
 * Exact Web Mercator (EPSG:3857) projection matching Google Maps' 256px tile world space.
 * At integer zoom Z, world size = 256 * 2^Z CSS pixels.
 */
export const GOOGLE_TILE_SIZE = 256;
export const MAX_MERCATOR_LAT = 85.05112878;

export const KEYLESS_NAKONDE_EMBED_SRC =
  'https://www.google.com/maps/embed?pb=!1m14!1m12!1m3!1d62992.04397368179!2d32.77459135!3d-9.33302255!2m3!1f0!2f0!3f0!3m2!1i1024!2i768!4f13.1!5e0!3m2!1sen!2szm!4v1798028774980!5m2!1sen!2szm';

export interface MapCameraState {
  center: LatLngLiteral;
  zoom: number;
}

/** Exact Web Mercator center & zoom decoded from KEYLESS_NAKONDE_EMBED_SRC */
export const KEYLESS_NAKONDE_EMBED_CAMERA: MapCameraState = {
  center: { lat: -9.33302255, lng: 32.77459135 },
  zoom: 13,
};

export interface ViewportSize {
  width: number;
  height: number;
}

export interface ProjectedPixel {
  x: number;
  y: number;
  inBounds: boolean;
}

export function clampLat(lat: number): number {
  return Math.max(-MAX_MERCATOR_LAT, Math.min(MAX_MERCATOR_LAT, lat));
}

export function normalizeLng(lng: number): number {
  let wrapped = ((lng + 180) % 360 + 360) % 360 - 180;
  if (wrapped === -180 && lng > 0) wrapped = 180;
  return wrapped;
}

/**
 * Converts geographic (lat, lng) to normalized Google Maps world coordinates in [0..256].
 */
export function latLngToWorldPoint(lat: number, lng: number): { x: number; y: number } {
  const clamped = clampLat(lat);
  const sinLat = Math.sin((clamped * Math.PI) / 180);
  const x = GOOGLE_TILE_SIZE * (0.5 + normalizeLng(lng) / 360);
  const y =
    GOOGLE_TILE_SIZE *
    (0.5 - Math.log((1 + sinLat) / (1 - sinLat)) / (4 * Math.PI));
  return { x, y };
}

/**
 * Inverse Web Mercator: converts normalized Google Maps world coordinates [0..256] to (lat, lng).
 */
export function worldPointToLatLng(worldX: number, worldY: number): LatLngLiteral {
  const lng = normalizeLng((worldX / GOOGLE_TILE_SIZE - 0.5) * 360);
  const latRad = (0.5 - worldY / GOOGLE_TILE_SIZE) * 2 * Math.PI;
  const lat = clampLat(
    (2 * Math.atan(Math.exp(latRad)) - Math.PI / 2) * (180 / Math.PI)
  );
  return { lat, lng };
}

/**
 * Projects a geographic GPS coordinate (lat, lng) into exact container pixel space (x, y).
 */
export function projectLatLngToPixel(
  lat: number,
  lng: number,
  camera: MapCameraState,
  viewport: ViewportSize
): ProjectedPixel {
  const scale = Math.pow(2, camera.zoom);
  const centerWorld = latLngToWorldPoint(camera.center.lat, camera.center.lng);
  const targetWorld = latLngToWorldPoint(lat, lng);

  // Shortest longitudinal wrap so markers near antimeridian stay aligned
  let dxWorld = targetWorld.x - centerWorld.x;
  if (dxWorld > GOOGLE_TILE_SIZE / 2) dxWorld -= GOOGLE_TILE_SIZE;
  if (dxWorld < -GOOGLE_TILE_SIZE / 2) dxWorld += GOOGLE_TILE_SIZE;

  const dyWorld = targetWorld.y - centerWorld.y;

  const x = viewport.width / 2 + dxWorld * scale;
  const y = viewport.height / 2 + dyWorld * scale;

  const margin = 36;
  const inBounds =
    x >= -margin &&
    x <= viewport.width + margin &&
    y >= -margin &&
    y <= viewport.height + margin;

  return { x, y, inBounds };
}

/**
 * Unprojects a pixel coordinate (px, py) on the overlay back into exact geographic (lat, lng).
 */
export function unprojectPixelToLatLng(
  px: number,
  py: number,
  camera: MapCameraState,
  viewport: ViewportSize
): LatLngLiteral {
  const scale = Math.pow(2, camera.zoom);
  const centerWorld = latLngToWorldPoint(camera.center.lat, camera.center.lng);
  const worldX = centerWorld.x + (px - viewport.width / 2) / scale;
  const worldY = centerWorld.y + (py - viewport.height / 2) / scale;
  return worldPointToLatLng(worldX, worldY);
}

/**
 * Shifts the camera center by a pixel offset (dxPx, dyPx) at the current zoom level.
 */
export function panCameraByPixels(
  camera: MapCameraState,
  dxPx: number,
  dyPx: number
): MapCameraState {
  const scale = Math.pow(2, camera.zoom);
  const centerWorld = latLngToWorldPoint(camera.center.lat, camera.center.lng);
  const nextCenter = worldPointToLatLng(
    centerWorld.x + dxPx / scale,
    centerWorld.y + dyPx / scale
  );
  return {
    center: nextCenter,
    zoom: camera.zoom,
  };
}

/**
 * Zooms to an integer zoom level while keeping the exact geographic coordinate
 * beneath (anchorPx, anchorPy) locked to the same screen pixel.
 */
export function zoomCameraAroundPixel(
  camera: MapCameraState,
  nextZoom: number,
  anchorPx: number,
  anchorPy: number,
  viewport: ViewportSize
): MapCameraState {
  const clampedZoom = Math.max(3, Math.min(19, Math.round(nextZoom)));
  if (clampedZoom === camera.zoom) return camera;

  const anchorGeo = unprojectPixelToLatLng(anchorPx, anchorPy, camera, viewport);
  const anchorWorld = latLngToWorldPoint(anchorGeo.lat, anchorGeo.lng);
  const nextScale = Math.pow(2, clampedZoom);

  const nextCenterWorldX = anchorWorld.x - (anchorPx - viewport.width / 2) / nextScale;
  const nextCenterWorldY = anchorWorld.y - (anchorPy - viewport.height / 2) / nextScale;

  return {
    center: worldPointToLatLng(nextCenterWorldX, nextCenterWorldY),
    zoom: clampedZoom,
  };
}

/**
 * Checks whether a projected pixel sits comfortably inside the central safe area
 * so moving vehicles don't trigger unnecessary iframe reloads on every GPS tick.
 */
export function isPixelInSafeFrame(
  pixel: ProjectedPixel,
  viewport: ViewportSize,
  marginRatio = 0.16
): boolean {
  const mx = viewport.width * marginRatio;
  const my = viewport.height * marginRatio;
  return (
    pixel.x >= mx &&
    pixel.x <= viewport.width - mx &&
    pixel.y >= my &&
    pixel.y <= viewport.height - my
  );
}

/**
 * Computes exact ground meters per CSS pixel at a given latitude & integer zoom.
 */
export function metersPerPixelAtLat(lat: number, zoom: number): number {
  const earthCircumferenceMeters = 40075016.686;
  const latRad = (clampLat(lat) * Math.PI) / 180;
  return (earthCircumferenceMeters * Math.cos(latRad)) / (GOOGLE_TILE_SIZE * Math.pow(2, zoom));
}

/**
 * Computes the optimal integer zoom level and Mercator center so all supplied GPS points
 * fit accurately inside the measured pixel viewport with comfortable padding.
 */
export function computeCameraFit(
  points: LatLngLiteral[],
  viewport: ViewportSize,
  paddingPx = 76,
  minZoom = 4,
  maxZoom = 17
): MapCameraState {
  if (points.length === 0) {
    return { center: { lat: -9.3414, lng: 32.7648 }, zoom: 14 };
  }

  if (points.length === 1) {
    return {
      center: { lat: points[0].lat, lng: points[0].lng },
      zoom: Math.min(maxZoom, 15),
    };
  }

  const worldPoints = points.map((p) => latLngToWorldPoint(p.lat, p.lng));
  let minX = worldPoints[0].x;
  let maxX = worldPoints[0].x;
  let minY = worldPoints[0].y;
  let maxY = worldPoints[0].y;

  for (const wp of worldPoints) {
    if (wp.x < minX) minX = wp.x;
    if (wp.x > maxX) maxX = wp.x;
    if (wp.y < minY) minY = wp.y;
    if (wp.y > maxY) maxY = wp.y;
  }

  const centerWorldX = (minX + maxX) / 2;
  const centerWorldY = (minY + maxY) / 2;
  const center = worldPointToLatLng(centerWorldX, centerWorldY);

  const spanX = Math.max(0.00001, maxX - minX);
  const spanY = Math.max(0.00001, maxY - minY);

  const usableW = Math.max(120, viewport.width - paddingPx * 2);
  const usableH = Math.max(120, viewport.height - paddingPx * 2);

  const zoomX = Math.log2(usableW / spanX);
  const zoomY = Math.log2(usableH / spanY);
  const fittedZoom = Math.floor(Math.min(zoomX, zoomY));
  const zoom = Math.max(minZoom, Math.min(maxZoom, fittedZoom));

  return { center, zoom };
}

/**
 * Formats a crisp metric scale bar matching exact Web Mercator meters-per-pixel.
 */
export function computeScaleBar(
  lat: number,
  zoom: number
): { label: string; widthPx: number } {
  const mpp = metersPerPixelAtLat(lat, zoom);
  const targetMeters = mpp * 84;
  const niceSteps = [20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000, 100000];
  let chosen = niceSteps[0];
  for (const step of niceSteps) {
    if (step <= targetMeters) chosen = step;
  }
  const widthPx = Math.max(36, Math.min(120, Math.round(chosen / mpp)));
  const label = chosen >= 1000 ? `${chosen / 1000} km` : `${chosen} m`;
  return { label, widthPx };
}

/**
 * Builds the official Google Maps Embed API Directions URL with explicit `center` & `zoom`
 * locked to our Web Mercator pixel projection and mandatory AI Studio usage attribution.
 */
export function buildGoogleDirectionsEmbedUrl(options: {
  apiKey: string;
  origin: string;
  destination: string;
  center: LatLngLiteral;
  zoom: number;
  mode?: 'driving' | 'walking' | 'bicycling' | 'transit';
  maptype?: 'roadmap' | 'satellite';
}): string | null {
  const key = options.apiKey.trim();
  if (!key) return null;

  const params = new URLSearchParams({
    key,
    origin: options.origin.trim() || '-9.341400,32.764800',
    destination: options.destination.trim() || '-9.326400,32.771800',
    center: `${options.center.lat.toFixed(6)},${options.center.lng.toFixed(6)}`,
    zoom: String(Math.max(1, Math.min(20, Math.round(options.zoom)))),
    mode: options.mode || 'driving',
    maptype: options.maptype || 'roadmap',
    units: 'metric',
    solution_id: 'gmp_mcp_codeassist_v1_aistudio',
  });

  return `https://www.google.com/maps/embed/v1/directions?${params.toString()}`;
}
