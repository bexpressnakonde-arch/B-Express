import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Compass,
  Crosshair,
  Flag,
  Globe,
  MapPin,
  Minus,
  Moon,
  Navigation,
  Plus,
  RefreshCw,
  Sun,
  X,
} from 'lucide-react';
import {
  formatVehicleTypeLabel,
  getDriverRideTierInfo,
  haversineKm,
  resolveDriverRideCategory,
} from '../data/nakondePlaces';
import {
  useResolvedMapCartography,
  type EditableMapBuilding,
} from '../hooks/useMapCartography';
import { auth } from '../firebase';
import type {
  DriverPublic,
  LatLngLiteral,
  NakondePlace,
  RideCategory,
  RouteMetrics,
  VehicleType,
} from '../types';
import {
  computeCameraFit,
  computeScaleBar,
  latLngToWorldPoint,
  panCameraByPixels,
  projectLatLngToPixel,
  unprojectPixelToLatLng,
  worldPointToLatLng,
  type MapCameraState,
  type ViewportSize,
} from '../utils/mapProjection';
import {
  INDEPENDENT_NAKONDE_DEFAULT_CENTER,
  INDEPENDENT_NAKONDE_DEFAULT_ZOOM,
} from '../utils/nakondeCartography';
import { isValidGeoCoord, reverseGeocodeCoords } from '../utils/phoneLocation';
import {
  publishLivePresenceToBackend,
  subscribeToLiveDriverStream,
  type LiveDriverStreamRecord,
} from '../utils/driverLocationStream';
import {
  parseGoogleMapsShareInput,
  requestDeviceOrientationAccess,
} from '../utils/deviceOrientationTracker';
import { ImperativeMarkerRegistry } from '../utils/imperativeMapMarker';
import {
  IndependentNakondeCanvas,
  type IndependentMapTheme,
  type MapEditorCanvasState,
} from './IndependentNakondeCanvas';
import { GoogleMapsCornerAnalyzer } from './GoogleMapsCornerAnalyzer';
import {
  OrientationCompassCone,
  TransparentCustomerMarker,
  TransparentVehicleMarker,
} from './TransparentVehicleMarker';

export type { RouteMetrics };

export interface MapPickedPlace {
  name: string;
  lat: number;
  lng: number;
  address?: string;
  category?: string;
}

export interface ApproachingDriverInfo {
  driverName: string;
  carPlate?: string;
  vehicleType?: VehicleType;
  etaMins: number;
  distKm: number;
  status: 'accepted' | 'arriving';
}

interface NakondeMapProps {
  userLocation: LatLngLiteral | null;
  currentLocationLabel?: string;
  gpsAccuracyMeters?: number | null;
  gpsStatus?: 'scanning' | 'active' | 'outside_nakonde' | 'off';
  userIsMoving?: boolean;
  userSpeedKmh?: number;
  userHeading?: number | null;
  userRotationDeg?: number | null;
  followPhoneGps?: boolean;
  onRequestPhoneGps?: () => void;
  onShareGoogleMapsLocation?: (coords: LatLngLiteral) => void;
  pickup: { name: string; lat: number; lng: number } | null;
  dropoff: { name: string; lat: number; lng: number } | null;
  routeOrigin?: LatLngLiteral | null;
  routeDestination?: LatLngLiteral | null;
  isTripStarted?: boolean;
  onlineDrivers: DriverPublic[];
  assignedDriver?: {
    uid?: string;
    name: string;
    carModel: string;
    carPlate: string;
    vehicleType?: VehicleType;
    rideCategory?: RideCategory;
    isOnline?: boolean;
    lat: number;
    lng: number;
    heading?: number;
    rotationDeg?: number;
    isMoving?: boolean;
    speedKmh?: number;
  } | null;
  approachingInfo?: ApproachingDriverInfo | null;
  passengerProximity?: {
    distanceMeters: number;
    status: 'immediate' | 'approaching' | 'distant';
    passengerName: string;
    rideStatus: 'offered' | 'accepted' | 'arriving';
    bearingDeg?: number;
  } | null;
  nearestAllocatedDriver?: {
    uid: string;
    etaMinutes: number;
    distanceKm: number;
    source: 'routes_matrix' | 'estimated';
  } | null;
  showAllLandmarks?: boolean;
  showDriverNamesOnMap?: boolean;
  focusTarget?: LatLngLiteral | null;
  focusZoom?: number | null;
  force3DVersion?: number;
  embeddedAreaPreview?: {
    lat: number;
    lng: number;
    radiusMeters: number;
    name?: string;
    kind?: 'place' | 'area' | 'region';
  } | null;
  overlayPreview?: {
    imageDataUrl: string;
    centerLat: number;
    centerLng: number;
    widthMeters: number;
    heightMeters: number;
    opacity: number;
    rotationDeg: number;
    title?: string;
  } | null;
  showCornerAnalyzer?: boolean;
  adminEditor?: AdminMapEditorInteractions | null;
  onCameraChange?: (camera: MapCameraState) => void;
  onMapClickSelect?: (coords: LatLngLiteral, pickedPlace?: MapPickedPlace) => void;
  onLandmarkSelect?: (place: NakondePlace) => void;
  onRouteComputed?: (metrics: RouteMetrics) => void;
  onBoundaryNotice?: (message: string) => void;
}

export interface AdminMapEditorInteractions {
  state: MapEditorCanvasState;
  tapAction: 'select' | 'place';
  onMapTap: (coords: LatLngLiteral) => void;
  onSelectPolyline?: (featureType: 'road' | 'railway' | 'border', id: string) => void;
  onSelectPlace?: (place: NakondePlace) => void;
  onSelectBuilding?: (building: EditableMapBuilding) => void;
  onSelectVertex?: (index: number) => void;
  onDragVertex?: (index: number, coords: LatLngLiteral) => void;
  onDragDraftPlace?: (coords: LatLngLiteral) => void;
  onDragDraftBuilding?: (coords: LatLngLiteral) => void;
}

function distancePointToSegmentPx(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number
): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 0.0001) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

function isPointInPolygonPx(px: number, py: number, pts: Array<{ x: number; y: number }>): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i].x;
    const yi = pts[i].y;
    const xj = pts[j].x;
    const yj = pts[j].y;
    const intersect =
      yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi + 0.00001) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

interface DriverTrailSample {
  lat: number;
  lng: number;
  heading: number;
  ts: number;
}

const MIN_MAP_ZOOM = 2.0;
const MAX_MAP_ZOOM = 18.6;

function clampZoom(z: number): number {
  return Math.max(MIN_MAP_ZOOM, Math.min(MAX_MAP_ZOOM, z));
}

function shortestAngleDiff(fromDeg: number, toDeg: number): number {
  return ((toDeg - fromDeg + 540) % 360) - 180;
}

function compassDirectionLabel(deg: number): string {
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  const idx = Math.round((((deg % 360) + 360) % 360) / 45) % 8;
  return dirs[idx];
}

