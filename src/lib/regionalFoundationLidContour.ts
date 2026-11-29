import * as THREE from 'three';
import type { FoundationBlinkFields, FoundationBlinkRig } from './regionalFoundationBlink';
import type { SparseFields, SparsePart } from './zoneMorphRuntime';
import { BLINK_ASSET_PIN, LASH_ASSET_PIN, ZONE_ASSET_PINS_V28 } from './zoneAssetPins';

export const LID_CONTOUR_ID = 'BF_V30_LidContour';
const COUNT = 849, EXTRA = 48, BLINK = 2285, LASH = 3420, FRAMES = 21;
const HEADER = 504, BYTES = 2155484, LASH_HEADER = 168, LASH_INDICES = 8550;
const LASH_OFFSET = 8 + LASH_HEADER + 20 * LASH + 4 * LASH_INDICES;
const POSITION_PIN = 'de74cfe31458b17f28b096300d4ce319a294c16f997f297b934e725b7d0668ff';

export interface LidContourFields {
  blink: FoundationBlinkFields;
  lashes: ArrayBuffer;
  extras: FoundationBlinkFields;
}

/** Prepare independent copies of the validated V10 and V13 trajectories.
 * The V30 contour was screened on the actual repaired donor: 0.25 mm radial
 * relief outside 13.1 mm, fading to the exact original by blink 0.55.
 * The outer 48 skin vertices are a small additional animation layer, not
 * paid morphs. No changes to the immutable neutral or growth proof arrays.
 * The loader MUST pin the binary and the original inputs before calling. */
export function prepareFoundationLidContour(bytes: ArrayBuffer, fields: SparseFields, part: SparsePart,
  restP: Float32Array, restN: Float32Array, blink: FoundationBlinkFields, lashes: ArrayBuffer): LidContourFields {
  if (bytes.byteLength !== BYTES || part.name !== 'BF_Foundation_Skin' ||
      part.vertices !== 41476 || part.positionSha256 !== POSITION_PIN || !fields.parts.includes(part) ||
      restP.length !== part.vertices * 3 || restN.length !== restP.length ||
      blink.ids.length !== BLINK || blink.values.length !== FRAMES * BLINK * 6 ||
      lashes.byteLength !== LASH_ASSET_PIN.bytes) throw Error('Invalid lid contour scope');
  const view = new DataView(bytes);
  if (view.getUint32(0, false) !== 0x42464331 || view.getUint32(4, true) !== HEADER ||
      8 + HEADER + COUNT * 4 + FRAMES * (COUNT + LASH) * 24 !== BYTES) throw Error('Invalid lid contour header');
  const h = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(new Uint8Array(bytes, 8, HEADER)));
  if (!h || h.version !== 1 || h.mesh !== part.name || h.skinVertices !== part.vertices ||
      h.count !== COUNT || h.frames !== FRAMES || h.lashVertices !== LASH ||
      h.strengthMm !== .25 || h.fadeStart !== .15 || h.fadeEnd !== .55 ||
      h.sourceBlinkSha256 !== BLINK_ASSET_PIN.sha256 || h.sourceLashSha256 !== LASH_ASSET_PIN.sha256 ||
      h.sourceModelSha256 !== ZONE_ASSET_PINS_V28.model.sha256 ||
      h.sourceFieldSha256 !== ZONE_ASSET_PINS_V28.fields.sha256) throw Error('Invalid lid contour provenance');
  const lv = new DataView(lashes);
  if (lv.getUint32(0, false) !== 0x42464c31 || lv.getUint32(4, true) !== LASH_HEADER ||
      LASH_OFFSET + FRAMES * LASH * 24 !== lashes.byteLength) throw Error('Invalid source lash layout');
  const ids = new Uint32Array(COUNT), blinkMap = new Map<number, number>();
  for (let i = 0; i < BLINK; i++) {
    const id = blink.ids[i];
    if (id >= part.vertices || (i > 0 && id <= blink.ids[i - 1])) throw Error('Invalid source blink order');
    blinkMap.set(id, i);
  }
  const extraIds: number[] = [], extraMap = new Map<number, number>();
  for (let i = 0; i < COUNT; i++) {
    const id = view.getUint32(8 + HEADER + i * 4, true), k = id * 3;
    if (id >= part.vertices || (i > 0 && id <= ids[i - 1]) ||
        Math.abs(restP[k]) < .014 || Math.abs(restP[k]) > .054 ||
        restP[k + 1] < 1.55 || restP[k + 1] > 1.60 || restP[k + 2] < .121 ||
        ![restP[k], restP[k + 1], restP[k + 2]].every(Number.isFinite)) throw Error('Invalid lid contour vertex');
    ids[i] = id;
    if (!blinkMap.has(id)) { extraMap.set(id, extraIds.length); extraIds.push(id); }
  }
  if (extraIds.length !== EXTRA) throw Error('Invalid lid contour extras');
  const touched = new Set(ids);
  for (const ch of part.channels) for (let i = 0; i < ch.count; i++) {
    if (touched.has(fields.data.getUint32(ch.offset + i * 28, true))) throw Error('Lid contour touches paid field');
  }
  const blinkCopy = blink.values.slice(), lashCopy = lashes.slice(0), target = new DataView(lashCopy);
  const extraValues = new Float32Array(FRAMES * EXTRA * 6), start = 8 + HEADER + COUNT * 4;
  const lashStart = start + FRAMES * COUNT * 24;
  const row = new Float32Array(6), base = new Float32Array(6);
  function checkedRow(offset: number, frame: number) {
    for (let k = 0; k < 6; k++) row[k] = view.getFloat32(offset + k * 4, true);
    if (!row.every(Number.isFinite) || !base.every(Number.isFinite) ||
        Math.hypot(row[0] - base[0], row[1] - base[1], row[2] - base[2]) > .000251 ||
        Math.abs(Math.hypot(row[3], row[4], row[5]) - 1) > 2e-5 ||
        row[3] * base[3] + row[4] * base[4] + row[5] * base[5] < .90 ||
        (frame >= 11 && row.some((x, i) => x !== base[i]))) throw Error('Lid contour outside validated envelope');
  }
  for (let frame = 0; frame < FRAMES; frame++) {
    for (let i = 0; i < COUNT; i++) {
      const id = ids[i], j = blinkMap.get(id);
      if (j === undefined) {
        for (let k = 0; k < 3; k++) { base[k] = restP[id * 3 + k]; base[k + 3] = restN[id * 3 + k]; }
      } else base.set(blink.values.subarray((frame * BLINK + j) * 6, (frame * BLINK + j) * 6 + 6));
      checkedRow(start + (frame * COUNT + i) * 24, frame);
      if (j === undefined) extraValues.set(row, (frame * EXTRA + extraMap.get(id)!) * 6);
      else blinkCopy.set(row, (frame * BLINK + j) * 6);
    }
    for (let i = 0; i < LASH; i++) {
      const a = (frame * LASH + i) * 24;
      for (let k = 0; k < 6; k++) base[k] = lv.getFloat32(LASH_OFFSET + a + k * 4, true);
      checkedRow(lashStart + a, frame);
      for (let k = 0; k < 6; k++) target.setFloat32(LASH_OFFSET + a + k * 4, row[k], true);
    }
  }
  return { blink: { ids: blink.ids.slice(), values: blinkCopy }, lashes: lashCopy,
    extras: { ids: Uint32Array.from(extraIds), values: extraValues } };
}

