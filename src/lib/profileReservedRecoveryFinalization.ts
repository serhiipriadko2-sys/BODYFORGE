// Deterministic finalization evidence; never a wallet/anchor write permit.
import {readRecoveryAnchor} from './profileRecoveryAnchor';
import {readLegacyRetirement} from './profileCutoverMetadata';
import {classifyReservedRecoveryBinding} from './profileReservedRecoveryBinding';
import {normalizeLegacyTransactionCapture,type LegacyTransactionCapture} from './profileTransactionMigration';
import {PROFILE_REPLACEMENT_MARKER_KEY,STORAGE_KEY} from './progression';
import type {RecoveryBinding,RecoveryInspection} from './profileCutoverRecovery';
import type {TransactionSnapshot} from './profileTransactionStore';

async function digest(value:unknown,signal?:AbortSignal):Promise<string|null>{
  if(signal?.aborted)return null;
  try{
    const text=JSON.stringify(value);
    if(text.length>128*1024*1024)return null;
    const bytes=new TextEncoder().encode(text);
    if(bytes.length>128*1024*1024)return null;
    const hash=await crypto.subtle.digest('SHA-256',bytes);
    return signal?.aborted?null:Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('');
  }catch{return null}
}
export async function legacyCoreMatches(capture:LegacyTransactionCapture|null,retirement:string,signal?:AbortSignal){
  const marker=readLegacyRetirement(retirement),c=capture&&normalizeLegacyTransactionCapture(capture);
  if(!marker||!c||c.local.some(r=>r.key===PROFILE_REPLACEMENT_MARKER_KEY)||!c.local.some(r=>r.key===STORAGE_KEY))return false;
  return await digest({local:c.local,durable:c.durable},signal)===marker.coreSha256;
}
type Inspection=Extract<RecoveryInspection,{status:'inspected'}>;
type Classification={status:'prepared'|'finalized';beforeRaw:string;afterRaw:string;revision:string;
  reservationId:string;nextRetirement:string}|{status:'blocked';reason:string};
const blocked=(reason:string):Classification=>({status:'blocked',reason});
export async function classifyReservedFinalization(checked:Inspection,binding:RecoveryBinding,
  raw:string,target:TransactionSnapshot,signal?:AbortSignal):Promise<Classification>{
  if(signal?.aborted)return blocked('cancelled');
  try{
    const anchor=readRecoveryAnchor(raw);
    if(!anchor||anchor.state!=='reserved'&&anchor.state!=='finalized')return blocked('reservation');
    const beforeRaw=anchor.state==='reserved'?raw:anchor.reservation;
    const observation=classifyReservedRecoveryBinding(checked,binding,beforeRaw,target);
    if(observation.status==='blocked')return observation;
    if(observation.status!=='prepared')return blocked('target-not-prepared');
    const targetSha256=await digest(observation.after,signal);
    if(!targetSha256||signal?.aborted)return blocked('digest');
    const afterRaw=JSON.stringify({schemaVersion:1,origin:binding.origin,retirement:observation.nextRetirement,
      revision:observation.after.revision,state:'finalized',reservation:beforeRaw,targetSha256});
    if(readRecoveryAnchor(afterRaw)?.state!=='finalized')return blocked('finalization-record');
    if(anchor.state==='finalized'&&raw!==afterRaw)return blocked('finalization-conflict');
    return {status:anchor.state==='reserved'?'prepared':'finalized',beforeRaw,afterRaw,
      revision:observation.after.revision,reservationId:observation.reservationId,nextRetirement:observation.nextRetirement};
  }catch{return blocked('finalization-record')}
}
