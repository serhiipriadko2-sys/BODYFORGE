import { execFileSync } from 'node:child_process';
import { gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import canonical from './avatarGarmentFit.json';
import packed from './avatarGarmentFit.packed.json';
import { decodeGarmentFitRecipe, type PackedGarmentFitRecipe } from './avatarGarmentFitCodec';

describe('lossless garment fit transport', () => {
  it('restores every authored integer and both topology fingerprints exactly', () => {
    expect(decodeGarmentFitRecipe(packed)).toEqual(canonical);
    expect(packed.garments.reduce((sum, g) => sum + g.editCount, 0)).toBe(4466);
  });
  it('is reproducible from the canonical authoring file and actually smaller', () => {
    expect(execFileSync(process.execPath, ['qa/avatar-garment-fit-pack.mjs', '--check'], {encoding: 'utf8'}))
      .toContain('BODYFORGE_GARMENT_FIT_PACK_PASS');
    const before = JSON.stringify(canonical), after = JSON.stringify(packed);
    expect(Buffer.byteLength(after)).toBeLessThan(Buffer.byteLength(before) * .5);
    expect(gzipSync(after).length).toBeLessThan(gzipSync(before).length * .8);
  });
  const changed = (change: (copy: PackedGarmentFitRecipe) => void) => {
    const copy = structuredClone(packed);
    change(copy);
    return copy;
  };
  it.each([
    ['unknown format', changed(p => { p.format = 'future'; })],
    ['missing garment', changed(p => { p.garments.pop(); })],
    ['duplicate garment', changed(p => { p.garments[1].name = p.garments[0].name; })],
    ['invalid hash', changed(p => { p.garments[1].indexHash = -1; })],
    ['invalid base64', changed(p => { p.garments[1].packedEdits = '!'; })],
    ['noncanonical base64', changed(p => { p.garments[1].packedEdits += '\n'; })],
    ['truncated payload', changed(p => {
      p.garments[1].packedEdits = Buffer.from(p.garments[1].packedEdits, 'base64').subarray(0, -1).toString('base64');
    })],
    ['trailing payload', changed(p => {
      p.garments[1].packedEdits = Buffer.concat([Buffer.from(p.garments[1].packedEdits, 'base64'), Buffer.of(0)]).toString('base64');
    })],
    ['duplicate vertex', changed(p => {
      Object.assign(p.garments[1], {editCount: 1, packedEdits: Buffer.of(0, 0, 0, 0).toString('base64')});
    })],
    ['nonminimal varint', changed(p => {
      Object.assign(p.garments[1], {editCount: 1, packedEdits: Buffer.of(129, 0, 0, 0, 0).toString('base64')});
    })],
    ['overflow varint', changed(p => {
      Object.assign(p.garments[1], {editCount: 1, packedEdits: Buffer.of(128, 128, 128, 1, 0, 0, 0).toString('base64')});
    })],
    ['out-of-bounds index', changed(p => {
      Object.assign(p.garments[1], {vertexCount: 1, editCount: 1, packedEdits: Buffer.of(2, 0, 0, 0).toString('base64')});
    })],
    ['out-of-bounds vector', changed(p => {
      Object.assign(p.garments[1], {editCount: 1, packedEdits: Buffer.of(1, 176, 9, 176, 9, 176, 9).toString('base64')});
    })],
    ['unbounded edit count', changed(p => { p.garments[1].editCount = 1e9; })],
  ] as const)('rejects the entire recipe for %s', (_label, input) => {
    expect(decodeGarmentFitRecipe(input) === undefined).toBe(true);
  });
});
