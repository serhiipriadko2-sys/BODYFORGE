import { RESULT_JOURNAL_PREFIX } from './workoutJournal';
import { withDurableJournalGate } from './durableJournalGate';

import { DURABLE_JOURNAL_DATABASE, DURABLE_RESULT_STORE as STORE, isVersionedJournalLayout } from './durableJournalSchema';
export { DURABLE_JOURNAL_DATABASE } from './durableJournalSchema';
const TIMEOUT_MS = 5000;
export interface DurableJournalEntry {
  key: string;
  raw: string;
  baseProfileRaw: string | null;
  state: 'active' | 'settled' | 'quarantined';
}
interface StoredEntry extends DurableJournalEntry { schemaVersion: 1 }
type EntryInput = Pick<DurableJournalEntry, 'key' | 'raw'>;
export type DurableWriteResult = { status: 'saved'; entries: DurableJournalEntry[] }
  | { status: 'invalid' | 'unavailable' };
type TransactionResult = { status: 'saved' | 'invalid' | 'unavailable' };
type ReadResult<T = DurableJournalEntry> = { status: 'ready' | 'unavailable'; entries: T[] };
/** Activity-only evidence. Recovery and backup must use the full originals. */
export type DurableHistoryReceipt = Pick<DurableJournalEntry, 'key' | 'raw' | 'state'>;
const validInput = (value: unknown): value is EntryInput => !!value && typeof value === 'object'
  && typeof (value as EntryInput).key === 'string' && (value as EntryInput).key.startsWith(RESULT_JOURNAL_PREFIX)
  && typeof (value as EntryInput).raw === 'string';
function storedEntry(value: unknown): StoredEntry | null {
  if (!validInput(value)) return null;
  const row = value as StoredEntry;
  if (row.schemaVersion !== 1 || (row.baseProfileRaw !== null && typeof row.baseProfileRaw !== 'string')
      || !['active', 'settled', 'quarantined'].includes(row.state)) return null;
  return { schemaVersion: 1, key: row.key, raw: row.raw, baseProfileRaw: row.baseProfileRaw, state: row.state };
}
function publicEntry(row: StoredEntry): DurableJournalEntry {
  return { key: row.key, raw: row.raw, baseProfileRaw: row.baseProfileRaw, state: row.state };
}

/** Every handle is short lived. Blocked/late opens never become hidden writers. */
function openDatabase(signal?: AbortSignal, allowCreate=true): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    if (signal?.aborted || typeof indexedDB === 'undefined') { resolve(null); return; }
    let done = false;
    const finish = (db: IDBDatabase | null) => {
      if (done) { db?.close(); return; }
      done = true; clearTimeout(timer); signal?.removeEventListener('abort', aborted); resolve(db);
    };
    const aborted = () => finish(null);
    const timer = setTimeout(aborted, TIMEOUT_MS);
    signal?.addEventListener('abort', aborted, { once: true });
    try {
      const request = indexedDB.open(DURABLE_JOURNAL_DATABASE);
      request.onblocked = () => finish(null);
      request.onerror = () => finish(null);
      request.onupgradeneeded = event => {
        if (!allowCreate || done || signal?.aborted || event.oldVersion !== 0 || request.result.version !== 1) { request.transaction?.abort(); return; }
        if (!request.result.objectStoreNames.contains(STORE)) request.result.createObjectStore(STORE, { keyPath: 'key' });
      };
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => db.close();
        if (done || signal?.aborted || !db.objectStoreNames.contains(STORE) || (db.version !== 1 && !isVersionedJournalLayout(db))) { db.close(); finish(null); return; }
        finish(db);
      };
    } catch { finish(null); }
  });
}

/** A page limit bounds the number of cloned records, not individual record
 * size or total history. One readonly transaction gives a consistent view.
 * Selected readback retains only requested originals but validates EVERY row.
 * Never treat a corrupt, incomplete or cancelled scan as an empty history. */
