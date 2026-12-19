import { loadProfileState, sameQuestProfile, STORAGE_KEY, type Profile, type ProfileLoadResult } from './progression';
import { readResultJournal, readQuarantinedResults, type CompletedWorkoutResult, type JournalEntry } from './workoutJournal';
import { createProfileDraft, TRANSACTION_EVIDENCE_PREFIX, TRANSACTION_LEGACY_AUX_KEY } from './profileTransactionSnapshot';
import { activeEvidence, evidenceFor, retainsSettled, type TransactionEvidence } from './profileTransactionOperations';
import { readPreparationState, type BoundWorkoutPreparation } from './profileTransactionSession';
import type { ExperimentalProfileStore, TransactionSnapshot } from './profileTransactionStore';
import { indexActivityHistory, visibleActivityHistory, type ActivityHistoryIndex } from './activityHistory';
import { classifyBackupBytes, type PreparedProgressBackup } from './progressBackup';
import { readLegacyAuxiliaryEvidence } from './profileTransactionMigration';
import { PROFILE_AUTHORITY_KEY, readProfileAuthority } from './profileAuthority';
import { CUTOVER_KEY, readCutoverMetadata } from './profileCutoverMetadata';

/** A single readback is the entire profile observation. No global legacy
 * wallet, Web Lock, or separate durable-journal read is permitted here. */
export interface TransactionalProfileView {
  revision:string;
  state:ProfileLoadResult;
  journalEntries:JournalEntry[];
  quarantined:ReturnType<typeof readQuarantinedResults>;
  preparations:BoundWorkoutPreparation[];
  parkedPreparations:BoundWorkoutPreparation[];
  evidence:TransactionEvidence[];
  status:'ready'|'recovery-required'|'pending-result'|'unavailable';
}
export function projectTransactionalView(snapshot:TransactionSnapshot):TransactionalProfileView {
  const draft=createProfileDraft(snapshot.entries,'partitioned');
  const state=loadProfileState(draft),journal=readResultJournal(draft),quarantined=readQuarantinedResults(draft);
  const prepared=readPreparationState(draft);
  const evidence:TransactionEvidence[]=[];
  const aux=draft.getItem(TRANSACTION_LEGACY_AUX_KEY);
  const authority=draft.getItem(PROFILE_AUTHORITY_KEY),cutover=draft.getItem(CUTOVER_KEY);
  let evidenceValid=(aux===null||readLegacyAuxiliaryEvidence(aux)!==null)&&
    (authority===null||readProfileAuthority(authority)?.phase==='active')&&
    (cutover===null||authority===null&&readCutoverMetadata(cutover)?.phase==='active');
  for(const {key} of snapshot.entries){
    if(!key.startsWith(TRANSACTION_EVIDENCE_PREFIX))continue;
    const row=evidenceFor(draft,key.slice(TRANSACTION_EVIDENCE_PREFIX.length));
    if(!row){evidenceValid=false;continue}
    evidence.push(row);
  }
  let status:TransactionalProfileView['status'];
  if(state.status==='unavailable'||journal.status!=='ready'||quarantined.status!=='ready'||
      prepared.status!=='ready'||!evidenceValid)status='unavailable';
  else if(state.status==='recovery-required'||!retainsSettled(draft,state))status='recovery-required';
  else if(!activeEvidence(draft,journal.entries)||journal.entries.length)status='pending-result';
  else status='ready';
  return {revision:snapshot.revision,state,journalEntries:journal.entries,quarantined,preparations:prepared.open,parkedPreparations:prepared.parked,evidence,status};
}
export async function readTransactionalActivity(store:ExperimentalProfileStore,profile:Profile,signal:AbortSignal):Promise<ActivityHistoryIndex>{
  const fallback=visibleActivityHistory(profile,true);
  try{
    const read=await store.read(signal);
    if(signal.aborted||read.status!=='ready')return fallback;
    const view=projectTransactionalView(read.snapshot);
    const raw=read.snapshot.entries.find(row=>row.key===STORAGE_KEY)?.raw;
    if(view.status==='unavailable'||view.status==='recovery-required')return fallback;
    if(raw===undefined)return view.state.status==='empty'&&!profile.workouts.length?visibleActivityHistory(profile):fallback;
    if(!sameQuestProfile(view.state.profile,profile))return fallback;
    return {...indexActivityHistory(raw,profile,{status:'ready',entries:view.evidence}),revision:read.snapshot.revision};
  }catch{return fallback}
}

/** Export is intentionally NOT the legacy manual-backup format. It includes
 * every exact private prepared/evidence row, which the legacy importer cannot
 * safely consume. Until a verified reverse/restore protocol exists, never
 * label it an importable complete backup. No auxiliary or network reads. */
export async function prepareTransactionalEvidence(store:ExperimentalProfileStore,profile:Profile,
  pendingResult:CompletedWorkoutResult|null,now=new Date()):Promise<PreparedProgressBackup>{
  const read=await store.read();
  const json=JSON.stringify({exportFormat:'bodyforge-transactional-evidence',exportSchemaVersion:1,
    exportedAt:now.toISOString(),complete:false,candidateOnly:true,
    authoritativeRead:read.status, snapshot:read.status==='ready'?read.snapshot:null,
    displayedProfile:profile, pendingResult});
  const byteLength=new Blob([json]).size;
  return {json,filename:'bodyforge-transactional-evidence-'+now.toISOString().replace(/[:.]/g,'-')+'.json',
    complete:false,byteLength,capacity:classifyBackupBytes(byteLength)};
}
