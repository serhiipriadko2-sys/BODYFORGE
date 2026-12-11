/**
 * Temporary performance counters for diagnosing real phone bottlenecks.
 * No video, landmarks, identifiers, workouts, storage or network requests.
 * All samples are bounded and disappear when the page is closed.
 */
export interface GpuCounters {
  drawCalls: number;
  geometries: number;
  textures: number;
}

/** CPU-side renderer invocation and actual drawing-buffer counters.
 * animationAt is a RAF timestamp, never a timestamp from an event redraw. */
export interface AvatarFrameMeasurement {
  animationAt?: number;
  cpuRenderMs?: number;
  triangles?: number;
  drawingBufferPixels?: number;
}

export interface DiagnosticsSnapshot {
  schema: 'bodyforge.runtime-diagnostics.v1';
  camera: {
    frames: number;
    sampleCount: number;
    p50Ms: number | null;
    p95Ms: number | null;
    maxMs: number | null;
    observedHz: number | null;
  };
  avatar: {
    frames: number;
    /** Cadence of successful animation-loop draws, not displayed/GPU FPS. */
    observedFps: number | null;
    animationIntervalCount: number;
    animationP95Ms: number | null;
    /** Recent CPU-side renderer.render() calls of this scene, not GPU time. */
    renderCpuSampleCount: number;
    renderCpuP50Ms: number | null;
    renderCpuP95Ms: number | null;
    renderCpuMaxMs: number | null;
    triangles: number | null;
    drawingBufferPixels: number | null;
    glbLoadMs: number | null;
    drawCalls: number | null;
    geometries: number | null;
    textures: number | null;
    /** A scene is attached; this does not mean an animation loop is running. */
    active: boolean;
    animating: boolean;
  };
}

interface AvatarSession {
  frames: number;
  intervals: number[];
  previousAt: number | null;
  renderCpuDurations: number[];
  triangles: number | null;
  drawingBufferPixels: number | null;
  loadedMs: number | null;
  gpu: GpuCounters | null;
  animating: boolean;
}

const SAMPLE_LIMIT = 120;
const round = (number: number) => Math.round(number * 10) / 10;
const isDuration = (value: number): boolean =>
  Number.isFinite(value) && value >= 0 && value <= 60_000;

function sample(list: number[], value: number): void {
  list.push(value);
  if (list.length > SAMPLE_LIMIT) list.shift();
}

function percentile(values: number[], percentage: number): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return round(sorted[Math.ceil(sorted.length * percentage) - 1]);
}

function frequency(gaps: number[]): number | null {
  if (gaps.length < 3) return null;
  const mean = gaps.reduce((sum, value) => sum + value, 0) / gaps.length;
  return mean > 0 ? round(1000 / mean) : null;
}

function avatarSnapshot(run: AvatarSession, active: boolean): DiagnosticsSnapshot['avatar'] {
  const intervals = active && run.animating ? run.intervals : [];
  const render = run.renderCpuDurations;
  return {
    frames: run.frames,
    observedFps: frequency(intervals),
    animationIntervalCount: intervals.length,
    animationP95Ms: intervals.length >= 20 ? percentile(intervals, .95) : null,
    renderCpuSampleCount: render.length,
    renderCpuP50Ms: percentile(render, .5),
    renderCpuP95Ms: render.length >= 20 ? percentile(render, .95) : null,
    renderCpuMaxMs: render.length ? round(Math.max(...render)) : null,
    triangles: run.triangles,
    drawingBufferPixels: run.drawingBufferPixels,
    glbLoadMs: run.loadedMs,
    drawCalls: run.gpu?.drawCalls ?? null,
    geometries: run.gpu?.geometries ?? null,
    textures: run.gpu?.textures ?? null,
    active,
    animating: active && run.animating,
  };
}

const EMPTY_AVATAR: DiagnosticsSnapshot['avatar'] = {
  frames: 0, observedFps: null, animationIntervalCount: 0, animationP95Ms: null,
  renderCpuSampleCount: 0, renderCpuP50Ms: null, renderCpuP95Ms: null, renderCpuMaxMs: null,
  triangles: null, drawingBufferPixels: null, glbLoadMs: null,
  drawCalls: null, geometries: null, textures: null, active: false, animating: false,
};

export class RuntimeDiagnostics {
  private cameraDurations: number[] = [];
  private cameraIntervals: number[] = [];
  private previousCameraAt: number | null = null;
  private cameraFrames = 0;
  private avatarRuns = new Map<number, AvatarSession>();
  private nextAvatarId = 0;
  private latestAvatarId: number | null = null;
  private previousAvatar: DiagnosticsSnapshot['avatar'] = { ...EMPTY_AVATAR };
  /** Last successful GLB load in this tab; may outlive other avatar sessions. */
  private lastCompletedGlbMs: number | null = null;

