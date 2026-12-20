// BF-704: local qualification requires both independently measured rollback probes.
import {createHash} from 'node:crypto';
import path from 'node:path';
import {BoundaryError} from './release-artifact-core.mjs';
import {prepareRollbackPins,verifyRollbackProbeOutput} from './release-rollback-evidence.mjs';
import {offlineManifestForFiles,renderOfflineWorker,OFFLINE_WORKER_FILE} from './offline-worker-build.mjs';
import {MODEL_REQUIREMENT,RUNTIME_FILES} from './offline-pose-pack.mjs';
const sha=b=>createHash('sha256').update(b).digest('hex');
const digest=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const fields=(x,keys)=>x!==null&&typeof x==='object'&&!Array.isArray(x)&&
 Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const need=(ok,code)=>{if(!ok)throw new BoundaryError(code)};
const modeCounts=[['legacy',19],['pending',10],['malformed',10],['retired',10]];
const shellKeys=['oldShellVersion','modernShellVersion','oldShellWorkerSha256','modernShellWorkerSha256',
 'oldProductionWorkerSha256','modernProductionWorkerSha256'];
const marker=kind=>kind==='training'?'BF704_TRAINING_OFFLINE_BOUNDED_PASS ':'BF704_'+(kind==='baseline'?'BASELINE':'OFFLINE')+'_COMPATIBILITY_BOUNDED_PASS ';
// Exact-byte verification precedes worker regeneration; do not infer worker
// identity from the browser's own success marker.
export async function prepareCombinedRollbackPins(options){
 const pins=prepareRollbackPins(options);
 const old=JSON.parse(options.baselineManifestBytes.toString('utf8')).files;
 const modern=JSON.parse(options.candidateManifestBytes.toString('utf8')).files.filter(f=>f.path!=='build-info.json');
 async function derive(directory,files){
  const workers=files.filter(f=>f.path===OFFLINE_WORKER_FILE);
  need(workers.length===1&&path.basename(path.resolve(directory))==='dist','ROLLBACK_WORKER_INPUT_INVALID');
  const root=path.dirname(path.resolve(directory));
  const rows=files.filter(f=>f.path!==OFFLINE_WORKER_FILE);
  const production=Buffer.from(await renderOfflineWorker(root,offlineManifestForFiles(rows,'training')),'utf8');
  need(production.length===workers[0].bytes&&sha(production)===workers[0].sha256,'ROLLBACK_PRODUCTION_WORKER_DRIFT');
  const manifest=offlineManifestForFiles(rows,'shell');
  const worker=Buffer.from(await renderOfflineWorker(root,manifest),'utf8');
  return {version:manifest.version,worker:sha(worker),production:workers[0].sha256};
 }
 const a=await derive(options.baselineDistribution,old),b=await derive(options.currentDistribution,modern);
 const shell={oldShellVersion:a.version,modernShellVersion:b.version,oldShellWorkerSha256:a.worker,
  modernShellWorkerSha256:b.worker,oldProductionWorkerSha256:a.production,modernProductionWorkerSha256:b.production};
 validateShell(shell);
 // Detect any distribution change during regeneration.
 need(JSON.stringify(prepareRollbackPins(options))===JSON.stringify(pins),'ROLLBACK_ARTIFACT_DRIFT');
 return {pins,shell};
}
function validateShell(shell){
 need(fields(shell,shellKeys)&&shellKeys.every(k=>digest(shell[k]))&&
  shell.oldShellVersion!==shell.modernShellVersion&&shell.oldShellWorkerSha256!==shell.modernShellWorkerSha256&&
  shell.oldProductionWorkerSha256!==shell.modernProductionWorkerSha256&&
  shell.oldProductionWorkerSha256!==shell.oldShellWorkerSha256&&shell.modernProductionWorkerSha256!==shell.modernShellWorkerSha256,
  'ROLLBACK_SHELL_PINS_INVALID');
}
function transcript(raw,exit,kind,cases){
 need(exit===0&&Buffer.isBuffer(raw)&&raw.length>0&&raw.length<=1024*1024,'ROLLBACK_PROBE_FAILED');
 let lines;
 try{lines=new TextDecoder('utf-8',{fatal:true}).decode(raw).split(/\r?\n/).filter(Boolean);}
 catch{throw new BoundaryError('ROLLBACK_PROBE_OUTPUT_INVALID')}
 const identities=new Set();let index=0,opened=false,checks=0,report;
 for(const [i,line] of lines.entries()){
  if(line.startsWith('BF704_')){
   need(line.startsWith(marker(kind))&&report===undefined&&i===lines.length-1&&index===cases.length&&!opened,
    'ROLLBACK_PROBE_CONTRADICTION');
   try{report=JSON.parse(line.slice(marker(kind).length));}catch{throw new BoundaryError('ROLLBACK_PROBE_OUTPUT_INVALID')}
  }else if(line.startsWith('QA_OWNED_BROWSER')){
   need(!opened&&index<cases.length&&line.startsWith('QA_OWNED_BROWSER '),'ROLLBACK_BROWSER_LIFECYCLE_INVALID');
   let id;
   try{id=JSON.parse(line.slice('QA_OWNED_BROWSER '.length));}catch{throw new BoundaryError('ROLLBACK_BROWSER_LIFECYCLE_INVALID')}
   need(fields(id,['port','browserPath'])&&Number.isInteger(id.port)&&id.port>0&&id.port<=65535&&
    typeof id.browserPath==='string'&&/^\/devtools\/browser\/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id.browserPath)&&
    !identities.has(id.browserPath.toLowerCase()),'ROLLBACK_BROWSER_LIFECYCLE_INVALID');
   identities.add(id.browserPath.toLowerCase());opened=true;checks=0;
  }else if(line.startsWith('CHECK ')){
   need(opened&&line.startsWith('CHECK '+cases[index][0]+' ')&&line.length>('CHECK '+cases[index][0]+' ').length,
    'ROLLBACK_PROBE_CHECK_INVALID');
   if(cases[index][2])need(line==='CHECK '+cases[index][0]+' '+cases[index][2][checks],'ROLLBACK_PROBE_CHECK_LABEL_INVALID');
   checks++;
  }else if(line.startsWith('QA_OWNED_CLEANUP')){
   const win=/^QA_OWNED_CLEANUP PASS attempts=[1-9]\d* mode=(?:graceful-windows-verified|verified-windows-recovery) exactProfileBefore=\d+ terminated=\d+ remaining=0$/;
   const other=/^QA_OWNED_CLEANUP PASS attempts=[1-9]\d* mode=graceful-or-no-spawn$/;
   need(opened&&checks===cases[index][1]&&(win.test(line)||other.test(line)),'ROLLBACK_BROWSER_CLEANUP_INVALID');
   opened=false;index++;
  }
 }
 need(report&&index===cases.length&&!opened,'ROLLBACK_PROBE_INCOMPLETE');
 return {report,identities};
}
export function verifyCombinedRollbackOutputs({pins,shell,baselineRaw,baselineExit,offlineRaw,offlineExit}){
 validateShell(shell);
 const baseline=transcript(baselineRaw,baselineExit,'baseline',modeCounts);
 const base=verifyRollbackProbeOutput(baselineRaw,baselineExit,pins);
 const offline=transcript(offlineRaw,offlineExit,'offline',[['offline',53]]);
 need([...offline.identities].every(id=>!baseline.identities.has(id)),'ROLLBACK_BROWSER_ID_REUSED');
 const r=offline.report;
 const pinKeys=['baselineCommit','baselineManifestSha256','oldIndexSha256','oldEntrySha256','modernIndexSha256','modernEntrySha256'];
 const reportedShell=shellKeys.slice(0,4);
 const keys=['schemaVersion','status','reason','scope','productionWorkersReproduced',...reportedShell,
  'offlineAssetRequests','trainingWorker','rollbackEligible',...pinKeys,'results','ownedBrowsersCleaned','syntheticOnly','liveDeployment'];
 need(fields(r,keys)&&r.schemaVersion===1&&r.status==='bounded-pass'&&r.reason==='shell-update-and-rollback-preserve-tested-save'&&
  r.scope==='actual-build-local-shell-workers'&&r.productionWorkersReproduced===2&&r.offlineAssetRequests===0&&
  r.trainingWorker==='not-run'&&r.rollbackEligible===false&&r.ownedBrowsersCleaned===1&&r.syntheticOnly===true&&r.liveDeployment===false&&
  pinKeys.every(k=>r[k]===pins[k])&&reportedShell.every(k=>r[k]===shell[k])&&Array.isArray(r.results)&&r.results.length===1,
  'ROLLBACK_OFFLINE_RECEIPT_INVALID');
 const s=r.results[0];
 need(fields(s,['mode','checks','syntheticOnly','oldWriteObserved'])&&s.mode==='offline'&&s.checks===53&&
  s.syntheticOnly===true&&s.oldWriteObserved===false,'ROLLBACK_OFFLINE_STATE_INVALID');
 return {schemaVersion:1,status:'BF704_BOUNDED_ROLLBACK_GATE_PASS_NOT_RELEASE_APPROVAL',...pins,...shell,
  checks:base.checks+s.checks,baselineChecks:base.checks,offlineChecks:s.checks,ownedBrowsersCleaned:5,
  baselineOutputSha256:sha(baselineRaw),offlineOutputSha256:sha(offlineRaw),productionWorkersReproduced:2,
  serviceWorker:'bounded-local-shell',trainingWorker:'not-run',indexedDBMigration:'not-run',
  transactionalCutover:'not-run',fieldDevice:'not-run',syntheticOnly:true,rollbackEligible:false,liveDeployment:false};
}

