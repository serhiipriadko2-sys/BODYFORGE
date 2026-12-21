import { describe, expect, it } from 'vitest';
import { cameraOrientation, exerciseCameraConstraints, applyCameraZoom, widenSelfie, cameraDeviceOptions, cameraZoomCapabilities, readCameraZoom, isUltraWideCamera, zoomConstraints, verifyCameraSelection, cameraSelectionFeedback, VideoFrameGate, CameraFrameWatchdog } from './camera';
import { SquatCounter } from './squatCounter';

describe('fresh camera observations', () => {
  it('expires frozen observations without mute and resumes only on a fresh frame', () => {
    const watchdog = new CameraFrameWatchdog();
    expect(watchdog.observe(true, 100)).toBe(false);
    expect(watchdog.observe(false, 999)).toBe(false);
    expect(watchdog.observe(false, 1000)).toBe(true);
    expect(watchdog.observe(false, 2000)).toBe(true);
    expect(watchdog.observe(true, 2100)).toBe(false);
    expect(watchdog.observe(false, 2999)).toBe(false);
    expect(watchdog.observe(false, 3000)).toBe(true);
  });

  it('also expires an empty stream and resets the timer for a new session', () => {
    const watchdog = new CameraFrameWatchdog();
    expect(watchdog.observe(false, 100)).toBe(false);
    expect(watchdog.observe(false, 1000)).toBe(true);
    watchdog.reset();
    expect(watchdog.observe(false, 5000)).toBe(false);
    expect(watchdog.observe(false, 5899)).toBe(false);
    expect(watchdog.observe(true, 5900)).toBe(false);
    expect(watchdog.observe(false, 6799)).toBe(false);
  });

  it('does not finish a repetition by repeatedly processing one frozen frame', () => {
    const gate = new VideoFrameGate();
    const counter = new SquatCounter();
    const sequence = [170, 170, 170, 140, 123, 98, 91, 89, 90, 90, 118, 142, 167];
    let count = 0;
    sequence.forEach((angle, index) => {
      if (gate.accept(index / 10)) count = counter.update(angle, index * 100).count;
    });
    for (const now of [1300, 1400, 1500, 1800]) {
      if (gate.accept(1.2)) count = counter.update(167, now).count;
    }
    expect(count).toBe(0);
    expect(gate.accept(2.4)).toBe(true);
    const resumed = counter.update(170, 2400);
    expect(resumed.phase).toBe('calibrate');
    expect(resumed.count).toBe(0);
  });

  it('requires advancing finite video time and accepts a new stream only after reset', () => {
    const gate = new VideoFrameGate();
    expect(gate.accept(Number.NaN)).toBe(false);
    expect(gate.accept(Number.POSITIVE_INFINITY)).toBe(false);
    expect(gate.accept(-1)).toBe(false);
    expect(gate.accept(0)).toBe(true);
    expect(gate.accept(0)).toBe(false);
    expect(gate.accept(1)).toBe(true);
    expect(gate.accept(.5)).toBe(false);
    gate.reset();
    expect(gate.accept(0)).toBe(true);
  });
});

