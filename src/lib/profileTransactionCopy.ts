import { STORAGE_KEY, PROFILE_BACKUP_KEY } from './progression';
import { PROFILE_EPOCH_KEY, validProfileEpoch } from './profileEpoch';
import { normalizeRawSnapshot, sameRawSnapshot, TRANSACTION_EVIDENCE_PREFIX, TRANSACTION_PARKED_PREFIX, TRANSACTION_LEGACY_AUX_KEY } from './profileTransactionSnapshot';
import { projectTransactionalView } from './profileTransactionView';
import { inspectImportProfile } from './progressImportPreview';
import { indexActivityHistory } from './activityHistory';
import { resultJournalEntry } from './workoutJournal';
import type { ExperimentalProfileStore, TransactionSnapshot } from './profileTransactionStore';

const FORMAT='bodyforge-transactional-copy';
export const MAX_TRANSACTION_COPY_BYTES=128*1024*1024;
type BlockReason='unavailable'|'conflict'|'not-quiet'|'unsupported-history'|'invalid-format'|'capacity'|'digest-mismatch'|'cancelled';
type Blocked={status:'blocked';reason:BlockReason};
const blocked=(reason:BlockReason):Blocked=>({status:'blocked',reason});
interface Payload {
  readonly exportFormat:typeof FORMAT;
  readonly schemaVersion:1;
  readonly candidateOnly:true;
  readonly exportedAt:string;
  readonly snapshot:TransactionSnapshot;
}
export interface CandidateCopyPlan {
  readonly sourceRevision:string;
  readonly entries:TransactionSnapshot['entries'];
  readonly sha256:string;
  readonly candidateOnly:true;
}
const issued=new WeakSet<CandidateCopyPlan>();
export const isIssuedCandidateCopy=(plan:CandidateCopyPlan)=>issued.has(plan);
function validRevision(value:unknown):value is string{
  if(typeof value!=='string')return false;
  const [generation,sequence,...extra]=value.split(':');
  return !extra.length&&validProfileEpoch(generation)&&/^(0|[1-9][0-9]*)$/.test(sequence??'')&&
    Number.isSafeInteger(Number(sequence));
}
function payloadFor(snapshot:TransactionSnapshot,exportedAt:string):Payload|null{
  const entries=normalizeRawSnapshot(snapshot.entries,'partitioned');
  if(!entries||!sameRawSnapshot(entries,snapshot.entries)||!validRevision(snapshot.revision))return null;
  try{if(new Date(exportedAt).toISOString()!==exportedAt)return null}catch{return null}
  return {exportFormat:FORMAT,schemaVersion:1,candidateOnly:true,exportedAt,
    snapshot:Object.freeze({revision:snapshot.revision,entries})};
}

/** This narrow restorable format is only for a quiet, fully accounted
 * candidate. Opaque/unresolved rows remain available via evidence export.
 * Parked preparation originals are copied exactly, not counted as paid
 * workouts. Open tickets and active results still block a verified copy. */
export function copyEligibility(snapshot:TransactionSnapshot):BlockReason|null{
  try{
    const view=projectTransactionalView(snapshot);
    if(view.status!=='ready'||view.state.status!=='ready'||view.preparations.length||
      view.journalEntries.length||view.quarantined.entries.length)return 'not-quiet';
    if(snapshot.entries.some(row=>![STORAGE_KEY,PROFILE_BACKUP_KEY,PROFILE_EPOCH_KEY,TRANSACTION_LEGACY_AUX_KEY].includes(row.key)&&
      !row.key.startsWith(TRANSACTION_EVIDENCE_PREFIX)&&!row.key.startsWith(TRANSACTION_PARKED_PREFIX)))return 'not-quiet';
    // A parked ticket must not contradict a paid identity even if a legacy
    // wallet has no corresponding terminal evidence row.
    const paidIds=new Set([...(view.state.profile.creditedWorkoutIds??[]),...view.state.profile.workouts.map(w=>w.id)]);
    if(view.parkedPreparations.some(p=>p.session.profileId===view.state.profile.profileId&&paidIds.has(p.session.sessionId)))
      return 'unsupported-history';
    const raw=view.state.revision;
    const backup=snapshot.entries.find(row=>row.key===PROFILE_BACKUP_KEY)?.raw;
    if(!raw||!inspectImportProfile(raw)||(backup!==undefined&&!inspectImportProfile(backup)))return 'unsupported-history';
    const paid=new Set(view.state.profile.creditedWorkoutIds??[]);
    for(const row of view.evidence){
      if(row.state!=='settled')return 'not-quiet';
      const original=resultJournalEntry(JSON.parse(row.raw));
      if(!original?.result||original.key!==row.key||original.raw!==row.raw||
        original.result.profileId!==view.state.profile.profileId||!paid.has(original.result.sessionId))
        return 'unsupported-history';
    }
    const coverage=indexActivityHistory(raw,view.state.profile,{status:'ready',entries:view.evidence});
    return coverage.complete?null:'unsupported-history';
  }catch{return 'unsupported-history'}
}
async function sha256(text:string):Promise<string|null>{
  try{
    if(text.length>MAX_TRANSACTION_COPY_BYTES)return null;
    const bytes=new TextEncoder().encode(text);
    if(bytes.byteLength>MAX_TRANSACTION_COPY_BYTES)return null;
    const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
    return Array.from(digest,b=>b.toString(16).padStart(2,'0')).join('');
  }catch{return null}
}
export type CopyExport={status:'ready';json:string;sha256:string;sourceRevision:string;byteLength:number}|Blocked;
/** A point-in-time copy, not a cutover authorization or authenticity proof.
 * Expected revision is taken from the UI; a newer snapshot is not substituted. */
