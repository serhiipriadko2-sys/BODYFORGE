// Local verification of the pinned posterior shape candidate, no activation.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
const [model,source,candidate,viteEntry,out]=process.argv.slice(2);
assert(out&&!fs.existsSync(out));
const sha=x=>createHash('sha256').update(x).digest('hex');
const bytes=x=>Buffer.from(x.buffer,x.byteOffset,x.byteLength);
const ab=x=>x.buffer.slice(x.byteOffset,x.byteOffset+x.byteLength);
const glb=fs.readFileSync(model),a=fs.readFileSync(source),b=fs.readFileSync(candidate);
assert.equal(sha(glb),'7dc94d5c9755fc6152c20120296d4a2213c18e59b2c970d658b4ef20e8247fa1');
assert.equal(sha(a),'dc021c9671a4e89cbdd8f2444a9a3a718b8686adc5a1cb0414affec77d38ca27');
assert.equal(sha(b),'32d8a96cf8ccbb896e63dd3fb5ebd8f2f94fa7adc56bd25f484e1040fab40d7f');
assert.equal(a.length,b.length);
const ZONES=['traps','lats','midback'],KEYS=ZONES.flatMap(z=>[z.toUpperCase()+'_VOLUME',z.toUpperCase()+'_RELIEF']);
const h=8+a.readUInt32LE(4),header=JSON.parse(a.subarray(8,h));
const restored=Buffer.from(b),support=new Map();
let changedRecords=0,changedPositionRecords=0,signedZeroRecords=0,maxDelta=0;
for(const p of header.parts){
 const zones=new Map(ZONES.map(z=>[z,{pos:new Set(),normal:new Set()}]));
 support.set(p.name,zones);
 for(const c of p.channels){
  if(!KEYS.includes(c.key))continue;
  const z=ZONES.find(z=>c.key.startsWith(z.toUpperCase()+'_'));
  for(let i=0;i<c.count;i++){
   const off=h+c.offset+i*28,idx=a.readUInt32LE(off);
   if(!a.subarray(off+12,off+28).equals(b.subarray(off+12,off+28)))changedRecords++;
   if(!a.subarray(off+12,off+16).equals(b.subarray(off+12,off+16))){
     const before=a.readFloatLE(off+12),after=b.readFloatLE(off+12);
     if(before===0&&after===0){signedZeroRecords++;}
     else{
       assert(before!==0,'position support expansion');
       changedPositionRecords++;zones.get(z).pos.add(idx);
       maxDelta=Math.max(maxDelta,Math.abs(before-after));
     }
   }
   if(!a.subarray(off+16,off+28).equals(b.subarray(off+16,off+28)))zones.get(z).normal.add(idx);
   a.copy(restored,off+12,off+12,off+28);
  }
 }
}
assert(restored.equals(a));assert(changedPositionRecords>0&&maxDelta<=.0120001);
assert.equal(glb.readUInt32LE(0),0x46546c67);assert.equal(glb.readUInt32LE(4),2);
assert.equal(glb.readUInt32LE(8),glb.length);
const j=20+glb.readUInt32LE(12),bin=j+8;
assert.equal(glb.readUInt32LE(16),0x4e4f534a);assert.equal(glb.readUInt32LE(j+4),0x004e4942);
assert.equal(bin+glb.readUInt32LE(j),glb.length);
const doc=JSON.parse(glb.subarray(20,j));
function accessor(id){
 const a=doc.accessors[id],v=doc.bufferViews[a.bufferView],offset=a.byteOffset??0;
 assert(a.componentType===5126&&a.type==='VEC3'&&!a.sparse&&!v.byteStride&&v.buffer===0);
 const start=bin+(v.byteOffset??0)+offset,n=a.count*12;
 assert(offset+n<=v.byteLength&&start>=bin&&start+n<=glb.length);
 return new Float32Array(ab(glb.subarray(start,start+n)));
}
const {createServer}=await import(pathToFileURL(path.resolve(viteEntry)).href);
const server=await createServer({root:process.cwd(),configFile:false,appType:'custom',
 cacheDir:path.join(path.dirname(out),'vite-runtime-cache'),logLevel:'silent',
 server:{middlewareMode:true,hmr:false,watch:null}});
