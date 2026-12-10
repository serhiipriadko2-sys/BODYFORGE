import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
const root='.bodyforge-qa/reference-canon/';
const sha=b=>createHash('sha256').update(b).digest('hex');
const meta=f=>{const b=fs.readFileSync(f);assert(b.length>0);return {bytes:b.length,sha256:sha(b)}};
const src=meta(root+'reference-fit-pinned/BODYFORGE_REFERENCE_FIT.blend');
assert.equal(src.sha256,'b89530fbea5337ef854c511b6a1cf044deec77e5bff9e28d4df9affd54efa3a3');
const reports=[];
for(const [run,script] of [['reference-torso-run01','scripts/fit-reference-torso-blender.py'],['reference-torso-run02','scripts/fit-reference-torso-v2-blender.py']]){
 const dir=root+run+'/',r=JSON.parse(fs.readFileSync(dir+'receipt.json','utf8'));
 assert.equal(r.sourceBlendSha256,src.sha256);assert.equal(r.scriptSha256,meta(script).sha256);
 assert.equal(r.visualAccepted,false);assert.equal(r.status,'GEOMETRY_PASS_ART_PENDING');
 assert.equal(r.zoneCount,15);assert.equal(r.shapeCount,31);assert.equal(r.unchangedGrowthZones,12);
 assert.deepEqual(r.changedZones,['chest','abs','obliques']);assert.equal(r.protectedBaseExact,true);
 assert.equal(r.summary.states,20);assert.equal(r.sampledGeometry.length,20);
 for(const k of ['newGarmentPairs','collapseEvents','orientationReversals'])assert.equal(r.summary[k],0);
 for(const k of ['zero','max'])assert(r.landmarks.after[k].meanAbsErrorPx<r.landmarks.before[k].meanAbsErrorPx);
 assert.equal(r.renders.length,6);
 const files=[...r.renders,'BODYFORGE_REFERENCE_TORSO.blend','reference-body-torso.glb'].map(file=>({file,...meta(dir+file)}));
 if(run.endsWith('02')){
  assert.equal(r.readbackVerified,true);assert.equal(r.readback.independentMeshStateChecks,390);
  assert.equal(r.readback.unchangedGrowthArrays,48);assert.equal(r.readback.protectedBaseVertices,40128);
  assert(r.readback.maxUnchangedGrowthDeltaErrorM<2e-7);
  assert.equal(r.readback.repeatEndpointExact,true);assert.equal(r.readback.gltfMorphMeshes,2);
  assert.deepEqual([...files].sort((a,b)=>a.file.localeCompare(b.file)),[...r.files].sort((a,b)=>a.file.localeCompare(b.file)));
  assert.equal(meta(dir+'reference-body-torso.glb').sha256,'670fbc2e0f900918697a9f514af8a91ad3dd93e6f96551480ca903bae1fa5c99');
 }
 reports.push({run,receipt:meta(dir+'receipt.json'),files});
}
console.log('REFERENCE_TORSO_CONTRACT_PASS',JSON.stringify({visualAccepted:false,reports}));
