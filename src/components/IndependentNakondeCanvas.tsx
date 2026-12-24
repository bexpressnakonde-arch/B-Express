import { useEffect, useRef } from 'react';
import type { EditableBuildingKind, LatLngLiteral, NakondePlace } from '../types';
import type { EditableMapBuilding } from '../hooks/useMapCartography';
import {
  INTERNATIONAL_BORDER_LINE,
  MAP_AREA_LABELS,
  MAP_BUILDING_FOOTPRINTS,
  MAP_LANDCOVER_POLYGONS,
  MAP_RAILWAYS,
  MAP_ROADS,
  MAP_WATERWAYS,
  type MapPolylineFeature,
} from '../utils/nakondeCartography';
import {
  REGIONAL_CORRIDORS,
  REGIONAL_LAKES,
  WORLD_CITIES,
  WORLD_CONTINENTS,
  WORLD_COUNTRY_LABELS,
} from '../utils/worldCartography';
import {
  metersPerPixelAtLat,
  projectLatLngToPixel,
  type MapCameraState,
  type ViewportSize,
} from '../utils/mapProjection';

export type IndependentMapTheme = 'replica' | 'night';

export interface MapEditorCanvasState {
  active: boolean;
  mode: 'roads' | 'places' | 'buildings' | 'edits';
  selectedFeatureId?: string | null;
  selectedVertexIndex?: number | null;
  draftPolyline?: {
    id: string;
    featureType: 'road' | 'railway' | 'border';
    roadKind: MapPolylineFeature['kind'];
    name?: string;
    shield?: string;
    points: [number, number][];
  } | null;
  draftPlace?: {
    id: string;
    name: string;
    category: string;
    lat: number;
    lng: number;
  } | null;
  draftBuilding?: {
    id: string;
    name: string;
    buildingKind: EditableBuildingKind;
    lat: number;
    lng: number;
    widthMeters: number;
    heightMeters: number;
    rotationDeg: number;
    points: [number, number][];
  } | null;
}

interface IndependentNakondeCanvasProps {
  camera: MapCameraState;
  viewport: ViewportSize;
  theme?: IndependentMapTheme;
  places: NakondePlace[];
  roads?: MapPolylineFeature[];
  railways?: MapPolylineFeature[];
  borderLine?: MapPolylineFeature | null;
  buildings?: EditableMapBuilding[];
  editorState?: MapEditorCanvasState | null;
  showAllLandmarks?: boolean;
  userLocation?: LatLngLiteral | null;
  gpsAccuracyMeters?: number | null;
  movementTrail?: LatLngLiteral[];
  routePoints?: LatLngLiteral[];
  isTripStarted?: boolean;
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
    widthKm: number;
    heightKm: number;
    opacity: number;
  } | null;
}

