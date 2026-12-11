import { STORAGE_KEY } from './progression';

export const PROFILE_WRITE_LOCK = `${STORAGE_KEY}:write`;
export const PROFILE_WRITE_WAIT_MS = 10000;
export type ProfileWriteIssue = 'unsupported' | 'timeout' | 'failed' | 'retired' | 'authority-unknown' | 'stale-revision';
export type ProfileLockResult<T> =
  | { status: 'completed'; value: T }
  | { status: 'cancelled' }
  | { status: 'unavailable'; reason: ProfileWriteIssue };

/** Shared lifecycle policy for the fixed wallet and journal lock wrappers.
 * Coordination protects cooperating writers, not old clients or manual writes.
 * Async operations retain the lock through settlement. A caller that cancels
 * after grant must check its own signal before starting subsequent writes. */
export async function withQueuedStorageLock<T>(
  name: string, mode: 'shared' | 'exclusive',
  operation: () => T | Promise<T>, options: { signal?: AbortSignal } = {},
): Promise<ProfileLockResult<T>> {
  if (options.signal?.aborted) return { status: 'cancelled' };
  const controller = new AbortController();
  const cancel = () => controller.abort();
  options.signal?.addEventListener('abort', cancel);
  const deadlineAt = performance.now() + PROFILE_WRITE_WAIT_MS;
  const deadline = setTimeout(cancel, PROFILE_WRITE_WAIT_MS);
  let operationStarted = false;
  try {
    if (typeof navigator === 'undefined' || !navigator.locks?.request) {
      return { status: 'unavailable', reason: 'unsupported' };
    }
    return await navigator.locks.request(name, { mode, signal: controller.signal }, async () => {
      // This deadline bounds queueing only; owned durable work must settle
      // before the browser may grant a competing writer the same lock.
      clearTimeout(deadline);
      // The timer task may be delayed by a busy renderer. A late grant
      // must not authorize a write even if the timer has not run yet.
      if (controller.signal.aborted || performance.now() >= deadlineAt) return options.signal?.aborted
        ? { status: 'cancelled' as const } : { status: 'unavailable' as const, reason: 'timeout' as const };
      operationStarted = true;
      return { status: 'completed' as const, value: await operation() };
    });
  } catch {
    // After grant, cancellation is not evidence that a failed write was harmless.
    if (operationStarted) return { status: 'unavailable', reason: 'failed' };
    return options.signal?.aborted ? { status: 'cancelled' }
      : { status: 'unavailable', reason: controller.signal.aborted ? 'timeout' : 'failed' };
  } finally {
    clearTimeout(deadline);
    options.signal?.removeEventListener('abort', cancel);
  }
}

/** Exclusive wallet coordination. Keep the existing public key and result contract. */
export function withProfileWriteLock<T>(
  operation: () => T | Promise<T>, options: { signal?: AbortSignal } = {},
): Promise<ProfileLockResult<T>> {
  return withQueuedStorageLock(PROFILE_WRITE_LOCK, 'exclusive', operation, options);
}
