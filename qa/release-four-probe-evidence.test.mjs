import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {verifyFourProbeTranscripts} from './release-four-probe-evidence.mjs';
import {V3_PROBE_SOURCE_PINS} from './release-v3-evidence.mjs';
import {BASELINE_COMMIT,BASELINE_MANIFEST_SHA256} from './cutover-rollback-baseline.mjs';
const sha=b=>createHash('sha256').update(b).digest('hex');
const pins={baselineCommit:BASELINE_COMMIT,baselineManifestSha256:BASELINE_MANIFEST_SHA256,candidateManifestSha256:'c'.repeat(64),
 oldIndexSha256:'89c8f4d42eba041cefed76e62393390d06bd23a93ee81f30cfaabf99a7bfd2b5',
 oldEntrySha256:'cf931b5c7f20a3b1f8dfe3d0318cc2e2b08720bb1f2490da95fd43e558a1c394',
 modernIndexSha256:'a'.repeat(64),modernEntrySha256:'b'.repeat(64)};
const ids=(...nums)=>Buffer.from(nums.map(n=>'QA_OWNED_BROWSER '+JSON.stringify({port:12345,browserPath:'/devtools/browser/11111111-2222-4333-8444-'+String(n).padStart(12,'0')})).join('\n')+'\n');
function fixture(){
 const baselineRaw=ids(1,2,3,4),offlineRaw=ids(5),trainingRaw=ids(6),v3Stdout=ids(7),v3Stderr=Buffer.alloc(0);
 const previous={...pins,schemaVersion:2,status:'BF704_BOUNDED_ROLLBACK_AND_TRAINING_GATE_PASS_NOT_RELEASE_APPROVAL',
  checks:130,baselineChecks:49,offlineChecks:53,trainingChecks:28,ownedBrowsersCleaned:6,productionWorkersReproduced:2,
  indexedDBMigration:'not-run',transactionalCutover:'not-run',serviceWorker:'bounded-local-shell',trainingWorker:'bounded-production-preseeded-remote-assets',
  fieldDevice:'not-run',rollbackEligible:false,syntheticOnly:true,liveDeployment:false,
  artifactPrecheck:true,artifactBetweenCheck:true,artifactPostcheck:true,probeRevision:'2f022440ed009a98b091455ec2967832e51f5867',
  probeSourcePins:{'qa/historical-rollback-compatibility-e2e.mjs':'5b2c8603b5ea4404fcbc39aa24783957b788693c66122053dbf2ee7b153cbb35'},
  trainingWorkerRollback:'not-run',liveDownload:'not-run',realWorkoutRecognition:'not-run',
  baselineOutputSha256:sha(baselineRaw),offlineOutputSha256:sha(offlineRaw),trainingOutputSha256:sha(trainingRaw)};
 const v3={...pins,schemaVersion:1,status:'BF704_V3_BOUNDED_GATE_PASS_NOT_RELEASE_APPROVAL',
  checks:407,namedStageChecks:60,baselineFiles:102,baselineBytes:36247293,ownedBrowsersCleaned:1,ownedCutoverServersClosed:3,
  artifactPrecheck:true,artifactPostcheck:true,previewClosed:true,probeSourcePins:{...V3_PROBE_SOURCE_PINS},
  rollbackEligible:false,syntheticOnly:true,liveDeployment:false,fieldDevice:'not-run',powerLoss:'not-run',
  indexedDBMigration:'bounded-compiled-cross-version',transactionalCutover:'bounded-compiled-cross-version',
  stdoutSha256:sha(v3Stdout),stderrSha256:sha(v3Stderr),
  stages:[['staged',10],['interrupted',10],['active',9],['paid',9],['baseline-purchase-return',13],['missing-target',9]].map(([label,assertions])=>({label,assertions}))};
 return {previous,v3,baselineRaw,offlineRaw,trainingRaw,v3Stdout,v3Stderr};
}
test('four verified transcript identities and exact byte hashes compose without granting authority',()=>{
 const r=verifyFourProbeTranscripts(fixture());
 assert.equal(r.checks,537);assert.equal(r.distinctOwnedBrowsers,7);
 assert.equal(r.rollbackEligible,false);assert.equal(r.liveDeployment,false);assert.equal(r.allTranscriptHashesVerified,true);
});
test('reused browser identities across all four modes fail even when transcript hashes match',()=>{
 const f=fixture();f.v3Stdout=ids(4);f.v3.stdoutSha256=sha(f.v3Stdout);
 assert.throws(()=>verifyFourProbeTranscripts(f),/FOUR_PROBE_BROWSER_REUSED/);
});
test('any transcript drift fails, including empty versus missing stderr',()=>{
 for(const key of ['baselineRaw','offlineRaw','trainingRaw','v3Stdout','v3Stderr']){
  const f=fixture();f[key]=Buffer.concat([f[key],Buffer.from('changed')]);
  assert.throws(()=>verifyFourProbeTranscripts(f),/FOUR_PROBE_TRANSCRIPT_DRIFT/);
 }
});
test('missing browser evidence fails even when the bytes were rehashed',()=>{
 const f=fixture();f.baselineRaw=ids(1,2,3);f.previous.baselineOutputSha256=sha(f.baselineRaw);
 assert.throws(()=>verifyFourProbeTranscripts(f),/FOUR_PROBE_BROWSER_COUNT/);
});
