// Independent checkpoint-anchor protocol. No wallet activation or restoration.
// The caller must serialize seal/revoke with all participating wallet writes.
// Until that write fence is integrated, a seal is evidence, NOT freshness authority.
import {CUTOVER_DATABASE,readLegacyRetirement} from './profileCutoverMetadata';
import {handoverHash,handoverRevision} from './profileAuthority';
import {validProfileEpoch} from './profileEpoch';
import {inspectCutoverRecovery,type RecoveryBinding} from './profileCutoverRecovery';
import {normalizeRawSnapshot,sameRawSnapshot} from './profileTransactionSnapshot';
import type {ExperimentalProfileStore} from './profileTransactionStore';

export const RECOVERY_ANCHOR_DATABASE='bodyforge:cutover-recovery-anchor:v1';
export const RECOVERY_ANCHOR_MAX_UNITS=8192;
interface Evidence extends RecoveryBinding {
  readonly schemaVersion:1;
  readonly revision:string;
  readonly checkpointSha256:string;
  readonly activationSha256?:string;
  readonly initialProtection?:'v1-to-v2';
}
export interface FinalizedRecoveryAnchor extends RecoveryBinding {
  readonly schemaVersion:1;readonly revision:string;readonly state:'finalized';
  readonly reservation:string;readonly targetSha256:string;
}
export type RecoveryAnchor= FinalizedRecoveryAnchor|(Evidence&{readonly state:'sealed'|'revoked'})|
  (Evidence&{readonly state:'reserved';readonly reservationId:string;readonly targetGeneration:string});
const validRevision=(v:unknown):v is string=>handoverRevision(v)&&!v.endsWith(':0');
function evidence(value:unknown):Evidence|null{
  if(!value||typeof value!=='object'||Array.isArray(value))return null;
  const v=value as Record<string,unknown>;
  if(v.schemaVersion!==1||typeof v.retirement!=='string'||typeof v.origin!=='string'||
    !validRevision(v.revision)||!handoverHash(v.checkpointSha256))return null;
  const marker=readLegacyRetirement(v.retirement);
  if(!marker||marker.origin!==v.origin||v.revision.split(':')[0]!==marker.stagedRevision.split(':')[0])return null;
  if(marker.recoveryReservationId===undefined?v.activationSha256!==undefined:!handoverHash(v.activationSha256))return null;
  if(v.initialProtection!==undefined&&(v.initialProtection!=='v1-to-v2'||marker.recoveryReservationId!==undefined))return null;
  return {schemaVersion:1,origin:v.origin,retirement:v.retirement,revision:v.revision,checkpointSha256:v.checkpointSha256,
    ...(v.activationSha256===undefined?{}:{activationSha256:v.activationSha256 as string}),
    ...(v.initialProtection===undefined?{}:{initialProtection:'v1-to-v2' as const})};
}
export function readRecoveryAnchor(raw:unknown):RecoveryAnchor|null{
  try{
    if(typeof raw!=='string'||raw.length>RECOVERY_ANCHOR_MAX_UNITS)return null;
    const value=JSON.parse(raw);
    if(value?.state==='finalized')return readFinalizedAnchor(raw,value);
    const e=evidence(value);
    if(!e)return null;
    let result:RecoveryAnchor;
    if(value.state==='sealed'||value.state==='revoked')result={...e,state:value.state};
    else if(value.state==='reserved'&&validProfileEpoch(value.reservationId)&&validProfileEpoch(value.targetGeneration)&&
      value.targetGeneration!==e.revision.split(':')[0]&&value.reservationId!==value.targetGeneration)
      result={...e,state:'reserved',reservationId:value.reservationId,targetGeneration:value.targetGeneration};
    else return null;
    return JSON.stringify(result)===raw?Object.freeze(result):null;
  }catch{return null}
}
/** A finalization receipt retains the exact consumed reservation. It is
 * evidence of the new lineage, not a seal or permission to write/restore. */