try{
 const {decodeZoneFields,createZoneDeformationTransaction,zoneWeights}=await server.ssrLoadModule('/src/lib/zoneMorphRuntime.ts');
 const {ZONE_IDS}=await server.ssrLoadModule('/src/lib/muscleZones.ts');
 const src=decodeZoneFields(ab(a)),dst=decodeZoneFields(ab(b));
 const prepare=f=>f.parts.map(part=>{
  const node=doc.nodes.find(n=>n.name===part.name),p=doc.meshes[node.mesh].primitives[0];
  const restP=accessor(p.attributes.POSITION),restN=accessor(p.attributes.NORMAL);
  assert.equal(sha(bytes(restP)),part.positionSha256);
  return{part,restP,restN,outP:new Float32Array(restP.length),outN:new Float32Array(restN.length)};
 });
 const x=prepare(src),y=prepare(dst);
 const ap=createZoneDeformationTransaction(src,x),bp=createZoneDeformationTransaction(dst,y);
 let states=0,comparisons=0,observations=0,changedP=0,changedN=0,maxUnitError=0,zeroStates=0,maxStateZDelta=0;
 function check(build,levels){
  const w=zoneWeights(build,levels);ap(w);bp(w);states++;
  const active=ZONES.filter(z=>levels[z]>0);
  if(!active.length)zeroStates++;
  for(let p=0;p<x.length;p++){
   const l=x[p],r=y[p],allowed=support.get(l.part.name);assert.equal(l.part.name,r.part.name);comparisons++;
   if(!active.length){assert(bytes(l.outP).equals(bytes(r.outP)));assert(bytes(l.outN).equals(bytes(r.outN)));}
   for(let i=0;i<l.outP.length;i+=3){
    assert(l.outP[i]===r.outP[i]&&l.outP[i+1]===r.outP[i+1],'XY drift');
    assert(Number.isFinite(r.outP[i+2]));
    const error=Math.abs(Math.hypot(r.outN[i],r.outN[i+1],r.outN[i+2])-1);
    assert(Number.isFinite(error)&&error<=2e-6,'invalid normal');maxUnitError=Math.max(error,maxUnitError);observations++;
    if(l.outP[i+2]!==r.outP[i+2]){
     assert(active.some(z=>allowed.get(z).pos.has(i/3)),'position leak');changedP++;
     maxStateZDelta=Math.max(maxStateZDelta,Math.abs(l.outP[i+2]-r.outP[i+2]));
    }
    if(l.outN[i]!==r.outN[i]||l.outN[i+1]!==r.outN[i+1]||l.outN[i+2]!==r.outN[i+2]){
     assert(active.some(z=>allowed.get(z).normal.has(i/3)),'normal leak');changedN++;
    }
   }
  }
 }
 const base=n=>Object.fromEntries(ZONE_IDS.map(z=>[z,n]));
 for(const build of ['lean','solid','full']){
  for(const z of ZONE_IDS)for(let l=0;l<=12;l++)check(build,{...base(0),[z]:l});
  for(const z of ZONES)for(let l=0;l<=12;l++)check(build,{...base(12),[z]:l});
  for(const bg of [0,12])for(let l=0;l<=12;l++)check(build,{...base(bg),...Object.fromEntries(ZONES.map(z=>[z,l]))});
  for(let l=0;l<=12;l++)check(build,base(l));
 }
 assert.equal(states,819);assert.equal(comparisons,3276);assert(changedP>0&&changedN>0);
 const report={status:'PASS',scope:'Actual CPU morph decoder; exact XY parity and isolated changed-channel support. No browser/GPU or activation',
  modelSha256:sha(glb),sourceSha256:sha(a),candidateSha256:sha(b),changedRecords,changedPositionRecords,signedZeroRecords,
  maxRecordZDeltaM:maxDelta,states,comparisons,observations,zeroStates,changedP,changedN,maxUnitError,maxStateZDeltaM:maxStateZDelta};
 fs.writeFileSync(out,JSON.stringify(report,null,2)+'\n',{flag:'wx'});
 console.log('BACK_SHAPE_RUNTIME_PASS',JSON.stringify(report));
}finally{await server.close();}
