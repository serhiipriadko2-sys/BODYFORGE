import { afterEach, describe, expect, it, vi } from 'vitest';
import { withTimeout } from './withTimeout';

afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); vi.unstubAllGlobals(); });
describe('unabortable media/library timeouts', () => {
  it.each([-1, 0, 1])('enforces the actual completion deadline (%i ms offset)', async (offset) => {
    vi.useFakeTimers();
    const clock = vi.spyOn(performance, 'now').mockReturnValue(100);
    const close = vi.fn();
    let resolve!: (value: string) => void;
    const request = withTimeout(new Promise<string>(done => { resolve = done; }), 1000, 'expired', close);
    const observed = offset < 0 ? expect(request).resolves.toBe('resource')
      : expect(request).rejects.toMatchObject({ name: 'TimeoutError', message: 'expired' });
    // Move the monotonic clock without dispatching the timer task.
    clock.mockReturnValue(1100 + offset);
    resolve('resource');
    await observed;
    expect(close).toHaveBeenCalledTimes(offset < 0 ? 0 : 1);
    if (offset >= 0) expect(close).toHaveBeenCalledWith('resource');
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each([-1, 0, 1])('classifies a rejection at the actual deadline (%i ms offset)', async (offset) => {
    vi.useFakeTimers();
    const clock = vi.spyOn(performance, 'now').mockReturnValue(100);
    let reject!: (error: Error) => void;
    const request = withTimeout(new Promise<string>((_, fail) => { reject = fail; }), 1000, 'expired');
    const observed = expect(request).rejects.toMatchObject({ name: offset < 0 ? 'NotAllowedError' : 'TimeoutError' });
    clock.mockReturnValue(1100 + offset);
    reject(new DOMException('denied', 'NotAllowedError'));
    await observed;
    expect(vi.getTimerCount()).toBe(0);
  });

  it('does not replace a late timeout with an error from resource disposal', async () => {
    vi.useFakeTimers();
    const clock = vi.spyOn(performance, 'now').mockReturnValue(100);
    const close = vi.fn(() => { throw Error('dispose failed'); });
    let resolve!: (value: string) => void;
    const request = withTimeout(new Promise<string>(done => { resolve = done; }), 1000, 'expired', close);
    const observed = expect(request).rejects.toMatchObject({ name: 'TimeoutError' });
    clock.mockReturnValue(1100);
    resolve('resource');
    await observed;
    expect(close).toHaveBeenCalledExactlyOnceWith('resource');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('returns a fast resource without disposing it', async () => {
    vi.useFakeTimers();
    const close = vi.fn();
    expect(await withTimeout(Promise.resolve('camera'), 1000, 'timeout', close)).toBe('camera');
    await vi.advanceTimersByTimeAsync(1001);
    expect(close).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });
  it('rejects the stalled request and disposes a resource returned after timeout', async () => {
    vi.useFakeTimers();
    let resolve!: (value: string) => void;
    const close = vi.fn();
    const request = withTimeout(new Promise<string>((done) => { resolve = done; }), 1000, 'camera timeout', close);
    const observed = expect(request).rejects.toMatchObject({ name: 'TimeoutError' });
    await vi.advanceTimersByTimeAsync(1000);
    await observed;
    resolve('late-camera');
    await vi.advanceTimersByTimeAsync(0);
    expect(close).toHaveBeenCalledExactlyOnceWith('late-camera');
  });
  it('preserves permission errors and clears the timer', async () => {
    vi.useFakeTimers();
    await expect(withTimeout(Promise.reject(new DOMException('denied', 'NotAllowedError')), 1000, 'timeout')).rejects.toMatchObject({ name: 'NotAllowedError' });
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each([1000, 1001])('rejects a late resource at elapsed %i ms before the timer callback', async elapsed => {
    let now = 0;
    vi.stubGlobal('performance', { now: () => now });
    let resolve!: (value: string) => void;
    const close = vi.fn();
    const pending = withTimeout(new Promise<string>(done => { resolve = done; }), 1000, 'timeout', close);
    now = elapsed;
    resolve('late-camera');
    await expect(pending).rejects.toMatchObject({ name: 'TimeoutError' });
    expect(close).toHaveBeenCalledExactlyOnceWith('late-camera');
  });
  it('classifies a late rejection by the elapsed deadline, not callback order', async () => {
    let now = 0;
    vi.stubGlobal('performance', { now: () => now });
    let reject!: (error: Error) => void;
    const close = vi.fn();
    const pending = withTimeout(new Promise<string>((_, fail) => { reject = fail; }), 1000, 'timeout', close);
    now = 1001;
    reject(new Error('late failure'));
    await expect(pending).rejects.toMatchObject({ name: 'TimeoutError' });
    expect(close).not.toHaveBeenCalled();
  });
  it('admits a resource just inside its elapsed deadline', async () => {
    let now = 0;
    vi.stubGlobal('performance', { now: () => now });
    let resolve!: (value: string) => void;
    const close = vi.fn();
    const pending = withTimeout(new Promise<string>(done => { resolve = done; }), 1000, 'timeout', close);
    now = 999;
    resolve('camera');
    expect(await pending).toBe('camera');
    expect(close).not.toHaveBeenCalled();
  });

  it('consumes late rejection without an unhandled promise', async () => {
    vi.useFakeTimers();
    let reject!: (error: Error) => void;
    const p = withTimeout(new Promise((_, fail) => { reject = fail; }), 10, 'expired');
    const observed = expect(p).rejects.toMatchObject({ name: 'TimeoutError' });
    await vi.advanceTimersByTimeAsync(10);
    await observed;
    reject(new Error('late offline'));
    await vi.advanceTimersByTimeAsync(0);
    expect(vi.getTimerCount()).toBe(0);
  });
});
