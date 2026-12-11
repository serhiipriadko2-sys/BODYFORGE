// QA-only proof: a real draw invocation used a linked program with both
// fitted-eye texture defines. No production hooks, gl.getError, or per-draw
// synchronous CURRENT_PROGRAM queries after proof has been obtained.
export function installPoseEyeDrawProbe() {
  const requested = new WeakMap(), classified = new WeakMap(), proofs = new WeakMap();
  const watched = new WeakSet();
  function invalidate(context) {
    requested.delete(context);
    proofs.delete(context.canvas);
  }
  function watch(context) {
    if (watched.has(context)) return;
    watched.add(context);
    // Observe both events without cancelling them or changing restoration.
    for (const event of ['webglcontextlost', 'webglcontextrestored']) {
      context.canvas.addEventListener(event, () => invalidate(context));
    }
  }
  window.__poseEyeDraws = Object.freeze({
    has(canvas) {
      const proof = proofs.get(canvas);
      if (!proof) return false;
      // The loss event may not have been delivered when QA reads the proof.
      if (proof.context.isContextLost()) {
        invalidate(proof.context);
        return false;
      }
      return true;
    },
  });
  const methods = ['useProgram', 'linkProgram', 'drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced'];
  const prototypes = [window.WebGLRenderingContext?.prototype, window.WebGL2RenderingContext?.prototype].filter(Boolean);
  // Snapshot originals before wrapping either prototype (WebGL inheritance
  // varies). Wrap each owning prototype only once, including mixin ancestors.
  const entries = [];
  for (const prototype of prototypes) {
    for (const name of methods) {
      let owner = prototype;
      while (owner && !Object.prototype.hasOwnProperty.call(owner, name)) owner = Object.getPrototypeOf(owner);
      if (!owner || entries.some(entry => entry.owner === owner && entry.name === name)) continue;
      const original = owner[name];
      if (typeof original === 'function') entries.push({ owner, name, original });
    }
  }
  for (const { owner, name, original } of entries) {
    owner[name] = function(...args) {
      const result = original.apply(this, args);
      if (name === 'useProgram') {
        watch(this);
        requested.set(this, args[0]);
        return result;
      }
      if (name === 'linkProgram') {
        classified.delete(args[0]);
        if (proofs.get(this.canvas)?.program === args[0]) proofs.delete(this.canvas);
        return result;
      }
      const canvas = this.canvas;
      if (proofs.has(canvas)) return result;
      watch(this);
      const count = args[name.startsWith('drawElements') ? 1 : 2];
      const instances = name === 'drawElementsInstanced' ? args[4] : name === 'drawArraysInstanced' ? args[3] : 1;
      if (!(count > 0) || !(instances > 0)) return result;
      const program = requested.get(this);
      if (!program) return result;
      if (!classified.has(program)) {
        const shaders = (this.getAttachedShaders(program) || []).map(shader => this.getShaderSource(shader) || '').join('\n');
        classified.set(program, /^#define USE_CLEARCOATMAP\b/m.test(shaders) && /^#define USE_CLEARCOAT_ROUGHNESSMAP\b/m.test(shaders));
      }
      // A rejected useProgram can leave another program bound. Never infer
      // actual binding from the requested value. Query only candidates.
      if (classified.get(program) && this.getParameter(this.CURRENT_PROGRAM) === program &&
          this.getProgramParameter(program, this.LINK_STATUS) && !this.isContextLost()) {
        proofs.set(canvas, { context: this, program });
      }
      return result;
    };
  }
}