// Training coverage is distinct from shell rollback coverage. A successful
// inference does not establish a safe production training-worker rollback.
const trainingLabels=Object.freeze([
 "pinned modern served",
 "no camera request",
 "synthetic profile and backup loaded",
 "no automatic registration",
 "only pinned pose bytes seeded without a commit marker",
 "seeding preserves save",
 "production worker verified and committed complete training cache",
 "worker created full inventory and commit marker",
 "installation does not force claim",
 "installation preserves exact save",
 "pinned modern served",
 "no camera request",
 "actual application controlled while offline",
 "actual document and entry served by worker",
 "complete training cache remains ready offline",
 "offline reopen preserves save",
 "all external training assets verified offline",
 "all seven pinned pose assets served by worker",
 "production MediaPipe bundle served by worker",
 "blank synthetic frames do not produce a pose",
 "actual offline CPU inference detects synthetic pose",
 "inference preserves exact save",
 "no application asset request reached offline server",
 "remove only synthetic cached model",
 "missing model invalidates readiness",
 "missing model fails closed offline",
 "failed model fetch preserves save",
 "no uncaught exceptions or camera request"
]);
// BF-603: the SDK runtime is same-origin and pinned by frozen digests.
const runtimeBase='/mediapipe/';
const runtimePairs=RUNTIME_FILES.filter(p=>p.path.startsWith('wasm/')&&p.path.endsWith('.js')).map(p=>({
 loader:runtimeBase+p.path.slice('wasm/'.length),binary:runtimeBase+p.path.slice('wasm/'.length,-3)+'.wasm'
})).filter(p=>RUNTIME_FILES.some(f=>runtimeBase+f.path.slice('wasm/'.length)===p.binary));
const fixtureSha256='c8afd6a636f47349acb985c24dac5ccce3149519faeb69861477c8f4ecc75b0e';
function validateTrainingPins(p,shell){
 const keys=['version','entries','bytes','workerSha256','seededPoseEntries','seededRemoteEntries','modelBytes','modelSha256','fixtureSha256'];
 need(fields(p,keys)&&digest(p.version)&&p.workerSha256===shell.modernProductionWorkerSha256&&
  Number.isSafeInteger(p.entries)&&p.entries>=10&&p.entries<=256&&Number.isSafeInteger(p.bytes)&&p.bytes>=MODEL_REQUIREMENT.bytes&&p.bytes<=128*1024*1024&&
  p.seededPoseEntries===7&&p.seededRemoteEntries===1&&p.modelBytes===MODEL_REQUIREMENT.bytes&&p.modelSha256===MODEL_REQUIREMENT.sha256&&p.fixtureSha256===fixtureSha256,
  'ROLLBACK_TRAINING_PINS_INVALID');
}
export async function prepareFullRollbackPins(options){
 const proof=await prepareCombinedRollbackPins(options);
 const rows=JSON.parse(options.candidateManifestBytes.toString('utf8')).files.filter(f=>f.path!=='build-info.json'&&f.path!==OFFLINE_WORKER_FILE);
 const manifest=offlineManifestForFiles(rows,'training');
 const trainingPins={version:manifest.version,entries:manifest.entries.length,bytes:manifest.entries.reduce((n,f)=>n+f.bytes,0),
  workerSha256:proof.shell.modernProductionWorkerSha256,
  seededPoseEntries:manifest.entries.filter(f=>f.key.startsWith('/mediapipe/')||f.key.startsWith('https://')).length,
  seededRemoteEntries:manifest.entries.filter(f=>f.key.startsWith('https://')).length,
  modelBytes:MODEL_REQUIREMENT.bytes,modelSha256:MODEL_REQUIREMENT.sha256,fixtureSha256};
 validateTrainingPins(trainingPins,proof.shell);
 return {...proof,trainingPins};
}
export function verifyFullRollbackOutputs(input){
 const {pins,shell,trainingPins,baselineRaw,baselineExit,offlineRaw,offlineExit,trainingRaw,trainingExit}=input;
 const base=verifyCombinedRollbackOutputs(input);
 validateTrainingPins(trainingPins,shell);
 const baseline=transcript(baselineRaw,baselineExit,'baseline',modeCounts);
 const offline=transcript(offlineRaw,offlineExit,'offline',[['offline',53]]);
 const training=transcript(trainingRaw,trainingExit,'training',[['training',trainingLabels.length,trainingLabels]]);
 need([...training.identities].every(id=>!baseline.identities.has(id)&&!offline.identities.has(id)),'ROLLBACK_BROWSER_ID_REUSED');
 const r=training.report;
 const pinKeys=['baselineCommit','baselineManifestSha256','oldIndexSha256','oldEntrySha256','modernIndexSha256','modernEntrySha256'];
 need(fields(r,['schemaVersion','status','scope','training','reason','rollbackEligible',...pinKeys,'results','ownedBrowsersCleaned','syntheticOnly','liveDeployment'])&&
  r.schemaVersion===1&&r.status==='bounded-pass'&&r.scope==='actual-production-training-worker-preseeded-remote-assets'&&
  r.reason==='production-training-cache-serves-verified-offline-inference'&&r.rollbackEligible===false&&
  pinKeys.every(k=>r[k]===pins[k])&&r.ownedBrowsersCleaned===1&&r.syntheticOnly===true&&r.liveDeployment===false&&
  Array.isArray(r.results)&&r.results.length===1,'ROLLBACK_TRAINING_RECEIPT_INVALID');
 const s=r.results[0],t=r.training;
 need(fields(s,['mode','checks','syntheticOnly','oldWriteObserved'])&&s.mode==='training'&&s.checks===trainingLabels.length&&
  s.syntheticOnly===true&&s.oldWriteObserved===false,'ROLLBACK_TRAINING_STATE_INVALID');
 need(fields(t,['workerSha256','version','entries','bytes','seededPoseEntries','seededRemoteEntries','liveDownload','inference','offlineAssetRequests'])&&
  ['workerSha256','version','entries','bytes','seededPoseEntries','seededRemoteEntries'].every(k=>t[k]===trainingPins[k])&&
  t.liveDownload==='not-run'&&t.offlineAssetRequests===0,'ROLLBACK_TRAINING_CACHE_INVALID');
 const i=t.inference;
 const frames=x=>Array.isArray(x)&&x.length===3&&x.every(n=>n===0||n===1);
 need(fields(i,['hashes','modelBytes','negative','positive','landmarks','delegate','loader','binary'])&&
  i.hashes===trainingPins.seededPoseEntries&&i.modelBytes===trainingPins.modelBytes&&i.landmarks===33&&i.delegate==='CPU'&&
  frames(i.negative)&&i.negative.every(n=>n===0)&&frames(i.positive)&&i.positive.includes(1)&&
  runtimePairs.some(p=>i.loader===p.loader&&i.binary===p.binary),'ROLLBACK_TRAINING_INFERENCE_INVALID');
 return {...base,schemaVersion:2,status:'BF704_BOUNDED_ROLLBACK_AND_TRAINING_GATE_PASS_NOT_RELEASE_APPROVAL',
  checks:base.checks+s.checks,trainingChecks:s.checks,ownedBrowsersCleaned:6,trainingOutputSha256:sha(trainingRaw),
  trainingWorker:'bounded-production-preseeded-remote-assets',trainingPins:{...trainingPins},
  trainingInference:{delegate:'CPU',landmarks:33,negative:[...i.negative],positive:[...i.positive],loader:i.loader,binary:i.binary},
  trainingWorkerRollback:'not-run',liveDownload:'not-run',realWorkoutRecognition:'not-run'};
}

