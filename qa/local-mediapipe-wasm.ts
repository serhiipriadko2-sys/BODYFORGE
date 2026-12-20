/**
 * BF-603: serve the pinned MediaPipe pose runtime from this app's own origin.
 *
 * The files come from the installed, locked dependency
 * (`node_modules/@mediapipe/tasks-vision/wasm`) and are verified against the
 * frozen digests in `src/lib/poseRuntimeAssets.ts` before they are served or
 * emitted. A size or digest mismatch fails the build instead of shipping
 * unverified WebAssembly: the previous CDN path had no client-side integrity
 * check at all.
 *
 * Only the exact allowlisted names are reachable. There is no directory
 * listing, no traversal and no prefix matching.
 */
import { createHash } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { POSE_WASM_BASE, POSE_WASM_FILES } from '../src/lib/poseRuntimeAssets.ts';
import type { Plugin } from 'vite';

const SOURCE_DIR = ['node_modules', '@mediapipe', 'tasks-vision', 'wasm'];
const CONTENT_TYPE: Record<string, string> = {
  js: 'text/javascript; charset=utf-8',
  wasm: 'application/wasm',
};

function sourcePath(name: string): string {
  return path.join(process.cwd(), ...SOURCE_DIR, name);
}

/** Every served byte is the pinned byte. Any drift throws before use. */
export function readVerifiedPoseRuntime(): Map<string, Buffer> {
  const files = new Map<string, Buffer>();
  for (const pin of POSE_WASM_FILES) {
    const file = sourcePath(pin.name);
    let size: number;
    try {
      const stats = statSync(file);
      if (!stats.isFile()) throw new Error('not a file');
      size = stats.size;
    } catch {
      throw new Error('Pose runtime file is missing: ' + pin.name);
    }
    if (size !== pin.bytes) {
      throw new Error('Pose runtime size differs from the pin: ' + pin.name);
    }
    const bytes = readFileSync(file);
    if (bytes.length !== pin.bytes ||
        createHash('sha256').update(bytes).digest('hex') !== pin.sha256) {
      throw new Error('Pose runtime digest differs from the pin: ' + pin.name);
    }
    files.set(pin.name, bytes);
  }
  return files;
}

type Request = { method?: string; url?: string };
type Response = {
  statusCode: number;
  setHeader: (key: string, value: string | number) => void;
  end: (body?: Buffer | string) => void;
};

export function localMediapipeWasm(): Plugin {
  let verified: Map<string, Buffer> | null = null;
  const runtime = () => verified ?? (verified = readVerifiedPoseRuntime());
  const middleware = (req: Request, res: Response, next: () => void) => {
    let pathname: string;
    try {
      pathname = decodeURIComponent(new URL(req.url ?? '/', 'http://127.0.0.1').pathname);
    } catch {
      res.statusCode = 400;
      res.end('Bad request');
      return;
    }
    if (pathname !== POSE_WASM_BASE && !pathname.startsWith(POSE_WASM_BASE + '/')) {
      next();
      return;
    }
    const name = pathname.slice(POSE_WASM_BASE.length + 1);
    const file = POSE_WASM_FILES.find(entry => entry.name === name);
    if (!file || req.method !== 'GET' && req.method !== 'HEAD') {
      // Never let the SPA fallback disguise an unsupported runtime request.
      res.statusCode = 404;
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.end('Not found');
      return;
    }
    const bytes = runtime().get(file.name)!;
    res.statusCode = 200;
    res.setHeader('Content-Type', CONTENT_TYPE[file.name.slice(file.name.lastIndexOf('.') + 1)]);
    res.setHeader('Content-Length', bytes.length);
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.setHeader('Accept-Ranges', 'none');
    res.end(req.method === 'HEAD' ? undefined : bytes);
  };
  return {
    name: 'bodyforge-local-mediapipe-wasm',
    enforce: 'pre',
    configureServer(server) {
      server.middlewares.use(middleware);
    },
    configurePreviewServer(server) {
      server.middlewares.use(middleware);
    },
    generateBundle() {
      for (const [name, bytes] of runtime()) {
        this.emitFile({
          type: 'asset',
          fileName: POSE_WASM_BASE.slice(1) + '/' + name,
          source: bytes,
        });
      }
    },
  };
}