const JOURNAL_PAGE_ROWS = 32;
async function readJournalSnapshot<T>(project: (row: StoredEntry) => T | undefined, signal?: AbortSignal, allowCreate=true): Promise<ReadResult<T>> {
  const unavailable: ReadResult<T> = { status: 'unavailable', entries: [] };
  const db = await openDatabase(signal,allowCreate);
  if (!db || signal?.aborted) { db?.close(); return unavailable; }
  if (isVersionedJournalLayout(db)) {
    try {
      const { readVersionedJournal } = await import('./durableJournalV2');
      return await readVersionedJournal(db,row=>project({...row,schemaVersion:1}),signal);
    } catch { return unavailable; }
    finally { db.close(); }
  }
  return new Promise((resolve) => {
    let done = false, complete = false;
    const entries: T[] = [];
    let tx: IDBTransaction | undefined;
    const finish = (result: ReadResult<T>) => {
      if (done) return;
      done = true; clearTimeout(timer); signal?.removeEventListener('abort', abort);
      db.close(); resolve(result);
    };
    const abort = () => {
      try { tx?.abort(); } catch { /* Already inactive. */ }
      finish(unavailable);
    };
    const timer = setTimeout(abort, TIMEOUT_MS);
    signal?.addEventListener('abort', abort, { once: true });
    try {
      tx = db.transaction(STORE, 'readonly');
      tx.oncomplete = () => finish(complete && !signal?.aborted ? { status: 'ready', entries } : unavailable);
      tx.onabort = tx.onerror = () => finish(unavailable);
      const store = tx.objectStore(STORE);
      if (store.keyPath !== 'key' || signal?.aborted) { abort(); return; }
      let previous: string | undefined;
      // Schedule the next page synchronously inside the active IDB callback.
      // No async gap, separate transaction or offset/count truncation.
      const page = () => {
        const range = previous === undefined ? undefined : IDBKeyRange.lowerBound(previous, true);
        const request = store.getAll(range, JOURNAL_PAGE_ROWS);
        request.onsuccess = () => {
          if (done || signal?.aborted) { abort(); return; }
          try {
            const values: unknown[] = request.result;
            if (!Array.isArray(values) || values.length > JOURNAL_PAGE_ROWS) { abort(); return; }
            for (const value of values) {
              const row = storedEntry(value);
              if (!row || (previous !== undefined && row.key <= previous)) { abort(); return; }
              previous = row.key;
              const projected = project(row);
              if (projected !== undefined) entries.push(projected);
            }
            if (values.length < JOURNAL_PAGE_ROWS) complete = true;
            else page();
          } catch { abort(); }
        };
      };
      page();
    } catch { abort(); }
  });
}

/** Opaque raw records are preserved; unknown store schema fails closed. */
export function readDurableJournal(): Promise<ReadResult> {
  return readJournalSnapshot(publicEntry);
}
/** Migration evidence never creates even an empty legacy database. Missing
 * storage is unavailable, rather than silently asserted as an empty journal. */
export function readExistingDurableJournal(signal?:AbortSignal):Promise<ReadResult> {
  return readJournalSnapshot(publicEntry,signal,false);
}

/** Scan and validate every physical row, but retain only settled receipt
 * fields needed for activity statistics. No checkpoint data or write authority
 * escapes this view; incomplete/cancelled scans still fail closed. */
export function readDurableHistoryReceipts(signal?: AbortSignal): Promise<ReadResult<DurableHistoryReceipt>> {
  return readJournalSnapshot(({ key, raw, state }) =>
    state === 'settled' ? { key, raw, state } : undefined, signal);
}

