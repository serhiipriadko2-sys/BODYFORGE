// Baku Psychoscript. Inspect a V19 copy without repairing its drivers.
// Use a fresh --root directory for each run.
const names = ['FullBody','ShortTrunks'];
const meshes = names.map(n=>D.objects.get('BF_Reference_'+n+'_DRAFT'));
const initial = C.scene.frame_current;
let maxError = 0;
try {
  for (let i=1; i<=13; i++) {
    C.scene.frame_set(i);
    const g = C.evaluated_depsgraph_get();
    for (const [idx,o] of meshes.entries()) {
      const m = o.evaluated_get(g).data, keys = o.data.shape_keys.key_blocks;
      if (keys.length!==31 || o.data.shape_keys.animation_data.drivers.length!==30)
        throw Error('Unexpected shape keys or drivers');
      const p = new Float32Array(m.vertices.length*3);
      m.vertices.foreach_get('co',p);
      const file = names[idx]+i+'.bin';
      if (fs.exists(file)) throw Error('Output already exists: '+file);
      fs.write_bytes(file,p);
      const t = (i-1)/12;
      for (let k=1; k<keys.length; k++) {
        const expected = keys[k].name.endsWith('_RELIEF') ? .35*t+.65*t*t : t;
        maxError = Math.max(maxError,Math.abs(keys[k].value-expected));
      }
    }
  }
} finally {
  C.scene.frame_set(initial);
}
if (!(maxError<2e-6)) throw Error('Growth curve mismatch: '+maxError);
return {maxError};
