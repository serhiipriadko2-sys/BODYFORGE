import { validProfileEpoch } from './profileEpoch';
import { createProfileDraft, normalizeRawSnapshot, sameRawSnapshot, isTransactionPrivateKey,
  type RawProfileSnapshot } from './profileTransactionSnapshot';
import type { WorkoutJournalPort } from './workoutJournal';
import { matchesLegacyTransactionPlan, type LegacyTransactionCapture, type LegacyTransactionPlan } from './profileTransactionMigration';

const STORE = 'profile';
const HEAD = 'head';
const WAIT_MS = 5000;
export const EXPERIMENTAL_PROFILE_DB_PREFIX = 'bodyforge:experimental-profile:v1:';

interface Head {
  readonly schemaVersion: 1;
  readonly generation: string;
  readonly sequence: number;
  readonly entries: RawProfileSnapshot;
}
export interface TransactionSnapshot {
  readonly revision: string;
  readonly entries: RawProfileSnapshot;
}
type Unavailable = { status: 'unavailable'; reason: 'storage' | 'invalid-record' | 'cancelled-or-unknown' | 'readback' | 'invalid-operation' };
type Absent = { status: 'uninitialized' };
type Failure = Unavailable | Absent;
export type TransactionRead = { status: 'ready'; snapshot: TransactionSnapshot } | Failure;
export type TransactionResult<T> =
  | { status: 'committed'; revision: string; changed: boolean; value: T }
  | { status: 'rejected'; revision: string; value: T }
  | { status: 'conflict'; revision: string }
  | Failure;
export interface DraftDecision<T> { commit: boolean; value: T }
export interface ExperimentalProfileStore {
  readonly databaseName: string;
  readonly allowFreshRecovery?: false;
  read(signal?: AbortSignal): Promise<TransactionRead>;
  initialize(entries: RawProfileSnapshot, signal?: AbortSignal): Promise<TransactionResult<null>>;
  initializeMigration(plan: LegacyTransactionPlan, current: LegacyTransactionCapture, decision: 'copy'|'cancel', signal?: AbortSignal):
    Promise<TransactionResult<null> | {status:'cancelled'|'stale-source'}>;
  transact<T>(expectedRevision: string, operation: (draft: WorkoutJournalPort) => DraftDecision<T>, signal?: AbortSignal): Promise<TransactionResult<T>>;
}
/** Gameplay and journal operations have no initialization authority. */
export type ProfileTransactionPort=Pick<ExperimentalProfileStore,'databaseName'|'allowFreshRecovery'|'read'|'transact'>;
const unavailable = (reason: Unavailable['reason'] = 'storage'): Unavailable => ({status:'unavailable',reason});
const revision = (head: Head) => head.generation + ':' + head.sequence;
function decodeHead(value: unknown): Head | null {
  if (!value || typeof value !== 'object') return null;
  const row = value as Partial<Head>;
  if (Object.keys(row).length !== 4 || row.schemaVersion !== 1 || !validProfileEpoch(row.generation) ||
      typeof row.sequence !== 'number' || !Number.isSafeInteger(row.sequence) || row.sequence < 0) return null;
  const entries = normalizeRawSnapshot(row.entries);
  if (!entries || !sameRawSnapshot(entries,row.entries!)) return null;
  return {schemaVersion:1,generation:row.generation,sequence:row.sequence,entries};
}
function sameHead(left: Head, right: Head): boolean {
  return revision(left) === revision(right) && sameRawSnapshot(left.entries,right.entries);
}
type OpenResult = { status: 'ready'; db: IDBDatabase } | Failure;

function openDatabase(factory: IDBFactory, name: string, create: boolean, signal?: AbortSignal): Promise<OpenResult> {
  return new Promise(resolve => {
    if (signal?.aborted) { resolve(unavailable('cancelled-or-unknown')); return; }
    let done = false, missing = false;
    const finish = (result: OpenResult) => {
      if (done) { if (result.status === 'ready') result.db.close(); return; }
      done = true; clearTimeout(timer); signal?.removeEventListener('abort',cancel); resolve(result);
    };
    const cancel = () => finish(unavailable('cancelled-or-unknown'));
    const timer = setTimeout(cancel,WAIT_MS);
    signal?.addEventListener('abort',cancel,{once:true});
    try {
      const req = factory.open(name,1);
      req.onblocked = () => finish(unavailable());
      req.onerror = () => finish(missing ? {status:'uninitialized'} : unavailable());
      req.onupgradeneeded = event => {
        if (done || signal?.aborted || !create || event.oldVersion !== 0 || req.result.version !== 1) {
          missing = !done && !signal?.aborted && !create && event.oldVersion === 0;
          req.transaction?.abort(); return;
        }
        try { req.result.createObjectStore(STORE); }
        catch { req.transaction?.abort(); }
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onversionchange = () => db.close();
        if (done || signal?.aborted || db.name !== name || db.version !== 1 ||
            db.objectStoreNames.length !== 1 || !db.objectStoreNames.contains(STORE)) {
          db.close(); finish(unavailable()); return;
        }
        finish({status:'ready',db});
      };
    } catch { finish(unavailable()); }
  });
}

interface Plan<T> { result: T; next?: Head }
/** The compare, decision, put, and exact readback share ONE active transaction.
 * A success result is never resolved before transaction.oncomplete. A cancel
 * that races commit is unavailable/unknown, not a promise of zero writes. */
