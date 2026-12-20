// BF-604: deterministic worker generated only from approved build/public bytes.
// No model/WASM copying, network access, service-worker registration, or deployment.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { generatedEntries, verifyPublic } from './release-artifact-core.mjs';
import { verifyThirdPartyNotices } from './third-party-notices.mjs';
import { MODEL_REQUIREMENT, RUNTIME_FILES } from './offline-pose-pack.mjs';

export const OFFLINE_WORKER_FILE = 'bodyforge-offline.js';
const SHA = /^[a-f0-9]{64}$/;
const sha = value => createHash('sha256').update(value).digest('hex');
const sort = (a,b) => a.key < b.key ? -1 : a.key > b.key ? 1 : 0;
const samePath = (a,b) => process.platform === 'win32'
  ? path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase() : path.resolve(a) === path.resolve(b);
const validLocal = name =>
  ['index.html','favicon.svg','manifest.webmanifest','third-party-notices.txt'].includes(name) ||
  // BF-603: the pinned pose runtime ships in the build under this exact path.
  /^mediapipe\/vision_wasm_(?:internal|module_internal|nosimd_internal)\.(?:js|wasm)$/.test(name) ||
  /^assets\/[A-Za-z0-9_-]+-[A-Za-z0-9_-]{8}\.(?:js|css)$/.test(name) ||
  /^assets\/[a-z0-9_-]+\.(?:png|jpg|hdr|glb)$/.test(name) ||
  /^assets\/athlete-[a-z0-9_-]+-source\.md$/.test(name) ||
  /^fonts\/(?:[a-z0-9_-]+\.woff2|(?:Manrope|Unbounded)-OFL\.txt|README\.md)$/.test(name) ||
  /^icons\/bodyforge-[a-z0-9_-]+\.(?:png|svg)$/.test(name);
