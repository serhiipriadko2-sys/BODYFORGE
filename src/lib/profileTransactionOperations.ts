import { loadProfileState, recoverProfile, saveProfile, STORAGE_KEY, type Profile, type ProfileLoadResult, type ProfileWriteResult } from './progression';
import { prepareWorkoutSession, readResultJournal, reconcileWorkoutResults, quarantineWorkoutResults, resultJournalEntry,
  RESULT_JOURNAL_PREFIX, type CompletedWorkoutResult, type JournalEntry, type JournalOutcome, type WorkoutJournalPort } from './workoutJournal';
import { TRANSACTION_EVIDENCE_PREFIX } from './profileTransactionSnapshot';
import type { ExperimentalProfileStore, TransactionResult } from './profileTransactionStore';

// Wallet operations do not need a seed/initialization capability.
type TransactionWriter=Pick<ExperimentalProfileStore,'transact'|'allowFreshRecovery'>;
import type { WorkoutMode } from './game';
import type { ExerciseId } from './trainingCatalog';

export interface TransactionEvidence {
  schemaVersion: 1;
  key: string;
  raw: string;
  baseProfileRaw: string | null;
  state: 'active' | 'settled' | 'quarantined';
}
export const evidenceKey = (key: string) => TRANSACTION_EVIDENCE_PREFIX + key;
export function evidenceFor(port: WorkoutJournalPort, key: string): TransactionEvidence | null {
  const raw = port.getItem(evidenceKey(key));
  if (raw === null) return null;
  try {
    const row = JSON.parse(raw) as TransactionEvidence;
    if (!row || Object.keys(row).length !== 5 || row.schemaVersion !== 1 || row.key !== key ||
        !key.startsWith(RESULT_JOURNAL_PREFIX) || typeof row.raw !== 'string' ||
        (row.baseProfileRaw !== null && typeof row.baseProfileRaw !== 'string') ||
        !['active','settled','quarantined'].includes(row.state)) return null;
    // Active/quarantined originals may be opaque legacy damage. They can be
    // preserved or quarantined, but only a valid settled row is paid evidence.
    if (row.state !== 'settled') return row;
    const canonical = resultJournalEntry(JSON.parse(row.raw));
    return canonical && canonical.key === key ? row : null;
  } catch { return null; }
}
export function activeEvidence(port: WorkoutJournalPort, rows: readonly JournalEntry[]): TransactionEvidence[] | null {
  const evidence: TransactionEvidence[] = [];
  for (const row of rows) {
    const found = evidenceFor(port,row.key);
    if (!found || found.state !== 'active' || found.raw !== row.raw) return null;
    evidence.push(found);
  }
  // An orphaned active original is not an empty/quiet journal.
  const active = new Set(rows.map(row => evidenceKey(row.key)));
  for (let i=0;i<port.length;i++) {
    const key = port.key(i);
    if (!key?.startsWith(TRANSACTION_EVIDENCE_PREFIX)) continue;
    const row = evidenceFor(port,key.slice(TRANSACTION_EVIDENCE_PREFIX.length));
    if (!row || (row.state === 'active' && !active.has(key))) return null;
  }
  return evidence;
}
function credits(state: ProfileLoadResult, evidence: TransactionEvidence): boolean {
  const result = resultJournalEntry(JSON.parse(evidence.raw))?.result;
  return !!result && state.status === 'ready' && state.profile.profileId === result.profileId &&
    !!(state.profile.creditedWorkoutIds?.includes(result.sessionId) ||
      state.profile.workouts.some(w => w.id === result.sessionId));
}
export function retainsSettled(port: WorkoutJournalPort, state: ProfileLoadResult): boolean {
  // Build once rather than scan the growing paid-ID ledger for every receipt.
  const paid=new Set([...(state.profile.creditedWorkoutIds??[]),...state.profile.workouts.map(w=>w.id)]);
  for (let i=0;i<port.length;i++) {
    const key = port.key(i);
    if (!key?.startsWith(TRANSACTION_EVIDENCE_PREFIX)) continue;
    const row = evidenceFor(port,key.slice(TRANSACTION_EVIDENCE_PREFIX.length));
    if (!row) return false;
    if (row.state !== 'settled') continue;
    const result = resultJournalEntry(JSON.parse(row.raw))?.result;
    if (!result) return false;
    // A deliberate reset creates a different identity. A same-lineage backup
    // missing a settled payment must not silently roll that payment back.
    if (result.profileId === state.profile.profileId && (state.status!=='ready'||!paid.has(result.sessionId))) return false;
  }
  return true;
}
function issue(port: WorkoutJournalPort): JournalOutcome {
  return {status:'invalid',state:loadProfileState(port)};
}