describe('inference frame identity', () => {
  it('does not reopen a processed or discarded image on recalibration', () => {
    const gate = new VideoFrameGate();
    expect(gate.acceptObservation(1, 100, 720, 1280)).toBe(true);
    gate.discard(1);
    expect(gate.acceptObservation(1, 200, 1280, 720)).toBe(false);
    gate.discard(1.2);
    gate.discard(1.1);
    expect(gate.acceptObservation(1.2, 300, 1280, 720)).toBe(false);
    expect(gate.acceptObservation(1.3, 300, 1280, 720)).toBe(true);
  });

  it('discards the first frame after intrinsic geometry changes even without a resize event', () => {
    const gate = new VideoFrameGate();
    expect(gate.acceptObservation(1, 100, 720, 1280)).toBe(true);
    expect(gate.acceptObservation(1.1, 200, 1280, 720)).toBe(false);
    expect(gate.acceptObservation(1.1, 300, 1280, 720)).toBe(false);
    expect(gate.acceptObservation(1.2, 300, 1280, 720)).toBe(true);
  });

  it('does not defer a changed frame until the inference throttle expires', () => {
    const gate = new VideoFrameGate();
    expect(gate.acceptObservation(1, 100, 720, 1280)).toBe(true);
    expect(gate.acceptObservation(1.1, 140, 360, 640)).toBe(false);
    expect(gate.acceptObservation(1.1, 200, 360, 640)).toBe(false);
    expect(gate.acceptObservation(1.2, 200, 360, 640)).toBe(true);
  });

  it('discards the first recovered frame after unknown intrinsic geometry', () => {
    const gate = new VideoFrameGate();
    expect(gate.acceptObservation(1, 100, 720, 1280)).toBe(true);
    expect(gate.acceptObservation(1.1, 200, 0, 1280)).toBe(false);
    expect(gate.acceptObservation(1.2, 300, 720, 1280)).toBe(false);
    expect(gate.acceptObservation(1.2, 400, 720, 1280)).toBe(false);
    expect(gate.acceptObservation(1.3, 400, 720, 1280)).toBe(true);
  });

  it('reports geometry discontinuity exactly once and preserves the model clock', () => {
    const gate = new VideoFrameGate();
    expect(gate.inspectObservation(1, 100, 720, 1280)).toBe('accepted');
    expect(gate.inspectObservation(1.1, 140, 1280, 720)).toBe('geometry-changed');
    expect(gate.inspectObservation(1.1, 200, 1280, 720)).toBe('ignored');
    expect(gate.inspectObservation(1.2, 189, 1280, 720)).toBe('ignored');
    expect(gate.inspectObservation(1.2, 190, 1280, 720)).toBe('accepted');
  });

  it('synchronizes event-driven invalidation without reopening the discarded frame', () => {
    const gate = new VideoFrameGate();
    expect(gate.inspectObservation(1, 100, 720, 1280)).toBe('accepted');
    gate.discard(1.1, 1280, 720);
    expect(gate.inspectObservation(1.1, 200, 1280, 720)).toBe('ignored');
    expect(gate.inspectObservation(1.2, 200, 1280, 720)).toBe('accepted');
  });

  it('clears only a partial repetition on a geometry transition', () => {
    const gate = new VideoFrameGate();
    const counter = new SquatCounter();
    const cycle = [170,170,170,140,123,98,91,89,90,90,118,142,167,173,175,176];
    let time = 0;
    const feed = (angles: number[]) => {
      let snapshot;
      for (const angle of angles) {
        time += 100;
        expect(gate.inspectObservation(time / 1000, time, 720, 1280)).toBe('accepted');
        snapshot = counter.update(angle, time, 'left');
      }
      if (!snapshot) throw new Error('Empty fixture');
      return snapshot;
    };
    expect(feed(cycle).count).toBe(1);
    const partial = feed(cycle.slice(0, 10));
    expect(partial.phase).toBe('bottom');
    time += 100;
    expect(gate.inspectObservation(time / 1000, time, 1280, 720)).toBe('geometry-changed');
    expect(counter.recalibrate().count).toBe(1);
    for (const angle of [142,167,173,175,176]) {
      time += 100;
      expect(gate.inspectObservation(time / 1000, time, 1280, 720)).toBe('accepted');
      expect(counter.update(angle, time, 'left').count).toBe(1);
    }
  });

  it('keeps monotonic inference time across a new stream clock', () => {
    const gate = new VideoFrameGate();
    expect(gate.acceptObservation(3, 500, 720, 1280)).toBe(true);
    gate.resetSource();
    expect(gate.acceptObservation(0, 499, 1280, 720)).toBe(false);
    expect(gate.acceptObservation(0, 500, 1280, 720)).toBe(false);
    expect(gate.acceptObservation(0, 589, 1280, 720)).toBe(false);
    expect(gate.acceptObservation(0, 590, 1280, 720)).toBe(true);
    gate.reset();
    expect(gate.acceptObservation(0, 0, 720, 1280)).toBe(true);
  });

  it('rejects bad observation clocks and preserves the 90ms throttle', () => {
    const gate = new VideoFrameGate();
    for (const now of [NaN, Infinity, -1]) {
      expect(gate.acceptObservation(0, now, 720, 1280)).toBe(false);
    }
    expect(gate.acceptObservation(0, 0, 720, 1280)).toBe(true);
    expect(gate.acceptObservation(.1, 89, 720, 1280)).toBe(false);
    expect(gate.acceptObservation(.1, 90, 720, 1280)).toBe(true);
    expect(gate.acceptObservation(.2, 90, 720, 1280)).toBe(false);
    expect(gate.acceptObservation(.2, 180, 720, 1280)).toBe(true);
    expect(gate.acceptObservation(.19, 270, 720, 1280)).toBe(false);
  });

  it('rejects missing or nonfinite intrinsic geometry and waits for a new image', () => {
    const gate = new VideoFrameGate();
    for (const [w,h] of [[0,1280],[720,0],[-1,1],[NaN,1],[1,Infinity]]) {
      expect(gate.acceptObservation(1, 100, w, h)).toBe(false);
    }
    expect(gate.acceptObservation(1, 200, 720, 1280)).toBe(false);
    expect(gate.acceptObservation(1.1, 200, 720, 1280)).toBe(true);
  });
});

