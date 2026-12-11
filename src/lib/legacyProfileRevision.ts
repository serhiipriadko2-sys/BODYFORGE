import { PROFILE_EPOCH_KEY } from './profileEpoch';
import { withTimeout } from './withTimeout';
import { loadProfileState, profileReplacementPending, PROFILE_BACKUP_KEY, PROFILE_REPLACEMENT_MARKER_KEY, STORAGE_KEY } from './progression';

export const LEGACY_PROFILE_REVISION_DB = 'bodyforge:legacy-profile-revision:v1';
const STORE = 'revision';
const KEY = 'wallet';
const TIMEOUT_MS = 5000;
export type LegacyWalletMode = 'may-write' | 'read-only';

// A verified postimage from this document only. Never persisted, imported or
// reconstructed from an unexplained wallet/receipt mismatch.
let unpublishedRevision: { before: string; after: string } | undefined;

// An observed receipt database cannot become an unverified initial wallet
// within this document. Keep the witness in memory; never write a new
// persistent marker or infer that a fresh document knows past inventory.
const witnessedRevisionStores = new WeakSet<IDBFactory>();

async function revisionStorePresence(factory: IDBFactory): Promise<'present' | 'absent' | 'unknown'> {
  if (typeof factory.databases !== 'function') return 'unknown';
  const rows = await withTimeout(factory.databases(), TIMEOUT_MS, 'Legacy profile revision inventory');
  if (!Array.isArray(rows) || rows.some(row => typeof row?.name !== 'string')) {
    throw new Error('Legacy profile revision inventory is invalid');
  }
  if (rows.some(row => row.name === LEGACY_PROFILE_REVISION_DB)) {
    witnessedRevisionStores.add(factory);
    return 'present';
  }
  return 'absent';
}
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
  // Web Crypto has no AbortSignal argument. Bound our wait without allowing a
  // late digest to authorize a wallet callback or publish a stale receipt.
  const hash = await withTimeout(
    crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(revision))),
    TIMEOUT_MS, 'Legacy profile revision digest',
  );
  return Array.from(new Uint8Array(hash), value => value.toString(16).padStart(2, '0')).join('');
}

function openRevisionStore(factory: IDBFactory, allowCreate: boolean): Promise<{ db: IDBDatabase; created: boolean }> {
  return new Promise((resolve, reject) => {
    let active = true, created = false;
    const deadlineAt = performance.now() + TIMEOUT_MS;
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
        if (!active || performance.now() >= deadlineAt || !allowCreate) {
          fail();
          try { request.transaction?.abort(); } catch { /* Upgrade already inactive. */ }
        } else { request.result.createObjectStore(STORE); created = true; }
      };
      request.onsuccess = () => {
        const db = request.result;
        if (!active || performance.now() >= deadlineAt || !db.objectStoreNames.contains(STORE)) {
          db.close();
          fail();
          return;
        }
        active = false;
        clearTimeout(timer);
        db.onversionchange = () => db.close();
        resolve({ db, created });
      };
    } catch { fail(); }
  });
}

// Only a terminal abort event may authorize another preimage read. A timeout,
// request error without abort, or locally requested abort is not that proof.
class ConfirmedRevisionReadAbort extends Error {}

function accessRevision(db: IDBDatabase, digest?: string, confirmReadAbort = false): Promise<string | undefined> {
  return new Promise((resolve, reject) => {
    const deadlineAt = performance.now() + TIMEOUT_MS;
    const transaction = db.transaction(STORE, 'readwrite', { durability: 'strict' });
    const retryableRead = confirmReadAbort && digest === undefined;
    let active = true, requestFailed = false;
    const fail = (error = new Error('Legacy profile revision was not verified')) => {
      if (!active) return;
      active = false;
      clearTimeout(timer);
      reject(error);
    };
    const abortAndFail = () => {
      // Reject before requesting an abort so a late abort cannot become
      // confirmation of a retryable native failure.
      fail();
      try { transaction.abort(); } catch { /* Already inactive. */ }
    };
    const timer = setTimeout(abortAndFail, TIMEOUT_MS);
    transaction.onabort = () => fail(retryableRead && performance.now() < deadlineAt
      ? new ConfirmedRevisionReadAbort('Legacy revision read aborted') : undefined);
    transaction.onerror = () => {
      if (!active) return;
      if (performance.now() >= deadlineAt) { abortAndFail(); return; }
      if (retryableRead) requestFailed = true; // Await the terminal event, within the same deadline.
      else fail();
    };
    if (transaction.durability !== 'strict') {
      abortAndFail();
      return;
    }
    let request: IDBRequest;
    try {
      const store = transaction.objectStore(STORE);
      request = digest === undefined ? store.get(KEY) : store.put(digest, KEY);
    } catch {
      abortAndFail();
      return;
    }
    transaction.oncomplete = () => {
      if (!active) return;
      // A completed transaction cannot be undone here. Reject late evidence
      // rather than authorizing a wallet operation with an expired read.
      if (performance.now() >= deadlineAt || requestFailed) { fail(); return; }
      try {
        const value: unknown = digest ?? request.result;
        if (value !== undefined && (typeof value !== 'string' || !/^[a-f0-9]{64}$/.test(value))) {
          fail();
          return;
        }
        active = false;
        clearTimeout(timer);
        resolve(value);
      } catch { fail(); }
    };
  });
}

