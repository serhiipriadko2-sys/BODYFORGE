import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import * as core from './release-artifact-core.mjs';
import {createHash} from 'node:crypto';
import * as rollback from './release-rollback-evidence.mjs';
const sha=b=>createHash('sha256').update(b).digest('hex');
const h=c=>c.repeat(64);
const baselineCommit='6dd8a5f347b47b27447e3a9a257e3e65528a57bb';
const baselineManifestSha256=h('a');
const candidateManifestSha256=h('b');
const pins={baselineCommit,baselineManifestSha256,candidateManifestSha256,
  oldIndexSha256:h('c'),oldEntrySha256:h('d'),modernIndexSha256:h('e'),modernEntrySha256:h('f')};
function receipt(){
  return {schemaVersion:1,status:'bounded-pass',reason:'baseline-preserves-tested-wallet-and-recovery-fences',
    rollbackEligible:false,baselineCommit,baselineManifestSha256,
    oldIndexSha256:pins.oldIndexSha256,oldEntrySha256:pins.oldEntrySha256,
    modernIndexSha256:pins.modernIndexSha256,modernEntrySha256:pins.modernEntrySha256,
    results:[['legacy',19],['pending',10],['malformed',10],['retired',10]].map(([mode,checks])=>({mode,checks,syntheticOnly:true,oldWriteObserved:false})),
    ownedBrowsersCleaned:4,syntheticOnly:true,liveDeployment:false};
}
const line=r=>'BF704_BASELINE_COMPATIBILITY_BOUNDED_PASS '+JSON.stringify(r)+'\n';
const raw=r=>Buffer.from(line(r));
const verify=(r=receipt(),exit=0,p=pins)=>rollback.verifyRollbackProbeOutput(raw(r),exit,p);
test('binds exact bounded evidence to the candidate manifest without granting rollback eligibility',()=>{
 const r=receipt(),result=verify(r);
 assert.equal(result.status,'BOUNDED_ROLLBACK_EVIDENCE_NOT_RELEASE_APPROVAL');
 assert.equal(result.checks,49);assert.equal(result.candidateManifestSha256,candidateManifestSha256);
 assert.equal(result.probeOutputSha256,sha(raw(r)));assert.equal(result.rollbackEligible,false);
 assert.equal(result.liveDeployment,false);assert.equal(result.fieldDevice,'not-run');
});
test('rejects failing exit, missing or duplicate markers, contradictory result',()=>{
 for(const b of [Buffer.from(''),Buffer.from(line(receipt())+line(receipt())),
   Buffer.from(line(receipt())+'BF704_ROLLBACK_COMPATIBILITY_BLOCKED {}\n'),
   Buffer.from(line(receipt())+'BF704_ROLLBACK_PROBE_INCOMPLETE pending navigate\n'),
   Buffer.from(line(receipt())+'QA_OWNED_CLEANUP_FAILURE identity identity\n')]){
  assert.throws(()=>rollback.verifyRollbackProbeOutput(b,0,pins));
 }
 assert.throws(()=>verify(receipt(),2));
});
test('fails closed on a stale artifact, an untested state, or an overstated claim',()=>{
 for(const change of [{baselineManifestSha256:h('0')},{modernEntrySha256:h('0')},{oldIndexSha256:h('0')},
  {ownedBrowsersCleaned:3},{rollbackEligible:true},{syntheticOnly:false},{liveDeployment:true},{extra:'private-canary'}]){
   assert.throws(()=>verify({...receipt(),...change}));
 }
 for(const change of [{mode:'retired'},{checks:9},{syntheticOnly:false},{oldWriteObserved:true},{extra:1}]){
  const r=receipt();r.results[1]={...r.results[1],...change};assert.throws(()=>verify(r));
 }
 const r=receipt();r.results.pop();assert.throws(()=>verify(r));
 assert.throws(()=>verify(receipt(),0,{...pins,candidateManifestSha256:'not-a-pin'}));
 assert.throws(()=>verify(receipt(),0,{...pins,modernIndexSha256:pins.oldIndexSha256}));
});