describe('native camera framing', () => {
  it('does not request a portrait crop on landscape sensor axes', () => {
    const request = exerciseCameraConstraints();
    expect(request.audio).toBe(false);
    expect(request.video).toMatchObject({
      facingMode: { ideal: 'user' }, resizeMode: { ideal: 'none' },
      width: { ideal: 1280 }, height: { ideal: 960 }, frameRate: { ideal: 24, max: 30 },
    });
    expect(request.video).not.toHaveProperty('aspectRatio');
  });

  it('reports the actual stream orientation rather than assuming constraints were honored', () => {
    expect(cameraOrientation(720, 1280)).toBe('portrait');
    expect(cameraOrientation(640, 480)).toBe('landscape');
    expect(cameraOrientation(480, 480)).toBe('portrait');
    expect(cameraOrientation(0, 0)).toBe('unknown');
    expect(cameraOrientation(Number.NaN, 1080)).toBe('unknown');
  });
});

describe('selfie camera at short range', () => {
  const selfie = { kind: 'facing', value: 'user' } as const;
  const rear = { kind: 'facing', value: 'environment' } as const;
  const device = { kind: 'device', value: 'specific' } as const;
  function camera(facingMode?: string, zoom?: number) {
    const calls: MediaTrackConstraints[] = [];
    return {
      calls, readyState: 'live' as const,
      getCapabilities: () => ({ zoom: { min: .6, max: 3, step: .1 } } as MediaTrackCapabilities),
      getSettings: () => ({ facingMode, zoom }),
      applyConstraints: async (value?: MediaTrackConstraints) => { if (value) calls.push(value); },
    };
  }
  it.each([selfie, device])('asks for the real minimum on front capture and retains constraints %j', async source => {
    const track = camera('user', 1.5);
    await widenSelfie(track, source);
    expect(track.calls).toEqual([{ ...exerciseCameraConstraints(source).video as MediaTrackConstraints, advanced: [{ zoom: .6 }] }]);
    expect(readCameraZoom(track)?.current).toBe(1.5); // silently ignored by the device
  });
  it('leaves rear, ambiguous device, mismatched lens, unknown zoom and minimum alone', async () => {
    for (const [source, track] of [
      [rear, camera('environment', 1)], [selfie, camera('environment', 1)],
      [rear, camera('user', 1)], [device, camera(undefined, 1)],
      [selfie, camera('user', undefined)], [selfie, camera('user', .6)],
    ] as const) {
      await widenSelfie(track, source);
      expect(track.calls).toEqual([]);
    }
  });
  it('retries zoom alone on devices refusing mixed controls, never after stop or denial', async () => {
    const track = camera('user', 1);
    const rejectMixed = async (value?: MediaTrackConstraints) => {
      if (value) track.calls.push(value);
      if (value?.width) throw new DOMException('Mixed settings', 'OverconstrainedError');
    };
    await applyCameraZoom({ ...track, applyConstraints: rejectMixed }, .6, selfie);
    expect(track.calls).toHaveLength(2);
    expect(track.calls[1]).toEqual({ advanced: [{ zoom: .6 }] });
    await expect(applyCameraZoom({ readyState: 'ended', applyConstraints: rejectMixed }, .6, selfie))
      .rejects.toMatchObject({ name: 'OverconstrainedError' });
    expect(track.calls).toHaveLength(3);
    const denied = async (value?: MediaTrackConstraints) => {
      if (value) track.calls.push(value);
      throw new DOMException('Denied', 'NotAllowedError');
    };
    await expect(applyCameraZoom({ ...track, applyConstraints: denied }, .6, selfie))
      .rejects.toMatchObject({ name: 'NotAllowedError' });
    expect(track.calls).toHaveLength(4);
  });
  it('keeps a working selfie stream on a settled refusal, but propagates unsafe timeouts', async () => {
    const track = camera(undefined, 1);
    track.applyConstraints = async () => { throw new DOMException('Denied', 'OverconstrainedError'); };
    await expect(widenSelfie(track, selfie)).resolves.toBeUndefined();
    track.applyConstraints = async () => { throw new DOMException('Timeout', 'TimeoutError'); };
    await expect(widenSelfie(track, selfie)).rejects.toMatchObject({ name: 'TimeoutError' });
  });
});