function profileSummary(profile: ReturnType<typeof loadProfileState>['profile']) {
  return { xp: profile.xp, coins: profile.coins, workouts: profile.workouts.length, fighter: profile.game.nickname };
}

// An exact, read-only snapshot of a healthy OR damaged legacy wallet.
// Do not use this path for pending replacement or a retired wallet.
export async function inspectLegacyRevisionRecovery() {
  try {
    if (profileReplacementPending()) return null;
    const before = observe();
    const state = loadProfileState({ getItem: key => key === STORAGE_KEY ? before.primary :
      key === PROFILE_BACKUP_KEY ? before.backup : key === PROFILE_EPOCH_KEY ? before.epoch : null });
    if ((state.status !== 'ready' && state.status !== 'recovery-required' && state.status !== 'empty') || state.revision !== before.primary) return null;
    const digest = await hashRevision(before);
    if (!sameRevision(before, observe()) || profileReplacementPending()) return null;
    const backup = state.backupAvailable ? loadProfileState({ getItem: key => key === STORAGE_KEY ? before.backup :
      key === PROFILE_EPOCH_KEY ? before.epoch : null }) : null;
    if (backup && backup.status !== 'ready') return null;
    return { digest, status: state.status,
      primary: state.status === 'ready' ? profileSummary(state.profile) : null,
      backup: backup ? profileSummary(backup.profile) : null };
  } catch { return null; }
}

// Explicit user confirmation binds the exact review snapshot, not an arbitrary
// current wallet. The shared authority and profile lock are held by the caller.
// An existing empty receipt store requires the same explicit review. A failed
// first bootstrap may leave it empty; never create a new store from this path.
// No wallet, backup, journal, epoch or replacement-marker writes occur here.
export async function reconcileLegacyRevision(digest: string): Promise<boolean> {
  let db: IDBDatabase | undefined;
  try {
    if (!/^[a-f0-9]{64}$/.test(digest) || (await inspectLegacyRevisionRecovery())?.digest !== digest) return false;
    const factory = indexedDB;
    if (await revisionStorePresence(factory) !== 'present') return false;
    ({ db } = await openRevisionStore(factory, false));
    const known = await accessRevision(db);
    if ((await inspectLegacyRevisionRecovery())?.digest !== digest) return false;
    if (known !== digest) await accessRevision(db, digest);
    if (await accessRevision(db) !== digest || (await inspectLegacyRevisionRecovery())?.digest !== digest) return false;
    unpublishedRevision = undefined;
    return true;
  } catch { return false; }
  finally { db?.close(); }
}

/** Call under the exclusive profile lock. A cooperating writer publishes the
 * exact wallet fingerprint before another renderer can start a mutation. */
