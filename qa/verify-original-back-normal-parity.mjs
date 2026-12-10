// Opt-in local BF-310 normal-only candidate verification.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
const [model,source,candidate,viteEntry,out]=process.argv.slice(2);
assert(out && !fs.existsSync(out),'new receipt required');
const sha=x=>createHash('sha256').update(x).digest('hex');
const bytes=x=>Buffer.from(x.buffer,x.byteOffset,x.byteLength);
const ab=x=>x.buffer.slice(x.byteOffset,x.byteOffset+x.byteLength);
const glb=fs.readFileSync(model),a=fs.readFileSync(source),b=fs.readFileSync(candidate);
assert.equal(sha(glb),'7dc94d5c9755fc6152c20120296d4a2213c18e59b2c970d658b4ef20e8247fa1');
assert.equal(sha(a),'dc021c9671a4e89cbdd8f2444a9a3a718b8686adc5a1cb0414affec77d38ca27');
assert.equal(sha(b),'cca8bd03aa3f12410edc1cd50581276af2dd979e942130e4375395f558ec5909');
assert.equal(a.length,b.length);
const h=8+a.readUInt32LE(4),header=JSON.parse(a.subarray(8,h));
const BACK=['traps','lats','midback','lowerback'];
const KEYS=BACK.flatMap(z=>[z.toUpperCase()+'_VOLUME',z.toUpperCase()+'_RELIEF']);
const restored=Buffer.from(b);
let changedRecords=0;
for(const p of header.parts)for(const c of p.channels){
  if(!KEYS.includes(c.key))continue;
  for(let i=0;i<c.count;i++){
    const n=h+c.offset+i*28+16;
    if(!a.subarray(n,n+12).equals(b.subarray(n,n+12)))changedRecords++;
    a.copy(restored,n,n,n+12);
  }
}
assert(restored.equals(a));assert.equal(changedRecords,8432);
assert.equal(glb.readUInt32LE(0),0x46546c67);
assert.equal(glb.readUInt32LE(4),2);
assert.equal(glb.readUInt32LE(8),glb.length);
const j=20+glb.readUInt32LE(12),bin=j+8;
assert.equal(glb.readUInt32LE(16),0x4e4f534a);
assert.equal(glb.readUInt32LE(j+4),0x004e4942);
assert.equal(bin+glb.readUInt32LE(j),glb.length);
const doc=JSON.parse(glb.subarray(20,j));
function accessor(id){
 const a=doc.accessors[id],v=doc.bufferViews[a.bufferView],offset=a.byteOffset??0;
 assert(a.componentType===5126&&a.type==='VEC3'&&!a.sparse&&!v.byteStride&&v.buffer===0);
 const start=bin+(v.byteOffset??0)+offset,n=a.count*12;
 assert(offset+n<=v.byteLength&&start>=bin&&start+n<=glb.length);
 return new Float32Array(ab(glb.subarray(start,start+n)));
}
const root=process.cwd();
const {createServer}=await import(pathToFileURL(path.resolve(viteEntry)).href);
const server=await createServer({root,configFile:false,appType:'custom',
 cacheDir:path.join(path.dirname(out),'vite-runtime-cache'),logLevel:'silent',
 server:{middlewareMode:true,hmr:false,watch:null}});
try{
 const {decodeZoneFields,createZoneDeformationTransaction,zoneWeights}=await server.ssrLoadModule('/src/lib/zoneMorphRuntime.ts');
 const {ZONE_IDS}=await server.ssrLoadModule('/src/lib/muscleZones.ts');
 const src=decodeZoneFields(ab(a)),dst=decodeZoneFields(ab(b));
 const prepare=f=>f.parts.map(part=>{
   const node=doc.nodes.find(n=>n.name===part.name);
   const p=doc.meshes[node.mesh].primitives[0];
   const restP=accessor(p.attributes.POSITION),restN=accessor(p.attributes.NORMAL);
   assert.equal(sha(bytes(restP)),part.positionSha256);
   const support=new Set();
   for(const c of part.channels.filter(c=>KEYS.includes(c.key)))
    for(let i=0;i<c.count;i++)support.add(f.data.getUint32(c.offset+i*28,true));
   return{part,restP,restN,outP:new Float32Array(restP.length),outN:new Float32Array(restP.length),support};
 });
 const x=prepare(src),y=prepare(dst);
 const ap=createZoneDeformationTransaction(src,x),bp=createZoneDeformationTransaction(dst,y);
 let states=0,comparisons=0,observations=0,changedNormalVertices=0,maxUnitError=0,zeroBackStates=0;
 function check(build,levels){
   const w=zoneWeights(build,levels);ap(w);bp(w);states++;
   if(BACK.every(z=>levels[z]===0))zeroBackStates++;
   for(let p=0;p<x.length;p++){
     const l=x[p],r=y[p];assert.equal(l.part.name,r.part.name);
     assert(bytes(l.outP).equals(bytes(r.outP)),'position drift');comparisons++;
     for(let i=0;i<l.outN.length;i+=3){
       const error=Math.abs(Math.hypot(r.outN[i],r.outN[i+1],r.outN[i+2])-1);
       assert(Number.isFinite(error)&&error<=2e-6,'invalid unit normal');
       maxUnitError=Math.max(error,maxUnitError);observations++;
       const changed=l.outN[i]!==r.outN[i]||l.outN[i+1]!==r.outN[i+1]||l.outN[i+2]!==r.outN[i+2];
       if(changed){changedNormalVertices++;assert(BACK.some(z=>levels[z]>0)&&l.support.has(i/3),'normal leak');}
     }
     if(BACK.every(z=>levels[z]===0))assert(bytes(l.outN).equals(bytes(r.outN)));
   }
 }
 const base=n=>Object.fromEntries(ZONE_IDS.map(z=>[z,n]));
 for(const build of ['lean','solid','full']){
   for(const zone of ZONE_IDS)for(let l=0;l<=12;l++)check(build,{...base(0),[zone]:l});
   for(const zone of BACK)for(let l=0;l<=12;l++)check(build,{...base(12),[zone]:l});
   for(const bg of [0,12])for(let l=0;l<=12;l++)check(build,{...base(bg),...Object.fromEntries(BACK.map(z=>[z,l]))});
   for(let l=0;l<=12;l++)check(build,base(l));
 }
 assert.equal(states,858);assert.equal(comparisons,3432);assert(changedNormalVertices>0);
 const report={status:'PASS',scope:'Actual TypeScript decoder and transactional CPU morph runtime; no browser, GPU or asset pin activation',
  modelSha256:sha(glb),sourceSha256:sha(a),candidateSha256:sha(b),changedRecords,states,comparisons,observations,zeroBackStates,changedNormalVertices,maxUnitError};
 fs.writeFileSync(out,JSON.stringify(report,null,2)+'\n',{flag:'wx'});
 console.log('RUNTIME_NORMAL_PARITY_PASS',JSON.stringify(report));
}finally{await server.close();}
