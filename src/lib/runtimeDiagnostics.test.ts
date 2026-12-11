import { describe, expect, it } from 'vitest';
import { RuntimeDiagnostics } from './runtimeDiagnostics';

describe('privacy-preserving performance diagnostics', () => {
  it('bounds samples, counts frames and uses nearest-rank p50/p95', () => {
    const state = new RuntimeDiagnostics();
    state.startCameraSession();
    for (let i = 0; i < 125; i++) state.recordInference(i, i * 100);
    const report = state.snapshot();
    expect(report.camera.frames).toBe(125);
    expect(report.camera.sampleCount).toBe(120);
    expect(report.camera.p50Ms).toBe(64);
    expect(report.camera.p95Ms).toBe(118);
    expect(report.camera.maxMs).toBe(124);
    expect(report.camera.observedHz).toBe(10);
  });

  it('ignores invalid measurements and never leaks data from a previous workout', () => {
    const state = new RuntimeDiagnostics();
    state.recordInference(13, 100);
    state.recordInference(-1, 200);
    state.recordInference(Number.NaN, 300);
    state.recordInference(Infinity, 400);
    state.recordInference(1, NaN);
    expect(state.snapshot().camera.frames).toBe(1);
    expect(state.snapshot().camera.p95Ms).toBeNull(); // Not enough frames for a stable percentile.
    state.startCameraSession();
    expect(state.snapshot().camera).toEqual({
      frames: 0, sampleCount: 0, p50Ms: null, p95Ms: null, maxMs: null, observedHz: null,
    });
  });

  it('does not misreport FPS from large inactivity gaps or mixed avatar instances', () => {
    const state = new RuntimeDiagnostics();
    const hero = state.attachAvatar();
    state.setAvatarAnimating(hero, true);
    [100, 140, 180, 220].forEach((time) => state.recordAvatarFrame(hero, time, undefined, { animationAt: time }));
    expect(state.snapshot().avatar.observedFps).toBe(25);
    state.recordAvatarFrame(hero, 10_000, undefined, { animationAt: 10_000 });
    expect(state.snapshot().avatar.observedFps).toBeNull();
    const forge = state.attachAvatar();
    state.setAvatarAnimating(forge, true);
    [10000, 10050, 10100, 10150].forEach((time) => state.recordAvatarFrame(forge, time, undefined, { animationAt: time }));
    expect(state.snapshot().avatar.observedFps).toBe(20);
    state.detachAvatar(forge);
    expect(state.snapshot().avatar.observedFps).toBeNull(); // Hero's stale FPS is not substituted.
    state.detachAvatar(hero);
    expect(state.snapshot().avatar.active).toBe(false);
  });

  it('reports GLB and GPU counters while owned, retaining only numeric summary after disposal', () => {
    const state = new RuntimeDiagnostics();
    const id = state.attachAvatar();
    state.recordGlbLoad(id, 456.789);
    state.recordAvatarFrame(id, 100, { drawCalls: 9, geometries: 6, textures: 3 });
    expect(state.snapshot().avatar).toMatchObject({
      glbLoadMs: 456.8, drawCalls: 9, geometries: 6, textures: 3, active: true,
    });
    state.detachAvatar(id);
    expect(state.snapshot().avatar.active).toBe(false);
    const report = JSON.stringify(state.snapshot());
    expect(report).not.toContain('landmarks');
    expect(report).not.toContain('deviceId');
    expect(report).not.toContain('nickname');
    expect(report).not.toContain('video');
  });

  it('retains the last completed numeric GLB load across navigation and uninitialized avatars', () => {
    const state = new RuntimeDiagnostics();
    const first = state.attachAvatar();
    state.recordGlbLoad(first, 321.45);
    state.detachAvatar(first);
    const pending = state.attachAvatar();
    expect(state.snapshot().avatar.glbLoadMs).toBe(321.5);
    state.detachAvatar(pending);
    expect(state.snapshot().avatar).toMatchObject({ active: false, glbLoadMs: 321.5 });
    expect(JSON.stringify(state.snapshot())).not.toContain('nickname');
  });

  it('ignores late GLB callbacks and frames after an avatar was destroyed', () => {
    const state = new RuntimeDiagnostics();
    const id = state.attachAvatar();
    state.detachAvatar(id);
    state.recordAvatarFrame(id, 100);
    state.recordGlbLoad(id, 999);
    expect(state.snapshot().avatar.frames).toBe(0);
    expect(state.snapshot().avatar.glbLoadMs).toBeNull();
  });

  it('counts on-demand draws and GPU resources without inventing an animation rate', () => {
    const state = new RuntimeDiagnostics();
    const id = state.attachAvatar();
    for (const time of [100, 101, 102, 103]) {
      state.recordAvatarFrame(id, time, { drawCalls: 12, geometries: 8, textures: 4 });
    }
    expect(state.snapshot().avatar).toMatchObject({
      frames: 4, drawCalls: 12, geometries: 8, textures: 4,
      active: true, animating: false, observedFps: null,
    });
  });

  it('clears stale cadence on a short pause and samples the resumed loop afresh', () => {
    const state = new RuntimeDiagnostics();
    const id = state.attachAvatar();
    state.setAvatarAnimating(id, true);
    [100, 140, 180, 220].forEach((time) => state.recordAvatarFrame(id, time, undefined, { animationAt: time }));
    expect(state.snapshot().avatar.observedFps).toBe(25);
    state.setAvatarAnimating(id, false);
    expect(state.snapshot().avatar.observedFps).toBeNull();
    state.recordAvatarFrame(id, 250);
    state.setAvatarAnimating(id, true);
    state.recordAvatarFrame(id, 280, undefined, { animationAt: 280 });
    expect(state.snapshot().avatar.observedFps).toBeNull();
    [330, 380, 430].forEach((time) => state.recordAvatarFrame(id, time, undefined, { animationAt: time }));
    expect(state.snapshot().avatar.observedFps).toBe(20);
    expect(state.snapshot().avatar.frames).toBe(9);
  });

  it('preserves the sampling window on repeated sync and rejects late state changes after disposal', () => {
    const state = new RuntimeDiagnostics();
    const id = state.attachAvatar();
    for (const time of [100, 140, 180, 220]) {
      state.setAvatarAnimating(id, true);
      state.recordAvatarFrame(id, time, undefined, { animationAt: time });
    }
    expect(state.snapshot().avatar.observedFps).toBe(25);
    state.detachAvatar(id);
    state.setAvatarAnimating(id, true);
    state.recordAvatarFrame(id, 260);
    expect(state.snapshot().avatar).toMatchObject({
      active: false, animating: false, observedFps: null, frames: 4,
    });
  });
});

