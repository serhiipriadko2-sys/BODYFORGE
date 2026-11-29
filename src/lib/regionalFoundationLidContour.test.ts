import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { BLINK_ASSET_PIN, LASH_ASSET_PIN, ZONE_ASSET_PINS_V28 } from './zoneAssetPins';
import { createFoundationLidExtras, prepareFoundationLidContour } from './regionalFoundationLidContour';
import type { SparseFields, SparsePart } from './zoneMorphRuntime';

const BLINK = 2285, COUNT = 849, LASH = 3420, FRAMES = 21, H = 504;
const HEADER = 8 + H + COUNT * 4, LASH_OFFSET = 8 + 168 + LASH * 20 + 8550 * 4;
const positionPin = 'de74cfe31458b17f28b096300d4ce319a294c16f997f297b934e725b7d0668ff';
function fixture() {
  const part: SparsePart = { name: 'BF_Foundation_Skin', vertices: 41476, positionSha256: positionPin, channels: [] };
  const fields: SparseFields = { data: new DataView(new ArrayBuffer(28)), parts: [part] };
  const p = new Float32Array(part.vertices * 3), n = p.slice();
  const ids = Uint32Array.from({ length: BLINK }, (_, i) => i + 100);
  const cids = Uint32Array.from({ length: COUNT }, (_, i) => i < 801 ? i + 100 : i - 801 + 3000);
  for (const id of [...ids, ...cids]) { p.set([.032, 1.574, .135], id * 3); n.set([0, 0, 1], id * 3); }
  const blink = { ids, values: new Float32Array(FRAMES * BLINK * 6) };
  const lashes = new ArrayBuffer(LASH_ASSET_PIN.bytes), lv = new DataView(lashes);
  lv.setUint32(0, 0x42464c31, false); lv.setUint32(4, 168, true);
  const bytes = new ArrayBuffer(2155484), v = new DataView(bytes);
  const h = new TextEncoder().encode(JSON.stringify({
    version: 1, mesh: part.name, skinVertices: part.vertices, count: COUNT, frames: FRAMES,
    lashVertices: LASH, strengthMm: .25, fadeStart: .15, fadeEnd: .55,
    sourceBlinkSha256: BLINK_ASSET_PIN.sha256, sourceLashSha256: LASH_ASSET_PIN.sha256,
    sourceModelSha256: ZONE_ASSET_PINS_V28.model.sha256, sourceFieldSha256: ZONE_ASSET_PINS_V28.fields.sha256,
  }));
  expect(h.length).toBeLessThanOrEqual(H);
  v.setUint32(0, 0x42464331, false); v.setUint32(4, H, true);
  new Uint8Array(bytes, 8, H).fill(32); new Uint8Array(bytes, 8, h.length).set(h);
  for (let i = 0; i < COUNT; i++) v.setUint32(8 + H + 4 * i, cids[i], true);
  const lstart = HEADER + FRAMES * COUNT * 24;
  for (let f = 0; f < FRAMES; f++) {
    for (let i = 0; i < BLINK; i++) blink.values.set([.032, 1.574 - .0003 * f, .135, 0, 0, 1], (f * BLINK + i) * 6);
    for (let i = 0; i < COUNT; i++) {
      const row = i < 801 ? blink.values.subarray((f * BLINK + i) * 6, (f * BLINK + i) * 6 + 6).slice() :
        new Float32Array([.032, 1.574, .135, 0, 0, 1]);
      if (f < 11) row[2] -= .0002 * (1 - f / 11);
      for (let k = 0; k < 6; k++) v.setFloat32(HEADER + (f * COUNT + i) * 24 + 4 * k, row[k], true);
    }
    for (let i = 0; i < LASH; i++) {
      const row = new Float32Array([.032, 1.574 - .0003 * f, .137, 0, 0, 1]);
      for (let k = 0; k < 6; k++) lv.setFloat32(LASH_OFFSET + (f * LASH + i) * 24 + 4 * k, row[k], true);
      if (f < 11) row[2] -= .0002 * (1 - f / 11);
      for (let k = 0; k < 6; k++) v.setFloat32(lstart + (f * LASH + i) * 24 + 4 * k, row[k], true);
    }
  }
  return { bytes, v, p, n, blink, lashes, fields, part, cids };
}
const same = (a: ArrayLike<number>, b: ArrayLike<number>) => a.length === b.length && Array.prototype.every.call(a, (v: number, i: number) => v === b[i]);
const prepare = (x: ReturnType<typeof fixture>) =>
  prepareFoundationLidContour(x.bytes, x.fields, x.part, x.p, x.n, x.blink, x.lashes);