function readFinalizedAnchor(raw:string,value:Record<string,unknown>):FinalizedRecoveryAnchor|null{
  if(value.schemaVersion!==1||typeof value.origin!=='string'||typeof value.retirement!=='string'||
    !validRevision(value.revision)||typeof value.reservation!=='string'||!handoverHash(value.targetSha256))return null;
  // Reject nested finalizations before parsing the embedded ordinary record.
  if(JSON.parse(value.reservation)?.state!=='reserved')return null;
  const old=readRecoveryAnchor(value.reservation);
  if(!old||old.state!=='reserved'||old.origin!==value.origin||value.revision!==old.targetGeneration+':1')return null;
  const a=readLegacyRetirement(old.retirement),b=readLegacyRetirement(value.retirement);
  if(!a||!b||a.id!==b.id||a.origin!==b.origin||a.sourceSha256!==b.sourceSha256||
    a.coreSha256!==b.coreSha256||b.stagedRevision!==old.targetGeneration+':0'||
    (b.recoveryReservationId!==undefined&&b.recoveryReservationId!==old.reservationId)||
    (a.recoveryReservationId!==undefined&&b.recoveryReservationId===undefined))return null;
  const result:FinalizedRecoveryAnchor={schemaVersion:1,origin:value.origin,retirement:value.retirement,
    revision:value.revision,state:'finalized',reservation:value.reservation,targetSha256:value.targetSha256};
  return JSON.stringify(result)===raw?Object.freeze(result):null;
}
function sameLine(a:RecoveryBinding,b:RecoveryBinding){return a.origin===b.origin&&a.retirement===b.retirement}
function sameCheckpoint(a:Evidence,b:Evidence){
  return sameLine(a,b)&&a.revision===b.revision&&a.checkpointSha256===b.checkpointSha256;
}
function later(a:string,b:string){
  const [ag,as]=a.split(':'),[bg,bs]=b.split(':');
  return ag===bg&&Number(as)>Number(bs);
}
export function allowedRecoveryAnchorTransition(before:RecoveryAnchor|null,after:RecoveryAnchor):boolean{
  // Finalization is private to the verified version-two coordinator.
  if(before?.state==='finalized'||after.state==='finalized')return false;
  if(!before){
    const original=readLegacyRetirement(after.retirement);
    return after.state==='sealed'&&!!original&&original.recoveryReservationId===undefined&&
      after.activationSha256===undefined&&after.initialProtection===undefined&&after.revision.split(':')[0]===original.stagedRevision.split(':')[0];
  }
  if(!sameLine(before,after)||before.activationSha256!==after.activationSha256||before.initialProtection!==after.initialProtection)return false;
  if(before.state==='sealed')return sameCheckpoint(before,after)&&(after.state==='revoked'||after.state==='reserved');
  if(before.state==='revoked')return after.state==='sealed'&&later(after.revision,before.revision);
  // A reserved anchor is terminal in this protocol version. Future activation
  // needs a separate target/readback contract, not another seed authorization.
  return false;
}
export interface RecoveryAnchorPlan {
  readonly kind:'seal'|'revoke'|'reserve';
  readonly before:string|null;
  readonly after:string;
}
const issued=new WeakSet<RecoveryAnchorPlan>();
function issue(kind:RecoveryAnchorPlan['kind'],before:string|null,after:RecoveryAnchor){
  const old=before===null?null:readRecoveryAnchor(before),raw=JSON.stringify(after),next=readRecoveryAnchor(raw);
  if((before!==null&&!old)||!next||!allowedRecoveryAnchorTransition(old,next))return blocked('transition');
  const plan=Object.freeze({kind,before,after:raw});issued.add(plan);return {status:'planned' as const,plan};
}
export function takeRecoveryAnchorPlan(plan:RecoveryAnchorPlan):boolean{
  // Exactly one apply attempt. Unknown commit outcomes require new observation.
  if(!issued.has(plan))return false;
  issued.delete(plan);return true;
}
type Blocked={status:'blocked';reason:string};
const blocked=(reason:string):Blocked=>({status:'blocked',reason});
export type AnchorPlanResult={status:'planned';plan:RecoveryAnchorPlan}|Blocked;
/** Compare the portable file against the exact currently readable V3 snapshot
 * twice. This is a point-in-time proof under the caller's exclusive lock, not
 * a claim that arbitrary historical binaries will revoke it before writing. */
