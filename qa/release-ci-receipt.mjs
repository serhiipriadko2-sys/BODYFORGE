// BF-704: bind a successful release-gates invocation to its own Actions attempt.
// No uploads, authentication claim, deployment, or use of historical CI receipts.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {isDeepStrictEqual as equal} from 'node:util';
import {BoundaryError,verifyPinnedDistribution,stageSameRunRelease,verifySameRunStagedRelease} from './release-artifact-core.mjs';
import {canReplayOfflineStartup} from './release-gate-diagnostics.mjs';

export const SOURCE_PATHS=Object.freeze(['index.html','package.json','package-lock.json','tsconfig.json',
 'tsconfig.app.json','tsconfig.node.json','vite.config.ts','public','qa','src',
 'android/src','android/tests','android/build-field.ps1','android/pack_web_apk.py','android/README.md']);
export const REQUIRED_CHECKS=Object.freeze([
 'artifact','artifact-unit','athlete-glb','bundle','compiled-initial-protection-ui','compiled-isolated-pilot',
 'compiled-pending-recovery-ui','compiled-recovered-ui','compiled-same-origin-cutover','field-metrics-unit',
 'motion-controls-unit','native-policy','native-policy-unit','offline-model-unit','offline-runtime-pins',
 'offline-runtime-unit','offline-worker-artifact','offline-worker-build-unit','offline-worker-shell-browser',
 'owned-browser-recovery','owned-browser-unit','pinned-checkout','pinned-checkout-read-back','pinned-checkout-unit','pose-egress-browser','pose-egress-unit','preview','privacy',
 'private-path-fixtures','pwa-install','read-back','recovered-ui-shell-unit','resilience-fixture-unit',
 'resource-unit','review-asset-unit','source-avatar-lifecycle','source-dedup-recovery','source-dev-cleanup','source-dev-preflight',
 'source-initial-protection','source-journal','source-journal-gate','source-legacy-revision-publication','source-legacy-transfer',
 'source-multitab','source-profile-transaction-candidate','source-protected-controller','source-protected-writer',
 'source-recovered-activation','source-recovery-anchor','source-reserved-finalization','source-reserved-recovery-stage',
 'source-resilience','source-writer-version-fence','synthetic-avatar-observers','synthetic-backup-help',
 'synthetic-camera-frame-zoom','synthetic-camera-lifecycle','synthetic-exercise-catalog','synthetic-exercise-motion',
 'synthetic-finish-save','synthetic-forge-write-motion','synthetic-mobile','synthetic-pulse-calendar','synthetic-pulse-identity',
 'synthetic-screen-content','synthetic-screen-ownership','synthetic-settings-recovery','synthetic-steps-feedback',
 'synthetic-tower','third-party-notices','third-party-notices-unit','tower-fixture-unit','types','unit']);
