import { type ChangeEvent, type FormEvent, useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  Building2,
  Camera,
  CheckCircle2,
  Eye,
  EyeOff,
  Film,
  ImagePlus,
  Layers,
  Loader2,
  MapPin,
  Search,
  Sparkles,
  Store,
  Trash2,
  Upload,
  Users,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import { NAKONDE_CENTER } from '../data/nakondePlaces';
import { OperationType, db, handleFirestoreError } from '../firebase';
import { formatDeleteErrorMessage } from '../utils/firestoreDelete';
import { parseOverlayBuildings, parseOverlayRoads } from '../hooks/useMapOverlays';
import {
  type MapMediaAnalysisResult,
  analyzeUploadedMapMedia,
  compressMapImageFile,
  extractDroneVideoKeyframes,
} from '../utils/mapMediaAnalysis';
import {
  type WorldPlaceResult,
  searchWorldPlaces,
} from '../utils/phoneLocation';
import type {
  CustomMapPlaceKind,
  LatLngLiteral,
  MapOverlayRecord,
  NakondeCategory,
} from '../types';

export type AdminMapStudioTab = 'drone' | 'map_picture' | 'places';

export interface AdminOverlayPreviewState {
  imageDataUrl: string;
  centerLat: number;
  centerLng: number;
  widthMeters: number;
  heightMeters: number;
  opacity: number;
  rotationDeg: number;
  title?: string;
}

export interface AdminPlacePreviewState {
  lat: number;
  lng: number;
  radiusMeters: number;
  name?: string;
  kind?: CustomMapPlaceKind;
}

interface AdminMapStudioProps {
  user: User | null;
  activeTab: AdminMapStudioTab;
  onTabChange: (tab: AdminMapStudioTab) => void;
  onClose: () => void;
  mapFocusCenter: LatLngLiteral;
  lastTappedCoords: { lat: number; lng: number; suggestedName?: string; ts: number } | null;
  onOverlayPreviewChange: (preview: AdminOverlayPreviewState | null) => void;
  onPlacePreviewChange: (preview: AdminPlacePreviewState | null) => void;
  onEmbeddedSuccess: (
    lat: number,
    lng: number,
    label: string,
    zoom: number,
    enable3D: boolean,
    notice: string
  ) => void;
}

const NAKONDE_TOWNSHIP_PRESETS: Array<{ label: string; lat: number; lng: number; widthM: number }> = [
  { label: 'Nakonde Township & T2', lat: -9.3414, lng: 32.7652, widthM: 900 },
  { label: 'Main Market & Bus Rank', lat: -9.3388, lng: 32.7684, widthM: 650 },
  { label: 'TAZARA Compound', lat: -9.3376, lng: 32.7584, widthM: 750 },
  { label: 'Ntindi Community', lat: -9.3442, lng: 32.7748, widthM: 850 },
  { label: 'Katozi Junction (T2)', lat: -9.3545, lng: 32.7582, widthM: 850 },
  { label: 'Border Post & Customs', lat: -9.3278, lng: 32.7715, widthM: 700 },
];

const PLACE_CATEGORY_OPTIONS: Array<{ value: NakondeCategory; label: string }> = [
  { value: 'Lodges', label: 'Hotel / Lodge / Guest House' },
  { value: 'Market & Shops', label: 'Shop / Supermarket / Market' },
  { value: 'Worship & Dining', label: 'Restaurant / Café / Dining' },
  { value: 'Community', label: 'Community Place / Township Region' },
  { value: 'Transport', label: 'Transport / Bus Rank / Station' },
  { value: 'Health & Safety', label: 'Hospital / Clinic / Police' },
  { value: 'Fuel', label: 'Fuel / Filling Station' },
  { value: 'Banking & Telecom', label: 'Bank / ATM / Mobile Money' },
  { value: 'Schools', label: 'School / College' },
  { value: 'Border & Gov', label: 'Landmark / Border / Office' },
];

const VALID_CATEGORIES = new Set<NakondeCategory>([
  'Transport',
  'Market & Shops',
  'Border & Gov',
  'Health & Safety',
  'Banking & Telecom',
  'Schools',
  'Fuel',
  'Lodges',
  'Worship & Dining',
  'Community',
]);

function clampNumber(val: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(val)) return fallback;
  return Math.min(max, Math.max(min, val));
}

