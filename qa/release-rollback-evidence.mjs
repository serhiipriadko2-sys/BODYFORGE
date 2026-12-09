// BF-704: bounded compatibility evidence, never authority to deploy or roll back.
import {createHash} from 'node:crypto';
import {BoundaryError,verifyPinnedDistribution,verifyStagedRelease} from './release-artifact-core.mjs';

const sha=b=>createHash('sha256').update(b).digest('hex');
const digest=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const commit=x=>typeof x==='string'&&/^[a-f0-9]{40}$/.test(x);
const fields=(x,keys)=>x!==null&&typeof x==='object'&&!Array.isArray(x)&&
  Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const need=(ok,code)=>{if(!ok)throw new BoundaryError(code)};
const modeCounts=[['legacy',19],['pending',10],['malformed',10],['retired',10]];
const marker='BF704_BASELINE_COMPATIBILITY_BOUNDED_PASS ';
const baselineRevision='6dd8a5f347b47b27447e3a9a257e3e65528a57bb';
function parseBytes(bytes,pin,code){
  need(Buffer.isBuffer(bytes)&&bytes.length>0&&bytes.length<=1024*1024&&digest(pin)&&sha(bytes)===pin,code);
  try{return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}
  catch{throw new BoundaryError(code)}
}
function htmlAndEntry(tree){
  const html=tree.files.find(x=>x.path==='index.html');
  const js=tree.files.filter(x=>/^assets\/index-[A-Za-z0-9_-]{8}\.js$/.test(x.path));
  need(html&&js.length===1,'ROLLBACK_BUILD_ENTRY_INVALID');
  return [html.sha256,js[0].sha256];
}

// The two distribution trees are independently checked in full, rather
// than treating the two entry hashes in the browser receipt as full proof.
// The caller supplies separately trusted pins, not self-derived approval.
export function prepareRollbackPins({policy,candidateStage,currentDistribution,candidateManifestBytes,
  candidateManifestSha256,baselineDistribution,baselineManifestBytes,baselineManifestSha256,baselineCommit}){
  need(baselineCommit===baselineRevision,'ROLLBACK_BASELINE_REVISION_INVALID');
  const stage=verifyStagedRelease(candidateStage,policy,candidateManifestBytes,candidateManifestSha256);
  const current=verifyPinnedDistribution(currentDistribution,policy,stage.files.filter(f=>f.path!=='build-info.json'));
  const m=parseBytes(baselineManifestBytes,baselineManifestSha256,'ROLLBACK_BASELINE_MANIFEST_INVALID');
  need(fields(m,['schemaVersion','scope','files','count','bytes','sha256'])&&m.schemaVersion===1&&
    m.scope==='local-baseline-rehearsal-not-deployment'&&Array.isArray(m.files)&&
    m.count===m.files.length&&digest(m.sha256)&&sha(JSON.stringify(m.files))===m.sha256,
    'ROLLBACK_BASELINE_MANIFEST_INVALID');
  const baseline=verifyPinnedDistribution(baselineDistribution,policy,m.files);
  need(m.count===baseline.count&&m.bytes===baseline.bytes,'ROLLBACK_BASELINE_MANIFEST_INVALID');
  const [oldIndexSha256,oldEntrySha256]=htmlAndEntry(baseline);
  const [modernIndexSha256,modernEntrySha256]=htmlAndEntry(current);
  need(oldIndexSha256!==modernIndexSha256&&oldEntrySha256!==modernEntrySha256,'ROLLBACK_SAME_BUILD');
  return {baselineCommit,baselineManifestSha256,candidateManifestSha256,
    oldIndexSha256,oldEntrySha256,modernIndexSha256,modernEntrySha256};
}

export function verifyRollbackProbeOutput(raw,exit,pins){
  const pinKeys=['baselineCommit','baselineManifestSha256','candidateManifestSha256',
    'oldIndexSha256','oldEntrySha256','modernIndexSha256','modernEntrySha256'];
  need(fields(pins,pinKeys)&&commit(pins.baselineCommit)&&pins.baselineCommit===baselineRevision&&
    pinKeys.slice(1).every(k=>digest(pins[k]))&&pins.oldIndexSha256!==pins.modernIndexSha256&&
    pins.oldEntrySha256!==pins.modernEntrySha256&&pins.baselineManifestSha256!==pins.candidateManifestSha256,
    'ROLLBACK_PINS_INVALID');
  need(exit===0&&Buffer.isBuffer(raw)&&raw.length>0&&raw.length<=1024*1024,'ROLLBACK_PROBE_FAILED');
  let lines;
  try{lines=new TextDecoder('utf-8',{fatal:true}).decode(raw).split(/\r?\n/);}
  catch{throw new BoundaryError('ROLLBACK_PROBE_OUTPUT_INVALID')}
  need(!lines.some(l=>/^(?:BF704_ROLLBACK_COMPATIBILITY_BLOCKED|BF704_ROLLBACK_PROBE_INCOMPLETE|QA_OWNED_CLEANUP_FAILURE)(?:\s|$)/.test(l)),
    'ROLLBACK_PROBE_CONTRADICTION');
  const matches=lines.filter(l=>l.startsWith(marker));
  need(matches.length===1,'ROLLBACK_PROBE_MARKER_INVALID');
  let r;
  try{r=JSON.parse(matches[0].slice(marker.length));}catch{throw new BoundaryError('ROLLBACK_PROBE_OUTPUT_INVALID')}
  const keys=['schemaVersion','status','reason','rollbackEligible','baselineCommit','baselineManifestSha256',
    'oldIndexSha256','oldEntrySha256','modernIndexSha256','modernEntrySha256','results','ownedBrowsersCleaned','syntheticOnly','liveDeployment'];
  need(fields(r,keys)&&r.schemaVersion===1&&r.status==='bounded-pass'&&
    r.reason==='baseline-preserves-tested-wallet-and-recovery-fences'&&r.rollbackEligible===false&&
    pinKeys.filter(k=>k!=='candidateManifestSha256').every(k=>r[k]===pins[k])&&
    r.ownedBrowsersCleaned===modeCounts.length&&r.syntheticOnly===true&&r.liveDeployment===false&&
    Array.isArray(r.results)&&r.results.length===modeCounts.length,'ROLLBACK_PROBE_RECEIPT_INVALID');
  for(const [i,[mode,checks]] of modeCounts.entries()){
    const s=r.results[i];
    need(fields(s,['mode','checks','syntheticOnly','oldWriteObserved'])&&s.mode===mode&&s.checks===checks&&
      s.syntheticOnly===true&&s.oldWriteObserved===false,'ROLLBACK_PROBE_STATE_INVALID');
  }
  return {schemaVersion:1,status:'BOUNDED_ROLLBACK_EVIDENCE_NOT_RELEASE_APPROVAL',...pins,
    checks:modeCounts.reduce((n,[,c])=>n+c,0),probeOutputSha256:sha(raw),ownedBrowsersCleaned:r.ownedBrowsersCleaned,
    rollbackEligible:false,syntheticOnly:true,fieldDevice:'not-run',liveDeployment:false,
    serviceWorker:'not-run',indexedDBMigration:'not-run',transactionalCutover:'not-run'};
}