/** Candidate operations reuse the production wallet/journal rules, but do not
 * access either legacy localStorage or the production durable journal DB.
 * Old journal evidence migration and app routing are NOT implemented here. */
export function saveTransactionalProfile(store: TransactionWriter, revision: string, profile: Profile, signal?: AbortSignal) {
  return store.transact<ProfileWriteResult>(revision,port => {
    const state = loadProfileState(port);
    const journal = readResultJournal(port);
    if (journal.status !== 'ready' || journal.entries.length || !activeEvidence(port,journal.entries))
      return {commit:false,value:{status:'recovery-required'}};
    if (state.profile.profileId && state.profile.profileId !== profile.profileId)
      return {commit:false,value:{status:'recovery-required'}};
    const result = saveProfile(profile,{expectedRaw:state.revision},port);
    // A rejected draft cannot leak provisional success or partial backup changes.
    if (result.status === 'saved' && !retainsSettled(port,loadProfileState(port)))
      return {commit:false,value:{status:'recovery-required'}};
    return {commit:result.status === 'saved',value:result};
  },signal);
}
export function recoverTransactionalProfile(store: TransactionWriter, revision: string, source: 'backup' | 'empty', signal?: AbortSignal) {
  if(source==='empty'&&store.allowFreshRecovery===false)
    return Promise.resolve({status:'unavailable' as const,reason:'invalid-operation' as const});
  return store.transact(revision,port => {
    const prior = loadProfileState(port);
    const next = recoverProfile(source,port);
    if (prior.status !== 'recovery-required' || next.status !== 'ready' || !retainsSettled(port,next) ||
        (source === 'backup' && prior.profile.profileId && prior.profile.profileId !== next.profile.profileId))
      return {commit:false,value:prior};
    return {commit:true,value:next};
  },signal);
}
export function prepareTransactionalWorkout(store: TransactionWriter, revision: string,
  mode: WorkoutMode, exerciseId: ExerciseId = 'squat', signal?: AbortSignal) {
  return store.transact<ReturnType<typeof prepareWorkoutSession>>(revision,port => {
    const state = loadProfileState(port);
    const journal = readResultJournal(port);
    if (journal.status !== 'ready' || journal.entries.length || !activeEvidence(port,journal.entries))
      return {commit:false,value:{status:'unavailable',state}};
    const value = prepareWorkoutSession(state.revision,mode,exerciseId,port);
    return value.status === 'ready' ? {commit:true,value} : {commit:false,value:{...value,state}};
  },signal);
}
type StageStatus = 'staged' | 'already-settled' | 'already-quarantined' | 'invalid';
/** Stage separately, so a failed reward transaction cannot lose a completed
 * result. Immutable raw and observed baseline are retained after settlement. */
