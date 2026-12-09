// BF-306: the readable Blender recipe is the single authoring source.
// Regenerate with: node qa/avatar-garment-fit-pack.mjs --write
// Verify without writing: node qa/avatar-garment-fit-pack.mjs --check
import fs from 'node:fs';

const source = new URL('../src/lib/avatarGarmentFit.json', import.meta.url);
const target = new URL('../src/lib/avatarGarmentFit.packed.json', import.meta.url);
const format = 'delta-zigzag-v1';
const isHash = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const isUint32 = value => Number.isInteger(value) && value >= 0 && value <= 0xffffffff;
const names = ['BODYFORGE_Shirt', 'BODYFORGE_Shorts'];
const recipe = JSON.parse(fs.readFileSync(source, 'utf8'));
if (Object.keys(recipe).sort().join(',') !== 'garments,seamSha256,sourceSha256,version' ||
    recipe.version !== 'tailored-v1' || !isHash(recipe.sourceSha256) || !isHash(recipe.seamSha256) ||
    !Array.isArray(recipe.garments) || recipe.garments.length !== names.length) {
  throw Error('Unsupported garment fit recipe');
}

const garments = recipe.garments.map((spec, index) => {
  const {name, vertexCount, positionHash, indexHash, edits} = spec;
  if (Object.keys(spec).sort().join(',') !== 'edits,indexHash,name,positionHash,vertexCount' ||
      name !== names[index] || !Number.isInteger(vertexCount) || vertexCount < 1 || vertexCount > 65535 ||
      !isUint32(positionHash) || !isUint32(indexHash) ||
      !Array.isArray(edits) || edits.length < 1 || edits.length > vertexCount) {
    throw Error('Unsupported garment fit specification');
  }
  const bytes = [];
  function writeUnsigned(value) {
    while (value >= 128) {
      bytes.push((value & 127) | 128);
      value >>>= 7;
    }
    bytes.push(value);
  }
  let previous = -1;
  for (const edit of edits) {
    if (!Array.isArray(edit) || edit.length !== 4 || !edit.every(Number.isInteger)) {
      throw Error('Invalid garment edit');
    }
    const [i, x, y, z] = edit;
    if (i <= previous || i >= vertexCount || Math.hypot(x, y, z) > .009 * 1e5) {
      throw Error('Garment edit outside source bounds');
    }
    writeUnsigned(i - previous);
    previous = i;
    for (const value of [x, y, z]) writeUnsigned(value >= 0 ? 2 * value : -2 * value - 1);
  }
  return { name, vertexCount, positionHash, indexHash, editCount: edits.length,
    packedEdits: Buffer.from(bytes).toString('base64') };
});
const packed = { format, version: recipe.version, sourceSha256: recipe.sourceSha256,
  seamSha256: recipe.seamSha256, garments };
const expected = JSON.stringify(packed) + '\n';
if (process.argv.length !== 3) throw Error('Choose --write or --check');
if (process.argv[2] === '--write') fs.writeFileSync(target, expected, 'utf8');
else if (process.argv[2] !== '--check') throw Error('Choose --write or --check');
if (fs.readFileSync(target, 'utf8').replace(/\r\n/g, '\n') !== expected) {
  throw Error('Packed garment fit recipe drift; regenerate from canonical JSON');
}
console.log('BODYFORGE_GARMENT_FIT_PACK_PASS', JSON.stringify({
  edits: garments.reduce((sum, spec) => sum + spec.editCount, 0), bytes: Buffer.byteLength(expected),
}));