async function runHead<T>(factory: IDBFactory, name: string, create: boolean, write: boolean,
  plan: (head: Head | null) => Plan<T>, signal?: AbortSignal): Promise<T | Failure> {
  const opened = await openDatabase(factory,name,create,signal);
  if (opened.status !== 'ready') return opened;
  const {db} = opened;
  if (signal?.aborted) { db.close(); return unavailable('cancelled-or-unknown'); }
  return new Promise(resolve => {
    let tx: IDBTransaction | undefined, done = false, verified = false;
    let planned: Plan<T> | undefined;
    let issue: Unavailable = unavailable();
    const finish = (result: T | Failure) => {
      if (done) return;
      done = true; clearTimeout(timer); signal?.removeEventListener('abort',cancel); db.close(); resolve(result);
    };
    const stop = (reason: Unavailable['reason']) => {
      issue = unavailable(reason);
      try { tx?.abort(); } catch { /* May already be committing. No success claim. */ }
      finish(issue);
    };
    const cancel = () => stop('cancelled-or-unknown');
    const timer = setTimeout(cancel,WAIT_MS);
    signal?.addEventListener('abort',cancel,{once:true});
    try {
      tx = write ? db.transaction(STORE,'readwrite',{durability:'strict'}) : db.transaction(STORE,'readonly');
      tx.oncomplete = () => finish(signal?.aborted ? unavailable('cancelled-or-unknown')
        : planned && verified ? planned.result : unavailable('readback'));
      tx.onabort = () => finish(issue);
      tx.onerror = () => { issue = unavailable(); }; // Default abort; never suppress it.
      if ((write && tx.durability !== 'strict') || signal?.aborted) { stop('storage'); return; }
      const store = tx.objectStore(STORE);
      if (store.keyPath !== null || store.autoIncrement || store.indexNames.length !== 0) { stop('invalid-record'); return; }
      const read = store.get(HEAD);
      read.onsuccess = () => {
        if (done || signal?.aborted) { cancel(); return; }
        try {
          const head = read.result === undefined ? null : decodeHead(read.result);
          if (read.result !== undefined && !head) { stop('invalid-record'); return; }
          planned = plan(head);
          if (!planned.next) { verified = true; return; }
          const next = decodeHead(planned.next);
          if (!write || !next) { stop('invalid-operation'); return; }
          if (signal?.aborted) { cancel(); return; }
          store.put(next,HEAD);
          const check = store.get(HEAD);
          check.onsuccess = () => {
            if (done || signal?.aborted) { cancel(); return; }
            const observed = decodeHead(check.result);
            if (!observed || !sameHead(next,observed)) { stop('readback'); return; }
            verified = true;
          };
        } catch { stop('invalid-operation'); }
      };
    } catch { stop('storage'); }
  });
}

/** Unwired candidate. Namespace isolation is deliberate: this cannot open the
 * production durable-result database or migrate existing browser data. */
export function createExperimentalProfileStore(factory: IDBFactory, namespace: string): ExperimentalProfileStore {
  if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(namespace)) throw Error('Invalid experimental profile namespace');
  const name = EXPERIMENTAL_PROFILE_DB_PREFIX + namespace;
  async function initializeEntries(entries: RawProfileSnapshot, allowEvidence: boolean, signal?: AbortSignal): Promise<TransactionResult<null>> {
    const seed = normalizeRawSnapshot(entries);
    if (!seed || (!allowEvidence && seed.some(row => isTransactionPrivateKey(row.key)))) return unavailable('invalid-operation');
    if (signal?.aborted) return unavailable('cancelled-or-unknown');
    let generation: string;
    try { generation = crypto.randomUUID(); } catch { return unavailable(); }
    return runHead<TransactionResult<null>>(factory,name,true,true,head => {
      if (head) return {result:{status:'conflict',revision:revision(head)}};
      const next: Head = {schemaVersion:1,generation,sequence:0,entries:seed};
      return {result:{status:'committed',revision:revision(next),changed:true,value:null},next};
    },signal);
  }
  return {
    databaseName:name,
    read(signal) {
      return runHead<TransactionRead>(factory,name,false,false,head => ({
        result: head ? {status:'ready',snapshot:{revision:revision(head),entries:head.entries}} : {status:'uninitialized'},
      }),signal);
    },
    initialize(entries,signal) { return initializeEntries(entries,false,signal); },
    async initializeMigration(plan,current,decision,signal) {
      if (decision !== 'copy' || signal?.aborted) return {status:'cancelled'};
      if (!matchesLegacyTransactionPlan(plan,current)) return {status:'stale-source'};
      return initializeEntries(plan.entries,true,signal);
    },
    transact<T>(expectedRevision: string,operation: (draft: WorkoutJournalPort) => DraftDecision<T>,signal?: AbortSignal) {
      return runHead<TransactionResult<T>>(factory,name,false,true,head => {
        if (!head) return {result:{status:'uninitialized'}};
        const current = revision(head);
        if (current !== expectedRevision) return {result:{status:'conflict',revision:current}};
        const draft = createProfileDraft(head.entries);
        const decision = operation(draft);
        if (!decision || typeof decision.commit !== 'boolean') throw Error('Synchronous decision required');
        if (!decision.commit) return {result:{status:'rejected',revision:current,value:decision.value}};
        const entries = draft.snapshot();
        if (sameRawSnapshot(entries,head.entries)) return {result:{status:'committed',revision:current,changed:false,value:decision.value}};
        if (head.sequence >= Number.MAX_SAFE_INTEGER) throw Error('Revision exhausted');
        const next: Head = {...head,sequence:head.sequence+1,entries};
        return {result:{status:'committed',revision:revision(next),changed:true,value:decision.value},next};
      },signal);
    },
  };
}