// BF-603: the runtime is shipped inside the build, so its entries come from the
// real artifact bytes and are checked against the frozen SDK pins below. Only
// the pose model stays a remote, digest-verified download.
const POSE_WASM_BASE = '/mediapipe';
export const POSE_RUNTIME_PINS = Object.freeze(RUNTIME_FILES.filter(pin => pin.path.startsWith('wasm/')).map(pin => Object.freeze({
  key: POSE_WASM_BASE + '/' + pin.path.slice('wasm/'.length),
  bytes: pin.bytes,
  sha256: pin.sha256,
})));
const pose = [
  { key: MODEL_REQUIREMENT.url, bytes: MODEL_REQUIREMENT.bytes, sha256: MODEL_REQUIREMENT.sha256 },
];
export function offlineManifestForFiles(files, kind = 'training') {
  if (!Array.isArray(files) || files.length < 3 || !['shell','training'].includes(kind)) throw Error('offline input set');
  const seen = new Set();
  const local = files.map(file => {
    if (!file || typeof file.path !== 'string' || !validLocal(file.path) ||
        file.path.split('/').some(part => /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part)) ||
        seen.has(file.path.toLowerCase()) ||
        !Number.isSafeInteger(file.bytes) || file.bytes <= 0 || file.bytes > 32*1024*1024 ||
        typeof file.sha256 !== 'string' || !SHA.test(file.sha256)) throw Error('offline input entry');
    seen.add(file.path.toLowerCase());
    return { key: '/' + file.path, bytes: file.bytes, sha256: file.sha256 };
  });
  if (!seen.has('index.html') || !seen.has('manifest.webmanifest') ||
      local.filter(entry => /^\/assets\/index-[A-Za-z0-9_-]{8}\.js$/.test(entry.key)).length !== 1) throw Error('offline required inputs');
  // Pose files may ship in the distribution, but a shell worker must not cache them.
  // Keep the worker's existing shell/training boundary instead of relaxing validation.
  const entries = (kind === 'training'
    ? [...local, ...pose.map(entry => ({...entry}))]
    : local.filter(entry => !POSE_RUNTIME_PINS.some(pin => pin.key === entry.key))).sort(sort);
  if (kind === 'training') {
    for (const pin of POSE_RUNTIME_PINS) {
      const shipped = local.find(entry => entry.key === pin.key);
      if (!shipped || shipped.bytes !== pin.bytes || shipped.sha256 !== pin.sha256) {
        throw Error('offline pose runtime pin mismatch');
      }
    }
  }
  if (entries.length > 256 || entries.reduce((sum,e) => sum + e.bytes,0) > 128*1024*1024) throw Error('offline cache budget');
  const canonical = {schema:1,kind,entries};
  return { schema:1,kind,version:sha(JSON.stringify(canonical)),entries };
}
function exactSource(root, relative) {
  const filename = path.resolve(root,relative);
  const st = fs.lstatSync(filename);
  if (!st.isFile() || st.isSymbolicLink() || st.nlink !== 1 || st.size < 1 || st.size > 64*1024 ||
      !samePath(fs.realpathSync.native(filename),filename)) throw Error('offline source boundary');
  return fs.readFileSync(filename,'utf8');
}
export async function renderOfflineWorker(root, manifest) {
  const ts = (await import('typescript')).default;
  const compile = relative => {
    // Canonicalize physical source line endings before transpiling raw templates.
    // Keep exactSource and distribution verification byte-exact.
    const source = exactSource(root,relative).replaceAll('\r\n','\n');
    const result = ts.transpileModule(source, {
      fileName:relative,reportDiagnostics:true,
      compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,
        newLine:ts.NewLineKind.LineFeed,sourceMap:false,removeComments:false},
    });
    if (result.diagnostics?.some(d=>d.category===ts.DiagnosticCategory.Error)) throw Error('offline worker transpile');
    return result.outputText;
  };
  const pose = compile('src/lib/poseRuntimeAssets.ts');
  const core = compile('src/lib/offlineCache.ts'), adapter = compile('src/lib/offlineWorker.ts');
  // Statically scoped CommonJS wrappers; no runtime eval, dynamic import or external script.
  return '/* BODYFORGE generated offline worker; not automatically registered. */\n' +
    '(function(){\n"use strict";\nconst pose={};\n(function(exports){\n' + pose +
    '\n})(pose);\nconst core={};\n(function(exports,require){\n' + core +
    '\n})(core,function(name){if(name!=="./poseRuntimeAssets")throw Error("Unknown offline module");return pose;});\n' +
    'const worker={};\n(function(exports,require){\n' + adapter +
    '\n})(worker,function(name){if(name!=="./offlineCache")throw Error("Unknown offline module");return core;});\n' +
    'worker.attachOfflineWorker(self,' + JSON.stringify(manifest) + ');\n})();\n';
}
function publicInputs(root) {
  const policy = JSON.parse(exactSource(root,'qa/public-artifact-allowlist.json'));
  return verifyPublic(path.join(root,'public'),policy).files;
}
export function offlineWorkerBuild() {
  let root;
  return {
    name:'bodyforge-offline-worker',apply:'build',enforce:'post',
    configResolved(config) {
      root = path.resolve(config.root);
      if (config.base !== '/' || !samePath(config.publicDir,path.join(root,'public')) ||
          config.build.ssr || config.build.watch || config.build.copyPublicDir === false) throw Error('offline build configuration');
    },
    generateBundle:{order:'post',async handler(_options,bundle) {
      if (!root || Object.hasOwn(bundle,OFFLINE_WORKER_FILE)) throw Error('offline output collision');
      verifyThirdPartyNotices(root);
      const files = [...publicInputs(root), ...generatedEntries({output:Object.values(bundle)})];
      const manifest = offlineManifestForFiles(files);
      this.emitFile({type:'asset',fileName:OFFLINE_WORKER_FILE,source:await renderOfflineWorker(root,manifest)});
    }},
  };
}
/** Called after the existing exact-byte distribution boundary has passed. */
export async function verifyOfflineWorkerDistribution(root, distribution) {
  const files = distribution?.files;
  if (!Array.isArray(files)) throw Error('offline distribution missing');
  const workers = files.filter(file=>file.path===OFFLINE_WORKER_FILE);
  if (workers.length !== 1) throw Error('offline generated worker missing or duplicate');
  const manifest = offlineManifestForFiles(files.filter(file=>file.path!==OFFLINE_WORKER_FILE));
  const expected = Buffer.from(await renderOfflineWorker(root,manifest),'utf8');
  const actual = Buffer.from(exactSource(root,'dist/'+OFFLINE_WORKER_FILE),'utf8');
  if (!expected.equals(actual) || workers[0].bytes!==actual.length || workers[0].sha256!==sha(actual)) throw Error('offline worker artifact mismatch');
  return {schema:1,kind:manifest.kind,version:manifest.version,entries:manifest.entries.length,
    cacheBytes:manifest.entries.reduce((sum,e)=>sum+e.bytes,0),
    workerBytes:actual.length,workerSha256:sha(actual),registration:'not-run',inference:'not-run'};
}