describe('camera selection and device support', () => {
  it('preserves selected camera identity without a sensor crop', () => {
    const back = exerciseCameraConstraints({ kind: 'facing', value: 'environment' });
    expect((back.video as MediaTrackConstraints).facingMode).toEqual({ ideal: 'environment' });
    const wide = exerciseCameraConstraints({ kind: 'device', value: 'ultrawide-device-id' });
    const constraints = wide.video as MediaTrackConstraints;
    expect(constraints.deviceId).toEqual({ exact: 'ultrawide-device-id' });
    expect(constraints.facingMode).toBeUndefined();
    expect(constraints.aspectRatio).toBeUndefined();
    expect(constraints).toHaveProperty('resizeMode.ideal', 'none');
  });

  it('distinguishes real wide lens labels from generic wide camera names', () => {
    expect(isUltraWideCamera('Back Ultra Wide Camera')).toBe(true);
    expect(isUltraWideCamera('camera 0.5x')).toBe(true);
    expect(isUltraWideCamera('Сверхширокоугольная камера')).toBe(true);
    expect(isUltraWideCamera('Back Wide Camera')).toBe(false);
    expect(isUltraWideCamera('Main camera')).toBe(false);
  });

  it('offers only discoverable video inputs and flags the ultra wide one', () => {
    expect(cameraDeviceOptions([
      { kind: 'audioinput', deviceId: 'mic', label: 'microphone' },
      { kind: 'videoinput', deviceId: 'back-main', label: 'Back camera' },
      { kind: 'videoinput', deviceId: 'back-ultra', label: 'Back Ultra Wide camera' },
      { kind: 'videoinput', deviceId: '', label: '' },
    ])).toEqual([
      { deviceId: 'back-main', label: 'Back camera', ultraWide: false },
      { deviceId: 'back-ultra', label: 'Back Ultra Wide camera', ultraWide: true },
    ]);
  });

  it('checks the actual selected front/back lens instead of trusting ideal constraints', () => {
    const front = { kind: 'facing', value: 'user' } as const;
    const rear = { kind: 'facing', value: 'environment' } as const;
    expect(verifyCameraSelection(front, { facingMode: 'user' })).toBe('confirmed');
    expect(verifyCameraSelection(front, { facingMode: 'environment' })).toBe('mismatch');
    expect(verifyCameraSelection(rear, { facingMode: 'environment' })).toBe('confirmed');
    expect(verifyCameraSelection(rear, { facingMode: undefined })).toBe('unverified');
    expect(verifyCameraSelection(front, null)).toBe('unverified');
  });

  it('checks exact device identity without publishing private camera device IDs', () => {
    const selected = { kind: 'device', value: 'private-device-id' } as const;
    expect(verifyCameraSelection(selected, { deviceId: 'private-device-id' })).toBe('confirmed');
    expect(verifyCameraSelection(selected, { deviceId: 'another-camera' })).toBe('mismatch');
    expect(verifyCameraSelection(selected, { deviceId: '' })).toBe('unverified');
    for (const outcome of ['confirmed', 'unverified', 'mismatch'] as const) {
      const message = cameraSelectionFeedback(selected, outcome);
      expect(message.length).toBeGreaterThan(25);
      expect(message).not.toContain(selected.value);
      expect(message).not.toContain('another-camera');
    }
  });

  it('exposes zoom only when supported by the actual track', () => {
    expect(cameraZoomCapabilities({ zoom: { min: 0.5, max: 5, step: 0.1 } }, { zoom: 1 }))
      .toEqual({ min: 0.5, max: 5, step: 0.1, current: 1 });
    expect(cameraZoomCapabilities({}, {})).toBeNull();
    expect(cameraZoomCapabilities({ zoom: { min: 1, max: 1, step: 0 } }, { zoom: 1 })).toBeNull();
    expect((zoomConstraints(0.5).advanced as Array<Record<string, number>>)[0].zoom).toBe(0.5);
  });
});

