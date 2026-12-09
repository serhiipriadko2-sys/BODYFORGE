import test from 'node:test';
import assert from 'node:assert/strict';
import {verifyV3CutoverOutput,combineV3Qualification,validateV3Pins,V3_PROBE_SOURCE_PINS} from './release-v3-evidence.mjs';
import {BASELINE_COMMIT,BASELINE_MANIFEST_SHA256} from './cutover-rollback-baseline.mjs';
const pins={baselineCommit:BASELINE_COMMIT,baselineManifestSha256:BASELINE_MANIFEST_SHA256,candidateManifestSha256:'c'.repeat(64),
 oldIndexSha256:'89c8f4d42eba041cefed76e62393390d06bd23a93ee81f30cfaabf99a7bfd2b5',
 oldEntrySha256:'cf931b5c7f20a3b1f8dfe3d0318cc2e2b08720bb1f2490da95fd43e558a1c394',
 modernIndexSha256:'a'.repeat(64),modernEntrySha256:'b'.repeat(64)};
const names=['compiledSource','compiledCutover','exactStaging','staleSourceBlocked','actualActivationAbort','explicitResume','mainEntryV3Routing',
 'staleWriterBlocked','noDualWrite','legacyDriftBlocked','missingMarkerBlocked','missingTargetBlocked','foreignAuthorityBlocked','mainEntryNoAutoMigration',
 'mainEntryWorkerFence','mainEntryLostBindingBlocked','portableRecoveryDownloaded','recoveryReadAfterLoss','staleRecoveryUnknown','tamperedRecoveryRejected',
 'recoveryNoWrites','liveLegacyStagedFence','liveLegacyActiveFence','realWorkerLifecycle','lateOfflineRegistrationBlocked','realCachedEntryBlocked',
 'reopenAfterWorkerRelease','legacyReceiptPreserved','productionRouting'];
const normal={assertions:407,...Object.fromEntries(names.map(k=>[k,true])),physicalCamera:false};
const cross={schemaVersion:1,status:'bounded-pass',scope:'compiled-cross-version-v3',baselineCommit:pins.baselineCommit,baselineManifestSha256:pins.baselineManifestSha256,
 baselineFiles:102,baselineBytes:36247293,baselineEntrySha256:pins.oldEntrySha256,currentEntrySha256:pins.modernEntrySha256,currentIndexSha256:pins.modernIndexSha256,
 stages:[['staged',10],['interrupted',10],['active',9],['paid',9],['baseline-purchase-return',13],['missing-target',9]].map(([label,assertions])=>({label,assertions})),
 rollbackEligible:false,syntheticOnly:true,liveDeployment:false};
const lines=(r=cross,n=normal)=>[
 'QA_OWNED_BROWSER {"port":12345,"browserPath":"/devtools/browser/11111111-2222-4333-8444-555555555555"}',
 'BF704_V3_BASELINE_BOUNDED_PASS '+JSON.stringify(r),'BODYFORGE_SAME_ORIGIN_CUTOVER_PASS '+JSON.stringify(n),
 'QA_OWNED_CLEANUP PASS attempts=1 mode=graceful-windows-verified exactProfileBefore=0 terminated=0 remaining=0',
 'CUTOVER_OWNED_SERVERS_CLOSED=3'];
