import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { stageDurableResults, markDurableResults } from './durableJournal';
import { DURABLE_JOURNAL_WRITE_LOCK, withDurableJournalGate } from './durableJournalGate';
import { PROFILE_WRITE_WAIT_MS } from './profileLock';

// Fault-injected IDB boundary: any open would cross the lock before permission.
// Real IDB commit/read-back and two browser contexts are checked in journal-gate-e2e.
const input = [{ key: 'bodyforge:pilot:v1:result:gate-unit', raw: '{"immutable":true}' }];
const open = vi.fn(() => {
  const request = { onerror: null as (() => void) | null };
  queueMicrotask(() => request.onerror?.());
  return request;
});
beforeEach(() => { open.mockClear(); vi.stubGlobal('indexedDB', { open }); });
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

describe('durable journal writer coordination boundary', () => {
  it('does not open IndexedDB when shared coordination is unsupported', async () => {
    vi.stubGlobal('navigator', {});
    expect((await stageDurableResults(input, 'original')).status).toBe('unavailable');
    expect(open).not.toHaveBeenCalled();
  });
  it.each(['stage', 'mark'] as const)('%s requests only the shared journal lock before IDB access', async kind => {
    const request = vi.fn(async (_name: string, _options: LockOptions, work: () => unknown) => work());
    vi.stubGlobal('navigator', { locks: { request } });
    const result = kind === 'stage' ? await stageDurableResults(input, 'original') : await markDurableResults(input, 'settled');
    expect(result.status).toBe('unavailable');
    expect(request).toHaveBeenCalledExactlyOnceWith('bodyforge:pilot:v1:durable-write',
      expect.objectContaining({ mode: 'shared', signal: expect.any(AbortSignal) }), expect.any(Function));
    expect(open).toHaveBeenCalledOnce();
  });
  it('aborts a queued writer without opening IDB or allowing a late callback', async () => {
    let work: (() => unknown) | undefined;
    const request = vi.fn((_name: string, options: LockOptions, callback: () => unknown) => {
      work = callback;
      return new Promise((_resolve, reject) => options.signal!.addEventListener('abort', () => reject(options.signal!.reason), { once: true }));
    });
    vi.stubGlobal('navigator', { locks: { request } });
    const abort = new AbortController();
    const flight = stageDurableResults(input, 'original', abort.signal);
    await Promise.resolve();
    abort.abort();
    expect((await flight).status).toBe('unavailable');
    expect(open).not.toHaveBeenCalled();
    if (work) await work(); // Faulty/late host cannot activate a cancelled write.
    expect(open).not.toHaveBeenCalled();
  });
});

describe.each(['shared', 'exclusive'] as const)('durable journal %s lock lifecycle', mode => {
  it.each([-1, 0, 1])('enforces the actual queue deadline at grant (%i ms offset)', async offset => {
    let now = 100;
    vi.stubGlobal('performance', { now: () => now });
    let grant!: () => void;
    const request = vi.fn((_name: string, _options: LockOptions, callback: () => unknown) =>
      new Promise(resolve => { grant = () => resolve(callback()); }));
    vi.stubGlobal('navigator', { locks: { request } });
    const operation = vi.fn(() => 'committed');
    const pending = withDurableJournalGate(mode, operation);
    expect(request).toHaveBeenCalledExactlyOnceWith(DURABLE_JOURNAL_WRITE_LOCK,
      expect.objectContaining({ mode, signal: expect.any(AbortSignal) }), expect.any(Function));
    now += PROFILE_WRITE_WAIT_MS + offset;
    grant();
    expect(await pending).toEqual(offset < 0 ? { status: 'completed', value: 'committed' }
      : { status: 'unavailable', reason: 'timeout' });
    expect(operation).toHaveBeenCalledTimes(offset < 0 ? 1 : 0);
    expect(open).not.toHaveBeenCalled();
  });

  it('preserves a failed owned write even when its caller cancels', async () => {
    let rejectWrite!: (error: Error) => void;
    const write = new Promise<void>((_resolve, reject) => { rejectWrite = reject; });
    const controller = new AbortController();
    vi.stubGlobal('navigator', { locks: { request: vi.fn(async (_name, _options, callback) => callback()) } });
    const operation = vi.fn(() => write);
    const pending = withDurableJournalGate(mode, operation, { signal: controller.signal });
    expect(operation).toHaveBeenCalledOnce();
    controller.abort();
    rejectWrite(Error('synthetic write failure'));
    expect(await pending).toEqual({ status: 'unavailable', reason: 'failed' });
    expect(operation).toHaveBeenCalledOnce();
  });

  it('holds granted access until its asynchronous operation settles', async () => {
    vi.useFakeTimers();
    let finish!: (value: string) => void;
    const write = new Promise<string>(resolve => { finish = resolve; });
    const controller = new AbortController();
    let released = false;
    vi.stubGlobal('navigator', { locks: { request: vi.fn(async (_name, _options, callback) => {
      try { return await callback(); } finally { released = true; }
    }) } });
    const pending = withDurableJournalGate(mode, () => write, { signal: controller.signal });
    controller.abort();
    await vi.advanceTimersByTimeAsync(PROFILE_WRITE_WAIT_MS + 1);
    expect(released).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
    finish('verified');
    expect(await pending).toEqual({ status: 'completed', value: 'verified' });
    expect(released).toBe(true);
  });
});
