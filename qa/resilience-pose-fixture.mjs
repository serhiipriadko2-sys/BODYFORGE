// Deterministic lifecycle fixture for resilience QA only. Serialized into the
// disposable browser; intentionally independent of the model download and WASM.
// This is not a recognition-quality or GPU inference test.
export function installResiliencePoseFixture(mp, target, mode = 'fixed') {
  if (!mp || !mp.FilesetResolver || !mp.PoseLandmarker ||
      !target || Object.hasOwn(target, '__bfResiliencePose') ||
      !['fixed', 'resolver-failure'].includes(mode)) throw Error('Invalid pose fixture installation');
  const state = { resolves: 0, resolverFailures: 0, created: 0, closed: 0,
    calls: 0, afterClose: 0, duplicateClose: 0, invalidCalls: 0 };
  const token = Object.freeze({});
  const invalid = () => { state.invalidCalls++; throw Error('Invalid synthetic pose input'); };
  mp.FilesetResolver.forVisionTasks = async () => {
    state.resolves++;
    if (mode === 'resolver-failure') {
      state.resolverFailures++;
      throw new Error('QA: model runtime offline');
    }
    return token;
  };
  mp.PoseLandmarker.createFromOptions = async (vision, options) => {
    if (mode !== 'fixed' || vision !== token || options?.runningMode !== 'VIDEO' ||
        options.numPoses !== 1 || !['GPU','CPU'].includes(options.baseOptions?.delegate)) invalid();
    state.created++;
    let closed = false;
    return {
      close() {
        if (closed) { state.duplicateClose++; return; }
        closed = true; state.closed++;
      },
      detectForVideo(video, time) {
        if (closed) { state.afterClose++; throw Error('Synthetic pose model already closed'); }
        const w = video?.videoWidth, h = video?.videoHeight;
        if (!Number.isFinite(w) || w <= 0 || !Number.isFinite(h) || h <= 0 ||
            !Number.isFinite(time) || time < 0) invalid();
        state.calls++;
        const p = Array.from({ length: 33 }, () => ({ x: .5, y: .5, visibility: 0 }));
        const r = 10 * Math.PI / 180;
        p[23] = { x: .5, y: .3, visibility: .98 };
        p[25] = { x: .5, y: .5, visibility: .98 };
        p[27] = { x: .5 + .15 * Math.sin(r) / (w / h), y: .5 + .15 * Math.cos(r), visibility: .98 };
        p[11] = { x: .46, y: .15, visibility: .98 };
        p[12] = { x: .54, y: .15, visibility: .98 };
        return { landmarks: [p] };
      },
    };
  };
  Object.defineProperty(target, '__poseCalls', { get: () => state.calls, configurable: true });
  Object.defineProperty(target, '__bfResiliencePose', {
    value: () => ({ ...state }), configurable: false, writable: false,
  });
}