const replays=Object.freeze({'offline-worker-shell-browser':16,'synthetic-mobile':12,'synthetic-screen-content':16,'compiled-isolated-pilot':1});
const repo='serhiipriadko2-sys/BODYFORGE',workflow='.github/workflows/bodyforge-verification.yml',job='unit-build-synthetic';
const runtime='v24.18.1',limit=2*1024*1024;
const status='SAME_RUN_RELEASE_VERIFICATION_CAPTURED_NOT_WORKFLOW_SUCCESS';
const sha=b=>createHash('sha256').update(b).digest('hex');
const digest=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const commit=x=>typeof x==='string'&&/^[a-f0-9]{40}$/.test(x);
const integer=x=>Number.isSafeInteger(x)&&x>0;
const decimal=x=>typeof x==='string'&&/^[1-9][0-9]{0,19}$/.test(x);
const object=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const fields=(x,keys)=>object(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const need=(ok,code)=>{if(!ok)throw new BoundaryError(code)};
const samePath=(a,b)=>process.platform==='win32'?path.resolve(a).toLowerCase()===path.resolve(b).toLowerCase():path.resolve(a)===path.resolve(b);
const exists=p=>{try{fs.lstatSync(p);return true;}catch(e){if(e.code==='ENOENT')return false;throw e;}};
const sort=(a,b)=>a<b?-1:a>b?1:0;
const identity=s=>[s.dev,s.ino,s.mode,s.nlink,s.size,s.mtimeNs,s.ctimeNs].join(':');
function checked(p,kind){
 const full=path.resolve(p),s=fs.lstatSync(full,{bigint:true});
 need(!s.isSymbolicLink()&&(kind==='dir'?s.isDirectory():s.isFile()&&s.nlink===1n)&&
  samePath(fs.realpathSync.native(full),full),'CI_RECEIPT_PATH_BOUNDARY');
 return s;
}
function exactRead(p,max=limit){
 const before=checked(p,'file');
 need(before.size>0n&&before.size<=BigInt(max),'CI_RECEIPT_SIZE_BOUNDARY');
 const fd=fs.openSync(p,fs.constants.O_RDONLY|(process.platform==='win32'?0:(fs.constants.O_NOFOLLOW??0)));
 try{
  need(identity(fs.fstatSync(fd,{bigint:true}))===identity(before),'CI_RECEIPT_FILE_CHANGED');
  const bytes=Buffer.alloc(Number(before.size));let pos=0;
  while(pos<bytes.length){const n=fs.readSync(fd,bytes,pos,bytes.length-pos,null);need(n>0,'CI_RECEIPT_FILE_CHANGED');pos+=n;}
  need(fs.readSync(fd,Buffer.alloc(1),0,1,null)===0&&identity(fs.fstatSync(fd,{bigint:true}))===identity(before)&&
   identity(checked(p,'file'))===identity(before),'CI_RECEIPT_FILE_CHANGED');
  return bytes;
 }finally{fs.closeSync(fd);}
}
function parse(raw){
 try{return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(raw));}
 catch{throw new BoundaryError('CI_RECEIPT_JSON_INVALID')}
}
export function currentCiIdentity(env){
 const c={repository:env.GITHUB_REPOSITORY,runId:env.GITHUB_RUN_ID,runAttempt:env.GITHUB_RUN_ATTEMPT,
  jobKey:env.GITHUB_JOB,revision:env.GITHUB_SHA,workflowRevision:env.GITHUB_WORKFLOW_SHA,
  workflowRef:env.GITHUB_WORKFLOW_REF,event:env.GITHUB_EVENT_NAME,runnerEnvironment:env.RUNNER_ENVIRONMENT,runnerOS:env.RUNNER_OS};
 need(env.GITHUB_ACTIONS==='true'&&env.CI==='true'&&c.repository===repo&&decimal(c.runId)&&decimal(c.runAttempt)&&c.jobKey===job&&
  commit(c.revision)&&commit(c.workflowRevision)&&typeof c.workflowRef==='string'&&c.workflowRef.startsWith(repo+'/'+workflow+'@refs/')&&
  /^refs\/[A-Za-z0-9._/-]{1,250}$/.test(c.workflowRef.slice((repo+'/'+workflow+'@').length))&&
  ['pull_request','push','workflow_dispatch'].includes(c.event)&&c.runnerEnvironment==='github-hosted'&&c.runnerOS==='Windows',
  'CI_RECEIPT_CONTEXT_INVALID');
 return c;
}
const pass=x=>object(x)&&x.pass===true&&x.exit===0;
// Match the executing gate's explicit terminal-failure veto. The persisted
// receipt retains some failures at top level and others in diagnostics.
const replayVetoFields=['pilotTransportFailure','finishSaveTransportFailure','mobileWalletFailure',
 'journalQueueFailure','cleanupFailure','cameraLifecycleFailure','avatarObserversFailure'];
const passVetoFields=[...replayVetoFields,'failure','screenFailure','screenContentFailure',
 'settingsFailure','backupHelpFailure','offlineBrowserFailure'];
