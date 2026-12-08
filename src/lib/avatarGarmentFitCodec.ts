// BF-306: lossless, bounded decoding of the generated garment fit recipe.
// Index gaps are positive unsigned varints. Signed coordinate deltas use
// ZigZag varints. The original integer units and topology hashes are unchanged.
export interface GarmentFitSpec {
  name: string;
  vertexCount: number;
  positionHash: number;
  indexHash: number;
  edits: number[][];
}
interface GarmentFitRecipe {
  version: string;
  sourceSha256: string;
  seamSha256: string;
  garments: GarmentFitSpec[];
}
interface PackedSpec extends Omit<GarmentFitSpec, 'edits'> {
  editCount: number;
  packedEdits: string;
}
export interface PackedGarmentFitRecipe extends Omit<GarmentFitRecipe, 'garments'> {
  format: string;
  garments: PackedSpec[];
}
const hash = (value: string) => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const uint32 = (value: number) => Number.isInteger(value) && value >= 0 && value <= 0xffffffff;
const names = ['BODYFORGE_Shirt', 'BODYFORGE_Shorts'] as const;

function decodeSpec(spec: PackedSpec, name: string): GarmentFitSpec {
  const { vertexCount, positionHash, indexHash, editCount, packedEdits } = spec;
  if (spec.name !== name || !Number.isInteger(vertexCount) || vertexCount < 1 || vertexCount > 65535 ||
      !uint32(positionHash) || !uint32(indexHash) ||
      !Number.isInteger(editCount) || editCount < 1 || editCount > vertexCount ||
      typeof packedEdits !== 'string' || packedEdits.length > 4 * Math.ceil(editCount * 9 / 3)) {
    throw Error('Garment fit packed specification');
  }
  // Reject noncanonical base64 and bound allocation before decoding.
  const bytes = atob(packedEdits);
  if (btoa(bytes) !== packedEdits || bytes.length < editCount * 4 || bytes.length > editCount * 9) {
    throw Error('Garment fit packed bytes');
  }
  let offset = 0;
  function readUnsigned(max: number): number {
    let value = 0;
    for (let shift = 0; shift <= 14; shift += 7) {
      if (offset >= bytes.length) throw Error('Garment fit truncated varint');
      const byte = bytes.charCodeAt(offset++);
      value += (byte & 127) * 2 ** shift;
      if ((byte & 128) === 0) {
        if (value > max || (shift > 0 && byte === 0)) throw Error('Garment fit varint bounds');
        return value;
      }
    }
    throw Error('Garment fit varint overflow');
  }
  const readSigned = () => {
    const value = readUnsigned(1800);
    return value % 2 === 0 ? value / 2 : -(value + 1) / 2;
  };
  const edits: number[][] = [];
  let previous = -1;
  for (let n = 0; n < editCount; n++) {
    const gap = readUnsigned(vertexCount);
    const i = previous + gap;
    const x = readSigned(), y = readSigned(), z = readSigned();
    if (gap === 0 || i >= vertexCount || Math.hypot(x, y, z) > .009 * 1e5) {
      throw Error('Garment fit edit bounds');
    }
    edits.push([i, x, y, z]);
    previous = i;
  }
  if (offset !== bytes.length) throw Error('Garment fit trailing bytes');
  return { name, vertexCount, positionHash, indexHash, edits };
}

/** Decode both garments or neither; malformed optional detail retains the base. */
export function decodeGarmentFitRecipe(packed: PackedGarmentFitRecipe): GarmentFitRecipe | undefined {
  try {
    if (packed.format !== 'delta-zigzag-v1' || packed.version !== 'tailored-v1' ||
        !hash(packed.sourceSha256) || !hash(packed.seamSha256) ||
        !Array.isArray(packed.garments) || packed.garments.length !== names.length) return;
    return {
      version: packed.version, sourceSha256: packed.sourceSha256, seamSha256: packed.seamSha256,
      garments: names.map((name, i) => decodeSpec(packed.garments[i], name)),
    };
  } catch {
    return undefined;
  }
}