async function writeEntriesUnlocked(entries: readonly EntryInput[], baseProfileRaw: string | null,
  state: 'settled' | 'quarantined' | null, signal?: AbortSignal): Promise<DurableWriteResult> {
  if (signal?.aborted) return { status: 'unavailable' };
  if (!Array.isArray(entries) || entries.some((entry) => !validInput(entry))
      || (baseProfileRaw !== null && typeof baseProfileRaw !== 'string')) return { status: 'invalid' };
  const unique = new Map<string, EntryInput>();
  for (const entry of entries) {
    if (unique.has(entry.key) && unique.get(entry.key)!.raw !== entry.raw) return { status: 'invalid' };
    unique.set(entry.key, { key: entry.key, raw: entry.raw });
  }
  if (!unique.size) return { status: 'saved', entries: [] };
  const db = await openDatabase(signal);
  if (!db || signal?.aborted) { db?.close(); return { status: 'unavailable' }; }
  if (isVersionedJournalLayout(db)) {
    try {
      const { writeVersionedJournal } = await import('./durableJournalV2');
      return await writeVersionedJournal(db,unique,baseProfileRaw,state,signal);
    } catch { return {status:'unavailable'}; }
    finally { db.close(); }
  }
  const expected = new Map<string, StoredEntry>();
  const acknowledged = await new Promise<TransactionResult>((resolve) => {
    let done = false, issue: TransactionResult['status'] = 'unavailable', tx: IDBTransaction | undefined;
    const finish = (status: TransactionResult['status']) => {
      if (done) return;
      done = true; clearTimeout(timer); signal?.removeEventListener('abort', abort); db.close(); resolve({ status });
    };
    const abort = () => {
      try { tx?.abort(); } catch { /* May have completed; still no claim on cancellation. */ }
      finish('unavailable');
    };
    const timer = setTimeout(abort, TIMEOUT_MS);
    signal?.addEventListener('abort', abort, { once: true });
    try {
      tx = db.transaction(STORE, 'readwrite', { durability: 'strict' });
      tx.oncomplete = () => finish(signal?.aborted ? 'unavailable' : 'saved');
      tx.onabort = tx.onerror = () => finish(issue);
      // Older engines may silently ignore the options dictionary.
      if (tx.durability !== 'strict' || signal?.aborted) { abort(); return; }
      const store = tx.objectStore(STORE);
      if (store.keyPath !== 'key') { abort(); return; }
      let remaining = unique.size;
      const existing = new Map<string, unknown>();
      const apply = () => {
        const writes: StoredEntry[] = [];
        for (const entry of unique.values()) {
          const original = existing.get(entry.key), row = original === undefined ? null : storedEntry(original);
          if (original !== undefined && !row) { issue = 'unavailable'; tx!.abort(); return; }
          if ((row && row.raw !== entry.raw) || (state && !row) || (state === 'settled' && row?.state === 'quarantined')) {
            issue = 'invalid'; tx!.abort(); return;
          }
          const next: StoredEntry = row ? { ...row, ...(state ? { state } : {}) }
            : { schemaVersion: 1, ...entry, baseProfileRaw, state: 'active' };
          expected.set(entry.key, next);
          // Keep all original receipts in the readback contract, but avoid
          // rewriting unchanged terminal rows and their full baseline snapshots.
          // New/active rows and actual state transitions still require a put.
          if (!row || row.state === 'active' || row.state !== next.state) writes.push(next);
        }
        // Validate the entire batch before issuing any writes, even on retries.
        for (const row of writes) store.put(row);
      };
      for (const entry of unique.values()) {
        const request = store.get(entry.key);
        request.onsuccess = () => {
          existing.set(entry.key, request.result);
          if (--remaining === 0) {
            try { apply(); } catch { abort(); }
          }
        };
      }
    } catch { abort(); }
  });
  if (acknowledged.status !== 'saved') return { status: acknowledged.status };
  if (signal?.aborted) return { status: 'unavailable' };
  // A request success is insufficient: only transaction complete plus a new
  // readonly transaction can authorize the caller to credit localStorage.
  const checked = await readJournalSnapshot(row => expected.has(row.key) ? publicEntry(row) : undefined, signal);
  if (checked.status !== 'ready' || signal?.aborted) return { status: 'unavailable' };
  const actual = new Map(checked.entries.map((entry) => [entry.key, entry]));
  const entriesReadBack: DurableJournalEntry[] = [];
  for (const row of expected.values()) {
    const found = actual.get(row.key);
    const rank = { active: 0, settled: 1, quarantined: 2 };
    // A different tab may settle/quarantine an immutable result between strict
    // commit and read-back. Staging accepts only monotonic advancement; marking
    // still requires the exact requested terminal state.
    if (!found || found.raw !== row.raw || found.baseProfileRaw !== row.baseProfileRaw ||
        (state === null ? rank[found.state] < rank[row.state] : found.state !== row.state)) return { status: 'unavailable' };
    entriesReadBack.push(found);
  }
  return { status: 'saved', entries: entriesReadBack };
}

/** Snapshot mutable inputs before waiting; no IDB access without the gate. */
async function writeEntries(entries: readonly EntryInput[], baseProfileRaw: string | null,
  state: 'settled' | 'quarantined' | null, signal?: AbortSignal): Promise<DurableWriteResult> {
  if (signal?.aborted) return { status: 'unavailable' };
  if (!Array.isArray(entries) || entries.some(entry => !validInput(entry)) ||
      (baseProfileRaw !== null && typeof baseProfileRaw !== 'string')) return { status: 'invalid' };
  const snapshot = entries.map(({ key, raw }) => ({ key, raw }));
  const result = await withDurableJournalGate('shared', () =>
    writeEntriesUnlocked(snapshot, baseProfileRaw, state, signal), { signal });
  return result.status === 'completed' ? result.value : { status: 'unavailable' };
}

/** Immutable inserts are serialized by the IDB transaction itself and may run
 * before the profile Web Lock, holding shared journal access through read-back.
 * This operation never changes a stored payload,
 * revives a tombstone, or writes rewards. */
export function stageDurableResults(entries: readonly EntryInput[], baseProfileRaw: string | null,
  signal?: AbortSignal): Promise<DurableWriteResult> {
  return writeEntries(entries, baseProfileRaw, null, signal);
}
/** Settled rows stay durable: localStorage itself can roll back on browser crash. */
export function markDurableResults(entries: readonly EntryInput[], state: 'settled' | 'quarantined',
  signal?: AbortSignal): Promise<DurableWriteResult> {
  if (state !== 'settled' && state !== 'quarantined') return Promise.resolve({ status: 'invalid' });
  return writeEntries(entries, null, state, signal);
}
