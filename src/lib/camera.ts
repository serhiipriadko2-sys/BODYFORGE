import { withTimeout } from './withTimeout';

export type CameraSource =
  | { kind: 'facing'; value: 'user' | 'environment' }
  | { kind: 'device'; value: string };

export const DEFAULT_CAMERA: CameraSource = { kind: 'facing', value: 'user' };

export type CameraSelectionVerification = 'confirmed' | 'unverified' | 'mismatch';

/** facingMode uses an *ideal* constraint, so getUserMedia may open a different
 * lens. Never claim the requested front/back camera was physically selected
 * unless the track settings identify it. Device IDs stay local and are never
 * included in user-facing messages or diagnostics. */
export function verifyCameraSelection(
  requested: CameraSource,
  actual: Pick<MediaTrackSettings, 'facingMode' | 'deviceId'> | null | undefined,
): CameraSelectionVerification {
  if (!actual) return 'unverified';
  if (requested.kind === 'device') {
    const id = typeof actual.deviceId === 'string' ? actual.deviceId.trim() : '';
    return !id ? 'unverified' : id === requested.value ? 'confirmed' : 'mismatch';
  }
  const facing = actual.facingMode;
  if (facing !== 'user' && facing !== 'environment') return 'unverified';
  return facing === requested.value ? 'confirmed' : 'mismatch';
}

export function cameraSelectionFeedback(
  requested: CameraSource,
  verification: CameraSelectionVerification,
): string {
  const name = requested.kind === 'device' ? 'выбранную камеру'
    : requested.value === 'user' ? 'переднюю камеру' : 'заднюю камеру';
  const workout = 'Повторы сохранены; удержание планки начинается заново.';
  if (verification === 'mismatch') {
    const expected = requested.kind === 'device' ? 'выбранной камеры'
      : requested.value === 'user' ? 'передней камеры' : 'задней камеры';
    return `Браузер открыл другой объектив вместо ${expected}. Проверь изображение и выбери камеру ещё раз. ${workout}`;
  }
  if (verification === 'unverified') {
    return `Запросили ${name}, но браузер не подтвердил фактический объектив. Проверь изображение. ${workout}`;
  }
  return `Браузер подтвердил ${name}. Проверь обзор и вернись в исходную позу. ${workout}`;
}

/** RAF ticks are not camera observations. Accept each advancing source time
 * once; a newly connected stream starts its own video clock. */
export type VideoObservation = 'accepted' | 'ignored' | 'geometry-changed';

function frameGeometry(width: number, height: number): string | null {
  return Number.isFinite(width) && Number.isFinite(height) && width > 0 && height > 0 &&
    Number.isFinite(width / height) && width / height > 0 ? width + 'x' + height : null;
}

export class VideoFrameGate {
  private lastTime: number | null = null;
  private lastInferenceAt: number | null = null;
  // undefined = new source; null = observed but unusable intrinsic geometry.
  private geometry: string | null | undefined;

  /** A stopped workout owns no model or video clock. */
  reset(): void {
    this.resetSource();
    this.lastInferenceAt = null;
  }

  /** A new stream can start at zero; the existing pose model still requires
   * monotonic inference timestamps when switching lenses mid-workout. */
  resetSource(): void {
    this.lastTime = null;
    this.geometry = undefined;
  }

  /** Recalibration invalidates the current image, not the source clock.
   * Event-driven invalidation can also synchronize the current geometry. */
  discard(currentTime: number, width?: number, height?: number): void {
    if (width !== undefined && height !== undefined) this.geometry = frameGeometry(width, height);
    this.accept(currentTime);
  }

  inspectObservation(currentTime: number, now: number, width: number, height: number): VideoObservation {
    if (!Number.isFinite(now) || now < 0) return 'ignored';
    const geometry = frameGeometry(width, height);
    const changed = this.geometry !== undefined && this.geometry !== geometry;
    this.geometry = geometry;
    // Inspect geometry before the inference throttle: an event can arrive late.
    // The transition image is never a continuation of an existing movement.
    if (changed) {
      this.discard(currentTime);
      return 'geometry-changed';
    }
    if (geometry === null) {
      this.discard(currentTime);
      return 'ignored';
    }
    if (this.lastInferenceAt !== null && now - this.lastInferenceAt < 90) return 'ignored';
    if (!this.accept(currentTime)) return 'ignored';
    this.lastInferenceAt = now;
    return 'accepted';
  }

  acceptObservation(currentTime: number, now: number, width: number, height: number): boolean {
    return this.inspectObservation(currentTime, now, width, height) === 'accepted';
  }

  accept(currentTime: number): boolean {
    if (!Number.isFinite(currentTime) || currentTime < 0 ||
        (this.lastTime !== null && currentTime <= this.lastTime)) return false;
    this.lastTime = currentTime;
    return true;
  }
}

/** Expire the displayed pose even when a live track freezes without a mute event.
 * Uses the RAF monotonic clock, independently of the stalled video's clock. */
export class CameraFrameWatchdog {
  private observedAt: number | null = null;

  reset(): void { this.observedAt = null; }

  observe(fresh: boolean, now: number): boolean {
    if (fresh || this.observedAt === null) this.observedAt = now;
    // Match the counter's lost-observation window; slower input must recalibrate.
    return now - this.observedAt >= 900;
  }
}

export interface CameraDeviceOption {
  deviceId: string;
  label: string;
  ultraWide: boolean;
}

export interface CameraZoom {
  min: number;
  max: number;
  step: number;
  current: number;
}