describe('BF-306 measured avatar render work', () => {
  const gpu = { drawCalls: 9, geometries: 6, textures: 3 };

  it('does not let event redraws inflate continuous animation cadence', () => {
    const state = new RuntimeDiagnostics();
    const id = state.attachAvatar();
    state.setAvatarAnimating(id, true);
    for (const t of [100, 140, 180, 220]) {
      state.recordAvatarFrame(id, t + 2, gpu, { animationAt: t, cpuRenderMs: 2, triangles: 420, drawingBufferPixels: 10000 });
      if (t !== 220) state.recordAvatarFrame(id, t + 15, gpu, { cpuRenderMs: 3, triangles: 420, drawingBufferPixels: 10000 });
    }
    expect(state.snapshot().avatar).toMatchObject({
      frames: 7, observedFps: 25, animationIntervalCount: 3, animationP95Ms: null,
      renderCpuSampleCount: 7, renderCpuP95Ms: null, renderCpuMaxMs: 3,
      triangles: 420, drawingBufferPixels: 10000,
    });
  });

  it('reports the active animation interval percentile only with sufficient contiguous samples', () => {
    const state = new RuntimeDiagnostics();
    const id = state.attachAvatar();
    state.setAvatarAnimating(id, true);
    let at = 100;
    for (let i = 0; i <= 20; i++) {
      if (i > 0) at += i >= 19 ? 80 : 20;
      state.recordAvatarFrame(id, at + 1, gpu, { animationAt: at });
      if (i === 19) expect(state.snapshot().avatar.animationP95Ms).toBeNull();
    }
    expect(state.snapshot().avatar).toMatchObject({ animationIntervalCount: 20, animationP95Ms: 80 });
    state.setAvatarAnimating(id, false);
    expect(state.snapshot().avatar).toMatchObject({ observedFps: null, animationIntervalCount: 0, animationP95Ms: null });
    state.setAvatarAnimating(id, true);
    state.recordAvatarFrame(id, at + 100, gpu, { animationAt: at + 99 });
    expect(state.snapshot().avatar.animationIntervalCount).toBe(0);
  });

  it('retains a bounded recent CPU-call window without calling it GPU latency or inventing FPS', () => {
    const state = new RuntimeDiagnostics();
    const id = state.attachAvatar();
    for (let i = 1; i <= 125; i++) {
      state.recordAvatarFrame(id, 1000 + i * 200, gpu, { cpuRenderMs: i, triangles: i * 10, drawingBufferPixels: 10000 });
    }
    expect(state.snapshot().avatar).toMatchObject({
      frames: 125, observedFps: null, animationIntervalCount: 0, animationP95Ms: null,
      renderCpuSampleCount: 120, renderCpuP50Ms: 65, renderCpuP95Ms: 119, renderCpuMaxMs: 125,
      triangles: 1250, drawingBufferPixels: 10000,
    });
    state.detachAvatar(id);
    state.recordAvatarFrame(id, 99999, gpu, { cpuRenderMs: 999, triangles: 999, drawingBufferPixels: 999 });
    expect(state.snapshot().avatar).toMatchObject({ active: false, renderCpuSampleCount: 120, renderCpuP95Ms: 119, triangles: 1250 });
    state.attachAvatar();
    expect(state.snapshot().avatar).toMatchObject({ active: true, renderCpuSampleCount: 0, renderCpuP95Ms: null, triangles: null, drawingBufferPixels: null });
  });

  it('rejects invalid measurements and clears cadence across long discontinuities', () => {
    const state = new RuntimeDiagnostics();
    const id = state.attachAvatar();
    state.setAvatarAnimating(id, true);
    state.recordAvatarFrame(id, 100, gpu, { animationAt: NaN, cpuRenderMs: -1, triangles: -1, drawingBufferPixels: NaN });
    expect(state.snapshot().avatar).toMatchObject({ animationIntervalCount: 0, renderCpuSampleCount: 0, triangles: null, drawingBufferPixels: null });
    for (const t of [120, 160, 200, 240]) state.recordAvatarFrame(id, t, gpu, { animationAt: t, cpuRenderMs: 0, triangles: 0, drawingBufferPixels: 100 });
    expect(state.snapshot().avatar).toMatchObject({ observedFps: 25, renderCpuSampleCount: 4, renderCpuMaxMs: 0, triangles: 0, drawingBufferPixels: 100 });
    state.recordAvatarFrame(id, 5000, gpu, { animationAt: 5000, cpuRenderMs: Infinity, triangles: 1.5, drawingBufferPixels: 0 });
    expect(state.snapshot().avatar).toMatchObject({ observedFps: null, animationIntervalCount: 0, renderCpuSampleCount: 4, triangles: null, drawingBufferPixels: null });
  });
});
