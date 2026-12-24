import {
  projectLatLngToPixel,
  type MapCameraState,
  type ViewportSize,
} from './mapProjection';

export interface LatLngPosition {
  lat: number;
  lng: number;
}

export interface ImperativeMarkerOptions {
  durationMs?: number;
  heading?: number;
  rotationDeg?: number;
  /** Optional anchor CSS offset; defaults to center (-50%, -50%) */
  anchorTransform?: string;
}

function normalizeHeading(deg: number): number {
  if (!Number.isFinite(deg)) return 0;
  return ((deg % 360) + 360) % 360;
}

function shortestAngleDelta(fromDeg: number, toDeg: number): number {
  return ((toDeg - fromDeg + 540) % 360) - 180;
}

function easeOutCubic(t: number): number {
  const clamped = Math.max(0, Math.min(1, t));
  return 1 - Math.pow(1 - clamped, 3);
}

/**
 * Imperative Map Marker Controller with explicit `setPosition(coords, options)` and `setZoomScale(scale)`.
 *
 * Updates the marker DOM element's GPU-accelerated CSS transform (`translate3d` + inverse zoom scale)
 * and live compass orientation beam (`rotate(deg)`) directly via `requestAnimationFrame` without
 * triggering React re-renders. Because both the static map and markers share the exact same Web Mercator
 * coordinate stage, pins stay locked to their geographic coordinates with zero drift across any zoom level.
 */
export class ImperativeMapMarker {
  readonly id: string;
  private element: HTMLElement | null = null;
  private iconElement: HTMLElement | null = null;
  private compassElement: HTMLElement | null = null;
  private camera: MapCameraState;
  private viewport: ViewportSize;
  private zoomScale = 1;
  private anchorTransform: string;

  private currentLat: number;
  private currentLng: number;
  private currentHeading: number;
  private currentRotationDeg: number;

  private startLat: number;
  private startLng: number;
  private startHeading: number;
  private startRotationDeg: number;

  private targetLat: number;
  private targetLng: number;
  private targetHeading: number;
  private targetRotationDeg: number;

  private animStartMs = 0;
  private animDurationMs = 650;
  private rafId: number | null = null;

  constructor(
    id: string,
    initialPosition: LatLngPosition,
    camera: MapCameraState,
    viewport: ViewportSize,
    options?: ImperativeMarkerOptions,
    zoomScale = 1
  ) {
    this.id = id;
    this.camera = camera;
    this.viewport = viewport;
    this.zoomScale = Math.max(0.5, zoomScale);
    this.anchorTransform = options?.anchorTransform ?? 'translate(-50%, -50%)';
    this.animDurationMs = options?.durationMs ?? 650;

    const initHeading = normalizeHeading(options?.heading ?? 0);
    const initRotation = normalizeHeading(options?.rotationDeg ?? initHeading);
    this.currentLat = initialPosition.lat;
    this.currentLng = initialPosition.lng;
    this.currentHeading = initHeading;
    this.currentRotationDeg = initRotation;
    this.startLat = initialPosition.lat;
    this.startLng = initialPosition.lng;
    this.startHeading = initHeading;
    this.startRotationDeg = initRotation;
    this.targetLat = initialPosition.lat;
    this.targetLng = initialPosition.lng;
    this.targetHeading = initHeading;
    this.targetRotationDeg = initRotation;
  }

  /** Attaches live DOM nodes for the marker root, vehicle silhouette, and rotating compass cone. */
  attachElement(
    el: HTMLElement | null,
    iconEl?: HTMLElement | null,
    compassEl?: HTMLElement | null
  ): void {
    this.element = el;
    this.iconElement = iconEl ?? null;
    this.compassElement = compassEl ?? null;
    if (el) {
      this.applyDomTransform(
        this.currentLat,
        this.currentLng,
        this.currentHeading,
        this.currentRotationDeg
      );
    }
  }

  /** Updates the camera or container pixel viewport and immediately re-projects without restarting motion. */
  setViewport(camera: MapCameraState, viewport: ViewportSize): void {
    this.camera = camera;
    this.viewport = viewport;
    this.applyDomTransform(
      this.currentLat,
      this.currentLng,
      this.currentHeading,
      this.currentRotationDeg
    );
  }

  /** Counter-scales the marker visual size when the synchronized static-map stage zooms in/out. */
  setZoomScale(scale: number): void {
    const safeScale = Math.max(0.5, Number.isFinite(scale) ? scale : 1);
    if (Math.abs(safeScale - this.zoomScale) < 0.001) return;
    this.zoomScale = safeScale;
    this.applyDomTransform(
      this.currentLat,
      this.currentLng,
      this.currentHeading,
      this.currentRotationDeg
    );
  }