export async function withLegacyProfileRevision<T>(
  operation: () => T | Promise<T>, signal?: AbortSignal, mode: LegacyWalletMode = 'may-write',
  replacement?: Readonly<{ marker: string; decision: 'rollback' | 'keep' }>,
): Promise<LegacyRevisionResult<T>> {
  let db: IDBDatabase | undefined;
  try {
    if (signal?.aborted) return { status: 'cancelled' };
    const factory = indexedDB;
    let presence: Awaited<ReturnType<typeof revisionStorePresence>>;
    try {
      // Inventory is read-only and unabortable. Bound the wait under the
      // profile lock; a late result must never authorize a new mutation.
      presence = await revisionStorePresence(factory);
    } catch (error) {
      if (signal?.aborted) return { status: 'cancelled' };
      throw error;
    }
    if (signal?.aborted) return { status: 'cancelled' };
    if (presence === 'absent' && witnessedRevisionStores.has(factory)) {
      return { status: 'unavailable', reason: 'stale-revision' };
    }
    // A wallet mutation must have an independently durable preimage before
    // its callback starts. Read-only callers do not create revision storage.
    // Inventory is only a snapshot: if a known database disappears before
    // open, abort the unexpected upgrade rather than rebaseline the wallet.
    let created = false;
    if (presence !== 'absent' || mode === 'may-write') {
      ({ db, created } = await openRevisionStore(factory, mode === 'may-write' && !witnessedRevisionStores.has(factory)));
      witnessedRevisionStores.add(factory);
    }
    const before = observe();
    let known: string | undefined;
    // One retry budget for all admission reads, including bootstrap read-back.
    // The exclusive wallet lock stays held. Never retry open, wallet mutation,
    // a receipt write, or a read without a confirmed terminal abort here.
    let admissionReadRetried = false;
    const readAdmission = async (database: IDBDatabase): Promise<LegacyRevisionResult<string | undefined>> => {
      try { return { status: 'completed', value: await accessRevision(database, undefined, true) }; }
      catch (error) {
        if (signal?.aborted) return { status: 'cancelled' };
        if (!(error instanceof ConfirmedRevisionReadAbort) || admissionReadRetried) throw error;
        if (!sameRevision(before, observe())) return { status: 'unavailable', reason: 'stale-revision' };
        admissionReadRetried = true;
        try { return { status: 'completed', value: await accessRevision(database, undefined, true) }; }
        catch (retryError) {
          if (signal?.aborted) return { status: 'cancelled' };
          throw retryError;
        }
      }
    };
    if (db) {
      const admission = await readAdmission(db);
      if (admission.status !== 'completed') return admission;
      known = admission.value;
    }
    if (signal?.aborted) return { status: 'cancelled' };
    if (!sameRevision(before, observe())) return { status: 'unavailable', reason: 'stale-revision' };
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
    let recoveryTarget: WalletRevision | undefined;
    if (known !== undefined && known !== beforeDigest) {
      if (!replacement || mode !== 'may-write' || localStorage.getItem(PROFILE_REPLACEMENT_MARKER_KEY) !== replacement.marker)
        return { status: 'unavailable', reason: 'stale-revision' };
      const { replacementRevisionRecovery } = await import('./profileReplacement');
      const proof = replacementRevisionRecovery(replacement.marker, replacement.decision, before);
      const predecessors = proof ? await Promise.all(proof.predecessors.map(hashRevision)) : [];
      if (!proof || !predecessors.includes(known) || !sameRevision(before, observe()) ||
          localStorage.getItem(PROFILE_REPLACEMENT_MARKER_KEY) !== replacement.marker)
        return { status: 'unavailable', reason: 'stale-revision' };
      recoveryTarget = proof.target;
    }
    if (db && known === undefined) {
      // Existing empty storage is ambiguous: an older build could have
      // changed the wallet before its first receipt failed. Do not silently
      // accept it as a new baseline, even if the current bytes parse.
      if (!created || mode !== 'may-write') return { status: 'unavailable', reason: 'stale-revision' };
      if (signal?.aborted) return { status: 'cancelled' };
      try { await accessRevision(db, beforeDigest); }
      catch {
        if (signal?.aborted) return { status: 'cancelled' };
        if (!sameRevision(before, observe())) throw new Error('Legacy profile changed before bootstrap retry');
        await accessRevision(db, beforeDigest);
      }
      const readBack = await readAdmission(db);
      if (readBack.status !== 'completed') return readBack;
      known = readBack.value;
      if (known !== beforeDigest || !sameRevision(before, observe())) {
        throw new Error('Legacy profile preimage did not persist');
      }
    }
    if (signal?.aborted) return { status: 'cancelled' };
    let outcome: unknown;
    try {
      const value = await operation();
      outcome = value;
      return { status: 'completed', value };
    } finally {
      const after = observe();
      const settledRecovery = !!recoveryTarget && typeof outcome === 'object' && outcome !== null && 'status' in outcome &&
        outcome.status === (replacement?.decision === 'keep' ? 'finalized' : 'rolled-back');
      // Never publish an arbitrary or incomplete recovery prefix. A failed
      // recovery retains its previous receipt and exact marker for retry.
      if (settledRecovery && (!sameRevision(recoveryTarget!, after) || profileReplacementPending()))
        throw new Error('Legacy replacement settlement did not match the confirmed target');
      if (recoveryTarget ? settledRecovery : !sameRevision(before, after)) {
        const digest = await hashRevision(after);
        if (!sameRevision(after, observe())) throw new Error('Legacy profile changed during revision verification');
        // A declared read-only wallet operation must not publish changed
        // bytes. Every actual writer must already hold its verified receipt.
        if (mode === 'read-only' || !db || known === undefined) throw new Error('Legacy wallet write without preimage');
        if (!sameRevision(after, observe())) throw new Error('Legacy profile changed while opening revision storage');
        // Retain a same-document proof before the potentially failing IDB
        // publication. A receipt must already bind the exact preimage.
        if (known === beforeDigest || settledRecovery) {
          unpublishedRevision = { before: known, after: digest };
        }
        try {
          await accessRevision(db, digest);
        } catch {
          // A transient transaction failure may be retried under the same
          // exclusive lock. The wallet operation has already run exactly once.
          if (!sameRevision(after, observe())) throw new Error('Legacy profile changed before revision retry');
          await accessRevision(db, digest);
        }
        if (await accessRevision(db) !== digest || !sameRevision(after, observe()) || (settledRecovery && profileReplacementPending())) {
          throw new Error('Legacy profile revision did not persist');
        }
        unpublishedRevision = undefined;
      }
    }
  } catch {
    return { status: 'unavailable', reason: 'failed' };
  } finally { db?.close(); }
}
