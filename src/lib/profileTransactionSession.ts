import { loadProfileState, type ProfileLoadResult } from './progression';
import { readProfileEpoch, sessionMatchesEpoch, validProfileEpoch } from './profileEpoch';
import { prepareWorkoutSession, readResultJournal, resultJournalEntry, resultQuarantineKey, RESULT_JOURNAL_PREFIX, type CompletedWorkoutResult,
  type WorkoutSession, type WorkoutJournalPort } from './workoutJournal';
import { activeEvidence, evidenceFor, retainsSettled, evidenceKey } from './profileTransactionOperations';
import { TRANSACTION_PREPARED_PREFIX, TRANSACTION_PARKED_PREFIX } from './profileTransactionSnapshot';
import type { ExperimentalProfileStore, TransactionResult, DraftDecision } from './profileTransactionStore';
import type { WorkoutMode } from './game';
import type { ExerciseId } from './trainingCatalog';

/** Prepared context is a receipt from the transaction, not client-supplied authority.
 * The exact same immutable record must exist before a new completion is staged. */
export interface BoundWorkoutPreparation {
  readonly schemaVersion: 1;
  readonly session: Readonly<WorkoutSession>;
  readonly baseProfileRaw: string;
  readonly epoch: string | null;
}
type PrepareResult = { status:'ready'; state:ProfileLoadResult; preparation:BoundWorkoutPreparation } |
  { status:'unavailable'|'conflict'|'recovery-required'|'preparation-limit'; state:ProfileLoadResult };
export type BoundStageStatus = 'staged'|'already-settled'|'already-quarantined'|'invalid';
const preparedKey = (sessionId:string) => TRANSACTION_PREPARED_PREFIX+encodeURIComponent(sessionId);
const parkedKey = (sessionId:string) => TRANSACTION_PARKED_PREFIX+encodeURIComponent(sessionId);
const resultKey = (sessionId:string) => RESULT_JOURNAL_PREFIX+encodeURIComponent(sessionId);
function sameSession(a:WorkoutSession,b:WorkoutSession) {
  return a.schemaVersion===b.schemaVersion && a.profileId===b.profileId && a.sessionId===b.sessionId &&
    a.mode===b.mode && a.floor===b.floor && (a.exerciseId??'squat')===(b.exerciseId??'squat');
}
function preparationRaw(value:BoundWorkoutPreparation):string|null {
  try {
    if (!value || value.schemaVersion!==1 || typeof value.baseProfileRaw!=='string' ||
        (value.epoch!==null && !validProfileEpoch(value.epoch))) return null;
    const s=value.session;
    if (!s || s.schemaVersion!==1 || !sessionMatchesEpoch(s.sessionId,value.epoch) ||
        (value.epoch===null && s.sessionId.startsWith('epoch:'))) return null;
    const exerciseId=s.exerciseId??'squat';
    const sample=resultJournalEntry({...s, durationMs:65000, finishedAt:'2000-01-01T00:00:00.000Z',
      repetitions:exerciseId==='plank'?0:20, ...(exerciseId==='plank'?{holdSeconds:30}:{})});
    if (!sample?.result || !sameSession(sample.result,s)) return null;
    // The full raw baseline is evidence. The ticket is never reconstructed from
    // the current wallet after another tab has changed its balance or floor.
    const decoded=JSON.parse(value.baseProfileRaw);
    if (!decoded || decoded.profileId!==s.profileId) return null;
    return JSON.stringify({schemaVersion:1,session:{schemaVersion:1,profileId:s.profileId,
      sessionId:s.sessionId,mode:s.mode,floor:s.floor,...(s.exerciseId!==undefined?{exerciseId:s.exerciseId}:{})},
      baseProfileRaw:value.baseProfileRaw,epoch:value.epoch});
  } catch { return null; }
}
export const MAX_OPEN_PREPARATIONS=32;

