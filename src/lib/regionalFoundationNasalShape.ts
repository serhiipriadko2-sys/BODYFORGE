import type { SparseFields, SparsePart } from './zoneMorphRuntime';

export const NASAL_SHAPE_ID = 'BF_V32_NasalSill';
const COUNT = 194, STRIDE = 52, VERTICES = 41476;
const POSITION_PIN = 'de74cfe31458b17f28b096300d4ce319a294c16f997f297b934e725b7d0668ff';

/** Static, topology-preserving recess of the existing nostril sill.
 * Offline geometry envelope: maximum posterior displacement 2.2 mm.
 * Loader verifies SHA-256. Validate every original row, protected index,
 * and candidate envelope before changing either immutable rest buffer. */
export function repairNasalSill(fields: SparseFields, part: SparsePart, restP: Float32Array,
  restN: Float32Array, bytes: ArrayBuffer, blink: Uint32Array, extras: Uint32Array): number {
  if (part.name !== 'BF_Foundation_Skin' || part.vertices !== VERTICES ||
      part.positionSha256 !== POSITION_PIN || !fields.parts.includes(part) ||
      restP.length !== VERTICES * 3 || restN.length !== restP.length ||
      restP === restN || bytes.byteLength !== COUNT * STRIDE ||
      blink.length !== 2285 || extras.length !== 48) throw Error('Invalid nasal sill scope');
  const view = new DataView(bytes), rows = new Float32Array(COUNT * 13);
  const protectedIds = new Set([...blink, ...extras]), touched = new Set<number>();
  let last = -1;
  for (let i = 0; i < COUNT; i++) {
    const off = i * 13;
    for (let k = 0; k < 13; k++) {
      const v = view.getFloat32((off + k) * 4, true);
      if (!Number.isFinite(v)) throw Error('Nonfinite nasal sill row');
      rows[off + k] = v;
    }
    const id = rows[off], j = id * 3;
    if (!Number.isInteger(id) || id <= last || id >= VERTICES || protectedIds.has(id))
      throw Error('Invalid nasal sill vertex');
    last = id; touched.add(id);
    for (let k = 0; k < 3; k++) if (restP[j + k] !== rows[off + 1 + k] || restN[j + k] !== rows[off + 4 + k])
      throw Error('Nasal sill preimage mismatch');
    const [x,y,z,nx,ny,nz,px,py,pz,qx,qy,qz] = rows.subarray(off + 1, off + 13);
    if (Math.abs(x) < .004 || Math.abs(x) > .014 || y < 1.528 || y > 1.536 ||
        z < .133 || z > .157 || px !== x || py !== y || pz > z || z - pz > .002201 ||
        Math.abs(Math.hypot(qx,qy,qz)-1) > 2e-5 || nx*qx+ny*qy+nz*qz < .75)
      throw Error('Nasal sill outside measured envelope');
  }
  for (const ch of part.channels) for (let i = 0; i < ch.count; i++)
    if (touched.has(fields.data.getUint32(ch.offset+i*28,true))) throw Error('Nasal sill intersects paid field');
  for (let i = 0; i < COUNT; i++) {
    const off = i*13, j = rows[off]*3;
    restP.set(rows.subarray(off+7,off+10),j);
    restN.set(rows.subarray(off+10,off+13),j);
  }
  return touched.size;
}
