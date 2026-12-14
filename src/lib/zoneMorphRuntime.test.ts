import { describe, expect, it } from 'vitest';
import { applyZonePart, createZoneDeformationTransaction, ZONE_CHANNELS, ZONE_MESH_NAMES, type SparseFields, type SparsePart, type ZoneWeights } from './zoneMorphRuntime';

function fixture() {
  const part: SparsePart = { name: ZONE_MESH_NAMES[0], vertices: 1, positionSha256: '0'.repeat(64),
    channels: ZONE_CHANNELS.map(key => ({ key, count: 0, offset: 0 })) };
  const data = new DataView(new ArrayBuffer(28));
  data.setFloat32(4, .125, true);
  part.channels[0].count = 1;
  const fields: SparseFields = { data, parts: [part] };
  const weights: ZoneWeights = Object.fromEntries(ZONE_CHANNELS.map(key => [key, 0]));
  weights.BUILD_LEAN = 1;
  return { fields, part, weights, restP: new Float32Array([1, 2, 3]), restN: new Float32Array([0, 1, 0]),
    outP: new Float32Array([4, 5, 6]), outN: new Float32Array([0, 0, 1]) };
}

describe('regional deformation input safety', () => {
  it('rejects a late invalid weight before touching either output', () => {
    const f = fixture();
    f.weights[ZONE_CHANNELS[ZONE_CHANNELS.length - 1]] = NaN;
    expect(() => applyZonePart(f.fields, f.part, f.restP, f.restN, f.outP, f.outN, f.weights)).toThrow();
    expect(Array.from(f.outP)).toEqual([4, 5, 6]);
    expect(Array.from(f.outN)).toEqual([0, 0, 1]);
  });
  it('rejects nonfinite rest positions', () => {
    const f = fixture();
    f.restP[1] = Infinity;
    expect(() => applyZonePart(f.fields, f.part, f.restP, f.restN, f.outP, f.outN, f.weights)).toThrow();
  });
  it('rejects overlapping views before corrupting an immutable rest buffer', () => {
    const f = fixture(), shared = new Float32Array([1, 2, 3, 4]);
    expect(() => applyZonePart(f.fields, f.part, shared.subarray(0, 3), f.restN, shared.subarray(1, 4), f.outN, f.weights)).toThrow();
    expect(Array.from(shared)).toEqual([1, 2, 3, 4]);
  });
});

describe('regional multi-mesh publication', () => {
  function transactionFixture() {
    const f = fixture();
    const targets = ZONE_MESH_NAMES.map(name => ({
      part: { ...f.part, name }, restP: f.restP.slice(), restN: f.restN.slice(),
      outP: f.outP.slice(), outN: f.outN.slice(),
    }));
    const fields = { data: f.fields.data, parts: targets.map(t => t.part) };
    return { fields, targets, weights: f.weights };
  }
  const snapshot = (targets: ReturnType<typeof transactionFixture>['targets']) =>
    targets.map(t => [Array.from(t.outP),Array.from(t.outN)]);
  it('does not publish any mesh when the last mesh has an invalid normal', () => {
    const f = transactionFixture(), apply = createZoneDeformationTransaction(f.fields,f.targets);
    apply(f.weights);
    const before = snapshot(f.targets);
    f.targets[3].restN.fill(0);
    expect(() => apply({ ...f.weights, BUILD_LEAN: .5 })).toThrow('Invalid deformed normal');
    expect(snapshot(f.targets)).toEqual(before);
    f.targets[3].restN.set([0,1,0]);
    apply({ ...f.weights, BUILD_LEAN: .5 });
    for (const target of f.targets) {
      expect(Array.from(target.outP)).toEqual([1.0625,2,3]);
      expect(Array.from(target.outN)).toEqual([0,1,0]);
      expect(Array.from(target.restP)).toEqual([1,2,3]);
    }
  });
  it('blocks cross-mesh aliases and duplicate/missing targets', () => {
    const f = transactionFixture();
    expect(() => createZoneDeformationTransaction(f.fields,f.targets.slice(1))).toThrow();
    expect(() => createZoneDeformationTransaction(f.fields,[f.targets[0],...f.targets.slice(0,3)])).toThrow();
    const aliased = f.targets.map((t,i) => i===3 ? {...t,outN:f.targets[0].restP} : t);
    expect(() => createZoneDeformationTransaction(f.fields,aliased)).toThrow('Overlapping field buffers');
  });
  it('matches direct deformation exactly and resets without accumulation', () => {
    const f = transactionFixture(), apply = createZoneDeformationTransaction(f.fields,f.targets);
    const expectedP = new Float32Array(3), expectedN = new Float32Array(3);
    for (const weight of [0,.5,1,.25,0,1,0]) {
      const w = {...f.weights,BUILD_LEAN:weight};
      apply(w);
      applyZonePart(f.fields,f.targets[0].part,f.targets[0].restP,f.targets[0].restN,expectedP,expectedN,w);
      for (const target of f.targets) {
        expect(target.outP).toEqual(expectedP);
        expect(target.outN).toEqual(expectedN);
      }
    }
  });
  it('rejects a detached late output before any publication', () => {
    const f = transactionFixture(), apply = createZoneDeformationTransaction(f.fields,f.targets);
    const before = snapshot(f.targets.slice(0,3));
    structuredClone(f.targets[3].outP.buffer,{transfer:[f.targets[3].outP.buffer]});
    expect(() => apply(f.weights)).toThrow('Invalid live field buffers');
    expect(snapshot(f.targets.slice(0,3))).toEqual(before);
  });
});
