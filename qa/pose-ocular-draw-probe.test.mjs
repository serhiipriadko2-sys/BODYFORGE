import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { installPoseEyeDrawProbe } from './pose-ocular-draw-probe.mjs';

const eyeSource = '#define USE_CLEARCOATMAP\n#define USE_CLEARCOAT_ROUGHNESSMAP\n';
function fixture() {
  class GL {
    canvas = (() => {
      const events = new Map();
      return {
        addEventListener(name, listener) { events.set(name, listener); },
        dispatch(name) { events.get(name)?.(); },
      };
    })();
    CURRENT_PROGRAM = 1;
    LINK_STATUS = 2;
    current = null;
    queries = { binding: 0, shader: 0, link: 0 };
    draws = 0;
    lost = false;
    useProgram(program) { if (!program?.reject) this.current = program; }
    linkProgram(program) { program.linked = true; }
    getParameter() { this.queries.binding++; return this.current; }
    getAttachedShaders(program) { this.queries.shader++; return [program]; }
    getShaderSource(program) { return program.source; }
    getProgramParameter(program) { this.queries.link++; return program.linked; }
    isContextLost() { return this.lost; }
    drawArrays() { this.draws++; return 'drawn'; }
    drawElements() { this.draws++; return 'drawn'; }
  }
  class GL2 extends GL {
    drawElementsInstanced() { this.draws++; return 'drawn'; }
    drawArraysInstanced() { this.draws++; return 'drawn'; }
  }
  const window = { WebGLRenderingContext: GL, WebGL2RenderingContext: GL2 };
  vm.runInNewContext('(' + String(installPoseEyeDrawProbe) + ')()', { window });
  return { GL, GL2, drawn: window.__poseEyeDraws };
}
const program = (source = eyeSource, linked = true) => ({ source, linked });
test('binding alone or incomplete shader defines cannot produce draw proof', () => {
  const { GL2, drawn } = fixture(), gl = new GL2();
  gl.useProgram(program());
  assert.equal(drawn.has(gl.canvas), false);
  gl.drawArrays(4, 0, 0);
  gl.drawElementsInstanced(4, 6, 1, 0, 0);
  assert.equal(drawn.has(gl.canvas), false);
  gl.useProgram(program('#define USE_CLEARCOATMAP\n'));
  for (let i = 0; i < 100; i++) gl.drawElements(4, 6, 1, 0);
  assert.equal(drawn.has(gl.canvas), false);
  assert.equal(gl.queries.shader, 1);
  assert.equal(gl.queries.binding, 0);
  assert.equal(gl.queries.link, 0);
  assert.equal(gl.draws, 102);
});
test('proves the first actual linked eye draw, then stops synchronous queries', () => {
  const { GL2, drawn } = fixture(), gl = new GL2();
  gl.useProgram(program());
  assert.equal(gl.drawElementsInstanced(4, 6, 1, 0, 2), 'drawn');
  assert.equal(drawn.has(gl.canvas), true);
  assert.deepEqual(gl.queries, { binding: 1, shader: 1, link: 1 });
  for (let i = 0; i < 1000; i++) {
    gl.useProgram(program());
    gl.drawArrays(4, 0, 3);
  }
  assert.deepEqual(gl.queries, { binding: 1, shader: 1, link: 1 });
  assert.equal(gl.draws, 1001);
});
test('rejected binding, unlinked shader and lost context never pass', () => {
  const { GL, drawn } = fixture(), gl = new GL();
  gl.useProgram(program('ordinary'));
  gl.useProgram({ ...program(), reject: true });
  gl.drawArrays(4, 0, 3);
  assert.equal(drawn.has(gl.canvas), false);
  const unlinked = program(eyeSource, false);
  gl.useProgram(unlinked);
  gl.drawElements(4, 3, 1, 0);
  assert.equal(drawn.has(gl.canvas), false);
  gl.linkProgram(unlinked);
  gl.lost = true;
  gl.drawElements(4, 3, 1, 0);
  assert.equal(drawn.has(gl.canvas), false);
  gl.lost = false;
  gl.drawElements(4, 3, 1, 0);
  assert.equal(drawn.has(gl.canvas), true);
});
test('relink invalidates classification, and proof stays scoped to each canvas', () => {
  const { GL2, drawn } = fixture(), first = new GL2(), second = new GL2();
  const ordinary = program('ordinary');
  first.useProgram(ordinary);
  first.drawArrays(4, 0, 3);
  ordinary.source = eyeSource;
  first.linkProgram(ordinary);
  first.drawArrays(4, 0, 3);
  assert.equal(drawn.has(first.canvas), true);
  assert.equal(drawn.has(second.canvas), false);
  second.drawArrays(4, 0, 3);
  assert.equal(drawn.has(second.canvas), false);
  second.useProgram(program());
  second.drawArraysInstanced(4, 0, 3, 1);
  assert.equal(drawn.has(second.canvas), true);
  assert.equal(first.draws, 2);
  assert.equal(second.draws, 2);
});

test('proof becomes stale immediately on context loss and needs a fresh draw after restoration', () => {
  const { GL2, drawn } = fixture(), gl = new GL2();
  gl.useProgram(program());
  gl.drawArrays(4, 0, 3);
  assert.equal(drawn.has(gl.canvas), true);
  gl.lost = true;
  // The loss event may still be queued: consumption must already fail closed.
  assert.equal(drawn.has(gl.canvas), false);
  gl.canvas.dispatch('webglcontextlost');
  gl.lost = false;
  gl.current = null;
  gl.canvas.dispatch('webglcontextrestored');
  gl.drawArrays(4, 0, 3);
  assert.equal(drawn.has(gl.canvas), false);
  gl.useProgram(program());
  gl.drawArrays(4, 0, 3);
  assert.equal(drawn.has(gl.canvas), true);
});
test('relink of the proven program revokes proof until another qualifying draw', () => {
  const { GL2, drawn } = fixture(), gl = new GL2(), eye = program();
  gl.useProgram(eye);
  gl.drawArrays(4, 0, 3);
  assert.equal(drawn.has(gl.canvas), true);
  eye.source = 'ordinary';
  gl.linkProgram(eye);
  assert.equal(drawn.has(gl.canvas), false);
  gl.drawArrays(4, 0, 3);
  assert.equal(drawn.has(gl.canvas), false);
  eye.source = eyeSource;
  gl.linkProgram(eye);
  gl.drawArrays(4, 0, 3);
  assert.equal(drawn.has(gl.canvas), true);
});
