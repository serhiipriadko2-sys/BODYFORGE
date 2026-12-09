import { afterEach, describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { LEGACY_PROFILE_REVISION_DB, withLegacyProfileRevision } from './legacyProfileRevision';
import { STORAGE_KEY, PROFILE_BACKUP_KEY } from './progression';
import { PROFILE_EPOCH_KEY } from './profileEpoch';

// Controllable transaction boundary, not a browser implementation.
// A successful put request is deliberately distinct from a durable commit.
type Handler = (() => void) | null;
type Fault = 'throw' | 'abort' | 'commit';
function fixture(faults: Fault[], onFault: () => void = () => {}) {
  const values = new Map([[STORAGE_KEY, '{"coins":70}'], [PROFILE_BACKUP_KEY, '{"coins":35}']]);
  const events: string[] = [];
  let exists = false, store = false, known: string | undefined, puts = 0;
  const setItem = vi.fn((key: string, value: string) => { values.set(key, value); });
  const removeItem = vi.fn((key: string) => { values.delete(key); });
  vi.stubGlobal('crypto', { subtle: { digest: async (_algorithm: string, input: Uint8Array) => Uint8Array.from(createHash('sha256').update(input).digest()).buffer } });
  vi.stubGlobal('localStorage', { getItem: (key: string) => values.get(key) ?? null, setItem, removeItem });
  const digest = () => createHash('sha256').update(JSON.stringify({
    primary: values.get(STORAGE_KEY) ?? null, backup: values.get(PROFILE_BACKUP_KEY) ?? null, epoch: values.get(PROFILE_EPOCH_KEY) ?? null,
  })).digest('hex');
  const db = {
    close: vi.fn(),
    onversionchange: null,
    objectStoreNames: { contains: (name: string) => name === 'revision' && store },
    createObjectStore: (name: string) => { expect(name).toBe('revision'); store = true; },
    transaction: (name: string, mode: string, options: { durability: string }) => {
      expect([name, mode, options.durability]).toEqual(['revision', 'readwrite', 'strict']);
      const tx = {
        durability: 'strict', onabort: null as Handler, onerror: null as Handler, oncomplete: null as Handler,
        abort: () => { events.push('abort-request'); queueMicrotask(() => tx.onabort?.()); },
        objectStore: (n: string) => {
          expect(n).toBe('revision');
          return {
            get: (key: string) => {
              expect(key).toBe('wallet'); const request = { result: known };
              queueMicrotask(() => tx.oncomplete?.()); return request;
            },
            put: (hash: string, key: string) => {
              expect(key).toBe('wallet'); expect(hash).toMatch(/^[a-f0-9]{64}$/);
              const fault = faults[puts++] ?? 'commit'; events.push('put');
              if (fault === 'throw') { onFault(); throw new DOMException('synthetic quota', 'QuotaExceededError'); }
              if (fault === 'abort') queueMicrotask(() => { events.push('transaction-abort'); onFault(); tx.onabort?.(); });
              else queueMicrotask(() => { known = hash; events.push('transaction-commit'); tx.oncomplete?.(); });
              return { result: key };
            },
          };
        },
      };
      return tx;
    },
  };
  const open = vi.fn((name: string, version: number) => {
    expect([name, version]).toEqual([LEGACY_PROFILE_REVISION_DB, 1]);
    const q = { result: db, transaction: { abort: () => { throw Error('unexpected upgrade abort'); } },
      onblocked: null as Handler, onerror: null as Handler, onupgradeneeded: null as Handler, onsuccess: null as Handler };
    queueMicrotask(() => { if (!exists) { q.onupgradeneeded?.(); exists = true; } q.onsuccess?.(); });
    return q;
  });
  vi.stubGlobal('indexedDB', { databases: async () => exists ? [{ name: LEGACY_PROFILE_REVISION_DB, version: 1 }] : [], open });
  return { values, events, setItem, removeItem, digest, known: () => known, puts: () => puts, db };
}
const failed = { status: 'unavailable', reason: 'failed' };
const stale = { status: 'unavailable', reason: 'stale-revision' };
afterEach(() => vi.unstubAllGlobals());
describe('first legacy receipt fault boundaries', () => {
  it('retries an aborted initial transaction before authorizing exactly one wallet mutation', async () => {
    const f = fixture(['abort']), before = f.digest();
    const operation = vi.fn(() => {
      expect(f.known()).toBe(before);
      expect(f.events).toEqual(['put', 'transaction-abort', 'put', 'transaction-commit']);
      f.setItem(STORAGE_KEY, '{"coins":80}'); return 80;
    });
    expect(await withLegacyProfileRevision(operation)).toEqual({ status: 'completed', value: 80 });
    expect(operation).toHaveBeenCalledTimes(1); expect(f.setItem).toHaveBeenCalledTimes(1);
    expect(f.puts()).toBe(3); expect(f.known()).toBe(f.digest()); expect(f.db.close).toHaveBeenCalledTimes(1);
  });
  it('two initial publication failures leave an empty receipt and cannot authorize a later retry', async () => {
    const f = fixture(['throw', 'abort']), before = f.digest(), operation = vi.fn();
    expect(await withLegacyProfileRevision(operation)).toEqual(failed);
    expect(await withLegacyProfileRevision(operation)).toEqual(stale);
    expect(operation).not.toHaveBeenCalled(); expect(f.setItem).not.toHaveBeenCalled();
    expect(f.removeItem).not.toHaveBeenCalled(); expect(f.digest()).toBe(before);
    expect(f.known()).toBeUndefined(); expect(f.puts()).toBe(2); expect(f.db.close).toHaveBeenCalledTimes(2);
  });
  it('cancellation during the first failed publication prevents the second put and wallet callback', async () => {
    const controller = new AbortController(), f = fixture(['abort'], () => controller.abort());
    const before = f.digest(), operation = vi.fn();
    expect(await withLegacyProfileRevision(operation, controller.signal)).toEqual({ status: 'cancelled' });
    expect(await withLegacyProfileRevision(operation)).toEqual(stale);
    expect(operation).not.toHaveBeenCalled(); expect(f.setItem).not.toHaveBeenCalled();
    expect(f.puts()).toBe(1); expect(f.known()).toBeUndefined(); expect(f.digest()).toBe(before);
  });
  it('foreign wallet drift during the first failure vetoes publication of the stale preimage', async () => {
    const f = fixture(['throw'], () => f.values.set(STORAGE_KEY, '{"coins":99}')), operation = vi.fn();
    expect(await withLegacyProfileRevision(operation)).toEqual(failed);
    expect(await withLegacyProfileRevision(operation)).toEqual(stale);
    expect(operation).not.toHaveBeenCalled(); expect(f.setItem).not.toHaveBeenCalled();
    expect(f.values.get(STORAGE_KEY)).toBe('{"coins":99}');
    expect(f.known()).toBeUndefined(); expect(f.puts()).toBe(1);
  });
  it('a quota exception after a durable preimage preserves it and an ordinary retry credits once', async () => {
    const f = fixture([]), before = f.digest();
    const rejected = vi.fn(() => { expect(f.known()).toBe(before); throw new DOMException('synthetic quota', 'QuotaExceededError'); });
    expect(await withLegacyProfileRevision(rejected)).toEqual(failed);
    expect(f.known()).toBe(before); expect(f.digest()).toBe(before); expect(f.puts()).toBe(1);
    const retry = vi.fn(() => { expect(f.known()).toBe(before); f.setItem(STORAGE_KEY, '{"coins":80}'); return 80; });
    expect(await withLegacyProfileRevision(retry)).toEqual({ status: 'completed', value: 80 });
    expect(rejected).toHaveBeenCalledTimes(1); expect(retry).toHaveBeenCalledTimes(1);
    expect(f.setItem).toHaveBeenCalledTimes(1); expect(f.known()).toBe(f.digest()); expect(f.puts()).toBe(2);
  });
});
