// Verify the actual review material's uniforms, not a duplicate implementation.
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {attachCoreDetail,coreDetailStrength,patchCoreDetail,patchCoreVertex} from './core-definition-detail.ts';
let checks=0;
function check(v,label){assert(v,label);checks++;}
const root=new THREE.Group(),material=new THREE.MeshPhysicalMaterial();
material.customProgramCacheKey=()=> 'BF_V39_ScanPigment';
for(const name of ['BF_Foundation_Skin','BF_Foundation_TorsoSkin']){
  const g=new THREE.BufferGeometry();
  g.setAttribute('bfV15Rest',new THREE.Float32BufferAttribute([0,0,0],3));
  const mesh=new THREE.SkinnedMesh(g,material);mesh.name=name;root.add(mesh);
}
const apply=attachCoreDetail(root);
const shader={vertexShader:'// BF_V15_ScanGradient\n#include <skinnormal_vertex>',
 fragmentShader:'// BF_V39_ScanPigment\nbfV15Meso = normal;\nfloat bf39A=0.95*bf39S.a*smoothstep(0.06,0.40,abs(bf39N.z));\nbfV15DiffuseNormal=normalize(mix(bfV15Meso,nonPerturbedNormal,0.62));',uniforms:{}};
material.onBeforeCompile(shader,{});
const names=['bfCoreAbs','bfCoreOblique','bfCoreScanAbs','bfCoreScanOblique'];
const values=()=>names.map(k=>shader.uniforms[k].value);
for(const build of ['lean','solid','full']){
 let prev=-1;
 for(let a=0;a<=12;a++){
  const x=coreDetailStrength(a,build);
  check(x>prev && x<=1,'monotone bounded strength');prev=x;
  for(let o=0;o<=12;o++)for(const mode of ['off','detail','detail-scan','scan-only']){
    const y=coreDetailStrength(o,build);
    apply(a,o,build,mode);
    const detail=mode==='detail'||mode==='detail-scan',scan=mode==='scan-only'||mode==='detail-scan';
    assert.deepEqual(values(),[detail?x:0,detail?y:0,scan?.45*x:0,scan?.45*y:0]);checks++;
    if(a===0)check(values()[0]===0&&values()[2]===0,'inactive abs stays zero');
    if(o===0)check(values()[1]===0&&values()[3]===0,'inactive obliques stay zero');
  }
 }
}
check(shader.fragmentShader.includes('bfCoreScanAbs*bfCoreAbMask(bf39P)+bfCoreScanOblique*bfCoreSideMask(bf39P)'),'independent mask coupling');
assert.throws(()=>patchCoreDetail(shader.fragmentShader));checks++;
assert.throws(()=>patchCoreVertex(shader.vertexShader));checks++;
assert.throws(()=>coreDetailStrength(-1,'lean'));checks++;
assert.throws(()=>coreDetailStrength(13,'solid'));checks++;
for(const mesh of root.children)mesh.geometry.dispose();material.dispose();
console.log('CORE_UNIFORM_CONTRACT_PASS',checks);
