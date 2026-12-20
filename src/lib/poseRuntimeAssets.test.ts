import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { POSE_WASM_BASE, POSE_WASM_FILES, POSE_WASM_KEYS, isPoseWasmKey, poseWasmKey } from './poseRuntimeAssets';
import { POSE_CACHE_ASSETS } from './offlineCache';

const root = fileURLToPath(new URL('../../', import.meta.url));
const sdkFile = (name: string) => readFileSync(root + 'node_modules/@mediapipe/tasks-vision/wasm/' + name);
const sha = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');

describe('BF-603 same-origin pose runtime pins', () => {
  it('serves a same-origin path, never a third-party URL', () => {
    // A single leading slash: absolute on this origin and not protocol-relative.
    expect(POSE_WASM_BASE).toBe('/mediapipe');
    expect(POSE_WASM_BASE.startsWith('/')).toBe(true);
    expect(POSE_WASM_BASE.startsWith('//')).toBe(false);
    expect(POSE_WASM_BASE).not.toMatch(/^[a-z]+:/i);
    expect(POSE_WASM_BASE.split('/').filter(Boolean)).toHaveLength(1);
  });

  it('freezes six unique loader and binary names', () => {
    const names = POSE_WASM_FILES.map(file => file.name);
    expect(names).toHaveLength(6);
    expect(new Set(names).size).toBe(6);
    for (const name of names) expect(name).toMatch(/^vision_wasm_(?:internal|module_internal|nosimd_internal)\.(?:js|wasm)$/);
    expect(POSE_WASM_KEYS).toEqual(names.map(name => POSE_WASM_BASE + '/' + name));
    expect(Object.isFrozen(POSE_WASM_FILES)).toBe(true);
    expect(POSE_WASM_FILES.every(file => Object.isFrozen(file))).toBe(true);
  });

  it('matches the installed dependency byte for byte', () => {
    // The bytes the app serves are the locked dependency bytes. A silent
    // dependency change fails here instead of shipping unverified WebAssembly.
    for (const file of POSE_WASM_FILES) {
      const bytes = sdkFile(file.name);
      expect(statSync(root + 'node_modules/@mediapipe/tasks-vision/wasm/' + file.name).size).toBe(file.bytes);
      expect(bytes.length).toBe(file.bytes);
      expect(sha(bytes)).toBe(file.sha256);
    }
  });

  it('keeps the offline training pack on the same keys and digests', () => {
    const runtime = POSE_CACHE_ASSETS.filter(asset => asset.key.startsWith(POSE_WASM_BASE + '/'));
    expect(runtime).toHaveLength(POSE_WASM_FILES.length);
    for (const file of POSE_WASM_FILES) {
      expect(runtime.find(asset => asset.key === poseWasmKey(file.name))).toEqual({
        key: poseWasmKey(file.name), bytes: file.bytes, sha256: file.sha256,
      });
    }
    // Only the digest-verified model remains a remote request.
    expect(POSE_CACHE_ASSETS.filter(asset => /^https?:\/\//.test(asset.key))).toHaveLength(1);
  });

  it('accepts only exact allowlisted keys', () => {
    for (const file of POSE_WASM_FILES) expect(isPoseWasmKey(poseWasmKey(file.name))).toBe(true);
    for (const key of [POSE_WASM_BASE, POSE_WASM_BASE + '/', POSE_WASM_BASE + '/vision_wasm_internal.js.map',
      POSE_WASM_BASE + '/../vision_wasm_internal.js', POSE_WASM_BASE + '/VISION_WASM_INTERNAL.JS',
      'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.1.1/wasm/vision_wasm_internal.js',
      POSE_WASM_BASE + 'x/vision_wasm_internal.js', undefined, null, 42]) {
      expect(isPoseWasmKey(key)).toBe(false);
    }
    expect(() => poseWasmKey('unknown.wasm')).toThrow(/Unknown pose runtime file/);
    expect(() => poseWasmKey('../index.html')).toThrow(/Unknown pose runtime file/);
  });
});

describe('BF-603 local pose runtime plugin', () => {
  type Captured = { status?: number; headers: Record<string, string | number>; body?: Buffer | string; next: boolean };
  const request = async (plugin: Awaited<ReturnType<typeof middleware>>, method: string, url: string): Promise<Captured> => {
    const captured: Captured = { headers: {}, next: false };
    await plugin({ method, url }, {
      set statusCode(value: number) { captured.status = value; },
      setHeader: (key: string, value: string | number) => { captured.headers[key.toLowerCase()] = value; },
      end: (body?: Buffer | string) => { captured.body = body; },
    }, () => { captured.next = true; });
    return captured;
  };
  type Handler = (req: { method?: string; url?: string }, res: any, next: () => void) => void;
  const middleware = async (): Promise<Handler> => {
    const { localMediapipeWasm } = await import('../../qa/local-mediapipe-wasm.ts');
    const handlers: Handler[] = [];
    const plugin = localMediapipeWasm();
    (plugin.configurePreviewServer as any)({ middlewares: { use: (fn: Handler) => { handlers.push(fn); } } });
    const handler = handlers[0];
    if (!handler) throw new Error('preview middleware missing');
    return handler;
  };

  it('serves exactly the pinned bytes with immutable same-origin caching', async () => {
    const handler = await middleware();
    const js = await request(handler, 'GET', '/mediapipe/vision_wasm_internal.js?cache=1');
    expect(js.status).toBe(200);
    expect(js.headers['content-type']).toBe('text/javascript; charset=utf-8');
    expect(js.headers['cache-control']).toBe('public, max-age=31536000, immutable');
    expect(js.headers['x-content-type-options']).toBe('nosniff');
    expect(js.headers['cross-origin-resource-policy']).toBe('same-origin');
    expect(js.headers['accept-ranges']).toBe('none');
    expect((js.body as Buffer).length).toBe(POSE_WASM_FILES[0].bytes);
    expect(sha(js.body as Buffer)).toBe(POSE_WASM_FILES[0].sha256);
    const wasm = await request(handler, 'GET', '/mediapipe/vision_wasm_nosimd_internal.wasm');
    expect(wasm.headers['content-type']).toBe('application/wasm');
    expect(sha(wasm.body as Buffer)).toBe(POSE_WASM_FILES[5].sha256);
  });

  it('answers HEAD without a body and refuses everything else', async () => {
    const handler = await middleware();
    const head = await request(handler, 'HEAD', '/mediapipe/vision_wasm_internal.wasm');
    expect(head.status).toBe(200);
    expect(head.body).toBeUndefined();
    for (const [method, url] of [['POST', '/mediapipe/vision_wasm_internal.js'],
      ['GET', '/mediapipe/unknown.wasm'], ['GET', '/mediapipe/'], ['GET', '/mediapipe/vision_wasm_internal.js.map'],
      // Encoded separators survive URL parsing and reach the handler decoded,
      // so the name is compared against the allowlist and refused.
      ['GET', '/mediapipe/%2e%2e%2findex.html'], ['GET', '/mediapipe/..%2f..%2fpackage.json'],
      ['GET', '/mediapipe/vision_wasm_internal.js%00.png']] as const) {
      const response = await request(handler, method, url);
      expect(response.next).toBe(false);
      expect(response.status).toBe(404);
      expect(response.headers['cache-control']).toBe('no-store');
    }
    // URL parsing already resolved '..' before the middleware sees it, so a
    // traversal never reaches the pinned map; it is simply not a runtime URL.
    for (const url of ['/', '/index.html', '/assets/index-abcdefgh.js', '/mediapipe/../index.html']) {
      const response = await request(handler, 'GET', url);
      expect(response.next).toBe(true);
      expect(response.status).toBeUndefined();
    }
  });

  it('emits the six pinned files into the build output', async () => {
    const { localMediapipeWasm } = await import('../../qa/local-mediapipe-wasm.ts');
    const emitted: { type: string; fileName: string; source: Buffer }[] = [];
    const plugin = localMediapipeWasm();
    (plugin.generateBundle as any).call({ emitFile: (file: any) => emitted.push(file) });
    expect(emitted.map(file => file.fileName).sort()).toEqual(
      POSE_WASM_FILES.map(file => 'mediapipe/' + file.name).sort());
    for (const file of emitted) {
      expect(file.type).toBe('asset');
      const pin = POSE_WASM_FILES.find(entry => 'mediapipe/' + entry.name === file.fileName)!;
      expect(file.source.length).toBe(pin.bytes);
      expect(sha(file.source)).toBe(pin.sha256);
    }
  });
});
