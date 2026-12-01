import { normalizeLegacyTransactionCapture, planLegacyProfileTransaction, type LegacyTransactionCapture,
  type LegacyTransactionPlan } from './profileTransactionMigration';
import { copyEligibility } from './profileTransactionCopy';
import { sameRawSnapshot } from './profileTransactionSnapshot';
import type { ExperimentalProfileStore } from './profileTransactionStore';

const FORMAT='bodyforge-legacy-transfer';
export const MAX_LEGACY_TRANSFER_BYTES=32*1024*1024;
type BlockReason='invalid-source'|'source-changed'|'capacity'|'cancelled'|'invalid-format'|'digest-mismatch'|'unavailable';
type Blocked={status:'blocked';reason:BlockReason};
const blocked=(reason:BlockReason):Blocked=>({status:'blocked',reason});
interface Payload {
  readonly exportFormat:typeof FORMAT;
  readonly schemaVersion:1;
  readonly candidateOnly:true;
  readonly exportedAt:string;
  readonly capture:LegacyTransactionCapture;
}
export interface LegacyTransferPlan {
  readonly source:LegacyTransactionCapture;
  readonly migration:LegacyTransactionPlan;
  readonly sourceDigest:string;
  readonly candidateOnly:true;
}
const issued=new WeakSet<LegacyTransferPlan>();
export type LegacyTransferExport={status:'ready';json:string;sha256:string;byteLength:number}|Blocked;
export type LegacyTransferInspection={status:'planned';plan:LegacyTransferPlan}|
  {status:'evidence-only';reason:string;sha256:string}|Blocked;

function payload(capture:LegacyTransactionCapture,exportedAt:string):Payload|null{
  const exact=normalizeLegacyTransactionCapture(capture);
  if(!exact||typeof exportedAt!=='string')return null;
  try{if(new Date(exportedAt).toISOString()!==exportedAt)return null}catch{return null}
  return {exportFormat:FORMAT,schemaVersion:1,candidateOnly:true,exportedAt,capture:exact};
}
async function digest(text:string):Promise<string|null>{
  if(text.length>MAX_LEGACY_TRANSFER_BYTES)return null;
  const bytes=new TextEncoder().encode(text);
  if(bytes.byteLength>MAX_LEGACY_TRANSFER_BYTES)return null;
  const hash=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
  return Array.from(hash,b=>b.toString(16).padStart(2,'0')).join('');
}
/** Two matching observations are a point-in-time file, not proof old clients
 * are stopped. Even nonmigratable originals remain exportable as evidence. */
export async function exportLegacyTransfer(first:LegacyTransactionCapture,second:LegacyTransactionCapture,
  signal?:AbortSignal,now=new Date()):Promise<LegacyTransferExport>{
  try{
    if(signal?.aborted)return blocked('cancelled');
    const a=payload(first,now.toISOString()),b=payload(second,now.toISOString());
    if(!a||!b)return blocked('invalid-source');
    const canonical=JSON.stringify(a);
    if(canonical!==JSON.stringify(b))return blocked('source-changed');
    const sha256=await digest(canonical);
    if(signal?.aborted)return blocked('cancelled');
    if(!sha256)return blocked('capacity');
    const json=JSON.stringify({...a,sha256}),byteLength=new Blob([json]).size;
    return byteLength<=MAX_LEGACY_TRANSFER_BYTES?{status:'ready',json,sha256,byteLength}:blocked('capacity');
  }catch{return blocked('unavailable')}
}
/** Strict generated JSON, digest, semantic migration proof. No source or
 * destination reads, no activation, no inference that the file is current. */
export async function inspectLegacyTransfer(json:string,signal?:AbortSignal):Promise<LegacyTransferInspection>{
  try{
    if(signal?.aborted)return blocked('cancelled');
    if(typeof json!=='string'||json.length>MAX_LEGACY_TRANSFER_BYTES||new Blob([json]).size>MAX_LEGACY_TRANSFER_BYTES)
      return blocked('capacity');
    const data=JSON.parse(json) as Payload&{sha256:string};
    if(!data||data.exportFormat!==FORMAT||data.schemaVersion!==1||data.candidateOnly!==true||
      typeof data.sha256!=='string'||!/^[a-f0-9]{64}$/.test(data.sha256))return blocked('invalid-format');
    const body=payload(data.capture,data.exportedAt);
    if(!body||JSON.stringify({...body,sha256:data.sha256})!==json)return blocked('invalid-format');
    const sha256=await digest(JSON.stringify(body));
    if(signal?.aborted)return blocked('cancelled');
    if(!sha256)return blocked('capacity');
    if(sha256!==data.sha256)return blocked('digest-mismatch');
    const planned=await planLegacyProfileTransaction(body.capture,body.capture,{retainAuxiliaryFromDigest:sha256});
    if(signal?.aborted)return blocked('cancelled');
    if(planned.status!=='planned')return {status:'evidence-only',reason:planned.reason,sha256};
    // A file has no live source revision. This sentinel is used only for the
    // pure view/coverage check and is never passed to a storage operation.
    const issue=copyEligibility({revision:'file-preview',entries:planned.plan.entries});
    if(issue)return {status:'evidence-only',reason:issue,sha256};
    const plan=Object.freeze({source:body.capture,migration:planned.plan,sourceDigest:sha256,candidateOnly:true as const});
    issued.add(plan);
    return {status:'planned',plan};
  }catch{return blocked('invalid-format')}
}
export type LegacyTransferRestore={status:'verified';revision:string;rows:number}|
  {status:'cancelled'|'invalid-plan'|'conflict'|'unconfirmed'};
/** An explicit file copy, never a migration activation. The destination must
 * be an empty separate candidate namespace. Exact logical readback includes
 * the inert auxiliary originals. A commit with unknown outcome is not retried. */
export async function restoreLegacyTransfer(target:ExperimentalProfileStore,plan:LegacyTransferPlan,
  decision:'copy'|'cancel'):Promise<LegacyTransferRestore>{
  if(decision!=='copy')return {status:'cancelled'};
  if(!issued.has(plan))return {status:'invalid-plan'};
  if(!/^bodyforge:experimental-profile:v[123]:[a-z0-9][a-z0-9-]{0,63}$/.test(target.databaseName))
    return {status:'invalid-plan'};
  try{
    const result=await target.initializeMigration(plan.migration,plan.source,'copy');
    if(result.status==='conflict')return {status:'conflict'};
    if(result.status!=='committed')return {status:'unconfirmed'};
    const read=await target.read();
    return read.status==='ready'&&read.snapshot.revision===result.revision&&
      sameRawSnapshot(read.snapshot.entries,plan.migration.entries)
      ?{status:'verified',revision:result.revision,rows:read.snapshot.entries.length}:{status:'unconfirmed'};
  }catch{return {status:'unconfirmed'}}
}