function artifactFixture(t){
 const root=fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()),'bf-rollback-proof-'));
 t.after(()=>fs.rmSync(root,{recursive:true,force:true,maxRetries:4,retryDelay:100}));
 const current=path.join(root,'current'),baseline=path.join(root,'baseline'),candidateStage=path.join(root,'stage');
 const common={'favicon.svg':'<svg/>','manifest.webmanifest':'{}'};
 const oldFiles={...common,'index.html':'<html>old</html>','assets/index-Abcd_123.js':'export const x=1;'};
 const newFiles={...common,'index.html':'<html>new</html>','assets/index-Efgh_456.js':'export const x=2;'};
 const rows=files=>Object.entries(files).sort(([a],[b])=>a<b?-1:a>b?1:0).map(([p,v])=>({path:p,bytes:Buffer.byteLength(v),sha256:sha(v)}));
 const write=(dir,files)=>{for(const [n,v] of Object.entries(files)){const f=path.join(dir,n);fs.mkdirSync(path.dirname(f),{recursive:true});fs.writeFileSync(f,v);}};
 write(current,newFiles);write(baseline,oldFiles);
 const policy={schemaVersion:1,scope:'public-byte-baseline-not-license-approval',sourceInventorySha256:h('a'),files:rows(common)};
 const files=rows(newFiles),inventory={schemaVersion:1,status:'local-byte-match-not-release-approval',
   candidate:'b'.repeat(40),ciRevision:'c'.repeat(40),ciRun:1,ciJob:2,ciStatus:'tested-local',
   fieldDevice:'not-run',runtime:'v24.18.1',ciRuntime:'v24.18.1',lockfileSha256:h('d'),files,
   count:files.length,bytes:files.reduce((n,f)=>n+f.bytes,0),deployment:'not-run',rollback:'not-run'};
 const inv=Buffer.from(JSON.stringify(inventory));
 core.stagePinnedRelease(current,candidateStage,policy,inv,sha(inv));
 const candidateManifestBytes=fs.readFileSync(path.join(candidateStage,'release-manifest.json'));
 const old=rows(oldFiles),m={schemaVersion:1,scope:'local-baseline-rehearsal-not-deployment',files:old,
   count:old.length,bytes:old.reduce((n,f)=>n+f.bytes,0),sha256:sha(JSON.stringify(old))};
 const baselineManifestBytes=Buffer.from(JSON.stringify(m));
 return {current,baseline,oldFiles,newFiles,options:{policy,candidateStage,currentDistribution:current,
   candidateManifestBytes,candidateManifestSha256:sha(candidateManifestBytes),
   baselineDistribution:baseline,baselineManifestBytes,baselineManifestSha256:sha(baselineManifestBytes),baselineCommit}};
}
test('full tree proof derives entry hashes only from both independently pinned distributions',t=>{
 const f=artifactFixture(t),p=rollback.prepareRollbackPins(f.options);
 assert.equal(p.oldIndexSha256,sha(f.oldFiles['index.html']));
 assert.equal(p.modernEntrySha256,sha(f.newFiles['assets/index-Efgh_456.js']));
 assert.equal(p.candidateManifestSha256,f.options.candidateManifestSha256);
 assert.throws(()=>rollback.prepareRollbackPins({...f.options,baselineManifestSha256:h('0')}));
 assert.throws(()=>rollback.prepareRollbackPins({...f.options,baselineCommit:'0'.repeat(40)}));
});
test('full tree proof rejects drift outside the HTML entry and altered baseline metadata',t=>{
 const f=artifactFixture(t);
 const check=()=>rollback.prepareRollbackPins(f.options);
 check();
 const p=path.join(f.baseline,'favicon.svg');
 fs.writeFileSync(p,'<abc/>');
 assert.throws(check);
 fs.writeFileSync(p,f.oldFiles['favicon.svg']);
 const extra=path.join(f.current,'assets/extra-Abcd_123.js');
 fs.writeFileSync(extra,'export {};');
 assert.throws(check);
 fs.unlinkSync(extra);
 const m=JSON.parse(f.options.baselineManifestBytes);m.bytes++;
 const raw=Buffer.from(JSON.stringify(m));
 assert.throws(()=>rollback.prepareRollbackPins({...f.options,baselineManifestBytes:raw,baselineManifestSha256:sha(raw)}));
 check();
});