interface LabelBox {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

function boxesOverlap(a: LabelBox, b: LabelBox): boolean {
  return !(a.x2 < b.x1 || a.x1 > b.x2 || a.y2 < b.y1 || a.y1 > b.y2);
}

function getBuildingColors(
  kind: EditableBuildingKind | undefined,
  night: boolean,
  defaultFill: string,
  defaultStroke: string
): { fill: string; stroke: string; badgeBg?: string; badgeText?: string } {
  switch (kind) {
    case 'hotel':
    case 'lodge':
      return night
        ? { fill: '#7c2d12', stroke: '#f59e0b', badgeBg: '#d97706', badgeText: 'H' }
        : { fill: '#fde68a', stroke: '#d97706', badgeBg: '#b45309', badgeText: 'H' };
    case 'shop':
    case 'restaurant':
      return night
        ? { fill: '#1e3a5f', stroke: '#60a5fa', badgeBg: '#2563eb', badgeText: 'S' }
        : { fill: '#dbeafe', stroke: '#3b82f6', badgeBg: '#1d4ed8', badgeText: 'S' };
    case 'civic':
      return night
        ? { fill: '#312e81', stroke: '#818cf8' }
        : { fill: '#e0e7ff', stroke: '#818cf8' };
    case 'commercial':
      return night
        ? { fill: '#334155', stroke: '#64748b' }
        : { fill: '#e7e5e4', stroke: '#a8a29e' };
    default:
      return { fill: defaultFill, stroke: defaultStroke };
  }
}

function getPoiColor(category: string, night: boolean): { bg: string; glyph: string } {
  const c = category.toLowerCase();
  if (c.includes('border') || c.includes('gov')) {
    return { bg: night ? '#60a5fa' : '#4285f4', glyph: '★' };
  }
  if (c.includes('health') || c.includes('hospital')) {
    return { bg: '#ea4335', glyph: '+' };
  }
  if (c.includes('fuel')) {
    return { bg: '#0b8043', glyph: 'F' };
  }
  if (c.includes('market') || c.includes('shop')) {
    return { bg: '#1a73e8', glyph: '●' };
  }
  if (c.includes('transport')) {
    return { bg: '#1967d2', glyph: 'T' };
  }
  if (c.includes('bank') || c.includes('telecom')) {
    return { bg: '#7b1fa2', glyph: '$' };
  }
  if (c.includes('lodge') || c.includes('hotel')) {
    return { bg: '#e65100', glyph: 'H' };
  }
  if (c.includes('school')) {
    return { bg: '#5c6bc0', glyph: 'S' };
  }
  return { bg: '#5f6368', glyph: '•' };
}

/**
 * 100% Independent High-DPI World-to-Nakonde Cartographic Canvas Map Engine.
 * Scales seamlessly from full World view (Z2.0) -> Africa / Zambia-Tanzania (Z5.0–Z11.4)
 * -> exact Nakonde–Tunduma street, border, railway & building replica (Z11.5–Z18.6).
 */
export function IndependentNakondeCanvas({
  camera,
  viewport,
  theme = 'replica',
  places,
  roads,
  railways,
  borderLine,
  buildings,
  editorState = null,
  showAllLandmarks = false,
  userLocation,
  gpsAccuracyMeters,
  movementTrail = [],
  routePoints = [],
  isTripStarted = false,
  embeddedAreaPreview = null,
  overlayPreview = null,
}: IndependentNakondeCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const overlayImgRef = useRef<{ src: string; img: HTMLImageElement | null }>({
    src: '',
    img: null,
  });

  useEffect(() => {
    const src = overlayPreview?.imageDataUrl || '';
    if (!src) {
      overlayImgRef.current = { src: '', img: null };
      return;
    }
    if (overlayImgRef.current.src === src && overlayImgRef.current.img) return;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      overlayImgRef.current = { src, img };
    };
    img.src = src;
  }, [overlayPreview?.imageDataUrl]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const width = Math.max(1, Math.round(viewport.width));
    const height = Math.max(1, Math.round(viewport.height));
    const dpr = Math.min(2.5, window.devicePixelRatio || 1);

    if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.save();
    ctx.scale(dpr, dpr);

    const night = theme === 'night';
    const zoom = camera.zoom;

    const palette = night
      ? {
          ocean: '#0b192c',
          continentFill: '#172338',
          continentStroke: '#293a56',
          zambiaHighlight: '#1c2c44',
          lakeFill: '#11385e',
          landBase: '#131b2b',
          landTanzania: '#172033',
          park: '#172b24',
          campus: '#1d322c',
          urban: '#1c263b',
          industrial: '#20293d',
          buildingFill: '#28354e',
          buildingStroke: '#334463',
          buildingShadow: 'rgba(6, 10, 20, 0.45)',
          water: '#1d4973',
          borderHalo: 'rgba(148, 163, 184, 0.25)',
          borderLine: '#94a3b8',
          railLine: '#64748b',
          highwayCasing: '#92400e',
          highwayFill: '#d97706',
          arterialCasing: '#334155',
          arterialFill: '#475569',
          collectorCasing: '#293548',
          collectorFill: '#3b4a62',
          localCasing: '#222d40',
          localFill: '#2e3b52',
          trackFill: '#273449',
          gridLine: 'rgba(148, 163, 184, 0.08)',
          textPrimary: '#e2e8f0',
          textMuted: '#94a3b8',
          textWater: '#60a5fa',
          textHalo: 'rgba(15, 23, 42, 0.92)',
          shieldBg: '#0f172a',
          shieldBorder: '#f59e0b',
          shieldText: '#fde68a',
        }
      : {
          ocean: '#aad3df',
          continentFill: '#f2efe9',
          continentStroke: '#c9c4ba',
          zambiaHighlight: '#ece8dc',
          lakeFill: '#9ecdf2',
          landBase: '#f2efe9',
          landTanzania: '#f5f2eb',
          park: '#cde6c3',
          campus: '#deefd7',
          urban: '#eae7e1',
          industrial: '#e4e7ec',
          buildingFill: '#dedbd4',
          buildingStroke: '#cbc7be',
          buildingShadow: 'rgba(100, 116, 139, 0.16)',
          water: '#aadaff',
          borderHalo: 'rgba(148, 163, 184, 0.34)',
          borderLine: '#6b7280',
          railLine: '#7c8594',
          highwayCasing: '#d99b26',
          highwayFill: '#fbd06d',
          arterialCasing: '#d4d0c8',
          arterialFill: '#fef9e7',
          collectorCasing: '#d5d8dc',
          collectorFill: '#ffffff',
          localCasing: '#dadce0',
          localFill: '#ffffff',
          trackFill: '#e8e5dc',
          gridLine: 'rgba(100, 116, 139, 0.08)',
          textPrimary: '#3c4043',
          textMuted: '#5f6368',
          textWater: '#1a73e8',
          textHalo: 'rgba(255, 255, 255, 0.94)',
          shieldBg: '#ffffff',
          shieldBorder: '#d99b26',
          shieldText: '#78350f',
        };

    const project = (lat: number, lng: number) =>
      projectLatLngToPixel(lat, lng, camera, { width, height });

    const placedBoxes: LabelBox[] = [];
    const tryPlaceBox = (box: LabelBox): boolean => {
      for (const existing of placedBoxes) {
        if (boxesOverlap(box, existing)) return false;
      }
      placedBoxes.push(box);
      return true;
    };

    const isWorldOrRegional = zoom < 11.4;

    // =========================================================================
    // LAYER A: WORLD & CONTINENTAL CARTOGRAPHY (Zoom 1.5 – 11.8)
    // =========================================================================
    if (isWorldOrRegional) {
      // Ocean base
      ctx.fillStyle = palette.ocean;
      ctx.fillRect(0, 0, width, height);

      // Subtle latitude/longitude graticule lines for global orientation
      const stepDeg = zoom < 3.5 ? 30 : zoom < 6 ? 10 : 2;
      ctx.save();
      ctx.strokeStyle = night ? 'rgba(148, 163, 184, 0.10)' : 'rgba(59, 130, 246, 0.14)';
      ctx.lineWidth = 0.85;
      ctx.beginPath();
      for (let lat = -60; lat <= 75; lat += stepDeg) {
        const p = project(lat, camera.center.lng);
        if (p.y >= 0 && p.y <= height) {
          ctx.moveTo(0, p.y);
          ctx.lineTo(width, p.y);
        }
      }
      for (let lng = -180; lng <= 180; lng += stepDeg) {
        const p = project(camera.center.lat, lng);
        if (p.x >= 0 && p.x <= width) {
          ctx.moveTo(p.x, 0);
          ctx.lineTo(p.x, height);
        }
      }
      ctx.stroke();
      ctx.restore();

      // Continents & Zambia regional highlight
      for (const land of WORLD_CONTINENTS) {
        if (zoom < land.minZoom) continue;
        if (land.maxZoom && zoom > land.maxZoom) continue;
        const pts = land.points.map(([lat, lng]) => project(lat, lng));
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        for (let i = 1; i < pts.length; i += 1) {
          ctx.lineTo(pts[i].x, pts[i].y);
        }
        ctx.closePath();
        ctx.fillStyle =
          land.kind === 'country_highlight' ? palette.zambiaHighlight : palette.continentFill;
        ctx.fill();
        ctx.strokeStyle = palette.continentStroke;
        ctx.lineWidth = land.kind === 'country_highlight' ? 1.2 : 1;
        ctx.stroke();
      }

      // Great African Lakes
      for (const lake of REGIONAL_LAKES) {
        if (zoom < lake.minZoom) continue;
        if (lake.maxZoom && zoom > lake.maxZoom) continue;
        const pts = lake.points.map(([lat, lng]) => project(lat, lng));
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        for (let i = 1; i < pts.length; i += 1) {
          ctx.lineTo(pts[i].x, pts[i].y);
        }
        ctx.closePath();
        ctx.fillStyle = palette.lakeFill;
        ctx.fill();
        ctx.strokeStyle = palette.water;
        ctx.lineWidth = 0.9;
        ctx.stroke();
      }

      // Regional Borders & Great North Highway Corridor (Lusaka -> Nakonde -> Tunduma -> Dar es Salaam)
      for (const corr of REGIONAL_CORRIDORS) {
        if (zoom < corr.minZoom) continue;
        if (corr.maxZoom && zoom > corr.maxZoom) continue;
        const pts = corr.points.map(([lat, lng]) => project(lat, lng));
        ctx.save();
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        for (let i = 1; i < pts.length; i += 1) {
          ctx.lineTo(pts[i].x, pts[i].y);
        }
        if (corr.kind === 'regional_highway') {
          ctx.strokeStyle = palette.highwayCasing;
          ctx.lineWidth = zoom >= 7 ? 4.4 : 2.8;
          ctx.stroke();
          ctx.strokeStyle = palette.highwayFill;
          ctx.lineWidth = zoom >= 7 ? 2.6 : 1.6;
          ctx.stroke();
        } else {
          ctx.strokeStyle = palette.borderLine;
          ctx.lineWidth = 1.4;
          ctx.setLineDash([6, 4]);
          ctx.stroke();
          ctx.setLineDash([]);
        }
        ctx.restore();
      }

      // World / Country Labels
      ctx.textBaseline = 'middle';
      for (const lbl of WORLD_COUNTRY_LABELS) {
        if (zoom < lbl.minZoom || zoom > lbl.maxZoom) continue;
        const p = project(lbl.lat, lbl.lng);
        if (p.x < 10 || p.x > width - 10 || p.y < 10 || p.y > height - 10) continue;
        ctx.save();
        ctx.font =
          zoom < 4.5
            ? '700 11px "Plus Jakarta Sans", system-ui, sans-serif'
            : '700 12px "Plus Jakarta Sans", system-ui, sans-serif';
        ctx.textAlign = 'center';
        const tw = ctx.measureText(lbl.text).width;
        const box: LabelBox = { x1: p.x - tw / 2 - 4, y1: p.y - 8, x2: p.x + tw / 2 + 4, y2: p.y + 8 };
        if (tryPlaceBox(box)) {
          ctx.lineWidth = 3;
          ctx.strokeStyle = palette.textHalo;
          ctx.strokeText(lbl.text, p.x, p.y);
          ctx.fillStyle = palette.textMuted;
          ctx.fillText(lbl.text, p.x, p.y);
        }
        ctx.restore();
      }

      // World & Regional City Dots + Highlighted Nakonde Hub Pin
      for (const city of WORLD_CITIES) {
        if (zoom < city.minZoom) continue;
        if (city.maxZoom && zoom > city.maxZoom) continue;
        const p = project(city.lat, city.lng);
        if (p.x < 14 || p.x > width - 14 || p.y < 14 || p.y > height - 14) continue;
        const isNakonde = city.id === 'city-nakonde-world';

        ctx.save();
        ctx.font = isNakonde
          ? '800 12px "Plus Jakarta Sans", system-ui, sans-serif'
          : '600 10.5px "Plus Jakarta Sans", system-ui, sans-serif';
        const tw = ctx.measureText(city.name).width;
        const box: LabelBox = { x1: p.x - 6, y1: p.y - 8, x2: p.x + 12 + tw, y2: p.y + 8 };
        if (isNakonde || tryPlaceBox(box)) {
          ctx.beginPath();
          ctx.arc(p.x, p.y, isNakonde ? 5 : 3.2, 0, Math.PI * 2);
          ctx.fillStyle = isNakonde ? '#1d4ed8' : '#475569';
          ctx.fill();
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 1.5;
          ctx.stroke();

          ctx.textAlign = 'left';
          ctx.lineWidth = 3;
          ctx.strokeStyle = palette.textHalo;
          ctx.strokeText(city.name, p.x + 8, p.y);
          ctx.fillStyle = isNakonde ? (night ? '#60a5fa' : '#1d4ed8') : palette.textPrimary;
          ctx.fillText(city.name, p.x + 8, p.y);
        }
        ctx.restore();
      }
    } else {
      // =========================================================================
      // LAYER B: HYPER-DETAILED NAKONDE–TUNDUMA REPLICA (Zoom 11.4 – 18.6)
      // =========================================================================
      ctx.fillStyle = palette.landBase;
      ctx.fillRect(0, 0, width, height);

      const isEditorActive = Boolean(editorState?.active);
      const draftPoly = isEditorActive ? editorState?.draftPolyline ?? null : null;
      const draftBld = isEditorActive ? editorState?.draftBuilding ?? null : null;
      const draftPlc = isEditorActive ? editorState?.draftPlace ?? null : null;

      // Resolve effective border line (using live draft if editing border)
      const effectiveBorder =
        draftPoly && draftPoly.featureType === 'border'
          ? {
              id: draftPoly.id,
              name: draftPoly.name || 'Zambia – Tanzania Border',
              kind: 'border' as const,
              minZoom: 10,
              points: draftPoly.points,
            }
          : borderLine !== undefined
            ? borderLine
            : INTERNATIONAL_BORDER_LINE;

      // Subtle Tanzania NE landmass tint north-east of the border
      const borderPts = effectiveBorder
        ? effectiveBorder.points.map(([lat, lng]) => project(lat, lng))
        : [];
      if (borderPts.length >= 2) {
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(borderPts[0].x, borderPts[0].y);
        for (let i = 1; i < borderPts.length; i += 1) {
          ctx.lineTo(borderPts[i].x, borderPts[i].y);
        }
        ctx.lineTo(width + 400, -400);
        ctx.lineTo(-400, -400);
        ctx.closePath();
        ctx.fillStyle = palette.landTanzania;
        ctx.fill();
        ctx.restore();
      }

      // Subtle metric coordinate micro-grid (keeps global GPS positions grounded anywhere on Earth)
      const gridSpacingDeg = zoom >= 16 ? 0.0025 : zoom >= 14 ? 0.005 : 0.01;
      const minLat = camera.center.lat - 0.14;
      const maxLat = camera.center.lat + 0.14;
      const minLng = camera.center.lng - 0.14;
      const maxLng = camera.center.lng + 0.14;
      ctx.save();
      ctx.strokeStyle = palette.gridLine;
      ctx.lineWidth = 1;
      ctx.beginPath();
      const startLat = Math.floor(minLat / gridSpacingDeg) * gridSpacingDeg;
      for (let lat = startLat; lat <= maxLat; lat += gridSpacingDeg) {
        const p1 = project(lat, minLng);
        const p2 = project(lat, maxLng);
        if (p1.y >= -10 && p1.y <= height + 10) {
          ctx.moveTo(0, p1.y);
          ctx.lineTo(width, p2.y);
        }
      }
      const startLng = Math.floor(minLng / gridSpacingDeg) * gridSpacingDeg;
      for (let lng = startLng; lng <= maxLng; lng += gridSpacingDeg) {
        const p1 = project(maxLat, lng);
        const p2 = project(minLat, lng);
        if (p1.x >= -10 && p1.x <= width + 10) {
          ctx.moveTo(p1.x, 0);
          ctx.lineTo(p2.x, height);
        }
      }
      ctx.stroke();
      ctx.restore();

      // Landcover polygons
      for (const poly of MAP_LANDCOVER_POLYGONS) {
        if (zoom < poly.minZoom) continue;
        const pts = poly.points.map(([lat, lng]) => project(lat, lng));
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        for (let i = 1; i < pts.length; i += 1) {
          ctx.lineTo(pts[i].x, pts[i].y);
        }
        ctx.closePath();
        if (poly.kind === 'park') ctx.fillStyle = palette.park;
        else if (poly.kind === 'campus') ctx.fillStyle = palette.campus;
        else if (poly.kind === 'industrial') ctx.fillStyle = palette.industrial;
        else ctx.fillStyle = palette.urban;
        ctx.fill();
      }

      // Optional Admin geo-referenced overlay image
      if (overlayPreview && overlayImgRef.current.img) {
        const halfLat = overlayPreview.heightKm / 222.64;
        const cosLat = Math.max(0.2, Math.cos((overlayPreview.centerLat * Math.PI) / 180));
        const halfLng = overlayPreview.widthKm / (222.64 * cosLat);
        const nw = project(overlayPreview.centerLat + halfLat, overlayPreview.centerLng - halfLng);
        const se = project(overlayPreview.centerLat - halfLat, overlayPreview.centerLng + halfLng);
        ctx.save();
        ctx.globalAlpha = Math.max(0.1, Math.min(1, overlayPreview.opacity));
        ctx.drawImage(
          overlayImgRef.current.img,
          nw.x,
          nw.y,
          Math.max(10, se.x - nw.x),
          Math.max(10, se.y - nw.y)
        );
        ctx.restore();
      }

      // Waterways & streams
      const streamWidth = Math.max(1.5, (zoom - 10) * 0.9);
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (const stream of MAP_WATERWAYS) {
        if (zoom < stream.minZoom) continue;
        const pts = stream.points.map(([lat, lng]) => project(lat, lng));
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        for (let i = 1; i < pts.length; i += 1) {
          ctx.lineTo(pts[i].x, pts[i].y);
        }
        ctx.strokeStyle = palette.water;
        ctx.lineWidth = streamWidth;
        ctx.stroke();
      }
      ctx.restore();

      // Architectural 2.5D building footprints (Hotels, Shops, Lodges, Commercial & Civic)
      const resolvedBuildings: EditableMapBuilding[] = buildings
        ? buildings.map((b) =>
            draftBld && b.id === draftBld.id
              ? {
                  ...b,
                  name: draftBld.name,
                  buildingKind: draftBld.buildingKind,
                  lat: draftBld.lat,
                  lng: draftBld.lng,
                  widthMeters: draftBld.widthMeters,
                  heightMeters: draftBld.heightMeters,
                  rotationDeg: draftBld.rotationDeg,
                  points: draftBld.points,
                }
              : b
          )
        : MAP_BUILDING_FOOTPRINTS.map((b) => ({
            ...b,
            name: b.name || '',
            buildingKind: 'commercial',
            lat: b.points[0]?.[0] ?? -9.3365,
            lng: b.points[0]?.[1] ?? 32.7702,
            widthMeters: 50,
            heightMeters: 35,
            rotationDeg: 0,
            isBuiltIn: true,
          }));

      if (draftBld && !resolvedBuildings.some((b) => b.id === draftBld.id)) {
        resolvedBuildings.push({
          id: draftBld.id,
          kind: 'building',
          name: draftBld.name,
          buildingKind: draftBld.buildingKind,
          lat: draftBld.lat,
          lng: draftBld.lng,
          widthMeters: draftBld.widthMeters,
          heightMeters: draftBld.heightMeters,
          rotationDeg: draftBld.rotationDeg,
          minZoom: 13.0,
          points: draftBld.points,
          isBuiltIn: false,
          isEdited: true,
        });
      }

      const buildingVisibleZoom = isEditorActive ? 12.6 : 13.8;
      if (zoom >= buildingVisibleZoom) {
        for (const bld of resolvedBuildings) {
          const isSelectedBld =
            isEditorActive &&
            (editorState?.selectedFeatureId === bld.id || draftBld?.id === bld.id);
          const isFeaturedType =
            bld.buildingKind === 'hotel' ||
            bld.buildingKind === 'lodge' ||
            bld.buildingKind === 'shop' ||
            bld.buildingKind === 'restaurant' ||
            !bld.isBuiltIn;
          const effMinZoom = isEditorActive
            ? 12.6
            : isFeaturedType
              ? Math.min(bld.minZoom, 14.0)
              : bld.minZoom;
          if (!isSelectedBld && zoom < effMinZoom) continue;
          if (!bld.points || bld.points.length < 3) continue;

          const pts = bld.points.map(([lat, lng]) => project(lat, lng));
          const bColors = getBuildingColors(
            bld.buildingKind,
            night,
            palette.buildingFill,
            palette.buildingStroke
          );

          ctx.beginPath();
          ctx.moveTo(pts[0].x + 2, pts[0].y + 2.5);
          for (let i = 1; i < pts.length; i += 1) {
            ctx.lineTo(pts[i].x + 2, pts[i].y + 2.5);
          }
          ctx.closePath();
          ctx.fillStyle = palette.buildingShadow;
          ctx.fill();

          ctx.beginPath();
          ctx.moveTo(pts[0].x, pts[0].y);
          for (let i = 1; i < pts.length; i += 1) {
            ctx.lineTo(pts[i].x, pts[i].y);
          }
          ctx.closePath();
          ctx.fillStyle = bColors.fill;
          ctx.fill();
          ctx.strokeStyle = isSelectedBld ? '#2563eb' : bColors.stroke;
          ctx.lineWidth = isSelectedBld ? 2.4 : 1;
          ctx.stroke();

          // Render crisp building tag on close zoom or when editing buildings
          if (
            bld.name &&
            (isSelectedBld ||
              (isFeaturedType && zoom >= 14.9) ||
              (isEditorActive && editorState?.mode === 'buildings' && zoom >= 14.2))
          ) {
            const cPx = project(bld.lat, bld.lng);
            if (cPx.x > 14 && cPx.x < width - 14 && cPx.y > 14 && cPx.y < height - 14) {
              const shortLabel =
                bld.name.length > 22 ? `${bld.name.slice(0, 20).trim()}…` : bld.name;
              ctx.save();
              ctx.font = isSelectedBld
                ? '700 10px "Plus Jakarta Sans", system-ui, sans-serif'
                : '600 9px "Plus Jakarta Sans", system-ui, sans-serif';
              const tw = ctx.measureText(shortLabel).width;
              const box: LabelBox = {
                x1: cPx.x - tw / 2 - 4,
                y1: cPx.y - 8,
                x2: cPx.x + tw / 2 + 4,
                y2: cPx.y + 8,
              };
              if (isSelectedBld || tryPlaceBox(box)) {
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                ctx.lineWidth = 3;
                ctx.strokeStyle = palette.textHalo;
                ctx.strokeText(shortLabel, cPx.x, cPx.y);
                ctx.fillStyle = isSelectedBld
                  ? '#1d4ed8'
                  : bColors.badgeBg || palette.textPrimary;
                ctx.fillText(shortLabel, cPx.x, cPx.y);
              }
              ctx.restore();
            }
          }
        }
      }

      // TAZARA Railway with sleeper hatches (dynamic Admin-editable geometry)
      const baseRailways = railways ?? MAP_RAILWAYS;
      const effectiveRailways: MapPolylineFeature[] = baseRailways.map((rail) =>
        draftPoly && draftPoly.featureType === 'railway' && draftPoly.id === rail.id
          ? {
              ...rail,
              name: draftPoly.name || rail.name,
              points: draftPoly.points,
            }
          : rail
      );
      if (
        draftPoly &&
        draftPoly.featureType === 'railway' &&
        draftPoly.points.length >= 2 &&
        !effectiveRailways.some((r) => r.id === draftPoly.id)
      ) {
        effectiveRailways.push({
          id: draftPoly.id,
          name: draftPoly.name || 'TAZARA Railway',
          kind: 'railway',
          minZoom: 10.5,
          points: draftPoly.points,
        });
      }

      ctx.save();
      for (const rail of effectiveRailways) {
        const isSelectedRail =
          isEditorActive &&
          (editorState?.selectedFeatureId === rail.id || draftPoly?.id === rail.id);
        if (!isSelectedRail && zoom < rail.minZoom) continue;
        if (rail.points.length < 2) continue;
        const pts = rail.points.map(([lat, lng]) => project(lat, lng));
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        for (let i = 1; i < pts.length; i += 1) {
          ctx.lineTo(pts[i].x, pts[i].y);
        }
        ctx.strokeStyle = isSelectedRail ? '#0284c7' : palette.railLine;
        ctx.lineWidth = zoom >= 15 ? 2.4 : 1.6;
        ctx.setLineDash([]);
        ctx.stroke();

        ctx.lineWidth = zoom >= 15 ? 6 : 4.4;
        ctx.setLineDash([1.8, zoom >= 15 ? 8 : 6]);
        ctx.stroke();
      }
      ctx.setLineDash([]);
      ctx.restore();

      // Two-pass hierarchical road network
      const zoomScaleFactor = Math.pow(1.32, zoom - 13.5);
      const roadSpecs = (kind: MapPolylineFeature['kind']) => {
        switch (kind) {
          case 'highway':
            return {
              outer: Math.max(5.5, Math.min(20, 8.5 * zoomScaleFactor)),
              inner: Math.max(3.6, Math.min(16, 6.0 * zoomScaleFactor)),
              casing: palette.highwayCasing,
              fill: palette.highwayFill,
            };
          case 'arterial':
            return {
              outer: Math.max(3.8, Math.min(14, 5.8 * zoomScaleFactor)),
              inner: Math.max(2.2, Math.min(11, 4.0 * zoomScaleFactor)),
              casing: palette.arterialCasing,
              fill: palette.arterialFill,
            };
          case 'collector':
            return {
              outer: Math.max(2.8, Math.min(11, 4.4 * zoomScaleFactor)),
              inner: Math.max(1.6, Math.min(8.5, 2.9 * zoomScaleFactor)),
              casing: palette.collectorCasing,
              fill: palette.collectorFill,
            };
          case 'local':
            return {
              outer: Math.max(2.0, Math.min(8.5, 3.2 * zoomScaleFactor)),
              inner: Math.max(1.2, Math.min(6.6, 2.0 * zoomScaleFactor)),
              casing: palette.localCasing,
              fill: palette.localFill,
            };
          default:
            return {
              outer: Math.max(1.4, Math.min(5, 2.0 * zoomScaleFactor)),
              inner: Math.max(0.9, Math.min(3.4, 1.3 * zoomScaleFactor)),
              casing: palette.localCasing,
              fill: palette.trackFill,
            };
        }
      };

      const drawOrder: MapPolylineFeature['kind'][] = [
        'track',
        'local',
        'collector',
        'arterial',
        'highway',
      ];
      const baseRoads = roads ?? MAP_ROADS;
      const effectiveRoads: MapPolylineFeature[] = baseRoads.map((r) =>
        draftPoly && draftPoly.featureType === 'road' && draftPoly.id === r.id
          ? {
              ...r,
              name: draftPoly.name || r.name,
              shield: draftPoly.shield || undefined,
              kind: draftPoly.roadKind,
              points: draftPoly.points,
            }
          : r
      );
      if (
        draftPoly &&
        draftPoly.featureType === 'road' &&
        draftPoly.points.length >= 2 &&
        !effectiveRoads.some((r) => r.id === draftPoly.id)
      ) {
        effectiveRoads.push({
          id: draftPoly.id,
          name: draftPoly.name,
          shield: draftPoly.shield,
          kind: draftPoly.roadKind,
          minZoom: 10,
          points: draftPoly.points,
        });
      }
      const visibleRoads = effectiveRoads.filter(
        (r) =>
          r.points.length >= 2 &&
          (zoom >= r.minZoom ||
            (isEditorActive &&
              (editorState?.mode === 'roads' ||
                editorState?.selectedFeatureId === r.id ||
                draftPoly?.id === r.id)))
      );

      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      for (const kind of drawOrder) {
        const spec = roadSpecs(kind);
        for (const road of visibleRoads) {
          if (road.kind !== kind) continue;
          const pts = road.points.map(([lat, lng]) => project(lat, lng));
          ctx.beginPath();
          ctx.moveTo(pts[0].x, pts[0].y);
          for (let i = 1; i < pts.length; i += 1) {
            ctx.lineTo(pts[i].x, pts[i].y);
          }
          ctx.strokeStyle = spec.casing;
          ctx.lineWidth = spec.outer;
          ctx.stroke();
        }
      }

      for (const kind of drawOrder) {
        const spec = roadSpecs(kind);
        for (const road of visibleRoads) {
          if (road.kind !== kind) continue;
          const pts = road.points.map(([lat, lng]) => project(lat, lng));
          ctx.beginPath();
          ctx.moveTo(pts[0].x, pts[0].y);
          for (let i = 1; i < pts.length; i += 1) {
            ctx.lineTo(pts[i].x, pts[i].y);
          }
          ctx.strokeStyle = spec.fill;
          ctx.lineWidth = spec.inner;
          ctx.stroke();
        }
      }
      ctx.restore();

      // International Border Line
      if (borderPts.length >= 2) {
        ctx.save();
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        ctx.moveTo(borderPts[0].x, borderPts[0].y);
        for (let i = 1; i < borderPts.length; i += 1) {
          ctx.lineTo(borderPts[i].x, borderPts[i].y);
        }
        ctx.strokeStyle = palette.borderHalo;
        ctx.lineWidth = 5;
        ctx.stroke();

        ctx.strokeStyle = palette.borderLine;
        ctx.lineWidth = 1.8;
        ctx.setLineDash([8, 4, 2, 4]);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();
      }

      // Highway shields, street names, area labels & POIs
      ctx.textBaseline = 'middle';

      for (const road of visibleRoads) {
        if (!road.shield) continue;
        const midIdx = Math.floor(road.points.length / 2);
        const [lat, lng] = road.points[midIdx];
        const p = project(lat, lng);
        if (p.x < 24 || p.x > width - 24 || p.y < 24 || p.y > height - 24) continue;
        const box: LabelBox = { x1: p.x - 16, y1: p.y - 10, x2: p.x + 16, y2: p.y + 10 };
        if (!tryPlaceBox(box)) continue;

        ctx.save();
        ctx.fillStyle = palette.shieldBg;
        ctx.strokeStyle = palette.shieldBorder;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.roundRect(p.x - 13, p.y - 8, 26, 16, 4);
        ctx.fill();
        ctx.stroke();
        ctx.font = '700 9.5px "Plus Jakarta Sans", system-ui, sans-serif';
        ctx.fillStyle = palette.shieldText;
        ctx.textAlign = 'center';
        ctx.fillText(road.shield, p.x, p.y + 0.5);
        ctx.restore();
      }

      if (zoom >= 13.3) {
        ctx.save();
        ctx.textAlign = 'center';
        for (const road of visibleRoads) {
          if (!road.name) continue;
          if (road.kind === 'local' && zoom < 14.6) continue;
          const segIdx = Math.min(road.points.length - 2, Math.floor(road.points.length * 0.45));
          const p1 = project(road.points[segIdx][0], road.points[segIdx][1]);
          const p2 = project(road.points[segIdx + 1][0], road.points[segIdx + 1][1]);
          const mx = (p1.x + p2.x) / 2;
          const my = (p1.y + p2.y) / 2;
          if (mx < 30 || mx > width - 30 || my < 24 || my > height - 24) continue;
          const segLen = Math.hypot(p2.x - p1.x, p2.y - p1.y);
          if (segLen < 34) continue;

          let angle = Math.atan2(p2.y - p1.y, p2.x - p1.x);
          if (angle > Math.PI / 2 || angle < -Math.PI / 2) angle += Math.PI;
          const fontSize = road.kind === 'highway' ? 11 : road.kind === 'arterial' ? 10 : 9.5;
          ctx.font = `600 ${fontSize}px "Plus Jakarta Sans", system-ui, sans-serif`;
          const tw = ctx.measureText(road.name).width;
          const box: LabelBox = { x1: mx - tw / 2 - 4, y1: my - 9, x2: mx + tw / 2 + 4, y2: my + 9 };
          if (!tryPlaceBox(box)) continue;

          ctx.save();
          ctx.translate(mx, my);
          ctx.rotate(angle);
          ctx.lineWidth = 3.2;
          ctx.strokeStyle = palette.textHalo;
          ctx.strokeText(road.name, 0, 0);
          ctx.fillStyle = palette.textPrimary;
          ctx.fillText(road.name, 0, 0);
          ctx.restore();
        }
        ctx.restore();
      }

      for (const lbl of MAP_AREA_LABELS) {
        if (zoom < lbl.minZoom) continue;
        if (lbl.maxZoom && zoom > lbl.maxZoom) continue;
        const p = project(lbl.lat, lbl.lng);
        if (p.x < 16 || p.x > width - 16 || p.y < 16 || p.y > height - 16) continue;

        ctx.save();
        ctx.textAlign = 'center';
        if (lbl.kind === 'country') ctx.font = '700 12px "Plus Jakarta Sans", system-ui, sans-serif';
        else if (lbl.kind === 'town') ctx.font = '800 15px "Plus Jakarta Sans", system-ui, sans-serif';
        else if (lbl.kind === 'water') ctx.font = 'italic 600 10px "Plus Jakarta Sans", system-ui, sans-serif';
        else ctx.font = '700 11px "Plus Jakarta Sans", system-ui, sans-serif';

        const tw = ctx.measureText(lbl.text).width;
        const box: LabelBox = { x1: p.x - tw / 2 - 4, y1: p.y - 9, x2: p.x + tw / 2 + 4, y2: p.y + 9 };
        if (tryPlaceBox(box)) {
          ctx.lineWidth = lbl.kind === 'town' ? 4 : 3;
          ctx.strokeStyle = palette.textHalo;
          ctx.strokeText(lbl.text, p.x, p.y);
          ctx.fillStyle =
            lbl.kind === 'water'
              ? palette.textWater
              : lbl.kind === 'country' || lbl.kind === 'zone'
                ? palette.textMuted
                : palette.textPrimary;
          ctx.fillText(lbl.text, p.x, p.y);
        }
        ctx.restore();
      }

      const priorityIds = new Set([
        'nakonde-border-post',
        'tunduma-border-side',
        'nakonde-market',
        'nakonde-bus-station',
        'nakonde-district-hospital',
        'shoprite-nakonde',
        'nakonde-police-station',
        'total-fuel-nakonde',
        'nakonde-truck-park',
        'nakonde-railway-station',
        'tazara-nakonde-station',
        'zanaco-nakonde',
        'wulondo-checkpoint',
        'tunduma-town-center',
      ]);

      const effectivePlaces: NakondePlace[] = places.map((p) =>
        draftPlc && p.id === draftPlc.id
          ? {
              ...p,
              name: draftPlc.name || p.name,
              category: (draftPlc.category || p.category) as NakondePlace['category'],
              lat: draftPlc.lat,
              lng: draftPlc.lng,
            }
          : p
      );
      if (draftPlc && !effectivePlaces.some((p) => p.id === draftPlc.id)) {
        effectivePlaces.unshift({
          id: draftPlc.id,
          name: draftPlc.name || 'New Place',
          category: (draftPlc.category || 'Community') as NakondePlace['category'],
          lat: draftPlc.lat,
          lng: draftPlc.lng,
          zone: 'town',
          description: 'Draft map place',
          isCustom: true,
        });
      }

      const orderedPlaces = [...effectivePlaces].sort((a, b) => {
        const aSelected = draftPlc?.id === a.id || editorState?.selectedFeatureId === a.id ? -1 : 0;
        const bSelected = draftPlc?.id === b.id || editorState?.selectedFeatureId === b.id ? -1 : 0;
        if (aSelected !== bSelected) return aSelected - bSelected;
        const aPrio = priorityIds.has(a.id) ? 0 : 1;
        const bPrio = priorityIds.has(b.id) ? 0 : 1;
        return aPrio - bPrio;
      });

      const maxPoiCount =
        isEditorActive || showAllLandmarks || zoom >= 15.2 ? 90 : zoom >= 13.8 ? 28 : 14;
      let renderedPois = 0;

      for (const place of orderedPlaces) {
        if (renderedPois >= maxPoiCount) break;
        const isSelectedPlace =
          isEditorActive &&
          (draftPlc?.id === place.id || editorState?.selectedFeatureId === place.id);
        const isPrio = priorityIds.has(place.id) || Boolean(place.isCustom);
        if (!isSelectedPlace && !isEditorActive && !isPrio && !showAllLandmarks && zoom < 14.1) {
          continue;
        }

        const p = project(place.lat, place.lng);
        if (p.x < 18 || p.x > width - 18 || p.y < 18 || p.y > height - 18) continue;

        const labelText =
          place.name.length > 26 ? `${place.name.slice(0, 24).trim()}…` : place.name;
        ctx.font = isSelectedPlace
          ? '700 11px "Plus Jakarta Sans", system-ui, sans-serif'
          : '600 10.5px "Plus Jakarta Sans", system-ui, sans-serif';
        const tw = ctx.measureText(labelText).width;

        const box: LabelBox = { x1: p.x - 10, y1: p.y - 9, x2: p.x + 14 + tw, y2: p.y + 9 };
        if (!isSelectedPlace && !tryPlaceBox(box)) continue;

        const { bg, glyph } = getPoiColor(place.category, night);
        renderedPois += 1;

        ctx.save();
        if (isSelectedPlace) {
          ctx.beginPath();
          ctx.arc(p.x, p.y, 14, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(37, 99, 235, 0.22)';
          ctx.fill();
          ctx.strokeStyle = '#2563eb';
          ctx.lineWidth = 2;
          ctx.stroke();
        }
        ctx.beginPath();
        ctx.arc(p.x, p.y, isSelectedPlace ? 8.5 : 7, 0, Math.PI * 2);
        ctx.fillStyle = isSelectedPlace ? '#1d4ed8' : bg;
        ctx.fill();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.6;
        ctx.stroke();

        ctx.font = '700 8px "Plus Jakarta Sans", system-ui, sans-serif';
        ctx.fillStyle = '#ffffff';
        ctx.textAlign = 'center';
        ctx.fillText(glyph, p.x, p.y + 0.5);

        ctx.font = isSelectedPlace
          ? '700 11px "Plus Jakarta Sans", system-ui, sans-serif'
          : '600 10.5px "Plus Jakarta Sans", system-ui, sans-serif';
        ctx.textAlign = 'left';
        ctx.lineWidth = 3.2;
        ctx.strokeStyle = palette.textHalo;
        ctx.strokeText(labelText, p.x + 11, p.y + 0.5);
        ctx.fillStyle = isSelectedPlace ? '#1d4ed8' : night ? '#cbd5e1' : '#3c4043';
        ctx.fillText(labelText, p.x + 11, p.y + 0.5);
        ctx.restore();
      }
    }

    // =========================================================================
    // LAYER C: ALWAYS-ACTIVE OVERLAYS (Works seamlessly at BOTH World & Nakonde zoom!)
    // =========================================================================

    // Embedded Area Preview Circle
    if (embeddedAreaPreview) {
      const centerPx = project(embeddedAreaPreview.lat, embeddedAreaPreview.lng);
      const mpp = metersPerPixelAtLat(embeddedAreaPreview.lat, zoom);
      const radiusPx = Math.max(12, embeddedAreaPreview.radiusMeters / Math.max(0.05, mpp));
      ctx.save();
      ctx.beginPath();
      ctx.arc(centerPx.x, centerPx.y, radiusPx, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(37, 99, 235, 0.14)';
      ctx.fill();
      ctx.strokeStyle = '#2563eb';
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 4]);
      ctx.stroke();
      ctx.restore();
    }

    // GPS Accuracy Halo
    if (userLocation) {
      const userPx = project(userLocation.lat, userLocation.lng);
      const mpp = metersPerPixelAtLat(userLocation.lat, zoom);
      const accuracyM =
        gpsAccuracyMeters && gpsAccuracyMeters > 0 ? Math.min(280, gpsAccuracyMeters) : 28;
      const radiusPx = Math.max(14, Math.min(110, accuracyM / Math.max(0.05, mpp)));
      ctx.save();
      ctx.beginPath();
      ctx.arc(userPx.x, userPx.y, radiusPx, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(26, 115, 232, 0.13)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(26, 115, 232, 0.35)';
      ctx.lineWidth = 1.25;
      ctx.stroke();
      ctx.restore();
    }

    // Live Movement Breadcrumb Trail
    if (movementTrail.length >= 2) {
      const trailPts = movementTrail.map((p) => project(p.lat, p.lng));
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(trailPts[0].x, trailPts[0].y);
      for (let i = 1; i < trailPts.length; i += 1) {
        ctx.lineTo(trailPts[i].x, trailPts[i].y);
      }
      ctx.strokeStyle = 'rgba(26, 115, 232, 0.25)';
      ctx.lineWidth = 7;
      ctx.stroke();

      ctx.strokeStyle = '#1a73e8';
      ctx.lineWidth = 3;
      ctx.setLineDash([2, 7]);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }

    // Active Navigation Route Polyline (fed from Google Routes API v2 or local corridor fallback)
    if (routePoints.length >= 2) {
      const rPts = routePoints.map((p) => project(p.lat, p.lng));
      const outerColor = isTripStarted ? '#14532d' : '#1e3a8a';
      const innerColor = isTripStarted ? '#16a34a' : '#1a73e8';

      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(rPts[0].x, rPts[0].y);
      for (let i = 1; i < rPts.length; i += 1) {
        ctx.lineTo(rPts[i].x, rPts[i].y);
      }
      ctx.strokeStyle = 'rgba(255,255,255,0.92)';
      ctx.lineWidth = 10;
      ctx.stroke();

      ctx.strokeStyle = outerColor;
      ctx.lineWidth = 7;
      ctx.stroke();

      ctx.strokeStyle = innerColor;
      ctx.lineWidth = 4.6;
      ctx.stroke();
      ctx.restore();
    }

    // =========================================================================
    // LAYER D: ADMIN CARTOGRAPHY EDITOR INTERACTIVE OVERLAY (Vertices & Handles)
    // =========================================================================
    if (editorState?.active) {
      // 1. Draft Polyline selection halo & draggable numbered vertices
      const dp = editorState.draftPolyline;
      if (dp && dp.points.length >= 1) {
        const dPts = dp.points.map(([lat, lng]) => project(lat, lng));
        ctx.save();
        if (dPts.length >= 2) {
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          ctx.beginPath();
          ctx.moveTo(dPts[0].x, dPts[0].y);
          for (let i = 1; i < dPts.length; i += 1) {
            ctx.lineTo(dPts[i].x, dPts[i].y);
          }
          ctx.strokeStyle = 'rgba(37, 99, 235, 0.30)';
          ctx.lineWidth = 12;
          ctx.stroke();

          ctx.strokeStyle = '#2563eb';
          ctx.lineWidth = 2.5;
          ctx.setLineDash([6, 4]);
          ctx.stroke();
          ctx.setLineDash([]);
        }

        for (let i = 0; i < dPts.length; i += 1) {
          const pt = dPts[i];
          const isSel = editorState.selectedVertexIndex === i;
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, isSel ? 9.5 : 7.5, 0, Math.PI * 2);
          ctx.fillStyle = isSel ? '#f59e0b' : '#ffffff';
          ctx.fill();
          ctx.strokeStyle = isSel ? '#78350f' : '#1d4ed8';
          ctx.lineWidth = isSel ? 2.5 : 2;
          ctx.stroke();

          ctx.font = '800 8.5px "Plus Jakarta Sans", system-ui, sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillStyle = isSel ? '#ffffff' : '#1e3a8a';
          ctx.fillText(String(i + 1), pt.x, pt.y + 0.5);
        }
        ctx.restore();
      }

      // 2. Draft Building selection outline & center move handle
      const dbld = editorState.draftBuilding;
      if (dbld && dbld.points.length >= 3) {
        const bPts = dbld.points.map(([lat, lng]) => project(lat, lng));
        const cPx = project(dbld.lat, dbld.lng);
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(bPts[0].x, bPts[0].y);
        for (let i = 1; i < bPts.length; i += 1) {
          ctx.lineTo(bPts[i].x, bPts[i].y);
        }
        ctx.closePath();
        ctx.strokeStyle = '#2563eb';
        ctx.lineWidth = 2.6;
        ctx.setLineDash([5, 3]);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.beginPath();
        ctx.arc(cPx.x, cPx.y, 7.5, 0, Math.PI * 2);
        ctx.fillStyle = '#2563eb';
        ctx.fill();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.restore();
      }
    }

    ctx.restore();
  }, [
    camera,
    viewport.width,
    viewport.height,
    theme,
    places,
    roads,
    railways,
    borderLine,
    buildings,
    editorState,
    showAllLandmarks,
    userLocation,
    gpsAccuracyMeters,
    movementTrail,
    routePoints,
    isTripStarted,
    embeddedAreaPreview,
    overlayPreview,
  ]);

  return (
    <canvas
      ref={canvasRef}
      style={{ width: viewport.width, height: viewport.height }}
      className="block w-full h-full select-none"
      aria-label="Independent B-Express World & Nakonde Cartographic Map"
    />
  );
}
