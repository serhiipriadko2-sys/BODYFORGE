// Psychoscript. Run once on a fresh V18 copy with ba script --root <empty directory>.
// Retain the skull cap, strand roots and the separate baby hairs.
const h = D.objects.get('BF_Foundation_Hair_reference_swept');
const mesh = h.data;
if (mesh.vertices.length !== 118629 || mesh.polygons.length !== 52603 || fs.exists('sweep.bin')) {
  throw Error('Expected pinned V18 topology and an unused output directory');
}
const xyz = new Float32Array(3 * mesh.vertices.length);
mesh.vertices.foreach_get('co', xyz);
const fade = t => t <= 0 ? 0 : t >= 1 ? 1 : t*t*(3-2*t);
const cap = 3329, count = 7400;
let changed = 0;
for(let i=0;i<count;i++){
  const b=3*(cap+i*14);
  const row = k => [0,1,2].map(c=>.5*(xyz[b+6*k+c]+xyz[b+6*k+c+3]));
  const original=Array.from({length:7},(_,k)=>row(k));
  const crown=fade((Math.max(...original.map(v=>v[2]))-1.613)/.058);
  if(!crown)continue;
  changed++;
  let curve=original;
  // Fair the centreline, not the two edges independently.
  for(let pass=0;pass<2;pass++){
    curve=curve.map((p,k)=> k===0||k===6 ? p :
      p.map((v,c)=>v+.225*(curve[k-1][c]+curve[k+1][c]-2*v)));
  }
  for(let k=1;k<7;k++){
    const s=crown*fade((original[k][2]-1.61)/.05);
    const taper=1-s*(.19+.62*fade((k-2)/4));
    for(let c=0;c<3;c++){
      const j=b+6*k+c;
      const mid=original[k][c]+s*(curve[k][c]-original[k][c]);
      const half=(xyz[j]-xyz[j+3])*.5*taper;
      xyz[j]=mid+half;
      xyz[j+3]=mid-half;
    }
  }
}
mesh.vertices.foreach_set('co',xyz);
mesh.update();
fs.write_bytes('sweep.bin',xyz);
return {changed,count};
