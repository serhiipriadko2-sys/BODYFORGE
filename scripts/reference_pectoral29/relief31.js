// Baku Psychoscript. Start on a fresh copy of the pinned V30. One run per output root.
// Positive displacement is anterior. Millimetres describe the mesh, not measured fat.
const body = D.objects.get('BF_Reference_FullBody_DRAFT');
const keys = body.data.shape_keys.key_blocks;
const first = C.scene.frame_current;
C.scene.frame_set(13);
const mesh = body.evaluated_get(C.evaluated_depsgraph_get()).data;
const n = mesh.vertices.length;
if (keys.length !== 31 || n !== 42342) throw Error('Expected the V30 body');
const xyz = new Float32Array(3*n);
mesh.vertices.foreach_get('co', xyz);
C.scene.frame_set(first);
const bell = u => Math.exp(-u*u);
function smooth(t) {
  t = Math.max(0, Math.min(1,t));
  return t*t*(3-2*t);
}
const band = (x,a,b,c,d) => smooth((x-a)/(b-a))*smooth((d-x)/(d-c));
const abs = new Float32Array(n), flank = new Float32Array(n), fan = new Float32Array(n);
for (let i=0; i<n; i++) {
  const sx=xyz[3*i]*1000, x=Math.abs(sx), depth=-xyz[3*i+1]*1000, z=xyz[3*i+2]*1000;
  if (x>=154 || depth<=48 || z<=952 || z>=1350) continue;
  const front=smooth((depth-48)/52);
  // Rectus abdominis: paired bellies, slight offsets of the tendinous intersections.
  const line=67+7*bell((z-1154)/45)-7*bell((z-988)/42);
  const medial=band(x,-12,16,50,83)*band(z,958,997,1160,1192)*front;
  const row=z-0.058*x-2.7*Math.tanh(sx/11);
  const inscriptions=bell((row-1017)/18)+bell((row-1078)/13)+bell((row-1137)/14);
  const segments=bell((row-984)/24)+bell((row-1048)/23)+bell((row-1108)/24)+bell((row-1162)/21);
  const rectus=bell((x-39)/38)*(3.1*segments-1.6*inscriptions);
  const lower=4.0*bell((z-984)/46)*bell((x-43)/34)+2.8*bell((x-52)/30);
  const cover=1.1*bell((x-line)/18)*bell((z-1088)/116);
  abs[i]=-medial*(rectus+lower)+2.0*front*bell(x/14)*band(z,965,1001,1157,1190)+front*band(z,963,1011,1163,1192)*cover;
  // Oblique direction runs down and towards the centre, with a shallower iliac transition.
  const lateral=band(x,55,85,121,151)*front*band(z,952,996,1158,1205);
  const u=z-.83*(x-90);
  const external=5.4*bell((x-99)/32)*bell((z-1060)/91);
  const slips=bell((u-1083)/19)+.97*bell((u-1124)/18)+.6*bell((u-1165)/17);
  const iliac=bell((z-980-.75*(x-86))/17);
  const sideCover=2.8*bell((x-80)/32)*bell((z-1022)/93);
  flank[i]=-lateral*(external+5.65*slips-3.7*iliac-.5*sideCover-1.25);
  // Broad fan converging laterally, no attempt to engrave individual cells.
  const pec=band(x,6,36,100,143)*band(z,1190,1225,1308,1344)*front;
  const t=z-1254-.26*(x-64);
  const separation=1-.003*(x-60);
  const fascicles=.64*bell((t+23*separation)/14)-.48*bell((t+6*separation)/12)
                 +.68*bell((t-11*separation)/16)-.41*bell((t-30*separation)/14);
  fan[i]=-pec*(2.55*fascicles+4.0*bell((x-102)/36)-1.5*bell((x-54)/46));
}
// Split the sculpt into a broad soft envelope and a delayed definition residual.
// Work on the local correction only, never filter the source body or UV seams.
// Round the transition across the semilunar line using a local height average.
// Never touch the source positions. Only the correction enters the two keys.
const wall=[];
for(let i=0;i<n;i++) {
  if(Math.abs(xyz[3*i])<.129 && xyz[3*i+1]<-.068 && xyz[3*i+2]>.93 && xyz[3*i+2]<1.204)wall.push(i);
}
const adjusted=abs.slice();
for(const i of wall) {
  const x=Math.abs(xyz[3*i])*1000, z=xyz[3*i+2]*1000;
  const weight=band(x,8,35,72,93)*band(z,963,1000,1149,1183);
  if(!weight) continue;
  let sum=0,mass=0;
  for(const j of wall){
    const dx=1000*(xyz[3*j]-xyz[3*i]), dz=1000*(xyz[3*j+2]-xyz[3*i+2]);
    if(Math.abs(dx)>32 || Math.abs(dz)>32) continue;
    const w=bell(dx/15)*bell(dz/16);
    sum+=w*(1000*(xyz[3*j+1]-xyz[3*i+1])+abs[j]-abs[i]); mass+=w;
  }
  adjusted[i]+=.45*weight*Math.max(-4,Math.min(4,sum/mass));
  // Limit stair-stepping in profile by supporting the troughs around the central crests.
  const pad=bell((x-37)/21);
  adjusted[i]-=weight*pad*(3.25*bell((z-1019)/21)+2.4*bell((z-1081)/24)+1.85*bell((z-1140)/20));
}
abs.set(adjusted);
const fields={};
for(const [zone,target] of [['ABS',abs],['OBLIQUES',flank],['CHEST',fan]]) {
  const broad=new Float32Array(n), detail=new Float32Array(n);
  const support=[];
  for(let i=0;i<n;i++) if(target[i]!==0) support.push(i);
  for(const i of support) {
    let mass=0,sum=0;
    for(const j of support) {
      const dx=1000*(xyz[3*i]-xyz[3*j]), dz=1000*(xyz[3*i+2]-xyz[3*j+2]);
      const dy=1000*(xyz[3*i+1]-xyz[3*j+1]);
      const d2=dx*dx+dz*dz+dy*dy;
      if(d2>4900)continue;
      const weight=Math.exp(-d2/1050);
      sum+=target[j]*weight; mass+=weight;
    }
    const x=Math.abs(xyz[3*i])*1000, z=xyz[3*i+2]*1000;
    const edge=zone==='CHEST'?band(x,6,36,100,143)*band(z,1190,1225,1308,1344)
      :zone==='ABS'?band(x,-12,16,47,78)*band(z,958,997,1160,1192)
      :band(x,58,87,114,151)*band(z,952,996,1158,1205);
    const front=smooth((-1000*xyz[3*i+1]-48)/52);
    const padding=zone==='CHEST'?1.5:zone==='ABS'?2.35:3.1;
    broad[i]=(sum/mass-padding)*edge*front;
    detail[i]=target[i]-broad[i];
  }
  fields[zone+'_VOLUME']=broad;
  fields[zone+'_RELIEF']=detail;
}
for (const name of Object.keys(fields)) {
  if (fs.exists(name+'.bin')) throw Error('Output already exists');
  fs.write_bytes(name+'.bin',fields[name]);
}
fs.write_bytes('pose.bin',xyz);
// Apply the identical edit to the independent Baku copy for cross-version verification.
const scale=Math.fround(.001*.82);
for(const name of Object.keys(fields)){
  const data=keys.get(name).data, a=new Float32Array(3*n);
  data.foreach_get('co',a);
  for(let i=0;i<n;i++) a[3*i+1]+=Math.fround(scale*fields[name][i]);
  data.foreach_set('co',a);
}
body.data.update();
C.view_layer.update();
return {vertices:n,channels:Object.keys(fields),scale};