export function stageTransactionalWorkout(store: TransactionWriter, revision: string,
  input: CompletedWorkoutResult, signal?: AbortSignal): Promise<TransactionResult<{status: StageStatus}>> {
  return store.transact<{status: StageStatus}>(revision,port => {
    const entry = resultJournalEntry(input);
    const reject = () => ({commit:false,value:{status:'invalid' as const}});
    if (!entry) return reject();
    const raw = port.getItem(evidenceKey(entry.key));
    const pending = port.getItem(entry.key);
    if (raw !== null) {
      const row = evidenceFor(port,entry.key);
      if (!row || row.raw !== entry.raw) return reject();
      if (row.state === 'active' && pending === row.raw) return {commit:true,value:{status:'staged' as const}};
      if (row.state === 'settled' && pending === null) return {commit:true,value:{status:'already-settled' as const}};
      if (row.state === 'quarantined' && pending === null) return {commit:true,value:{status:'already-quarantined' as const}};
      return reject();
    }
    // A legacy pending original lacks an observed stage receipt. Do not invent
    // its provenance or overwrite it during initialization/migration.
    if (pending !== null) return reject();
    const evidence: TransactionEvidence = {schemaVersion:1,key:entry.key,raw:entry.raw,
      baseProfileRaw:port.getItem(STORAGE_KEY),state:'active'};
    port.setItem(entry.key,entry.raw);
    port.setItem(evidenceKey(entry.key),JSON.stringify(evidence));
    return {commit:true,value:{status:'staged' as const}};
  },signal);
}

/** Preserve the existing journal's independent valid-result progress.
 * A transaction commits only verified removals and matching paid identities;
 * unresolved rows stay byte-identical and active. Fatal errors discard drafts. */
export function settleTransactionalWorkouts(store: TransactionWriter, revision: string, signal?: AbortSignal) {
  return store.transact<JournalOutcome>(revision,port => {
    const prior = loadProfileState(port);
    if (prior.status === 'unavailable' || prior.status === 'recovery-required')
      return {commit:false,value:{status:prior.status,state:prior}};
    const journal = readResultJournal(port);
    if (journal.status !== 'ready') return {commit:false,value:issue(port)};
    const evidence = activeEvidence(port,journal.entries);
    if (!evidence) return {commit:false,value:issue(port)};
    const outcome = reconcileWorkoutResults(port);
    if (outcome.status === 'unavailable' && outcome.reason === 'reward-arithmetic')
      return {commit:false,value:{status:'unavailable',reason:outcome.reason,state:prior}};
    if (!['saved','mismatch','invalid'].includes(outcome.status) || !retainsSettled(port,outcome.state))
      return {commit:false,value:{status:outcome.status === 'saved' ? 'invalid' : outcome.status,state:prior}};
    const settled = evidence.filter(row => port.getItem(row.key) === null);
    if (settled.some(row => !credits(outcome.state,row)) ||
        evidence.some(row => port.getItem(row.key) !== null && port.getItem(row.key) !== row.raw) ||
        (outcome.status === 'saved' && settled.length !== evidence.length))
      return {commit:false,value:{status:'invalid',state:prior}};
    if (!settled.length && outcome.status !== 'saved')
      return {commit:false,value:{status:outcome.status,state:prior}};
    for (const row of settled) port.setItem(evidenceKey(row.key),JSON.stringify({...row,state:'settled'}));
    return {commit:true,value:{...outcome,settledSessionIds:settled.map(row => resultJournalEntry(JSON.parse(row.raw))!.result!.sessionId)}};
  },signal);
}
export function quarantineTransactionalWorkouts(store: TransactionWriter, revision: string,
  expected: readonly JournalEntry[], signal?: AbortSignal) {
  return store.transact<JournalOutcome>(revision,port => {
    const prior = loadProfileState(port);
    const journal = readResultJournal(port);
    const evidence = journal.status === 'ready' && activeEvidence(port,journal.entries);
    if (!evidence) return {commit:false,value:issue(port)};
    const outcome = quarantineWorkoutResults(expected,port);
    if (outcome.status !== 'saved') return {commit:false,value:{status:outcome.status,state:prior}};
    for (const row of evidence) {
      if (port.getItem(row.key) !== null) return {commit:false,value:{status:'invalid',state:prior}};
      port.setItem(evidenceKey(row.key),JSON.stringify({...row,state:'quarantined'}));
    }
    return {commit:true,value:outcome};
  },signal);
}