type DeviceCandidate = Pick<MediaDeviceInfo, 'kind' | 'deviceId' | 'label'>;
type CameraCapabilities = { zoom?: { min: number; max: number; step?: number } };
type CameraSettings = { zoom?: number };

/** "wide" alone may mean the standard 1x camera: do not mislabel it as 0.5x. */
export function isUltraWideCamera(label: string): boolean {
  return /ultra[\s-]*wide|super[\s-]*wide|0[.,][45678]\s*[x×]|сверхшир|ультра[\s-]*шир/i.test(label);
}

export function cameraDeviceOptions(devices: DeviceCandidate[]): CameraDeviceOption[] {
  const ids = new Set<string>();
  return devices
    .filter((entry) => entry.kind === 'videoinput' && entry.deviceId && !ids.has(entry.deviceId) && ids.add(entry.deviceId))
    .map((entry, index) => ({
      deviceId: entry.deviceId,
      label: entry.label.trim() || `Камера ${index + 1}`,
      ultraWide: isUltraWideCamera(entry.label),
    }));
}

/**
 * Exercise layout describes how to hold the phone, not the sensor axes.
 * Mobile browsers may negotiate on landscape axes even in portrait. Asking
 * for 9:16 there can remove most of the long axis before pose inference.
 * Prefer an unscaled camera mode, with no aspect lock or required format.
 */
export function exerciseCameraConstraints(source: CameraSource = DEFAULT_CAMERA): MediaStreamConstraints {
  const video: MediaTrackConstraints & { resizeMode: ConstrainDOMString } = {
    ...(source.kind === 'device' && source.value
      ? { deviceId: { exact: source.value } }
      : { facingMode: { ideal: source.kind === 'facing' ? source.value : 'user' } }),
    resizeMode: { ideal: 'none' },
    width: { ideal: 1280 },
    height: { ideal: 960 },
    frameRate: { ideal: 24, max: 30 },
  };
  return { audio: false, video };
}

export function cameraZoomCapabilities(capabilities: CameraCapabilities, settings: CameraSettings): CameraZoom | null {
  const range = capabilities.zoom;
  if (!range || !Number.isFinite(range.min) || !Number.isFinite(range.max) ||
      range.min <= 0 || range.min >= range.max) return null;
  const step = typeof range.step === 'number' && range.step > 0 && Number.isFinite(range.step) ? range.step : .1;
  // A supported range is not evidence of the actual zoom. Do not invent 1x
  // or clamp an inconsistent reading: the optional control must fail closed.
  const value = settings.zoom;
  if (typeof value !== 'number' || !Number.isFinite(value) ||
      value < range.min || value > range.max) return null;
  return {
    min: range.min,
    max: range.max,
    step,
    current: value,
  };
}

/** Re-read actual track metadata after acquisition or a constraint change.
 * A privacy-restricted or inconsistent browser must not invent a zoom value. */
export function readCameraZoom(track: Pick<MediaStreamTrack, 'getCapabilities' | 'getSettings'>): CameraZoom | null {
  try {
    return cameraZoomCapabilities(
      track.getCapabilities() as MediaTrackCapabilities & CameraCapabilities,
      track.getSettings() as MediaTrackSettings & CameraSettings,
    );
  } catch {
    return null;
  }
}

// applyConstraints replaces prior constraints. Keep capture preferences
// and device selection on both automatic and manual zoom changes.
export function zoomConstraints(value: number, source: CameraSource = DEFAULT_CAMERA): MediaTrackConstraints {
  return {
    ...(exerciseCameraConstraints(source).video as MediaTrackConstraints),
    advanced: [{ zoom: value } as MediaTrackConstraintSet],
  };
}

type ZoomTrack = Pick<MediaStreamTrack, 'applyConstraints' | 'readyState'>;

export async function applyCameraZoom(track: ZoomTrack, value: number, source: CameraSource): Promise<void> {
  const constraints = zoomConstraints(value, source);
  try {
    await track.applyConstraints(constraints);
  } catch (error) {
    // Some implementations separate image controls from video constraints.
    // Retry only that compatibility case, on this track, never after stop.
    if (!(error instanceof DOMException) || track.readyState !== 'live' ||
        (error.name !== 'OverconstrainedError' && error.name !== 'NotSupportedError')) throw error;
    await track.applyConstraints({ advanced: constraints.advanced });
  }
}

/** Before the first inference only. Never change lenses, request extra
 * permissions or assume that a resolved promise proves the requested zoom. */
export async function widenSelfie(
  track: ZoomTrack & Pick<MediaStreamTrack, 'getCapabilities' | 'getSettings'>,
  source: CameraSource,
): Promise<void> {
  let facing: string | undefined;
  try { facing = track.getSettings().facingMode; } catch { return; }
  const requestedSelfie = source.kind === 'facing' && source.value === 'user';
  if (source.kind === 'device' ? facing !== 'user' : !requestedSelfie || (facing && facing !== 'user')) return;
  const zoom = readCameraZoom(track);
  if (!zoom || zoom.current <= zoom.min) return;
  try {
    await withTimeout(applyCameraZoom(track, zoom.min, source), 3500, 'Camera zoom timeout');
  } catch (error) {
    // A pending constraint can still change geometry mid-repetition. The
    // owner must release this track on timeout. A settled refusal is safe.
    if (error instanceof DOMException && error.name === 'TimeoutError') throw error;
  }
}

export type CameraOrientation = 'portrait' | 'landscape' | 'unknown';

export function cameraOrientation(width: number, height: number): CameraOrientation {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return 'unknown';
  }
  return height >= width ? 'portrait' : 'landscape';
}
