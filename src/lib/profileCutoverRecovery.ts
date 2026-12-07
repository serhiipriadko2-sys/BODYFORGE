// A portable, exact, point-in-time checkpoint; never an authority or write permit.
import {CUTOVER_DATABASE,CUTOVER_KEY,readCutoverMetadata,readLegacyRetirement,retirementFor} from './profileCutoverMetadata';
import {handoverDate,handoverHash,handoverRevision} from './profileAuthority';
import {copyEligibility,MAX_TRANSACTION_COPY_BYTES} from './profileTransactionCopy';
import {normalizeRawSnapshot,sameRawSnapshot} from './profileTransactionSnapshot';
import {projectTransactionalView} from './profileTransactionView';
import {getProfileTotals} from './progression';
import type {ExperimentalProfileStore,TransactionSnapshot} from './profileTransactionStore';

export const CUTOVER_RECOVERY_FORMAT='bodyforge-v3-recovery-checkpoint';
export const MAX_CUTOVER_RECOVERY_BYTES=MAX_TRANSACTION_COPY_BYTES;
export interface RecoveryBinding {readonly origin:string;readonly retirement:string}
export interface RecoverySummary {
  readonly revision:string;readonly exportedAt:string;readonly rows:number;
  readonly coins:number;readonly xp:number;readonly workouts:number;readonly parked:number;
  readonly sha256:string;readonly freshness:'unknown';
}
interface Payload {
  readonly exportFormat:typeof CUTOVER_RECOVERY_FORMAT;
  readonly schemaVersion:1;
  readonly purpose:'inspection-only';
  readonly origin:string;
  readonly retirement:string;
  readonly exportedAt:string;
  readonly snapshot:TransactionSnapshot;
}
type Blocked={status:'blocked';reason:string};
const blocked=(reason:string):Blocked=>({status:'blocked',reason});
const object=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const size=(text:string)=>new Blob([text]).size;
function validBinding(b:RecoveryBinding){
  const retired=readLegacyRetirement(b.retirement);
  return !!retired&&retired.origin===b.origin;
}
function payloadFor(value:unknown,at:unknown,b:RecoveryBinding):Payload|null{
  if(!validBinding(b)||!object(value)||!handoverRevision(value.revision)||!handoverDate(at))return null;
  const entries=normalizeRawSnapshot(value.entries,'partitioned');
  if(!entries||!Array.isArray(value.entries)||!sameRawSnapshot(entries,value.entries))return null;
  const row=entries.find(x=>x.key===CUTOVER_KEY);
  const meta=row&&readCutoverMetadata(row.raw);
  if(!meta||meta.phase!=='active'||meta.origin!==b.origin||
    value.revision.split(':')[0]!==meta.stagedRevision.split(':')[0]||value.revision.endsWith(':0')||
    JSON.stringify(retirementFor(meta,meta.stagedRevision))!==b.retirement)return null;
  return {exportFormat:CUTOVER_RECOVERY_FORMAT,schemaVersion:1,purpose:'inspection-only',
    origin:b.origin,retirement:b.retirement,exportedAt:at,snapshot:Object.freeze({revision:value.revision,entries})};
}
function summaryFor(payload:Payload,sha256:string):RecoverySummary|Blocked{
  // Exactly one authority row has already been checked. The existing quiet
  // copy contract checks the remaining paid identities, journal and evidence.
  const snapshot={revision:payload.snapshot.revision,entries:payload.snapshot.entries.filter(x=>x.key!==CUTOVER_KEY)};
  const issue=copyEligibility(snapshot);
  if(issue)return blocked(issue);
  const view=projectTransactionalView(snapshot);
  if(view.status!=='ready'||view.state.status!=='ready')return blocked('history');
  const p=view.state.profile;
  return Object.freeze({revision:snapshot.revision,exportedAt:payload.exportedAt,rows:payload.snapshot.entries.length,
    coins:p.coins,xp:p.xp,workouts:getProfileTotals(p).workouts,parked:view.parkedPreparations.length,
    sha256,freshness:'unknown'});
}
async function digest(text:string,signal?:AbortSignal):Promise<string|null>{
  if(signal?.aborted||text.length>MAX_CUTOVER_RECOVERY_BYTES)return null;
  const bytes=new TextEncoder().encode(text);
  if(bytes.byteLength>MAX_CUTOVER_RECOVERY_BYTES)return null;
  const result=await crypto.subtle.digest('SHA-256',bytes);
  return signal?.aborted?null:Array.from(new Uint8Array(result),n=>n.toString(16).padStart(2,'0')).join('');
}
export type RecoveryInspection={status:'inspected';summary:RecoverySummary; snapshot:TransactionSnapshot}|Blocked;
export type RecoveryExport={status:'ready';json:string;byteLength:number;summary:RecoverySummary}|Blocked;
/** Verification is deliberately independent of the primary database. The
 * surviving retirement marker binds the lineage, not the latest revision.
 * A valid older file remains valid evidence, never automatic rollback. */
