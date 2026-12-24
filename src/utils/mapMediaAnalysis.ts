import type {
  CustomMapPlaceKind,
  Extracted3DBuilding,
  ExtractedRoadLine,
  MapOverlayType,
  NakondeCategory,
} from '../types';

export interface CompressedMapImage {
  dataUrl: string;
  width: number;
  height: number;
  aspectRatio: number;
}

export interface AnalyzedPlaceCandidate {
  name: string;
  category: NakondeCategory;
  kind: CustomMapPlaceKind;
  lat: number;
  lng: number;
  radiusMeters?: number;
  description: string;
}

export interface MapMediaAnalysisResult {
  summary: string;
  buildings: Extracted3DBuilding[];
  roads: ExtractedRoadLine[];
  places: AnalyzedPlaceCandidate[];
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not decode image file.'));
    img.src = src;
  });
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Could not read uploaded file.'));
    reader.readAsDataURL(file);
  });
}

/**
 * Resize and JPEG-compress an uploaded aerial photo or reference map picture so it stays
 * crisp on the WebGL map while fitting comfortably under Firestore's document size limits.
 */
export async function compressMapImageFile(
  file: File,
  maxDimension = 1024,
  quality = 0.78
): Promise<CompressedMapImage> {
  const rawUrl = await readFileAsDataUrl(file);
  const img = await loadImageElement(rawUrl);
  const scale = Math.min(1, maxDimension / Math.max(img.width || 1, img.height || 1));
  const targetW = Math.max(120, Math.round((img.width || 800) * scale));
  const targetH = Math.max(90, Math.round((img.height || 600) * scale));

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Browser canvas unavailable.');
  }
  ctx.drawImage(img, 0, 0, targetW, targetH);

  let q = quality;
  let dataUrl = canvas.toDataURL('image/jpeg', q);
  while (dataUrl.length > 420000 && q > 0.42) {
    q -= 0.08;
    dataUrl = canvas.toDataURL('image/jpeg', q);
  }
  if (dataUrl.length > 440000) {
    const smallCanvas = document.createElement('canvas');
    smallCanvas.width = Math.round(targetW * 0.72);
    smallCanvas.height = Math.round(targetH * 0.72);
    const sctx = smallCanvas.getContext('2d');
    if (sctx) {
      sctx.drawImage(canvas, 0, 0, smallCanvas.width, smallCanvas.height);
      dataUrl = smallCanvas.toDataURL('image/jpeg', 0.65);
    }
  }

  return {
    dataUrl,
    width: targetW,
    height: targetH,
    aspectRatio: targetW / Math.max(1, targetH),
  };
}

/**
 * Extract 1–3 crisp JPEG keyframes directly from an uploaded drone video (MP4/WebM/MOV)
 * inside the browser without uploading large raw video files.
 */
export async function extractDroneVideoKeyframes(
  videoFile: File,
  maxFrames = 3
): Promise<string[]> {
  const objectUrl = URL.createObjectURL(videoFile);
  try {
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';
    video.src = objectUrl;

    await new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(
        () => reject(new Error('Timed out reading drone video metadata.')),
        12000
      );
      video.onloadedmetadata = () => {
        window.clearTimeout(timer);
        resolve();
      };
      video.onerror = () => {
        window.clearTimeout(timer);
        reject(new Error('Unsupported video codec. Please upload MP4/WebM or an aerial photo.'));
      };
    });

    const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 1;
    const count = duration >= 4 ? Math.min(3, Math.max(1, maxFrames)) : 1;
    const sampleTimes =
      count === 1
        ? [Math.min(duration * 0.35, Math.max(0, duration - 0.1))]
        : [duration * 0.18, duration * 0.5, duration * 0.82];

    const maxDim = 960;
    const vw = video.videoWidth || 960;
    const vh = video.videoHeight || 540;
    const scale = Math.min(1, maxDim / Math.max(vw, vh));
    const cw = Math.max(160, Math.round(vw * scale));
    const ch = Math.max(90, Math.round(vh * scale));

    const canvas = document.createElement('canvas');
    canvas.width = cw;
    canvas.height = ch;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Browser canvas unavailable.');

    const frames: string[] = [];
    for (const t of sampleTimes) {
      await new Promise<void>((resolve) => {
        const done = () => resolve();
        const fallback = window.setTimeout(done, 3500);
        video.onseeked = () => {
          window.clearTimeout(fallback);
          resolve();
        };
        try {
          video.currentTime = Math.min(Math.max(0, t), Math.max(0, duration - 0.05));
        } catch {
          window.clearTimeout(fallback);
          resolve();
        }
      });

      ctx.drawImage(video, 0, 0, cw, ch);
      let q = 0.76;
      let dataUrl = canvas.toDataURL('image/jpeg', q);
      while (dataUrl.length > 380000 && q > 0.45) {
        q -= 0.08;
        dataUrl = canvas.toDataURL('image/jpeg', q);
      }
      frames.push(dataUrl);
    }

    if (frames.length === 0) {
      throw new Error('Could not extract frames from drone video.');
    }
    return frames;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export async function analyzeUploadedMapMedia(params: {
  mode: MapOverlayType;
  frames: string[];
  centerLat: number;
  centerLng: number;
  widthMeters: number;
  heightMeters: number;
  rotationDeg: number;
  areaHint: string;
  idToken: string;
}): Promise<MapMediaAnalysisResult> {
  const res = await fetch('/api/analyze-map-media', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${params.idToken}`,
    },
    body: JSON.stringify({
      mode: params.mode,
      frames: params.frames.slice(0, 3),
      centerLat: params.centerLat,
      centerLng: params.centerLng,
      widthMeters: params.widthMeters,
      heightMeters: params.heightMeters,
      rotationDeg: params.rotationDeg,
      areaHint: params.areaHint,
    }),
  });

  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    error?: string;
    summary?: string;
    buildings?: Extracted3DBuilding[];
    roads?: ExtractedRoadLine[];
    places?: AnalyzedPlaceCandidate[];
  };

  if (!res.ok || !data.ok) {
    throw new Error(data.error || 'Could not analyze uploaded map media.');
  }

  return {
    summary: data.summary || 'Aerial/map features extracted.',
    buildings: Array.isArray(data.buildings) ? data.buildings : [],
    roads: Array.isArray(data.roads) ? data.roads : [],
    places: Array.isArray(data.places) ? data.places : [],
  };
}