describe('V30 pinned eyelid contour preparation', () => {
  it('patches only the original 801 blink rows, retains 48 extras, and copies source data', () => {
    const x = fixture(), old = x.blink.values.slice(), oldLash = x.lashes.slice(0), pp = x.p.slice(), nn = x.n.slice();
    const r = prepare(x);
    expect(r.blink.ids).not.toBe(x.blink.ids); expect(r.blink.values).not.toBe(x.blink.values);
    expect(r.extras.ids).toEqual(x.cids.slice(801)); expect(r.extras.values.length).toBe(48 * 21 * 6);
    expect(r.blink.values[2]).toBeLessThan(old[2]);
    for (let f = 0; f < FRAMES; f++) {
      const offset = (f * BLINK + 801) * 6;
      expect(same(r.blink.values.subarray(offset, (f + 1) * BLINK * 6), old.subarray(offset, (f + 1) * BLINK * 6))).toBe(true);
    }
    expect(same(r.blink.values.subarray(11 * BLINK * 6), old.subarray(11 * BLINK * 6))).toBe(true);
    expect(same(new Uint8Array(r.lashes, LASH_OFFSET + 11 * LASH * 24), new Uint8Array(oldLash, LASH_OFFSET + 11 * LASH * 24))).toBe(true);
    expect(same(x.blink.values, old)).toBe(true); expect(same(new Uint8Array(x.lashes), new Uint8Array(oldLash))).toBe(true);
    expect(same(x.p, pp)).toBe(true); expect(same(x.n, nn)).toBe(true);
  });
  it('rejects invalid header, nonfinite rows, excessive movement, altered closed phase and duplicate IDs', () => {
    const mutations = [
      (x: ReturnType<typeof fixture>) => x.v.setUint32(0, 0, false),
      (x: ReturnType<typeof fixture>) => x.v.setFloat32(HEADER, NaN, true),
      (x: ReturnType<typeof fixture>) => x.v.setFloat32(HEADER + 8, .13, true),
      (x: ReturnType<typeof fixture>) => x.v.setFloat32(HEADER + 11 * COUNT * 24 + 8, .13499, true),
      (x: ReturnType<typeof fixture>) => x.v.setUint32(8 + H + 4, x.cids[0], true),
    ];
    for (const mutate of mutations) { const x = fixture(); mutate(x); expect(() => prepare(x)).toThrow(); }
  });
  it('rejects paid overlap and mismatched rest preimage without touching source arrays', () => {
    const x = fixture(); x.part.channels.push({ key: 'BUILD_LEAN', count: 1, offset: 0 });
    x.fields.data.setUint32(0, x.cids[0], true);
    const old = x.blink.values.slice();
    expect(() => prepare(x)).toThrow('paid field'); expect(same(x.blink.values, old)).toBe(true);
    const y = fixture(); y.p[y.cids[801] * 3 + 2] += .001;
    expect(() => prepare(y)).toThrow('envelope');
  });
  it('interpolates, restores closed geometry, reapplies after growth and resets deterministically', () => {
    const x = fixture(), r = prepare(x), g = new THREE.BufferGeometry(), material = new THREE.MeshBasicMaterial();
    const p = new THREE.BufferAttribute(x.p.slice(), 3), n = new THREE.BufferAttribute(x.n.slice(), 3);
    g.setAttribute('position', p); g.setAttribute('normal', n);
    const mesh = new THREE.SkinnedMesh(g, material); mesh.name = 'BF_Foundation_Skin';
    try {
      const rig = createFoundationLidExtras(mesh, r.extras), id = r.extras.ids[0];
      rig.reset(); const neutral = p.array.slice();
      expect(p.getZ(id)).toBeLessThan(x.p[id * 3 + 2]);
      rig.pose(1); expect(same(p.array, x.p)).toBe(true);
      rig.pose(.275); const mid = p.array.slice();
      for (let i = 0; i < 20; i++) { rig.pose(i / 20); rig.pose(.275); }
      expect(same(p.array, mid)).toBe(true);
      p.array.set(x.p); rig.reapply(); expect(same(p.array, mid)).toBe(true);
      rig.reset(); expect(same(p.array, neutral)).toBe(true);
      rig.pose(NaN); expect(same(p.array, neutral)).toBe(true);
    } finally { g.dispose(); material.dispose(); }
  });
});
