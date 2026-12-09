import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import * as gate from './release-rollback-gate-core.mjs';
const h=c=>c.repeat(64),sha=b=>createHash('sha256').update(b).digest('hex');
const pins={baselineCommit:'6dd8a5f347b47b27447e3a9a257e3e65528a57bb',
 baselineManifestSha256:h('a'),candidateManifestSha256:h('b'),oldIndexSha256:h('c'),
 oldEntrySha256:h('d'),modernIndexSha256:h('e'),modernEntrySha256:h('f')};
const shell={oldShellVersion:h('1'),modernShellVersion:h('2'),oldShellWorkerSha256:h('3'),
 modernShellWorkerSha256:h('4'),oldProductionWorkerSha256:h('5'),modernProductionWorkerSha256:h('6')};
const states=[['legacy',19],['pending',10],['malformed',10],['retired',10]];
const common=()=>({schemaVersion:1,status:'bounded-pass',rollbackEligible:false,
 baselineCommit:pins.baselineCommit,baselineManifestSha256:pins.baselineManifestSha256,
 oldIndexSha256:pins.oldIndexSha256,oldEntrySha256:pins.oldEntrySha256,
 modernIndexSha256:pins.modernIndexSha256,modernEntrySha256:pins.modernEntrySha256,syntheticOnly:true,liveDeployment:false});
const row=([mode,checks])=>({mode,checks,syntheticOnly:true,oldWriteObserved:false});
const ordinary=()=>({...common(),reason:'baseline-preserves-tested-wallet-and-recovery-fences',results:states.map(row),ownedBrowsersCleaned:4});
const offline=()=>({...common(),reason:'shell-update-and-rollback-preserve-tested-save',scope:'actual-build-local-shell-workers',
 productionWorkersReproduced:2,oldShellVersion:shell.oldShellVersion,modernShellVersion:shell.modernShellVersion,
 oldShellWorkerSha256:shell.oldShellWorkerSha256,modernShellWorkerSha256:shell.modernShellWorkerSha256,
 offlineAssetRequests:0,trainingWorker:'not-run',results:[row(['offline',53])],ownedBrowsersCleaned:1});
const cleanup='QA_OWNED_CLEANUP PASS attempts=1 mode=graceful-windows-verified exactProfileBefore=0 terminated=0 remaining=0';
const marker=kind=>'BF704_'+(kind==='baseline'?'BASELINE':'OFFLINE')+'_COMPATIBILITY_BOUNDED_PASS ';
function transcript(kind,r=kind==='baseline'?ordinary():offline()){
 let lines=[];
 const cases=kind==='baseline'?states:[['offline',53]];
 for(const [i,[mode,n]] of cases.entries()){
   const id=String(i+(kind==='baseline'?1:5)).padStart(12,'0');
   lines.push('QA_OWNED_BROWSER '+JSON.stringify({port:51000+i,browserPath:'/devtools/browser/00000000-0000-0000-0000-'+id}));
   for(let j=0;j<n;j++)lines.push('CHECK '+mode+' check-'+j);
   lines.push(cleanup);
 }
 return Buffer.from([...lines,marker(kind)+JSON.stringify(r),''].join('\n'));
}
const input=(patch={})=>({pins,shell,baselineRaw:transcript('baseline'),baselineExit:0,
 offlineRaw:transcript('offline'),offlineExit:0,...patch});
