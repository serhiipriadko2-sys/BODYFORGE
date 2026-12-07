import { PROFILE_EPOCH_KEY } from './profileEpoch';
import { loadProfileState, profileReplacementPending, PROFILE_BACKUP_KEY, STORAGE_KEY } from './progression';

export const LEGACY_PROFILE_REVISION_DB = 'bodyforge:legacy-profile-revision:v1';
const STORE = 'revision';
const KEY = 'wallet';
const TIMEOUT_MS = 5000;

// A verified postimage from this document only. Never persisted, imported or
// reconstructed from an unexplained wallet/receipt mismatch.
let unpublishedRevision: { before: string; after: string } | undefined;

type WalletRevision = { primary: string | null; backup: string | null; epoch: string | null };
export type LegacyRevisionResult<T> =
  | { status: 'completed'; value: T }
  | { status: 'cancelled' }
  | { status: 'unavailable'; reason: 'failed' | 'stale-revision' };

function observe(): WalletRevision {
  return {
    primary: localStorage.getItem(STORAGE_KEY),
    backup: localStorage.getItem(PROFILE_BACKUP_KEY),
    epoch: localStorage.getItem(PROFILE_EPOCH_KEY),
  };
}

function sameRevision(first: WalletRevision, second: WalletRevision): boolean {
  return first.primary === second.primary && first.backup === second.backup && first.epoch === second.epoch;
}

async function hashRevision(revision: WalletRevision): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(revision)));
  return Array.from(new Uint8Array(hash), value => value.toString(16).padStart(2, '0')).join('');
}

function openRevisionStore(factory: IDBFactory): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    let active = true;
    const fail = () => {
      if (!active) return;
      active = false;
      clearTimeout(timer);
      reject(new Error('Legacy profile revision store is unavailable'));
    };
    const timer = setTimeout(fail, TIMEOUT_MS);
    try {
      const request = factory.open(LEGACY_PROFILE_REVISION_DB, 1);
      request.onblocked = request.onerror = fail;
      request.onupgradeneeded = () => {
        if (!active) request.transaction?.abort();
        else request.result.createObjectStore(STORE);
      };
      request.onsuccess = () => {
        const db = request.result;
        if (!active || !db.objectStoreNames.contains(STORE)) {
          db.close();
          fail();
          return;
        }
        active = false;
        clearTimeout(timer);
        db.onversionchange = () => db.close();
        resolve(db);
      };
    } catch { fail(); }
  });
}

function accessRevision(db: IDBDatabase, digest?: string): Promise<string | undefined> {
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE, 'readwrite', { durability: 'strict' });
    const fail = () => {
      clearTimeout(timer);
      reject(new Error('Legacy profile revision was not verified'));
    };
    const timer = setTimeout(() => {
      try { transaction.abort(); } catch { /* Already inactive. */ }
      fail();
    }, TIMEOUT_MS);
    transaction.onabort = fail;
    transaction.onerror = fail;
    if (transaction.durability !== 'strict') {
      transaction.abort();
      return;
    }
    let request: IDBRequest;
    try {
      const store = transaction.objectStore(STORE);
      request = digest === undefined ? store.get(KEY) : store.put(digest, KEY);
    } catch {
      transaction.abort();
      fail();
      return;
    }
    transaction.oncomplete = () => {
      const value: unknown = digest ?? request.result;
      if (value !== undefined && (typeof value !== 'string' || !/^[a-f0-9]{64}$/.test(value))) {
        fail();
        return;
      }
      clearTimeout(timer);
      resolve(value);
    };
  });
}

/** Read exact local bytes for the recovery panel without opening IndexedDB. */
export async function inspectLegacyRevisionRecovery() {
  try {
    if (profileReplacementPending()) return null;
    const before = observe();
    const state = loadProfileState();
    if (state.status !== 'ready' || state.revision !== before.primary) return null;
    const digest = await hashRevision(before);
    if (!sameRevision(before, observe()) || profileReplacementPending()) return null;
    const { xp, coins, workouts, game } = state.profile;
    return { digest, xp, coins, workouts: workouts.length, fighter: game.nickname };
  } catch { return null; }
}

