/**
 * BF-603: same-origin pose runtime.
 *
 * The MediaPipe WebAssembly loader and binaries are served from this app's own
 * origin instead of a third-party CDN. The bytes are exactly the ones shipped
 * by the pinned npm dependency (`@mediapipe/tasks-vision` 1.1.1); the digests
 * below are the same digests that the offline training pack and
 * `qa/offline-pose-pack.mjs` already pin. Serving them ourselves:
 *
 *  - keeps a third party out of the camera critical path (availability),
 *  - removes an unrequested IP disclosure to a CDN (privacy),
 *  - lets the document CSP stop allowlisting the CDN (`connect-src 'self'`),
 *  - lets the offline pack cache the very URLs the app requests.
 *
 * This module must stay free of DOM and bundler APIs: the Vite plugin
 * (`qa/local-mediapipe-wasm.ts`) imports it to serve and emit the same files.
 */
export const POSE_WASM_BASE = '/mediapipe';

export interface PoseRuntimeFile {
  readonly name: string;
  readonly bytes: number;
  readonly sha256: string;
}

/** Frozen allowlist. Adding a file requires a new reviewed digest. */
export const POSE_WASM_FILES: readonly PoseRuntimeFile[] = Object.freeze([
  Object.freeze({ name: 'vision_wasm_internal.js', bytes: 334128,
    sha256: '6522286aa32dd93eff17c3da002b0649516f87abfec7a80b5bfe5c9625caa5f8' }),
  Object.freeze({ name: 'vision_wasm_internal.wasm', bytes: 13519922,
    sha256: '0e101a010e262ef8e78f22e3c95b60a9705fd06962753c9acd6356d9fb56b7bd' }),
  Object.freeze({ name: 'vision_wasm_module_internal.js', bytes: 334166,
    sha256: '539a4386fd12d0723d6e900ec80467d168ba7290dda2f79e77a2181b8e906115' }),
  Object.freeze({ name: 'vision_wasm_module_internal.wasm', bytes: 13519940,
    sha256: '3b57e4b55ac6346bf940212e3e11250b308a6a474077385e2f527b119cf74525' }),
  Object.freeze({ name: 'vision_wasm_nosimd_internal.js', bytes: 333931,
    sha256: '942654dbdcebce08ea039af23d18e58bebf23c8607d74023d2df7071c8a7b638' }),
  Object.freeze({ name: 'vision_wasm_nosimd_internal.wasm', bytes: 12627509,
    sha256: 'c9b1b69bb87baf9e529254d8559dcbcf4c5a9c0eda84f56a12f17d675335ec9c' }),
].map(entry => Object.freeze(entry)));

const BY_NAME = new Map(POSE_WASM_FILES.map(file => [file.name, file]));

/** Exact same-origin keys, in allowlist order. */
export const POSE_WASM_KEYS: readonly string[] = Object.freeze(
  POSE_WASM_FILES.map(file => POSE_WASM_BASE + '/' + file.name));

export function isPoseRuntimeFile(name: unknown): name is string {
  return typeof name === 'string' && BY_NAME.has(name);
}

/** Absolute same-origin key for an allowlisted file. Unknown names throw. */
export function poseWasmKey(name: string): string {
  if (!isPoseRuntimeFile(name)) throw new Error('Unknown pose runtime file');
  return POSE_WASM_BASE + '/' + name;
}

/** True only for an exact allowlisted same-origin key. Never a prefix match. */
export function isPoseWasmKey(key: unknown): boolean {
  return typeof key === 'string' && key.startsWith(POSE_WASM_BASE + '/') &&
    isPoseRuntimeFile(key.slice(POSE_WASM_BASE.length + 1));
}
