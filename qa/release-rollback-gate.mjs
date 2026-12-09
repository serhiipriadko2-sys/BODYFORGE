// BF-704 local-only gate: rollback, shell transitions and bounded CPU inference.
// Run from a disposable candidate worktree with its verified dist and dependencies.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {spawn} from 'node:child_process';
import {isDeepStrictEqual} from 'node:util';
import {BoundaryError} from './release-artifact-core.mjs';
import {prepareFullRollbackPins,verifyFullRollbackOutputs,rollbackGateFailureCode} from './release-rollback-gate-core.mjs';
import {runV3CutoverGate} from './release-v3-gate.mjs';
import {verifyFourProbeTranscripts} from './release-four-probe-evidence.mjs';
import {MODEL_DIR,readVerifiedModel} from './offline-pose-model.mjs';
import {verifyInstalledRuntime} from './offline-pose-pack.mjs';
const sha=b=>createHash('sha256').update(b).digest('hex');
const need=(ok,code)=>{if(!ok)throw new BoundaryError(code)};
const baselineCommit='6dd8a5f347b47b27447e3a9a257e3e65528a57bb';
const baselineManifestSha256='7f240fa6202857b492a5aa2e531c99c21c6504c1c3600b20b345c22d38a28b74';
const probeRevision='2f022440ed009a98b091455ec2967832e51f5867';
// Canonical source text: tolerate Git's ordinary CRLF checkout conversion,
// but never substitute an unreviewed script or browser cleanup implementation.
const sourcePins={
 'qa/historical-rollback-compatibility-e2e.mjs':'5b2c8603b5ea4404fcbc39aa24783957b788693c66122053dbf2ee7b153cbb35',
 'qa/owned-chrome.mjs':'7d6ce803a2062377c78e01de1219b1b51f8f68ae65ce7c56096b2d8a948f57c5',
 'qa/offline-worker-build.mjs':'15b220dbad78138b9af6e9ec25de369354cc24ed03ec7f4988c01ef60458e874',
 'qa/offline-pose-pack.mjs':'97e55fd2be790c2d25ad027d49f4f4bc3edec9f5a9f3c32358f18227fe0f7985',
 'qa/offline-pose-model.mjs':'42bc9851e681d4b561e25cc3cd85d7e15e62e058cdbaf93ebc5c2d4411cb23a1'
};
const samePath=(a,b)=>process.platform==='win32'?path.resolve(a).toLowerCase()===path.resolve(b).toLowerCase():path.resolve(a)===path.resolve(b);
function exactDirectory(p){
 const full=path.resolve(p),st=fs.lstatSync(full);
 need(st.isDirectory()&&!st.isSymbolicLink()&&samePath(fs.realpathSync.native(full),full),'ROLLBACK_DIRECTORY_BOUNDARY');
 return full;
}
function exists(p){try{fs.lstatSync(p);return true;}catch(e){if(e.code==='ENOENT')return false;throw e;}}
function exactRead(p,allowEmpty=false){
 const full=path.resolve(p),before=fs.lstatSync(full,{bigint:true});
 const identity=s=>[s.dev,s.ino,s.mode,s.nlink,s.size,s.mtimeNs,s.ctimeNs].map(String).join(':');
 need(before.isFile()&&!before.isSymbolicLink()&&before.nlink===1n&&(allowEmpty?before.size>=0n:before.size>0n)&&before.size<=1048576n&&
  samePath(fs.realpathSync.native(full),full),'ROLLBACK_PINNED_FILE_INVALID');
 const fd=fs.openSync(full,fs.constants.O_RDONLY|(process.platform==='win32'?0:(fs.constants.O_NOFOLLOW??0)));
 try{
  need(identity(fs.fstatSync(fd,{bigint:true}))===identity(before),'ROLLBACK_PINNED_FILE_CHANGED');
  const bytes=Buffer.alloc(Number(before.size));let pos=0;
  while(pos<bytes.length){const n=fs.readSync(fd,bytes,pos,bytes.length-pos,null);need(n>0,'ROLLBACK_PINNED_FILE_CHANGED');pos+=n;}
  need(fs.readSync(fd,Buffer.alloc(1),0,1,null)===0&&identity(fs.fstatSync(fd,{bigint:true}))===identity(before)&&
   identity(fs.lstatSync(full,{bigint:true}))===identity(before),'ROLLBACK_PINNED_FILE_CHANGED');
  return bytes;
 }finally{fs.closeSync(fd);}
}
function sourceCheck(root){
 for(const [rel,pin] of Object.entries(sourcePins)){
  const data=exactRead(path.join(root,rel));
  const canonical=Buffer.from(new TextDecoder('utf-8',{fatal:true}).decode(data).replaceAll('\r\n','\n'),'utf8');
  need(sha(canonical)===pin,'ROLLBACK_PROBE_SOURCE_DRIFT');
 }
}
function overlap(a,b){
 const within=(x,y)=>{const r=path.relative(x,y);return r===''||(!path.isAbsolute(r)&&r!=='..'&&!r.startsWith('..'+path.sep));};
 return within(a,b)||within(b,a);
}
async function runProbe(root,mode,env){
 console.log('BF704_GATE_MODE_START',mode);
 const chunks=[];let total=0,overflow=false;
 const child=spawn(process.execPath,['qa/historical-rollback-compatibility-e2e.mjs',mode],
  {cwd:root,env,stdio:['ignore','pipe','pipe'],windowsHide:true});
 const receive=data=>{total+=data.length;if(total<=1048576)chunks.push(data);else overflow=true;};
 child.stdout.on('data',receive);child.stderr.on('data',receive);
 const result=await new Promise((resolve,reject)=>{
  child.once('error',reject);child.once('close',(code,signal)=>resolve({code,signal}));
 });
 const raw=Buffer.concat(chunks);
 console.log('BF704_GATE_MODE_EXIT',mode,result.code??'signal');
 if(result.code!==0||result.signal||overflow){
  for(const l of raw.toString('utf8').split(/\r?\n/)){
   if(/^BF704_ROLLBACK_PROBE_INCOMPLETE [a-z-]+ [a-z-]+$/.test(l)||/^QA_OWNED_CLEANUP_FAILURE [a-z-]+ [a-z-]+$/.test(l))console.error(l);
  }
  throw new BoundaryError('ROLLBACK_CHILD_FAILED');
 }
 return {raw,code:result.code};
}
async function main(){
 const args=process.argv.slice(2);
 need(args.length===6&&args[0]==='--check'&&/^[a-f0-9]{64}$/.test(args[2])&&
  /^[a-z0-9][a-z0-9_-]{0,79}$/.test(args[5]),'USAGE_NODE_QA_RELEASE_ROLLBACK_GATE_CHECK_STAGE_SHA256_BASELINE_ROOT_TRAINING_FIXTURE_ROOT_RUN_ID');
 const [,stageArg,candidateManifestSha256,baselineArg,fixtureArg,runId]=args;
 const root=exactDirectory(fileURLToPath(new URL('../',import.meta.url)));
 need(samePath(root,process.cwd()),'ROLLBACK_WRONG_WORKTREE');
 const candidateStage=exactDirectory(stageArg),baselineRoot=exactDirectory(baselineArg),fixtureRoot=exactDirectory(fixtureArg);
 const currentDistribution=exactDirectory(path.join(root,'dist'));
 const baselineDistribution=exactDirectory(path.join(baselineRoot,'dist'));
 need(!samePath(root,baselineRoot),'ROLLBACK_SAME_SOURCE');
 const outParent=exactDirectory(path.join(root,'.bodyforge-qa')),out=path.join(outParent,runId);
 need(!exists(out)&&![candidateStage,currentDistribution,baselineRoot,fixtureRoot].some(p=>overlap(p,out)),'ROLLBACK_OUTPUT_BOUNDARY');
 const prepare=async()=>{
  sourceCheck(root);
  const proof=await prepareFullRollbackPins({policy:JSON.parse(exactRead(path.join(root,'qa/public-artifact-allowlist.json'))),
   candidateStage,currentDistribution,candidateManifestBytes:exactRead(path.join(candidateStage,'release-manifest.json')),candidateManifestSha256,
   baselineDistribution,baselineManifestBytes:exactRead(path.join(baselineRoot,'.bodyforge-qa/bf704-rehearsal/release-manifest.json')),
   baselineManifestSha256,baselineCommit});
  const image=exactRead(path.join(fixtureRoot,'.bodyforge-qa/bf703-repro-20261127-r2/mobile/screenshots/bf-qa-mobile-forge.png'));
  need(image.length===195637&&sha(image)===proof.trainingPins.fixtureSha256,'ROLLBACK_TRAINING_FIXTURE_DRIFT');
  const model=await readVerifiedModel(path.join(fixtureRoot,MODEL_DIR));
  need(model.length===proof.trainingPins.modelBytes&&sha(model)===proof.trainingPins.modelSha256,'ROLLBACK_TRAINING_MODEL_DRIFT');
  await verifyInstalledRuntime(path.join(root,'node_modules/@mediapipe/tasks-vision'));
  return proof;
 };
 const proof=await prepare();
 console.log('BF704_GATE_PREVERIFY_PASS');
 const env={...process.env,BODYFORGE_QA_BASELINE_ROOT:baselineRoot,BODYFORGE_QA_TRAINING_FIXTURE_ROOT:fixtureRoot,
  BODYFORGE_QA_EXPECT_INDEX_SHA256:proof.pins.modernIndexSha256,BODYFORGE_QA_EXPECT_ENTRY_SHA256:proof.pins.modernEntrySha256};
 delete env.BODYFORGE_QA_ARTIFACT_DIR;
 const baseline=await runProbe(root,'--baseline-probe',env);
 need(isDeepStrictEqual(await prepare(),proof),'ROLLBACK_ARTIFACT_DRIFT');
 const offline=await runProbe(root,'--offline-probe',env);
 need(isDeepStrictEqual(await prepare(),proof),'ROLLBACK_ARTIFACT_DRIFT');
 const training=await runProbe(root,'--training-probe',env);
 need(isDeepStrictEqual(await prepare(),proof),'ROLLBACK_ARTIFACT_DRIFT');
 const combined=verifyFullRollbackOutputs({...proof,baselineRaw:baseline.raw,baselineExit:baseline.code,offlineRaw:offline.raw,offlineExit:offline.code,trainingRaw:training.raw,trainingExit:training.code});
 const previous={...combined,probeRevision,probeSourcePins:sourcePins,artifactPrecheck:true,artifactBetweenCheck:true,artifactPostcheck:true};
 console.log('BF704_GATE_MODE_START','v3');
 const v3=await runV3CutoverGate({baselineRoot,prepare:async()=>{
  const observed=await prepare();
  need(isDeepStrictEqual(observed,proof),'ROLLBACK_ARTIFACT_DRIFT');
  return observed;
 }});
 const receipt=verifyFourProbeTranscripts({previous,v3:v3.receipt,baselineRaw:baseline.raw,offlineRaw:offline.raw,
  trainingRaw:training.raw,v3Stdout:v3.stdout,v3Stderr:v3.stderr});
 console.log('BF704_GATE_MODE_EXIT','v3',0);
 const json=Buffer.from(JSON.stringify(receipt,null,2)+'\n');
 fs.mkdirSync(out);exactDirectory(out);
 const files=[['baseline-probe.txt',baseline.raw],['offline-probe.txt',offline.raw],['training-probe.txt',training.raw],['v3-probe.stdout.txt',v3.stdout],['v3-probe.stderr.txt',v3.stderr],['rollback-gate-receipt.json',json]];
 for(const [name,bytes] of files){const f=path.join(out,name);fs.writeFileSync(f,bytes,{flag:'wx'});need(exactRead(f,name==='v3-probe.stderr.txt').equals(bytes),'ROLLBACK_RECEIPT_READBACK_FAILED');}
 need(isDeepStrictEqual(fs.readdirSync(out).sort(),files.map(([n])=>n).sort()),'ROLLBACK_RECEIPT_DIRECTORY_DRIFT');
 console.log('BF704_GATE_PASS',JSON.stringify({status:receipt.status,checks:receipt.checks,ownedBrowsersCleaned:receipt.ownedBrowsersCleaned,
  rollbackEligible:false,receiptBytes:json.length,receiptSha256:sha(json),baselineBytes:baseline.raw.length,
  offlineBytes:offline.raw.length,trainingBytes:training.raw.length,baselineSha256:sha(baseline.raw),offlineSha256:sha(offline.raw),trainingSha256:sha(training.raw),v3StdoutBytes:v3.stdout.length,v3StderrBytes:v3.stderr.length,
  v3StdoutSha256:sha(v3.stdout),v3StderrSha256:sha(v3.stderr),distinctOwnedBrowsers:receipt.distinctOwnedBrowsers}));
}
main().catch(error=>{console.error('BODYFORGE_ROLLBACK_GATE_FAIL',rollbackGateFailureCode(error));process.exitCode=12;});
