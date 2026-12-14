// Opt-in local geometry matrix. No profile, camera, or asset export.
// Raw pinned V6 rest mesh + V28 fields (the paid-growth inputs of V39).
// This is an unposed mesh check, not a garment collision or art acceptance test.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createServer} from 'vite';
import {performance} from 'node:perf_hooks';

const started=performance.now(), root=process.cwd();
const privateRoot=path.resolve(root,'.bodyforge-qa');
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
function pinned(relative,bytes,digest){
  const filename=path.resolve(privateRoot,relative);
  assert(filename.startsWith(privateRoot+path.sep));
  assert.equal(fs.realpathSync(filename),filename,'No linked local input');
  const data=fs.readFileSync(filename);
  assert.equal(data.length,bytes,'Pinned input size');
  assert.equal(sha(data),digest,'Pinned input digest');
  return data;
}
const glb=pinned('avatar-zones-20261127/v5d/foundation-zones-v5.glb',14719772,'7dc94d5c9755fc6152c20120296d4a2213c18e59b2c970d658b4ef20e8247fa1');
const packed=pinned('agent-v27-pectoral-20261128-run01/v28-fields-graph30protected.bin',4678824,'dc021c9671a4e89cbdd8f2444a9a3a718b8686adc5a1cb0414affec77d38ca27');
assert.equal(glb.readUInt32LE(0),0x46546c67);
assert.equal(glb.readUInt32LE(4),2);
assert.equal(glb.readUInt32LE(8),glb.length);
const jsonSize=glb.readUInt32LE(12),binHeader=20+jsonSize,bin=binHeader+8;
assert.equal(glb.readUInt32LE(16),0x4e4f534a);
assert.equal(glb.readUInt32LE(binHeader+4),0x004e4942);
assert.equal(bin+glb.readUInt32LE(binHeader),glb.length);
const doc=JSON.parse(glb.subarray(20,binHeader).toString('utf8'));
function accessor(id,type,component,shape,arity){
  const a=doc.accessors[id],v=doc.bufferViews[a.bufferView];
  assert(a.componentType===component&&a.type===shape&&!a.sparse&&!v.byteStride&&v.buffer===0);
  const local=(a.byteOffset??0),count=a.count*arity,size=count*type.BYTES_PER_ELEMENT;
  const offset=bin+(v.byteOffset??0)+local;
  assert(Number.isSafeInteger(size)&&size>0&&local+size<=v.byteLength&&offset>=bin&&offset+size<=glb.length);
  const data=glb.subarray(offset,offset+size);
  return new type(data.buffer.slice(data.byteOffset,data.byteOffset+data.byteLength));
}
function cross(p,a,b,c){
  const x=p[b]-p[a],y=p[b+1]-p[a+1],z=p[b+2]-p[a+2];
  const u=p[c]-p[a],v=p[c+1]-p[a+1],w=p[c+2]-p[a+2];
  return [y*w-z*v,z*u-x*w,x*v-y*u];
}
const bytesOf=a=>Buffer.from(a.buffer,a.byteOffset,a.byteLength);
const same=(a,b)=>bytesOf(a).equals(bytesOf(b));
const delta=(a,b,i)=>Math.hypot(a[i]-b[i],a[i+1]-b[i+1],a[i+2]-b[i+2]);
const key=(p,i)=>[p[i],p[i+1],p[i+2]].map(n=>Math.round(n*1e6)).join(',');
const outputDir=fs.mkdtempSync(path.join(privateRoot,'bf310-geometry-'));
const server=await createServer({root,appType:'custom',cacheDir:path.join(outputDir,'vite-cache'),logLevel:'silent',server:{middlewareMode:true,hmr:false,watch:null}});
try{
  const {applyZonePart,createZoneDeformationTransaction,decodeZoneFields,zoneWeights}=await server.ssrLoadModule('/src/lib/zoneMorphRuntime.ts');
  const {ZONE_IDS,emptyZoneLevels}=await server.ssrLoadModule('/src/lib/muscleZones.ts');
  const fields=decodeZoneFields(packed.buffer.slice(packed.byteOffset,packed.byteOffset+packed.byteLength));
  const parts=fields.parts.map(part=>{
    const nodes=doc.nodes.filter(n=>n.name===part.name);
    assert.equal(nodes.length,1);
    const mesh=doc.meshes[nodes[0].mesh];assert.equal(mesh.primitives.length,1);
    const p=mesh.primitives[0];
    assert.equal(p.mode??4,4);
    const restP=accessor(p.attributes.POSITION,Float32Array,5126,'VEC3',3);
    const restN=accessor(p.attributes.NORMAL,Float32Array,5126,'VEC3',3);
    const component=doc.accessors[p.indices].componentType;
    assert([5123,5125].includes(component));
    const idx=accessor(p.indices,component===5123?Uint16Array:Uint32Array,component,'SCALAR',1);
    assert.equal(idx.length%3,0);
    assert(idx.every(v=>v<part.vertices));
    assert.equal(sha(bytesOf(restP)),part.positionSha256);
    assert.equal(restP.length,part.vertices*3);assert.equal(restN.length,restP.length);
    return {part,restP,restN,idx,restPin:sha(bytesOf(restP)),normalPin:sha(bytesOf(restN)),
      outP:new Float32Array(restP.length),outN:new Float32Array(restN.length),
      directP:new Float32Array(restP.length),directN:new Float32Array(restN.length)};
  });
  const apply=createZoneDeformationTransaction(fields,parts);
  const skin=parts.find(p=>p.part.name==='BF_Foundation_Skin'),torso=parts.find(p=>p.part.name==='BF_Foundation_TorsoSkin');
  const peers=new Map(),seams=[];
  for(let i=0;i<torso.restP.length;i+=3){const k=key(torso.restP,i);if(!peers.has(k))peers.set(k,[]);peers.get(k).push(i);}
  for(let i=0;i<skin.restP.length;i+=3)for(const j of peers.get(key(skin.restP,i))??[])seams.push([i,j]);
  assert.equal(seams.length,544,'Pinned skin/torso coincident pair count');
  const vertices=parts.reduce((n,p)=>n+p.part.vertices,0),triangles=parts.reduce((n,p)=>n+p.idx.length/3,0);
  const stats={isolatedStates:0,transitions:0,combinedStates:0,resetStates:0,exactBufferComparisons:0,
    vertexObservations:0,triangleObservations:0,excludedTinyBaselineTriangles:0,seamObservations:0,
    orientationEvents:0,collapseEvents:0,protectedHeadMoves:0,maxSeamGapMm:0,maxNormalError:0,minAreaRatio:Infinity};
  const rows=[],combinations=[];
  const maxNormalError=2e-6,positionTolerance=1e-7;
  function verify(build,levels){
    const w=zoneWeights(build,levels);
    apply(w);
    let sum=0,peak=0,changed=0;
    const perPart=[];
    for(const p of parts){
      applyZonePart(fields,p.part,p.restP,p.restN,p.directP,p.directN,w);
      assert(same(p.outP,p.directP)&&same(p.outN,p.directN),'Staged output differs from direct arithmetic');
      stats.exactBufferComparisons+=2;
      let partPeak=0,partChanged=0;
      for(let i=0;i<p.outP.length;i+=3){
        const d=delta(p.outP,p.base,i),error=Math.abs(Math.hypot(p.outN[i],p.outN[i+1],p.outN[i+2])-1);
        assert(Number.isFinite(d)&&Number.isFinite(error)&&error<=maxNormalError,'Nonfinite/invalid geometry');
        stats.vertexObservations++;stats.maxNormalError=Math.max(stats.maxNormalError,error);
        sum+=d*d;peak=Math.max(peak,d);partPeak=Math.max(partPeak,d);
        if(d>positionTolerance){changed++;partChanged++;if(p.restP[i+1]>1.48)stats.protectedHeadMoves++;}
      }
      for(let i=0;i<p.idx.length;i+=3){
        const [x,y,z]=cross(p.outP,p.idx[i]*3,p.idx[i+1]*3,p.idx[i+2]*3);
        const u=p.cross[i],v=p.cross[i+1],t=p.cross[i+2],base=u*u+v*v+t*t;
        if(base<1e-18){stats.excludedTinyBaselineTriangles++;continue;}
        stats.triangleObservations++;
        const ratio=Math.sqrt((x*x+y*y+z*z)/base);
        stats.minAreaRatio=Math.min(stats.minAreaRatio,ratio);
        if(x*u+y*v+z*t<0)stats.orientationEvents++;
        if(ratio<.01)stats.collapseEvents++;
      }
      perPart.push({name:p.part.name,changed:partChanged,peakMm:partPeak*1000});
    }
    for(const [i,j] of seams){
      const gap=Math.hypot(skin.outP[i]-torso.outP[j],skin.outP[i+1]-torso.outP[j+1],skin.outP[i+2]-torso.outP[j+2]);
      stats.seamObservations++;stats.maxSeamGapMm=Math.max(stats.maxSeamGapMm,gap*1000);
    }
    return {rmsMm:Math.sqrt(sum/vertices)*1000,peakMm:peak*1000,changed,perPart};
  }
  const groups=[['shoulders','biceps','triceps','forearms'],['chest','shoulders','traps'],['chest','abs','obliques'],
    ['quads','hamstrings','glutes','calves'],['traps','lats','midback','lowerback'],['abs','glutes','lowerback'],ZONE_IDS];
  for(const build of ['lean','solid','full']){
    apply(zoneWeights(build,emptyZoneLevels()));
    for(const p of parts){
      p.base=p.outP.slice();p.baseN=p.outN.slice();p.cross=new Float64Array(p.idx.length);
      for(let i=0;i<p.idx.length;i+=3)p.cross.set(cross(p.base,p.idx[i]*3,p.idx[i+1]*3,p.idx[i+2]*3),i);
    }
    for(const id of ZONE_IDS){
      const samples=[];let prior=0;
      for(let level=0;level<=12;level++){
        const result=verify(build,{...emptyZoneLevels(),[id]:level});
        assert(level===0?result.rmsMm===0:result.rmsMm>prior,'Nonmonotonic aggregate displacement: '+build+'/'+id+'/'+level);
        samples.push({level,rmsMm:result.rmsMm,peakMm:result.peakMm});
        prior=result.rmsMm;stats.isolatedStates++;if(level)stats.transitions++;
        if(level===12)rows.push({build,id,samples,...result});
      }
    }
    for(const group of groups){
      const levels=emptyZoneLevels();for(const id of group)levels[id]=12;
      combinations.push({build,zones:[...group],...verify(build,levels)});stats.combinedStates++;
    }
    apply(zoneWeights(build,emptyZoneLevels()));
    for(const p of parts)assert(same(p.outP,p.base)&&same(p.outN,p.baseN),'Reset changed geometry');
    stats.resetStates++;
    console.log('BF310_BUILD_PASS',build);
  }
  for(const p of parts){assert.equal(sha(bytesOf(p.restP)),p.restPin);assert.equal(sha(bytesOf(p.restN)),p.normalPin);}
  assert.equal(stats.isolatedStates,585);assert.equal(stats.transitions,540);assert.equal(stats.combinedStates,21);
  const pass=stats.orientationEvents===0&&stats.collapseEvents===0&&stats.protectedHeadMoves===0&&stats.maxSeamGapMm<=.001;
  const receipt={status:pass?'PASS':'FAIL',scope:'unposed pinned V6/V28 vertex and triangle proxies; excludes final skinning, cloth collision, final face corrections and artistic assessment',
    vertices,triangles,seamPairs:seams.length,stats,scratchBytes:vertices*3*4*2,elapsedMs:Math.round(performance.now()-started),rows,combinations};
  const file=path.join(outputDir,'receipt.json'),data=JSON.stringify(receipt,null,2);
  fs.writeFileSync(file,data,{flag:'wx'});
  assert.equal(fs.readFileSync(file,'utf8'),data);
  console.log('BF310_MATRIX_RECEIPT',JSON.stringify({file,bytes:Buffer.byteLength(data),sha256:sha(Buffer.from(data)),...receipt,rows:undefined,combinations:undefined}));
  assert(pass,'Geometry proxy thresholds failed');
}finally{await server.close();}
