import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFileSync,spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {currentCiIdentity,encodeBoundReceipt,verifyBoundReceipt,REQUIRED_CHECKS,SOURCE_PATHS} from './release-ci-receipt.mjs';
const h=c=>c.repeat(64),sha=b=>createHash('sha256').update(b).digest('hex');
const env={GITHUB_ACTIONS:'true',CI:'true',GITHUB_REPOSITORY:'serhiipriadko2-sys/BODYFORGE',
 GITHUB_RUN_ID:'9007199254740993',GITHUB_RUN_ATTEMPT:'2',GITHUB_JOB:'unit-build-synthetic',
 GITHUB_SHA:'a'.repeat(40),GITHUB_WORKFLOW_SHA:'b'.repeat(40),
 GITHUB_WORKFLOW_REF:'serhiipriadko2-sys/BODYFORGE/.github/workflows/bodyforge-verification.yml@refs/pull/50/merge',
 GITHUB_EVENT_NAME:'pull_request',RUNNER_ENVIRONMENT:'github-hosted',RUNNER_OS:'Windows'};
const ci=currentCiIdentity(env);
const files=[{path:'assets/index-Abcd_123.js',bytes:5,sha256:h('c')},{path:'favicon.svg',bytes:7,sha256:h('d')},
 {path:'index.html',bytes:8,sha256:h('e')},{path:'manifest.webmanifest',bytes:2,sha256:h('f')}];
const observed={runtime:'v24.18.1',sourceCount:100,sourceSha256:h('1'),lockfileSha256:h('2'),workflowSha256:h('3'),
 publicCount:2,distribution:{files,count:4,bytes:22}};