export function prepareBoundWorkout(store:ExperimentalProfileStore,revision:string,mode:WorkoutMode,
  exerciseId:ExerciseId='squat',signal?:AbortSignal):Promise<TransactionResult<PrepareResult>> {
  return store.transact<PrepareResult>(revision,port=>{
    const prior=loadProfileState(port);
    const reject=(status: 'unavailable'|'conflict'|'recovery-required'|'preparation-limit'='unavailable') =>
      ({commit:false,value:{status,state:prior}});
    if (prior.status==='unavailable'||prior.status==='recovery-required') return reject(prior.status);
    const journal=readResultJournal(port);
    if (journal.status!=='ready'||journal.entries.length||!activeEvidence(port,journal.entries)) return reject();
    const open=readBoundPreparations(port);
    if(open.status!=='ready')return reject();
    if(open.entries.length>=MAX_OPEN_PREPARATIONS)return reject('preparation-limit');
    const result=prepareWorkoutSession(prior.revision,mode,exerciseId,port);
    if(result.status!=='ready') return reject(result.status);
    if(result.state.revision===null || !retainsSettled(port,result.state)) return reject('recovery-required');
    const preparation:BoundWorkoutPreparation={schemaVersion:1,session:result.session,
      baseProfileRaw:result.state.revision,epoch:readProfileEpoch(port)};
    const raw=preparationRaw(preparation),key=preparedKey(result.session.sessionId);
    const journalKey=resultKey(result.session.sessionId);
    if(raw===null||port.getItem(key)!==null||port.getItem(parkedKey(result.session.sessionId))!==null||
      port.getItem(journalKey)!==null||port.getItem(evidenceKey(journalKey))!==null||
      port.getItem(resultQuarantineKey(journalKey))!==null) return reject();
    port.setItem(key,raw);
    return {commit:true,value:{status:'ready',state:result.state,preparation}};
  },signal);
}

/** Append-only, identity-bound operations may retry a stale snapshot. A wallet
 * save never uses this helper. Maximum three CAS attempts; unknown commit
 * status must be read back before retrying, not treated as an abort receipt. */
async function appendAgainstLatest<T>(store:ExperimentalProfileStore,
  operation:(port:WorkoutJournalPort)=>DraftDecision<T>):Promise<TransactionResult<T>> {
  let last:TransactionResult<T>={status:'unavailable',reason:'storage'};
  for(let i=0;i<3;i++){
    const read=await store.read();
    if(read.status!=='ready') return read;
    last=await store.transact(read.snapshot.revision,operation);
    if(last.status!=='conflict')return last;
  }
  return last;
}
export async function stageBoundWorkout(store:ExperimentalProfileStore,input:CompletedWorkoutResult,
  preparation:BoundWorkoutPreparation):Promise<TransactionResult<{status:BoundStageStatus}>> {
  const entry=resultJournalEntry(input),ticket=preparationRaw(preparation);
  if(!entry?.result||ticket===null||!sameSession(entry.result,preparation.session))
    return {status:'unavailable',reason:'invalid-operation'};
  const key=preparedKey(entry.result.sessionId);
  return appendAgainstLatest<{status:BoundStageStatus}>(store,port=>{
    const reject=()=>({commit:false,value:{status:'invalid' as const}});
    const reserveKey=parkedKey(entry.result!.sessionId);
    const savedTicket=port.getItem(key),parkedTicket=port.getItem(reserveKey),pending=port.getItem(entry.key),existing=port.getItem(evidenceKey(entry.key));
    if(existing!==null){
      const row=evidenceFor(port,entry.key);
      if(!row||row.raw!==entry.raw||row.baseProfileRaw!==preparation.baseProfileRaw||savedTicket!==null||parkedTicket!==null) return reject();
      if(row.state==='active'&&pending===row.raw)return {commit:true,value:{status:'staged' as const}};
      if(row.state==='settled'&&pending===null)return {commit:true,value:{status:'already-settled' as const}};
      if(row.state==='quarantined'&&pending===null)return {commit:true,value:{status:'already-quarantined' as const}};
      return reject();
    }
    const open=savedTicket===ticket&&parkedTicket===null;
    const parked=parkedTicket===ticket&&savedTicket===null;
    if((!open&&!parked)||pending!==null||port.getItem(resultQuarantineKey(entry.key))!==null)return reject();
    // Even if the wallet/epoch has changed, retain the exact completion. The
    // settlement transaction, not this append, decides whether it can pay.
    port.setItem(entry.key,entry.raw);
    port.setItem(evidenceKey(entry.key),JSON.stringify({schemaVersion:1,key:entry.key,raw:entry.raw,
      baseProfileRaw:preparation.baseProfileRaw,state:'active'}));
    port.removeItem(open?key:reserveKey);
    return {commit:true,value:{status:'staged' as const}};
  });
}

/** Only an explicitly abandoned, never-staged preparation may be removed.
 * A completion that won the race owns the record; cancellation cannot erase it. */