/** User-confirmed checkpoint of the exact selected wallet. The shared write
 * lock and entry fence must be held. This path does not write wallet bytes. */
export async function reconcileLegacyRevision(digest: string): Promise<boolean> {
  let db: IDBDatabase | undefined;
  try {
    if ((await inspectLegacyRevisionRecovery())?.digest !== digest) return false;
    db = await openRevisionStore(indexedDB);
    if ((await inspectLegacyRevisionRecovery())?.digest !== digest) return false;
    await accessRevision(db, digest);
    return await accessRevision(db) === digest && (await inspectLegacyRevisionRecovery())?.digest === digest;
  } catch { return false; }
  finally { db?.close(); }
}

/** Call under the exclusive profile lock. A cooperating writer publishes the
 * exact wallet fingerprint before another renderer can start a mutation. */
export async function withLegacyProfileRevision<T>(
  operation: () => T | Promise<T>, signal?: AbortSignal,
): Promise<LegacyRevisionResult<T>> {
  let db: IDBDatabase | undefined;
  try {
    if (signal?.aborted) return { status: 'cancelled' };
    const factory = indexedDB;
    const existing = typeof factory.databases !== 'function' ||
      (await factory.databases()).some(database => database.name === LEGACY_PROFILE_REVISION_DB);
    if (existing) db = await openRevisionStore(factory);
    const known = db && await accessRevision(db);
    const before = observe();
    const beforeDigest = await hashRevision(before);
    if (!sameRevision(before, observe())) {
      return { status: 'unavailable', reason: 'stale-revision' };
    }
    if (signal?.aborted) return { status: 'cancelled' };
    if (unpublishedRevision) {
      const candidate = unpublishedRevision;
      // Only the exact postimage of our own failed publication can repair
      // its still-matching predecessor receipt. A different receipt or wallet
      // invalidates this volatile proof. Never repeat the original callback.
      if (db && beforeDigest === candidate.after &&
          (known === candidate.before || known === candidate.after)) {
        if (known !== candidate.after) await accessRevision(db, candidate.after);
        if (await accessRevision(db) !== candidate.after || !sameRevision(before, observe())) {
          throw new Error('Legacy profile changed during publication recovery');
        }
        unpublishedRevision = undefined;
        return { status: 'unavailable', reason: 'stale-revision' };
      }
      unpublishedRevision = undefined;
    }
    if (known !== undefined && known !== beforeDigest) {
      return { status: 'unavailable', reason: 'stale-revision' };
    }
    try {
      return { status: 'completed', value: await operation() };
    } finally {
      const after = observe();
      if (!sameRevision(before, after)) {
        const digest = await hashRevision(after);
        if (!sameRevision(after, observe())) throw new Error('Legacy profile changed during revision verification');
        // Read-only preparation or a cancelled migration creates no store.
        db ??= await openRevisionStore(factory);
        if (!sameRevision(after, observe())) throw new Error('Legacy profile changed while opening revision storage');
        // Retain a same-document proof before the potentially failing IDB
        // publication. A receipt must already bind the exact preimage.
        if (known !== undefined && known === beforeDigest) {
          unpublishedRevision = { before: beforeDigest, after: digest };
        }
        try {
          await accessRevision(db, digest);
        } catch {
          // A transient transaction failure may be retried under the same
          // exclusive lock. The wallet operation has already run exactly once.
          if (!sameRevision(after, observe())) throw new Error('Legacy profile changed before revision retry');
          await accessRevision(db, digest);
        }
        if (await accessRevision(db) !== digest || !sameRevision(after, observe())) {
          throw new Error('Legacy profile revision did not persist');
        }
        unpublishedRevision = undefined;
      }
    }
  } catch {
    return { status: 'unavailable', reason: 'failed' };
  } finally { db?.close(); }
}
