import { afterEach, describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { inspectLegacyRevisionRecovery, withLegacyProfileRevision, LEGACY_PROFILE_REVISION_DB } from './legacyProfileRevision';
import { STORAGE_KEY, PROFILE_BACKUP_KEY } from './progression';
import { PROFILE_EPOCH_KEY } from './profileEpoch';

// Deliberately narrow controllable request/transaction fixture, not a browser
// emulator. The source-mode publication E2E retains real IndexedDB coverage.
type Handler = (() => void) | null;
type ReadFault = 'ok' | 'abort' | 'error-abort' | 'error-complete' | 'hold';
function fixture(options: { existing?: boolean; store?: boolean; durability?: string; holdRead?: boolean; readFaults?: ReadFault[]; onReadAbort?: () => void; onReadComplete?: () => void } = {}) {
  const values = new Map<string, string>();
  const events: string[] = [];
  let known: string | undefined, store = options.store ?? options.existing ?? false;
  const getItem = vi.fn((key: string) => values.get(key) ?? null);
  const setItem = vi.fn((key: string, value: string) => { values.set(key, value); });
  const removeItem = vi.fn((key: string) => { values.delete(key); });
  const close = vi.fn(() => { events.push('close'); });
  const createObjectStore = vi.fn((name: string) => { expect(name).toBe('revision'); store = true; events.push('upgrade'); });
  const objectStore = vi.fn();
  const abortTransaction = vi.fn();
  const transaction = vi.fn((name: string, mode: string, opts: { durability: string }) => {
    expect([name, mode, opts.durability]).toEqual(['revision', 'readwrite', 'strict']);
    const tx = {
      durability: options.durability ?? 'strict',
      onabort: null as Handler, onerror: null as Handler, oncomplete: null as Handler,
      abort: () => { abortTransaction(); queueMicrotask(() => tx.onabort?.()); },
      objectStore: (n: string) => {
        expect(n).toBe('revision'); objectStore();
        return {
          get: (key: string) => {
            expect(key).toBe('wallet'); events.push('read');
            const request = { result: known };
            const fault = options.readFaults?.shift();
            if (fault === 'abort' || fault === 'error-abort') queueMicrotask(() => {
              if (fault === 'error-abort') { events.push('read-error'); tx.onerror?.(); }
              events.push('read-abort'); options.onReadAbort?.(); tx.onabort?.();
            });
            else if (fault === 'error-complete') queueMicrotask(() => {
              events.push('read-error'); tx.onerror?.();
              events.push('read-complete'); tx.oncomplete?.();
            });
            else if (!options.holdRead && fault !== 'hold') queueMicrotask(() => { events.push('read-complete'); options.onReadComplete?.(); tx.oncomplete?.(); });
            return request;
          },
          put: (digest: string, key: string) => {
            expect(key).toBe('wallet'); expect(digest).toMatch(/^[a-f0-9]{64}$/); events.push('write');
            queueMicrotask(() => { known = digest; events.push('write-complete'); tx.oncomplete?.(); });
            return {};
          },
        };
      },
    };
    return tx;
  });
  const db = { close, createObjectStore, objectStoreNames: { contains: (name: string) => name === 'revision' && store }, transaction, onversionchange: null };
  const abortUpgrade = vi.fn(() => { events.push('upgrade-abort'); });
  const request = { result: db, transaction: { abort: abortUpgrade }, onblocked: null as Handler, onerror: null as Handler, onupgradeneeded: null as Handler, onsuccess: null as Handler };
  let opened!: () => void;
  const opening = new Promise<void>(resolve => { opened = resolve; });
  const open = vi.fn((name: string, version: number) => {
    expect([name, version]).toEqual([LEGACY_PROFILE_REVISION_DB, 1]); events.push('open'); opened(); return request;
  });
  vi.stubGlobal('localStorage', { getItem, setItem, removeItem });
  vi.stubGlobal('indexedDB', { databases: vi.fn(async () => options.existing ? [{ name: LEGACY_PROFILE_REVISION_DB, version: 1 }] : []), open });
  const digest = () => createHash('sha256').update(JSON.stringify({ primary: values.get(STORAGE_KEY) ?? null, backup: values.get(PROFILE_BACKUP_KEY) ?? null, epoch: values.get(PROFILE_EPOCH_KEY) ?? null })).digest('hex');
  return { values, events, setItem, removeItem, close, createObjectStore, transaction, objectStore, abortTransaction, abortUpgrade, open, opening, request, digest, known: () => known };
}
const failed = { status: 'unavailable', reason: 'failed' };
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
function noWallet(f: ReturnType<typeof fixture>, operation: ReturnType<typeof vi.fn>) {
  expect(operation).not.toHaveBeenCalled(); expect(f.setItem).not.toHaveBeenCalled(); expect(f.removeItem).not.toHaveBeenCalled(); expect(f.values.size).toBe(0);
}
describe('legacy receipt open and strict transaction lifecycle', () => {
  it('durably reads the exact preimage before one callback and verifies its postimage', async () => {
    const f = fixture(), before = f.digest();
    const operation = vi.fn(() => {
      expect(f.known()).toBe(before);
      expect(f.events.slice(-2)).toEqual(['read', 'read-complete']);
      f.events.push('operation'); f.setItem(STORAGE_KEY, '{"coins":17}'); return 17;
    });
    const pending = withLegacyProfileRevision(operation);
    await f.opening; f.request.onupgradeneeded?.(); f.request.onsuccess?.();
    expect(await pending).toEqual({ status: 'completed', value: 17 });
    expect(f.known()).toBe(f.digest()); expect(operation).toHaveBeenCalledTimes(1);
    expect(f.events).toEqual(['open','upgrade','read','read-complete','write','write-complete','read','read-complete','operation','write','write-complete','read','read-complete','close']);
    expect(f.close).toHaveBeenCalledTimes(1);
  });
  it('refuses a successfully opened database without the required object store', async () => {
    const f = fixture({ existing: true, store: false }), operation = vi.fn();
    const pending = withLegacyProfileRevision(operation);
    await f.opening; f.request.onsuccess?.();
    expect(await pending).toEqual(failed); noWallet(f, operation);
    expect(f.transaction).not.toHaveBeenCalled(); expect(f.close).toHaveBeenCalledTimes(1);
  });
  it('fails on a blocked open and closes a late connection without starting work', async () => {
    const f = fixture({ existing: true }), operation = vi.fn();
    const pending = withLegacyProfileRevision(operation);
    await f.opening; f.request.onblocked?.();
    expect(await pending).toEqual(failed); f.request.onsuccess?.(); noWallet(f, operation);
    expect(f.transaction).not.toHaveBeenCalled(); expect(f.close).toHaveBeenCalledTimes(1);
  });
  it('fails closed on open error', async () => {
    const f = fixture(), operation = vi.fn();
    const pending = withLegacyProfileRevision(operation);
    await f.opening; f.request.onerror?.();
    expect(await pending).toEqual(failed); noWallet(f, operation);
    expect(f.createObjectStore).not.toHaveBeenCalled(); expect(f.transaction).not.toHaveBeenCalled();
  });
  it('a delayed upgrade after the opening deadline is aborted, never creates a store', async () => {
    vi.useFakeTimers(); const f = fixture(), operation = vi.fn();
    const pending = withLegacyProfileRevision(operation);
    await f.opening; await vi.advanceTimersByTimeAsync(5001);
    expect(await pending).toEqual(failed); f.request.onupgradeneeded?.(); noWallet(f, operation);
    expect(f.abortUpgrade).toHaveBeenCalledTimes(1); expect(f.createObjectStore).not.toHaveBeenCalled();
    expect(f.transaction).not.toHaveBeenCalled(); expect(vi.getTimerCount()).toBe(0);
  });
  it('a late successful connection after an upgrade and deadline is closed, no callback', async () => {
    vi.useFakeTimers(); const f = fixture(), operation = vi.fn();
    const pending = withLegacyProfileRevision(operation);
    await f.opening; f.request.onupgradeneeded?.(); await vi.advanceTimersByTimeAsync(5001);
    expect(await pending).toEqual(failed); f.request.onsuccess?.(); noWallet(f, operation);
    expect(f.createObjectStore).toHaveBeenCalledTimes(1); expect(f.close).toHaveBeenCalledTimes(1);
    expect(f.transaction).not.toHaveBeenCalled(); expect(f.known()).toBeUndefined(); expect(vi.getTimerCount()).toBe(0);
  });

  it('closes a connection delivered at its elapsed deadline before timer dispatch', async () => {
    let now = 0;
    vi.stubGlobal('performance', { now: () => now });
    const f = fixture({ existing: true }), operation = vi.fn();
    const pending = withLegacyProfileRevision(operation);
    await f.opening; now = 5000; f.request.onsuccess?.();
    expect(await pending).toEqual(failed); noWallet(f, operation);
    expect(f.transaction).not.toHaveBeenCalled(); expect(f.close).toHaveBeenCalledTimes(1);
  });
  it('aborts an upgrade delivered after its elapsed deadline before timer dispatch', async () => {
    let now = 0;
    vi.stubGlobal('performance', { now: () => now });
    const f = fixture(), operation = vi.fn();
    const pending = withLegacyProfileRevision(operation);
    await f.opening; now = 5001; f.request.onupgradeneeded?.(); f.request.onsuccess?.();
    expect(await pending).toEqual(failed); noWallet(f, operation);
    expect(f.abortUpgrade).toHaveBeenCalledTimes(1);
    expect(f.createObjectStore).not.toHaveBeenCalled(); expect(f.transaction).not.toHaveBeenCalled();
    expect(f.close).toHaveBeenCalledTimes(1);
  });
  it('refuses a completed read beyond the elapsed transaction deadline', async () => {
    let now = 0;
    vi.stubGlobal('performance', { now: () => now });
    const f = fixture({ onReadComplete: () => { now = 5000; } }), operation = vi.fn();
    const pending = withLegacyProfileRevision(operation);
    await f.opening; f.request.onupgradeneeded?.(); f.request.onsuccess?.();
    expect(await pending).toEqual(failed); noWallet(f, operation);
    expect(f.transaction).toHaveBeenCalledTimes(1); expect(f.events).not.toContain('write');
    expect(f.abortTransaction).not.toHaveBeenCalled(); expect(f.close).toHaveBeenCalledTimes(1);
  });
  it.each(['abort', 'error-abort'] as const)('does not retry a native %s delivered beyond the elapsed read deadline', async fault => {
    let now = 0;
    vi.stubGlobal('performance', { now: () => now });
    const f = fixture({ readFaults: [fault], onReadAbort: () => { now = 5000; } }), operation = vi.fn();
    const pending = withLegacyProfileRevision(operation);
    await f.opening; f.request.onupgradeneeded?.(); f.request.onsuccess?.();
    expect(await pending).toEqual(failed); noWallet(f, operation);
    expect(f.transaction).toHaveBeenCalledTimes(1); expect(f.events).not.toContain('write');
    expect(f.close).toHaveBeenCalledTimes(1);
  });

  it.each([5000, 7713])('rejects a late successful open at %i ms even before the timer callback', async elapsed => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    let clock = 100;
    vi.stubGlobal('performance', { now: () => clock });
    const f = fixture({ existing: true }), operation = vi.fn(() => 42);
    const pending = withLegacyProfileRevision(operation);
    await f.opening;
    clock += elapsed; // The timer task is deliberately not delivered.
    f.request.onsuccess?.();
    expect(await pending).toEqual(failed); noWallet(f, operation);
    expect(f.transaction).not.toHaveBeenCalled(); expect(f.close).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('aborts an upgrade delivered at its deadline before the timer callback', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    let clock = 100;
    vi.stubGlobal('performance', { now: () => clock });
    const f = fixture(), operation = vi.fn(() => 42);
    const pending = withLegacyProfileRevision(operation);
    await f.opening; clock += 5000;
    f.request.onupgradeneeded?.(); f.request.onsuccess?.();
    expect(await pending).toEqual(failed); noWallet(f, operation);
    expect(f.abortUpgrade).toHaveBeenCalledTimes(1); expect(f.createObjectStore).not.toHaveBeenCalled();
    expect(f.transaction).not.toHaveBeenCalled(); expect(f.close).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('closes a late successful open after a timely upgrade without starting receipt work', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    let clock = 100;
    vi.stubGlobal('performance', { now: () => clock });
    const f = fixture(), operation = vi.fn(() => 42);
    const pending = withLegacyProfileRevision(operation);
    await f.opening; clock += 4999; f.request.onupgradeneeded?.();
    clock += 1; f.request.onsuccess?.();
    expect(await pending).toEqual(failed); noWallet(f, operation);
    expect(f.createObjectStore).toHaveBeenCalledTimes(1);
    expect(f.transaction).not.toHaveBeenCalled(); expect(f.close).toHaveBeenCalledTimes(1);
    expect(f.known()).toBeUndefined(); expect(vi.getTimerCount()).toBe(0);
  });

  it('admits a successful open strictly before the deadline', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    let clock = 100;
    vi.stubGlobal('performance', { now: () => clock });
    const f = fixture(), operation = vi.fn(() => 42);
    const pending = withLegacyProfileRevision(operation);
    await f.opening; clock += 4999;
    f.request.onupgradeneeded?.(); f.request.onsuccess?.();
    expect(await pending).toEqual({ status: 'completed', value: 42 });
    expect(operation).toHaveBeenCalledTimes(1); expect(f.known()).toBe(f.digest());
    expect(f.close).toHaveBeenCalledTimes(1); expect(vi.getTimerCount()).toBe(0);
  });

  it('refuses unexpected creation after inventory positively identified the receipt database', async () => {
    const f = fixture({ existing: true, store: false }), operation = vi.fn(() => 42);
    const pending = withLegacyProfileRevision(operation);
    await f.opening; f.request.onupgradeneeded?.(); f.request.onsuccess?.();
    expect(await pending).toEqual(failed);
    noWallet(f, operation);
    expect(f.abortUpgrade).toHaveBeenCalledTimes(1);
    expect(f.createObjectStore).not.toHaveBeenCalled();
    expect(f.transaction).not.toHaveBeenCalled();
    expect(f.close).toHaveBeenCalledTimes(1);
  });
  it('does not bootstrap again in a document that already witnessed the receipt store', async () => {
    const options = { existing: false }, f = fixture(options);
    const initial = withLegacyProfileRevision(() => 42);
    await f.opening; f.request.onupgradeneeded?.(); f.request.onsuccess?.();
    expect(await initial).toEqual({ status: 'completed', value: 42 });
    expect(f.known()).toBe(f.digest());
    // Simulate the non-cooperating deletion of the receipt database after
    // this document successfully observed it. Never authorize a new baseline.
    const operation = vi.fn(() => 99);
    f.open.mockImplementationOnce(() => {
      queueMicrotask(() => { f.request.onupgradeneeded?.(); f.request.onsuccess?.(); });
      return f.request;
    });
    expect(await withLegacyProfileRevision(operation)).toEqual({ status: 'unavailable', reason: 'stale-revision' });
    noWallet(f, operation);
    expect(f.open).toHaveBeenCalledTimes(1);
    expect(f.createObjectStore).toHaveBeenCalledTimes(1);
  });
  it('rejects relaxed durability before any object-store read or wallet mutation', async () => {
    const f = fixture({ existing: true, durability: 'relaxed' }), operation = vi.fn();
    const pending = withLegacyProfileRevision(operation);
    await f.opening; f.request.onsuccess?.();
    expect(await pending).toEqual(failed); noWallet(f, operation);
    expect(f.transaction).toHaveBeenCalledTimes(1); expect(f.objectStore).not.toHaveBeenCalled();
    expect(f.abortTransaction).toHaveBeenCalledTimes(1); expect(f.close).toHaveBeenCalledTimes(1);
  });
  it.each(['abort', 'error-abort'] as const)('retries one confirmed initial %s before the first receipt and exactly one wallet callback', async fault => {
    const f = fixture({ readFaults: [fault] }), before = f.digest();
    const operation = vi.fn(() => {
      expect(f.known()).toBe(before);
      f.setItem(STORAGE_KEY, '{"coins":17}'); return 17;
    });
    const pending = withLegacyProfileRevision(operation);
    await f.opening; f.request.onupgradeneeded?.(); f.request.onsuccess?.();
    expect(await pending).toEqual({ status: 'completed', value: 17 });
    expect(f.events.filter(e => e === 'read-abort')).toHaveLength(1);
    expect(f.events.filter(e => e === 'write')).toHaveLength(2);
    expect(f.known()).toBe(f.digest()); expect(operation).toHaveBeenCalledTimes(1);
    expect(f.setItem).toHaveBeenCalledTimes(1); expect(f.close).toHaveBeenCalledTimes(1);
  });


  it.each(['abort', 'error-abort'] as const)('retries one confirmed bootstrap read-back %s before admitting the first mutation', async fault => {
    const f = fixture({ readFaults: ['ok', fault] }), before = f.digest();
    const operation = vi.fn(() => {
      expect(f.known()).toBe(before);
      expect(f.events.slice(-2)).toEqual(['read', 'read-complete']);
      f.events.push('operation'); f.setItem(STORAGE_KEY, '{"coins":17}'); return 17;
    });
    const pending = withLegacyProfileRevision(operation);
    await f.opening; f.request.onupgradeneeded?.(); f.request.onsuccess?.();
    expect(await pending).toEqual({ status: 'completed', value: 17 });
    expect(f.events.filter(e => e === 'read-abort')).toHaveLength(1);
    expect(f.events.filter(e => e === 'write')).toHaveLength(2);
    expect(f.events.filter(e => e === 'read')).toHaveLength(4);
    expect(f.known()).toBe(f.digest()); expect(operation).toHaveBeenCalledTimes(1);
    expect(f.setItem).toHaveBeenCalledTimes(1); expect(f.close).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['ok', 'abort', 'error-abort'],
    ['abort', 'ok', 'error-abort'],
  ] as ReadFault[][])('shares one admission read retry across initial and bootstrap read-back faults %s', async (...faults) => {
    const f = fixture({ readFaults: faults }), before = f.digest(), operation = vi.fn();
    const pending = withLegacyProfileRevision(operation);
    await f.opening; f.request.onupgradeneeded?.(); f.request.onsuccess?.();
    expect(await pending).toEqual(failed); noWallet(f, operation);
    expect(f.events.filter(e => e === 'read-abort')).toHaveLength(2);
    expect(f.events.filter(e => e === 'write')).toHaveLength(1);
    expect(f.events.filter(e => e === 'read')).toHaveLength(3);
    expect(f.known()).toBe(before); expect(f.close).toHaveBeenCalledTimes(1);
  });

  it('refuses bootstrap read-back retry after cancellation', async () => {
    const controller = new AbortController();
    const f = fixture({ readFaults: ['ok', 'abort'], onReadAbort: () => controller.abort() });
    const before = f.digest(), operation = vi.fn(), pending = withLegacyProfileRevision(operation, controller.signal);
    await f.opening; f.request.onupgradeneeded?.(); f.request.onsuccess?.();
    expect(await pending).toEqual({ status: 'cancelled' }); noWallet(f, operation);
    expect(f.events.filter(e => e === 'read')).toHaveLength(2);
    expect(f.events.filter(e => e === 'write')).toHaveLength(1); expect(f.known()).toBe(before);
  });

  it('refuses bootstrap read-back retry after foreign wallet drift', async () => {
    const f = fixture({ readFaults: ['ok', 'abort'], onReadAbort: () => f.values.set(STORAGE_KEY, '{"coins":99}') });
    const before = f.digest(), operation = vi.fn(), pending = withLegacyProfileRevision(operation);
    await f.opening; f.request.onupgradeneeded?.(); f.request.onsuccess?.();
    expect(await pending).toEqual({ status: 'unavailable', reason: 'stale-revision' });
    expect(operation).not.toHaveBeenCalled(); expect(f.setItem).not.toHaveBeenCalled();
    expect(f.values.get(STORAGE_KEY)).toBe('{"coins":99}'); expect(f.known()).toBe(before);
    expect(f.events.filter(e => e === 'read')).toHaveLength(2);
    expect(f.events.filter(e => e === 'write')).toHaveLength(1);
  });

  it('refuses a bootstrap read-back error without terminal abort', async () => {
    const f = fixture({ readFaults: ['ok', 'error-complete'] }), before = f.digest(), operation = vi.fn();
    const pending = withLegacyProfileRevision(operation);
    await f.opening; f.request.onupgradeneeded?.(); f.request.onsuccess?.();
    expect(await pending).toEqual(failed); noWallet(f, operation);
    expect(f.events.filter(e => e === 'read')).toHaveLength(2);
    expect(f.events.filter(e => e === 'write')).toHaveLength(1); expect(f.known()).toBe(before);
  });

  it('refuses two confirmed read aborts with no wallet mutation or receipt publication', async () => {
    const f = fixture({ readFaults: ['abort', 'error-abort'] }), operation = vi.fn();
    const pending = withLegacyProfileRevision(operation);
    await f.opening; f.request.onupgradeneeded?.(); f.request.onsuccess?.();
    expect(await pending).toEqual(failed); noWallet(f, operation);
    expect(f.transaction).toHaveBeenCalledTimes(2);
    expect(f.events.filter(e => e === 'read-abort')).toHaveLength(2);
    expect(f.known()).toBeUndefined(); expect(f.close).toHaveBeenCalledTimes(1);
  });

  it('refuses read retry after cancellation at the abort boundary', async () => {
    const controller = new AbortController();
    const f = fixture({ readFaults: ['abort'], onReadAbort: () => controller.abort() });
    const operation = vi.fn(), pending = withLegacyProfileRevision(operation, controller.signal);
    await f.opening; f.request.onupgradeneeded?.(); f.request.onsuccess?.();
    expect(await pending).toEqual({ status: 'cancelled' }); noWallet(f, operation);
    expect(f.transaction).toHaveBeenCalledTimes(1); expect(f.known()).toBeUndefined();
  });

  it('refuses read retry after exact wallet drift at the abort boundary', async () => {
    const f = fixture({ readFaults: ['abort'], onReadAbort: () => f.values.set(STORAGE_KEY, '{"coins":99}') });
    const operation = vi.fn(), pending = withLegacyProfileRevision(operation);
    await f.opening; f.request.onupgradeneeded?.(); f.request.onsuccess?.();
    expect(await pending).toEqual({ status: 'unavailable', reason: 'stale-revision' });
    expect(operation).not.toHaveBeenCalled(); expect(f.setItem).not.toHaveBeenCalled();
    expect(f.values.get(STORAGE_KEY)).toBe('{"coins":99}');
    expect(f.transaction).toHaveBeenCalledTimes(1); expect(f.known()).toBeUndefined();
  });

  it('does not retry or admit a read reporting error without a confirmed abort', async () => {
    const f = fixture({ readFaults: ['error-complete'] }), operation = vi.fn();
    const pending = withLegacyProfileRevision(operation);
    await f.opening; f.request.onupgradeneeded?.(); f.request.onsuccess?.();
    expect(await pending).toEqual(failed); noWallet(f, operation);
    expect(f.transaction).toHaveBeenCalledTimes(1); expect(f.known()).toBeUndefined();
  });

  it('does not retry a read whose deadline expired even if our own abort later completes', async () => {
    vi.useFakeTimers(); const f = fixture({ readFaults: ['hold'] }), operation = vi.fn();
    const pending = withLegacyProfileRevision(operation);
    await f.opening; f.request.onupgradeneeded?.(); f.request.onsuccess?.();
    await vi.advanceTimersByTimeAsync(5001);
    expect(await pending).toEqual(failed); noWallet(f, operation);
    expect(f.transaction).toHaveBeenCalledTimes(1); expect(f.abortTransaction).toHaveBeenCalledTimes(1);
    expect(f.known()).toBeUndefined(); expect(vi.getTimerCount()).toBe(0);
  });

  it('a confirmed retry of an existing empty store still requires explicit review', async () => {
    const f = fixture({ existing: true, readFaults: ['abort'] }), operation = vi.fn();
    const pending = withLegacyProfileRevision(operation);
    await f.opening; f.request.onsuccess?.();
    expect(await pending).toEqual({ status: 'unavailable', reason: 'stale-revision' }); noWallet(f, operation);
    expect(f.transaction).toHaveBeenCalledTimes(2);
    expect(f.known()).toBeUndefined(); expect(f.createObjectStore).not.toHaveBeenCalled();
  });

  it('aborts an unfinished strict read at the transaction deadline without touching the wallet', async () => {
    vi.useFakeTimers(); const f = fixture({ existing: true, holdRead: true }), operation = vi.fn();
    const pending = withLegacyProfileRevision(operation);
    await f.opening; f.request.onsuccess?.();
    await vi.advanceTimersByTimeAsync(5001);
    expect(await pending).toEqual(failed); noWallet(f, operation);
    expect(f.events).toContain('read'); expect(f.events).not.toContain('write');
    expect(f.abortTransaction).toHaveBeenCalledTimes(1); expect(f.close).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });
});

// Controllable Web Crypto response. Real SHA-256 for the calls that are not
// stalled; no fixture relies on the OS crypto worker or on wall-clock sleeps.
function stalledDigest(stallCall: number) {
  let entered!: () => void;
  let finish!: (value: ArrayBuffer) => void;
  const waiting = new Promise<void>(resolve => { entered = resolve; });
  const result = new Promise<ArrayBuffer>(resolve => { finish = resolve; });
  let late: ArrayBuffer | undefined;
  let calls = 0;
  const digest = vi.fn((_algorithm: string, input: Uint8Array) => {
    const bytes = Uint8Array.from(createHash('sha256').update(input).digest()).buffer;
    if (++calls === stallCall) { late = bytes; entered(); return result; }
    return Promise.resolve(bytes);
  });
  vi.stubGlobal('crypto', { subtle: { digest } });
  return { waiting, release: () => { if (!late) throw new Error('Digest was not started'); finish(late); }, digest };
}

describe('bounded legacy revision fingerprint', () => {
  it('stops a stalled preimage digest without publishing or invoking the wallet callback', async () => {
    vi.useFakeTimers();
    const f = fixture(), hash = stalledDigest(1);
    const operation = vi.fn(() => 17);
    let observed: unknown;
    const pending = withLegacyProfileRevision(operation).then(value => { observed = value; return value; });
    await f.opening; f.request.onupgradeneeded?.(); f.request.onsuccess?.();
    await hash.waiting;
    try {
      await vi.advanceTimersByTimeAsync(5001);
      expect(observed).toEqual(failed);
      noWallet(f, operation);
      expect(f.known()).toBeUndefined();
      expect(f.events).not.toContain('write');
      expect(f.close).toHaveBeenCalledTimes(1);
    } finally { hash.release(); await pending; }
    noWallet(f, operation);
    expect(f.known()).toBeUndefined();
    expect(f.events).not.toContain('write');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('preserves the prior receipt after a stalled postimage digest and never replays the wallet callback', async () => {
    vi.useFakeTimers();
    const options = { existing: false }, f = fixture(options), hash = stalledDigest(2);
    const before = f.digest(), postimage = '{"coins":17}';
    const operation = vi.fn(() => { f.setItem(STORAGE_KEY, postimage); return 17; });
    let observed: unknown;
    const pending = withLegacyProfileRevision(operation).then(value => { observed = value; return value; });
    await f.opening; f.request.onupgradeneeded?.(); f.request.onsuccess?.();
    await hash.waiting;
    expect(f.known()).toBe(before);
    try {
      await vi.advanceTimersByTimeAsync(5001);
      expect(observed).toEqual(failed);
      expect(f.values.get(STORAGE_KEY)).toBe(postimage);
      expect(f.known()).toBe(before);
      expect(f.close).toHaveBeenCalledTimes(1);
    } finally { hash.release(); await pending; }
    expect(f.known()).toBe(before);
    expect(operation).toHaveBeenCalledTimes(1);
    expect(f.setItem).toHaveBeenCalledTimes(1);
    expect(f.events.filter(event => event === 'write')).toHaveLength(1);
    options.existing = true;
    f.open.mockImplementationOnce(() => {
      queueMicrotask(() => f.request.onsuccess?.());
      return f.request;
    });
    const retry = vi.fn();
    expect(await withLegacyProfileRevision(retry)).toEqual({ status: 'unavailable', reason: 'stale-revision' });
    expect(retry).not.toHaveBeenCalled();
    expect(f.known()).toBe(before);
    expect(f.values.get(STORAGE_KEY)).toBe(postimage);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('cannot present a review snapshot from a digest that completed after its deadline', async () => {
    vi.useFakeTimers();
    const f = fixture(), hash = stalledDigest(1);
    let observed: unknown = 'pending';
    const pending = inspectLegacyRevisionRecovery().then(value => { observed = value; return value; });
    await hash.waiting;
    try {
      await vi.advanceTimersByTimeAsync(5001);
      expect(observed).toBeNull();
      expect(f.open).not.toHaveBeenCalled();
    } finally { hash.release(); await pending; }
    expect(await pending).toBeNull();
    expect(f.setItem).not.toHaveBeenCalled();
    expect(f.removeItem).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });
});