export async function abandonBoundWorkout(store:ExperimentalProfileStore,preparation:BoundWorkoutPreparation,expectedRevision?:string):
  Promise<TransactionResult<{status:'abandoned'|'parked'|'invalid'}>> {
  const raw=preparationRaw(preparation);
  if(raw===null)return {status:'unavailable',reason:'invalid-operation'};
  const key=preparedKey(preparation.session.sessionId);
  const journalKey=resultKey(preparation.session.sessionId);
  const reserveKey=parkedKey(preparation.session.sessionId);
  const operation=(port:WorkoutJournalPort):DraftDecision<{status:'abandoned'|'parked'|'invalid'}>=>{
    if(port.getItem(journalKey)!==null||port.getItem(evidenceKey(journalKey))!==null||port.getItem(resultQuarantineKey(journalKey))!==null)
      return {commit:false,value:{status:'invalid'}};
    const stored=port.getItem(key),reserve=port.getItem(reserveKey);
    // A parked ticket is retained even if its original controller starts a new
    // workout. No acknowledgement of deletion and no loss of late results.
    if(stored===null&&reserve===raw)return {commit:true,value:{status:'parked'}};
    if(stored!==raw||reserve!==null)return {commit:false,value:{status:'invalid'}};
    port.removeItem(key);
    return {commit:true,value:{status:'abandoned'}};
  };
  return expectedRevision===undefined?appendAgainstLatest(store,operation):store.transact(expectedRevision,operation);
}

/** Move the exact observed ticket out of the open-session limit without
 * deleting it, claiming its owner is gone, or paying any reward. Only a
 * later matching completion may consume the parked original. A stale
 * maintenance decision is never automatically rebased. */
export function parkBoundWorkout(store:ExperimentalProfileStore,expectedRevision:string,
  preparation:BoundWorkoutPreparation):Promise<TransactionResult<{status:'parked'|'invalid'}>> {
  const raw=preparationRaw(preparation);
  if(raw===null)return Promise.resolve({status:'unavailable',reason:'invalid-operation'});
  const key=preparedKey(preparation.session.sessionId),reserveKey=parkedKey(preparation.session.sessionId);
  return store.transact(expectedRevision,port=>{
    const reject=():DraftDecision<{status:'parked'|'invalid'}>=>({commit:false,value:{status:'invalid'}});
    const state=loadProfileState(port),journal=readResultJournal(port),tickets=readPreparationState(port);
    if(state.status!=='ready'||journal.status!=='ready'||journal.entries.length||
      !activeEvidence(port,journal.entries)||!retainsSettled(port,state)||tickets.status!=='ready')return reject();
    if(port.getItem(key)===null&&port.getItem(reserveKey)===raw)
      return {commit:true,value:{status:'parked'}};
    if(port.getItem(key)!==raw||port.getItem(reserveKey)!==null)return reject();
    port.setItem(reserveKey,raw);
    port.removeItem(key);
    return {commit:true,value:{status:'parked'}};
  });
}

/** Read-only classification, not a liveness test. An open or parked ticket
 * cannot coexist with another ticket, active result, or terminal evidence
 * for the same session. Invalid originals remain in the database. */
export function readPreparationState(port:WorkoutJournalPort):
  {status:'ready'|'invalid';open:BoundWorkoutPreparation[];parked:BoundWorkoutPreparation[]} {
  const open:BoundWorkoutPreparation[]=[],parked:BoundWorkoutPreparation[]=[];
  const seen=new Set<string>();
  const invalid=()=>({status:'invalid' as const,open,parked});
  try{
    for(let i=0;i<port.length;i++){
      const key=port.key(i);
      if(!key)continue;
      const isOpen=key.startsWith(TRANSACTION_PREPARED_PREFIX);
      if(!isOpen&&!key.startsWith(TRANSACTION_PARKED_PREFIX))continue;
      const raw=port.getItem(key);
      if(raw===null)return invalid();
      const parsed=JSON.parse(raw) as BoundWorkoutPreparation;
      if(preparationRaw(parsed)!==raw)return invalid();
      const id=parsed.session.sessionId,journal=resultKey(id);
      if((isOpen?preparedKey(id):parkedKey(id))!==key||seen.has(id)||
        port.getItem(journal)!==null||port.getItem(evidenceKey(journal))!==null||
        port.getItem(resultQuarantineKey(journal))!==null)return invalid();
      seen.add(id);
      (isOpen?open:parked).push(parsed);
    }
    return {status:'ready',open,parked};
  }catch{return invalid()}
}
export function readBoundPreparations(port:WorkoutJournalPort):
  {status:'ready'|'invalid';entries:BoundWorkoutPreparation[]} {
  const state=readPreparationState(port);
  return {status:state.status,entries:state.open};
}
