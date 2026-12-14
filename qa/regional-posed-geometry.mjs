// Opt-in local V39 geometry audit. No profiles, camera, external requests or model export.
// Real GLTFLoader/skin transforms, raw pinned V6 geometry + V28 paid fields;
// only textures are stubbed. Not final face/material or artistic acceptance.
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {createServer} from 'vite';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
const sha=b=>createHash('sha256').update(b).digest('hex');
const rootPath=process.cwd(),privateRoot=path.resolve(rootPath,'.bodyforge-qa');
function pinned(relative,bytes){const p=path.resolve(privateRoot,relative);assert(p.startsWith(privateRoot+path.sep));assert.equal(fs.realpathSync(p),p);const b=fs.readFileSync(p);assert.equal(b.length,bytes);return b;}
const glb=pinned('avatar-zones-20261127/v5d/foundation-zones-v5.glb',14719772);
const packed=pinned('agent-v27-pectoral-20261128-run01/v28-fields-graph30protected.bin',4678824);
assert.equal(sha(glb),'7dc94d5c9755fc6152c20120296d4a2213c18e59b2c970d658b4ef20e8247fa1');
assert.equal(sha(packed),'dc021c9671a4e89cbdd8f2444a9a3a718b8686adc5a1cb0414affec77d38ca27');
const loader=new GLTFLoader();
// Bypass textures only; geometry, skins, joints and transforms use the real loader.
loader.register(()=>({name:'BF_QA_geometry_only',loadTexture:async()=>new THREE.Texture()}));
const artifacts=fs.mkdtempSync(path.join(privateRoot,'bf310-posed-'));
const server=await createServer({root:rootPath,cacheDir:path.join(artifacts,'vite-cache'),appType:'custom',logLevel:'silent',server:{middlewareMode:true,hmr:false,watch:null}});
let root;
try{
const {scene}=await loader.parseAsync(glb.buffer.slice(glb.byteOffset,glb.byteOffset+glb.byteLength),'');root=scene;
const {decodeZoneFields,createZoneDeformationTransaction,zoneWeights}=await server.ssrLoadModule('/src/lib/zoneMorphRuntime.ts');
const {regularizeFoundationHead,createFoundationIdle}=await server.ssrLoadModule('/src/lib/regionalFoundationIdle.ts');
const {sampleAvatarIdle}=await server.ssrLoadModule('/src/lib/avatarIdle.ts');
const {sampleRegionalAvatarIdle}=await server.ssrLoadModule('/src/lib/regionalAvatarGaze.ts');
const {createFoundationEyes}=await server.ssrLoadModule('/src/lib/regionalFoundationEyes.ts');
const {ZONE_IDS,emptyZoneLevels}=await server.ssrLoadModule('/src/lib/muscleZones.ts');
const fields=decodeZoneFields(packed.buffer.slice(packed.byteOffset,packed.byteOffset+packed.byteLength));
const parts=fields.parts.map(part=>{
const mesh=root.getObjectByName(part.name),p=mesh.geometry.attributes.position,n=mesh.geometry.attributes.normal;
assert(mesh.isSkinnedMesh);assert.equal(mesh.skeleton.bones.length,19);
assert.equal(sha(Buffer.from(p.array.buffer,p.array.byteOffset,p.array.byteLength)),part.positionSha256);
regularizeFoundationHead(mesh);
return {part,mesh,restP:p.array.slice(),restN:n.array.slice(),outP:p.array,outN:n.array};
});
const apply=createZoneDeformationTransaction(fields,parts);
const skin=parts.find(p=>p.part.name==='BF_Foundation_Skin'),torso=parts.find(p=>p.part.name==='BF_Foundation_TorsoSkin');
const rig=createFoundationIdle(root,skin.mesh);
const key=(p,i)=>[p[i],p[i+1],p[i+2]].map(n=>Math.round(n*1e6)).join(',');
const pairs=[],map=new Map();for(let i=0;i<torso.restP.length;i+=3){const k=key(torso.restP,i);if(!map.has(k))map.set(k,[]);map.get(k).push(i/3);}
for(let i=0;i<skin.restP.length;i+=3)for(const j of map.get(key(skin.restP,i))??[])pairs.push([i/3,j]);
const attribute=(m,i)=>[0,1,2,3].map(k=>[m.geometry.attributes.skinIndex.getComponent(i,k),m.geometry.attributes.skinWeight.getComponent(i,k)]).filter(x=>x[1]>1e-8).sort((a,b)=>a[0]-b[0]);
const mismatch=pairs.filter(([i,j])=>JSON.stringify(attribute(skin.mesh,i))!==JSON.stringify(attribute(torso.mesh,j)));
assert.equal(pairs.length,544,'Pinned skin/torso correspondence');assert.equal(mismatch.length,0,'Mismatched seam skin weights');
assert(parts.every(p=>p.mesh.skeleton.bones.every((b,i)=>b===skin.mesh.skeleton.bones[i])),'Shared 19-bone rig');
const v=new THREE.Vector3(),w=new THREE.Vector3(),rows=[];
const groups=[[],['shoulders','biceps','triceps','forearms'],['chest','shoulders','traps'],['chest','abs','obliques'],['quads','hamstrings','glutes','calves'],['traps','lats','midback','lowerback'],ZONE_IDS];
const poses=[0,2.016,2.46,4.8,6.7,10.9,15.2,17.299];
const basis=()=>skin.mesh.skeleton.bones.map(b=>b.matrixWorld.elements.slice());
const pos=(m,i,t)=>m.getVertexPosition(i,t).applyMatrix4(m.matrixWorld);
let maxGap=0,finite=0,maxBasisDiff=0,maxReset=0;
for(const build of ['lean','solid','full']){
const zero=emptyZoneLevels();
for(const time of poses){
rig.pose(sampleRegionalAvatarIdle(time));root.updateMatrixWorld(true);
apply(zoneWeights(build,zero));const base=basis();
for(const ids of groups){const levels={...zero};for(const id of ids)levels[id]=12;
apply(zoneWeights(build,levels));root.updateMatrixWorld(true);
let gap=0,at=null;for(const [i,j] of pairs){const value=pos(skin.mesh,i,v).distanceTo(pos(torso.mesh,j,w));assert(Number.isFinite(value));if(value>gap){gap=value;at=[i,j];}}
const b=basis();for(let i=0;i<b.length;i++)for(let j=0;j<16;j++)maxBasisDiff=Math.max(maxBasisDiff,Math.abs(b[i][j]-base[i][j]));
for(const p of parts){for(let i=0;i<p.part.vertices;i+=37){pos(p.mesh,i,v);assert([v.x,v.y,v.z].every(Number.isFinite));finite++;}}
maxGap=Math.max(maxGap,gap);
rows.push({build,time,group:ids.length===15?'all':ids.join('+')||'zero',gapMm:gap*1000,at});
}}
rig.reset();root.updateMatrixWorld(true);
apply(zoneWeights(build,zero));const reset=parts.map(p=>{const a=[];for(let i=0;i<p.part.vertices;i+=37)a.push(...pos(p.mesh,i,v).toArray());return a;});
for(let i=0;i<30;i++)rig.pose(sampleAvatarIdle(i*.17));rig.reset();root.updateMatrixWorld(true);
parts.forEach((p,k)=>{let o=0;for(let i=0;i<p.part.vertices;i+=37)for(const x of pos(p.mesh,i,v).toArray()){maxReset=Math.max(maxReset,Math.abs(x-reset[k][o++]));}});
}
const vector=new THREE.Vector3(),a=new THREE.Vector3(),b=new THREE.Vector3(),c=new THREE.Vector3(),d=new THREE.Vector3(),ray=new THREE.Ray(),hit=new THREE.Vector3();
const cell=.025,eps=1e-6;
function posed(mesh){const p=new Float64Array(mesh.geometry.attributes.position.count*3);for(let i=0;i<p.length/3;i++)mesh.getVertexPosition(i,vector).applyMatrix4(mesh.matrixWorld).toArray(p,i*3);return {p,idx:mesh.geometry.index.array};}
function bounds(mesh,t){const o=t*3,a=mesh.idx[o]*3,b=mesh.idx[o+1]*3,c=mesh.idx[o+2]*3,p=mesh.p;return [0,1,2].map(k=>[Math.min(p[a+k],p[b+k],p[c+k]),Math.max(p[a+k],p[b+k],p[c+k])]);}
function cells(box,fn){for(let x=Math.floor(box[0][0]/cell);x<=Math.floor(box[0][1]/cell);x++)for(let y=Math.floor(box[1][0]/cell);y<=Math.floor(box[1][1]/cell);y++)for(let z=Math.floor(box[2][0]/cell);z<=Math.floor(box[2][1]/cell);z++)fn(x+','+y+','+z);}
function grid(mesh){const map=new Map();const boxes=[];for(let t=0;t<mesh.idx.length/3;t++){const box=bounds(mesh,t);boxes.push(box);cells(box,k=>{if(!map.has(k))map.set(k,[]);map.get(k).push(t)});}return {map,boxes};}
function intersectsEdge(x,y,tri){ray.origin.copy(x);ray.direction.subVectors(y,x);const len=ray.direction.length();if(len<=eps*2)return false;ray.direction.divideScalar(len);if(!ray.intersectTriangle(...tri,false,hit))return false;const distance=hit.distanceTo(x);return distance>eps&&distance<len-eps;}
function triangle(m,t){return [0,1,2].map(k=>new THREE.Vector3().fromArray(m.p,m.idx[t*3+k]*3));}
function intersections(body,g,cloth){const hits=new Set(),clothHits=new Set(),locations=[];for(let t=0;t<cloth.idx.length/3;t++){const bb=bounds(cloth,t),candidates=new Set();cells(bb,k=>{for(const i of g.map.get(k)??[])candidates.add(i)});const tri=triangle(cloth,t);for(const j of candidates){if(g.boxes[j].some(([lo,hi],k)=>lo>bb[k][1]+eps||hi<bb[k][0]-eps))continue;const other=triangle(body,j);let yes=false;for(let k=0;k<3&&!yes;k++)yes=intersectsEdge(tri[k],tri[(k+1)%3],other)||intersectsEdge(other[k],other[(k+1)%3],tri);if(yes){hits.add(j);clothHits.add(t);locations.push(hit.clone().toArray());}}}return {bodyTriangles:hits.size,clothTriangles:clothHits.size,intersections:locations.length,range:locations.length?[0,1,2].map(k=>[Math.min(...locations.map(x=>x[k])),Math.max(...locations.map(x=>x[k]))]):null};}
// The collision proxy counts noncoplanar edge/triangle crossings only.
// Known crossing, separated triangle and endpoint-contact controls prevent
// an accidentally empty or inverted predicate from passing the matrix.
const plane=[new THREE.Vector3(-1,-1,0),new THREE.Vector3(1,-1,0),new THREE.Vector3(0,1,0)];
assert(intersectsEdge(new THREE.Vector3(0,0,-1),new THREE.Vector3(0,0,1),plane),'Crossing positive control');
assert(!intersectsEdge(new THREE.Vector3(2,2,-1),new THREE.Vector3(2,2,1),plane),'Separated negative control');
assert(!intersectsEdge(new THREE.Vector3(0,0,0),new THREE.Vector3(0,0,1),plane),'Endpoint contact exclusion');
const crossing={p:new Float64Array([0,0,-1,0,0,1,.5,0,1]),idx:new Uint16Array([0,1,2])};
const flat={p:new Float64Array(plane.flatMap(v=>v.toArray())),idx:new Uint16Array([0,1,2])};
assert.equal(intersections(flat,grid(flat),crossing).intersections,1,'Broad/narrow-phase positive control');
const clothRows=[];for(const build of ['lean','solid','full'])for(const time of [0,2.016,6.7])for(const max of [false,true]){const levels=emptyZoneLevels();if(max)for(const id of ZONE_IDS)levels[id]=12;apply(zoneWeights(build,levels));rig.pose(sampleRegionalAvatarIdle(time));root.updateMatrixWorld(true);const body=posed(skin.mesh),g=grid(body),shirt=parts.find(p=>p.part.name==='BF_Foundation_Shirt'),shorts=parts.find(p=>p.part.name==='BF_Foundation_Shorts');const row={build,time,max,shirt:intersections(body,g,posed(shirt.mesh)),shorts:intersections(body,g,posed(shorts.mesh))};clothRows.push(row);}

// Actual donor eyeballs: compare the existing gaze input with the new
// time-based target track. Repeated held targets must skip buffer writes.
rig.reset();root.updateMatrixWorld(true);
const eyes=createFoundationEyes(root);
const globes=['L','R'].map(side=>root.getObjectByName('BF_Foundation_Eye_'+side));
const attrs=globes.map(m=>m.geometry.getAttribute('position'));
const normals=globes.map(m=>m.geometry.getAttribute('normal'));
const same=(a,b)=>Buffer.from(a.buffer,a.byteOffset,a.byteLength).equals(Buffer.from(b.buffer,b.byteOffset,b.byteLength));
eyes.reset();const neutralEyes=attrs.map(a=>a.array.slice());
eyes.pose(sampleRegionalAvatarIdle(1.2).gaze);const heldEyes=attrs.map(a=>a.array.slice()),heldVersions=attrs.map(a=>a.version);
assert(heldEyes.every((a,i)=>!same(a,neutralEyes[i])),'Both globes move to the target');
eyes.pose(sampleRegionalAvatarIdle(1.7).gaze);
assert(attrs.every((a,i)=>same(a.array,heldEyes[i])&&a.version===heldVersions[i]),'Held target avoids geometry upload');
eyes.pose(sampleRegionalAvatarIdle(2.5).gaze);assert(attrs.every((a,i)=>!same(a.array,heldEyes[i])),'Opposite target changes both globes');
eyes.reset();assert(attrs.every((a,i)=>same(a.array,neutralEyes[i])),'Exact eye reset');
const updates=(sample)=>{eyes.reset();const before=[...attrs,...normals].map(a=>a.version);for(let frame=1;frame<=256;frame++)eyes.pose(sample(frame/20).gaze);return [...attrs,...normals].map((a,i)=>a.version-before[i]);};
const legacyWrites=updates(sampleAvatarIdle),regionalWrites=updates(sampleRegionalAvatarIdle);
assert(regionalWrites.every((n,i)=>n<legacyWrites[i]&&n>0),'Held gaze should reduce actual attribute writes');
eyes.reset();assert(attrs.every((a,i)=>same(a.array,neutralEyes[i])),'Post-cycle eye reset');
const eyeProof={globes:globes.length,vertices:attrs.reduce((n,a)=>n+a.count,0),sampledFrames:256,legacyWrites,regionalWrites,exactReset:true};
assert.equal(rows.length,168);assert.equal(maxGap,0);assert.equal(maxBasisDiff,0);assert.equal(maxReset,0);
assert.equal(clothRows.length,18);
assert(clothRows.every(r=>r.shirt.intersections===0&&r.shorts.intersections===0),'Visible skin/cloth noncoplanar intersection proxy');
const result={status:'PASS',scope:'Raw V6/V28 rest geometry, regularized head weights, real V39 idle skeleton; sampled posed vertices and noncoplanar skin/cloth edge intersections; no texture decode, final face corrections, coplanar/containment, full garment collision or art acceptance',poses:{states:rows.length,pairs:pairs.length,mismatchedWeights:mismatch.length,finiteVertexSamples:finite,maxGapMm:maxGap*1000,maxBasisDiff,maxReset,rows},cloth:{states:clothRows.length,positiveAndNegativeControls:true,rows:clothRows},eyes:eyeProof};
const file=path.join(artifacts,'receipt.json'),data=JSON.stringify(result,null,2);fs.writeFileSync(file,data,{flag:'wx'});assert.equal(fs.readFileSync(file,'utf8'),data);
console.log('BF_POSED_GEOMETRY_RECEIPT',JSON.stringify({file,bytes:Buffer.byteLength(data),sha256:sha(Buffer.from(data)),...result,poses:{...result.poses,rows:undefined},cloth:{...result.cloth,rows:undefined}}));
}finally{try{if(root){const {disposeThreeTree}=await server.ssrLoadModule('/src/lib/threeResources.ts');disposeThreeTree(root);}}finally{await server.close()}}
