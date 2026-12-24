import { useCallback, useMemo, useState } from 'react';
import {
  Building2,
  Check,
  Crosshair,
  Hotel,
  Layers,
  MapPin,
  MousePointerClick,
  Plus,
  RotateCcw,
  Route,
  Save,
  Search,
  Store,
  TrainFront,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import {
  buildRotatedRectPolygon,
  defaultMinZoomForRoadKind,
  deleteMapFeatureOverride,
  saveMapFeatureOverride,
  useResolvedMapCartography,
  type EditableMapBuilding,
  type ResolvedMapCartography,
} from '../hooks/useMapCartography';
import {
  INTERNATIONAL_BORDER_LINE,
  MAP_BUILDING_FOOTPRINTS,
  MAP_RAILWAYS,
  MAP_ROADS,
  type MapPolylineFeature,
} from '../utils/nakondeCartography';
import { deleteDoc, doc } from 'firebase/firestore';
import { db } from '../firebase';
import { formatDeleteErrorMessage } from '../utils/firestoreDelete';
import { NAKONDE_PLACES } from '../data/nakondePlaces';
import type {
  EditableBuildingKind,
  EditableRoadKind,
  LatLngLiteral,
  LocationRequestRecord,
  NakondePlace,
} from '../types';
import type { MapEditorCanvasState } from './IndependentNakondeCanvas';
import type { AdminMapEditorInteractions } from './NakondeMap';

export type AdminEditorTab = 'roads' | 'places' | 'buildings' | 'edits';

interface DraftPolylineState {
  id: string;
  isNew: boolean;
  isBuiltIn: boolean;
  featureType: 'road' | 'railway' | 'border';
  roadKind: EditableRoadKind;
  name: string;
  shield: string;
  points: [number, number][];
}

interface DraftPlaceState {
  id: string;
  isNew: boolean;
  isBuiltIn: boolean;
  name: string;
  category: NakondePlace['category'];
  description: string;
  lat: number;
  lng: number;
}

interface DraftBuildingState {
  id: string;
  isNew: boolean;
  isBuiltIn: boolean;
  name: string;
  buildingKind: EditableBuildingKind;
  lat: number;
  lng: number;
  widthMeters: number;
  heightMeters: number;
  rotationDeg: number;
}

const PLACE_CATEGORIES: NakondePlace['category'][] = [
  'Border & Gov',
  'Transport',
  'Market & Shops',
  'Lodges',
  'Worship & Dining',
  'Health & Safety',
  'Banking & Telecom',
  'Schools',
  'Fuel',
  'Community',
];

const ROAD_KIND_OPTIONS: Array<{ value: EditableRoadKind; label: string }> = [
  { value: 'highway', label: 'Big Road · Highway (e.g. T2 / T1)' },
  { value: 'arterial', label: 'Big Road · Main Arterial' },
  { value: 'collector', label: 'Medium Road · Collector' },
  { value: 'local', label: 'Small Road · Local Street' },
  { value: 'track', label: 'Small Road · Feeder / Track' },
  { value: 'railway', label: 'TAZARA Railway Line' },
  { value: 'border', label: 'International Border Line' },
];

const BUILDING_KIND_OPTIONS: Array<{ value: EditableBuildingKind; label: string }> = [
  { value: 'hotel', label: 'Hotel' },
  { value: 'lodge', label: 'Lodge / Guest House' },
  { value: 'shop', label: 'Shop / Market / Retail' },
  { value: 'restaurant', label: 'Restaurant / Cafe' },
  { value: 'commercial', label: 'Commercial / Bank / Office' },
  { value: 'civic', label: 'Civic / Station / Border / School' },
  { value: 'residential', label: 'Residential Block' },
];

const BUILTIN_ROAD_IDS = new Set(MAP_ROADS.map((r) => r.id));
const BUILTIN_RAIL_IDS = new Set(MAP_RAILWAYS.map((r) => r.id));
const BUILTIN_PLACE_IDS = new Set(NAKONDE_PLACES.map((p) => p.id));
const BUILTIN_BUILDING_IDS = new Set(MAP_BUILDING_FOOTPRINTS.map((b) => b.id));

export interface AdminMapEditorController {
  isOpen: boolean;
  setIsOpen: (open: boolean) => void;
  activeTab: AdminEditorTab;
  setActiveTab: (tab: AdminEditorTab) => void;
  tapAction: 'select' | 'place';
  setTapAction: (action: 'select' | 'place') => void;
  cartography: ResolvedMapCartography;
  draftPolyline: DraftPolylineState | null;
  setDraftPolyline: React.Dispatch<React.SetStateAction<DraftPolylineState | null>>;
  selectedVertexIndex: number | null;
  setSelectedVertexIndex: React.Dispatch<React.SetStateAction<number | null>>;
  draftPlace: DraftPlaceState | null;
  setDraftPlace: React.Dispatch<React.SetStateAction<DraftPlaceState | null>>;
  draftBuilding: DraftBuildingState | null;
  setDraftBuilding: React.Dispatch<React.SetStateAction<DraftBuildingState | null>>;
  saving: boolean;
  statusMsg: string | null;
  errorMsg: string | null;
  selectPolylineById: (featureType: 'road' | 'railway' | 'border', id: string) => void;
  selectPlace: (place: NakondePlace) => void;
  selectBuilding: (building: EditableMapBuilding) => void;
  startNewRoad: (preset: 'big' | 'small' | 'railway') => void;
  startNewPlace: () => void;
  openPlaceFromLocationRequest: (req: LocationRequestRecord) => void;
  pendingLocationRequestId: string | null;
  startNewBuilding: (kind: EditableBuildingKind) => void;
  saveCurrentDraft: () => Promise<void>;
  removeCurrentFeature: () => Promise<void>;
  resetCurrentFeature: () => Promise<void>;
  revertOverrideById: (targetId: string, label: string) => Promise<void>;
  clearDrafts: () => void;
  mapInteractions: AdminMapEditorInteractions | null;
}

export function useAdminMapEditorController(options: {
  adminEmail: string;
  mapCenter: LatLngLiteral;
  onFocusPoint: (lat: number, lng: number, label: string, zoom?: number) => void;
  onNotify?: (msg: string) => void;
}): AdminMapEditorController {
  const { adminEmail, mapCenter, onFocusPoint, onNotify } = options;
  const cartography = useResolvedMapCartography();

  const [isOpen, setIsOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<AdminEditorTab>('roads');
  const [tapAction, setTapAction] = useState<'select' | 'place'>('select');
  const [draftPolyline, setDraftPolyline] = useState<DraftPolylineState | null>(null);
  const [selectedVertexIndex, setSelectedVertexIndex] = useState<number | null>(null);
  const [draftPlace, setDraftPlace] = useState<DraftPlaceState | null>(null);
  const [draftBuilding, setDraftBuilding] = useState<DraftBuildingState | null>(null);
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [pendingLocationRequestId, setPendingLocationRequestId] = useState<string | null>(null);

  const clearDrafts = useCallback(() => {
    setDraftPolyline(null);
    setSelectedVertexIndex(null);
    setDraftPlace(null);
    setDraftBuilding(null);
    setPendingLocationRequestId(null);
    setTapAction('select');
    setErrorMsg(null);
  }, []);

  const switchTab = useCallback((tab: AdminEditorTab) => {
    setActiveTab(tab);
    setDraftPolyline(null);
    setSelectedVertexIndex(null);
    setDraftPlace(null);
    setDraftBuilding(null);
    setTapAction('select');
    setErrorMsg(null);
    setStatusMsg(null);
  }, []);

  const selectPolylineById = useCallback(
    (featureType: 'road' | 'railway' | 'border', id: string) => {
      setErrorMsg(null);
      setStatusMsg(null);
      setDraftPlace(null);
      setDraftBuilding(null);
      setActiveTab('roads');

      let found: MapPolylineFeature | null = null;
      if (featureType === 'border') {
        found = cartography.borderLine ?? INTERNATIONAL_BORDER_LINE;
      } else if (featureType === 'railway') {
        found = cartography.railways.find((r) => r.id === id) ?? null;
      } else {
        found = cartography.roads.find((r) => r.id === id) ?? null;
      }
      if (!found) return;

      const isBuiltIn =
        featureType === 'border'
          ? id === INTERNATIONAL_BORDER_LINE.id
          : featureType === 'railway'
            ? BUILTIN_RAIL_IDS.has(id)
            : BUILTIN_ROAD_IDS.has(id);

      setDraftPolyline({
        id: found.id,
        isNew: false,
        isBuiltIn,
        featureType,
        roadKind: (found.kind === 'stream' ? 'local' : found.kind) as EditableRoadKind,
        name: found.name || '',
        shield: found.shield || '',
        points: found.points.map(([lat, lng]) => [lat, lng]),
      });
      setSelectedVertexIndex(0);
      setTapAction('select');

      const mid = found.points[Math.floor(found.points.length / 2)];
      if (mid) {
        onFocusPoint(mid[0], mid[1], found.name || found.id, 14.8);
      }
    },
    [cartography.borderLine, cartography.railways, cartography.roads, onFocusPoint]
  );

  const selectPlace = useCallback(
    (place: NakondePlace) => {
      setErrorMsg(null);
      setStatusMsg(null);
      setDraftPolyline(null);
      setSelectedVertexIndex(null);
      setDraftBuilding(null);
      setActiveTab('places');
      setDraftPlace({
        id: place.id,
        isNew: false,
        isBuiltIn: BUILTIN_PLACE_IDS.has(place.id),
        name: place.name,
        category: place.category,
        description: place.description || '',
        lat: place.lat,
        lng: place.lng,
      });
      setTapAction('place');
      onFocusPoint(place.lat, place.lng, place.name, 15.6);
    },
    [onFocusPoint]
  );

  const selectBuilding = useCallback(
    (building: EditableMapBuilding) => {
      setErrorMsg(null);
      setStatusMsg(null);
      setDraftPolyline(null);
      setSelectedVertexIndex(null);
      setDraftPlace(null);
      setActiveTab('buildings');
      setDraftBuilding({
        id: building.id,
        isNew: false,
        isBuiltIn: BUILTIN_BUILDING_IDS.has(building.id),
        name: building.name,
        buildingKind: building.buildingKind,
        lat: building.lat,
        lng: building.lng,
        widthMeters: building.widthMeters,
        heightMeters: building.heightMeters,
        rotationDeg: building.rotationDeg,
      });
      setTapAction('place');
      onFocusPoint(building.lat, building.lng, building.name, 16.2);
    },
    [onFocusPoint]
  );

  const startNewRoad = useCallback((preset: 'big' | 'small' | 'railway') => {
    setErrorMsg(null);
    setStatusMsg(null);
    setDraftPlace(null);
    setDraftBuilding(null);
    setActiveTab('roads');
    const nowId =
      preset === 'railway'
        ? `rail-${Date.now()}`
        : preset === 'big'
          ? `road-big-${Date.now()}`
          : `road-small-${Date.now()}`;
    setDraftPolyline({
      id: nowId,
      isNew: true,
      isBuiltIn: false,
      featureType: preset === 'railway' ? 'railway' : 'road',
      roadKind: preset === 'railway' ? 'railway' : preset === 'big' ? 'highway' : 'local',
      name:
        preset === 'railway'
          ? 'New TAZARA Rail Segment'
          : preset === 'big'
            ? 'New Main Road'
            : 'New Small Street',
      shield: '',
      points: [],
    });
    setSelectedVertexIndex(null);
    setTapAction('place');
  }, []);

  const startNewPlace = useCallback(() => {
    setErrorMsg(null);
    setStatusMsg(null);
    setDraftPolyline(null);
    setSelectedVertexIndex(null);
    setDraftBuilding(null);
    setPendingLocationRequestId(null);
    setActiveTab('places');
    setDraftPlace({
      id: `place-${Date.now()}`,
      isNew: true,
      isBuiltIn: false,
      name: '',
      category: 'Community',
      description: '',
      lat: Number(mapCenter.lat.toFixed(6)),
      lng: Number(mapCenter.lng.toFixed(6)),
    });
    setTapAction('place');
  }, [mapCenter.lat, mapCenter.lng]);

  const openPlaceFromLocationRequest = useCallback(
    (req: LocationRequestRecord) => {
      const targetLat = Number((req.suggestedLat ?? mapCenter.lat).toFixed(6));
      const targetLng = Number((req.suggestedLng ?? mapCenter.lng).toFixed(6));
      setErrorMsg(null);
      setStatusMsg(
        `Tap the exact spot on the map for "${req.queryText}" (requested by ${req.requestedByName}), then click Save Place Live.`
      );
      setDraftPolyline(null);
      setSelectedVertexIndex(null);
      setDraftBuilding(null);
      setPendingLocationRequestId(req.id);
      setIsOpen(true);
      setActiveTab('places');
      setDraftPlace({
        id: `place-${Date.now()}`,
        isNew: true,
        isBuiltIn: false,
        name: req.queryText.slice(0, 110),
        category: 'Community',
        description: `Requested by ${req.requestedByRole} (${req.requestedByName})`,
        lat: targetLat,
        lng: targetLng,
      });
      setTapAction('place');
      onFocusPoint(targetLat, targetLng, req.queryText, 15.8);
    },
    [mapCenter.lat, mapCenter.lng, onFocusPoint]
  );

  const startNewBuilding = useCallback(
    (kind: EditableBuildingKind) => {
      setErrorMsg(null);
      setStatusMsg(null);
      setDraftPolyline(null);
      setSelectedVertexIndex(null);
      setDraftPlace(null);
      setActiveTab('buildings');
      const defaults: Record<EditableBuildingKind, { name: string; w: number; h: number }> = {
        hotel: { name: 'New Nakonde Hotel', w: 68, h: 44 },
        lodge: { name: 'New Guest Lodge', w: 52, h: 36 },
        shop: { name: 'New Shop Block', w: 46, h: 30 },
        restaurant: { name: 'New Restaurant', w: 38, h: 28 },
        commercial: { name: 'New Commercial Building', w: 58, h: 36 },
        civic: { name: 'New Civic Building', w: 64, h: 40 },
        residential: { name: 'Residential Plot', w: 34, h: 24 },
      };
      const def = defaults[kind];
      setDraftBuilding({
        id: `bld-${kind}-${Date.now()}`,
        isNew: true,
        isBuiltIn: false,
        name: def.name,
        buildingKind: kind,
        lat: Number(mapCenter.lat.toFixed(6)),
        lng: Number(mapCenter.lng.toFixed(6)),
        widthMeters: def.w,
        heightMeters: def.h,
        rotationDeg: 0,
      });
      setTapAction('place');
      onFocusPoint(mapCenter.lat, mapCenter.lng, def.name, 16.0);
    },
    [mapCenter.lat, mapCenter.lng, onFocusPoint]
  );

  const handleMapTap = useCallback(
    (coords: LatLngLiteral) => {
      const lat = Number(coords.lat.toFixed(6));
      const lng = Number(coords.lng.toFixed(6));
      if (activeTab === 'roads' && draftPolyline) {
        setDraftPolyline((prev) => {
          if (!prev) return prev;
          const nextPts: [number, number][] = [...prev.points, [lat, lng]];
          setSelectedVertexIndex(nextPts.length - 1);
          return { ...prev, points: nextPts };
        });
      } else if (activeTab === 'places' && draftPlace) {
        setDraftPlace((prev) => (prev ? { ...prev, lat, lng } : prev));
      } else if (activeTab === 'buildings' && draftBuilding) {
        setDraftBuilding((prev) => (prev ? { ...prev, lat, lng } : prev));
      }
    },
    [activeTab, draftPolyline, draftPlace, draftBuilding]
  );

  const handleDragVertex = useCallback((index: number, coords: LatLngLiteral) => {
    setDraftPolyline((prev) => {
      if (!prev || index < 0 || index >= prev.points.length) return prev;
      const next = [...prev.points];
      next[index] = [Number(coords.lat.toFixed(6)), Number(coords.lng.toFixed(6))];
      return { ...prev, points: next };
    });
    setSelectedVertexIndex(index);
  }, []);

  const handleDragDraftPlace = useCallback((coords: LatLngLiteral) => {
    setDraftPlace((prev) =>
      prev
        ? { ...prev, lat: Number(coords.lat.toFixed(6)), lng: Number(coords.lng.toFixed(6)) }
        : prev
    );
  }, []);

  const handleDragDraftBuilding = useCallback((coords: LatLngLiteral) => {
    setDraftBuilding((prev) =>
      prev
        ? { ...prev, lat: Number(coords.lat.toFixed(6)), lng: Number(coords.lng.toFixed(6)) }
        : prev
    );
  }, []);

  const saveCurrentDraft = useCallback(async () => {
    setErrorMsg(null);
    setStatusMsg(null);
    setSaving(true);
    try {
      if (activeTab === 'roads' && draftPolyline) {
        if (draftPolyline.points.length < 2) {
          setErrorMsg('Add at least 2 points on the map before saving this road or railway.');
          return;
        }
        const effectiveType: 'road' | 'railway' | 'border' =
          draftPolyline.roadKind === 'railway'
            ? 'railway'
            : draftPolyline.roadKind === 'border'
              ? 'border'
              : 'road';
        await saveMapFeatureOverride({
          targetId: draftPolyline.id,
          featureType: effectiveType,
          action: 'upsert',
          name: draftPolyline.name.trim() || 'Edited Corridor',
          shield: draftPolyline.shield.trim(),
          roadKind: draftPolyline.roadKind,
          lat: draftPolyline.points[0][0],
          lng: draftPolyline.points[0][1],
          minZoom: defaultMinZoomForRoadKind(draftPolyline.roadKind),
          points: draftPolyline.points,
          updatedBy: adminEmail,
        });
        const msg = `Saved "${draftPolyline.name.trim() || draftPolyline.id}" live to all maps.`;
        setStatusMsg(msg);
        onNotify?.(msg);
        setDraftPolyline((prev) => (prev ? { ...prev, isNew: false } : null));
        return;
      }

      if (activeTab === 'places' && draftPlace) {
        if (draftPlace.name.trim().length < 2) {
          setErrorMsg('Enter a place name (at least 2 characters).');
          return;
        }
        await saveMapFeatureOverride({
          targetId: draftPlace.id,
          featureType: 'place',
          action: 'upsert',
          name: draftPlace.name.trim(),
          category: draftPlace.category,
          description: draftPlace.description.trim() || `${draftPlace.category} in Nakonde`,
          lat: draftPlace.lat,
          lng: draftPlace.lng,
          minZoom: 12.5,
          updatedBy: adminEmail,
        });
        if (pendingLocationRequestId) {
          await deleteDoc(doc(db, 'location_requests', pendingLocationRequestId)).catch(() => {
            // Non-fatal if request was already deleted
          });
          setPendingLocationRequestId(null);
        }
        const msg = `Saved place "${draftPlace.name.trim()}" live to all Customer, Driver, and Admin maps.`;
        setStatusMsg(msg);
        onNotify?.(msg);
        setDraftPlace((prev) => (prev ? { ...prev, isNew: false } : null));
        return;
      }

      if (activeTab === 'buildings' && draftBuilding) {
        if (draftBuilding.name.trim().length < 2) {
          setErrorMsg('Enter a building name (e.g. Hotel or Shop name).');
          return;
        }
        const poly = buildRotatedRectPolygon(
          draftBuilding.lat,
          draftBuilding.lng,
          draftBuilding.widthMeters,
          draftBuilding.heightMeters,
          draftBuilding.rotationDeg
        );
        await saveMapFeatureOverride({
          targetId: draftBuilding.id,
          featureType: 'building',
          action: 'upsert',
          name: draftBuilding.name.trim(),
          buildingKind: draftBuilding.buildingKind,
          lat: draftBuilding.lat,
          lng: draftBuilding.lng,
          widthMeters: draftBuilding.widthMeters,
          heightMeters: draftBuilding.heightMeters,
          rotationDeg: draftBuilding.rotationDeg,
          minZoom: 13.6,
          points: poly,
          updatedBy: adminEmail,
        });
        const msg = `Saved building "${draftBuilding.name.trim()}" live on the map.`;
        setStatusMsg(msg);
        onNotify?.(msg);
        setDraftBuilding((prev) => (prev ? { ...prev, isNew: false } : null));
      }
    } catch {
      setErrorMsg('Could not save map edit. Please check your Admin login and try again.');
    } finally {
      setSaving(false);
    }
  }, [activeTab, adminEmail, draftBuilding, draftPlace, draftPolyline, onNotify]);

  const removeCurrentFeature = useCallback(async () => {
    setErrorMsg(null);
    setStatusMsg(null);
    setSaving(true);
    try {
      if (activeTab === 'roads' && draftPolyline) {
        if (draftPolyline.isNew) {
          clearDrafts();
          return;
        }
        if (draftPolyline.isBuiltIn) {
          await saveMapFeatureOverride({
            targetId: draftPolyline.id,
            featureType: draftPolyline.featureType,
            action: 'delete',
            name: draftPolyline.name || draftPolyline.id,
            roadKind: draftPolyline.roadKind,
            lat: draftPolyline.points[0]?.[0] ?? -9.3365,
            lng: draftPolyline.points[0]?.[1] ?? 32.7702,
            minZoom: 12,
            updatedBy: adminEmail,
          });
        } else {
          await deleteMapFeatureOverride(draftPolyline.id);
        }
        const msg = `Removed "${draftPolyline.name || draftPolyline.id}" from all live maps.`;
        setStatusMsg(msg);
        onNotify?.(msg);
        clearDrafts();
        return;
      }

      if (activeTab === 'places' && draftPlace) {
        if (draftPlace.isNew) {
          clearDrafts();
          return;
        }
        if (draftPlace.id.startsWith('custom-')) {
          const customPlaceId = draftPlace.id.slice('custom-'.length);
          if (customPlaceId) {
            await deleteDoc(doc(db, 'custom_places', customPlaceId));
          }
          // Also remove any map_features override doc for this custom place so it never reappears
          await deleteMapFeatureOverride(draftPlace.id).catch(() => {});
        } else if (draftPlace.isBuiltIn) {
          await saveMapFeatureOverride({
            targetId: draftPlace.id,
            featureType: 'place',
            action: 'delete',
            name: draftPlace.name || draftPlace.id,
            category: draftPlace.category,
            lat: draftPlace.lat,
            lng: draftPlace.lng,
            minZoom: 13,
            updatedBy: adminEmail,
          });
        } else {
          await deleteMapFeatureOverride(draftPlace.id);
        }
        const msg = `Permanently removed place "${draftPlace.name}" from all live maps.`;
        setStatusMsg(msg);
        onNotify?.(msg);
        clearDrafts();
        return;
      }

      if (activeTab === 'buildings' && draftBuilding) {
        if (draftBuilding.isNew) {
          clearDrafts();
          return;
        }
        if (draftBuilding.isBuiltIn) {
          await saveMapFeatureOverride({
            targetId: draftBuilding.id,
            featureType: 'building',
            action: 'delete',
            name: draftBuilding.name || draftBuilding.id,
            buildingKind: draftBuilding.buildingKind,
            lat: draftBuilding.lat,
            lng: draftBuilding.lng,
            widthMeters: draftBuilding.widthMeters,
            heightMeters: draftBuilding.heightMeters,
            rotationDeg: draftBuilding.rotationDeg,
            minZoom: 14,
            updatedBy: adminEmail,
          });
        } else {
          await deleteMapFeatureOverride(draftBuilding.id);
        }
        const msg = `Removed building "${draftBuilding.name}" from all live maps.`;
        setStatusMsg(msg);
        onNotify?.(msg);
        clearDrafts();
      }
    } catch (err) {
      setErrorMsg(formatDeleteErrorMessage(err, 'this map feature'));
    } finally {
      setSaving(false);
    }
  }, [activeTab, adminEmail, clearDrafts, draftBuilding, draftPlace, draftPolyline, onNotify]);

  const resetCurrentFeature = useCallback(async () => {
    setErrorMsg(null);
    setStatusMsg(null);
    setSaving(true);
    try {
      const targetId =
        activeTab === 'roads'
          ? draftPolyline?.id
          : activeTab === 'places'
            ? draftPlace?.id
            : draftBuilding?.id;
      if (!targetId) return;
      await deleteMapFeatureOverride(targetId);
      const msg = `Restored "${targetId}" to its default map geometry.`;
      setStatusMsg(msg);
      onNotify?.(msg);
      clearDrafts();
    } catch {
      setErrorMsg('Could not restore default feature.');
    } finally {
      setSaving(false);
    }
  }, [activeTab, clearDrafts, draftBuilding?.id, draftPlace?.id, draftPolyline?.id, onNotify]);

  const revertOverrideById = useCallback(
    async (targetId: string, label: string) => {
      setSaving(true);
      setErrorMsg(null);
      try {
        await deleteMapFeatureOverride(targetId);
        const msg = `Reverted "${label}" successfully.`;
        setStatusMsg(msg);
        onNotify?.(msg);
      } catch {
        setErrorMsg('Could not revert saved edit.');
      } finally {
        setSaving(false);
      }
    },
    [onNotify]
  );

  const canvasState: MapEditorCanvasState = useMemo(() => {
    const draftBldPoly = draftBuilding
      ? buildRotatedRectPolygon(
          draftBuilding.lat,
          draftBuilding.lng,
          draftBuilding.widthMeters,
          draftBuilding.heightMeters,
          draftBuilding.rotationDeg
        )
      : null;

    return {
      active: isOpen,
      mode: activeTab,
      selectedFeatureId: draftPolyline?.id ?? draftPlace?.id ?? draftBuilding?.id ?? null,
      selectedVertexIndex,
      draftPolyline: draftPolyline
        ? {
            id: draftPolyline.id,
            featureType: draftPolyline.featureType,
            roadKind: draftPolyline.roadKind,
            name: draftPolyline.name,
            shield: draftPolyline.shield,
            points: draftPolyline.points,
          }
        : null,
      draftPlace: draftPlace
        ? {
            id: draftPlace.id,
            name: draftPlace.name || 'New Place',
            category: draftPlace.category,
            lat: draftPlace.lat,
            lng: draftPlace.lng,
          }
        : null,
      draftBuilding:
        draftBuilding && draftBldPoly
          ? {
              id: draftBuilding.id,
              name: draftBuilding.name,
              buildingKind: draftBuilding.buildingKind,
              lat: draftBuilding.lat,
              lng: draftBuilding.lng,
              widthMeters: draftBuilding.widthMeters,
              heightMeters: draftBuilding.heightMeters,
              rotationDeg: draftBuilding.rotationDeg,
              points: draftBldPoly,
            }
          : null,
    };
  }, [isOpen, activeTab, draftPolyline, draftPlace, draftBuilding, selectedVertexIndex]);

  const mapInteractions: AdminMapEditorInteractions | null = useMemo(() => {
    if (!isOpen) return null;
    return {
      state: canvasState,
      tapAction,
      onMapTap: handleMapTap,
      onSelectPolyline: selectPolylineById,
      onSelectPlace: selectPlace,
      onSelectBuilding: selectBuilding,
      onSelectVertex: setSelectedVertexIndex,
      onDragVertex: handleDragVertex,
      onDragDraftPlace: handleDragDraftPlace,
      onDragDraftBuilding: handleDragDraftBuilding,
    };
  }, [
    isOpen,
    canvasState,
    tapAction,
    handleMapTap,
    selectPolylineById,
    selectPlace,
    selectBuilding,
    handleDragVertex,
    handleDragDraftPlace,
    handleDragDraftBuilding,
  ]);

  return {
    isOpen,
    setIsOpen,
    activeTab,
    setActiveTab: switchTab,
    tapAction,
    setTapAction,
    cartography,
    draftPolyline,
    setDraftPolyline,
    selectedVertexIndex,
    setSelectedVertexIndex,
    draftPlace,
    setDraftPlace,
    draftBuilding,
    setDraftBuilding,
    saving,
    statusMsg,
    errorMsg,
    selectPolylineById,
    selectPlace,
    selectBuilding,
    startNewRoad,
    startNewPlace,
    openPlaceFromLocationRequest,
    pendingLocationRequestId,
    startNewBuilding,
    saveCurrentDraft,
    removeCurrentFeature,
    resetCurrentFeature,
    revertOverrideById,
    clearDrafts,
    mapInteractions,
  };
}

interface AdminMapEditorPanelProps {
  controller: AdminMapEditorController;
  onFocusPoint: (lat: number, lng: number, label: string, zoom?: number) => void;
}

export function AdminMapEditorPanel({
  controller,
  onFocusPoint,
}: AdminMapEditorPanelProps) {
  const {
    activeTab,
    setActiveTab,
    tapAction,
    setTapAction,
    cartography,
    draftPolyline,
    setDraftPolyline,
    selectedVertexIndex,
    setSelectedVertexIndex,
    draftPlace,
    setDraftPlace,
    draftBuilding,
    setDraftBuilding,
    saving,
    statusMsg,
    errorMsg,
    selectPolylineById,
    selectPlace,
    selectBuilding,
    startNewRoad,
    startNewPlace,
    startNewBuilding,
    saveCurrentDraft,
    removeCurrentFeature,
    resetCurrentFeature,
    revertOverrideById,
    clearDrafts,
    setIsOpen,
  } = controller;

  const [roadSearch, setRoadSearch] = useState('');
  const [placeSearch, setPlaceSearch] = useState('');
  const [buildingSearch, setBuildingSearch] = useState('');
  const [buildingFilter, setBuildingFilter] = useState<'all' | 'hotels' | 'shops' | 'other'>('all');

  const allPolylineItems = useMemo(() => {
    const list: Array<{
      id: string;
      featureType: 'road' | 'railway' | 'border';
      name: string;
      shield?: string;
      kind: string;
      pointsCount: number;
    }> = [];

    if (cartography.borderLine) {
      list.push({
        id: cartography.borderLine.id,
        featureType: 'border',
        name: cartography.borderLine.name || 'Zambia – Tanzania Border',
        kind: 'Border',
        pointsCount: cartography.borderLine.points.length,
      });
    }
    for (const rail of cartography.railways) {
      list.push({
        id: rail.id,
        featureType: 'railway',
        name: rail.name || rail.id,
        kind: 'TAZARA Railway',
        pointsCount: rail.points.length,
      });
    }
    for (const r of cartography.roads) {
      list.push({
        id: r.id,
        featureType: 'road',
        name: r.name || r.id,
        shield: r.shield,
        kind: r.kind,
        pointsCount: r.points.length,
      });
    }

    const q = roadSearch.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (item) =>
        item.name.toLowerCase().includes(q) ||
        (item.shield || '').toLowerCase().includes(q) ||
        item.kind.toLowerCase().includes(q) ||
        item.id.toLowerCase().includes(q)
    );
  }, [cartography.borderLine, cartography.railways, cartography.roads, roadSearch]);

  const filteredPlaces = useMemo(() => {
    const q = placeSearch.trim().toLowerCase();
    if (!q) return cartography.places;
    return cartography.places.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q) ||
        p.id.toLowerCase().includes(q)
    );
  }, [cartography.places, placeSearch]);

  const filteredBuildings = useMemo(() => {
    const q = buildingSearch.trim().toLowerCase();
    return cartography.buildings.filter((b) => {
      if (buildingFilter === 'hotels' && b.buildingKind !== 'hotel' && b.buildingKind !== 'lodge') {
        return false;
      }
      if (buildingFilter === 'shops' && b.buildingKind !== 'shop' && b.buildingKind !== 'restaurant') {
        return false;
      }
      if (
        buildingFilter === 'other' &&
        (b.buildingKind === 'hotel' ||
          b.buildingKind === 'lodge' ||
          b.buildingKind === 'shop' ||
          b.buildingKind === 'restaurant')
      ) {
        return false;
      }
      if (!q) return true;
      return (
        b.name.toLowerCase().includes(q) ||
        b.buildingKind.toLowerCase().includes(q) ||
        b.id.toLowerCase().includes(q)
      );
    });
  }, [cartography.buildings, buildingFilter, buildingSearch]);

  const insertVertexAfterSelected = () => {
    if (!draftPolyline || draftPolyline.points.length < 2) return;
    const idx =
      selectedVertexIndex !== null && selectedVertexIndex < draftPolyline.points.length - 1
        ? selectedVertexIndex
        : draftPolyline.points.length - 2;
    const [lat1, lng1] = draftPolyline.points[idx];
    const [lat2, lng2] = draftPolyline.points[idx + 1];
    const mid: [number, number] = [
      Number(((lat1 + lat2) / 2).toFixed(6)),
      Number(((lng1 + lng2) / 2).toFixed(6)),
    ];
    const next = [...draftPolyline.points];
    next.splice(idx + 1, 0, mid);
    setDraftPolyline({ ...draftPolyline, points: next });
    setSelectedVertexIndex(idx + 1);
  };

  const deleteSelectedVertex = () => {
    if (!draftPolyline || selectedVertexIndex === null) return;
    if (draftPolyline.points.length <= 2) return;
    const next = draftPolyline.points.filter((_, i) => i !== selectedVertexIndex);
    setDraftPolyline({ ...draftPolyline, points: next });
    setSelectedVertexIndex(Math.max(0, selectedVertexIndex - 1));
  };

  const undoLastVertex = () => {
    if (!draftPolyline || draftPolyline.points.length === 0) return;
    const next = draftPolyline.points.slice(0, -1);
    setDraftPolyline({ ...draftPolyline, points: next });
    setSelectedVertexIndex(next.length > 0 ? next.length - 1 : null);
  };

  const selectedVertexCoords =
    draftPolyline &&
    selectedVertexIndex !== null &&
    selectedVertexIndex >= 0 &&
    selectedVertexIndex < draftPolyline.points.length
      ? draftPolyline.points[selectedVertexIndex]
      : null;

  return (
    <div className="bg-white border-2 border-blue-200 rounded-2xl shadow-sm overflow-hidden">
      {/* Header Bar */}
      <div className="px-4 py-3 bg-slate-900 text-white flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Layers className="w-4 h-4 text-blue-400 shrink-0" />
            <h4 className="text-sm font-extrabold tracking-tight">
              Admin Map Cartography Editor
            </h4>
          </div>
          <p className="text-xs text-slate-300 mt-0.5">
            Match the B-Express Map (left) against Google Maps Mirror (right). Drag vertices, pins, or buildings directly on the map — all saved edits go live immediately.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-lg bg-slate-800 p-0.5 border border-slate-700 text-xs font-bold">
            <button
              type="button"
              onClick={() => setTapAction('select')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md transition-colors cursor-pointer ${
                tapAction === 'select'
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <MousePointerClick className="w-3.5 h-3.5" />
              <span>Select on Map</span>
            </button>
            <button
              type="button"
              onClick={() => setTapAction('place')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md transition-colors cursor-pointer ${
                tapAction === 'place'
                  ? 'bg-emerald-600 text-white'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <Crosshair className="w-3.5 h-3.5" />
              <span>Tap Map to Place / Add Points</span>
            </button>
          </div>
          <button
            type="button"
            onClick={() => {
              clearDrafts();
              setIsOpen(false);
            }}
            className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
            title="Close Map Editor"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Category Tabs */}
      <div className="px-4 pt-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => setActiveTab('roads')}
          className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-extrabold border-b-2 transition-colors cursor-pointer ${
            activeTab === 'roads'
              ? 'border-blue-700 text-blue-900 bg-white rounded-t-lg'
              : 'border-transparent text-slate-600 hover:text-slate-900'
          }`}
        >
          <Route className="w-3.5 h-3.5" />
          <span>Roads, T2 &amp; TAZARA Rail ({cartography.roads.length + cartography.railways.length})</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('places')}
          className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-extrabold border-b-2 transition-colors cursor-pointer ${
            activeTab === 'places'
              ? 'border-blue-700 text-blue-900 bg-white rounded-t-lg'
              : 'border-transparent text-slate-600 hover:text-slate-900'
          }`}
        >
          <MapPin className="w-3.5 h-3.5" />
          <span>Places &amp; Landmarks ({cartography.places.length})</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('buildings')}
          className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-extrabold border-b-2 transition-colors cursor-pointer ${
            activeTab === 'buildings'
              ? 'border-blue-700 text-blue-900 bg-white rounded-t-lg'
              : 'border-transparent text-slate-600 hover:text-slate-900'
          }`}
        >
          <Building2 className="w-3.5 h-3.5" />
          <span>Buildings · Hotels &amp; Shops ({cartography.buildings.length})</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('edits')}
          className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-extrabold border-b-2 transition-colors cursor-pointer ${
            activeTab === 'edits'
              ? 'border-blue-700 text-blue-900 bg-white rounded-t-lg'
              : 'border-transparent text-slate-600 hover:text-slate-900'
          }`}
        >
          <Save className="w-3.5 h-3.5" />
          <span>Saved Live Edits ({cartography.overrides.length})</span>
        </button>
      </div>

      {/* Feedback Alerts */}
      {(statusMsg || errorMsg) && (
        <div
          className={`px-4 py-2 text-xs font-bold flex items-center justify-between border-b ${
            errorMsg
              ? 'bg-red-50 text-red-800 border-red-200'
              : 'bg-emerald-50 text-emerald-900 border-emerald-200'
          }`}
        >
          <span className="flex items-center gap-1.5">
            {!errorMsg && <Check className="w-3.5 h-3.5 text-emerald-700" />}
            {errorMsg || statusMsg}
          </span>
        </div>
      )}

      {/* TAB 1: ROADS, TAZARA RAILWAY & BORDER */}
      {activeTab === 'roads' && (
        <div className="p-4 grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* Left selector & quick create */}
          <div className="lg:col-span-5 space-y-2.5">
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => startNewRoad('big')}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-extrabold cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Big Road</span>
              </button>
              <button
                type="button"
                onClick={() => startNewRoad('small')}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-extrabold cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Small Road</span>
              </button>
              <button
                type="button"
                onClick={() => startNewRoad('railway')}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-900 text-white text-xs font-extrabold cursor-pointer"
              >
                <TrainFront className="w-3.5 h-3.5" />
                <span>Add Railway</span>
              </button>
            </div>

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={roadSearch}
                onChange={(e) => setRoadSearch(e.target.value)}
                placeholder="Find T2, TAZARA Railway, Border, or any road..."
                className="w-full pl-8 pr-3 py-2 text-xs rounded-lg border border-slate-200 bg-slate-50 focus:bg-white focus:border-blue-500 outline-none"
              />
            </div>

            <div className="max-h-48 overflow-y-auto border border-slate-200 rounded-xl divide-y divide-slate-100">
              {allPolylineItems.map((item) => {
                const isSel = draftPolyline?.id === item.id;
                const isEdited = Boolean(cartography.overridesById[item.id]);
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => selectPolylineById(item.featureType, item.id)}
                    className={`w-full text-left px-3 py-2 flex items-center justify-between gap-2 text-xs transition-colors cursor-pointer ${
                      isSel ? 'bg-blue-600 text-white' : 'hover:bg-blue-50 text-slate-800'
                    }`}
                  >
                    <div className="min-w-0 truncate">
                      <span className="font-bold">{item.name}</span>
                      {item.shield && (
                        <span
                          className={`ml-1.5 px-1.5 py-0.5 rounded text-[10px] font-extrabold ${
                            isSel
                              ? 'bg-white/20 text-white'
                              : 'bg-amber-100 text-amber-900'
                          }`}
                        >
                          {item.shield}
                        </span>
                      )}
                      {isEdited && (
                        <span
                          className={`ml-1.5 text-[10px] font-bold ${
                            isSel ? 'text-blue-100' : 'text-emerald-700'
                          }`}
                        >
                          · Edited
                        </span>
                      )}
                    </div>
                    <span
                      className={`text-[10px] uppercase font-bold shrink-0 ${
                        isSel ? 'text-blue-100' : 'text-slate-500'
                      }`}
                    >
                      {item.kind} ({item.pointsCount} pts)
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right inspector */}
          <div className="lg:col-span-7 bg-slate-50 border border-slate-200 rounded-xl p-3.5">
            {draftPolyline ? (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-extrabold text-slate-900">
                    {draftPolyline.isNew ? 'Creating New Corridor' : `Editing: ${draftPolyline.name || draftPolyline.id}`}
                  </div>
                  <div className="text-[11px] font-semibold text-blue-800">
                    {draftPolyline.points.length} vertices · Drag circles on left map or switch to &ldquo;Tap Map to Place / Add Points&rdquo;
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">
                      Road / Railway Name
                    </label>
                    <input
                      type="text"
                      value={draftPolyline.name}
                      onChange={(e) =>
                        setDraftPolyline((prev) => (prev ? { ...prev, name: e.target.value } : prev))
                      }
                      placeholder="e.g. Great North Rd"
                      className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 bg-white outline-none focus:border-blue-600"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">
                      Route Shield (Optional)
                    </label>
                    <input
                      type="text"
                      value={draftPolyline.shield}
                      onChange={(e) =>
                        setDraftPolyline((prev) =>
                          prev ? { ...prev, shield: e.target.value.slice(0, 10) } : prev
                        )
                      }
                      placeholder="e.g. T2, T1"
                      className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 bg-white outline-none focus:border-blue-600"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">
                      Design / Road Class
                    </label>
                    <select
                      value={draftPolyline.roadKind}
                      onChange={(e) => {
                        const kind = e.target.value as EditableRoadKind;
                        setDraftPolyline((prev) =>
                          prev
                            ? {
                                ...prev,
                                roadKind: kind,
                                featureType:
                                  kind === 'railway'
                                    ? 'railway'
                                    : kind === 'border'
                                      ? 'border'
                                      : 'road',
                              }
                            : prev
                        );
                      }}
                      className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 bg-white outline-none focus:border-blue-600"
                    >
                      {ROAD_KIND_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Vertex Controls */}
                <div className="bg-white border border-slate-200 rounded-lg p-2.5 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] font-bold text-slate-700">
                      Shape Points ({draftPolyline.points.length})
                      {selectedVertexIndex !== null ? ` · Selected #${selectedVertexIndex + 1}` : ''}
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setTapAction('place')}
                        className={`px-2 py-1 rounded text-[11px] font-bold cursor-pointer ${
                          tapAction === 'place'
                            ? 'bg-emerald-600 text-white'
                            : 'bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                        }`}
                      >
                        + Tap Map to Append Point
                      </button>
                      <button
                        type="button"
                        onClick={insertVertexAfterSelected}
                        disabled={draftPolyline.points.length < 2}
                        className="px-2 py-1 rounded bg-blue-50 hover:bg-blue-100 text-blue-800 text-[11px] font-bold disabled:opacity-40 cursor-pointer"
                      >
                        + Split Segment
                      </button>
                      <button
                        type="button"
                        onClick={undoLastVertex}
                        disabled={draftPolyline.points.length === 0}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-bold disabled:opacity-40 cursor-pointer"
                      >
                        <Undo2 className="w-3 h-3" />
                        <span>Undo</span>
                      </button>
                      <button
                        type="button"
                        onClick={deleteSelectedVertex}
                        disabled={selectedVertexIndex === null || draftPolyline.points.length <= 2}
                        className="px-2 py-1 rounded bg-red-50 hover:bg-red-100 text-red-700 text-[11px] font-bold disabled:opacity-40 cursor-pointer"
                      >
                        Delete Pt
                      </button>
                    </div>
                  </div>

                  {selectedVertexCoords && selectedVertexIndex !== null && (
                    <div className="grid grid-cols-2 gap-2 pt-1 border-t border-slate-100">
                      <div>
                        <label className="block text-[10px] font-bold text-slate-500">
                          Point #{selectedVertexIndex + 1} Latitude
                        </label>
                        <input
                          type="number"
                          step="0.0001"
                          value={selectedVertexCoords[0]}
                          onChange={(e) => {
                            const v = Number(e.target.value);
                            if (!Number.isFinite(v)) return;
                            setDraftPolyline((prev) => {
                              if (!prev) return prev;
                              const next = [...prev.points];
                              next[selectedVertexIndex] = [v, next[selectedVertexIndex][1]];
                              return { ...prev, points: next };
                            });
                          }}
                          className="w-full px-2 py-1 text-xs font-mono rounded border border-slate-300"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold text-slate-500">
                          Point #{selectedVertexIndex + 1} Longitude
                        </label>
                        <input
                          type="number"
                          step="0.0001"
                          value={selectedVertexCoords[1]}
                          onChange={(e) => {
                            const v = Number(e.target.value);
                            if (!Number.isFinite(v)) return;
                            setDraftPolyline((prev) => {
                              if (!prev) return prev;
                              const next = [...prev.points];
                              next[selectedVertexIndex] = [next[selectedVertexIndex][0], v];
                              return { ...prev, points: next };
                            });
                          }}
                          className="w-full px-2 py-1 text-xs font-mono rounded border border-slate-300"
                        />
                      </div>
                    </div>
                  )}
                </div>

                {/* Action Buttons */}
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void saveCurrentDraft()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-extrabold disabled:opacity-60 cursor-pointer"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>{saving ? 'Saving...' : 'Save to Live Map'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void removeCurrentFeature()}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-red-50 hover:bg-red-600 text-red-700 hover:text-white border border-red-200 text-xs font-extrabold transition-colors disabled:opacity-60 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>{draftPolyline.isNew ? 'Discard' : 'Remove / Hide'}</span>
                  </button>
                  {draftPolyline.isBuiltIn && cartography.overridesById[draftPolyline.id] && (
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => void resetCurrentFeature()}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 text-xs font-bold cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Reset Default</span>
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <div className="h-full min-h-[170px] flex flex-col items-center justify-center text-center text-xs text-slate-600 px-4">
                <Route className="w-6 h-6 text-blue-600 mb-2" />
                <div className="font-extrabold text-slate-800">
                  Click any Road, T2 Highway, TAZARA Railway, or Border Line
                </div>
                <p className="mt-1 max-w-md text-slate-500">
                  Select from the list on the left, click directly on the B-Express Map below, or click <strong>Add Big Road</strong>, <strong>Add Small Road</strong>, or <strong>Add Railway</strong> to draw a new line.
                </p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: PLACES & LANDMARKS */}
      {activeTab === 'places' && (
        <div className="p-4 grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-5 space-y-2.5">
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={startNewPlace}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-extrabold cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add New Place</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const bp = cartography.places.find((p) => p.id === 'nakonde-border-post');
                  if (bp) selectPlace(bp);
                }}
                className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-blue-50 border border-slate-200 text-slate-800 text-xs font-bold cursor-pointer"
              >
                Edit Border Post
              </button>
              <button
                type="button"
                onClick={() => {
                  const tz =
                    cartography.places.find((p) => p.id === 'tazara-nakonde-station') ||
                    cartography.places.find((p) => p.id === 'nakonde-railway-station');
                  if (tz) selectPlace(tz);
                }}
                className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-blue-50 border border-slate-200 text-slate-800 text-xs font-bold cursor-pointer"
              >
                Edit TAZARA Station
              </button>
            </div>

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={placeSearch}
                onChange={(e) => setPlaceSearch(e.target.value)}
                placeholder="Search Border Post, TAZARA Station, Market, Shops..."
                className="w-full pl-8 pr-3 py-2 text-xs rounded-lg border border-slate-200 bg-slate-50 focus:bg-white focus:border-blue-500 outline-none"
              />
            </div>

            <div className="max-h-48 overflow-y-auto border border-slate-200 rounded-xl divide-y divide-slate-100">
              {filteredPlaces.map((place) => {
                const isSel = draftPlace?.id === place.id;
                const isEdited = Boolean(cartography.overridesById[place.id]);
                return (
                  <button
                    key={place.id}
                    type="button"
                    onClick={() => selectPlace(place)}
                    className={`w-full text-left px-3 py-2 flex items-center justify-between gap-2 text-xs transition-colors cursor-pointer ${
                      isSel ? 'bg-blue-600 text-white' : 'hover:bg-blue-50 text-slate-800'
                    }`}
                  >
                    <div className="min-w-0 truncate">
                      <span className="font-bold">{place.name}</span>
                      {isEdited && (
                        <span
                          className={`ml-1.5 text-[10px] font-bold ${
                            isSel ? 'text-blue-100' : 'text-emerald-700'
                          }`}
                        >
                          · Edited
                        </span>
                      )}
                    </div>
                    <span
                      className={`text-[10px] font-semibold shrink-0 ${
                        isSel ? 'text-blue-100' : 'text-slate-500'
                      }`}
                    >
                      {place.category}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="lg:col-span-7 bg-slate-50 border border-slate-200 rounded-xl p-3.5">
            {draftPlace ? (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-extrabold text-slate-900">
                    {draftPlace.isNew ? 'Creating New Map Place' : `Moving / Editing: ${draftPlace.name}`}
                  </div>
                  <span className="text-[11px] font-semibold text-emerald-800">
                    Drag the blue pin or tap anywhere on the left map to move it
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">
                      Place Name
                    </label>
                    <input
                      type="text"
                      value={draftPlace.name}
                      onChange={(e) =>
                        setDraftPlace((prev) => (prev ? { ...prev, name: e.target.value } : prev))
                      }
                      placeholder="e.g. TAZARA Nakonde Station"
                      className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 bg-white outline-none focus:border-blue-600"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">
                      Category / Collection
                    </label>
                    <select
                      value={draftPlace.category}
                      onChange={(e) =>
                        setDraftPlace((prev) =>
                          prev
                            ? { ...prev, category: e.target.value as NakondePlace['category'] }
                            : prev
                        )
                      }
                      className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 bg-white outline-none focus:border-blue-600"
                    >
                      {PLACE_CATEGORIES.map((cat) => (
                        <option key={cat} value={cat}>
                          {cat}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">
                      Latitude
                    </label>
                    <input
                      type="number"
                      step="0.0001"
                      value={draftPlace.lat}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        if (Number.isFinite(v)) {
                          setDraftPlace((prev) => (prev ? { ...prev, lat: v } : prev));
                        }
                      }}
                      className="w-full px-2.5 py-1.5 text-xs font-mono rounded-lg border border-slate-300 bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">
                      Longitude
                    </label>
                    <input
                      type="number"
                      step="0.0001"
                      value={draftPlace.lng}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        if (Number.isFinite(v)) {
                          setDraftPlace((prev) => (prev ? { ...prev, lng: v } : prev));
                        }
                      }}
                      className="w-full px-2.5 py-1.5 text-xs font-mono rounded-lg border border-slate-300 bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">
                      Description
                    </label>
                    <input
                      type="text"
                      value={draftPlace.description}
                      onChange={(e) =>
                        setDraftPlace((prev) =>
                          prev ? { ...prev, description: e.target.value } : prev
                        )
                      }
                      placeholder="Short note"
                      className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 bg-white outline-none focus:border-blue-600"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void saveCurrentDraft()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-extrabold disabled:opacity-60 cursor-pointer"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>{saving ? 'Saving...' : 'Save Place Live'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void removeCurrentFeature()}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-red-50 hover:bg-red-600 text-red-700 hover:text-white border border-red-200 text-xs font-extrabold transition-colors disabled:opacity-60 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>{draftPlace.isNew ? 'Discard' : 'Remove Place'}</span>
                  </button>
                  {draftPlace.isBuiltIn && cartography.overridesById[draftPlace.id] && (
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => void resetCurrentFeature()}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 text-xs font-bold cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Reset Default</span>
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <div className="h-full min-h-[170px] flex flex-col items-center justify-center text-center text-xs text-slate-600 px-4">
                <MapPin className="w-6 h-6 text-blue-600 mb-2" />
                <div className="font-extrabold text-slate-800">
                  Move, Rename, Add, or Remove Any Pinned Place
                </div>
                <p className="mt-1 max-w-md text-slate-500">
                  Pick Border Post, TAZARA Station, or any pinned landmark from the list (or tap its pin directly on the map) to place it in the exact right spot matching Google Maps.
                </p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: BUILDINGS (HOTELS, SHOPS, LODGES & BLOCKS) */}
      {activeTab === 'buildings' && (
        <div className="p-4 grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-5 space-y-2.5">
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => startNewBuilding('hotel')}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-extrabold cursor-pointer"
              >
                <Hotel className="w-3.5 h-3.5" />
                <span>Add Hotel</span>
              </button>
              <button
                type="button"
                onClick={() => startNewBuilding('shop')}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-extrabold cursor-pointer"
              >
                <Store className="w-3.5 h-3.5" />
                <span>Add Shop</span>
              </button>
              <button
                type="button"
                onClick={() => startNewBuilding('commercial')}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-900 text-white text-xs font-extrabold cursor-pointer"
              >
                <Building2 className="w-3.5 h-3.5" />
                <span>Add Building</span>
              </button>
            </div>

            <div className="flex items-center gap-1.5">
              <div className="relative flex-1">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={buildingSearch}
                  onChange={(e) => setBuildingSearch(e.target.value)}
                  placeholder="Search hotels, shops, lodges, blocks..."
                  className="w-full pl-8 pr-2.5 py-1.5 text-xs rounded-lg border border-slate-200 bg-slate-50 focus:bg-white focus:border-blue-500 outline-none"
                />
              </div>
              <select
                value={buildingFilter}
                onChange={(e) =>
                  setBuildingFilter(e.target.value as 'all' | 'hotels' | 'shops' | 'other')
                }
                className="px-2 py-1.5 text-xs font-bold rounded-lg border border-slate-200 bg-white"
              >
                <option value="all">All</option>
                <option value="hotels">Hotels &amp; Lodges</option>
                <option value="shops">Shops</option>
                <option value="other">Civic &amp; Other</option>
              </select>
            </div>

            <div className="max-h-48 overflow-y-auto border border-slate-200 rounded-xl divide-y divide-slate-100">
              {filteredBuildings.map((bld) => {
                const isSel = draftBuilding?.id === bld.id;
                return (
                  <button
                    key={bld.id}
                    type="button"
                    onClick={() => selectBuilding(bld)}
                    className={`w-full text-left px-3 py-2 flex items-center justify-between gap-2 text-xs transition-colors cursor-pointer ${
                      isSel ? 'bg-blue-600 text-white' : 'hover:bg-blue-50 text-slate-800'
                    }`}
                  >
                    <div className="min-w-0 truncate">
                      <span className="font-bold">{bld.name}</span>
                      {bld.isEdited && (
                        <span
                          className={`ml-1.5 text-[10px] font-bold ${
                            isSel ? 'text-blue-100' : 'text-emerald-700'
                          }`}
                        >
                          · Live
                        </span>
                      )}
                    </div>
                    <span
                      className={`text-[10px] uppercase font-bold shrink-0 ${
                        isSel ? 'text-blue-100' : 'text-slate-500'
                      }`}
                    >
                      {bld.buildingKind}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="lg:col-span-7 bg-slate-50 border border-slate-200 rounded-xl p-3.5">
            {draftBuilding ? (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-extrabold text-slate-900">
                    {draftBuilding.isNew
                      ? `New ${draftBuilding.buildingKind.toUpperCase()} Footprint`
                      : `Editing Building: ${draftBuilding.name}`}
                  </div>
                  <span className="text-[11px] font-semibold text-blue-800">
                    Drag center blue dot or tap map to place over Google Maps footprint
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">
                      Building Name (Hotel, Shop, Block)
                    </label>
                    <input
                      type="text"
                      value={draftBuilding.name}
                      onChange={(e) =>
                        setDraftBuilding((prev) => (prev ? { ...prev, name: e.target.value } : prev))
                      }
                      placeholder="e.g. Nakonde Grand Hotel"
                      className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 bg-white outline-none focus:border-blue-600"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">
                      Building Type
                    </label>
                    <select
                      value={draftBuilding.buildingKind}
                      onChange={(e) =>
                        setDraftBuilding((prev) =>
                          prev
                            ? { ...prev, buildingKind: e.target.value as EditableBuildingKind }
                            : prev
                        )
                      }
                      className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 bg-white outline-none focus:border-blue-600"
                    >
                      {BUILDING_KIND_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div>
                    <label className="flex justify-between text-[11px] font-bold text-slate-600 mb-1">
                      <span>Width</span>
                      <span className="font-mono text-slate-900">{draftBuilding.widthMeters} m</span>
                    </label>
                    <input
                      type="range"
                      min={12}
                      max={220}
                      step={2}
                      value={draftBuilding.widthMeters}
                      onChange={(e) =>
                        setDraftBuilding((prev) =>
                          prev ? { ...prev, widthMeters: Number(e.target.value) } : prev
                        )
                      }
                      className="w-full accent-blue-700"
                    />
                  </div>
                  <div>
                    <label className="flex justify-between text-[11px] font-bold text-slate-600 mb-1">
                      <span>Length</span>
                      <span className="font-mono text-slate-900">{draftBuilding.heightMeters} m</span>
                    </label>
                    <input
                      type="range"
                      min={12}
                      max={220}
                      step={2}
                      value={draftBuilding.heightMeters}
                      onChange={(e) =>
                        setDraftBuilding((prev) =>
                          prev ? { ...prev, heightMeters: Number(e.target.value) } : prev
                        )
                      }
                      className="w-full accent-blue-700"
                    />
                  </div>
                  <div>
                    <label className="flex justify-between text-[11px] font-bold text-slate-600 mb-1">
                      <span>Rotation</span>
                      <span className="font-mono text-slate-900">{draftBuilding.rotationDeg}°</span>
                    </label>
                    <input
                      type="range"
                      min={-180}
                      max={180}
                      step={5}
                      value={draftBuilding.rotationDeg}
                      onChange={(e) =>
                        setDraftBuilding((prev) =>
                          prev ? { ...prev, rotationDeg: Number(e.target.value) } : prev
                        )
                      }
                      className="w-full accent-blue-700"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void saveCurrentDraft()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-extrabold disabled:opacity-60 cursor-pointer"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>{saving ? 'Saving...' : 'Save Building Live'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void removeCurrentFeature()}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-red-50 hover:bg-red-600 text-red-700 hover:text-white border border-red-200 text-xs font-extrabold transition-colors disabled:opacity-60 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>{draftBuilding.isNew ? 'Discard' : 'Remove Building'}</span>
                  </button>
                  {draftBuilding.isBuiltIn && cartography.overridesById[draftBuilding.id] && (
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => void resetCurrentFeature()}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 text-xs font-bold cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Reset Default</span>
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <div className="h-full min-h-[170px] flex flex-col items-center justify-center text-center text-xs text-slate-600 px-4">
                <Building2 className="w-6 h-6 text-amber-600 mb-2" />
                <div className="font-extrabold text-slate-800">
                  Select Existing Buildings or Create New Hotels &amp; Shops
                </div>
                <p className="mt-1 max-w-md text-slate-500">
                  Zoom into the B-Express Map and tap any building footprint (or choose from the list), OR click <strong>Add Hotel</strong> / <strong>Add Shop</strong> / <strong>Add Building</strong> to place, resize, rotate, or remove buildings.
                </p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 4: SAVED LIVE EDITS */}
      {activeTab === 'edits' && (
        <div className="p-4">
          {cartography.overrides.length === 0 ? (
            <div className="py-6 text-center text-xs text-slate-500">
              No saved Admin cartography edits yet. Any road, railway, place, or building you edit, add, or remove will be listed here with 1-click revert.
            </div>
          ) : (
            <div className="max-h-56 overflow-y-auto border border-slate-200 rounded-xl divide-y divide-slate-100">
              {cartography.overrides.map((ov) => (
                <div
                  key={ov.id}
                  className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <span className="font-extrabold text-slate-900">
                      {ov.name || ov.targetId}
                    </span>
                    <span className="ml-2 text-[11px] font-bold uppercase text-blue-700">
                      {ov.featureType}
                    </span>
                    <span
                      className={`ml-2 text-[11px] font-bold ${
                        ov.action === 'delete' ? 'text-red-600' : 'text-emerald-700'
                      }`}
                    >
                      {ov.action === 'delete' ? 'Removed / Hidden' : 'Saved Live'}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onFocusPoint(ov.lat, ov.lng, ov.name || ov.targetId, 15.6)}
                      className="px-2.5 py-1 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-800 font-bold cursor-pointer"
                    >
                      Focus
                    </button>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => void revertOverrideById(ov.targetId || ov.id, ov.name || ov.targetId)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-red-50 hover:bg-red-600 text-red-700 hover:text-white font-bold transition-colors cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>Revert</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