/** Only the 48 vertices outside the original V10 blink field need a new
 * per-pose write. Existing blink and lash rigs interpolate the other rows. */
export function createFoundationLidExtras(mesh: THREE.SkinnedMesh, field: FoundationBlinkFields): FoundationBlinkRig {
  const p = mesh.geometry.getAttribute('position'), n = mesh.geometry.getAttribute('normal');
  if (mesh.name !== 'BF_Foundation_Skin' || !(p instanceof THREE.BufferAttribute) ||
      !(n instanceof THREE.BufferAttribute) || !(p.array instanceof Float32Array) ||
      !(n.array instanceof Float32Array) || p.count !== 41476 || n.count !== p.count ||
      p.itemSize !== 3 || n.itemSize !== 3 || field.ids.length !== EXTRA ||
      field.values.length !== EXTRA * FRAMES * 6) throw Error('Invalid lid extra geometry');
  if (field.ids.some((id, i) => id >= p.count || (i > 0 && id <= field.ids[i - 1])) ||
      !field.values.every(Number.isFinite)) throw Error('Invalid lid extra field');
  let current = 0, applied = false;
  const write = (b: number) => {
    const a = b * (FRAMES - 1), frame = Math.min(FRAMES - 2, Math.floor(a)), t = a - frame;
    for (let i = 0; i < EXTRA; i++) {
      const j = (frame * EXTRA + i) * 6, z = j + EXTRA * 6, id = field.ids[i];
      const mix = (k: number) => field.values[j + k] * (1 - t) + field.values[z + k] * t;
      p.setXYZ(id, mix(0), mix(1), mix(2));
      const x = mix(3), y = mix(4), zz = mix(5), len = Math.hypot(x, y, zz);
      if (!Number.isFinite(len) || len < 1e-6) throw Error('Invalid lid extra normal');
      n.setXYZ(id, x / len, y / len, zz / len);
    }
    p.needsUpdate = n.needsUpdate = true; applied = true;
  };
  const pose = (b: number) => {
    const next = Number.isFinite(b) ? THREE.MathUtils.clamp(b, 0, 1) : 0;
    if (applied && current === next) return;
    current = next; write(current);
  };
  return { pose, reset: () => pose(0), reapply: () => write(current) };
}