function verification(){
 const checks=Object.fromEntries(REQUIRED_CHECKS.map(k=>[k,{exit:0,pass:true}]));
 checks['source-avatar-lifecycle'].completedAvatarCycles=20;
 checks['offline-worker-shell-browser'].browserEvidence={pass:true,expectedBrowsers:1,launched:1,cleaned:1,closedCases:0,reports:1,checks:68};
 checks['synthetic-forge-write-motion'].browserEvidence={pass:true,expectedBrowsers:1,launched:1,cleaned:1,closedCases:0,reports:1,checks:7};
 checks['source-journal-gate'].browserEvidence={pass:true,expectedBrowsers:1,launched:1,cleaned:1,closedCases:0,reports:1,checks:30};
 return {schemaVersion:1,status:'tested-local',stage:'read-back',runtime:observed.runtime,fieldDevice:'not-run',
 source:{kind:'commit',revision:ci.revision,inputCount:100,sha256:h('1')},checks,
 distribution:{...structuredClone(observed.distribution),publicCount:2,generatedCount:2},
 preview:{http:200,indexSha256:h('e'),entrySha256:h('c')},native:{policy:'source-only',packaging:'not-run',field:'not-run'},
 sourceDev:{surface:'vite-development',field:'not-run'},offlinePose:{runtime:'pinned-installed-bytes',model:'not-verified',inference:'not-run'}};
}
test('binds exact revision, workflow, string run ID and attempt without asserting workflow success',()=>{
 const r=verification(),raw=encodeBoundReceipt(r,ci,observed),m=verifyBoundReceipt(raw,sha(raw),ci,observed);
 assert.equal(m.ci.runId,'9007199254740993');assert.equal(m.ci.runAttempt,'2');assert.equal(m.workflowConclusion,'not-observed');
 assert.equal(m.provenance,'same-job-context-not-attestation');assert.equal(m.verificationSha256,sha(JSON.stringify(r)));
 assert.equal(m.rollback,'not-run');assert.equal(m.deployment,'not-run');
 for(const change of [{GITHUB_RUN_ATTEMPT:'3'},{GITHUB_RUN_ID:'9007199254740994'},{GITHUB_SHA:'c'.repeat(40)},
  {GITHUB_WORKFLOW_SHA:'d'.repeat(40)},{GITHUB_WORKFLOW_REF:env.GITHUB_WORKFLOW_REF.replace('/50/','/51/')}])
  assert.throws(()=>verifyBoundReceipt(raw,sha(raw),currentCiIdentity({...env,...change}),observed),/CI_RECEIPT_ATTEMPT_MISMATCH/);
 assert.throws(()=>verifyBoundReceipt(raw,h('0'),ci,observed),/CI_RECEIPT_HASH_MISMATCH/);
});
test('refuses non-CI, foreign, malformed and untrusted execution contexts',()=>{
 for(const patch of [{GITHUB_ACTIONS:'false'},{CI:'false'},{GITHUB_REPOSITORY:'other/BODYFORGE'},{GITHUB_RUN_ID:'../1'},
  {GITHUB_RUN_ATTEMPT:'0'},{GITHUB_JOB:'other'},{GITHUB_SHA:'main'},{GITHUB_WORKFLOW_SHA:'x'},{RUNNER_ENVIRONMENT:'self-hosted'},
  {GITHUB_EVENT_NAME:'pull_request_target'},{GITHUB_WORKFLOW_REF:env.GITHUB_WORKFLOW_REF.replace('bodyforge-verification','other')}])
  assert.throws(()=>currentCiIdentity({...env,...patch}),/CI_RECEIPT_CONTEXT_INVALID/);
});
test('missing gates, false successes and replay contradictions fail closed',()=>{
 for(const name of REQUIRED_CHECKS){const r=verification();delete r.checks[name];assert.throws(()=>encodeBoundReceipt(r,ci,observed));}
 const r=verification();r.checks['synthetic-mobile']={exit:12,pass:false};r.checks['synthetic-mobile-replay']={exit:0,pass:true};
 assert.throws(()=>encodeBoundReceipt(r,ci,observed),/CI_RELEASE_STATUS_CONTRADICTION/);
 r.status='tested-local-with-browser-replay';encodeBoundReceipt(r,ci,observed);
 r.checks['synthetic-mobile'].exit=1;assert.throws(()=>encodeBoundReceipt(r,ci,observed));
 const x=verification();x.checks['read-back'].pass=false;assert.throws(()=>encodeBoundReceipt(x,ci,observed));
 const y=verification();y.checks['synthetic-mobile-replay']={exit:0,pass:true};assert.throws(()=>encodeBoundReceipt(y,ci,observed));
 const z=verification();z.checks.unknown={exit:0,pass:true};assert.throws(()=>encodeBoundReceipt(z,ci,observed));
});
test('receipt read-back refuses replay after terminal wallet or transport failure',()=>{
 const cases=[
  ['compiled-isolated-pilot',1,{pilotTransportFailure:{code:'QA_CDP_TIMEOUT',method:'Runtime.evaluate'}}],
  ['synthetic-mobile',12,{mobileWalletFailure:{stage:'unreviewed-purchase',status:'refusal-review-unconfirmed'}}],
  ['synthetic-screen-content',16,{diagnostics:{cleanupUnverified:true}}],
  ['synthetic-screen-content',16,{diagnostics:{cleanupFailure:{stage:'debug-port',code:'debug-port'}}}],
  ['synthetic-screen-content',16,{diagnostics:{avatarObserversFailure:{stage:'boot',code:'cdp-transport',checks:0}}}],
  ['synthetic-mobile',12,{diagnostics:{journalQueueFailure:{kind:'write',phase:'queue',code:'readiness-timeout',checks:0}}}],
 ];
 for(const [name,exit,evidence] of cases){
  const r=verification();r.status='tested-local-with-browser-replay';
  r.checks[name]={exit,pass:false};r.checks[name+'-replay']={exit:0,pass:true};
  assert.doesNotThrow(()=>encodeBoundReceipt(r,ci,observed));
  Object.assign(r.checks[name],evidence);
  assert.throws(()=>encodeBoundReceipt(r,ci,observed),/CI_RELEASE_TERMINAL_FAILURE_CONTRADICTION/,name);
 }
});
test('successful receipt cannot coexist with typed failure evidence',()=>{
 for(const evidence of [
  {pilotTransportFailure:{code:'QA_CDP_TIMEOUT',method:'Runtime.evaluate'}},
  {mobileWalletFailure:{stage:'unreviewed-purchase',status:'refusal-review-unconfirmed'}},
  {diagnostics:{backupHelpFailure:{stage:'fresh',code:'cdp-transport',checks:0}}},
  {diagnostics:{cleanupUnverified:true}},
  {finishSaveTransportFailure:{code:'QA_CDP_CLOSED'}},
 ]){
  const r=verification();Object.assign(r.checks['synthetic-backup-help'],evidence);
  assert.throws(()=>encodeBoundReceipt(r,ci,observed),/CI_RELEASE_TERMINAL_FAILURE_CONTRADICTION/);
 }
 const clean=verification();clean.checks['owned-browser-recovery'].diagnostics={cleanupUnverified:false};
 assert.doesNotThrow(()=>encodeBoundReceipt(clean,ci,observed));
 const retry=verification();retry.status='tested-local-with-browser-replay';
 retry.checks['synthetic-mobile']={exit:12,pass:false};
 retry.checks['synthetic-mobile-replay']={exit:0,pass:true,mobileWalletFailure:{stage:'daily-login',status:'timeout'}};
 assert.throws(()=>encodeBoundReceipt(retry,ci,observed),/CI_RELEASE_TERMINAL_FAILURE_CONTRADICTION/);
});
test('offline startup replay preserves first failure and requires complete second browser evidence',()=>{
 const name='offline-worker-shell-browser',retry=name+'-replay';
 const evidence={pass:true,expectedBrowsers:1,launched:1,cleaned:1,closedCases:0,reports:1,checks:68};
 const first={exit:16,pass:false,diagnostics:{offlineBrowserFailure:{gate:'offline-shell',stage:'browser-identity-file',code:'cdp-transport'},cleanupUnverified:false,offlineStartupCleanup:true},
  browserEvidence:{pass:false,expectedBrowsers:1,launched:0,cleaned:0,closedCases:0,reports:0,checks:0,reason:'reported-failure'}};
 const replay=()=>{const r=verification();r.status='tested-local-with-browser-replay';r.checks[name]=structuredClone(first);r.checks[retry]={exit:0,pass:true,browserEvidence:{...evidence}};return r};
 assert.doesNotThrow(()=>encodeBoundReceipt(replay(),ci,observed));
 const missing=verification();delete missing.checks[name].browserEvidence;
 assert.throws(()=>encodeBoundReceipt(missing,ci,observed),/CI_RELEASE_OFFLINE_BROWSER_EVIDENCE_INVALID/);
 for(const mutate of [
  r=>{delete r.checks[name].diagnostics.offlineStartupCleanup},
  r=>{r.checks[name].diagnostics.offlineBrowserFailure.stage='install'},
  r=>{r.checks[name].diagnostics.cleanupUnverified=true},
  r=>{r.checks[name].browserEvidence.launched=1},
  r=>{r.checks[name].browserEvidence.reports=1},
  r=>{r.checks[name].exit=17},
  r=>{delete r.checks[retry].browserEvidence},
  r=>{r.checks[retry].browserEvidence.checks=67},
  r=>{r.checks[retry].browserEvidence.cleaned=0},
  r=>{r.checks[retry].pass=false},
  r=>{r.status='tested-local'},
  r=>{r.checks[name]={exit:0,pass:true,browserEvidence:{...evidence}}},
 ]){const r=replay();mutate(r);assert.throws(()=>encodeBoundReceipt(r,ci,observed))}
});
test('pinned checkout must pass independently before and after the release gates',()=>{
 const names=['pinned-checkout','pinned-checkout-read-back'];
 for(const name of names){
  assert.ok(REQUIRED_CHECKS.includes(name));
  const missing=verification();delete missing.checks[name];
  assert.throws(()=>encodeBoundReceipt(missing,ci,observed),/CI_RELEASE_REQUIRED_CHECK_FAILED/);
  const failed=verification();failed.checks[name]={exit:1,pass:false,reason:'PINNED_CHECKOUT_DIRTY'};
  assert.throws(()=>encodeBoundReceipt(failed,ci,observed),/CI_RELEASE_REQUIRED_CHECK_FAILED/);
  failed.checks[name+'-replay']={exit:0,pass:true};
  assert.throws(()=>encodeBoundReceipt(failed,ci,observed),/CI_RELEASE_CHECKS_UNKNOWN/);
 }
 const source=fs.readFileSync(new URL('./release-gates.mjs',import.meta.url),'utf8');
 const start=source.indexOf("requireCommit(args[1], 'pinned-checkout')");
 const end=source.indexOf("requireCommit(args[1], 'pinned-checkout-read-back')");
 const firstGate=source.indexOf("await gate('resource-unit'");
 assert.ok(start>=0&&firstGate>start&&end>firstGate);
 assert.ok(source.indexOf("receipt.checks['read-back'] =")>end);
 assert.ok(source.indexOf("CI requires the exact checkout SHA")<start);
 const good=verification();
 assert.doesNotThrow(()=>encodeBoundReceipt(good,ci,observed));
});
test('journal lock gate receipt refuses missing or contradictory browser evidence',()=>{
 const name='source-journal-gate';
 const missing=verification();delete missing.checks[name].browserEvidence;
 assert.throws(()=>encodeBoundReceipt(missing,ci,observed),/CI_RELEASE_JOURNAL_GATE_EVIDENCE_INVALID/);
 for(const [key,value] of [['pass',false],['expectedBrowsers',2],['launched',0],['cleaned',0],
  ['closedCases',1],['reports',2],['checks',29],['checks','30'],['private','synthetic-canary']]){
  const r=verification();r.checks[name].browserEvidence[key]=value;
  assert.throws(()=>encodeBoundReceipt(r,ci,observed),/CI_RELEASE_JOURNAL_GATE_EVIDENCE_INVALID/);
 }
 const r=verification();delete r.checks[name].browserEvidence.cleaned;
 assert.throws(()=>encodeBoundReceipt(r,ci,observed),/CI_RELEASE_JOURNAL_GATE_EVIDENCE_INVALID/);
});
test('forge motion gate cannot be omitted, replayed or lack verified browser evidence',()=>{
 const name='synthetic-forge-write-motion';
 assert.ok(REQUIRED_CHECKS.includes(name));
 const proof={pass:true,expectedBrowsers:1,launched:1,cleaned:1,closedCases:0,reports:1,checks:7};
 const good=verification();good.checks[name].browserEvidence=proof;
 assert.doesNotThrow(()=>encodeBoundReceipt(good,ci,observed));
 const missing=verification();delete missing.checks[name];
 assert.throws(()=>encodeBoundReceipt(missing,ci,observed),/CI_RELEASE_REQUIRED_CHECK_FAILED/);
 const unverified=verification();delete unverified.checks[name].browserEvidence;
 assert.throws(()=>encodeBoundReceipt(unverified,ci,observed),/CI_RELEASE_FORGE_MOTION_EVIDENCE_INVALID/);
 for(const [key,value] of [['cleaned',0],['pass',false],['checks',6],['checks',8],['private','canary']]){
  const r=verification();r.checks[name].browserEvidence={...proof,[key]:value};
  assert.throws(()=>encodeBoundReceipt(r,ci,observed),/CI_RELEASE_FORGE_MOTION_EVIDENCE_INVALID/);
 }
 const replay=verification();replay.checks[name]={exit:12,pass:false};replay.checks[name+'-replay']={exit:0,pass:true};
 assert.throws(()=>encodeBoundReceipt(replay,ci,observed),/CI_RELEASE_CHECKS_UNKNOWN/);
});
test('rejects source, dist, preview, scope and envelope metadata drift',()=>{
 const raw=encodeBoundReceipt(verification(),ci,observed);
 for(const change of [{lockfileSha256:h('4')},{workflowSha256:h('4')},{sourceSha256:h('4')},
  {distribution:{...observed.distribution,files:files.map(x=>({...x,sha256:h('4')}))}}])
  assert.throws(()=>verifyBoundReceipt(raw,sha(raw),ci,{...observed,...change}));
 for(const patch of [{stage:'preview-cleanup'},{status:'failed'},{fieldDevice:'pass'},{runtime:'v22.0.0'},
  {preview:{http:200,indexSha256:h('0'),entrySha256:h('c')}},{offlinePose:{model:'verified',inference:'pass'}}])
  assert.throws(()=>encodeBoundReceipt({...verification(),...patch},ci,observed));
 const m=JSON.parse(raw);m.workflowConclusion='success';const forged=Buffer.from(JSON.stringify(m,null,2)+'\n');
 assert.throws(()=>verifyBoundReceipt(forged,sha(forged),ci,observed),/CI_RECEIPT_CONTENT_DRIFT/);
});
test('independent source and check inventories match current release gate; workflow readback is mandatory',()=>{
 const source=fs.readFileSync(new URL('./release-gates.mjs',import.meta.url),'utf8');
 const paths=source.match(/const stablePaths = \[([\s\S]*?)\];/)[1];
 assert.deepEqual([...paths.matchAll(/'([^']+)'/g)].map(m=>m[1]),SOURCE_PATHS);
 const names=[...new Set([...source.matchAll(/(?:await gate(?:WithTransportReplay)?\(|receipt\.checks\[|requireCommit\(args\[1\],\s*)['"]([a-z0-9-]+)['"]/g)]
  .map(m=>m[1]).concat(['artifact','preview']))].filter(k=>!k.endsWith('-replay')).sort();
 assert.deepEqual(names,[...REQUIRED_CHECKS].sort());
 const w=fs.readFileSync(new URL('../.github/workflows/bodyforge-verification.yml',import.meta.url),'utf8');
 assert.match(w,/id: pinned-verification/);
 assert.match(w,/BODYFORGE_CI_RECEIPT_SHA256: \$\{\{ steps\.pinned-verification\.outputs\.receipt-sha256 \}\}/);
 assert.match(w,/run: node qa\/release-ci-receipt\.mjs --verify/);
 const sequence=['run: node qa/run-loopback-qa.mjs qa/release-gates.mjs --commit "$env:GITHUB_SHA"','run: node qa/release-ci-receipt.mjs --verify','run: node qa/release-ci-receipt.mjs --stage','run: node qa/release-ci-receipt.mjs --verify-stage'];
 assert.ok(sequence.every((s,i)=>w.indexOf(s)>=0&&(!i||w.indexOf(s)>w.indexOf(sequence[i-1]))));
 assert.match(w,/BODYFORGE_CI_STAGE_SHA256: \$\{\{ steps\.stage-verified\.outputs\.stage-manifest-sha256 \}\}/);
 assert.doesNotMatch(w,/uses: actions\/(?:upload|download)-artifact/);
 assert.doesNotMatch(w,/^\s*(?:if|continue-on-error):/m);
});

test('disposable Git fixture writes once, independently reads back, and rejects changed attempt or bytes',t=>{
 // No actual GitHub runner, repository, credentials, or publish operation is used.
 // The child receives only an explicitly synthetic Actions context and private
 // temporary output file; it cannot overwrite the host runner's GITHUB_OUTPUT.
 if(process.version!==observed.runtime){t.skip('filesystem integration uses pinned Actions Node runtime');return;}
 const root=fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()),'bf-ci-receipt-synthetic-'));
 t.after(()=>fs.rmSync(root,{recursive:true,force:true,maxRetries:4,retryDelay:100}));
 const app={'favicon.svg':'<svg/>','manifest.webmanifest':'{}','index.html':'<html/>','assets/index-Abcd_123.js':'export {};'};
 const rows=entries=>Object.entries(entries).sort(([a],[b])=>a<b?-1:a>b?1:0).map(([p,v])=>({path:p,bytes:Buffer.byteLength(v),sha256:sha(v)}));
 const policy={schemaVersion:1,scope:'public-byte-baseline-not-license-approval',sourceInventorySha256:h('a'),files:rows({'favicon.svg':app['favicon.svg'],'manifest.webmanifest':app['manifest.webmanifest']})};
 const sources=Object.fromEntries(SOURCE_PATHS.map(p=>[['qa','src','public','android/src','android/tests'].includes(p)?p+'/fixture.txt':p,'synthetic '+p+'\n']));
 delete sources['public/fixture.txt'];
 sources['public/favicon.svg']=app['favicon.svg'];sources['public/manifest.webmanifest']=app['manifest.webmanifest'];
 sources['qa/public-artifact-allowlist.json']=JSON.stringify(policy);
 const write=(p,v)=>{const f=path.join(root,p);fs.mkdirSync(path.dirname(f),{recursive:true});fs.writeFileSync(f,v);};
 for(const [p,v] of Object.entries(sources))write(p,v);
 write('.github/workflows/bodyforge-verification.yml','name: synthetic-test\n');
 write('.gitignore','/dist/\n/.bodyforge-qa/\n');
 const baseEnv=Object.fromEntries(Object.entries(process.env).filter(([k])=>!/^GIT_/i.test(k)));
 const git=(...args)=>execFileSync('git',args,{cwd:root,env:baseEnv,encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
 git('init','--quiet');git('config','core.autocrlf','false');git('config','commit.gpgsign','false');
 git('add','.');git('-c','user.name=Synthetic fixture','-c','user.email=synthetic@example.invalid','commit','--quiet','-m','synthetic receipt test');
 const revision=git('rev-parse','HEAD');
 for(const [p,v] of Object.entries(app))write('dist/'+p,v);
 const output=path.join(root,'.bodyforge-qa','test-step-output.txt');
 write('.bodyforge-qa/test-step-output.txt','');
 const localEnv={...baseEnv,...env,GITHUB_SHA:revision,GITHUB_WORKFLOW_SHA:revision,GITHUB_OUTPUT:output};
 const r=verification(),source=rows(sources),dist=rows(app);
 r.source={kind:'commit',revision,inputCount:source.length,sha256:sha(JSON.stringify(source))};
 r.distribution={files:dist,count:dist.length,bytes:dist.reduce((n,f)=>n+f.bytes,0),publicCount:2,generatedCount:2};
 r.preview={http:200,indexSha256:sha(app['index.html']),entrySha256:sha(app['assets/index-Abcd_123.js'])};
 const moduleUrl=new URL('./release-ci-receipt.mjs',import.meta.url).href;
 const body="import fs from 'node:fs';import * as m from "+JSON.stringify(moduleUrl)+";const r=JSON.parse(fs.readFileSync(0,'utf8'));const root=process.cwd(),env=process.env,pin=env.BODYFORGE_CI_RECEIPT_SHA256,mode=process.argv[1];if(mode==='write'){const s=m.beginCiReceipt(root,env,env.GITHUB_SHA);console.log(JSON.stringify(m.writeCiReceipt(s,r)));}else if(mode==='stage'){console.log(JSON.stringify(m.stageCiReceipt(root,env,pin)));}else if(mode==='verify-stage'){console.log(JSON.stringify(m.verifyCiStage(root,env,pin,env.BODYFORGE_CI_STAGE_SHA256)));}else{console.log(JSON.stringify(m.readCiReceipt(root,env,pin)));}";
 const run=(mode,patch={})=>spawnSync(process.execPath,['--input-type=module','--eval',body,mode],{cwd:root,env:{...localEnv,...patch},input:JSON.stringify(r),encoding:'utf8',timeout:30000,windowsHide:true,maxBuffer:1048576});
 const first=run('write');assert.equal(first.status,0,first.stderr);
 const result=JSON.parse(first.stdout),pin=result.sha256;
 assert.equal(fs.readFileSync(output,'utf8'),'receipt-sha256='+pin+'\n');
 const receipt=path.join(root,'.bodyforge-qa','ci-receipt-'+env.GITHUB_RUN_ID+'-'+env.GITHUB_RUN_ATTEMPT+'-unit-build-synthetic','release-ci-receipt.json');
 assert.equal(sha(fs.readFileSync(receipt)),pin);
 const verify=patch=>run('verify',{BODYFORGE_CI_RECEIPT_SHA256:pin,...patch});
 const good=verify({});assert.equal(good.status,0,good.stderr);assert.deepEqual(JSON.parse(good.stdout),result);
 assert.notEqual(run('write').status,0);
 assert.notEqual(verify({GITHUB_RUN_ATTEMPT:'3'}).status,0);
 assert.notEqual(verify({BODYFORGE_CI_RECEIPT_SHA256:h('0')}).status,0);
 fs.writeFileSync(path.join(root,'dist','index.html'),'<body/>');
 assert.notEqual(verify({}).status,0);
 fs.writeFileSync(path.join(root,'dist','index.html'),app['index.html']);
 assert.equal(verify({}).status,0);
 const stageOutput=path.join(root,'.bodyforge-qa','test-stage-output.txt');
 write('.bodyforge-qa/test-stage-output.txt','');
 const stageEnv={GITHUB_OUTPUT:stageOutput,BODYFORGE_CI_RECEIPT_SHA256:pin};
 const stageDir=path.join(root,'.bodyforge-qa','ci-stage-'+env.GITHUB_RUN_ID+'-'+env.GITHUB_RUN_ATTEMPT+'-unit-build-synthetic');
 assert.notEqual(run('stage',{...stageEnv,BODYFORGE_CI_RECEIPT_SHA256:h('0')}).status,0);
 assert.notEqual(run('stage',{...stageEnv,GITHUB_RUN_ATTEMPT:'3'}).status,0);
 assert.equal(fs.existsSync(stageDir),false);
 const staged=run('stage',stageEnv);assert.equal(staged.status,0,staged.stderr);
 const stagedResult=JSON.parse(staged.stdout),stagePin=stagedResult.manifestSha256;
 assert.equal(stagedResult.schemaVersion,2);
 assert.equal(stagedResult.sourceRevision,revision);
 assert.equal(stagedResult.ciRevision,revision);
 assert.equal(stagedResult.ciContext.runId,'9007199254740993');
 assert.equal(stagedResult.ciContext.runAttempt,'2');
 assert.equal(stagedResult.ciContext.jobKey,'unit-build-synthetic');
 assert.equal(stagedResult.receiptSha256,pin);
 assert.equal(stagedResult.count,5);
 assert.equal(fs.readFileSync(stageOutput,'utf8'),'stage-manifest-sha256='+stagePin+'\n');
 assert.deepEqual(fs.readdirSync(stageDir).sort(),['release-manifest.json','site']);
 const manifestPath=path.join(stageDir,'release-manifest.json'),infoPath=path.join(stageDir,'site','build-info.json');
 const originalManifest=fs.readFileSync(manifestPath),originalInfo=fs.readFileSync(infoPath);
 const info=JSON.parse(originalInfo);
 assert.equal(info.workflowConclusion,'not-observed');
 assert.equal(info.provenance,'same-job-context-not-attestation');
 assert.equal(info.rollback,'not-run');
 assert.equal(info.deployment,'not-run');
 assert.equal(info.ciJob,undefined);
 assert.equal(info.verification,undefined);
 assert.equal(sha(originalManifest),stagePin);
 const verifyStage=patch=>run('verify-stage',{...stageEnv,BODYFORGE_CI_STAGE_SHA256:stagePin,...patch});
 const verified=verifyStage({});assert.equal(verified.status,0,verified.stderr);
 assert.deepEqual(JSON.parse(verified.stdout),stagedResult);
 assert.notEqual(run('stage',stageEnv).status,0);
 assert.notEqual(verifyStage({BODYFORGE_CI_STAGE_SHA256:h('0')}).status,0);
 assert.notEqual(verifyStage({GITHUB_RUN_ATTEMPT:'3'}).status,0);
 fs.writeFileSync(path.join(stageDir,'site','index.html'),'<body/>');
 assert.notEqual(verifyStage({}).status,0);
 fs.writeFileSync(path.join(stageDir,'site','index.html'),app['index.html']);
 assert.equal(verifyStage({}).status,0);
 // A self-consistent forged manifest and metadata still fail receipt linkage.
 const forgedInfo=Buffer.from(JSON.stringify({...info,workflowSha256:h('0')},null,2)+'\n');
 const forgedManifest=JSON.parse(originalManifest);
 forgedManifest.buildInfoSha256=sha(forgedInfo);
 forgedManifest.files=forgedManifest.files.map(f=>f.path==='build-info.json'?{path:f.path,bytes:forgedInfo.length,sha256:sha(forgedInfo)}:f);
 forgedManifest.bytes=forgedManifest.files.reduce((n,f)=>n+f.bytes,0);
 const forgedManifestRaw=Buffer.from(JSON.stringify(forgedManifest,null,2)+'\n');
 fs.writeFileSync(infoPath,forgedInfo);fs.writeFileSync(manifestPath,forgedManifestRaw);
 const forged=verifyStage({BODYFORGE_CI_STAGE_SHA256:sha(forgedManifestRaw)});
 assert.notEqual(forged.status,0);
 assert.match(forged.stderr,/CI_STAGE_RECEIPT_LINKAGE_INVALID/);
 fs.writeFileSync(infoPath,originalInfo);fs.writeFileSync(manifestPath,originalManifest);
 assert.equal(verifyStage({}).status,0);
 fs.writeFileSync(path.join(root,'package-lock.json'),'changed source');
 assert.notEqual(verifyStage({}).status,0);
 assert.equal(sha(fs.readFileSync(manifestPath)),stagePin);
 assert.equal(fs.readFileSync(stageOutput,'utf8'),'stage-manifest-sha256='+stagePin+'\n');
 assert.notEqual(verify({}).status,0);
 assert.equal(sha(fs.readFileSync(receipt)),pin);
 assert.equal(fs.readFileSync(output,'utf8'),'receipt-sha256='+pin+'\n');
});

test('a verified late-identity offline cleanup retains the failed attempt and all second-run checks',()=>{
  const name='offline-worker-shell-browser',retry=name+'-replay';
  const evidence={pass:true,expectedBrowsers:1,launched:1,cleaned:1,closedCases:0,reports:1,checks:68};
  const first={exit:16,pass:false,diagnostics:{offlineBrowserFailure:{gate:'offline-shell',stage:'browser-identity-file',code:'cdp-transport'},cleanupUnverified:false,offlineStartupLateIdentityCleanup:true},
    browserEvidence:{pass:false,expectedBrowsers:1,launched:0,cleaned:0,closedCases:0,reports:0,checks:0,reason:'reported-failure'}};
  const replay=()=>{const r=verification();r.status='tested-local-with-browser-replay';r.checks[name]=structuredClone(first);r.checks[retry]={exit:0,pass:true,browserEvidence:{...evidence}};return r};
  assert.doesNotThrow(()=>encodeBoundReceipt(replay(),ci,observed));
  for(const mutate of [r=>{delete r.checks[name].diagnostics.offlineStartupLateIdentityCleanup},
    r=>{r.checks[name].diagnostics.offlineStartupCleanup=true},r=>{r.checks[name].diagnostics.cleanupUnverified=true},
    r=>{r.checks[name].browserEvidence.launched=1},r=>{r.checks[name].diagnostics.offlineBrowserFailure.stage='install'},
    r=>{r.checks[retry].browserEvidence.checks=67},r=>{r.checks[retry].browserEvidence.cleaned=0},
    r=>{r.status='tested-local'}]){const r=replay();mutate(r);assert.throws(()=>encodeBoundReceipt(r,ci,observed))}
});

test('bounded startup timing coexists with both cleanup proofs but never grants replay',()=>{
  const name='offline-worker-shell-browser',retry=name+'-replay';
  const timing={outcome:'timeout',stage:'file',elapsedMs:15000,identityMs:-1,polls:150,probes:0,endpointMs:0,maxProbeMs:0,maxPollLagMs:0};
  const build=(cleanup,value)=>{const r=verification();r.status='tested-local-with-browser-replay';
    r.checks[name]={exit:16,pass:false,diagnostics:{offlineBrowserFailure:{gate:'offline-shell',stage:'browser-identity-file',code:'cdp-transport'},cleanupUnverified:false,[cleanup]:true,offlineStartupTiming:value},
      browserEvidence:{pass:false,expectedBrowsers:1,launched:0,cleaned:0,closedCases:0,reports:0,checks:0,reason:'reported-failure'}};
    r.checks[retry]={exit:0,pass:true,browserEvidence:{pass:true,expectedBrowsers:1,launched:1,cleaned:1,closedCases:0,reports:1,checks:68}};return r};
  for(const cleanup of ['offlineStartupCleanup','offlineStartupLateIdentityCleanup']){
    assert.doesNotThrow(()=>encodeBoundReceipt(build(cleanup,{...timing}),ci,observed));
    for(const invalid of [null,undefined,{...timing,private:'canary'},{...timing,outcome:'ready',identityMs:0,probes:1},
      {...timing,stage:'endpoint',identityMs:0,probes:1},{...timing,identityMs:0},{...timing,polls:0},{...timing,probes:1},
      {...timing,elapsedMs:-1},{...timing,maxPollLagMs:15001}])assert.throws(()=>encodeBoundReceipt(build(cleanup,invalid),ci,observed));
    for(const mutate of [r=>{delete r.checks[name].diagnostics[cleanup]},r=>{r.checks[name].diagnostics.cleanupUnverified=true},
      r=>{r.checks[name].diagnostics.unknown=true},r=>{r.checks[name].diagnostics.pilotTransportFailure={}},
      r=>{r.checks[name].browserEvidence.launched=1},r=>{r.checks[retry].browserEvidence.checks=67}]){
      const r=build(cleanup,{...timing});mutate(r);assert.throws(()=>encodeBoundReceipt(r,ci,observed));
    }
  }
});

test('optional startup timing preserves strict bound CI evidence without replacing cleanup proof',()=>{
 const name='offline-worker-shell-browser',retry=name+'-replay';
 const timing={outcome:'timeout',stage:'file',elapsedMs:15001,identityMs:-1,polls:100,probes:0,endpointMs:0,maxProbeMs:0,maxPollLagMs:50};
 const first={exit:16,pass:false,diagnostics:{offlineBrowserFailure:{gate:'offline-shell',stage:'browser-identity-file',code:'cdp-transport'},cleanupUnverified:false,offlineStartupLateIdentityCleanup:true,offlineStartupTiming:timing},
  browserEvidence:{pass:false,expectedBrowsers:1,launched:0,cleaned:0,closedCases:0,reports:0,checks:0,reason:'reported-failure'}};
 const r=verification();r.status='tested-local-with-browser-replay';r.checks[name]=first;
 r.checks[retry]={exit:0,pass:true,browserEvidence:{pass:true,expectedBrowsers:1,launched:1,cleaned:1,closedCases:0,reports:1,checks:68}};
 assert.doesNotThrow(()=>encodeBoundReceipt(r,ci,observed));
 for(const mutate of [x=>{delete x.checks[name].diagnostics.offlineStartupLateIdentityCleanup},
  x=>{x.checks[name].diagnostics.offlineStartupTiming.identityMs=0},
  x=>{x.checks[name].browserEvidence.launched=1},x=>{x.checks[retry].browserEvidence.checks=67}]){
  const invalid=structuredClone(r);mutate(invalid);assert.throws(()=>encodeBoundReceipt(invalid,ci,observed));
 }
});

test('late first endpoint timeout retains typed cleanup and all 68 replay checks in bound CI evidence',()=>{
  const name='offline-worker-shell-browser',retry=name+'-replay';
  const r=verification();r.status='tested-local-with-browser-replay';
  r.checks[name]={exit:16,pass:false,diagnostics:{offlineBrowserFailure:{gate:'offline-shell',stage:'browser-identity-endpoint-timeout',code:'cdp-transport'},cleanupUnverified:false,offlineStartupEndpointTimeoutCleanup:true,offlineStartupTiming:{outcome:'timeout',stage:'endpoint',elapsedMs:15004,identityMs:14709,polls:139,probes:1,endpointMs:294,maxProbeMs:294,maxPollLagMs:14}},browserEvidence:{pass:false,expectedBrowsers:1,launched:0,cleaned:0,closedCases:0,reports:0,checks:0,reason:'reported-failure'}};
  r.checks[retry]={exit:0,pass:true,browserEvidence:{pass:true,expectedBrowsers:1,launched:1,cleaned:1,closedCases:0,reports:1,checks:68}};
  assert.doesNotThrow(()=>encodeBoundReceipt(r,ci,observed));
  for(const mutate of [x=>{delete x.checks[name].diagnostics.offlineStartupEndpointTimeoutCleanup},x=>{delete x.checks[name].diagnostics.offlineStartupTiming},x=>{x.checks[name].diagnostics.offlineStartupTiming.probes=2},x=>{x.checks[name].diagnostics.cleanupUnverified=true},x=>{x.checks[name].browserEvidence.launched=1},x=>{x.checks[name].diagnostics.offlineBrowserFailure.stage='browser-identity-endpoint-refused'},x=>{x.checks[retry].browserEvidence.checks=67},x=>{x.checks[retry].browserEvidence.cleaned=0},x=>{x.status='tested-local'}]){const copy=structuredClone(r);mutate(copy);assert.throws(()=>encodeBoundReceipt(copy,ci,observed))}
});
