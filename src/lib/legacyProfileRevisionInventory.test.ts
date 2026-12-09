import { afterEach, describe, expect, it, vi } from 'vitest';
import { inspectLegacyRevisionRecovery, reconcileLegacyRevision, withLegacyProfileRevision } from './legacyProfileRevision';

type Inventory = { name?: string; version?: number }[];

function pendingInventory() {
  let resolve!: (value: Inventory) => void;
  let reject!: (reason: unknown) => void;
  const inventory = new Promise<Inventory>((yes, no) => { resolve = yes; reject = no; });
  const open = vi.fn(() => { throw new Error('test must never open the revision database'); });
  const getItem = vi.fn(() => null);
  const setItem = vi.fn();
  const removeItem = vi.fn();
  vi.stubGlobal('localStorage', { getItem, setItem, removeItem });
  vi.stubGlobal('indexedDB', { databases: vi.fn(() => inventory), open });
  return { resolve, reject, open, setItem, removeItem };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('legacy revision inventory lifecycle', () => {
  it.each(['may-write', 'read-only'] as const)('bounds a stalled %s inventory without opening storage or running the operation', async mode => {
    vi.useFakeTimers();
    const fixture = pendingInventory();
    const operation = vi.fn(() => true);
    let observed: unknown;
    const pending = withLegacyProfileRevision(operation, undefined, mode).then(result => { observed = result; return result; });
    try {
      await vi.advanceTimersByTimeAsync(5001);
      expect(observed).toEqual({ status: 'unavailable', reason: 'failed' });
      expect(fixture.open).not.toHaveBeenCalled();
      expect(operation).not.toHaveBeenCalled();
    } finally {
      // Settle even on the deliberately broken implementation so this test
      // does not leave an asynchronous task behind.
      fixture.resolve([{ name: 'bodyforge:legacy-profile-revision:v1' }]);
      await pending;
    }
    expect(fixture.open).not.toHaveBeenCalled();
    expect(operation).not.toHaveBeenCalled();
    expect(fixture.setItem).not.toHaveBeenCalled();
    expect(fixture.removeItem).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('does not open or create revision storage when cancelled during inventory', async () => {
    const fixture = pendingInventory();
    const controller = new AbortController();
    const operation = vi.fn(() => true);
    const pending = withLegacyProfileRevision(operation, controller.signal);
    controller.abort();
    fixture.resolve([]);
    expect(await pending).toEqual({ status: 'cancelled' });
    expect(fixture.open).not.toHaveBeenCalled();
    expect(operation).not.toHaveBeenCalled();
    expect(fixture.setItem).not.toHaveBeenCalled();
  });

  it('keeps an explicit review bounded without opening an unverified store', async () => {
    vi.useFakeTimers();
    const fixture = pendingInventory();
    vi.stubGlobal('crypto', { subtle: { digest: vi.fn(async () => new Uint8Array(32).buffer) } });
    const review = await inspectLegacyRevisionRecovery();
    expect(review?.status).toBe('empty');
    expect(review?.digest).toMatch(/^[a-f0-9]{64}$/);
    let observed: unknown;
    const pending = reconcileLegacyRevision(review!.digest).then(result => { observed = result; return result; });
    try {
      await vi.advanceTimersByTimeAsync(5001);
      expect(observed).toBe(false);
      expect(fixture.open).not.toHaveBeenCalled();
    } finally {
      fixture.resolve([{ name: 'bodyforge:legacy-profile-revision:v1' }]);
      await pending;
    }
    expect(fixture.open).not.toHaveBeenCalled();
    expect(fixture.setItem).not.toHaveBeenCalled();
    expect(fixture.removeItem).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('fails closed immediately on a rejected inventory', async () => {
    const fixture = pendingInventory();
    const operation = vi.fn(() => true);
    const pending = withLegacyProfileRevision(operation);
    fixture.reject(new Error('synthetic inventory error'));
    expect(await pending).toEqual({ status: 'unavailable', reason: 'failed' });
    expect(fixture.open).not.toHaveBeenCalled();
    expect(operation).not.toHaveBeenCalled();
  });
});
