// BF-704: strict V3 supplement to the existing release rollback gate.
// Verifies local diagnostic transcripts, not signatures or deployment authority.
import {createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {createBrowserEvidence} from './release-gate-diagnostics.mjs';
import {BASELINE_COMMIT,BASELINE_MANIFEST_SHA256} from './cutover-rollback-baseline.mjs';

const sha=b=>createHash('sha256').update(b).digest('hex');
const digest=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const fields=(x,keys)=>x!==null&&typeof x==='object'&&!Array.isArray(x)&&
 Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const need=(ok,code)=>{if(!ok)throw Error(code)};
const marker='BF704_V3_BASELINE_BOUNDED_PASS';
const ordinary='BODYFORGE_SAME_ORIGIN_CUTOVER_PASS';
const stages=[['staged',10],['interrupted',10],['active',9],['paid',9],['baseline-purchase-return',13],['missing-target',9]];
const pinKeys=['baselineCommit','baselineManifestSha256','candidateManifestSha256','oldIndexSha256','oldEntrySha256','modernIndexSha256','modernEntrySha256'];
const stageKeys=['label','assertions'];
export const V3_PROBE_SOURCE_PINS=Object.freeze({
 'qa/legacy-cutover-e2e.mjs':'c8d4c0814401a9ecc828082cc6cfc289a8331416cb66e8f1ebd7c019286c6cdf',
 'qa/cutover-rollback-baseline.mjs':'1ac49d432ac1af8319cd0d1fbe35b5078c8f70698a8c288abbcdde04e8a9d16a'
});

export function validateV3Pins(pins){
 need(fields(pins,pinKeys)&&pins.baselineCommit===BASELINE_COMMIT&&
 pins.baselineManifestSha256===BASELINE_MANIFEST_SHA256&&
 pins.oldIndexSha256==='89c8f4d42eba041cefed76e62393390d06bd23a93ee81f30cfaabf99a7bfd2b5'&&
 pins.oldEntrySha256==='cf931b5c7f20a3b1f8dfe3d0318cc2e2b08720bb1f2490da95fd43e558a1c394'&&
 pinKeys.slice(1).every(k=>digest(pins[k]))&&pins.oldIndexSha256!==pins.modernIndexSha256&&
 pins.oldEntrySha256!==pins.modernEntrySha256&&pins.candidateManifestSha256!==pins.baselineManifestSha256,'V3_PINS_INVALID');
}
function decode(raw){
 need(Buffer.isBuffer(raw)&&raw.length<=1048576,'V3_OUTPUT_SIZE');
 try{return new TextDecoder('utf-8',{fatal:true}).decode(raw)}catch{throw Error('V3_OUTPUT_ENCODING')}
}
export function verifyV3CutoverOutput({stdout,stderr,exit,pins}){
 validateV3Pins(pins);
 need(exit===0,'V3_CHILD_FAILED');
 const out=decode(stdout),err=decode(stderr);
 need(out.length>0&&out.endsWith('\n')&&(err.length===0||err.endsWith('\n')),'V3_OUTPUT_INCOMPLETE');
 const parser=createBrowserEvidence('same-origin-cutover',{indexSha256:pins.modernIndexSha256,entrySha256:pins.modernEntrySha256});
 for(const [text,channel] of [[out,'stdout'],[err,'stderr']]){
  const stream=parser.stream(channel);stream.push(text);stream.end();
 }
 const observed=parser.snapshot();
 need(observed.pass===true&&observed.launched===1&&observed.cleaned===1&&observed.reports===1&&observed.checks===407,'V3_STANDARD_EVIDENCE_INVALID');
 const lines=out.split(/\r?\n/),errors=err.split(/\r?\n/);
 const significant=['QA_OWNED_BROWSER','QA_OWNED_CLEANUP',marker,ordinary,'CUTOVER_OWNED_SERVERS_CLOSED'];
 const forbidden=/^(?:BODYFORGE_SAME_ORIGIN_CUTOVER_FAIL|CUTOVER_SERVER_CLEANUP_FAIL|QA_OWNED_CLEANUP_FAILURE|QA_OWNED_CLEANUP FAIL|BF704_V3_BASELINE_BOUNDED_FAIL)(?:\s|$)/;
 need(![...lines,...errors].some(l=>forbidden.test(l))&&!errors.some(l=>significant.some(k=>l.startsWith(k))),'V3_CONTRADICTORY_EVIDENCE');
 const order=lines.filter(l=>significant.some(k=>l.startsWith(k)));
 need(order.length===5&&order[0].startsWith('QA_OWNED_BROWSER ')&&order[1].startsWith(marker+' ')&&
 order[2].startsWith(ordinary+' ')&&order[3].startsWith('QA_OWNED_CLEANUP PASS ')&&order[4]==='CUTOVER_OWNED_SERVERS_CLOSED=3','V3_LIFECYCLE_INVALID');
 let r;
 try{r=JSON.parse(order[1].slice(marker.length+1))}catch{throw Error('V3_RECEIPT_INVALID')}
 const keys=['schemaVersion','status','scope','baselineCommit','baselineManifestSha256','baselineFiles','baselineBytes','baselineEntrySha256','currentEntrySha256','currentIndexSha256','stages','rollbackEligible','syntheticOnly','liveDeployment'];
 need(fields(r,keys)&&r.schemaVersion===1&&r.status==='bounded-pass'&&r.scope==='compiled-cross-version-v3'&&
 r.baselineCommit===pins.baselineCommit&&r.baselineManifestSha256===pins.baselineManifestSha256&&
 r.baselineFiles===102&&r.baselineBytes===36247293&&r.baselineEntrySha256===pins.oldEntrySha256&&
 r.currentEntrySha256===pins.modernEntrySha256&&r.currentIndexSha256===pins.modernIndexSha256&&
 r.rollbackEligible===false&&r.syntheticOnly===true&&r.liveDeployment===false,'V3_RECEIPT_INVALID');
 need(Array.isArray(r.stages)&&r.stages.length===stages.length&&r.stages.every((s,i)=>fields(s,stageKeys)&&
 s.label===stages[i][0]&&s.assertions===stages[i][1]),'V3_STAGE_EVIDENCE_INVALID');
 return {schemaVersion:1,status:'BF704_V3_BOUNDED_GATE_PASS_NOT_RELEASE_APPROVAL',...pins,
  baselineFiles:r.baselineFiles,baselineBytes:r.baselineBytes,checks:observed.checks,
  namedStageChecks:stages.reduce((n,[,c])=>n+c,0),stages:r.stages.map(s=>({...s})),
  stdoutSha256:sha(stdout),stderrSha256:sha(stderr),ownedBrowsersCleaned:1,ownedCutoverServersClosed:3,
  indexedDBMigration:'bounded-compiled-cross-version',transactionalCutover:'bounded-compiled-cross-version',
  powerLoss:'not-run',fieldDevice:'not-run',rollbackEligible:false,syntheticOnly:true,liveDeployment:false};
}

// Use after the three-probe gate and this live V3 gate have returned. Receipt
// consistency is not authentication; the enclosing runner owns the live calls.
export function combineV3Qualification(previous,v3){
 const keys=pinKeys;
 const a=Object.fromEntries(keys.map(k=>[k,previous?.[k]]));
 const b=Object.fromEntries(keys.map(k=>[k,v3?.[k]]));
 validateV3Pins(a);validateV3Pins(b);
 need(isDeepStrictEqual(a,b),'V3_COMBINED_ARTIFACT_MISMATCH');
 need(previous.schemaVersion===2&&previous.status==='BF704_BOUNDED_ROLLBACK_AND_TRAINING_GATE_PASS_NOT_RELEASE_APPROVAL'&&
 previous.checks===130&&previous.baselineChecks===49&&previous.offlineChecks===53&&previous.trainingChecks===28&&
 previous.ownedBrowsersCleaned===6&&previous.productionWorkersReproduced===2&&
 previous.indexedDBMigration==='not-run'&&previous.transactionalCutover==='not-run'&&
 previous.serviceWorker==='bounded-local-shell'&&previous.trainingWorker==='bounded-production-preseeded-remote-assets'&&
 previous.fieldDevice==='not-run'&&previous.rollbackEligible===false&&previous.syntheticOnly===true&&previous.liveDeployment===false&&
 previous.artifactPrecheck===true&&previous.artifactBetweenCheck===true&&previous.artifactPostcheck===true&&
 previous.probeRevision==='2f022440ed009a98b091455ec2967832e51f5867'&&
 previous.probeSourcePins?.['qa/historical-rollback-compatibility-e2e.mjs']==='5b2c8603b5ea4404fcbc39aa24783957b788693c66122053dbf2ee7b153cbb35'&&
 previous.trainingWorkerRollback==='not-run'&&previous.liveDownload==='not-run'&&previous.realWorkoutRecognition==='not-run'&&
 ['baselineOutputSha256','offlineOutputSha256','trainingOutputSha256'].every(k=>digest(previous[k])),'V3_PREVIOUS_GATE_INVALID');
 need(v3.schemaVersion===1&&v3.status==='BF704_V3_BOUNDED_GATE_PASS_NOT_RELEASE_APPROVAL'&&v3.checks===407&&v3.namedStageChecks===60&&
 v3.baselineFiles===102&&v3.baselineBytes===36247293&&v3.ownedBrowsersCleaned===1&&v3.ownedCutoverServersClosed===3&&
 v3.artifactPrecheck===true&&v3.artifactPostcheck===true&&v3.previewClosed===true&&
 isDeepStrictEqual(v3.probeSourcePins,V3_PROBE_SOURCE_PINS)&&
 v3.rollbackEligible===false&&v3.syntheticOnly===true&&v3.liveDeployment===false&&v3.fieldDevice==='not-run'&&v3.powerLoss==='not-run'&&
 v3.indexedDBMigration==='bounded-compiled-cross-version'&&v3.transactionalCutover==='bounded-compiled-cross-version'&&
 digest(v3.stdoutSha256)&&digest(v3.stderrSha256)&&Array.isArray(v3.stages)&&v3.stages.length===stages.length&&
 v3.stages.every((s,i)=>fields(s,stageKeys)&&s.label===stages[i][0]&&s.assertions===stages[i][1]),'V3_GATE_INVALID');
 return {...previous,schemaVersion:3,status:'BF704_FOUR_PROBE_BOUNDED_GATE_PASS_NOT_RELEASE_APPROVAL',
  checks:previous.checks+v3.checks,v3Checks:v3.checks,v3NamedStageChecks:v3.namedStageChecks,
  v3StdoutSha256:v3.stdoutSha256,v3StderrSha256:v3.stderrSha256,v3Stages:v3.stages.map(s=>({...s})),
 v3ProbeSourcePins:{...v3.probeSourcePins},v3ArtifactPrecheck:true,v3ArtifactPostcheck:true,v3PreviewClosed:true,
  ownedBrowsersCleaned:7,ownedV3CutoverServersClosed:3,
  indexedDBMigration:v3.indexedDBMigration,transactionalCutover:v3.transactionalCutover,powerLoss:'not-run',
  rollbackEligible:false,syntheticOnly:true,fieldDevice:'not-run',liveDeployment:false};
}
