import { afterEach, describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { withLegacyProfileRevision, LEGACY_PROFILE_REVISION_DB } from './legacyProfileRevision';
import { STORAGE_KEY, PROFILE_BACKUP_KEY } from './progression';
import { PROFILE_EPOCH_KEY } from './profileEpoch';

// Deliberately narrow controllable request/transaction fixture, not a browser
// emulator. The source-mode publication E2E retains real IndexedDB coverage.
type Handler = (() => void) | null;
function fixture(options: { existing?: boolean; store?: boolean; durability?: string; holdRead?: boolean } = {}) {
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
            if (!options.holdRead) queueMicrotask(() => { events.push('read-complete'); tx.oncomplete?.(); });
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