test('both measured transcripts are mandatory and sum to bounded 102 checks',()=>{
 const i=input(),p=gate.verifyCombinedRollbackOutputs(i);
 assert.equal(p.status,'BF704_BOUNDED_ROLLBACK_GATE_PASS_NOT_RELEASE_APPROVAL');
 assert.equal(p.checks,102);assert.equal(p.baselineChecks,49);assert.equal(p.offlineChecks,53);
 assert.equal(p.ownedBrowsersCleaned,5);assert.equal(p.candidateManifestSha256,pins.candidateManifestSha256);
 assert.equal(p.baselineOutputSha256,sha(i.baselineRaw));assert.equal(p.offlineOutputSha256,sha(i.offlineRaw));
 assert.equal(p.rollbackEligible,false);assert.equal(p.trainingWorker,'not-run');assert.equal(p.fieldDevice,'not-run');
});
test('refuses missing, failed, swapped, duplicated, stale or overstated offline proof',()=>{
 for(const bad of [{offlineRaw:Buffer.alloc(0)},{offlineExit:2},{offlineRaw:transcript('baseline')},
  {baselineRaw:transcript('offline')},{offlineRaw:Buffer.concat([transcript('offline'),transcript('offline')])},
  ...[{offlineAssetRequests:1},{productionWorkersReproduced:1},{oldShellWorkerSha256:h('0')},
  {modernShellVersion:h('0')},{modernEntrySha256:h('0')},{rollbackEligible:true},{trainingWorker:'pass'},
  {liveDeployment:true},{extra:1}].map(x=>({offlineRaw:transcript('offline',{...offline(),...x})}))]){
   assert.throws(()=>gate.verifyCombinedRollbackOutputs(input(bad)));
 }
 const r=offline();r.results[0].checks=52;
 assert.throws(()=>gate.verifyCombinedRollbackOutputs(input({offlineRaw:transcript('offline',r)})));
});
test('checks every browser lifecycle and actual CHECK line count before accepting summary',()=>{
 const normal=transcript('baseline').toString();
 for(const txt of [normal.replace(cleanup,''),normal.replace('remaining=0','remaining=1'),
  normal.replace('CHECK legacy check-0\n',''),normal.replace('CHECK pending check-0','CHECK legacy check-0'),
  normal.replace('QA_OWNED_BROWSER','UNKNOWN_BROWSER'),normal.replace('000000000002','000000000001'),
  normal+'QA_OWNED_CLEANUP_FAILURE identity identity\n',
  normal+marker('offline')+JSON.stringify(offline())+'\n']){
   assert.throws(()=>gate.verifyCombinedRollbackOutputs(input({baselineRaw:Buffer.from(txt)})));
 }
});
test('does not trust reported shell or reused browser identity across probes',()=>{
 assert.throws(()=>gate.verifyCombinedRollbackOutputs(input({shell:{...shell,modernShellVersion:shell.oldShellVersion}})));
 const other=Buffer.from(transcript('offline').toString().replace('000000000005','000000000001'));
 assert.throws(()=>gate.verifyCombinedRollbackOutputs(input({offlineRaw:other})));
});

const trainingLabels=["pinned modern served","no camera request","synthetic profile and backup loaded","no automatic registration","only pinned external bytes seeded without a commit marker","seeding preserves save","production worker verified and committed complete training cache","worker created full inventory and commit marker","installation does not force claim","installation preserves exact save","pinned modern served","no camera request","actual application controlled while offline","actual document and entry served by worker","complete training cache remains ready offline","offline reopen preserves save","all external training assets verified offline","all seven pinned remote URLs served by worker","production MediaPipe bundle served by worker","blank synthetic frames do not produce a pose","actual offline CPU inference detects synthetic pose","inference preserves exact save","no application asset request reached offline server","remove only synthetic cached model","missing model invalidates readiness","missing model fails closed offline","failed model fetch preserves save","no uncaught exceptions or camera request"];
const trainingPins={version:h('7'),entries:108,bytes:82639910,workerSha256:shell.modernProductionWorkerSha256,seededRemoteEntries:7,
 modelBytes:5777746,modelSha256:'59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a',
 fixtureSha256:'c8afd6a636f47349acb985c24dac5ccce3149519faeb69861477c8f4ecc75b0e'};
const training=()=>({...common(),reason:'production-training-cache-serves-verified-offline-inference',
 scope:'actual-production-training-worker-preseeded-remote-assets',ownedBrowsersCleaned:1,
 results:[row(['training',28])],training:{workerSha256:trainingPins.workerSha256,version:trainingPins.version,entries:108,bytes:82639910,
 seededRemoteEntries:7,liveDownload:'not-run',offlineAssetRequests:0,inference:{hashes:7,modelBytes:5777746,
 negative:[0,0,0],positive:[1,0,1],landmarks:33,delegate:'CPU',
 loader:'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.1.1/wasm/vision_wasm_internal.js',
 binary:'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.1.1/wasm/vision_wasm_internal.wasm'}}});
