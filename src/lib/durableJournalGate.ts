import { STORAGE_KEY } from './progression';
import { withQueuedStorageLock, type ProfileLockResult } from './profileLock';

export const DURABLE_JOURNAL_WRITE_LOCK = `${STORAGE_KEY}:durable-write`;

/** Lock order: profile -> journal (never journal -> profile). Ordinary stages
 * take only shared journal access and release it after strict commit/read-back,
 * before waiting for the wallet lock. Recovery holds exclusive journal access
 * from its snapshot through exact local rollback. No steal or fallback bypass.
 * This coordinates cooperating app versions, not arbitrary database writers. */
export function withDurableJournalGate<T>(
  mode: 'shared' | 'exclusive', operation: () => T | Promise<T>,
  options: { signal?: AbortSignal } = {},
): Promise<ProfileLockResult<T>> {
  return withQueuedStorageLock(DURABLE_JOURNAL_WRITE_LOCK, mode, operation, options);
}