  /** Returns the marker's current interpolated position. */
  getPosition(): LatLngPosition {
    return { lat: this.currentLat, lng: this.currentLng };
  }

  /**
   * Dynamically updates the marker's geographic position, heading, and live compass rotation
   * smoothly using GPU-accelerated DOM transforms without triggering React re-renders.
   */
  setPosition(
    nextPosition: LatLngPosition,
    options?: {
      heading?: number;
      rotationDeg?: number;
      durationMs?: number;
      immediate?: boolean;
    }
  ): void {
    if (!Number.isFinite(nextPosition.lat) || !Number.isFinite(nextPosition.lng)) {
      return;
    }

    const nextHeading =
      typeof options?.heading === 'number' && Number.isFinite(options.heading)
        ? normalizeHeading(options.heading)
        : this.targetHeading;

    const nextRotation =
      typeof options?.rotationDeg === 'number' && Number.isFinite(options.rotationDeg)
        ? normalizeHeading(options.rotationDeg)
        : typeof options?.heading === 'number' && Number.isFinite(options.heading)
          ? nextHeading
          : this.targetRotationDeg;

    const latDelta = Math.abs(this.targetLat - nextPosition.lat);
    const lngDelta = Math.abs(this.targetLng - nextPosition.lng);
    const headingDelta = Math.abs(shortestAngleDelta(this.targetHeading, nextHeading));
    const rotationDelta = Math.abs(shortestAngleDelta(this.targetRotationDeg, nextRotation));

    // Skip sub-10cm GPS noise unless heading or compass rotation changed visibly
    if (
      !options?.immediate &&
      latDelta < 1e-6 &&
      lngDelta < 1e-6 &&
      headingDelta < 2 &&
      rotationDelta < 2
    ) {
      return;
    }

    // Snap immediately on huge relocations (> ~5 km) or explicit immediate flag
    if (options?.immediate || latDelta > 0.05 || lngDelta > 0.05) {
      this.cancelAnimation();
      this.startLat = nextPosition.lat;
      this.startLng = nextPosition.lng;
      this.startHeading = nextHeading;
      this.startRotationDeg = nextRotation;
      this.targetLat = nextPosition.lat;
      this.targetLng = nextPosition.lng;
      this.targetHeading = nextHeading;
      this.targetRotationDeg = nextRotation;
      this.currentLat = nextPosition.lat;
      this.currentLng = nextPosition.lng;
      this.currentHeading = nextHeading;
      this.currentRotationDeg = nextRotation;
      this.applyDomTransform(
        this.currentLat,
        this.currentLng,
        this.currentHeading,
        this.currentRotationDeg
      );
      return;
    }

    this.startLat = this.currentLat;
    this.startLng = this.currentLng;
    this.startHeading = this.currentHeading;
    this.startRotationDeg = this.currentRotationDeg;
    this.targetLat = nextPosition.lat;
    this.targetLng = nextPosition.lng;
    this.targetHeading = nextHeading;
    this.targetRotationDeg = nextRotation;
    this.animStartMs = performance.now();
    // Use faster snappier duration when only compass rotation changed while stationary
    this.animDurationMs =
      options?.durationMs ?? (latDelta < 1e-5 && lngDelta < 1e-5 ? 240 : 650);

    this.startAnimationLoop();
  }

  private startAnimationLoop(): void {
    if (this.rafId !== null) return;

    const tick = (frameNow: number) => {
      const elapsed = frameNow - this.animStartMs;
      const progress = this.animDurationMs > 0 ? elapsed / this.animDurationMs : 1;

      if (progress < 1) {
        const eased = easeOutCubic(progress);
        this.currentLat = this.startLat + (this.targetLat - this.startLat) * eased;
        this.currentLng = this.startLng + (this.targetLng - this.startLng) * eased;
        this.currentHeading = normalizeHeading(
          this.startHeading + shortestAngleDelta(this.startHeading, this.targetHeading) * eased
        );
        this.currentRotationDeg = normalizeHeading(
          this.startRotationDeg +
            shortestAngleDelta(this.startRotationDeg, this.targetRotationDeg) * eased
        );
        this.applyDomTransform(
          this.currentLat,
          this.currentLng,
          this.currentHeading,
          this.currentRotationDeg
        );
        this.rafId = requestAnimationFrame(tick);
      } else {
        this.currentLat = this.targetLat;
        this.currentLng = this.targetLng;
        this.currentHeading = this.targetHeading;
        this.currentRotationDeg = this.targetRotationDeg;
        this.applyDomTransform(
          this.currentLat,
          this.currentLng,
          this.currentHeading,
          this.currentRotationDeg
        );
        this.rafId = null;
      }
    };

    this.rafId = requestAnimationFrame(tick);
  }