function trainingTranscript(r=training()){
 const id='QA_OWNED_BROWSER '+JSON.stringify({port:51005,browserPath:'/devtools/browser/00000000-0000-0000-0000-000000000006'});
 return Buffer.from([id,...trainingLabels.map(s=>'CHECK training '+s),cleanup,'BF704_TRAINING_OFFLINE_BOUNDED_PASS '+JSON.stringify(r),''].join('\n'));
}
const full=(patch={})=>({...input(),trainingPins,trainingRaw:trainingTranscript(),trainingExit:0,...patch});
test('all three probes are required for 130-check bounded local qualification',()=>{
 const i=full(),p=gate.verifyFullRollbackOutputs(i);
 assert.equal(p.schemaVersion,2);assert.equal(p.checks,130);assert.equal(p.trainingChecks,28);assert.equal(p.ownedBrowsersCleaned,6);
 assert.equal(p.trainingOutputSha256,sha(i.trainingRaw));assert.equal(p.rollbackEligible,false);
 assert.equal(p.trainingWorkerRollback,'not-run');assert.equal(p.liveDownload,'not-run');
 assert.equal(p.realWorkoutRecognition,'not-run');assert.deepEqual(p.trainingInference.negative,[0,0,0]);
 assert.deepEqual(p.trainingInference.positive,[1,0,1]);
 assert.throws(()=>gate.verifyFullRollbackOutputs(input()));
 assert.throws(()=>gate.verifyFullRollbackOutputs(full({trainingExit:2})));
});
test('rejects stale worker, cache, model, input and claimed live training evidence',()=>{
 for(const patch of [{workerSha256:h('0')},{version:h('0')},{entries:107},{bytes:1},{seededRemoteEntries:6},
  {liveDownload:'pass'},{offlineAssetRequests:1},{extra:true}]){
  const r=training();Object.assign(r.training,patch);
  assert.throws(()=>gate.verifyFullRollbackOutputs(full({trainingRaw:trainingTranscript(r)})));
 }
 for(const patch of [{modelBytes:1},{hashes:6},{negative:[0,1,0]},{positive:[0,0,0]},{positive:[1,1,2]},
  {positive:[1]},{landmarks:32},{delegate:'GPU'},{binary:'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.1.1/wasm/vision_wasm_nosimd_internal.wasm'}]){
  const r=training();Object.assign(r.training.inference,patch);
  assert.throws(()=>gate.verifyFullRollbackOutputs(full({trainingRaw:trainingTranscript(r)})));
 }
 for(const patch of [{modelSha256:h('0')},{fixtureSha256:h('0')},{workerSha256:h('0')}])
  assert.throws(()=>gate.verifyFullRollbackOutputs(full({trainingPins:{...trainingPins,...patch}})));
});
test('training check labels, distinct identity, cleanup and completion are exact',()=>{
 const raw=trainingTranscript().toString();
 for(const txt of [raw.replace('CHECK training blank synthetic frames do not produce a pose','CHECK training duplicate'),
  raw.replace('000000000006','000000000001'),raw.replace(cleanup,''),raw.replace('remaining=0','remaining=1'),
  raw.replace('CHECK training no camera request\n',''),raw+'BF704_ROLLBACK_PROBE_INCOMPLETE training inference\n',
  raw+raw]){
  assert.throws(()=>gate.verifyFullRollbackOutputs(full({trainingRaw:Buffer.from(txt)})));
 }
});

test('combined gate reports bounded V3 failures without exposing unknown messages',()=>{
 for(const code of ['V3_CHILD_FAILED_OR_CLEANUP_UNVERIFIED','V3_PREVIOUS_GATE_INVALID','FOUR_PROBE_TRANSCRIPT_DRIFT'])
  assert.equal(gate.rollbackGateFailureCode(new Error(code)),code);
 for(const e of [new Error('V3_UNREVIEWED_SECRET_VALUE'),new Error('arbitrary child path'),{message:'V3_GATE_INVALID'},null])
  assert.equal(gate.rollbackGateFailureCode(e),'IO_OR_PROBE_ERROR');
});