describe('camera zoom metadata integrity', () => {
  const capabilities = { zoom: { min: 0.5, max: 5, step: 0.1 } };

  it.each([undefined, NaN, Infinity, -Infinity, 0, 0.4, 5.1])(
    'does not invent a current zoom from missing or inconsistent metadata (%s)', (zoom) => {
      expect(cameraZoomCapabilities(capabilities, { zoom })).toBeNull();
    },
  );

  it('does not present a wide lens when only a sub-1x range is known', () => {
    expect(cameraZoomCapabilities({ zoom: { min: 0.5, max: 0.8 } }, {})).toBeNull();
  });

  it('re-reads current zoom and range after each constraint change', () => {
    let zoom = 1;
    let min = .5;
    const track = {
      getCapabilities: () => ({ width: { min: 320, max: 1280 }, zoom: { min, max: 5, step: .1 } }),
      getSettings: () => ({ width: 720, zoom }),
    };
    expect(readCameraZoom(track)?.current).toBe(1);
    zoom = 1.3;
    expect(readCameraZoom(track)?.current).toBe(1.3);
    min = 1.5;
    expect(readCameraZoom(track)).toBeNull();
    zoom = 2;
    expect(readCameraZoom(track)).toEqual({ min: 1.5, max: 5, step: .1, current: 2 });
  });

  it('handles hidden settings and metadata access errors without throwing', () => {
    const getCapabilities = () => ({ width: { min: 320, max: 1280 }, zoom: { min: .5, max: 5, step: .1 } });
    expect(readCameraZoom({ getCapabilities, getSettings: () => ({ width: 720 }) })).toBeNull();
    expect(readCameraZoom({ getCapabilities, getSettings: () => { throw Error('settings denied'); } })).toBeNull();
    expect(readCameraZoom({ getCapabilities: () => { throw Error('capabilities denied'); }, getSettings: () => ({ width: 720, zoom: 1 }) })).toBeNull();
    expect(readCameraZoom({ getCapabilities, getSettings: () => ({ width: 720, zoom: NaN }) })).toBeNull();
  });

  it.each([0.5, 0.75, 1, 5])('preserves reported in-range zoom %s', (zoom) => {
    expect(cameraZoomCapabilities(capabilities, { zoom }))
      .toEqual({ min: 0.5, max: 5, step: 0.1, current: zoom });
  });
});