  private applyDomTransform(lat: number, lng: number, heading: number, rotationDeg: number): void {
    if (!this.element) return;
    const pixel = projectLatLngToPixel(lat, lng, this.camera, this.viewport);
    if (!pixel.inBounds) {
      this.element.style.visibility = 'hidden';
      return;
    }
    const invScale = 1 / Math.max(0.5, this.zoomScale);
    this.element.style.visibility = 'visible';
    this.element.style.transform = `translate3d(${pixel.x.toFixed(2)}px, ${pixel.y.toFixed(2)}px, 0) scale(${invScale.toFixed(4)}) ${this.anchorTransform}`;

    if (this.iconElement) {
      // Keep vehicles standing 100% upright on top of the map (zero diagonal slanting).
      // Flip cleanly left/right based on east/west heading while the ground compass cone shows exact 360° bearing.
      const orientAngle = normalizeHeading(rotationDeg || heading);
      const facingWest = orientAngle > 180 && orientAngle < 360;
      this.iconElement.style.transform = facingWest ? 'scaleX(-1)' : 'scaleX(1)';
    }

    if (this.compassElement) {
      this.compassElement.style.transform = `rotate(${rotationDeg.toFixed(1)}deg)`;
    }
  }

  private cancelAnimation(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  destroy(): void {
    this.cancelAnimation();
    this.element = null;
    this.iconElement = null;
    this.compassElement = null;
  }
}

/**
 * Registry that manages imperative `ImperativeMapMarker` instances keyed by user/vehicle ID.
 * Stored in a React `useRef` so calling `registry.setPosition(id, coords, { rotationDeg })` and
 * `registry.setZoomScale(scale)` updates markers at 60fps directly on the DOM without React re-renders.
 */
export class ImperativeMarkerRegistry {
  private markers = new Map<string, ImperativeMapMarker>();
  private camera: MapCameraState;
  private viewport: ViewportSize;
  private zoomScale = 1;

  constructor(camera: MapCameraState, viewport: ViewportSize) {
    this.camera = camera;
    this.viewport = viewport;
  }

  updateViewport(camera: MapCameraState, viewport: ViewportSize): void {
    this.camera = camera;
    this.viewport = viewport;
    for (const marker of this.markers.values()) {
      marker.setViewport(camera, viewport);
    }
  }

  setZoomScale(scale: number): void {
    this.zoomScale = Math.max(0.5, Number.isFinite(scale) ? scale : 1);
    for (const marker of this.markers.values()) {
      marker.setZoomScale(this.zoomScale);
    }
  }

  ensureMarker(
    id: string,
    position: LatLngPosition,
    options?: ImperativeMarkerOptions
  ): ImperativeMapMarker {
    let marker = this.markers.get(id);
    if (!marker) {
      marker = new ImperativeMapMarker(
        id,
        position,
        this.camera,
        this.viewport,
        options,
        this.zoomScale
      );
      this.markers.set(id, marker);
    }
    return marker;
  }

  attach(
    id: string,
    element: HTMLElement | null,
    iconElement?: HTMLElement | null,
    compassElement?: HTMLElement | null
  ): void {
    const marker = this.markers.get(id);
    if (marker) {
      marker.attachElement(element, iconElement, compassElement);
    }
  }

  /** Imperatively updates a marker's live coordinates & orientation via `marker.setPosition(...)`. */
  setPosition(
    id: string,
    nextPosition: LatLngPosition,
    options?: {
      heading?: number;
      rotationDeg?: number;
      durationMs?: number;
      immediate?: boolean;
    }
  ): void {
    const marker = this.markers.get(id);
    if (marker) {
      marker.setPosition(nextPosition, options);
    }
  }

  pruneExcept(activeIds: Set<string>): void {
    for (const [id, marker] of Array.from(this.markers.entries())) {
      if (!activeIds.has(id)) {
        marker.destroy();
        this.markers.delete(id);
      }
    }
  }

  destroyAll(): void {
    for (const marker of this.markers.values()) {
      marker.destroy();
    }
    this.markers.clear();
  }
}