const output=(ls=lines(),extra={})=>({stdout:Buffer.from(ls.join('\n')+'\n'),stderr:Buffer.alloc(0),exit:0,pins,...extra});
const verify=(...args)=>verifyV3CutoverOutput(output(...args));
const reject=(ls,extra)=>assert.throws(()=>verify(ls,extra),/V3_/);
test('strict V3 proof and established browser contract pass together',()=>{
 const r=verify();assert.equal(r.checks,407);assert.equal(r.namedStageChecks,60);assert.equal(r.ownedBrowsersCleaned,1);
 assert.equal(r.rollbackEligible,false);assert.equal(r.liveDeployment,false);assert.equal(r.indexedDBMigration,'bounded-compiled-cross-version');
 assert.equal(verifyV3CutoverOutput({...output(),stdout:Buffer.from(lines().join('\r\n')+'\r\n')}).checks,407);
});
test('refuse wrong build pins, same build, and unexpected receipt fields',()=>{
 for(const r of [{...cross,currentEntrySha256:'d'.repeat(64)},{...cross,currentIndexSha256:'d'.repeat(64)},
 {...cross,baselineFiles:101},{...cross,rollbackEligible:true},{...cross,liveDeployment:true},{...cross,extra:true}])reject(lines(r));
 assert.throws(()=>validateV3Pins({...pins,modernEntrySha256:pins.oldEntrySha256}),/V3_/);
 assert.throws(()=>validateV3Pins({...pins,baselineManifestSha256:'d'.repeat(64)}),/V3_/);
});
test('every ordered stage, count, and ordinary success field is mandatory',()=>{
 reject(lines({...cross,stages:cross.stages.slice(1)}));
 reject(lines({...cross,stages:[...cross.stages].reverse()}));
 reject(lines({...cross,stages:cross.stages.map((s,i)=>i===0?{...s,assertions:11}:s)}));
 reject(lines(cross,{...normal,actualActivationAbort:false}));
 reject(lines(cross,{...normal,assertions:406}));
});
test('reject incomplete, duplicate, reordered, wrong-channel and contradictory transcripts',()=>{
 const l=lines();
 for(const x of [l.slice(1),l.slice(0,-1),[...l,l[1]],[l[0],l[2],l[1],l[3],l[4]],
 [l[0],l[1],l[2],l[4],l[3]],[...l,'CUTOVER_SERVER_CLEANUP_FAIL private'],[...l,'QA_OWNED_CLEANUP FAIL private']])reject(x);
 reject(l,{exit:2});reject(l,{stderr:Buffer.from(l[1]+'\n')});
 reject(l,{stderr:Buffer.from('BODYFORGE_SAME_ORIGIN_CUTOVER_FAIL private\n')});
 reject(l,{stdout:Buffer.concat([Buffer.from(l.join('\n')+'\n'),Buffer.from([0xff])])});
 reject(l,{stdout:Buffer.alloc(1048577)});
 reject(l,{stdout:Buffer.from(l.join('\n'))});
});
const prior={...pins,schemaVersion:2,status:'BF704_BOUNDED_ROLLBACK_AND_TRAINING_GATE_PASS_NOT_RELEASE_APPROVAL',checks:130,
 baselineChecks:49,offlineChecks:53,trainingChecks:28,ownedBrowsersCleaned:6,productionWorkersReproduced:2,
 indexedDBMigration:'not-run',transactionalCutover:'not-run',serviceWorker:'bounded-local-shell',trainingWorker:'bounded-production-preseeded-remote-assets',
 fieldDevice:'not-run',rollbackEligible:false,syntheticOnly:true,liveDeployment:false,
 artifactPrecheck:true,artifactBetweenCheck:true,artifactPostcheck:true,probeRevision:'2f022440ed009a98b091455ec2967832e51f5867',
 probeSourcePins:{'qa/historical-rollback-compatibility-e2e.mjs':'5b2c8603b5ea4404fcbc39aa24783957b788693c66122053dbf2ee7b153cbb35'},
 trainingWorkerRollback:'not-run',liveDownload:'not-run',realWorkoutRecognition:'not-run',baselineOutputSha256:'1'.repeat(64),offlineOutputSha256:'2'.repeat(64),trainingOutputSha256:'3'.repeat(64)};
test('four-probe composition requires same artifact, all coverage and live-run boundary receipt',()=>{
 const raw=verify(),v3={...raw,artifactPrecheck:true,artifactPostcheck:true,previewClosed:true,probeSourcePins:{...V3_PROBE_SOURCE_PINS}};
 const all=combineV3Qualification(prior,v3);
 assert.equal(all.checks,537);assert.equal(all.ownedBrowsersCleaned,7);assert.equal(all.rollbackEligible,false);
 assert.equal(all.fieldDevice,'not-run');assert.equal(all.powerLoss,'not-run');assert.deepEqual(all.v3ProbeSourcePins,V3_PROBE_SOURCE_PINS);
 for(const p of [{...prior,candidateManifestSha256:'d'.repeat(64)},{...prior,checks:129},{...prior,rollbackEligible:true},{...prior,trainingChecks:0},{...prior,artifactBetweenCheck:false},{...prior,probeRevision:'a'.repeat(40)},{...prior,probeSourcePins:{}},{...prior,liveDownload:'pass'}])
  assert.throws(()=>combineV3Qualification(p,v3),/V3_/);
 for(const p of [raw,{...v3,previewClosed:false},{...v3,ownedBrowsersCleaned:0},{...v3,liveDeployment:true},{...v3,stages:[]},{...v3,probeSourcePins:{}},{...v3,artifactPostcheck:false}])
  assert.throws(()=>combineV3Qualification(prior,p),/V3_/);
});
