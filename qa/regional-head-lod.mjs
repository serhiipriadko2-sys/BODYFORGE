// Local-only, index-only LOD for the pinned V40/V41b/V43 scan prototype.
// The full vertex/rig/UV arrays stay intact: the neck bridge and eye caps
// reference their original vertex IDs. Never publish generated scan bytes.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {MeshoptSimplifier as M} from 'three/addons/libs/meshopt_simplifier.module.js';
import {Triangle,Vector3} from 'three';

export const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
export const pins={
  head:['agent-v40-head-fit-20261129-run01/direct-head-v2-optimized.glb',17464768,'d9f0ed958194c0b7a45487cffa8cfd1f4a43ede0dc3dd6272bce661e019a990f'],
  rig:['agent-v40-head-fit-20261129-run01/direct-head-rig-color.bin',3813108,'489dd52fcb7123da491429721a02bec02f75cb31bedfc027be121001145452f3'],
  bridge:['agent-v41b-neck-20261129-run01/neck-bridge.json',161810,'8b3e802510a383887ae32c939d53a2c35572d39b1973fb8c08264b43b5f76db2'],
  pigment:['agent-v41b-neck-20261129-run01/bridge-pigment.bin',34592,'a8d796281cc94ea23bdbc351a1e909a6af97e312a48829eb14afef21be381820'],
  body:['agent-v42-material-20261129-run01/head-body-raw.bin',1121500,'7e9a9e17212518ba605d0de18f909120e8c883437969bd3da39304604a715a17'],
  eyes:['agent-v43-eye-20261129-run01/eye-caps.json',61116,'21f43f65ab9a40452673cdaa4a7173faf2827a8acdcd3db28f3e8aee43a1efa5'],
  eyeTextures:['agent-v43-eye-20261129-run01/eye-cap-textures.rgba',524288,'935e56033e7c960c811095271e2f15c9e4e8fccb23f8d461f20bc4cc823608ee'],
  preview:['agent-v43-eye-20261129-run01/preview.mjs',37679,'b445cce71449c47f6ede6970c5346287a72fcabb505d643ac49b52cb106ec063'],
  html:['agent-v43-eye-20261129-run01/PREVIEW.html',5479,'32d6694f2828998770055ac54d07778b3293e52b725420cf23cbcbd4c0e82bc5'],
};
export function readPin(root,[relative,size,digest]){
  const base=path.resolve(root),filename=path.resolve(base,relative);
  assert(filename.startsWith(base+path.sep),'Source path outside approved root');
  const st=fs.lstatSync(filename);
  assert(st.isFile()&&!st.isSymbolicLink()&&fs.realpathSync(filename)===filename,'Noncanonical pinned source');
  const data=fs.readFileSync(filename);
  assert.equal(data.length,size,'Pinned source size');
  assert.equal(sha(data),digest,'Pinned source digest');
  return data;
}
const bytes=a=>Buffer.from(a.buffer,a.byteOffset,a.byteLength);
const same=(a,b)=>bytes(a).equals(bytes(b));
function headInputs(source){
  const b=readPin(source,pins.head),rig=readPin(source,pins.rig);
  const bridge=JSON.parse(readPin(source,pins.bridge)),eyes=JSON.parse(readPin(source,pins.eyes));
  assert.equal(b.readUInt32LE(0),0x46546c67);
  assert.equal(b.readUInt32LE(4),2);
  assert.equal(b.readUInt32LE(8),b.length);
  const size=b.readUInt32LE(12),bin=28+size;
  assert.equal(b.readUInt32LE(16),0x4e4f534a);
  assert.equal(b.readUInt32LE(bin-4),0x004e4942);
  assert.equal(bin+b.readUInt32LE(bin-8),b.length);
  const doc=JSON.parse(b.subarray(20,20+size).toString('utf8')),n=56075;
  assert.equal(doc.meshes.length,1);assert.equal(doc.meshes[0].primitives.length,1);
  const primitive=doc.meshes[0].primitives[0];
  assert.deepEqual(primitive.attributes,{POSITION:0,NORMAL:1,TEXCOORD_0:2});
  assert.equal(primitive.indices,3);
  function array(id,Type,component,shape,arity,count){
    const a=doc.accessors[id],v=doc.bufferViews[a.bufferView];
    assert(a.componentType===component&&a.type===shape&&a.count===count&&!a.sparse&&!v.byteStride&&v.buffer===0);
    const local=a.byteOffset??0,off=bin+(v.byteOffset??0)+local,len=count*arity*Type.BYTES_PER_ELEMENT;
    assert(local+len<=v.byteLength&&off>=bin&&off+len<=b.length);
    const data=b.subarray(off,off+len);
    return new Type(data.buffer.slice(data.byteOffset,data.byteOffset+len));
  }
  const p=array(0,Float32Array,5126,'VEC3',3,n),normal=array(1,Float32Array,5126,'VEC3',3,n);
  const uv=array(2,Float32Array,5126,'VEC2',2,n),index=array(3,Uint16Array,5123,'SCALAR',1,326547);
  assert.equal(rig.readUInt32BE(0),0x42464831);assert.equal(rig.readUInt32LE(4),n);
  const rr=rig.buffer.slice(rig.byteOffset,rig.byteOffset+rig.byteLength);
  const headP=new Float32Array(rr,8,n*3),headN=new Float32Array(rr,8+n*12,n*3);
  const joints=new Uint16Array(rr,8+n*24,n*4),weights=new Float32Array(rr,8+n*32,n*4);
  const colors=new Float32Array(rr,8+n*48,n*3),bodyUV=new Float32Array(rr,8+n*60,n*2);
  assert(same(p,headP)&&same(normal,headN),'Rig alignment');
  assert([p,normal,uv,colors,bodyUV,weights].every(a=>a.every(Number.isFinite)));
  assert(index.every(i=>i<n));assert.equal(bridge.headEdges.length,362);assert.equal(eyes.eyes.length,2);
  assert.equal(eyes.sourceSha256,pins.head[2]);
  return {p,normal,uv,index,joints,weights,colors,bodyUV,bridge,eyes,n};
}
// Partition the source triangles before optimization. A protected triangle is
// copied verbatim, not merely represented by a locked vertex after collapse.
export function partition(index,guard){
  const lock=new Uint8Array(guard.length),fixed=[],free=[];
  assert(index.length%3===0&&index.every(i=>Number.isInteger(i)&&i>=0&&i<guard.length));
  for(let i=0;i<index.length;i+=3){
    const a=index[i],b=index[i+1],c=index[i+2];
    if(guard[a]||guard[b]||guard[c]){fixed.push(a,b,c);lock[a]=lock[b]=lock[c]=1;}
    else free.push(a,b,c);
  }
  return {fixed:Uint32Array.from(fixed),free:Uint32Array.from(free),lock};
}
function boundaryEdges(index,remap){
  const edges=new Map();
  for(let i=0;i<index.length;i+=3)for(let k=0;k<3;k++){
    const a=remap[index[i+k]],b=remap[index[i+(k+1)%3]];
    if(a===b)continue;
    const key=Math.min(a,b)*remap.length+Math.max(a,b);
    edges.set(key,(edges.get(key)??0)+1);
  }
  return {open:[...edges].filter(([,n])=>n===1).map(([k])=>k).sort((a,b)=>a-b),
    nonmanifold:[...edges].filter(([,n])=>n>2).length};
}
function triStats(index,p){
  const a=new Vector3(),b=new Vector3(),c=new Vector3();
  let zero=0,duplicate=0,minArea=Infinity;const seen=new Set();
  for(let i=0;i<index.length;i+=3){
    const ids=[index[i],index[i+1],index[i+2]],key=ids.slice().sort((x,y)=>x-y).join(',');
    if(seen.has(key))duplicate++;seen.add(key);
    a.fromArray(p,ids[0]*3);b.fromArray(p,ids[1]*3);c.fromArray(p,ids[2]*3);
    const area=b.sub(a).cross(c.sub(a)).length()*.5;
    if(area<=1e-14)zero++;minArea=Math.min(minArea,area);
  }
  return {zero,duplicate,minAreaMm2:minArea*1e6};
}
// Independent sampled point-to-triangle distance (not meshoptimizer's
// quadratic objective). Check original vertices and both sets of centroids.
function surfaceGrid(index,p,cell=.005){
  const map=new Map(),key=(x,y,z)=>x+','+y+','+z;
  for(let i=0;i<index.length;i+=3){
    const a=index[i]*3,b=index[i+1]*3,c=index[i+2]*3;
    const bounds=[0,1,2].map(k=>[Math.floor(Math.min(p[a+k],p[b+k],p[c+k])/cell),Math.floor(Math.max(p[a+k],p[b+k],p[c+k])/cell)]);
    for(let x=bounds[0][0];x<=bounds[0][1];x++)for(let y=bounds[1][0];y<=bounds[1][1];y++)for(let z=bounds[2][0];z<=bounds[2][1];z++){
      const id=key(x,y,z);if(!map.has(id))map.set(id,[]);map.get(id).push(i);
    }
  }
  const t=new Triangle(),nearest=new Vector3();
  return q=>{
    const a=Math.floor(q.x/cell),b=Math.floor(q.y/cell),c=Math.floor(q.z/cell);
    let best=Infinity;
    for(let x=a-1;x<=a+1;x++)for(let y=b-1;y<=b+1;y++)for(let z=c-1;z<=c+1;z++){
      for(const i of map.get(key(x,y,z))??[]){
        t.a.fromArray(p,index[i]*3);t.b.fromArray(p,index[i+1]*3);t.c.fromArray(p,index[i+2]*3);
        t.closestPointToPoint(q,nearest);
        best=Math.min(best,nearest.distanceToSquared(q));
      }
    }
    assert(Number.isFinite(best),'No nearby target triangle');
    const d=Math.sqrt(best);assert(d<cell,'Distance exceeds validated neighborhood');
    return d;
  };
}
function distanceStats(fromIndex,p,to,includeVertices){
  const q=new Vector3(),v=new Vector3(),samples=[];
  if(includeVertices)for(const id of new Set(fromIndex)){q.fromArray(p,id*3);samples.push(to(q)*1000);}
  for(let i=0;i<fromIndex.length;i+=3){
    q.fromArray(p,fromIndex[i]*3).add(v.fromArray(p,fromIndex[i+1]*3)).add(v.fromArray(p,fromIndex[i+2]*3)).multiplyScalar(1/3);
    samples.push(to(q)*1000);
  }
  samples.sort((a,b)=>a-b);
  return {samples:samples.length,maxMm:samples.at(-1),p95Mm:samples[Math.floor((samples.length-1)*.95)],rmsMm:Math.sqrt(samples.reduce((n,x)=>n+x*x,0)/samples.length)};
}
export async function buildHeadLod(source){
  const started=performance.now(),h=headInputs(source),{p,normal,uv,index,joints,weights,colors,bodyUV,bridge,eyes,n}=h;
  const guard=new Uint8Array(n),attrs=new Float32Array(n*10);
  for(const [a,b,t] of bridge.headEdges){assert(a<n&&b<n&&a>=0&&b>=0&&t>=0&&t<=1);guard[a]=guard[b]=1;}
  for(const e of eyes.eyes)for(const id of e.ids){assert(Number.isInteger(id)&&id>=0&&id<n);guard[id]=1;}
  for(let i=0;i<n;i++){
    const x=p[i*3],y=p[i*3+1],z=p[i*3+2],eyeBand=eyes.eyes.some(e=>Math.abs(x-e.center[0])<.026&&Math.abs(y-e.center[1])<.021&&z>.095);
    // Conservative authored guards; no claim of anatomical segmentation.
    if(y<1.468||eyeBand||(Math.abs(x)<.027&&y>1.49&&y<1.548&&z>.105))guard[i]=1;
    let sum=0;for(let k=0;k<4;k++){assert(joints[i*4+k]<19&&weights[i*4+k]>=0);sum+=weights[i*4+k];}
    assert(Math.abs(sum-1)<2e-6);
    if(weights[i*4]!==1||joints[i*4]!==12)guard[i]=1;
    attrs.set(normal.subarray(i*3,i*3+3),i*10);attrs.set(uv.subarray(i*2,i*2+2),i*10+3);
    attrs.set(bodyUV.subarray(i*2,i*2+2),i*10+5);attrs.set(colors.subarray(i*3,i*3+3),i*10+7);
  }
  const {fixed,free,lock}=partition(index,guard);
  assert.equal(fixed.length/3,19065);
  await M.ready;assert(M.supported);
  const before=sha(bytes(p)),sourceIndex=sha(bytes(index));
  const [optimized,error]=M.simplifyWithAttributes(free,p,3,attrs,10,[1,1,1,1,1,1,1,.2,.2,.2],lock,Math.floor(free.length*.2/3)*3,.0003,['LockBorder','ErrorAbsolute']);
  assert(error<=.0003&&optimized.length%3===0&&optimized.every(i=>i<n),'Simplifier output');
  const result=Uint16Array.from([...fixed,...optimized]);
  assert.equal(sha(bytes(p)),before);assert.equal(sha(bytes(index)),sourceIndex);
  assert(result.subarray(0,fixed.length).every((v,i)=>v===fixed[i]),'Protected triangles unchanged');
  assert(result.length<index.length*.6&&result.length>fixed.length,'Reduction gate');
  const referenced=new Set(result);for(const [a,b] of bridge.headEdges)assert(referenced.has(a)&&referenced.has(b));
  for(const e of eyes.eyes)for(const id of e.ids)assert(referenced.has(id));
  const remap=M.generatePositionRemap(p,3),oldBoundary=boundaryEdges(index,remap),newBoundary=boundaryEdges(result,remap);
  assert.deepEqual(newBoundary.open,oldBoundary.open,'Open-edge regression');
  assert(newBoundary.nonmanifold<=oldBoundary.nonmanifold,'New nonmanifold edges');
  const oldTriangles=triStats(index,p),newTriangles=triStats(result,p);
  assert(newTriangles.zero<=oldTriangles.zero&&newTriangles.duplicate<=oldTriangles.duplicate,'Triangle degeneracy regression');
  const forward=distanceStats(index,p,surfaceGrid(result,p),true);
  const reverse=distanceStats(result,p,surfaceGrid(index,p),false);
  assert(forward.maxMm<=1&&reverse.maxMm<=1,'Independent sampled geometry distance exceeds 1 mm');
  const data=bytes(result),receipt={status:'PASS',sourceHeadSha256:pins.head[2],vertices:n,sourceTriangles:index.length/3,optimizedTriangles:result.length/3,
    referencedVertices:referenced.size,protectedTriangles:fixed.length/3,protectedVertices:lock.reduce((n,v)=>n+v,0),bridgeEdges:bridge.headEdges.length,eyeVertices:eyes.eyes.reduce((n,e)=>n+e.ids.length,0),
    reduction:1-result.length/index.length,estimatedObjectiveErrorMm:error*1000,originalIndexSha256:sourceIndex,indexBytes:data.length,indexSha256:sha(data),
    openEdges:oldBoundary.open.length,sourceNonmanifold:oldBoundary.nonmanifold,newNonmanifold:newBoundary.nonmanifold,oldTriangles,newTriangles,forward,reverse,
    elapsedMs:Math.round(performance.now()-started),
    scope:'index-only local candidate; protected triangles and all source vertex attributes unchanged; sampled surface distance, not continuous Hausdorff bound or complete topology/visual acceptance'};
  return {data,receipt};
}
export function localOutput(){
  const root=path.resolve('.bodyforge-qa');assert(fs.lstatSync(root).isDirectory()&&fs.realpathSync(root)===root);
  return fs.mkdtempSync(path.join(root,'bf311-head-lod-'));
}
export async function generate(source){
  const result=await buildHeadLod(source),dir=localOutput();
  const file=path.join(dir,'head-lod.u16'),receiptFile=path.join(dir,'receipt.json');
  fs.writeFileSync(file,result.data,{flag:'wx'});
  const data=JSON.stringify(result.receipt,null,2);fs.writeFileSync(receiptFile,data,{flag:'wx'});
  assert.equal(sha(fs.readFileSync(file)),result.receipt.indexSha256);assert.equal(fs.readFileSync(receiptFile,'utf8'),data);
  console.log('BF_HEAD_LOD_RECEIPT',JSON.stringify({dir,receiptBytes:Buffer.byteLength(data),receiptSha256:sha(Buffer.from(data)),...result.receipt}));
  return {...result,dir};
}
if(process.argv[1]&&pathToFileURL(path.resolve(process.argv[1])).href===import.meta.url){
  assert(process.argv.length===4&&process.argv[2]==='--source-root','Usage: node qa/regional-head-lod.mjs --source-root <local .bodyforge-qa>');
  await generate(process.argv[3]);
}