// Preserve only the published V3/four-probe diagnostic vocabulary.
// Never print arbitrary child errors, stack traces, paths, or fixture values.
const knownProbeFailures=new Set([
 'FOUR_PROBE_BROWSER_COUNT',
 'FOUR_PROBE_BROWSER_ID_INVALID',
 'FOUR_PROBE_BROWSER_REUSED',
 'FOUR_PROBE_TRANSCRIPT_DRIFT',
 'V3_ARTIFACT_DRIFT',
 'V3_ARTIFACT_VERIFIER_REQUIRED',
 'V3_BASELINE_DRIFT',
 'V3_BASELINE_PATH',
 'V3_CHILD_FAILED',
 'V3_CHILD_FAILED_OR_CLEANUP_UNVERIFIED',
 'V3_COMBINED_ARTIFACT_MISMATCH',
 'V3_CONTRADICTORY_EVIDENCE',
 'V3_GATE_INVALID',
 'V3_LIFECYCLE_INVALID',
 'V3_OUTPUT_ENCODING',
 'V3_OUTPUT_INCOMPLETE',
 'V3_OUTPUT_SIZE',
 'V3_PINS_INVALID',
 'V3_PREVIEW_BOUNDARY',
 'V3_PREVIEW_DRIFT',
 'V3_PREVIOUS_GATE_INVALID',
 'V3_PROBE_SOURCE_DRIFT',
 'V3_RECEIPT_INVALID',
 'V3_SOURCE_BOUNDARY',
 'V3_STAGE_EVIDENCE_INVALID',
 'V3_STANDARD_EVIDENCE_INVALID',
 'V3_WRONG_WORKTREE'
]);
export function rollbackGateFailureCode(error){
 if(error instanceof BoundaryError)return error.code;
 return error instanceof Error&&knownProbeFailures.has(error.message)?error.message:'IO_OR_PROBE_ERROR';
}
