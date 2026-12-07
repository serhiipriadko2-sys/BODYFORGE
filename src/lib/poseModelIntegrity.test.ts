import { describe, expect, it, vi } from 'vitest';
import { createVerifiedModelSource, createPinnedPoseModel, POSE_MODEL_PIN } from './poseModelIntegrity';

const good = new TextEncoder().encode('verified model fixture');
const hex = (b: ArrayBuffer) => Array.from(new Uint8Array(b), v => v.toString(16).padStart(2, '0')).join('');
const pin = async () => ({ url: 'https://example.invalid/model', bytes: good.length, sha256: hex(await crypto.subtle.digest('SHA-256', good)) });
const response = (bytes = good) => new Response(bytes);
async function consume(reader: ReadableStreamDefaultReader<Uint8Array>) {
  const first = await reader.read();
  expect(first.done).toBe(false);
  expect((await reader.read()).done).toBe(true);
  return first.value!;
}
describe('verified pose model source', () => {
  it('pins the existing production model and refuses any other URL', () => {
    expect(POSE_MODEL_PIN.bytes).toBe(5777746);
    expect(POSE_MODEL_PIN.sha256).toBe('59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a');
    expect(() => createPinnedPoseModel('https://example.invalid/model', new AbortController().signal)).toThrow();
  });
  it('downloads only on demand; strips credentials and refuses redirects', async () => {
    const p = await pin(), controller = new AbortController(), request = vi.fn(async (_url: string, _init: RequestInit) => response());
    const source = createVerifiedModelSource(p, controller.signal, request);
    const reader = source.reader();
    await Promise.resolve();
    expect(request).not.toHaveBeenCalled();
    expect(await consume(reader)).toEqual(good);
    expect(request).toHaveBeenCalledExactlyOnceWith(p.url, {
      method: 'GET', mode: 'cors', credentials: 'omit', redirect: 'error', cache: 'no-store', signal: controller.signal,
    });
  });
  it('shares one verified download across GPU and CPU attempts without sharing mutable bytes', async () => {
    const p = await pin(), request = vi.fn(async (_url: string, _init: RequestInit) => response());
    const source = createVerifiedModelSource(p, new AbortController().signal, request);
    const first = await consume(source.reader());
    first.fill(0);
    expect(await consume(source.reader())).toEqual(good);
    expect(request).toHaveBeenCalledTimes(1);
  });
  it('does not release any bytes for truncated, oversized or same-sized corrupted bodies', async () => {
    const p = await pin(), corrupt = good.slice(); corrupt[0] ^= 1;
    for (const bad of [good.slice(1), new Uint8Array(good.length + 1), corrupt]) {
      const source = createVerifiedModelSource(p, new AbortController().signal, async () => response(bad));
      await expect(source.reader().read()).rejects.toMatchObject({ name: 'DataError' });
    }
  });
  it('rejects bad status, redirects, opaque bodies and a mismatched response URL', async () => {
    const p = await pin(), a = new AbortController();
    const redirected = response(); Object.defineProperty(redirected, 'redirected', { value: true });
    const foreign = response(); Object.defineProperty(foreign, 'url', { value: 'https://example.invalid/other' });
    const opaque = response(); Object.defineProperty(opaque, 'type', { value: 'opaque' });
    for (const bad of [new Response(null, { status: 503 }), redirected, foreign, opaque]) {
      await expect(createVerifiedModelSource(p, a.signal, async () => bad).reader().read()).rejects.toMatchObject({ name: 'NetworkError' });
    }
  });
  it('accepts a synthesized offline response only when the exact bytes match', async () => {
    const p = await pin(), r = response();
    expect(r.url).toBe('');
    expect(await consume(createVerifiedModelSource(p, new AbortController().signal, async () => r).reader())).toEqual(good);
  });
  it('never retries a failed hash as an unchecked fallback', async () => {
    const p = await pin(), request = vi.fn(async () => response(new Uint8Array(good.length)));
    const source = createVerifiedModelSource(p, new AbortController().signal, request);
    for (let n = 0; n < 2; n++) await expect(source.reader().read()).rejects.toMatchObject({ name: 'DataError' });
    expect(request).toHaveBeenCalledTimes(1);
  });
  it('cancels a pending response stream and rejects without delivering bytes', async () => {
    const p = await pin(), controller = new AbortController();
    let started!: () => void; const ready = new Promise<void>(resolve => { started = resolve; });
    const cancel = vi.fn();
    const r = new Response(new ReadableStream<Uint8Array>({ pull() { started(); }, cancel }, { highWaterMark: 0 }));
    const result = createVerifiedModelSource(p, controller.signal, async () => r).reader().read();
    await ready; controller.abort();
    await expect(result).rejects.toMatchObject({ name: 'AbortError' });
    expect(cancel).toHaveBeenCalledTimes(1);
  });
  it('blocks cancelled requests before making a network request', async () => {
    const p = await pin(), controller = new AbortController(), request = vi.fn(async (_url: string, _init: RequestInit) => response());
    controller.abort();
    await expect(createVerifiedModelSource(p, controller.signal, request).reader().read()).rejects.toMatchObject({ name: 'AbortError' });
    expect(request).not.toHaveBeenCalled();
  });
  it('pins mutable configuration before the first read', async () => {
    const p = await pin(), original = { ...p };
    const request = vi.fn(async (_url: string, _init: RequestInit) => response());
    const source = createVerifiedModelSource(p, new AbortController().signal, request);
    p.url = 'https://example.invalid/other'; p.bytes = 1; p.sha256 = 'f'.repeat(64);
    expect(await consume(source.reader())).toEqual(good);
    expect(request.mock.calls[0][0]).toBe(original.url);
  });
  it('cancels an oversized stream instead of collecting unbounded bytes', async () => {
    const p = await pin(), cancel = vi.fn();
    const r = new Response(new ReadableStream<Uint8Array>({
      pull(c) { c.enqueue(new Uint8Array(p.bytes + 1)); },
      cancel,
    }, { highWaterMark: 0 }));
    await expect(createVerifiedModelSource(p, new AbortController().signal, async () => r).reader().read()).rejects.toMatchObject({ name: 'DataError' });
    expect(cancel).toHaveBeenCalledTimes(1);
  });
});