  startCameraSession(): void {
    this.cameraDurations = [];
    this.cameraIntervals = [];
    this.previousCameraAt = null;
    this.cameraFrames = 0;
  }

  recordInference(durationMs: number, timestampMs: number): void {
    if (!isDuration(durationMs) || !Number.isFinite(timestampMs) || timestampMs < 0) return;
    this.cameraFrames++;
    sample(this.cameraDurations, durationMs);
    if (this.previousCameraAt !== null) {
      const gap = timestampMs - this.previousCameraAt;
      if (gap > 0 && gap <= 2000) sample(this.cameraIntervals, gap);
      else if (gap > 2000 || gap <= 0) this.cameraIntervals = [];
    }
    this.previousCameraAt = timestampMs;
  }

  attachAvatar(): number {
    const id = ++this.nextAvatarId;
    this.avatarRuns.set(id, {
      frames: 0, intervals: [], previousAt: null, renderCpuDurations: [],
      triangles: null, drawingBufferPixels: null, loadedMs: null, gpu: null, animating: false,
    });
    this.latestAvatarId = id;
    return id;
  }

  /** Reset cadence across explicit pauses, even when they last less than 2s. */
  setAvatarAnimating(id: number, animating: boolean): void {
    const run = this.avatarRuns.get(id);
    if (!run || run.animating === animating) return;
    run.animating = animating;
    run.intervals = [];
    run.previousAt = null;
  }

  /** Call after a successful renderer.render, including on-demand renders.
   * Only explicit RAF timestamps contribute to continuous animation cadence. */
  recordAvatarFrame(id: number, timestampMs: number, gpu?: GpuCounters, measurement?: AvatarFrameMeasurement): void {
    const run = this.avatarRuns.get(id);
    if (!run || !Number.isFinite(timestampMs) || timestampMs < 0) return;
    run.frames++;
    const animationAt = measurement?.animationAt;
    if (run.animating && typeof animationAt === 'number' &&
        Number.isFinite(animationAt) && animationAt >= 0 && animationAt <= timestampMs) {
      if (run.previousAt !== null) {
        const gap = animationAt - run.previousAt;
        if (gap > 0 && gap <= 2000) sample(run.intervals, gap);
        else run.intervals = [];
      }
      run.previousAt = animationAt;
    }
    const cpu = measurement?.cpuRenderMs;
    if (typeof cpu === 'number' && isDuration(cpu)) sample(run.renderCpuDurations, cpu);
    // Latest draw only: do not present a stale physical buffer or triangle count.
    const triangles = measurement?.triangles;
    const pixels = measurement?.drawingBufferPixels;
    run.triangles = typeof triangles === 'number' && Number.isSafeInteger(triangles) && triangles >= 0 ? triangles : null;
    run.drawingBufferPixels = typeof pixels === 'number' && Number.isSafeInteger(pixels) && pixels > 0 ? pixels : null;
    if (gpu && Object.values(gpu).every((value) => Number.isInteger(value) && value >= 0)) {
      run.gpu = { ...gpu };
    }
    this.latestAvatarId = id;
  }

  recordGlbLoad(id: number, durationMs: number): void {
    const run = this.avatarRuns.get(id);
    if (!run || !isDuration(durationMs)) return;
    run.loadedMs = round(durationMs);
    this.lastCompletedGlbMs = run.loadedMs;
    this.latestAvatarId = id;
  }

  detachAvatar(id: number): void {
    const run = this.avatarRuns.get(id);
    if (!run) return;
    this.previousAvatar = avatarSnapshot(run, false);
    this.avatarRuns.delete(id);
    if (this.latestAvatarId === id) {
      this.latestAvatarId = this.avatarRuns.size ? [...this.avatarRuns.keys()].at(-1)! : null;
    }
  }

  snapshot(): DiagnosticsSnapshot {
    const current = this.latestAvatarId === null ? null : this.avatarRuns.get(this.latestAvatarId);
    return {
      schema: 'bodyforge.runtime-diagnostics.v1',
      camera: {
        frames: this.cameraFrames,
        sampleCount: this.cameraDurations.length,
        p50Ms: percentile(this.cameraDurations, .5),
        // A percentile of a handful of frames exaggerates startup outliers.
        p95Ms: this.cameraDurations.length >= 20 ? percentile(this.cameraDurations, .95) : null,
        maxMs: this.cameraDurations.length ? round(Math.max(...this.cameraDurations)) : null,
        observedHz: frequency(this.cameraIntervals),
      },
      avatar: {
        ...(current ? avatarSnapshot(current, true) : this.previousAvatar),
        // The last owned GLB load should remain measurable when a second,
        // uninitialized avatar is detached during route transitions.
        glbLoadMs: (current?.loadedMs ?? this.previousAvatar.glbLoadMs) ?? this.lastCompletedGlbMs,
      },
    };
  }
}

/** Session-only singleton. No personal data is ingested or persisted. */
export const runtimeDiagnostics = new RuntimeDiagnostics();