function zoomFloatingAroundPixel(
  camera: MapCameraState,
  nextZoom: number,
  anchorPx: number,
  anchorPy: number,
  viewport: ViewportSize
): MapCameraState {
  const clampedZoom = clampZoom(nextZoom);
  if (Math.abs(clampedZoom - camera.zoom) < 0.001) return camera;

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

function detectMotionLabel(
  trail: DriverTrailSample[],
  heading: number,
  isMoving?: boolean,
  speedKmh?: number
): string | null {
  let totalTurn = 0;
  let pathMeters = 0;
  for (let i = 1; i < trail.length; i += 1) {
    pathMeters += haversineKm(trail[i - 1], trail[i]) * 1000;
    totalTurn += Math.abs(shortestAngleDiff(trail[i - 1].heading, trail[i].heading));
  }
  const netMeters =
    trail.length >= 2 ? haversineKm(trail[0], trail[trail.length - 1]) * 1000 : 0;
  const speedPart =
    typeof speedKmh === 'number' && Number.isFinite(speedKmh) && speedKmh >= 1.5
      ? ` · ${Math.round(speedKmh)} km/h`
      : '';

  if (totalTurn >= 65 || (trail.length >= 3 && pathMeters >= 20 && netMeters < pathMeters * 0.68)) {
    const lastDelta =
      trail.length >= 2
        ? shortestAngleDiff(trail[trail.length - 2].heading, heading)
        : 0;
    if (lastDelta >= 6) return `Turning Right${speedPart}`;
    if (lastDelta <= -6) return `Turning Left${speedPart}`;
    return `Rounding Nearby${speedPart}`;
  }
  if (trail.length >= 2) {
    const delta = shortestAngleDiff(trail[trail.length - 2].heading, heading);
    if (delta >= 12) return `Slight Right${speedPart}`;
    if (delta <= -12) return `Slight Left${speedPart}`;
  }
  if (isMoving || (typeof speedKmh === 'number' && speedKmh >= 1.5)) {
    return `Moving${speedPart}`;
  }
  return null;
}

/**
 * Builds a realistic multi-waypoint corridor polyline along Nakonde's road geometry
 * between two coordinates so active trip lines hug the highway/town corridors cleanly.
 */
function buildCorridorRoutePoints(origin: LatLngLiteral, destination: LatLngLiteral): LatLngLiteral[] {
  const directDistKm = haversineKm(origin, destination);
  if (directDistKm < 0.18) {
    return [origin, destination];
  }

  // Spine nodes along Great North Road (T2 / T1)
  const spine: LatLngLiteral[] = [
    { lat: -9.3735, lng: 32.7525 },
    { lat: -9.3658, lng: 32.7536 },
    { lat: -9.3545, lng: 32.761 },
    { lat: -9.3462, lng: 32.7642 },
    { lat: -9.3414, lng: 32.7648 },
    { lat: -9.3375, lng: 32.7684 },
    { lat: -9.3348, lng: 32.7704 },
    { lat: -9.3278, lng: 32.7715 },
    { lat: -9.3212, lng: 32.7758 },
    { lat: -9.3132, lng: 32.781 },
  ];

  const findNearestSpine = (p: LatLngLiteral) => {
    let bestIdx = 0;
    let bestDist = Infinity;
    for (let i = 0; i < spine.length; i += 1) {
      const d = haversineKm(p, spine[i]);
      if (d < bestDist) {
        bestDist = d;
        bestIdx = i;
      }
    }
    return { idx: bestIdx, dist: bestDist };
  };

  const startSpine = findNearestSpine(origin);
  const endSpine = findNearestSpine(destination);

  if (
    startSpine.dist <= 2.4 &&
    endSpine.dist <= 2.4 &&
    Math.abs(startSpine.idx - endSpine.idx) >= 1
  ) {
    const pts: LatLngLiteral[] = [origin];
    const step = startSpine.idx <= endSpine.idx ? 1 : -1;
    for (let i = startSpine.idx; i !== endSpine.idx + step; i += step) {
      pts.push(spine[i]);
    }
    pts.push(destination);
    return pts;
  }

  // Gentle mid-bend for off-spine local streets
  const midLat = (origin.lat + destination.lat) / 2;
  const midLng = (origin.lng + destination.lng) / 2;
  return [
    origin,
    { lat: midLat + (destination.lng - origin.lng) * 0.08, lng: midLng },
    destination,
  ];
}

export function NakondeMap({
  userLocation,
  currentLocationLabel,
  gpsAccuracyMeters,
  gpsStatus = 'off',
  userIsMoving = false,
  userSpeedKmh = 0,
  userHeading,
  userRotationDeg,
  followPhoneGps = false,
  onRequestPhoneGps,
  onShareGoogleMapsLocation,
  pickup,
  dropoff,
  routeOrigin,
  routeDestination,
  isTripStarted = false,
  onlineDrivers,
  assignedDriver,
  approachingInfo,
  passengerProximity = null,
  nearestAllocatedDriver,
  showAllLandmarks = false,
  showDriverNamesOnMap = true,
  focusTarget,
  focusZoom,
  embeddedAreaPreview,
  overlayPreview,
  showCornerAnalyzer = true,
  adminEditor = null,
  onCameraChange,
  onMapClickSelect,
  onLandmarkSelect,
  onRouteComputed,
}: NakondeMapProps) {
  const cartography = useResolvedMapCartography();
  const editorDragRef = useRef<
    | { type: 'vertex'; index: number; moved: boolean }
    | { type: 'place'; moved: boolean }
    | { type: 'building'; moved: boolean }
    | null
  >(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [viewport, setViewport] = useState<ViewportSize>({ width: 640, height: 420 });
  const [camera, setCamera] = useState<MapCameraState>({
    center: INDEPENDENT_NAKONDE_DEFAULT_CENTER,
    zoom: INDEPENDENT_NAKONDE_DEFAULT_ZOOM,
  });
  const [latestRouteMetrics, setLatestRouteMetrics] = useState<RouteMetrics | null>(null);
  const [googleRoutePolyline, setGoogleRoutePolyline] = useState<LatLngLiteral[] | null>(null);
  const [mapTheme, setMapTheme] = useState<IndependentMapTheme>('replica');
  const [isFollowingUser, setIsFollowingUser] = useState<boolean>(followPhoneGps);
  const [isDragging, setIsDragging] = useState(false);
  const [pickOnMapMode, setPickOnMapMode] = useState(false);
  const [pickingBusy, setPickingBusy] = useState(false);
  const [selectedDriverId, setSelectedDriverId] = useState<string | null>(null);
  const [streamPresenceMap, setStreamPresenceMap] = useState<
    Record<string, LiveDriverStreamRecord>
  >({});

  // Live customer/user breadcrumb trail for unmistakable visual feedback when moving
  const [userMovementTrail, setUserMovementTrail] = useState<LatLngLiteral[]>([]);

  // Google Maps Share / Live GPS Sync Popover state
  const [showSyncModal, setShowSyncModal] = useState(false);
  const [googleMapsInput, setGoogleMapsInput] = useState('');
  const [syncFeedback, setSyncFeedback] = useState<string | null>(null);

  // Rolling GPS trails for turn/motion labels
  const driverTrailsRef = useRef<Map<string, DriverTrailSample[]>>(new Map());
  const [, setTrailTick] = useState(0);

  // Smooth camera glide animation ref
  const cameraRef = useRef<MapCameraState>(camera);
  const cameraAnimRafRef = useRef<number | null>(null);
  useEffect(() => {
    cameraRef.current = camera;
  }, [camera]);

  const cancelCameraGlide = useCallback(() => {
    if (cameraAnimRafRef.current !== null) {
      cancelAnimationFrame(cameraAnimRafRef.current);
      cameraAnimRafRef.current = null;
    }
  }, []);

  const animateCameraTo = useCallback(
    (targetCenter: LatLngLiteral, targetZoom?: number, durationMs = 420) => {
      cancelCameraGlide();
      const startCam = cameraRef.current;
      const goalZoom = clampZoom(targetZoom ?? startCam.zoom);
      const startTime = performance.now();

      const step = (now: number) => {
        const t = Math.min(1, (now - startTime) / Math.max(1, durationMs));
        const eased = 1 - Math.pow(1 - t, 3);
        const nextCam: MapCameraState = {
          center: {
            lat: startCam.center.lat + (targetCenter.lat - startCam.center.lat) * eased,
            lng: startCam.center.lng + (targetCenter.lng - startCam.center.lng) * eased,
          },
          zoom: startCam.zoom + (goalZoom - startCam.zoom) * eased,
        };
        cameraRef.current = nextCam;
        setCamera(nextCam);
        if (t < 1) {
          cameraAnimRafRef.current = requestAnimationFrame(step);
        } else {
          cameraAnimRafRef.current = null;
        }
      };

      cameraAnimRafRef.current = requestAnimationFrame(step);
    },
    [cancelCameraGlide]
  );

  useEffect(() => {
    return () => cancelCameraGlide();
  }, [cancelCameraGlide]);

  // Drag & pinch-to-zoom pointer state
  const dragStateRef = useRef<{
    active: boolean;
    moved: boolean;
    lastX: number;
    lastY: number;
  }>({ active: false, moved: false, lastX: 0, lastY: 0 });
  const pinchStateRef = useRef<{
    active: boolean;
    lastDist: number;
    lastMidX: number;
    lastMidY: number;
  }>({ active: false, lastDist: 0, lastMidX: 0, lastMidY: 0 });

  // Imperative 60fps marker controller registry
  const markerRegistryRef = useRef<ImperativeMarkerRegistry | null>(null);
  if (!markerRegistryRef.current) {
    markerRegistryRef.current = new ImperativeMarkerRegistry(camera, viewport);
  }
  const markerDomRefs = useRef<
    Map<
      string,
      {
        root: HTMLElement | null;
        icon: HTMLElement | null;
        compass: HTMLElement | null;
      }
    >
  >(new Map());

  // Measure container dynamically via ResizeObserver
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const measure = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setViewport({ width: rect.width, height: rect.height });
      }
    };
    measure();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(measure);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);

  // Synchronize imperative marker registry with EVERY camera & viewport change (0.00px drift!)
  useEffect(() => {
    markerRegistryRef.current?.setZoomScale(1);
    markerRegistryRef.current?.updateViewport(camera, viewport);
  }, [camera, viewport]);

  useEffect(() => {
    return () => {
      markerRegistryRef.current?.destroyAll();
    };
  }, []);

  // Sync external followPhoneGps prop
  useEffect(() => {
    if (followPhoneGps) {
      setIsFollowingUser(true);
    }
  }, [followPhoneGps]);

  // Append user live GPS fixes to movement breadcrumb trail & glide camera if auto-follow is active
  const lastTrailPointRef = useRef<LatLngLiteral | null>(null);
  useEffect(() => {
    if (!userLocation || !isValidGeoCoord(userLocation)) return;
    const prev = lastTrailPointRef.current;
    const movedMeters = prev ? haversineKm(prev, userLocation) * 1000 : Infinity;

    if (movedMeters >= 3.5 && movedMeters <= 5000) {
      lastTrailPointRef.current = userLocation;
      setUserMovementTrail((old) => {
        const next = [...old, userLocation];
        return next.length > 45 ? next.slice(next.length - 45) : next;
      });
    } else if (movedMeters > 5000) {
      // Fresh jump (e.g. Google Maps share link or initial lock)
      lastTrailPointRef.current = userLocation;
      setUserMovementTrail([userLocation]);
    }

    if (isFollowingUser) {
      const targetZoom = cameraRef.current.zoom < 14.4 ? 15.2 : cameraRef.current.zoom;
      animateCameraTo(userLocation, targetZoom, 480);
    }
  }, [userLocation?.lat, userLocation?.lng, isFollowingUser, animateCameraTo]);

  // Respond to explicit focusTarget / focusZoom commands (when not dragging)
  const lastFocusKeyRef = useRef<string>('');
  useEffect(() => {
    if (!focusTarget || !isValidGeoCoord(focusTarget)) return;
    const key = `${focusTarget.lat.toFixed(4)},${focusTarget.lng.toFixed(4)},${focusZoom ?? ''}`;
    if (key === lastFocusKeyRef.current) return;
    lastFocusKeyRef.current = key;
    if (!isFollowingUser && !dragStateRef.current.active) {
      animateCameraTo(
        focusTarget,
        typeof focusZoom === 'number' ? clampZoom(focusZoom) : undefined,
        460
      );
    }
  }, [focusTarget?.lat, focusTarget?.lng, focusZoom, isFollowingUser, animateCameraTo]);

  // Auto-fit route nicely when both pickup and dropoff are chosen
  const lastFitRouteKeyRef = useRef<string>('');
  useEffect(() => {
    const start = routeOrigin ?? (pickup ? { lat: pickup.lat, lng: pickup.lng } : null);
    const end = routeDestination ?? (dropoff ? { lat: dropoff.lat, lng: dropoff.lng } : null);
    if (!start || !end || !isValidGeoCoord(start) || !isValidGeoCoord(end)) return;
    const key = `${start.lat.toFixed(4)},${start.lng.toFixed(4)}->${end.lat.toFixed(4)},${end.lng.toFixed(4)}`;
    if (key === lastFitRouteKeyRef.current) return;
    lastFitRouteKeyRef.current = key;

    const fit = computeCameraFit([start, end], viewport, 84, 12.2, 16.5);
    animateCameraTo(fit.center, fit.zoom, 520);
  }, [
    routeOrigin?.lat,
    routeOrigin?.lng,
    routeDestination?.lat,
    routeDestination?.lng,
    pickup?.lat,
    pickup?.lng,
    dropoff?.lat,
    dropoff?.lng,
    viewport.width,
    viewport.height,
    animateCameraTo,
  ]);

  // Subscribe to real-time backend SSE live presence stream (drivers + customers)
  useEffect(() => {
    return subscribeToLiveDriverStream({
      onSnapshot: (records) => {
        const next: Record<string, LiveDriverStreamRecord> = {};
        for (const rec of records) {
          if (!Number.isFinite(rec.lat) || !Number.isFinite(rec.lng)) continue;
          next[rec.uid] = rec;
          const markerId = rec.role === 'customer' ? `customer:${rec.uid}` : `driver:${rec.uid}`;
          markerRegistryRef.current?.ensureMarker(
            markerId,
            { lat: rec.lat, lng: rec.lng },
            { heading: rec.heading, rotationDeg: rec.rotationDeg }
          );
          markerRegistryRef.current?.setPosition(
            markerId,
            { lat: rec.lat, lng: rec.lng },
            { heading: rec.heading, rotationDeg: rec.rotationDeg, immediate: true }
          );
        }
        setStreamPresenceMap(next);
      },
      onLocationUpdate: (rec) => {
        if (!Number.isFinite(rec.lat) || !Number.isFinite(rec.lng)) return;
        const markerId = rec.role === 'customer' ? `customer:${rec.uid}` : `driver:${rec.uid}`;
        markerRegistryRef.current?.ensureMarker(
          markerId,
          { lat: rec.lat, lng: rec.lng },
          { heading: rec.heading, rotationDeg: rec.rotationDeg }
        );
        markerRegistryRef.current?.setPosition(
          markerId,
          { lat: rec.lat, lng: rec.lng },
          { heading: rec.heading, rotationDeg: rec.rotationDeg, durationMs: 650 }
        );

        const now = Date.now();
        const existingTrail = driverTrailsRef.current.get(rec.uid) ?? [];
        const last = existingTrail[existingTrail.length - 1];
        if (!last || haversineKm(last, rec) * 1000 >= 1.5 || Math.abs(shortestAngleDiff(last.heading, rec.rotationDeg)) >= 6) {
          const nextTrail = [
            ...existingTrail,
            { lat: rec.lat, lng: rec.lng, heading: rec.rotationDeg || rec.heading, ts: now },
          ].filter((s) => now - s.ts <= 30000);
          driverTrailsRef.current.set(rec.uid, nextTrail.slice(-14));
          setTrailTick((t) => (t + 1) % 100000);
        }

        setStreamPresenceMap((prev) => {
          const prevRec = prev[rec.uid];
          if (
            prevRec &&
            prevRec.role === rec.role &&
            prevRec.vehicleType === rec.vehicleType &&
            prevRec.displayName === rec.displayName &&
            prevRec.photoUrl === rec.photoUrl &&
            prevRec.isMoving === rec.isMoving &&
            Math.abs(prevRec.speedKmh - rec.speedKmh) < 2 &&
            Math.abs(prevRec.lat - rec.lat) < 0.00015 &&
            Math.abs(prevRec.lng - rec.lng) < 0.00015
          ) {
            return prev;
          }
          return { ...prev, [rec.uid]: rec };
        });
      },
      onDriverOffline: (uid) => {
        setStreamPresenceMap((prev) => {
          if (!(uid in prev)) return prev;
          const next = { ...prev };
          delete next[uid];
          return next;
        });
      },
    });
  }, []);

  // Merge Firestore onlineDrivers + backend SSE drivers
  const mergedDrivers = useMemo(() => {
    const map = new Map<string, DriverPublic & { rotationDeg?: number }>();
    for (const d of onlineDrivers) {
      if (!isValidGeoCoord({ lat: d.lat, lng: d.lng })) continue;
      map.set(d.uid, { ...d });
    }
    for (const rec of Object.values(streamPresenceMap)) {
      if (rec.role !== 'driver') continue;
      const existing = map.get(rec.uid);
      if (existing) {
        map.set(rec.uid, {
          ...existing,
          lat: rec.lat,
          lng: rec.lng,
          heading: rec.heading,
          rotationDeg: rec.rotationDeg,
          isMoving: rec.isMoving,
          speedKmh: rec.speedKmh,
          vehicleType: rec.vehicleType || existing.vehicleType,
          rideCategory: rec.rideCategory || existing.rideCategory,
        });
      } else {
        map.set(rec.uid, {
          uid: rec.uid,
          displayName: rec.displayName || 'Online Driver',
          vehicleType: rec.vehicleType || 'car',
          rideCategory: rec.rideCategory,
          carModel: rec.carModel || formatVehicleTypeLabel(rec.vehicleType),
          carPlate: rec.carPlate || 'LIVE',
          carPhoto: '',
          driverPhoto: rec.photoUrl || '',
          status: 'active',
          subscriptionStatus: 'active',
          subscriptionEndDate: Date.now() + 86_400_000,
          isOnline: true,
          isBusy: false,
          lat: rec.lat,
          lng: rec.lng,
          heading: rec.heading,
          rotationDeg: rec.rotationDeg,
          isMoving: rec.isMoving,
          speedKmh: rec.speedKmh,
          ratingAvg: 5,
          ratingCount: 0,
          totalRides: 0,
        });
      }
    }
    return Array.from(map.values());
  }, [onlineDrivers, streamPresenceMap]);

  // Remote live customers from Google-authenticated SSE presence stream
  const currentUserUid = auth.currentUser?.uid ?? null;
  const liveRemoteCustomers = useMemo(() => {
    return Object.values(streamPresenceMap).filter(
      (rec) => rec.role === 'customer' && rec.uid !== currentUserUid
    );
  }, [streamPresenceMap, currentUserUid]);

  // Keep ImperativeMarkerRegistry synced with all drivers, assigned driver, remote customers & current user
  useEffect(() => {
    const registry = markerRegistryRef.current;
    if (!registry) return;
    const activeIds = new Set<string>();

    for (const d of mergedDrivers) {
      if (assignedDriver?.uid && d.uid === assignedDriver.uid) continue;
      const id = `driver:${d.uid}`;
      activeIds.add(id);
      const rot = d.rotationDeg ?? d.heading ?? 0;
      registry.ensureMarker(id, { lat: d.lat, lng: d.lng }, { heading: d.heading ?? 0, rotationDeg: rot });
      registry.setPosition(id, { lat: d.lat, lng: d.lng }, { heading: d.heading ?? 0, rotationDeg: rot });
    }

    if (assignedDriver && isValidGeoCoord({ lat: assignedDriver.lat, lng: assignedDriver.lng })) {
      const id = 'driver:assigned';
      activeIds.add(id);
      const rot = assignedDriver.rotationDeg ?? assignedDriver.heading ?? 0;
      registry.ensureMarker(
        id,
        { lat: assignedDriver.lat, lng: assignedDriver.lng },
        { heading: assignedDriver.heading ?? 0, rotationDeg: rot }
      );
      registry.setPosition(
        id,
        { lat: assignedDriver.lat, lng: assignedDriver.lng },
        { heading: assignedDriver.heading ?? 0, rotationDeg: rot }
      );
    }

    for (const c of liveRemoteCustomers) {
      const id = `customer:${c.uid}`;
      activeIds.add(id);
      registry.ensureMarker(id, { lat: c.lat, lng: c.lng }, { heading: c.heading, rotationDeg: c.rotationDeg });
      registry.setPosition(id, { lat: c.lat, lng: c.lng }, { heading: c.heading, rotationDeg: c.rotationDeg });
    }

    const showOwnUserPin =
      Boolean(userLocation && isValidGeoCoord(userLocation)) &&
      (!assignedDriver || !assignedDriver.uid || assignedDriver.uid !== currentUserUid);

    if (showOwnUserPin && userLocation) {
      const id = 'user:self';
      activeIds.add(id);
      const rot = userRotationDeg ?? userHeading ?? 0;
      registry.ensureMarker(id, userLocation, { heading: userHeading ?? 0, rotationDeg: rot });
      registry.setPosition(id, userLocation, { heading: userHeading ?? 0, rotationDeg: rot });
    }

    registry.pruneExcept(activeIds);

    // Ensure attached DOM refs match newly ensured markers
    for (const [id, refs] of markerDomRefs.current.entries()) {
      if (activeIds.has(id) && refs.root) {
        registry.attach(id, refs.root, refs.icon, refs.compass);
      }
    }
  }, [
    mergedDrivers,
    assignedDriver,
    liveRemoteCustomers,
    userLocation,
    userHeading,
    userRotationDeg,
    currentUserUid,
  ]);

  const registerMarkerNode = useCallback(
    (id: string, part: 'root' | 'icon' | 'compass', el: HTMLElement | null) => {
      const current = markerDomRefs.current.get(id) ?? { root: null, icon: null, compass: null };
      current[part] = el;
      markerDomRefs.current.set(id, current);
      markerRegistryRef.current?.attach(id, current.root, current.icon, current.compass);
    },
    []
  );

  // Compute route geometry & metrics whenever origin/destination changes
  // Notify parent when camera moves (used by Admin dual-map synchronization)
  useEffect(() => {
    onCameraChange?.(camera);
  }, [camera, onCameraChange]);

  const activeRouteStart = useMemo(() => {
    if (routeOrigin && isValidGeoCoord(routeOrigin)) return routeOrigin;
    if (pickup && isValidGeoCoord(pickup)) return { lat: pickup.lat, lng: pickup.lng };
    return null;
  }, [routeOrigin, pickup]);

  const activeRouteEnd = useMemo(() => {
    if (routeDestination && isValidGeoCoord(routeDestination)) return routeDestination;
    if (dropoff && isValidGeoCoord(dropoff)) return { lat: dropoff.lat, lng: dropoff.lng };
    return null;
  }, [routeDestination, dropoff]);

  const fallbackCorridorPoints = useMemo(() => {
    if (!activeRouteStart || !activeRouteEnd) return [];
    return buildCorridorRoutePoints(activeRouteStart, activeRouteEnd);
  }, [activeRouteStart, activeRouteEnd]);

  const routePoints = useMemo(() => {
    if (!activeRouteStart || !activeRouteEnd) return [];
    if (googleRoutePolyline && googleRoutePolyline.length >= 2) {
      return googleRoutePolyline;
    }
    return fallbackCorridorPoints;
  }, [activeRouteStart, activeRouteEnd, googleRoutePolyline, fallbackCorridorPoints]);

  // Compute route via our server-side Google Routes API v2 proxy (/api/google-route)
  // with instant local corridor fallback, strict deduplication, and halt-on-error quota defense.
  const lastRouteKeyRef = useRef<string>('');
  const haltedGoogleRouteKeyRef = useRef<string>('');
  useEffect(() => {
    if (!activeRouteStart || !activeRouteEnd) {
      setGoogleRoutePolyline(null);
      setLatestRouteMetrics(null);
      lastRouteKeyRef.current = '';
      return;
    }

    const key = `${activeRouteStart.lat.toFixed(4)},${activeRouteStart.lng.toFixed(4)}|${activeRouteEnd.lat.toFixed(4)},${activeRouteEnd.lng.toFixed(4)}`;
    if (key === lastRouteKeyRef.current) return;
    lastRouteKeyRef.current = key;

    // 1. Deliver immediate local corridor estimate so UI has zero-latency feedback
    let totalKm = 0;
    for (let i = 1; i < fallbackCorridorPoints.length; i += 1) {
      totalKm += haversineKm(fallbackCorridorPoints[i - 1], fallbackCorridorPoints[i]);
    }
    const estDistanceKm = Number(Math.max(0.2, totalKm * 1.12).toFixed(2));
    const estDurationMins = Math.max(2, Math.round((estDistanceKm / 26) * 60));

    const fallbackMetrics: RouteMetrics = {
      distanceKm: estDistanceKm,
      durationMins: estDurationMins,
      source: 'direct_estimate',
      steps: [
        {
          instruction: `Head toward ${dropoff?.name || 'destination'} along Nakonde corridor`,
          distanceText: `${estDistanceKm} km`,
          distanceMeters: Math.round(estDistanceKm * 1000),
          maneuver: 'straight',
          startLat: activeRouteStart.lat,
          startLng: activeRouteStart.lng,
          endLat: activeRouteEnd.lat,
          endLng: activeRouteEnd.lng,
        },
      ],
    };
    setGoogleRoutePolyline(null);
    setLatestRouteMetrics(fallbackMetrics);
    onRouteComputed?.(fallbackMetrics);

    // 2. Upgrade asynchronously with real Google Routes API v2 road geometry, distance & steps
    if (haltedGoogleRouteKeyRef.current === key) return;
    const controller = new AbortController();
    const travelMode = assignedDriver?.vehicleType === 'motorcycle' ? 'TWO_WHEELER' : 'DRIVE';

    void fetch('/api/google-route', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        origin: activeRouteStart,
        destination: activeRouteEnd,
        travelMode,
      }),
    })
      .then((res) => (res.ok ? res.json() : null))
      .then(
        (
          data: {
            ok?: boolean;
            quotaExceeded?: boolean;
            distanceKm?: number;
            durationMins?: number;
            polylinePoints?: LatLngLiteral[];
            steps?: RouteMetrics['steps'];
          } | null
        ) => {
          if (controller.signal.aborted || !data) return;
          if (data.quotaExceeded) {
            haltedGoogleRouteKeyRef.current = key;
            window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
            return;
          }
          if (!data.ok || typeof data.distanceKm !== 'number') {
            haltedGoogleRouteKeyRef.current = key;
            return;
          }
          if (Array.isArray(data.polylinePoints) && data.polylinePoints.length >= 2) {
            setGoogleRoutePolyline(data.polylinePoints);
          }
          const googleMetrics: RouteMetrics = {
            distanceKm: data.distanceKm,
            durationMins: Math.max(1, data.durationMins || estDurationMins),
            source: 'google_routes',
            steps:
              Array.isArray(data.steps) && data.steps.length > 0
                ? data.steps
                : fallbackMetrics.steps,
          };
          setLatestRouteMetrics(googleMetrics);
          onRouteComputed?.(googleMetrics);
        }
      )
      .catch(() => {
        // Keep local corridor estimate smoothly
      });

    return () => {
      controller.abort();
    };
  }, [
    activeRouteStart,
    activeRouteEnd,
    fallbackCorridorPoints,
    dropoff?.name,
    assignedDriver?.vehicleType,
    onRouteComputed,
  ]);

  // Interactive wheel zoom around cursor
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      cancelCameraGlide();
      setIsFollowingUser(false);
      const rect = el.getBoundingClientRect();
      const px = e.clientX - rect.left;
      const py = e.clientY - rect.top;
      const zoomDelta = e.deltaY < 0 ? 0.55 : -0.55;
      setCamera((prev) =>
        zoomFloatingAroundPixel(
          prev,
          prev.zoom + zoomDelta,
          px,
          py,
          { width: rect.width, height: rect.height }
        )
      );
    };
    el.addEventListener('wheel', handleWheel, { passive: false });
    return () => el.removeEventListener('wheel', handleWheel);
  }, [cancelCameraGlide]);

  // Two-finger mobile pinch-to-zoom & pan
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const getTouchMetrics = (touches: TouchList, rect: DOMRect) => {
      const dx = touches[0].clientX - touches[1].clientX;
      const dy = touches[0].clientY - touches[1].clientY;
      return {
        dist: Math.hypot(dx, dy),
        midX: (touches[0].clientX + touches[1].clientX) / 2 - rect.left,
        midY: (touches[0].clientY + touches[1].clientY) / 2 - rect.top,
      };
    };

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length === 2) {
        cancelCameraGlide();
        setIsFollowingUser(false);
        const rect = el.getBoundingClientRect();
        const m = getTouchMetrics(e.touches, rect);
        pinchStateRef.current = {
          active: true,
          lastDist: Math.max(10, m.dist),
          lastMidX: m.midX,
          lastMidY: m.midY,
        };
      }
    };

    const onTouchMove = (e: TouchEvent) => {
      if (e.touches.length === 2 && pinchStateRef.current.active) {
        e.preventDefault();
        const rect = el.getBoundingClientRect();
        const m = getTouchMetrics(e.touches, rect);
        const ratio = m.dist / Math.max(10, pinchStateRef.current.lastDist);
        const dZoom = Math.log2(ratio);
        const panDx = m.midX - pinchStateRef.current.lastMidX;
        const panDy = m.midY - pinchStateRef.current.lastMidY;

        setCamera((prev) => {
          const panned = panCameraByPixels(prev, -panDx, -panDy);
          return zoomFloatingAroundPixel(
            panned,
            panned.zoom + dZoom,
            m.midX,
            m.midY,
            { width: rect.width, height: rect.height }
          );
        });

        pinchStateRef.current = {
          active: true,
          lastDist: Math.max(10, m.dist),
          lastMidX: m.midX,
          lastMidY: m.midY,
        };
      }
    };

    const onTouchEnd = () => {
      pinchStateRef.current.active = false;
    };

    el.addEventListener('touchstart', onTouchStart, { passive: true });
    el.addEventListener('touchmove', onTouchMove, { passive: false });
    el.addEventListener('touchend', onTouchEnd, { passive: true });
    return () => {
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('touchmove', onTouchMove);
      el.removeEventListener('touchend', onTouchEnd);
    };
  }, [cancelCameraGlide]);

  // Pointer drag pan, Admin editor handle drag, & click-to-pick / feature select
  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    if ((e.target as HTMLElement).closest('button, input, a, [data-map-ui="true"]')) return;
    cancelCameraGlide();

    // Check if Admin Map Editor is active and pointer grabbed a draggable handle
    if (adminEditor?.state.active && containerRef.current) {
      const rect = containerRef.current.getBoundingClientRect();
      const px = e.clientX - rect.left;
      const py = e.clientY - rect.top;

      const dp = adminEditor.state.draftPolyline;
      if (dp && dp.points.length > 0 && adminEditor.onDragVertex) {
        for (let i = 0; i < dp.points.length; i += 1) {
          const p = projectLatLngToPixel(dp.points[i][0], dp.points[i][1], cameraRef.current, viewport);
          if (Math.hypot(p.x - px, p.y - py) <= 15) {
            editorDragRef.current = { type: 'vertex', index: i, moved: false };
            adminEditor.onSelectVertex?.(i);
            e.currentTarget.setPointerCapture(e.pointerId);
            return;
          }
        }
      }

      const dPlace = adminEditor.state.draftPlace;
      if (dPlace && adminEditor.onDragDraftPlace) {
        const p = projectLatLngToPixel(dPlace.lat, dPlace.lng, cameraRef.current, viewport);
        if (Math.hypot(p.x - px, p.y - py) <= 18) {
          editorDragRef.current = { type: 'place', moved: false };
          e.currentTarget.setPointerCapture(e.pointerId);
          return;
        }
      }

      const dBld = adminEditor.state.draftBuilding;
      if (dBld && adminEditor.onDragDraftBuilding) {
        const c = projectLatLngToPixel(dBld.lat, dBld.lng, cameraRef.current, viewport);
        if (Math.hypot(c.x - px, c.y - py) <= 18) {
          editorDragRef.current = { type: 'building', moved: false };
          e.currentTarget.setPointerCapture(e.pointerId);
          return;
        }
      }
    }

    dragStateRef.current = {
      active: true,
      moved: false,
      lastX: e.clientX,
      lastY: e.clientY,
    };
    setIsDragging(true);
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (editorDragRef.current && adminEditor?.state.active && containerRef.current) {
      const rect = containerRef.current.getBoundingClientRect();
      const px = e.clientX - rect.left;
      const py = e.clientY - rect.top;
      const coords = unprojectPixelToLatLng(px, py, cameraRef.current, viewport);
      editorDragRef.current.moved = true;
      if (editorDragRef.current.type === 'vertex') {
        adminEditor.onDragVertex?.(editorDragRef.current.index, coords);
      } else if (editorDragRef.current.type === 'place') {
        adminEditor.onDragDraftPlace?.(coords);
      } else if (editorDragRef.current.type === 'building') {
        adminEditor.onDragDraftBuilding?.(coords);
      }
      return;
    }

    if (!dragStateRef.current.active || pinchStateRef.current.active) return;
    const dx = e.clientX - dragStateRef.current.lastX;
    const dy = e.clientY - dragStateRef.current.lastY;
    if (Math.hypot(dx, dy) > 3) {
      dragStateRef.current.moved = true;
      setIsFollowingUser(false);
    }
    if (dragStateRef.current.moved) {
      dragStateRef.current.lastX = e.clientX;
      dragStateRef.current.lastY = e.clientY;
      setCamera((prev) => panCameraByPixels(prev, -dx, -dy));
    }
  };

  const handlePointerUp = async (e: React.PointerEvent<HTMLDivElement>) => {
    if (editorDragRef.current) {
      editorDragRef.current = null;
      return;
    }

    const wasMoved = dragStateRef.current.moved;
    const wasActive = dragStateRef.current.active;
    dragStateRef.current.active = false;
    setIsDragging(false);
    if (!wasActive || wasMoved) return;

    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const px = e.clientX - rect.left;
    const py = e.clientY - rect.top;
    const clickedCoords = unprojectPixelToLatLng(px, py, cameraRef.current, viewport);

    // Admin Map Cartography Editor interaction handling
    if (adminEditor?.state.active) {
      if (adminEditor.tapAction === 'place') {
        adminEditor.onMapTap(clickedCoords);
        return;
      }

      // tapAction === 'select': hit-test features according to active editor tab
      if (adminEditor.state.mode === 'places') {
        let closestPlace: NakondePlace | null = null;
        let bestDist = 20;
        for (const place of cartography.places) {
          const p = projectLatLngToPixel(place.lat, place.lng, cameraRef.current, viewport);
          const dist = Math.hypot(p.x - px, p.y - py);
          if (dist < bestDist) {
            bestDist = dist;
            closestPlace = place;
          }
        }
        if (closestPlace) {
          adminEditor.onSelectPlace?.(closestPlace);
          return;
        }
        adminEditor.onMapTap(clickedCoords);
        return;
      }

      if (adminEditor.state.mode === 'buildings') {
        let matchedBld: EditableMapBuilding | null = null;
        let bestDist = 24;
        for (const bld of cartography.buildings) {
          const polyPts = bld.points.map(([lat, lng]) =>
            projectLatLngToPixel(lat, lng, cameraRef.current, viewport)
          );
          if (isPointInPolygonPx(px, py, polyPts)) {
            matchedBld = bld;
            break;
          }
          const c = projectLatLngToPixel(bld.lat, bld.lng, cameraRef.current, viewport);
          const dist = Math.hypot(c.x - px, c.y - py);
          if (dist < bestDist) {
            bestDist = dist;
            matchedBld = bld;
          }
        }
        if (matchedBld) {
          adminEditor.onSelectBuilding?.(matchedBld);
          return;
        }
        adminEditor.onMapTap(clickedCoords);
        return;
      }

      if (adminEditor.state.mode === 'roads') {
        const candidates: Array<{
          featureType: 'road' | 'railway' | 'border';
          id: string;
          points: [number, number][];
        }> = [
          ...cartography.railways.map((r) => ({
            featureType: 'railway' as const,
            id: r.id,
            points: r.points,
          })),
          ...(cartography.borderLine
            ? [
                {
                  featureType: 'border' as const,
                  id: cartography.borderLine.id,
                  points: cartography.borderLine.points,
                },
              ]
            : []),
          ...cartography.roads.map((r) => ({
            featureType: 'road' as const,
            id: r.id,
            points: r.points,
          })),
        ];

        let bestMatch: { featureType: 'road' | 'railway' | 'border'; id: string; dist: number } | null = null;
        for (const item of candidates) {
          if (item.points.length < 2) continue;
          const projected = item.points.map(([lat, lng]) =>
            projectLatLngToPixel(lat, lng, cameraRef.current, viewport)
          );
          for (let i = 0; i < projected.length - 1; i += 1) {
            const d = distancePointToSegmentPx(
              px,
              py,
              projected[i].x,
              projected[i].y,
              projected[i + 1].x,
              projected[i + 1].y
            );
            if (d <= 14 && (!bestMatch || d < bestMatch.dist)) {
              bestMatch = { featureType: item.featureType, id: item.id, dist: d };
            }
          }
        }

        if (bestMatch) {
          adminEditor.onSelectPolyline?.(bestMatch.featureType, bestMatch.id);
          return;
        }
        adminEditor.onMapTap(clickedCoords);
        return;
      }
    }

    // Check if user tapped directly on a Nakonde POI icon (within 18px)
    if (onLandmarkSelect) {
      let closestPlace: NakondePlace | null = null;
      let closestPxDist = 18;
      for (const place of cartography.places) {
        const p = projectLatLngToPixel(place.lat, place.lng, cameraRef.current, viewport);
        const dist = Math.hypot(p.x - px, p.y - py);
        if (dist < closestPxDist) {
          closestPxDist = dist;
          closestPlace = place;
        }
      }
      if (closestPlace) {
        onLandmarkSelect(closestPlace);
        return;
      }
    }

    // In Pick Point mode (or if clicking on map directly to set location/stand)
    if (onMapClickSelect && pickOnMapMode) {
      setPickingBusy(true);
      try {
        const rev = await reverseGeocodeCoords(clickedCoords.lat, clickedCoords.lng);
        onMapClickSelect(clickedCoords, {
          name: rev?.shortName || `${clickedCoords.lat.toFixed(5)}, ${clickedCoords.lng.toFixed(5)}`,
          lat: clickedCoords.lat,
          lng: clickedCoords.lng,
          address: rev?.fullAddress,
        });
        setPickOnMapMode(false);
      } finally {
        setPickingBusy(false);
      }
    } else if (selectedDriverId) {
      setSelectedDriverId(null);
    }
  };

  // Map toolbar command handlers
  const handleZoomBy = (delta: number) => {
    const nextZoom = clampZoom(cameraRef.current.zoom + delta);
    animateCameraTo(cameraRef.current.center, nextZoom, 240);
  };

  const handleRecenterNakonde = () => {
    setIsFollowingUser(false);
    animateCameraTo(INDEPENDENT_NAKONDE_DEFAULT_CENTER, INDEPENDENT_NAKONDE_DEFAULT_ZOOM, 460);
  };

  const handleFollowMyLocation = () => {
    void requestDeviceOrientationAccess();
    setIsFollowingUser(true);
    if (userLocation && isValidGeoCoord(userLocation)) {
      animateCameraTo(userLocation, Math.max(15.6, cameraRef.current.zoom), 450);
    }
    onRequestPhoneGps?.();
  };

  const handleApplyGoogleMapsShare = async () => {
    const parsed = parseGoogleMapsShareInput(googleMapsInput);
    if (!parsed) {
      setSyncFeedback('Paste a valid Google Maps link or lat, lng coordinates.');
      return;
    }
    setSyncFeedback('Pinned & synced to your Google account.');
    setIsFollowingUser(false);
    animateCameraTo(parsed, 16.2, 460);
    onShareGoogleMapsLocation?.(parsed);

    const currentUser = auth.currentUser;
    if (currentUser && !onShareGoogleMapsLocation) {
      await publishLivePresenceToBackend({
        user: currentUser,
        role: assignedDriver?.uid === currentUser.uid ? 'driver' : 'customer',
        lat: parsed.lat,
        lng: parsed.lng,
        heading: userHeading ?? userRotationDeg ?? 0,
        rotationDeg: userRotationDeg ?? userHeading ?? 0,
        vehicleType: assignedDriver?.vehicleType || 'car',
        displayName: currentUser.displayName || 'Live User',
        photoUrl: currentUser.photoURL,
        source: 'google_maps_share',
      });
    }
    setGoogleMapsInput('');
    window.setTimeout(() => {
      setShowSyncModal(false);
      setSyncFeedback(null);
    }, 900);
  };

  const pickupPx = useMemo(
    () => (pickup ? projectLatLngToPixel(pickup.lat, pickup.lng, camera, viewport) : null),
    [pickup, camera, viewport]
  );
  const dropoffPx = useMemo(
    () => (dropoff ? projectLatLngToPixel(dropoff.lat, dropoff.lng, camera, viewport) : null),
    [dropoff, camera, viewport]
  );

  const scaleBar = useMemo(
    () => computeScaleBar(camera.center.lat, camera.zoom),
    [camera.center.lat, camera.zoom]
  );

  const selectedDriver = useMemo(
    () => mergedDrivers.find((d) => d.uid === selectedDriverId) ?? null,
    [mergedDrivers, selectedDriverId]
  );

  const ownRotation = userRotationDeg ?? userHeading ?? 0;
  const showOwnUserPin =
    Boolean(userLocation && isValidGeoCoord(userLocation)) &&
    (!assignedDriver || !assignedDriver.uid || assignedDriver.uid !== currentUserUid);

  const canvasOverlayPreview = useMemo(() => {
    if (!overlayPreview) return null;
    return {
      imageDataUrl: overlayPreview.imageDataUrl,
      centerLat: overlayPreview.centerLat,
      centerLng: overlayPreview.centerLng,
      widthKm: Math.max(0.05, overlayPreview.widthMeters / 1000),
      heightKm: Math.max(0.05, overlayPreview.heightMeters / 1000),
      opacity: overlayPreview.opacity,
    };
  }, [overlayPreview]);

  return (
    <div
      ref={containerRef}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={() => {
        dragStateRef.current.active = false;
        setIsDragging(false);
      }}
      className={`relative w-full h-full overflow-hidden select-none touch-none ${
        pickOnMapMode || (adminEditor?.state.active && adminEditor.tapAction === 'place')
          ? 'cursor-crosshair'
          : isDragging
            ? 'cursor-grabbing'
            : 'cursor-grab'
      }`}
    >
      {/* Layer 1: 100% Independent High-DPI Cartographic Canvas Replica of Nakonde–Tunduma */}
      <IndependentNakondeCanvas
        camera={camera}
        viewport={viewport}
        theme={mapTheme}
        places={cartography.places}
        roads={cartography.roads}
        railways={cartography.railways}
        borderLine={cartography.borderLine}
        buildings={cartography.buildings}
        editorState={adminEditor?.state ?? null}
        showAllLandmarks={showAllLandmarks || Boolean(adminEditor?.state.active)}
        userLocation={userLocation}
        gpsAccuracyMeters={gpsAccuracyMeters}
        movementTrail={userMovementTrail}
        routePoints={routePoints}
        isTripStarted={isTripStarted}
        embeddedAreaPreview={embeddedAreaPreview}
        overlayPreview={canvasOverlayPreview}
      />

      {/* Layer 2: Exact Pixel-Locked Live Markers (0.00px drift on pan & zoom) */}
      <div className="absolute inset-0 pointer-events-none z-10 overflow-hidden">
        {/* Pickup Pin (with dynamic Driver Proximity Radar Halo when approaching/arriving) */}
        {pickup && pickupPx && pickupPx.inBounds && (
          <div
            style={{
              transform: `translate3d(${pickupPx.x.toFixed(1)}px, ${pickupPx.y.toFixed(1)}px, 0) translate(-50%, -100%)`,
            }}
            className="absolute top-0 left-0 flex flex-col items-center pointer-events-none z-20"
          >
            {passengerProximity && !isTripStarted && (
              <div
                className={`mb-1 px-2.5 py-0.5 rounded-md text-[10px] font-black uppercase tracking-wide shadow-md whitespace-nowrap border ${
                  passengerProximity.status === 'immediate'
                    ? 'bg-emerald-600 text-white border-emerald-200 animate-pulse'
                    : passengerProximity.status === 'approaching'
                      ? 'bg-amber-500 text-slate-950 border-amber-200'
                      : passengerProximity.rideStatus === 'arriving'
                        ? 'bg-orange-600 text-white border-orange-200 animate-pulse'
                        : 'bg-blue-700 text-white border-blue-200'
                }`}
              >
                {passengerProximity.status === 'immediate'
                  ? `PASSENGER NEARBY · ${passengerProximity.distanceMeters}m`
                  : passengerProximity.status === 'approaching'
                    ? `CLOSE · ${passengerProximity.distanceMeters}m`
                    : `${(passengerProximity.distanceMeters / 1000).toFixed(2)} km AWAY`}
              </div>
            )}
            <div className="px-2 py-0.5 mb-1 rounded-md bg-blue-700 text-white text-[10px] font-bold shadow-md whitespace-nowrap max-w-[160px] truncate">
              {pickup.name}
            </div>
            <div className="relative flex items-center justify-center">
              {passengerProximity && !isTripStarted && (
                <span
                  className={`absolute rounded-full pointer-events-none animate-ping ${
                    passengerProximity.status === 'immediate'
                      ? 'w-16 h-16 bg-emerald-400/45 border-2 border-emerald-500'
                      : passengerProximity.status === 'approaching'
                        ? 'w-14 h-14 bg-amber-400/40 border-2 border-amber-500'
                        : passengerProximity.rideStatus === 'arriving'
                          ? 'w-14 h-14 bg-orange-400/40 border-2 border-orange-500'
                          : 'w-12 h-12 bg-blue-400/35 border-2 border-blue-500'
                  }`}
                />
              )}
              <div
                className={`relative z-10 w-8 h-8 rounded-full border-2 border-white shadow-lg flex items-center justify-center text-white ${
                  passengerProximity && !isTripStarted
                    ? passengerProximity.status === 'immediate'
                      ? 'bg-emerald-600'
                      : passengerProximity.status === 'approaching'
                        ? 'bg-amber-500'
                        : passengerProximity.rideStatus === 'arriving'
                          ? 'bg-orange-600'
                          : 'bg-blue-600'
                    : 'bg-blue-600'
                }`}
              >
                <MapPin className="w-4 h-4" />
              </div>
            </div>
          </div>
        )}

        {/* Dropoff Pin */}
        {dropoff && dropoffPx && dropoffPx.inBounds && (
          <div
            style={{
              transform: `translate3d(${dropoffPx.x.toFixed(1)}px, ${dropoffPx.y.toFixed(1)}px, 0) translate(-50%, -100%)`,
            }}
            className="absolute top-0 left-0 flex flex-col items-center pointer-events-none"
          >
            <div className="px-2 py-0.5 mb-1 rounded-md bg-emerald-700 text-white text-[10px] font-bold shadow-md whitespace-nowrap max-w-[160px] truncate">
              {dropoff.name}
            </div>
            <div className="w-7 h-7 rounded-full bg-emerald-600 border-2 border-white shadow-lg flex items-center justify-center text-white">
              <Flag className="w-3.5 h-3.5" />
            </div>
          </div>
        )}

        {/* Live Remote Customers (Transparent Icon + Rotating 360° Compass Cone) */}
        {liveRemoteCustomers.map((cust) => {
          const id = `customer:${cust.uid}`;
          return (
            <div
              key={id}
              ref={(el) => registerMarkerNode(id, 'root', el)}
              className="absolute top-0 left-0 will-change-transform pointer-events-none"
              style={{ visibility: 'hidden' }}
            >
              <div className="relative flex flex-col items-center">
                <div
                  ref={(el) => registerMarkerNode(id, 'compass', el)}
                  className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 will-change-transform"
                >
                  <OrientationCompassCone color="#0284C7" sizePx={64} />
                </div>
                <div className="relative z-10">
                  <TransparentCustomerMarker
                    alt={cust.displayName}
                    photoUrl={cust.photoUrl}
                    sizePx={34}
                    isMoving={cust.isMoving}
                  />
                </div>
                <span className="mt-0.5 text-[10px] font-bold text-slate-900 bg-white/90 px-1.5 py-0.5 rounded shadow-xs whitespace-nowrap">
                  {cust.displayName}
                  {cust.isMoving && cust.speedKmh >= 2 ? ` · ${Math.round(cust.speedKmh)} km/h` : ''}
                </span>
              </div>
            </div>
          );
        })}

        {/* Own Signed-In User Live Marker (Customer / Admin current location + rotation + movement feedback) */}
        {showOwnUserPin && userLocation && (
          <div
            ref={(el) => registerMarkerNode('user:self', 'root', el)}
            className="absolute top-0 left-0 will-change-transform pointer-events-none z-20"
            style={{ visibility: 'hidden' }}
          >
            <div className="relative flex flex-col items-center">
              <div
                ref={(el) => registerMarkerNode('user:self', 'compass', el)}
                className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 will-change-transform"
              >
                <OrientationCompassCone color="#2563EB" sizePx={78} />
              </div>
              <div className="relative z-10">
                <TransparentCustomerMarker
                  alt={auth.currentUser?.displayName || 'Your Location'}
                  photoUrl={auth.currentUser?.photoURL ?? undefined}
                  sizePx={38}
                  isMoving={userIsMoving}
                />
              </div>
              <span className="mt-1 text-[10px] font-extrabold text-blue-950 bg-white/95 px-2 py-0.5 rounded shadow-sm whitespace-nowrap">
                {userIsMoving
                  ? `Moving${userSpeedKmh >= 2 ? ` · ${Math.round(userSpeedKmh)} km/h` : ''} · ${compassDirectionLabel(ownRotation)}`
                  : currentLocationLabel || 'You'}
              </span>
            </div>
          </div>
        )}

        {/* Online Fleet Drivers (Larger Upright 3D Transparent PNG Vehicles Popping Off the Map) */}
        {mergedDrivers.map((d) => {
          if (assignedDriver?.uid && d.uid === assignedDriver.uid) return null;
          const id = `driver:${d.uid}`;
          const isNearest = nearestAllocatedDriver?.uid === d.uid;
          const trail = driverTrailsRef.current.get(d.uid) ?? [];
          const motionLabel = detectMotionLabel(
            trail,
            d.rotationDeg ?? d.heading ?? 0,
            d.isMoving,
            d.speedKmh
          );
          const category = resolveDriverRideCategory(d);

          return (
            <button
              key={id}
              type="button"
              ref={(el) => registerMarkerNode(id, 'root', el)}
              onClick={(ev) => {
                ev.stopPropagation();
                setSelectedDriverId(d.uid);
                animateCameraTo({ lat: d.lat, lng: d.lng }, Math.max(15.4, cameraRef.current.zoom), 360);
              }}
              className="absolute top-0 left-0 will-change-transform pointer-events-auto cursor-pointer bg-transparent border-0 p-0 focus:outline-none z-10 hover:z-20"
              style={{ visibility: 'hidden' }}
              aria-label={`${d.displayName} (${formatVehicleTypeLabel(d.vehicleType)})`}
            >
              <div className="relative flex flex-col items-center">
                <div
                  ref={(el) => registerMarkerNode(id, 'compass', el)}
                  className="absolute top-[58%] left-1/2 -translate-x-1/2 -translate-y-1/2 will-change-transform pointer-events-none"
                >
                  <OrientationCompassCone
                    color={isNearest ? '#16A34A' : '#1D4ED8'}
                    sizePx={86}
                  />
                </div>
                <div
                  ref={(el) => registerMarkerNode(id, 'icon', el)}
                  className="relative z-10 will-change-transform bg-transparent"
                >
                  <TransparentVehicleMarker
                    vehicleType={d.vehicleType || 'car'}
                    rideCategory={category}
                    alt={`${d.displayName} ${formatVehicleTypeLabel(d.vehicleType)}`}
                    sizePx={isNearest ? 76 : 68}
                    heading={d.rotationDeg ?? d.heading}
                    highlighted={isNearest || selectedDriverId === d.uid}
                  />
                </div>
                {(showDriverNamesOnMap || isNearest || motionLabel) && (
                  <span
                    className={`mt-1 px-2 py-0.5 rounded-md text-[10px] font-bold shadow-sm whitespace-nowrap ${
                      isNearest
                        ? 'bg-emerald-700 text-white'
                        : 'bg-white/95 text-slate-900 border border-slate-200/80'
                    }`}
                  >
                    {d.displayName.split(' ')[0]}
                    {isNearest && nearestAllocatedDriver
                      ? ` · ${nearestAllocatedDriver.etaMinutes}m`
                      : motionLabel
                        ? ` · ${motionLabel}`
                        : ''}
                  </span>
                )}
              </div>
            </button>
          );
        })}

        {/* Assigned / Own Active Driver Vehicle (Prominent Upright 3D Standing Vehicle + Live Compass Beam) */}
        {assignedDriver && isValidGeoCoord({ lat: assignedDriver.lat, lng: assignedDriver.lng }) && (
          <div
            ref={(el) => registerMarkerNode('driver:assigned', 'root', el)}
            className="absolute top-0 left-0 will-change-transform pointer-events-none z-30"
            style={{ visibility: 'hidden' }}
          >
            <div className="relative flex flex-col items-center">
              <div
                ref={(el) => registerMarkerNode('driver:assigned', 'compass', el)}
                className="absolute top-[58%] left-1/2 -translate-x-1/2 -translate-y-1/2 will-change-transform"
              >
                <OrientationCompassCone
                  color={isTripStarted ? '#16A34A' : '#2563EB'}
                  sizePx={98}
                />
              </div>
              <div
                ref={(el) => registerMarkerNode('driver:assigned', 'icon', el)}
                className="relative z-10 will-change-transform bg-transparent"
              >
                <TransparentVehicleMarker
                  vehicleType={assignedDriver.vehicleType || 'car'}
                  rideCategory={resolveDriverRideCategory(assignedDriver)}
                  alt={`${assignedDriver.name} ${formatVehicleTypeLabel(assignedDriver.vehicleType)}`}
                  sizePx={82}
                  heading={assignedDriver.rotationDeg ?? assignedDriver.heading}
                  highlighted={true}
                />
              </div>
              <span className="mt-1 px-2.5 py-0.5 rounded-md bg-slate-900/95 text-white text-[10.5px] font-bold shadow-md whitespace-nowrap">
                {assignedDriver.name.split(' ')[0]} · {assignedDriver.carPlate}
                {assignedDriver.isMoving && assignedDriver.speedKmh && assignedDriver.speedKmh >= 2
                  ? ` · ${Math.round(assignedDriver.speedKmh)} km/h`
                  : ''}
              </span>
            </div>
          </div>
        )}
      </div>

      {/* Layer 3: Clean Floating Map Commands & Live Movement Feedback */}
      {/* Top-Left: Live Movement & Orientation Feedback Banner (when GPS active or approaching) */}
      <div
        data-map-ui="true"
        className="absolute top-3 left-3 z-20 flex flex-col gap-1.5 max-w-[calc(100%-120px)] pointer-events-none"
      >
        {approachingInfo && (
          <div className="pointer-events-auto bg-white/95 backdrop-blur-md border border-blue-200 rounded-xl px-3 py-2 shadow-md text-xs text-slate-900">
            <div className="font-bold text-blue-900">
              {approachingInfo.driverName} · {approachingInfo.etaMins} min away ({approachingInfo.distKm.toFixed(1)} km)
            </div>
            <div className="text-[11px] text-slate-600">
              {formatVehicleTypeLabel(approachingInfo.vehicleType)}
              {approachingInfo.carPlate ? ` · ${approachingInfo.carPlate}` : ''}
            </div>
          </div>
        )}

        {passengerProximity && !isTripStarted && (
          <div
            className={`pointer-events-auto rounded-xl px-3.5 py-2.5 shadow-lg border-2 backdrop-blur-md text-xs transition-colors ${
              passengerProximity.status === 'immediate'
                ? 'bg-emerald-600/95 border-emerald-200 text-white'
                : passengerProximity.status === 'approaching'
                  ? 'bg-amber-500/95 border-amber-200 text-slate-950'
                  : passengerProximity.rideStatus === 'arriving'
                    ? 'bg-orange-600/95 border-orange-200 text-white'
                    : 'bg-blue-700/95 border-blue-200 text-white'
            }`}
          >
            <div className="flex items-center gap-2 font-black tracking-tight">
              <span
                className={`w-2.5 h-2.5 rounded-full shrink-0 animate-ping ${
                  passengerProximity.status === 'immediate'
                    ? 'bg-emerald-100'
                    : passengerProximity.status === 'approaching'
                      ? 'bg-slate-900'
                      : 'bg-white'
                }`}
              />
              <span>
                {passengerProximity.status === 'immediate'
                  ? `PASSENGER IMMEDIATELY NEARBY (${passengerProximity.distanceMeters}m)`
                  : passengerProximity.status === 'approaching'
                    ? `PASSENGER CLOSE BY (${passengerProximity.distanceMeters}m)`
                    : passengerProximity.rideStatus === 'arriving'
                      ? `ARRIVAL ALERT: PASSENGER AT A DISTANCE (${(passengerProximity.distanceMeters / 1000).toFixed(2)} km)`
                      : `BLUE ROUTE TO PASSENGER · ${(passengerProximity.distanceMeters / 1000).toFixed(2)} km`}
              </span>
            </div>
            <div
              className={`mt-0.5 text-[11px] font-semibold ${
                passengerProximity.status === 'approaching' ? 'text-slate-900/90' : 'text-white/90'
              }`}
            >
              {passengerProximity.passengerName}
              {typeof passengerProximity.bearingDeg === 'number'
                ? ` · Head ${compassDirectionLabel(passengerProximity.bearingDeg)} (${Math.round(passengerProximity.bearingDeg)}°)`
                : ''}
              {passengerProximity.status === 'immediate'
                ? ' · Ready for pickup'
                : passengerProximity.rideStatus === 'arriving' && passengerProximity.status === 'distant'
                  ? ' · Move closer to pickup pin or call passenger'
                  : ' · Follow blue route to pickup'}
            </div>
          </div>
        )}

        {gpsStatus === 'active' && userLocation && (
          <div className="pointer-events-auto inline-flex items-center gap-2 bg-white/92 backdrop-blur-md border border-slate-200/80 rounded-xl px-3 py-1.5 shadow-sm text-[11px] font-semibold text-slate-800 w-fit">
            <Compass
              className="w-3.5 h-3.5 text-blue-600 shrink-0 transition-transform duration-200"
              style={{ transform: `rotate(${Math.round(ownRotation)}deg)` }}
            />
            <span className="truncate">
              {userIsMoving
                ? `Moving · ${Math.round(userSpeedKmh)} km/h · Heading ${compassDirectionLabel(ownRotation)} (${Math.round(ownRotation)}°)`
                : `Live Pin · Facing ${compassDirectionLabel(ownRotation)} (${Math.round(ownRotation)}°)`}
              {gpsAccuracyMeters ? ` · ±${Math.round(gpsAccuracyMeters)}m` : ''}
            </span>
          </div>
        )}

        {pickOnMapMode && (
          <div className="pointer-events-auto inline-flex items-center gap-2 bg-blue-700 text-white rounded-xl px-3 py-1.5 shadow-md text-xs font-bold w-fit">
            <MapPin className="w-3.5 h-3.5 shrink-0" />
            <span>{pickingBusy ? 'Pinning location...' : 'Tap anywhere on map to pin'}</span>
            <button
              type="button"
              onClick={() => setPickOnMapMode(false)}
              className="ml-1 p-0.5 hover:bg-blue-600 rounded"
              aria-label="Cancel pick point"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* Top-Right: Independent Map Command Controls */}
      <div
        data-map-ui="true"
        className="absolute top-3 right-3 z-20 flex flex-col items-end gap-2"
      >
        <div className="flex items-center gap-1.5 bg-white/95 backdrop-blur-md border border-slate-200/90 rounded-xl p-1 shadow-md">
          <button
            type="button"
            onClick={async () => {
              await requestDeviceOrientationAccess();
              handleFollowMyLocation();
            }}
            className={`min-h-[36px] px-2.5 py-1.5 rounded-lg text-xs font-extrabold flex items-center gap-1.5 whitespace-nowrap transition-colors ${
              gpsStatus === 'active'
                ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                : 'bg-blue-700 hover:bg-blue-800 text-white'
            }`}
            title="Synchronize live GPS & Google Maps navigation"
          >
            <Crosshair className={`w-3.5 h-3.5 ${gpsStatus === 'scanning' ? 'animate-spin' : ''}`} />
            <span>{gpsStatus === 'scanning' ? 'Synchronizing...' : 'Synchronize GPS'}</span>
          </button>

          {onMapClickSelect && (
            <button
              type="button"
              onClick={() => setPickOnMapMode((v) => !v)}
              className={`min-h-[36px] px-2.5 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1 whitespace-nowrap transition-colors ${
                pickOnMapMode
                  ? 'bg-blue-700 text-white'
                  : 'text-slate-700 hover:bg-slate-100'
              }`}
              title="Tap map to set exact coordinate"
            >
              <MapPin className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Pick Point</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setMapTheme((t) => (t === 'replica' ? 'night' : 'replica'))}
            className="min-h-[36px] min-w-[36px] rounded-lg text-slate-700 hover:bg-slate-100 flex items-center justify-center transition-colors"
            title={mapTheme === 'replica' ? 'Switch to Night Map' : 'Switch to Classic Replica Map'}
            aria-label="Toggle day or night map theme"
          >
            {mapTheme === 'replica' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4 text-amber-500" />}
          </button>
        </div>

        {/* Google Maps Location Share / Compass Permission Popover */}
        {showSyncModal && (
          <div className="w-72 sm:w-80 bg-white border border-slate-200 rounded-2xl p-3.5 shadow-xl text-slate-900">
            <div className="flex items-center justify-between mb-2">
              <div className="text-xs font-bold text-slate-900">Live Phone & Google Maps Sync</div>
              <button
                type="button"
                onClick={() => setShowSyncModal(false)}
                className="p-1 text-slate-400 hover:text-slate-700 rounded-lg"
                aria-label="Close sync panel"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-[11px] text-slate-600 mb-2.5 leading-relaxed">
              Accept live phone GPS & compass orientation, or paste a shared Google Maps link to pin your exact coordinates on our map.
            </p>
            <button
              type="button"
              onClick={async () => {
                await requestDeviceOrientationAccess();
                handleFollowMyLocation();
                setSyncFeedback('Live GPS & compass orientation active.');
                window.setTimeout(() => {
                  setShowSyncModal(false);
                  setSyncFeedback(null);
                }, 900);
              }}
              className="w-full min-h-[40px] mb-2.5 px-3 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold flex items-center justify-center gap-1.5 transition-colors"
            >
              <Navigation className="w-3.5 h-3.5" />
              <span>Enable Live GPS & Compass</span>
            </button>

            <div className="flex items-center gap-1.5">
              <input
                type="text"
                value={googleMapsInput}
                onChange={(e) => setGoogleMapsInput(e.target.value)}
                placeholder="Paste Google Maps link or -9.333, 32.774"
                className="flex-1 min-w-0 px-2.5 py-2 text-xs rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
              <button
                type="button"
                onClick={() => void handleApplyGoogleMapsShare()}
                className="min-h-[36px] px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold whitespace-nowrap"
              >
                Pin
              </button>
            </div>
            {syncFeedback && (
              <div className="mt-2 text-[11px] font-semibold text-blue-700">{syncFeedback}</div>
            )}
          </div>
        )}
      </div>

      {/* Bottom-Right: Zoom +, Zoom -, My Location Follow, & Recenter Nakonde */}
      <div
        data-map-ui="true"
        className="absolute bottom-4 right-3 z-20 flex flex-col gap-2 items-end"
      >
        <button
          type="button"
          onClick={handleFollowMyLocation}
          className={`min-h-[44px] min-w-[44px] rounded-xl border shadow-md flex items-center justify-center transition-colors ${
            isFollowingUser
              ? 'bg-blue-700 border-blue-800 text-white'
              : 'bg-white/95 border-slate-200 text-blue-700 hover:bg-blue-50'
          }`}
          title="Center & follow my live GPS location"
          aria-label="Center on my live location"
        >
          <Crosshair className="w-5 h-5" />
        </button>

        <div className="flex flex-col bg-white/95 backdrop-blur-md border border-slate-200 rounded-xl shadow-md overflow-hidden">
          <button
            type="button"
            onClick={() => handleZoomBy(0.85)}
            className="min-h-[40px] min-w-[44px] flex items-center justify-center text-slate-800 hover:bg-slate-100 border-b border-slate-200 transition-colors"
            title="Zoom in for street & building details"
            aria-label="Zoom in"
          >
            <Plus className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => handleZoomBy(-0.85)}
            className="min-h-[40px] min-w-[44px] flex items-center justify-center text-slate-800 hover:bg-slate-100 border-b border-slate-200 transition-colors"
            title="Zoom out"
            aria-label="Zoom out"
          >
            <Minus className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => {
              setIsFollowingUser(false);
              if (cameraRef.current.zoom > 5.2) {
                animateCameraTo({ lat: -9.3365, lng: 32.7702 }, 2.6, 520);
              } else {
                handleRecenterNakonde();
              }
            }}
            className="min-h-[38px] min-w-[44px] flex items-center justify-center text-blue-700 hover:bg-blue-50 border-b border-slate-200 transition-colors"
            title={camera.zoom > 5.2 ? 'Zoom out to World Map' : 'Zoom in to Nakonde'}
            aria-label={camera.zoom > 5.2 ? 'Zoom out to World Map' : 'Zoom in to Nakonde'}
          >
            <Globe className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={handleRecenterNakonde}
            className="min-h-[38px] min-w-[44px] flex items-center justify-center text-slate-600 hover:bg-slate-100 transition-colors"
            title="Reset view to Nakonde – Tunduma"
            aria-label="Reset map view"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Bottom-Left: In-App Corner Google Maps Analyzer, Selected Driver Card & Metric Scale Bar */}
      <div
        data-map-ui="true"
        className="absolute bottom-3 left-3 z-20 flex flex-col gap-1.5 pointer-events-none"
      >
        {/* Selected Driver Popover Card */}
        {selectedDriver && (
          <div className="pointer-events-auto bg-white/96 backdrop-blur-md border border-slate-200 rounded-2xl p-3 shadow-xl max-w-[260px] mb-1">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="text-xs font-extrabold text-slate-900">{selectedDriver.displayName}</div>
                <div className="text-[11px] text-slate-600">
                  {selectedDriver.carModel} · {selectedDriver.carPlate}
                </div>
                <div className="text-[11px] font-semibold text-blue-700 mt-0.5">
                  {getDriverRideTierInfo(resolveDriverRideCategory(selectedDriver)).shortBadge}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedDriverId(null)}
                className="p-1 text-slate-400 hover:text-slate-700 rounded-lg"
                aria-label="Close driver details"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="mt-1.5 text-[11px] text-slate-500 tabular-nums">
              {selectedDriver.isMoving
                ? `Live moving · ${Math.round(selectedDriver.speedKmh || 0)} km/h · Heading ${compassDirectionLabel(selectedDriver.rotationDeg ?? selectedDriver.heading ?? 0)}`
                : `Ready · Facing ${compassDirectionLabel(selectedDriver.rotationDeg ?? selectedDriver.heading ?? 0)}`}
            </div>
          </div>
        )}

        {/* Compact In-App Corner Google Maps Analyzer (Never opens a separate browser window) */}
        {showCornerAnalyzer && (
          <GoogleMapsCornerAnalyzer
            userLocation={userLocation}
            routeOrigin={activeRouteStart}
            routeDestination={activeRouteEnd}
            userIsMoving={userIsMoving}
            userSpeedKmh={userSpeedKmh}
            rotationDeg={ownRotation}
            routeMetrics={latestRouteMetrics}
            onEnableLiveGps={handleFollowMyLocation}
            onOpenSyncInput={() => setShowSyncModal(true)}
          />
        )}

        <div className="flex items-center gap-2.5 bg-white/88 backdrop-blur-sm border border-slate-200/80 rounded-lg px-2.5 py-1 shadow-xs text-[10px] font-semibold text-slate-700 w-fit tabular-nums">
          <div className="flex items-center gap-1.5">
            <span>{scaleBar.label}</span>
            <div
              style={{ width: `${scaleBar.widthPx}px` }}
              className="h-1.5 border-b-2 border-x-2 border-slate-700"
            />
          </div>
          <span aria-hidden="true" className="text-slate-300">|</span>
          <span>
            {camera.zoom < 11.4 ? 'B-Express World Map' : 'B-Express Nakonde Map'} · Z{camera.zoom.toFixed(1)}
          </span>
        </div>
      </div>
    </div>
  );
}