function hasFailureEvidence(record,keys){
 return [record,record?.diagnostics].some(value=>object(value)&&(
  keys.some(key=>Object.hasOwn(value,key))||
  (Object.hasOwn(value,'cleanupUnverified')&&value.cleanupUnverified!==false)));
}
const assertNoFailure=(record,keys)=>need(!hasFailureEvidence(record,keys),'CI_RELEASE_TERMINAL_FAILURE_CONTRADICTION');
export function validateVerification(r,c,o){
 need(object(r)&&r.schemaVersion===1&&['tested-local','tested-local-with-browser-replay'].includes(r.status)&&r.stage==='read-back'&&
  r.runtime===runtime&&o.runtime===runtime&&r.fieldDevice==='not-run'&&
  fields(r.source,['kind','revision','inputCount','sha256'])&&r.source.kind==='commit'&&r.source.revision===c.revision&&
  integer(r.source.inputCount)&&digest(r.source.sha256)&&r.source.inputCount===o.sourceCount&&r.source.sha256===o.sourceSha256&&
  digest(o.lockfileSha256)&&digest(o.workflowSha256),'CI_RELEASE_SOURCE_OR_STATUS_INVALID');
 need(object(r.checks),'CI_RELEASE_CHECKS_INVALID');
 const allowed=new Set([...REQUIRED_CHECKS,...Object.keys(replays).map(k=>k+'-replay')]);
 need(Object.keys(r.checks).every(k=>allowed.has(k)),'CI_RELEASE_CHECKS_UNKNOWN');
 let replayCount=0;
 for(const name of REQUIRED_CHECKS){
  const first=r.checks[name],second=r.checks[name+'-replay'];
  if(pass(first)){assertNoFailure(first,passVetoFields);need(second===undefined,'CI_RELEASE_REPLAY_CONTRADICTION');continue;}
  need(Object.hasOwn(replays,name)&&object(first)&&first.pass===false&&first.exit===replays[name]&&pass(second),
   'CI_RELEASE_REQUIRED_CHECK_FAILED');
  assertNoFailure(first,replayVetoFields);
  assertNoFailure(second,passVetoFields);
  if(name==='offline-worker-shell-browser')need(canReplayOfflineStartup(first),'CI_RELEASE_OFFLINE_STARTUP_REPLAY_INVALID');
  replayCount++;
 }
 const offline=(r.checks['offline-worker-shell-browser-replay']??r.checks['offline-worker-shell-browser']).browserEvidence;
 need(fields(offline,['pass','expectedBrowsers','launched','cleaned','closedCases','reports','checks'])&&
  offline.pass===true&&offline.expectedBrowsers===1&&offline.launched===1&&offline.cleaned===1&&
  offline.closedCases===0&&offline.reports===1&&integer(offline.checks)&&offline.checks>=68&&offline.checks<=100000,
  'CI_RELEASE_OFFLINE_BROWSER_EVIDENCE_INVALID');
 const motion=r.checks['synthetic-forge-write-motion'].browserEvidence;
 need(fields(motion,['pass','expectedBrowsers','launched','cleaned','closedCases','reports','checks'])&&
  motion.pass===true&&motion.expectedBrowsers===1&&motion.launched===1&&motion.cleaned===1&&
  motion.closedCases===0&&motion.reports===1&&motion.checks===7,'CI_RELEASE_FORGE_MOTION_EVIDENCE_INVALID');
 const journal=r.checks['source-journal-gate'].browserEvidence;
 need(fields(journal,['pass','expectedBrowsers','launched','cleaned','closedCases','reports','checks'])&&
  journal.pass===true&&journal.expectedBrowsers===1&&journal.launched===1&&journal.cleaned===1&&
  journal.closedCases===0&&journal.reports===1&&integer(journal.checks)&&journal.checks>=30&&journal.checks<=100000,
  'CI_RELEASE_JOURNAL_GATE_EVIDENCE_INVALID');
 need(r.status===(replayCount?'tested-local-with-browser-replay':'tested-local')&&
  r.checks['source-avatar-lifecycle'].completedAvatarCycles===20,'CI_RELEASE_STATUS_CONTRADICTION');
 need(fields(r.distribution,['files','count','bytes','publicCount','generatedCount'])&&
  integer(r.distribution.publicCount)&&integer(r.distribution.generatedCount)&&r.distribution.publicCount===o.publicCount&&
  r.distribution.count===r.distribution.publicCount+r.distribution.generatedCount&&r.distribution.count===o.distribution.count&&
  r.distribution.bytes===o.distribution.bytes&&equal(r.distribution.files,o.distribution.files),'CI_RELEASE_DISTRIBUTION_DRIFT');
 const index=o.distribution.files.find(x=>x.path==='index.html');
 const entries=o.distribution.files.filter(x=>/^assets\/index-[A-Za-z0-9_-]{8}\.js$/.test(x.path));
 need(index&&entries.length===1&&fields(r.preview,['http','indexSha256','entrySha256'])&&r.preview.http===200&&
  r.preview.indexSha256===index.sha256&&r.preview.entrySha256===entries[0].sha256,'CI_RELEASE_PREVIEW_DRIFT');
 need(r.native?.field==='not-run'&&r.native?.packaging==='not-run'&&r.sourceDev?.field==='not-run'&&
  r.offlinePose?.model==='not-verified'&&r.offlinePose?.inference==='not-run','CI_RELEASE_SCOPE_INVALID');
}
export function encodeBoundReceipt(verification,ci,observed){
 validateVerification(verification,ci,observed);
 const envelope={schemaVersion:1,status,ci:{...ci},lockfileSha256:observed.lockfileSha256,
  workflowSha256:observed.workflowSha256,verificationSha256:sha(JSON.stringify(verification)),
  verification,workflowConclusion:'not-observed',provenance:'same-job-context-not-attestation',
  fieldDevice:'not-run',deployment:'not-run',rollback:'not-run'};
 const bytes=Buffer.from(JSON.stringify(envelope,null,2)+'\n');
 need(bytes.length<=limit,'CI_RECEIPT_SIZE_BOUNDARY');
 return bytes;
}
export function verifyBoundReceipt(raw,pin,ci,observed){
 need(Buffer.isBuffer(raw)&&raw.length>0&&raw.length<=limit&&digest(pin)&&sha(raw)===pin,'CI_RECEIPT_HASH_MISMATCH');
 const m=parse(raw);
 need(object(m)&&equal(m.ci,ci),'CI_RECEIPT_ATTEMPT_MISMATCH');
 need(raw.equals(encodeBoundReceipt(m.verification,ci,observed)),'CI_RECEIPT_CONTENT_DRIFT');
 return m;
}
function git(root,...args){return execFileSync('git',args,{cwd:root,encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout:10000}).trim();}
function clean(root,ci){
 checked(root,'dir');
 need(samePath(root,git(root,'rev-parse','--show-toplevel'))&&git(root,'rev-parse','HEAD')===ci.revision&&
  git(root,'status','--porcelain','--untracked-files=normal')==='','CI_RECEIPT_CHECKOUT_DRIFT');
}
function sourceManifest(root){
 const rows=[];
 function visit(relative){
  const p=path.join(root,relative),s=fs.lstatSync(p);
  if(s.isDirectory()&&!s.isSymbolicLink()){
   checked(p,'dir');for(const name of fs.readdirSync(p).sort(sort))visit(relative+'/'+name);
  }else{
   const b=exactRead(p,64*1024*1024);rows.push({path:relative,bytes:b.length,sha256:sha(b)});
  }
 }
 for(const name of SOURCE_PATHS)visit(name);
 return rows.sort((a,b)=>sort(a.path,b.path));
}
function inspect(root,ci,r){
 clean(root,ci);
 const policy=parse(exactRead(path.join(root,'qa/public-artifact-allowlist.json')));
 const distribution=verifyPinnedDistribution(path.join(root,'dist'),policy,r?.distribution?.files);
 const source=sourceManifest(root);
 const o={runtime:process.version,sourceCount:source.length,sourceSha256:sha(JSON.stringify(source)),
  lockfileSha256:sha(exactRead(path.join(root,'package-lock.json'),16*1024*1024)),
  workflowSha256:sha(exactRead(path.join(root,workflow))),publicCount:policy.files.length,distribution};
 clean(root,ci);return o;
}
function destination(root,ci){
 return path.join(root,'.bodyforge-qa','ci-receipt-'+ci.runId+'-'+ci.runAttempt+'-'+ci.jobKey);
}
export function beginCiReceipt(root,env,revision){
 const ci=currentCiIdentity(env);
 need(ci.revision===revision&&process.version===runtime,'CI_RECEIPT_REVISION_OR_RUNTIME_DRIFT');
 root=path.resolve(root);clean(root,ci);
 const dir=destination(root,ci);
 git(root,'check-ignore','--quiet',path.relative(root,path.join(dir,'release-ci-receipt.json')));
 need(!exists(dir),'CI_RECEIPT_OUTPUT_EXISTS');
 const output=env.GITHUB_OUTPUT;
 need(typeof output==='string'&&path.isAbsolute(output),'CI_RECEIPT_STEP_OUTPUT_INVALID');checked(output,'file');
 return {root,ci,dir,output};
}
export function writeCiReceipt(session,r){
 const {root,ci,dir,output}=session;
 need(equal(currentCiIdentity(process.env),ci)&&dir===destination(root,ci)&&output===process.env.GITHUB_OUTPUT&&!exists(dir),
  'CI_RECEIPT_SESSION_DRIFT');
 const observed=inspect(root,ci,r),raw=encodeBoundReceipt(r,ci,observed);
 const pin=sha(raw),parent=path.dirname(dir);
 checked(parent,'dir');fs.mkdirSync(dir);checked(dir,'dir');
 const filename=path.join(dir,'release-ci-receipt.json');
 fs.writeFileSync(filename,raw,{flag:'wx'});
 need(fs.readdirSync(dir).length===1,'CI_RECEIPT_DIRECTORY_DRIFT');
 verifyBoundReceipt(exactRead(filename),pin,ci,inspect(root,ci,r));
 // The next step obtains the digest from the producing step, not the receipt.
 checked(output,'file');fs.appendFileSync(output,'receipt-sha256='+pin+'\n','utf8');
 return {status,checks:Object.keys(r.checks).length,files:observed.distribution.count,bytes:raw.length,sha256:pin};
}
function loadCiReceipt(root,env,pin){
 root=path.resolve(root);const ci=currentCiIdentity(env);
 const dir=destination(root,ci);checked(dir,'dir');
 need(equal(fs.readdirSync(dir),['release-ci-receipt.json']),'CI_RECEIPT_DIRECTORY_DRIFT');
 const raw=exactRead(path.join(dir,'release-ci-receipt.json'));
 need(digest(pin)&&sha(raw)===pin,'CI_RECEIPT_HASH_MISMATCH');
 const r=parse(raw);
 const m=verifyBoundReceipt(raw,pin,ci,inspect(root,ci,r.verification));
 return {root,ci,raw,m,policy:parse(exactRead(path.join(root,'qa/public-artifact-allowlist.json')))};
}
export function readCiReceipt(root,env,pin){
 const {raw,m}=loadCiReceipt(root,env,pin);
 return {status:m.status,checks:Object.keys(m.verification.checks).length,files:m.verification.distribution.count,bytes:raw.length,sha256:pin};
}
const stageDestination=(root,ci)=>path.join(root,'.bodyforge-qa','ci-stage-'+ci.runId+'-'+ci.runAttempt+'-'+ci.jobKey);
function stageSummary(m){
 const {files,...summary}=m;return summary;
}
export function verifyCiStage(root,env,receiptPin,manifestPin){
 const p=loadCiReceipt(root,env,receiptPin),target=stageDestination(p.root,p.ci);
 checked(target,'dir');
 const raw=exactRead(path.join(target,'release-manifest.json'));
 const m=verifySameRunStagedRelease(target,p.policy,raw,manifestPin,p.raw,receiptPin);
 const again=loadCiReceipt(root,env,receiptPin);
 need(again.raw.equals(p.raw)&&equal(again.ci,p.ci)&&equal(again.policy,p.policy),'CI_STAGE_SOURCE_DRIFT');
 return stageSummary(m);
}
export function stageCiReceipt(root,env,receiptPin){
 const p=loadCiReceipt(root,env,receiptPin),target=stageDestination(p.root,p.ci);
 const output=env.GITHUB_OUTPUT;
 need(equal(currentCiIdentity(process.env),p.ci)&&output===process.env.GITHUB_OUTPUT&&
  typeof output==='string'&&path.isAbsolute(output),'CI_STAGE_STEP_OUTPUT_INVALID');
 checked(output,'file');
 git(p.root,'check-ignore','--quiet',path.relative(p.root,path.join(target,'release-manifest.json')));
 need(!exists(target),'CI_STAGE_OUTPUT_EXISTS');
 const m=stageSameRunRelease(path.join(p.root,'dist'),target,p.policy,p.raw,receiptPin);
 const verified=verifyCiStage(root,env,receiptPin,m.manifestSha256);
 need(equal(verified,stageSummary(m)),'CI_STAGE_READBACK_DRIFT');
 checked(output,'file');fs.appendFileSync(output,'stage-manifest-sha256='+m.manifestSha256+'\n','utf8');
 return verified;
}
if(process.argv[1]&&samePath(process.argv[1],fileURLToPath(import.meta.url))){
 try{
  const mode=process.argv[2];
  need(process.argv.length===3&&['--verify','--stage','--verify-stage'].includes(mode),'CI_RECEIPT_USAGE');
  const root=fileURLToPath(new URL('../',import.meta.url)),pin=process.env.BODYFORGE_CI_RECEIPT_SHA256;
  need(samePath(root,process.cwd()),'CI_RECEIPT_WRONG_WORKTREE');
  if(mode==='--verify')console.log('BF704_SAME_RUN_RECEIPT_READBACK_PASS',JSON.stringify(readCiReceipt(root,process.env,pin)));
  else if(mode==='--stage')console.log('BF704_SAME_RUN_STAGE_PASS',JSON.stringify(stageCiReceipt(root,process.env,pin)));
  else console.log('BF704_SAME_RUN_STAGE_READBACK_PASS',JSON.stringify(verifyCiStage(root,process.env,pin,process.env.BODYFORGE_CI_STAGE_SHA256)));
 }catch(e){console.error('BODYFORGE_CI_RECEIPT_FAIL',e instanceof BoundaryError?e.code:'IO_ERROR');process.exitCode=12;}
}