export async function exportCandidateCopy(store:ExperimentalProfileStore,expectedRevision:string,
  signal?:AbortSignal,now=new Date()):Promise<CopyExport>{
  try{
    if(signal?.aborted)return blocked('cancelled');
    const read=await store.read(signal);
    if(signal?.aborted)return blocked('cancelled');
    if(read.status!=='ready')return blocked('unavailable');
    if(read.snapshot.revision!==expectedRevision)return blocked('conflict');
    const payload=payloadFor(read.snapshot,now.toISOString());
    if(!payload)return blocked('invalid-format');
    const issue=copyEligibility(payload.snapshot);
    if(issue)return blocked(issue);
    const digest=await sha256(JSON.stringify(payload));
    if(signal?.aborted)return blocked('cancelled');
    if(!digest)return blocked('capacity');
    const json=JSON.stringify({...payload,sha256:digest}),byteLength=new Blob([json]).size;
    return byteLength<=MAX_TRANSACTION_COPY_BYTES?{status:'ready',json,sha256:digest,sourceRevision:expectedRevision,byteLength}:blocked('capacity');
  }catch{return blocked('unavailable')}
}
export type CopyInspection={status:'planned';plan:CandidateCopyPlan}|Blocked;
/** Check exact generated JSON, SHA-256 and semantic paid-history proof.
 * SHA-256 detects accidental corruption, not an attacker who can recompute it.
 * The issued immutable plan is required for a separate, explicit copy action. */
export async function inspectCandidateCopy(json:string,signal?:AbortSignal):Promise<CopyInspection>{
  try{
    if(signal?.aborted)return blocked('cancelled');
    if(typeof json!=='string'||json.length>MAX_TRANSACTION_COPY_BYTES||new Blob([json]).size>MAX_TRANSACTION_COPY_BYTES)
      return blocked('capacity');
    const data=JSON.parse(json) as Payload&{sha256:string};
    if(!data||data.exportFormat!==FORMAT||data.schemaVersion!==1||data.candidateOnly!==true||
      typeof data.exportedAt!=='string'||!data.snapshot||typeof data.sha256!=='string'||
      !/^[a-f0-9]{64}$/.test(data.sha256))return blocked('invalid-format');
    const payload=payloadFor(data.snapshot,data.exportedAt);
    if(!payload||JSON.stringify({...payload,sha256:data.sha256})!==json)return blocked('invalid-format');
    const digest=await sha256(JSON.stringify(payload));
    if(signal?.aborted)return blocked('cancelled');
    if(!digest)return blocked('unavailable');
    if(digest!==data.sha256)return blocked('digest-mismatch');
    const issue=copyEligibility(payload.snapshot);
    if(issue)return blocked(issue);
    const plan=Object.freeze({sourceRevision:payload.snapshot.revision,entries:payload.snapshot.entries,
      sha256:digest,candidateOnly:true as const});
    issued.add(plan);
    return {status:'planned',plan};
  }catch{return blocked('invalid-format')}
}