export async function planRecoverySeal(source:Pick<ExperimentalProfileStore,'databaseName'|'read'>,
  json:string,binding:RecoveryBinding,before:string|null,decision:'seal'|'cancel',signal?:AbortSignal):Promise<AnchorPlanResult>{
  if(decision!=='seal'||signal?.aborted)return blocked('cancelled');
  try{
    if(source.databaseName!==CUTOVER_DATABASE)return blocked('source');
    const stableBinding=Object.freeze({origin:binding.origin,retirement:binding.retirement});
    const first=await source.read(signal);
    if(signal?.aborted||first.status!=='ready')return blocked('source');
    // Retain the actual first observation across asynchronous inspection.
    const firstRevision=first.snapshot.revision;
    const firstEntries=normalizeRawSnapshot(first.snapshot.entries,'partitioned');
    if(!firstEntries||!sameRawSnapshot(firstEntries,first.snapshot.entries))return blocked('source');
    const checked=await inspectCutoverRecovery(json,stableBinding,signal);
    if(checked.status!=='inspected')return blocked(checked.reason);
    if(firstRevision!==checked.snapshot.revision||!sameRawSnapshot(firstEntries,checked.snapshot.entries))
      return blocked('stale-file');
    const last=await source.read(signal);
    if(signal?.aborted||last.status!=='ready'||last.snapshot.revision!==checked.snapshot.revision||
      !sameRawSnapshot(last.snapshot.entries,checked.snapshot.entries))return blocked('source-changed');
    const previous=before===null?null:readRecoveryAnchor(before);
    const activation=previous&&previous.state!=='finalized'?previous.activationSha256:undefined;
    const protection=previous&&previous.state!=='finalized'?previous.initialProtection:undefined;
    return issue('seal',before,{schemaVersion:1,origin:stableBinding.origin,retirement:stableBinding.retirement,
      revision:checked.summary.revision,checkpointSha256:checked.summary.sha256,
      ...(activation===undefined?{}:{activationSha256:activation}),...(protection===undefined?{}:{initialProtection:protection}),state:'sealed'});
  }catch{return blocked('source')}
}
/** Revoke BEFORE a possible wallet mutation, even when that mutation may
 * ultimately reject. A lost acknowledgement must be treated as unknown. */
export function planRecoveryRevocation(before:string,decision:'revoke'|'cancel'):AnchorPlanResult{
  if(decision!=='revoke')return blocked('cancelled');
  const value=readRecoveryAnchor(before);
  if(!value||value.state!=='sealed')return blocked('transition');
  return issue('revoke',before,{...value,state:'revoked'});
}
/** File-based reservation is not a restore or a target write permit. Missing
 * primary database and protected-writer evidence must be verified by the
 * future coordinator before a wallet is recreated. */
export async function planRecoveryReservation(json:string,binding:RecoveryBinding,before:string,
  decision:'reserve'|'cancel',signal?:AbortSignal):Promise<AnchorPlanResult>{
  if(decision!=='reserve'||signal?.aborted)return blocked('cancelled');
  try{
    const anchor=readRecoveryAnchor(before);
    if(!anchor||anchor.state!=='sealed'||!sameLine(anchor,{...anchor,...binding}))return blocked('anchor');
    const checked=await inspectCutoverRecovery(json,binding,signal);
    if(checked.status!=='inspected')return blocked(checked.reason);
    if(signal?.aborted)return blocked('cancelled');
    if(checked.summary.revision!==anchor.revision||checked.summary.sha256!==anchor.checkpointSha256)
      return blocked('stale-file');
    const reservationId=crypto.randomUUID(),targetGeneration=crypto.randomUUID();
    return issue('reserve',before,{...anchor,state:'reserved',reservationId,targetGeneration});
  }catch{return blocked('reservation')}
}