export async function inspectCutoverRecovery(json:string,binding:RecoveryBinding,signal?:AbortSignal):Promise<RecoveryInspection>{
  try{
    if(signal?.aborted)return blocked('cancelled');
    if(!validBinding(binding))return blocked('binding');
    if(typeof json!=='string'||json.length>MAX_CUTOVER_RECOVERY_BYTES||size(json)>MAX_CUTOVER_RECOVERY_BYTES)return blocked('capacity');
    const value:unknown=JSON.parse(json);
    if(!object(value)||value.exportFormat!==CUTOVER_RECOVERY_FORMAT||value.schemaVersion!==1||
      value.purpose!=='inspection-only'||!handoverHash(value.sha256))return blocked('invalid-format');
    if(value.origin!==binding.origin||value.retirement!==binding.retirement)return blocked('binding');
    const payload=payloadFor(value.snapshot,value.exportedAt,binding);
    if(!payload||JSON.stringify({...payload,sha256:value.sha256})!==json)return blocked('invalid-format');
    const sha=await digest(JSON.stringify(payload),signal);
    if(signal?.aborted)return blocked('cancelled');
    if(!sha)return blocked('capacity');
    if(sha!==value.sha256)return blocked('digest-mismatch');
    const summary=summaryFor(payload,sha);
    if('status' in summary)return summary;
    return {status:'inspected',summary,snapshot:payload.snapshot};
  }catch{return blocked('invalid-format')}
}
/** Read twice around hashing, never substitute a newer revision or issue a
 * restore plan. Freshness after download and device-loss durability are
 * intentionally not claimed. Only an already selected V3 wallet is accepted. */
export async function exportCutoverRecovery(store:Pick<ExperimentalProfileStore,'databaseName'|'read'>,
  expectedRevision:string,binding:RecoveryBinding,signal?:AbortSignal,now=new Date()):Promise<RecoveryExport>{
  try{
    if(signal?.aborted)return blocked('cancelled');
    // Pin the requested lineage and timestamp before asynchronous storage reads.
    const stableBinding=Object.freeze({origin:binding.origin,retirement:binding.retirement});
    if(store.databaseName!==CUTOVER_DATABASE||!validBinding(stableBinding))return blocked('binding');
    const exportedAt=now.toISOString();
    const first=await store.read(signal);
    if(signal?.aborted)return blocked('cancelled');
    if(first.status!=='ready')return blocked('unavailable');
    if(first.snapshot.revision!==expectedRevision)return blocked('conflict');
    const payload=payloadFor(first.snapshot,exportedAt,stableBinding);
    if(!payload)return blocked('binding');
    // Reject non-quiet or disputed history before allocating the full export.
    const semantic=summaryFor(payload,'');
    if('status' in semantic)return semantic;
    const sha=await digest(JSON.stringify(payload),signal);
    if(signal?.aborted)return blocked('cancelled');
    if(!sha)return blocked('capacity');
    const json=JSON.stringify({...payload,sha256:sha}),byteLength=size(json);
    if(byteLength>MAX_CUTOVER_RECOVERY_BYTES)return blocked('capacity');
    const second=await store.read(signal);
    if(signal?.aborted)return blocked('cancelled');
    if(second.status!=='ready'||second.snapshot.revision!==expectedRevision||
      !sameRawSnapshot(second.snapshot.entries,payload.snapshot.entries))return blocked('conflict');
    return {status:'ready',json,byteLength,summary:Object.freeze({...semantic,sha256:sha})};
  }catch{return blocked('unavailable')}
}