export function AdminMapStudio({
  user,
  activeTab,
  onTabChange,
  onClose,
  mapFocusCenter,
  lastTappedCoords,
  onOverlayPreviewChange,
  onPlacePreviewChange,
  onEmbeddedSuccess,
}: AdminMapStudioProps) {
  const [studioError, setStudioError] = useState<string | null>(null);
  const [studioResultNote, setStudioResultNote] = useState<string | null>(null);

  // TAB 1: Drone Footage 3D Analyzer
  const [droneTitle, setDroneTitle] = useState('Nakonde Township Drone 3D Scan');
  const [droneAreaHint, setDroneAreaHint] = useState(
    'Nakonde Township along Great North Road (T2) and branching community roads'
  );
  const [droneLat, setDroneLat] = useState<string>(NAKONDE_CENTER.lat.toFixed(6));
  const [droneLng, setDroneLng] = useState<string>(NAKONDE_CENTER.lng.toFixed(6));
  const [droneWidthM, setDroneWidthM] = useState<number>(800);
  const [droneHeightM, setDroneHeightM] = useState<number>(560);
  const [droneRotationDeg, setDroneRotationDeg] = useState<number>(0);
  const [droneOpacity, setDroneOpacity] = useState<number>(0.84);
  const [droneFrames, setDroneFrames] = useState<string[]>([]);
  const [droneSourceName, setDroneSourceName] = useState<string>('');
  const [extractingVideo, setExtractingVideo] = useState(false);
  const [analyzingDrone, setAnalyzingDrone] = useState(false);
  const [lastDroneAnalysis, setLastDroneAnalysis] = useState<MapMediaAnalysisResult | null>(null);

  // TAB 2: Embed Picture from Another Map
  const [mapPicTitle, setMapPicTitle] = useState('');
  const [mapPicLat, setMapPicLat] = useState<string>(NAKONDE_CENTER.lat.toFixed(6));
  const [mapPicLng, setMapPicLng] = useState<string>(NAKONDE_CENTER.lng.toFixed(6));
  const [mapPicWidthM, setMapPicWidthM] = useState<number>(1100);
  const [mapPicHeightM, setMapPicHeightM] = useState<number>(780);
  const [mapPicRotationDeg, setMapPicRotationDeg] = useState<number>(0);
  const [mapPicOpacity, setMapPicOpacity] = useState<number>(0.85);
  const [mapPicDataUrl, setMapPicDataUrl] = useState<string>('');
  const [mapPicFileName, setMapPicFileName] = useState<string>('');
  const [extractPlacesFromMapPic, setExtractPlacesFromMapPic] = useState<boolean>(true);
  const [savingMapPic, setSavingMapPic] = useState(false);

  // TAB 3: Hotels, Shops, Lodges & Community Regions
  const [placeKind, setPlaceKind] = useState<CustomMapPlaceKind>('place');
  const [placeCategory, setPlaceCategory] = useState<NakondeCategory>('Lodges');
  const [placeName, setPlaceName] = useState('');
  const [placeDescription, setPlaceDescription] = useState('');
  const [placeLat, setPlaceLat] = useState<string>('');
  const [placeLng, setPlaceLng] = useState<string>('');
  const [placeRadiusM, setPlaceRadiusM] = useState<number>(500);
  const [placeZoom, setPlaceZoom] = useState<number>(16.5);
  const [placeSearchQuery, setPlaceSearchQuery] = useState('');
  const [placeSearchResults, setPlaceSearchResults] = useState<WorldPlaceResult[]>([]);
  const [searchingPlace, setSearchingPlace] = useState(false);
  const [savingPlace, setSavingPlace] = useState(false);

  useEffect(() => {
    if (!lastTappedCoords) return;
    const latStr = lastTappedCoords.lat.toFixed(6);
    const lngStr = lastTappedCoords.lng.toFixed(6);
    if (activeTab === 'drone') {
      setDroneLat(latStr);
      setDroneLng(lngStr);
    } else if (activeTab === 'map_picture') {
      setMapPicLat(latStr);
      setMapPicLng(lngStr);
    } else {
      setPlaceLat(latStr);
      setPlaceLng(lngStr);
      if (lastTappedCoords.suggestedName && !placeName.trim()) {
        setPlaceName(lastTappedCoords.suggestedName.slice(0, 100));
      }
    }
  }, [lastTappedCoords?.ts]);

  useEffect(() => {
    if (activeTab === 'drone' && droneFrames[0]) {
      const lat = Number(droneLat);
      const lng = Number(droneLng);
      if (Number.isFinite(lat) && Number.isFinite(lng)) {
        onOverlayPreviewChange({
          imageDataUrl: droneFrames[0],
          centerLat: lat,
          centerLng: lng,
          widthMeters: clampNumber(droneWidthM, 50, 15000, 800),
          heightMeters: clampNumber(droneHeightM, 50, 15000, 560),
          opacity: clampNumber(droneOpacity, 0.2, 1, 0.84),
          rotationDeg: clampNumber(droneRotationDeg, -180, 180, 0),
          title: droneTitle,
        });
        return;
      }
    }
    if (activeTab === 'map_picture' && mapPicDataUrl) {
      const lat = Number(mapPicLat);
      const lng = Number(mapPicLng);
      if (Number.isFinite(lat) && Number.isFinite(lng)) {
        onOverlayPreviewChange({
          imageDataUrl: mapPicDataUrl,
          centerLat: lat,
          centerLng: lng,
          widthMeters: clampNumber(mapPicWidthM, 50, 20000, 1100),
          heightMeters: clampNumber(mapPicHeightM, 50, 20000, 780),
          opacity: clampNumber(mapPicOpacity, 0.2, 1, 0.85),
          rotationDeg: clampNumber(mapPicRotationDeg, -180, 180, 0),
          title: mapPicTitle,
        });
        return;
      }
    }
    onOverlayPreviewChange(null);
  }, [
    activeTab,
    droneFrames,
    droneLat,
    droneLng,
    droneWidthM,
    droneHeightM,
    droneOpacity,
    droneRotationDeg,
    droneTitle,
    mapPicDataUrl,
    mapPicLat,
    mapPicLng,
    mapPicWidthM,
    mapPicHeightM,
    mapPicOpacity,
    mapPicRotationDeg,
    mapPicTitle,
    onOverlayPreviewChange,
  ]);

  useEffect(() => {
    if (activeTab !== 'places') {
      onPlacePreviewChange(null);
      return;
    }
    const lat = Number(placeLat);
    const lng = Number(placeLng);
    if (
      placeLat.trim() !== '' &&
      placeLng.trim() !== '' &&
      Number.isFinite(lat) &&
      Number.isFinite(lng) &&
      lat >= -90 &&
      lat <= 90 &&
      lng >= -180 &&
      lng <= 180
    ) {
      onPlacePreviewChange({
        lat,
        lng,
        radiusMeters:
          placeKind === 'area' || placeKind === 'region'
            ? clampNumber(placeRadiusM, 50, 15000, 500)
            : 0,
        name:
          placeName.trim() ||
          (placeKind === 'region'
            ? 'New Community Region'
            : placeKind === 'area'
              ? 'New Area of View'
              : 'New Place Pin'),
        kind: placeKind,
      });
    } else {
      onPlacePreviewChange(null);
    }
  }, [activeTab, placeLat, placeLng, placeKind, placeRadiusM, placeName, onPlacePreviewChange]);

  useEffect(() => {
    return () => {
      onOverlayPreviewChange(null);
      onPlacePreviewChange(null);
    };
  }, [onOverlayPreviewChange, onPlacePreviewChange]);

  useEffect(() => {
    if (activeTab !== 'places') return;
    const trimmed = placeSearchQuery.trim();
    if (trimmed.length < 2) {
      setPlaceSearchResults([]);
      setSearchingPlace(false);
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setSearchingPlace(true);
      searchWorldPlaces(trimmed, mapFocusCenter, controller.signal)
        .then((hits) => {
          if (!controller.signal.aborted) setPlaceSearchResults(hits.slice(0, 6));
        })
        .catch(() => {
          if (!controller.signal.aborted) setPlaceSearchResults([]);
        })
        .finally(() => {
          if (!controller.signal.aborted) setSearchingPlace(false);
        });
    }, 300);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [activeTab, placeSearchQuery, mapFocusCenter]);

  const persistExtractedPlaces = async (
    places: MapMediaAnalysisResult['places'],
    adminEmail: string
  ): Promise<number> => {
    if (!places.length) return 0;
    const capped = places.slice(0, 20);
    const batch = writeBatch(db);
    let added = 0;

    for (const p of capped) {
      const cleanName = (p.name || '').trim().slice(0, 100);
      if (cleanName.length < 2) continue;
      if (!Number.isFinite(p.lat) || !Number.isFinite(p.lng)) continue;
      const safeCat: NakondeCategory = VALID_CATEGORIES.has(p.category)
        ? p.category
        : p.kind === 'region'
          ? 'Community'
          : 'Market & Shops';
      const safeKind: CustomMapPlaceKind =
        p.kind === 'region' || p.kind === 'area' || p.kind === 'place' ? p.kind : 'place';
      const safeRadius =
        safeKind === 'region' || safeKind === 'area'
          ? Math.round(clampNumber(p.radiusMeters || 450, 80, 10000, 450))
          : 0;

      const ref = doc(collection(db, 'custom_places'));
      batch.set(ref, {
        name: cleanName,
        category: safeCat,
        kind: safeKind,
        description: (p.description || `${cleanName} · Extracted from aerial/map scan`).slice(
          0,
          240
        ),
        lat: Number(p.lat.toFixed(6)),
        lng: Number(p.lng.toFixed(6)),
        zoom: safeKind === 'region' ? 15.2 : 16.5,
        radiusMeters: safeRadius,
        isDefaultView: false,
        status: 'active',
        addedBy: adminEmail.slice(0, 160),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      added += 1;
    }

    if (added > 0) {
      await batch.commit();
    }
    return added;
  };

  const handleDroneFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setStudioError(null);
    setStudioResultNote(null);
    setLastDroneAnalysis(null);
    setExtractingVideo(true);
    try {
      if (file.type.startsWith('video/')) {
        const frames = await extractDroneVideoKeyframes(file, 3);
        setDroneFrames(frames);
        setDroneSourceName(`${file.name} (${frames.length} keyframes)`);
      } else if (file.type.startsWith('image/')) {
        const compressed = await compressMapImageFile(file);
        setDroneFrames([compressed.dataUrl]);
        setDroneSourceName(file.name);
        if (compressed.aspectRatio > 0.3 && compressed.aspectRatio < 4) {
          setDroneHeightM(Math.round(droneWidthM / compressed.aspectRatio));
        }
      } else {
        setStudioError('Upload a drone video (MP4, WebM, MOV) or an aerial photo (JPG, PNG, WebP).');
      }
    } catch (err) {
      setStudioError(
        err instanceof Error ? err.message : 'Could not read drone footage file.'
      );
    } finally {
      setExtractingVideo(false);
    }
  };

  const handleAnalyzeAndEmbedDrone = async (e: FormEvent) => {
    e.preventDefault();
    setStudioError(null);
    setStudioResultNote(null);

    if (!user?.email) {
      setStudioError('Sign in as Admin to analyze and embed drone footage.');
      return;
    }
    if (droneFrames.length === 0) {
      setStudioError('Upload a drone video or aerial drone photo first.');
      return;
    }
    const lat = Number(droneLat);
    const lng = Number(droneLng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
      setStudioError('Set valid center coordinates (tap anywhere on the map or pick a Nakonde township preset).');
      return;
    }

    const cleanTitle = (droneTitle.trim() || 'Nakonde Drone 3D Scan').slice(0, 120);
    const widthM = clampNumber(droneWidthM, 60, 15000, 800);
    const heightM = clampNumber(droneHeightM, 60, 15000, 560);
    const rotDeg = clampNumber(droneRotationDeg, -180, 180, 0);
    const op = clampNumber(droneOpacity, 0.2, 1, 0.84);

    setAnalyzingDrone(true);
    try {
      const idToken = await user.getIdToken();
      const analysis = await analyzeUploadedMapMedia({
        mode: 'drone_3d',
        frames: droneFrames,
        centerLat: lat,
        centerLng: lng,
        widthMeters: widthM,
        heightMeters: heightM,
        rotationDeg: rotDeg,
        areaHint: droneAreaHint.trim() || cleanTitle,
        idToken,
      });

      setLastDroneAnalysis(analysis);

      const buildingsJson = JSON.stringify(analysis.buildings).slice(0, 138000);
      const roadsJson = JSON.stringify(analysis.roads).slice(0, 78000);

      await addDoc(collection(db, 'map_overlays'), {
        title: cleanTitle,
        overlayType: 'drone_3d',
        imageDataUrl: droneFrames[0],
        centerLat: Number(lat.toFixed(6)),
        centerLng: Number(lng.toFixed(6)),
        widthMeters: Math.round(widthM),
        heightMeters: Math.round(heightM),
        opacity: Number(op.toFixed(2)),
        rotationDeg: Math.round(rotDeg),
        summary: (analysis.summary || 'Drone 3D terrain & township scan embedded.').slice(0, 400),
        buildingsJson,
        roadsJson,
        detectedPlacesCount: analysis.places.length,
        status: 'active',
        addedBy: user.email.slice(0, 160),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      const savedPlacesCount = await persistExtractedPlaces(analysis.places, user.email);

      const note = `Drone 3D embedded: ${analysis.buildings.length} 3D buildings, ${analysis.roads.length} T2 branching roads, and ${savedPlacesCount} labeled places/regions added to the live 3D map.`;
      setStudioResultNote(note);
      setDroneFrames([]);
      setDroneSourceName('');
      onOverlayPreviewChange(null);
      onEmbeddedSuccess(lat, lng, cleanTitle, 16.2, true, note);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Drone analysis failed. Please try again.';
      setStudioError(msg);
    } finally {
      setAnalyzingDrone(false);
    }
  };

  const handleMapPictureFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setStudioError(null);
    setStudioResultNote(null);
    if (!file.type.startsWith('image/')) {
      setStudioError('Choose an image file (PNG, JPG, or WebP) from another map.');
      return;
    }
    try {
      const compressed = await compressMapImageFile(file);
      setMapPicDataUrl(compressed.dataUrl);
      setMapPicFileName(file.name);
      if (!mapPicTitle.trim()) {
        setMapPicTitle(file.name.replace(/\.[^.]+$/, '').slice(0, 80) || 'Embedded Map Picture');
      }
      if (compressed.aspectRatio > 0.3 && compressed.aspectRatio < 4) {
        setMapPicHeightM(Math.round(mapPicWidthM / compressed.aspectRatio));
      }
    } catch (err) {
      setStudioError(err instanceof Error ? err.message : 'Could not load map picture.');
    }
  };

  const handleEmbedMapPicture = async (e: FormEvent) => {
    e.preventDefault();
    setStudioError(null);
    setStudioResultNote(null);

    if (!user?.email) {
      setStudioError('Sign in as Admin to embed map pictures.');
      return;
    }
    if (!mapPicDataUrl) {
      setStudioError('Upload a picture from another map first.');
      return;
    }
    const lat = Number(mapPicLat);
    const lng = Number(mapPicLng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
      setStudioError('Tap on the map below or pick a Nakonde preset to position the map picture.');
      return;
    }

    const cleanTitle = (mapPicTitle.trim() || 'Embedded Map Picture').slice(0, 120);
    const widthM = clampNumber(mapPicWidthM, 50, 20000, 1100);
    const heightM = clampNumber(mapPicHeightM, 50, 20000, 780);
    const rotDeg = clampNumber(mapPicRotationDeg, -180, 180, 0);
    const op = clampNumber(mapPicOpacity, 0.2, 1, 0.85);

    setSavingMapPic(true);
    try {
      let buildingsJson = '[]';
      let roadsJson = '[]';
      let summary = `Embedded map picture (${Math.round(widthM)}m × ${Math.round(heightM)}m).`;
      let savedPlacesCount = 0;
      let detectedBuildings = 0;
      let detectedRoads = 0;

      if (extractPlacesFromMapPic) {
        try {
          const idToken = await user.getIdToken();
          const analysis = await analyzeUploadedMapMedia({
            mode: 'map_picture',
            frames: [mapPicDataUrl],
            centerLat: lat,
            centerLng: lng,
            widthMeters: widthM,
            heightMeters: heightM,
            rotationDeg: rotDeg,
            areaHint: cleanTitle,
            idToken,
          });
          buildingsJson = JSON.stringify(analysis.buildings).slice(0, 138000);
          roadsJson = JSON.stringify(analysis.roads).slice(0, 78000);
          summary = (analysis.summary || summary).slice(0, 400);
          detectedBuildings = analysis.buildings.length;
          detectedRoads = analysis.roads.length;
          savedPlacesCount = await persistExtractedPlaces(analysis.places, user.email);
        } catch {
          // Still embed the picture cleanly even if automatic extraction is temporarily unavailable
        }
      }

      await addDoc(collection(db, 'map_overlays'), {
        title: cleanTitle,
        overlayType: 'map_picture',
        imageDataUrl: mapPicDataUrl,
        centerLat: Number(lat.toFixed(6)),
        centerLng: Number(lng.toFixed(6)),
        widthMeters: Math.round(widthM),
        heightMeters: Math.round(heightM),
        opacity: Number(op.toFixed(2)),
        rotationDeg: Math.round(rotDeg),
        summary,
        buildingsJson,
        roadsJson,
        detectedPlacesCount: savedPlacesCount,
        status: 'active',
        addedBy: user.email.slice(0, 160),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      const extraDetails =
        savedPlacesCount > 0 || detectedRoads > 0 || detectedBuildings > 0
          ? ` Also extracted ${savedPlacesCount} labeled places/regions, ${detectedRoads} roads, and ${detectedBuildings} 3D structures.`
          : '';
      const note = `Embedded "${cleanTitle}" permanently onto the B-Express map.${extraDetails}`;
      setStudioResultNote(note);
      setMapPicDataUrl('');
      setMapPicFileName('');
      setMapPicTitle('');
      onOverlayPreviewChange(null);
      onEmbeddedSuccess(lat, lng, cleanTitle, 15.8, detectedBuildings > 0, note);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Could not embed map picture. Please try again.';
      setStudioError(msg);
      handleFirestoreError(err, OperationType.CREATE, 'map_overlays');
    } finally {
      setSavingMapPic(false);
    }
  };

  const handleSavePlaceOrRegion = async (e: FormEvent) => {
    e.preventDefault();
    setStudioError(null);
    setStudioResultNote(null);

    if (!user?.email) {
      setStudioError('Sign in as Admin to add locations or community regions.');
      return;
    }
    const cleanName = placeName.trim().slice(0, 100);
    if (cleanName.length < 2) {
      setStudioError(
        placeKind === 'region'
          ? 'Enter a community region name (e.g. Ntindi Community, Chiyanga Township).'
          : 'Enter a name (e.g. Royal Nakonde Lodge, Main Market Hardware Shop).'
      );
      return;
    }
    const lat = Number(placeLat);
    const lng = Number(placeLng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
      setStudioError('Tap directly on the map below or search a place to set exact GPS coordinates.');
      return;
    }

    const clampedZoom = clampNumber(
      placeZoom,
      2,
      19.5,
      placeKind === 'region' ? 15.2 : placeKind === 'area' ? 15 : 16.5
    );
    const clampedRadius =
      placeKind === 'area' || placeKind === 'region'
        ? Math.round(clampNumber(placeRadiusM, 50, 15000, placeKind === 'region' ? 650 : 350))
        : 0;
    const cleanDesc =
      placeDescription.trim().slice(0, 240) ||
      (placeKind === 'region'
        ? `${cleanName} · Named Community Region (${clampedRadius}m zone)`
        : placeKind === 'area'
          ? `${cleanName} · Embedded Area of View (${clampedRadius}m radius)`
          : `${cleanName} · ${placeCategory}`);

    setSavingPlace(true);
    try {
      await addDoc(collection(db, 'custom_places'), {
        name: cleanName,
        category: placeCategory,
        kind: placeKind,
        description: cleanDesc,
        lat: Number(lat.toFixed(6)),
        lng: Number(lng.toFixed(6)),
        zoom: clampedZoom,
        radiusMeters: clampedRadius,
        isDefaultView: true,
        status: 'active',
        addedBy: user.email.slice(0, 160),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      const note =
        placeKind === 'region'
          ? `Named community region "${cleanName}" embedded on all live maps.`
          : `Added "${cleanName}" (${placeCategory}) onto the live map and relocated there.`;
      setStudioResultNote(note);
      setPlaceName('');
      setPlaceDescription('');
      setPlaceLat('');
      setPlaceLng('');
      setPlaceSearchQuery('');
      setPlaceSearchResults([]);
      onPlacePreviewChange(null);
      onEmbeddedSuccess(lat, lng, cleanName, clampedZoom, false, note);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not save location.';
      setStudioError(msg);
      handleFirestoreError(err, OperationType.CREATE, 'custom_places');
    } finally {
      setSavingPlace(false);
    }
  };

  return (
    <div className="bg-white border-2 border-blue-200 rounded-2xl p-4 shadow-sm space-y-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-slate-100 pb-3">
        <div className="flex items-center gap-2.5">
          <span className="w-9 h-9 rounded-xl bg-blue-700 text-white flex items-center justify-center shrink-0 shadow-xs">
            <Layers className="w-4.5 h-4.5" />
          </span>
          <div>
            <h3 className="text-sm font-extrabold text-blue-950">
              Admin Map Studio · Drone 3D, Map Pictures, Hotels, Shops &amp; Community Regions
            </h3>
            <p className="text-[11px] text-slate-500">
              Upload Nakonde drone footage for automatic 3D &amp; road extraction, embed a picture from another map, or pin hotels, lodges, shops &amp; named community regions.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100"
          aria-label="Close Map Studio"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5 bg-slate-100 p-1 rounded-xl text-xs font-extrabold">
        <button
          type="button"
          onClick={() => {
            onTabChange('drone');
            setStudioError(null);
          }}
          className={`flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg transition-all ${
            activeTab === 'drone'
              ? 'bg-blue-700 text-white shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <Film className="w-3.5 h-3.5" />
          <span>Drone 3D Analyzer</span>
        </button>
        <button
          type="button"
          onClick={() => {
            onTabChange('map_picture');
            setStudioError(null);
          }}
          className={`flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg transition-all ${
            activeTab === 'map_picture'
              ? 'bg-emerald-600 text-white shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <ImagePlus className="w-3.5 h-3.5" />
          <span>Embed Map Picture</span>
        </button>
        <button
          type="button"
          onClick={() => {
            onTabChange('places');
            setStudioError(null);
          }}
          className={`flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg transition-all ${
            activeTab === 'places'
              ? 'bg-violet-700 text-white shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <MapPin className="w-3.5 h-3.5" />
          <span>Hotels, Shops &amp; Regions</span>
        </button>
      </div>

      {studioError && (
        <div className="text-xs font-bold text-red-700 bg-red-50 border border-red-200 rounded-xl px-3 py-2">
          {studioError}
        </div>
      )}
      {studioResultNote && (
        <div className="flex items-start gap-2 text-xs font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
          <span>{studioResultNote}</span>
        </div>
      )}

      {activeTab === 'drone' && (
        <form onSubmit={handleAnalyzeAndEmbedDrone} className="space-y-3">
          <div className="space-y-1">
            <div className="text-[11px] font-bold text-slate-600">
              1. Pick Nakonde Township Area (or tap anywhere on the map below to center the drone footprint)
            </div>
            <div className="flex flex-wrap gap-1.5">
              {NAKONDE_TOWNSHIP_PRESETS.map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => {
                    setDroneLat(preset.lat.toFixed(6));
                    setDroneLng(preset.lng.toFixed(6));
                    setDroneWidthM(preset.widthM);
                    setDroneHeightM(Math.round(preset.widthM * 0.7));
                    setDroneTitle(`${preset.label} Drone 3D`);
                    setDroneAreaHint(`${preset.label}, Nakonde, Zambia near T2 road`);
                  }}
                  className="px-2.5 py-1 rounded-lg bg-blue-50 hover:bg-blue-100 border border-blue-200 text-[11px] font-bold text-blue-900 transition-colors"
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-start">
            <div className="md:col-span-5">
              <label className="block text-[11px] font-bold text-slate-600 mb-1">
                2. Upload Drone Video (MP4/WebM/MOV) or Aerial Photo *
              </label>
              <label className="flex flex-col items-center justify-center gap-1.5 p-3.5 rounded-xl border-2 border-dashed border-blue-300 bg-blue-50/50 hover:bg-blue-50 cursor-pointer transition-colors text-center">
                {extractingVideo ? (
                  <>
                    <Loader2 className="w-5 h-5 text-blue-700 animate-spin" />
                    <span className="text-xs font-extrabold text-blue-900">
                      Extracting drone keyframes…
                    </span>
                  </>
                ) : (
                  <>
                    <Upload className="w-5 h-5 text-blue-700" />
                    <span className="text-xs font-extrabold text-blue-950">
                      {droneSourceName || 'Choose Drone Video or Aerial Image'}
                    </span>
                    <span className="text-[10.5px] text-slate-500">
                      Automatically extracts 3D buildings, T2 branch roads, shops &amp; lodges
                    </span>
                  </>
                )}
                <input
                  type="file"
                  accept="video/*,image/*"
                  onChange={handleDroneFileChange}
                  className="hidden"
                />
              </label>
              {droneFrames.length > 0 && (
                <div className="mt-2 grid grid-cols-3 gap-1.5">
                  {droneFrames.map((src, idx) => (
                    <div
                      key={idx}
                      className="relative rounded-lg overflow-hidden border border-blue-200 bg-slate-900 aspect-video"
                    >
                      <img
                        src={src}
                        alt={`Drone frame ${idx + 1}`}
                        className="w-full h-full object-cover"
                      />
                      <span className="absolute bottom-0.5 right-1 text-[9px] font-black text-white bg-slate-900/75 px-1 rounded">
                        F{idx + 1}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="md:col-span-7 space-y-2.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">
                    Scan Title *
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={120}
                    value={droneTitle}
                    onChange={(e) => setDroneTitle(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">
                    Township / T2 Context Hint
                  </label>
                  <input
                    type="text"
                    maxLength={180}
                    value={droneAreaHint}
                    onChange={(e) => setDroneAreaHint(e.target.value)}
                    placeholder="e.g. Nakonde township branching off T2"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">Center Lat</label>
                  <input
                    type="number"
                    step="any"
                    value={droneLat}
                    onChange={(e) => setDroneLat(e.target.value)}
                    className="w-full px-2 py-1.5 rounded-xl border border-slate-200 font-mono text-xs text-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">Center Lng</label>
                  <input
                    type="number"
                    step="any"
                    value={droneLng}
                    onChange={(e) => setDroneLng(e.target.value)}
                    className="w-full px-2 py-1.5 rounded-xl border border-slate-200 font-mono text-xs text-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">
                    Width ({droneWidthM}m)
                  </label>
                  <input
                    type="range"
                    min={150}
                    max={3000}
                    step={50}
                    value={droneWidthM}
                    onChange={(e) => setDroneWidthM(Number(e.target.value))}
                    className="w-full accent-blue-700"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">
                    Height ({droneHeightM}m)
                  </label>
                  <input
                    type="range"
                    min={150}
                    max={3000}
                    step={50}
                    value={droneHeightM}
                    onChange={(e) => setDroneHeightM(Number(e.target.value))}
                    className="w-full accent-blue-700"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">
                    Drone Heading Rotation ({droneRotationDeg}°)
                  </label>
                  <input
                    type="range"
                    min={-180}
                    max={180}
                    step={5}
                    value={droneRotationDeg}
                    onChange={(e) => setDroneRotationDeg(Number(e.target.value))}
                    className="w-full accent-blue-700"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">
                    Aerial Blend Opacity ({Math.round(droneOpacity * 100)}%)
                  </label>
                  <input
                    type="range"
                    min={0.25}
                    max={1}
                    step={0.05}
                    value={droneOpacity}
                    onChange={(e) => setDroneOpacity(Number(e.target.value))}
                    className="w-full accent-blue-700"
                  />
                </div>
              </div>
            </div>
          </div>

          {lastDroneAnalysis && (
            <div className="text-[11px] text-blue-950 bg-blue-50 border border-blue-200 rounded-xl px-3 py-2">
              <strong>Last 3D Scan Summary:</strong> {lastDroneAnalysis.summary}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <span className="text-[11px] font-semibold text-blue-800 bg-blue-50 border border-blue-200 rounded-xl px-3 py-1.5">
              Live preview appears on the map below as soon as you choose a drone video or photo.
            </span>
            <button
              type="submit"
              disabled={analyzingDrone || extractingVideo || droneFrames.length === 0}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 disabled:opacity-55 text-white text-xs font-extrabold shadow-xs transition-colors"
            >
              {analyzingDrone ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Sparkles className="w-3.5 h-3.5" />
              )}
              <span>
                {analyzingDrone
                  ? 'Analyzing 3D Buildings & Roads…'
                  : 'Analyze Drone Footage & Auto-Embed 3D'}
              </span>
            </button>
          </div>
        </form>
      )}

      {activeTab === 'map_picture' && (
        <form onSubmit={handleEmbedMapPicture} className="space-y-3">
          <div className="flex flex-wrap gap-1.5">
            {NAKONDE_TOWNSHIP_PRESETS.map((preset) => (
              <button
                key={preset.label}
                type="button"
                onClick={() => {
                  setMapPicLat(preset.lat.toFixed(6));
                  setMapPicLng(preset.lng.toFixed(6));
                }}
                className="px-2.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-[11px] font-bold text-emerald-900 transition-colors"
              >
                Center on {preset.label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-start">
            <div className="md:col-span-5">
              <label className="block text-[11px] font-bold text-slate-600 mb-1">
                Upload Picture / Screenshot from Another Map *
              </label>
              <label className="flex flex-col items-center justify-center gap-1.5 p-3.5 rounded-xl border-2 border-dashed border-emerald-300 bg-emerald-50/50 hover:bg-emerald-50 cursor-pointer transition-colors text-center">
                <Camera className="w-5 h-5 text-emerald-700" />
                <span className="text-xs font-extrabold text-emerald-950">
                  {mapPicFileName || 'Choose Map Picture (PNG, JPG, WebP)'}
                </span>
                <span className="text-[10.5px] text-slate-500">
                  Overlays directly onto our map canvas with live alignment preview
                </span>
                <input
                  type="file"
                  accept="image/*"
                  onChange={handleMapPictureFileChange}
                  className="hidden"
                />
              </label>
              {mapPicDataUrl && (
                <div className="mt-2 rounded-xl overflow-hidden border border-emerald-200 max-h-32">
                  <img
                    src={mapPicDataUrl}
                    alt="Selected map picture preview"
                    className="w-full h-32 object-cover"
                  />
                </div>
              )}
            </div>

            <div className="md:col-span-7 space-y-2.5">
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  Embedded Map Picture Title *
                </label>
                <input
                  type="text"
                  required
                  maxLength={120}
                  value={mapPicTitle}
                  onChange={(e) => setMapPicTitle(e.target.value)}
                  placeholder="e.g. Nakonde Township High-Detail Reference Map"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">Center Lat</label>
                  <input
                    type="number"
                    step="any"
                    value={mapPicLat}
                    onChange={(e) => setMapPicLat(e.target.value)}
                    className="w-full px-2 py-1.5 rounded-xl border border-slate-200 font-mono text-xs text-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">Center Lng</label>
                  <input
                    type="number"
                    step="any"
                    value={mapPicLng}
                    onChange={(e) => setMapPicLng(e.target.value)}
                    className="w-full px-2 py-1.5 rounded-xl border border-slate-200 font-mono text-xs text-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">
                    Width ({mapPicWidthM}m)
                  </label>
                  <input
                    type="range"
                    min={100}
                    max={6000}
                    step={50}
                    value={mapPicWidthM}
                    onChange={(e) => setMapPicWidthM(Number(e.target.value))}
                    className="w-full accent-emerald-600"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">
                    Height ({mapPicHeightM}m)
                  </label>
                  <input
                    type="range"
                    min={100}
                    max={6000}
                    step={50}
                    value={mapPicHeightM}
                    onChange={(e) => setMapPicHeightM(Number(e.target.value))}
                    className="w-full accent-emerald-600"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">
                    Rotate ({mapPicRotationDeg}°)
                  </label>
                  <input
                    type="range"
                    min={-180}
                    max={180}
                    step={2}
                    value={mapPicRotationDeg}
                    onChange={(e) => setMapPicRotationDeg(Number(e.target.value))}
                    className="w-full accent-emerald-600"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">
                    Opacity ({Math.round(mapPicOpacity * 100)}%)
                  </label>
                  <input
                    type="range"
                    min={0.25}
                    max={1}
                    step={0.05}
                    value={mapPicOpacity}
                    onChange={(e) => setMapPicOpacity(Number(e.target.value))}
                    className="w-full accent-emerald-600"
                  />
                </div>
              </div>

              <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer pt-0.5">
                <input
                  type="checkbox"
                  checked={extractPlacesFromMapPic}
                  onChange={(e) => setExtractPlacesFromMapPic(e.target.checked)}
                  className="rounded border-slate-300 accent-emerald-600"
                />
                <span>
                  Automatically detect &amp; add hotels, shops, T2 roads &amp; community names shown in this map picture
                </span>
              </label>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <span className="text-[11px] font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-1.5">
              Tap directly on the live map below to move the embedded map picture center.
            </span>
            <button
              type="submit"
              disabled={savingMapPic || !mapPicDataUrl}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-55 text-white text-xs font-extrabold shadow-xs transition-colors"
            >
              {savingMapPic ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <ImagePlus className="w-3.5 h-3.5" />
              )}
              <span>{savingMapPic ? 'Embedding Map Picture…' : 'Embed Map Picture Permanently'}</span>
            </button>
          </div>
        </form>
      )}

      {activeTab === 'places' && (
        <form onSubmit={handleSavePlaceOrRegion} className="space-y-3">
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => {
                setPlaceKind('place');
                setPlaceCategory('Lodges');
                setPlaceZoom(16.8);
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-extrabold border transition-colors ${
                placeKind === 'place' && placeCategory === 'Lodges'
                  ? 'bg-teal-700 text-white border-teal-700'
                  : 'bg-teal-50 text-teal-900 border-teal-200 hover:bg-teal-100'
              }`}
            >
              <Building2 className="w-3.5 h-3.5" />
              <span>Hotel / Lodge</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setPlaceKind('place');
                setPlaceCategory('Market & Shops');
                setPlaceZoom(16.8);
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-extrabold border transition-colors ${
                placeKind === 'place' && placeCategory === 'Market & Shops'
                  ? 'bg-blue-700 text-white border-blue-700'
                  : 'bg-blue-50 text-blue-900 border-blue-200 hover:bg-blue-100'
              }`}
            >
              <Store className="w-3.5 h-3.5" />
              <span>Shop / Market</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setPlaceKind('place');
                setPlaceCategory('Worship & Dining');
                setPlaceZoom(16.8);
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-extrabold border transition-colors ${
                placeKind === 'place' && placeCategory === 'Worship & Dining'
                  ? 'bg-amber-700 text-white border-amber-700'
                  : 'bg-amber-50 text-amber-900 border-amber-200 hover:bg-amber-100'
              }`}
            >
              <UtensilsCrossed className="w-3.5 h-3.5" />
              <span>Restaurant</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setPlaceKind('region');
                setPlaceCategory('Community');
                setPlaceRadiusM(650);
                setPlaceZoom(15.2);
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-extrabold border transition-colors ${
                placeKind === 'region'
                  ? 'bg-violet-700 text-white border-violet-700'
                  : 'bg-violet-50 text-violet-900 border-violet-200 hover:bg-violet-100'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              <span>Name Community Region</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setPlaceKind('area');
                setPlaceCategory('Border & Gov');
                setPlaceRadiusM(400);
                setPlaceZoom(15.2);
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-extrabold border transition-colors ${
                placeKind === 'area'
                  ? 'bg-emerald-700 text-white border-emerald-700'
                  : 'bg-emerald-50 text-emerald-900 border-emerald-200 hover:bg-emerald-100'
              }`}
            >
              <MapPin className="w-3.5 h-3.5" />
              <span>Area of View (Zone)</span>
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-end">
            <div className="md:col-span-6 relative">
              <label className="block text-[11px] font-bold text-slate-600 mb-1">
                Search Any Place / Community (or Tap Directly on the Map Below)
              </label>
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={placeSearchQuery}
                  onChange={(e) => setPlaceSearchQuery(e.target.value)}
                  placeholder="Search e.g. Nakonde Lodge, Ntindi, Chiyanga, Katozi..."
                  className="w-full pl-9 pr-8 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-violet-500"
                />
                {placeSearchQuery && (
                  <button
                    type="button"
                    onClick={() => {
                      setPlaceSearchQuery('');
                      setPlaceSearchResults([]);
                    }}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
              {(searchingPlace || placeSearchResults.length > 0) && (
                <div className="absolute z-30 left-0 right-0 mt-1 bg-white border border-violet-200 rounded-xl shadow-lg max-h-52 overflow-y-auto divide-y divide-slate-100">
                  {searchingPlace && (
                    <div className="px-3 py-2 text-[11px] font-semibold text-violet-700">
                      Searching coordinates…
                    </div>
                  )}
                  {placeSearchResults.map((hit) => (
                    <button
                      key={hit.id}
                      type="button"
                      onClick={() => {
                        setPlaceLat(hit.lat.toFixed(6));
                        setPlaceLng(hit.lng.toFixed(6));
                        if (!placeName.trim()) setPlaceName(hit.name.slice(0, 100));
                        setPlaceSearchQuery('');
                        setPlaceSearchResults([]);
                      }}
                      className="w-full text-left px-3 py-2 hover:bg-violet-50 flex items-start gap-2"
                    >
                      <MapPin className="w-3.5 h-3.5 text-violet-600 mt-0.5 shrink-0" />
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-slate-900 truncate">{hit.name}</div>
                        <div className="text-[10px] text-slate-500 truncate">{hit.subtitle}</div>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div className="md:col-span-2">
              <label className="block text-[11px] font-bold text-slate-600 mb-1">Latitude</label>
              <input
                type="number"
                step="any"
                value={placeLat}
                onChange={(e) => setPlaceLat(e.target.value)}
                placeholder="-9.3425"
                className="w-full px-2.5 py-2 rounded-xl border border-slate-200 font-mono text-xs text-slate-900"
              />
            </div>
            <div className="md:col-span-2">
              <label className="block text-[11px] font-bold text-slate-600 mb-1">Longitude</label>
              <input
                type="number"
                step="any"
                value={placeLng}
                onChange={(e) => setPlaceLng(e.target.value)}
                placeholder="32.7685"
                className="w-full px-2.5 py-2 rounded-xl border border-slate-200 font-mono text-xs text-slate-900"
              />
            </div>
            <div className="md:col-span-2">
              <button
                type="button"
                onClick={() => {
                  setPlaceLat(mapFocusCenter.lat.toFixed(6));
                  setPlaceLng(mapFocusCenter.lng.toFixed(6));
                }}
                className="w-full px-2.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold transition-colors"
              >
                Use Map Center
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5">
            <div className="md:col-span-4">
              <label className="block text-[11px] font-bold text-slate-600 mb-1">
                {placeKind === 'region'
                  ? 'Community Region Name *'
                  : placeKind === 'area'
                    ? 'Area / Zone Name *'
                    : 'Hotel, Shop, Lodge or Place Name *'}
              </label>
              <input
                type="text"
                required
                maxLength={100}
                value={placeName}
                onChange={(e) => setPlaceName(e.target.value)}
                placeholder={
                  placeKind === 'region'
                    ? 'e.g. Ntindi Community, Chiyanga Compound, Katozi'
                    : placeCategory === 'Lodges'
                      ? 'e.g. Nakonde Plaza Hotel, Border View Lodge'
                      : 'e.g. T2 Corner Supermarket, Mama Rosa Restaurant'
                }
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-violet-500"
              />
            </div>
            <div className="md:col-span-3">
              <label className="block text-[11px] font-bold text-slate-600 mb-1">Category</label>
              <select
                value={placeCategory}
                onChange={(e) => setPlaceCategory(e.target.value as NakondeCategory)}
                className="w-full px-2.5 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-900 bg-white focus:outline-none focus:ring-2 focus:ring-violet-500"
              >
                {PLACE_CATEGORY_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
            <div className={placeKind === 'place' ? 'md:col-span-5' : 'md:col-span-3'}>
              <label className="block text-[11px] font-bold text-slate-600 mb-1">
                Details / Note (optional)
              </label>
              <input
                type="text"
                maxLength={240}
                value={placeDescription}
                onChange={(e) => setPlaceDescription(e.target.value)}
                placeholder={
                  placeKind === 'region'
                    ? 'e.g. Residential township branching off T2'
                    : 'e.g. Rooms, parking & 24/7 reception'
                }
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-violet-500"
              />
            </div>
            {(placeKind === 'area' || placeKind === 'region') && (
              <div className="md:col-span-2">
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  Zone Radius ({placeRadiusM >= 1000 ? `${(placeRadiusM / 1000).toFixed(1)} km` : `${placeRadiusM} m`})
                </label>
                <select
                  value={placeRadiusM}
                  onChange={(e) => setPlaceRadiusM(Number(e.target.value))}
                  className="w-full px-2.5 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-900 bg-white"
                >
                  <option value={200}>200 m (Block)</option>
                  <option value={400}>400 m (Compound)</option>
                  <option value={650}>650 m (Community)</option>
                  <option value={1200}>1.2 km (Township)</option>
                  <option value={2500}>2.5 km (District Ward)</option>
                  <option value={5000}>5.0 km (Wide Region)</option>
                </select>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <span className="text-[11px] font-semibold text-violet-800 bg-violet-50 border border-violet-200 rounded-xl px-3 py-1.5">
              Tip: Tap directly on the map below to drop the pin or community region center.
            </span>
            <button
              type="submit"
              disabled={savingPlace}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-violet-700 hover:bg-violet-800 disabled:opacity-55 text-white text-xs font-extrabold shadow-xs transition-colors"
            >
              <MapPin className="w-3.5 h-3.5" />
              <span>
                {savingPlace
                  ? 'Saving to Live Map…'
                  : placeKind === 'region'
                    ? 'Save Community Region on Map'
                    : placeKind === 'area'
                      ? 'Embed Area & Relocate Map'
                      : 'Add Location & Relocate Map'}
              </span>
            </button>
          </div>
        </form>
      )}
    </div>
  );
}

export function AdminMapOverlaysList({
  onFocusOverlay,
  onOpenStudioTab,
  onActionMessage,
}: {
  onFocusOverlay: (lat: number, lng: number, label: string, enable3D: boolean) => void;
  onOpenStudioTab: (tab: AdminMapStudioTab) => void;
  onActionMessage: (msg: string) => void;
}) {
  const [overlays, setOverlays] = useState<MapOverlayRecord[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    const q = query(collection(db, 'map_overlays'), limit(40));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list: MapOverlayRecord[] = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<MapOverlayRecord, 'id'>),
        }));
        setOverlays(list);
      },
      () => {
        // ignore transient listener errors
      }
    );
    return () => unsub();
  }, []);

  const handleToggleStatus = async (ov: MapOverlayRecord) => {
    setBusyId(ov.id);
    const nextStatus = ov.status === 'active' ? 'hidden' : 'active';
    try {
      await updateDoc(doc(db, 'map_overlays', ov.id), {
        status: nextStatus,
        updatedAt: serverTimestamp(),
      });
      onActionMessage(
        nextStatus === 'active'
          ? `Enabled "${ov.title}" on all live maps.`
          : `Hid "${ov.title}" from live maps.`
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `map_overlays/${ov.id}`);
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (ov: MapOverlayRecord) => {
    setBusyId(ov.id);
    try {
      await deleteDoc(doc(db, 'map_overlays', ov.id));
      onActionMessage(`Permanently deleted "${ov.title}" from the map.`);
    } catch (err) {
      onActionMessage(formatDeleteErrorMessage(err, `map overlay "${ov.title}"`));
      console.error('Delete map overlay failed:', err);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="bg-white border border-blue-100 rounded-2xl p-3.5 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="text-xs font-extrabold uppercase tracking-wider text-blue-900">
            Embedded Drone 3D Scans &amp; Map Pictures ({overlays.length})
          </div>
          <p className="text-[11px] text-slate-500">
            Active scans render live 3D buildings, T2 branching roads, and aerial/map overlays for all customers, drivers, and admins.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => onOpenStudioTab('drone')}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-blue-50 hover:bg-blue-100 border border-blue-200 text-xs font-extrabold text-blue-800"
          >
            <Film className="w-3.5 h-3.5" />
            <span>Upload Drone Footage</span>
          </button>
          <button
            type="button"
            onClick={() => onOpenStudioTab('map_picture')}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-xs font-extrabold text-emerald-800"
          >
            <ImagePlus className="w-3.5 h-3.5" />
            <span>Embed Map Picture</span>
          </button>
        </div>
      </div>

      {overlays.length === 0 ? (
        <div className="text-xs text-slate-500 bg-slate-50 border border-dashed border-slate-200 rounded-xl px-3 py-3">
          No drone footage or external map pictures embedded yet. Click <strong>Upload Drone Footage</strong> to auto-build 3D township structures &amp; T2 branching roads, or <strong>Embed Map Picture</strong> to align a reference map directly onto ours.
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {overlays.map((ov) => {
            const bldgCount = parseOverlayBuildings(ov.buildingsJson).length;
            const roadCount = parseOverlayRoads(ov.roadsJson).length;
            const isDrone = ov.overlayType === 'drone_3d';
            return (
              <div
                key={ov.id}
                className={`rounded-xl border p-2.5 flex items-start gap-2.5 ${
                  ov.status === 'active'
                    ? isDrone
                      ? 'border-blue-200 bg-blue-50/40'
                      : 'border-emerald-200 bg-emerald-50/40'
                    : 'border-slate-200 bg-slate-50 opacity-70'
                }`}
              >
                <img
                  src={ov.imageDataUrl}
                  alt={ov.title}
                  className="w-16 h-14 rounded-lg object-cover border border-slate-200 shrink-0 bg-slate-900"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1 flex-wrap">
                    <span
                      className={`text-[9.5px] font-extrabold uppercase px-1.5 py-0.5 rounded-md ${
                        isDrone
                          ? 'bg-blue-700 text-white'
                          : 'bg-emerald-600 text-white'
                      }`}
                    >
                      {isDrone ? 'Drone 3D' : 'Map Picture'}
                    </span>
                    <span className="text-[10px] font-bold text-slate-500">
                      {Math.round(ov.widthMeters)}m × {Math.round(ov.heightMeters)}m
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      onFocusOverlay(ov.centerLat, ov.centerLng, ov.title, isDrone || bldgCount > 0)
                    }
                    className="block text-left text-xs font-extrabold text-blue-950 hover:text-blue-700 truncate w-full mt-1"
                  >
                    {ov.title}
                  </button>
                  <div className="text-[10.5px] text-slate-600 mt-0.5">
                    {bldgCount} 3D bldgs · {roadCount} roads · {ov.detectedPlacesCount || 0} places
                  </div>
                </div>
                <div className="flex flex-col gap-1 shrink-0">
                  <button
                    type="button"
                    disabled={busyId === ov.id}
                    onClick={() => handleToggleStatus(ov)}
                    title={ov.status === 'active' ? 'Hide from map' : 'Show on map'}
                    className="p-1.5 rounded-lg text-slate-600 hover:bg-white disabled:opacity-50"
                  >
                    {ov.status === 'active' ? (
                      <Eye className="w-3.5 h-3.5 text-emerald-700" />
                    ) : (
                      <EyeOff className="w-3.5 h-3.5 text-slate-400" />
                    )}
                  </button>
                  <button
                    type="button"
                    disabled={busyId === ov.id}
                    onClick={() => handleDelete(ov)}
                    title="Delete permanently"
                    className="p-1.5 rounded-lg text-red-600 hover:bg-red-50 disabled:opacity-50"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
