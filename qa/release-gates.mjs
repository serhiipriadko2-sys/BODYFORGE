import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { assertPinnedCheckout, PinnedCheckoutError } from './pinned-checkout.mjs';
import { lstatSync, readFileSync, readdirSync, mkdirSync, mkdtempSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildAndVerify } from './release-artifact-boundary.mjs';
import { verifyOfflineWorkerDistribution } from './offline-worker-build.mjs';
import { requirePreviewOrigin, requireDevOrigin } from './owned-chrome.mjs';
import { readReleaseMemory, RESOURCE_MINIMUM_MIB } from './release-resource-gate.mjs';
import { createRecoveryDiagnostics, createBrowserEvidence, canReplayOfflineStartup } from './release-gate-diagnostics.mjs';
import { recoveredUiShell } from './recovered-ui-shell.mjs';
import { beginCiReceipt, writeCiReceipt } from './release-ci-receipt.mjs';
import { createFinishSaveTransportEvidence } from './finish-save-transport-evidence.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const sha = value => createHash('sha256').update(value).digest('hex');
const receipt = { schemaVersion: 1, status: 'failed', runtime: process.version, checks: {}, resources: [], resourceMinimumMiB: RESOURCE_MINIMUM_MIB };
const stablePaths = ['index.html', 'package.json', 'package-lock.json', 'tsconfig.json',
  'tsconfig.app.json', 'tsconfig.node.json', 'vite.config.ts', 'public', 'qa', 'src',
  'android/src', 'android/tests', 'android/build-field.ps1', 'android/pack_web_apk.py', 'android/README.md'];

function manifest(rootDir, names) {
  const files = [];
  function visit(relative) {
    const full = path.join(rootDir, relative);
    const stat = lstatSync(full);
    if (stat.isDirectory()) {
      for (const name of readdirSync(full).sort()) visit(relative ? relative + '/' + name : name);
      return;
    }
    if (!stat.isFile() || stat.nlink !== 1) throw Error('unsupported input type');
    const data = readFileSync(full);
    files.push({ path: relative, bytes: data.length, sha256: sha(data) });
  }
  for (const name of names) visit(name);
  return files.sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
}

function requireCommit(expected, label) {
  try {
    assertPinnedCheckout(root, expected, stablePaths);
    receipt.checks[label] = { exit: 0, pass: true };
  } catch (error) {
    receipt.checks[label] = { exit: 1, pass: false,
      reason: error instanceof PinnedCheckoutError ? error.code : 'PINNED_CHECKOUT_READ_FAILED' };
    throw error;
  }
}

function requireResources(label) {
  receipt.stage = label;
  const sample=readReleaseMemory();
  receipt.resources.push({before:label,...sample});
  if(sample.status!=='pass'){
    receipt.checks[label]={exit:'resource-blocked',pass:false,reason:sample.reason};
    throw Error('resource preflight blocked');
  }
}
function failedUnitFiles(report) {
  try {
    if (lstatSync(report).size > 16 * 1024 * 1024) return;
    const suites = JSON.parse(readFileSync(report, 'utf8')).testResults;
    if (!Array.isArray(suites)) return;
    return suites.filter(suite => suite?.status === 'failed' && typeof suite.name === 'string')
      .map(suite => path.relative(root, path.resolve(root, suite.name)).split(path.sep).join('/'))
      .filter(file => /^src\/(?:[A-Za-z0-9._-]+\/)*[A-Za-z0-9._-]+\.test\.ts$/.test(file))
      .sort().slice(0, 20);
  } catch { /* Missing or malformed diagnostic output cannot change the gate result. */ }
}
async function gate(label, command, markers = [], extra = {}) {
  requireResources(label);
  // BF-702: bounded, sanitized failure reasons so a red gate is diagnosable from
  // check-run annotations. Defined inside `gate` on purpose: the diagnostics
  // suite extracts this function and runs it in an isolated VM context.
  const secretLine = /token=|secret|password|credential|authorization|https?:\/\//i;
  const interestingLine = /FAIL|AssertionError|Error:|TIMEOUT|refused|not found|MISMATCH|DRIFT|QA_EXIT\s+\S+\s+[1-9]/i;
  const reasonFrom = raw => {
    const line = String(raw ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
    if (!line || secretLine.test(line) || !interestingLine.test(line)) return null;
    return line.length > 200 ? line.slice(0, 199) + '…' : line;
  };
  console.error('BODYFORGE_QA_START', label);
  const reasons = [];
  const { exit, seen, location, diagnostics, browserEvidence, avatarCycles, finishSaveTransportFailure } = await new Promise((resolve, reject) => {
    const evidence=extra.browserEvidence?createBrowserEvidence(extra.browserEvidence,extra.expectedBuild):null;
    const finishTransport=label==='synthetic-finish-save'?createFinishSaveTransportEvidence():null;
    const child = spawn(process.execPath, command, { cwd: root,
      env: { ...extra.base, ...extra.env }, stdio: ['ignore','pipe','pipe'] });
    const seen = new Set();
    // Unit tests intentionally exercise and log rejected cleanup attempts.
    const recoveryDiagnostics=command[0].startsWith("qa/")?createRecoveryDiagnostics({
      captureMultitab:label==='source-multitab',capturePilotTransport:extra.browserEvidence==='compiled-pilot'||label==='synthetic-tower'||extra.browserEvidence==='backup-help'||label==='synthetic-mobile'||label==='synthetic-mobile-replay',
      captureMobileWallet:label==='synthetic-mobile'||label==='synthetic-mobile-replay',
      captureJournalQueue:label==='source-journal',
      captureCameraLifecycle:label==='synthetic-camera-lifecycle',
      captureAvatarObservers:label==='synthetic-avatar-observers',
    }):null;
    const entry = command[0].startsWith('qa/') ? command[0].split('/').at(-1) : null;
    let location, avatarCycles;
    let timedOut = false;
    function read(output, channel) {
      let tail = '';
      const typed=recoveryDiagnostics?.stream(channel);
      const proof=evidence?.stream(channel);
      const finishProof=finishTransport?.stream(channel);
      output.setEncoding('utf8');
      output.on('end',()=>{typed?.end();proof?.end();finishProof?.end();});
      output.on('data', chunk => {
        typed?.push(chunk);proof?.push(chunk);finishProof?.push(chunk);
        for (const line of String(chunk).split(/\r?\n/)) {
          const reason = reasonFrom(line);
          if (reason && reasons.length < 5 && !reasons.includes(reason)) reasons.push(reason);
        }
        const combined = tail + chunk;
        for (const marker of [...markers, ...(extra.replayMarkers ?? [])]) {
          if (combined.includes(marker)) seen.add(marker);
        }
        if (label === 'source-avatar-lifecycle' && channel === 'stdout') {
          for (const match of combined.matchAll(/(?:^|\n)BF_AVATAR_LIFECYCLE_CYCLES (5|10|15|20)\r?\n/g)) {
            const cycles = Number(match[1]);
            if (cycles <= (avatarCycles ?? 0)) continue;
            avatarCycles = cycles;
            console.error('BODYFORGE_QA_AVATAR_LIFECYCLE_CYCLES', avatarCycles);
          }
        }
        // Keep only the known QA entry and line numbers, never full paths or fixture values.
        if (entry) for (const line of combined.split('\n')) {
          const offset = line.lastIndexOf(entry + ':');
          const match = offset < 0 ? null : line.slice(offset + entry.length).match(/^:(\d+):(\d+)\)?\s*$/);
          if (match) location = entry + ':' + match[1] + ':' + match[2];
        }
        tail = combined.slice(-256);
      });
    }
    read(child.stdout,'stdout');
    read(child.stderr,'stderr');
    child.once('error', reject);
    child.once('close', (code, signal) => {
      clearTimeout(timer);
      resolve({ exit: timedOut ? 'timeout' : code ?? signal, seen, location, diagnostics: recoveryDiagnostics?.snapshot(), browserEvidence: evidence?.snapshot(), avatarCycles, finishSaveTransportFailure:finishTransport?.snapshot() });
    });
    const timer = setTimeout(() => { timedOut = true; child.kill(); }, extra.timeout ?? 180000);
    timer.unref();
  });
  const pass = exit === 0 && !finishSaveTransportFailure && !diagnostics?.pilotTransportFailure && markers.every(marker => seen.has(marker)) && !diagnostics?.failure && !diagnostics?.screenFailure && !diagnostics?.screenContentFailure && !diagnostics?.cameraLifecycleFailure && !diagnostics?.avatarObserversFailure && !diagnostics?.settingsFailure && !diagnostics?.mobileWalletFailure && !diagnostics?.journalQueueFailure && !diagnostics?.backupHelpFailure && !diagnostics?.offlineBrowserFailure && !diagnostics?.cleanupUnverified && !diagnostics?.cleanupFailure && (!browserEvidence || browserEvidence.pass);
  receipt.checks[label] = { exit, pass, ...(!pass && location ? { location } : {}), ...((label==='owned-browser-recovery'||diagnostics?.offlineStartupTiming||diagnostics?.cleanupUnverified||diagnostics?.cleanupFailure||diagnostics?.screenFailure||diagnostics?.screenContentFailure||diagnostics?.cameraLifecycleFailure||diagnostics?.avatarObserversFailure||diagnostics?.settingsFailure||diagnostics?.backupHelpFailure||diagnostics?.offlineBrowserFailure)?{diagnostics}:{}), ...(!pass&&label==='source-multitab'&&diagnostics?.multitabRace?{multitabRace:diagnostics.multitabRace}:{}), ...(browserEvidence?{browserEvidence}:{}) };
  if (!pass && finishSaveTransportFailure) receipt.checks[label].finishSaveTransportFailure=finishSaveTransportFailure;
  if (!pass && diagnostics?.pilotTransportFailure) receipt.checks[label].pilotTransportFailure = diagnostics.pilotTransportFailure;
  if (!pass && diagnostics?.mobileWalletFailure) {
    receipt.checks[label].mobileWalletFailure = diagnostics.mobileWalletFailure;
    if(diagnostics.mobileQueueEvidence)receipt.checks[label].mobileQueueEvidence=diagnostics.mobileQueueEvidence;
    if(diagnostics.mobileInventoryEvidence)receipt.checks[label].mobileInventoryEvidence=diagnostics.mobileInventoryEvidence;
  }
  if (!pass && diagnostics?.journalQueueFailure) receipt.checks[label].journalQueueFailure = diagnostics.journalQueueFailure;
  if (avatarCycles !== undefined) receipt.checks[label].completedAvatarCycles = avatarCycles;
  if (!pass && extra.unitReport) {
    const failedTests = failedUnitFiles(extra.unitReport);
    if (failedTests) receipt.checks[label].failedTests = failedTests;
  }
  console.error('BODYFORGE_QA_EXIT', label, exit);
  if (!pass) {
    const title = String(label).replace(/[^A-Za-z0-9._ -]/g, '').slice(0, 60) || 'release gate';
    for (const reason of reasons.length ? reasons : ['exit ' + exit + ' without a marked failure line']) {
      console.error('::error title=' + title + '::' + reason.replace(/%/g, '%25'));
    }
  }
  if(diagnostics?.cleanupFailure) console.error('BODYFORGE_QA_CLEANUP_FAILURE',label,diagnostics.cleanupFailure.stage,diagnostics.cleanupFailure.code);
  if(diagnostics?.screenFailure) console.error('BODYFORGE_QA_SCREEN_FAILURE',label,diagnostics.screenFailure.stage,diagnostics.screenFailure.code);
  if (diagnostics?.screenContentFailure) {
    const {stage,code,checks}=diagnostics.screenContentFailure;
    console.error('BODYFORGE_QA_SCREEN_CONTENT_FAILURE',label,stage,code,checks);
  }
  if (diagnostics?.cameraLifecycleFailure) {
    const {stage,code,checks}=diagnostics.cameraLifecycleFailure;
    console.error('BODYFORGE_QA_CAMERA_LIFECYCLE_FAILURE',label,stage,code,checks);
  }
  if (diagnostics?.avatarObserversFailure) {
    const {stage,code,checks,method}=diagnostics.avatarObserversFailure;
    console.error('BODYFORGE_QA_AVATAR_OBSERVERS_FAILURE',label,stage,code,checks,...(method?[method]:[]));
  }
  if (diagnostics?.settingsFailure) {
    const {stage,case:fixture,code,checks}=diagnostics.settingsFailure;
    console.error('BODYFORGE_QA_SETTINGS_FAILURE',label,stage,fixture,code,checks);
  }
  if (diagnostics?.mobileWalletFailure) {
    const {stage,status}=diagnostics.mobileWalletFailure;
    console.error('BODYFORGE_QA_MOBILE_WALLET_FAILURE',label,stage,status);
  }
  if (diagnostics?.journalQueueFailure) {
    const {kind,phase,code,checks}=diagnostics.journalQueueFailure;
    console.error('BODYFORGE_QA_JOURNAL_QUEUE_FAILURE',label,kind,phase,code,checks);
  }
  if (diagnostics?.backupHelpFailure) {
    const {stage,code,checks}=diagnostics.backupHelpFailure;
    console.error('BODYFORGE_QA_BACKUP_HELP_FAILURE',label,stage,code,checks);
  }
  if (diagnostics?.offlineBrowserFailure) {
    const { stage, code } = diagnostics.offlineBrowserFailure;
    console.error('BODYFORGE_QA_OFFLINE_BROWSER_FAILURE', label, stage, code);
  }
  if (pass) return true;
  if(label==='offline-worker-shell-browser'&&extra.offlineStartupReplay===true&&canReplayOfflineStartup(receipt.checks[label]))return false;
  // A typed terminal command failure cannot authorize replay of uncertain actions.
  // Functional wallet failures and cleanup uncertainty are also non-replayable.
  if (!diagnostics?.pilotTransportFailure && !diagnostics?.mobileWalletFailure && !diagnostics?.journalQueueFailure && !diagnostics?.cleanupUnverified && !diagnostics?.cleanupFailure &&
      !diagnostics?.cameraLifecycleFailure && !diagnostics?.avatarObserversFailure && exit === extra.replayExit && extra.replayMarkers?.every(marker => seen.has(marker))) return false;
  throw Error('required gate failed');
}

let browserReplayed = false;
async function gateWithTransportReplay(label, command, markers, extra, replayExit, cleanupMarkers = []) {
  const clean = ['QA_OWNED_CLEANUP PASS', 'remaining=0', ...cleanupMarkers];
  const proof = [...markers, ...clean];
  const passed = await gate(label, command, proof, {
    ...extra, replayExit, replayMarkers: ['QA_BROWSER_TRANSPORT_TIMEOUT', ...clean],
  });
  if (passed) return;
  await requirePreviewOrigin(extra.env.BODYFORGE_QA_ORIGIN, extra.env.BODYFORGE_QA_EXPECT_ENTRY_SHA256);
  await gate(label + '-replay', command, proof, extra);
  browserReplayed = true;
}

let server, sourceServer, ciReceiptSession;
try {
  receipt.stage = 'checkout';
  const args = process.argv.slice(2);
  if (args.length !== 0 && (args.length !== 2 || args[0] !== '--commit')) throw Error('invalid arguments');
  if (process.env.CI && args.length !== 2) throw Error('CI requires the exact checkout SHA');
  if (args[1]) requireCommit(args[1], 'pinned-checkout');
  if (process.env.GITHUB_ACTIONS === 'true') {
    receipt.stage = 'ci-receipt-preflight';
    ciReceiptSession = beginCiReceipt(root, process.env, args[1]);
  }
  receipt.stage = 'isolated-output';
  try {
    lstatSync(path.join(root, 'dist'));
    throw Error('output already exists');
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  if (readdirSync(root).some(name => /^\.env(?:\.|$)/i.test(name)) ||
      Object.keys(process.env).some(name => /^VITE_/i.test(name))) throw Error('local build environment supplied');
  receipt.source = args[1] ? { kind: 'commit', revision: args[1] } : { kind: 'local-snapshot' };
  requireResources('source-manifest');
  const source = manifest(root, stablePaths);
  receipt.source.inputCount = source.length;
  receipt.source.sha256 = sha(JSON.stringify(source));

  // Clear inherited QA shortcuts. This command defines the evidence it requires.
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
    !/^(?:BODYFORGE_QA_|BODYFORGE_DEV_ORIGIN$)/i.test(key)));
  // Keep disposable launch paths identical to exact-path recovery on Windows.
  if (process.platform === 'win32') {
    const canonicalTemp = realpathSync.native(tmpdir());
    for (const key of Object.keys(env)) if (/^(TEMP|TMP)$/i.test(key)) delete env[key];
    env.TEMP = canonicalTemp;
    env.TMP = canonicalTemp;
  }
  const base = { base: env };
  await gate('resource-unit', ['--test', 'qa/release-resource-gate.test.mjs', 'qa/release-gate-diagnostics.test.mjs'], [], base);
  await gate('artifact-unit', ['--test', 'qa/release-artifact-boundary.test.mjs'], [], base);
  await gate('review-asset-unit', ['--test', 'qa/local-review-asset.test.mjs'], [], base);
  await gate('pinned-checkout-unit', ['--test', 'qa/pinned-checkout.test.mjs'], [], base);
  await gate('recovered-ui-shell-unit', ['--test', 'qa/recovered-ui-shell.test.mjs'], [], base);
  await gate('offline-worker-build-unit', ['--test', 'qa/offline-worker-build.test.mjs'], [], base);
  await gate('third-party-notices-unit', ['--test', 'qa/third-party-notices.test.mjs'], [], base);
  await gate('third-party-notices', ['qa/third-party-notices.mjs'], ['BF_THIRD_PARTY_NOTICES_PASS'], base);
  await gate('owned-browser-unit', ['--test', 'qa/owned-chrome.test.mjs'], [], base);
  await gate('tower-fixture-unit', ['--test', 'qa/tower-squat-fixture.test.mjs'], [], base);
  await gate('resilience-fixture-unit', ['--test', 'qa/resilience-pose-fixture.test.mjs'], [], base);
  await gate('motion-controls-unit', ['--test', 'qa/motion-control.test.mjs'], [], base);
  await gate('native-policy-unit', ['--test', 'qa/native-policy-gate.test.mjs',
    'android/tests/nativeScreenProbe.test.mjs'], [], base);
  await gate('native-policy', ['qa/native-policy-gate.mjs'], ['BF_NATIVE_POLICY_PASS'], base);
  receipt.native = { policy: 'source-only', packaging: 'not-run', field: 'not-run' };
  await gate('offline-runtime-unit', ['--test', 'qa/offline-pose-pack.test.mjs'], [], base);
  // Model verifier is mandatory; acquisition and local inference stay operator-only.
  await gate('offline-model-unit', ['--test', 'qa/offline-pose-model.test.mjs'], [], base);
  await gate('pose-egress-unit', ['--test', 'qa/pose-egress-policy.test.mjs'], [], base);
  await gate('offline-runtime-pins', ['qa/offline-pose-pack.mjs', '--verify-installed'],
    ['"sdkLicenseMetadata": "Apache-2.0"', '"state": "license-and-model-bytes-required"'], base);
  receipt.offlinePose = { runtime: 'pinned-installed-bytes', model: 'not-verified', inference: 'not-run' };
  await gate('field-metrics-unit', ['--test', 'qa/field-study-metrics.test.mjs'], [], base);
  // No application operation has run when Chrome never exposes its identity.
  // Preserve the failed attempt and require one complete fresh browser run.
  if(!await gate('offline-worker-shell-browser', ['qa/offline-worker-shell-e2e.mjs'],
    [], { ...base, timeout: 180000, browserEvidence:'offline-worker-shell', offlineStartupReplay:true })){
    await gate('offline-worker-shell-browser-replay', ['qa/offline-worker-shell-e2e.mjs'],
      [], { ...base, timeout:180000, browserEvidence:'offline-worker-shell' });
    browserReplayed=true;
  }
  await gate('owned-browser-recovery', ['qa/owned-chrome-cleanup-e2e.mjs'],
    ['BF005_OWNED_CHROME_RECOVERY_PASS', 'mode=verified-windows-recovery', 'remaining=0'], base);
  const qaDirectory = path.join(root, '.bodyforge-qa');
  mkdirSync(qaDirectory, { recursive: true });
  const unitReport = path.join(mkdtempSync(path.join(qaDirectory, 'release-unit-')), 'vitest.json');
  await gate('unit', ['node_modules/vitest/vitest.mjs', 'run', '--maxWorkers=1',
    '--no-file-parallelism', '--pool=threads', '--reporter=json', '--outputFile', unitReport], [],
    { ...base, timeout: 300_000, unitReport });
  await gate('types', ['node_modules/typescript/bin/tsc', '-b'], [], base);

  requireResources('artifact');
  const policy = JSON.parse(readFileSync(new URL('./public-artifact-allowlist.json', import.meta.url), 'utf8'));
  const build = await buildAndVerify(root, policy);
  receipt.distribution = build.distribution;
  receipt.checks.artifact = { exit: 0, pass: true };
  requireResources('offline-worker-artifact');
  receipt.offlineWorker = await verifyOfflineWorkerDistribution(root, build.distribution);
  receipt.checks['offline-worker-artifact'] = { exit: 0, pass: true };
  await gate('bundle', ['qa/bundle-on-demand.mjs'], ['BODYFORGE_BUNDLE_ON_DEMAND_PASS'], base);
  await gate('athlete-glb', ['qa/athlete-efficient.mjs'],
    ['BODYFORGE_EFFICIENT_GLB_QA_PASS', '"builtCopyVerified":true'], base);
  await gate('pwa-install', ['qa/pwa-install.mjs'], ['BODYFORGE_PWA_INSTALL_PASS'], base);
  await gate('private-path-fixtures', ['qa/private-qa-paths-e2e.mjs'],
    ['BF701_FIXTURE_CLEANUP true', '"failed":0,"canaryServed":0'], base);

  requireResources('preview');
  const { preview } = await import('vite');
  server = await preview({ root, logLevel: 'silent', preview: { host: '127.0.0.1', port: 0, strictPort: true, open: false } });
  const bound = server.httpServer.address();
  if (!bound || typeof bound === 'string' || bound.address !== '127.0.0.1') throw Error('preview binding differs');
  const origin = 'http://127.0.0.1:' + bound.port;
  const index = build.distribution.files.find(file => file.path === 'index.html');
  const entry = build.distribution.files.find(file => /^assets\/index-[\w-]+\.js$/.test(file.path));
  const http = await fetch(origin + '/', { redirect: 'error', signal: AbortSignal.timeout(5000) });
  if (!http.ok || sha(Buffer.from(await http.arrayBuffer())) !== index.sha256) throw Error('served index differs');
  await requirePreviewOrigin(origin, entry.sha256);
  receipt.preview = { http: http.status, indexSha256: index.sha256, entrySha256: entry.sha256 };
  receipt.checks.preview = { exit: 0, pass: true };
  const qaRoot = path.join(root, '.bodyforge-qa');
  mkdirSync(qaRoot, { recursive: true });
  const browser = { base: env, timeout: 300000, env: {
    BODYFORGE_QA_ORIGIN: origin, BODYFORGE_DEV_ORIGIN: origin,
    BODYFORGE_QA_EXPECT_ENTRY_SHA256: entry.sha256,
    BODYFORGE_QA_EXPECT_INDEX_SHA256: index.sha256,
    BODYFORGE_QA_ARTIFACT_DIR: mkdtempSync(path.join(qaRoot, 'release-gates-')),
  } };
  await gate('privacy', ['qa/privacy-server-e2e.mjs'], ['BODYFORGE_PRIVATE_DEV_PATHS_PASS'], browser);
  await gate('synthetic-avatar-observers', ['qa/avatar-observers-e2e.mjs'],
    ['AVATAR_OBSERVERS_PASS', 'QA_OWNED_CLEANUP PASS', 'remaining=0'], browser);
  // Functional screen gates use the same pinned preview but no optional screenshots.
  // The other browser scripts retain their existing artifact directory.
  const screenBrowser = { base: env, timeout: 300000, env: {
    BODYFORGE_QA_ORIGIN: origin, BODYFORGE_QA_EXPECT_ENTRY_SHA256: entry.sha256,
  } };
  // Manual step feedback is functional evidence, not an optional screenshot.
  await gate('synthetic-steps-feedback', ['qa/steps-feedback-e2e.mjs'], [],
    { ...screenBrowser, env: { ...screenBrowser.env, BODYFORGE_QA_EXPECT_INDEX_SHA256: index.sha256 },
      browserEvidence:'steps-feedback', expectedBuild:{indexSha256:index.sha256,entrySha256:entry.sha256} });
  await gate('pose-egress-browser', ['qa/pose-egress-e2e.mjs'], [],
    { ...screenBrowser, env: { ...screenBrowser.env, BODYFORGE_QA_EXPECT_INDEX_SHA256: index.sha256 },
      browserEvidence:'pose-egress', expectedBuild:{indexSha256:index.sha256,entrySha256:entry.sha256} });
  await gate('synthetic-pulse-identity', ['qa/pulse-identity-e2e.mjs'], [],
    { ...screenBrowser, env: { ...screenBrowser.env, BODYFORGE_QA_EXPECT_INDEX_SHA256: index.sha256 },
      browserEvidence:'pulse-identity', expectedBuild:{indexSha256:index.sha256,entrySha256:entry.sha256} });
  await gate('synthetic-pulse-calendar', ['qa/pulse-identity-e2e.mjs','--calendar'], [],
    { ...screenBrowser, env: { ...screenBrowser.env, BODYFORGE_QA_EXPECT_INDEX_SHA256: index.sha256 },
      browserEvidence:'pulse-calendar', expectedBuild:{indexSha256:index.sha256,entrySha256:entry.sha256} });
  await gate('synthetic-screen-ownership', ['qa/screen-ownership-e2e.mjs'],
    ['BF_SCREEN_OWNERSHIP_PASS', 'QA_OWNED_CLEANUP PASS', 'remaining=0'], screenBrowser);
  await gateWithTransportReplay('synthetic-screen-content', ['qa/screen-content-e2e.mjs'],
    ['BF_SCREEN_CONTENT_PASS'], { ...screenBrowser, browserEvidence:'screen-content' }, 16);
  // The recovery shortcut is a mandatory functional gate, not optional visual evidence.
  await gate('synthetic-backup-help', ['qa/backup-help-e2e.mjs'],
    [], { ...screenBrowser, browserEvidence:'backup-help' });
  await gate('synthetic-tower', ['qa/tower20-e2e.mjs'], ['BODYFORGE_TOWER_20REPS_E2E_PASS', 'QA_OWNED_CLEANUP PASS', 'remaining=0'], browser);
  // Preserve all established gates; the previously standalone functional
  // regressions now also block release. Settings owns a new child directory.
  await gate('synthetic-finish-save', ['qa/finish-save-e2e.mjs'], [],
    { ...screenBrowser, browserEvidence: 'finish-save' });
  await gateWithTransportReplay('compiled-isolated-pilot', ['qa/transactional-pilot-e2e.mjs'], [],
    { ...screenBrowser, timeout: 180000, browserEvidence: 'compiled-pilot' }, 1, ['PILOT_OWNED_SERVERS_CLOSED=4']);
  await gate('compiled-same-origin-cutover', ['qa/legacy-cutover-e2e.mjs'], [],
    { ...screenBrowser, timeout: 180000, browserEvidence: 'same-origin-cutover' });
  await gate('synthetic-settings-recovery', ['qa/settings-recovery-e2e.mjs'], [],
    { ...screenBrowser, browserEvidence: 'settings-recovery', env: { ...screenBrowser.env,
      BODYFORGE_QA_ARTIFACT_DIR: path.join(browser.env.BODYFORGE_QA_ARTIFACT_DIR, 'settings-recovery'),
    } });
  await gate('synthetic-exercise-catalog', ['qa/eight-exercise-catalog-e2e.mjs'], [],
    { ...screenBrowser, browserEvidence: 'exercise-catalog' });
  // Camera lifecycle, frame/zoom integrity and all eight synthetic movement
  // modes are mandatory on the same pinned production build. Motion reports
  // mode coverage, not physical-device accuracy. Each gate requires verified
  // owned-browser cleanup; no mobile replay policy applies to these gates.
  await gate('synthetic-camera-lifecycle', ['qa/camera-lifecycle-e2e.mjs'], [],
    { ...screenBrowser, browserEvidence: 'camera-lifecycle' });
  await gate('synthetic-camera-frame-zoom', ['qa/camera-frame-gate-e2e.mjs'], [],
    { ...screenBrowser, browserEvidence: 'camera-frame-zoom' });
  await gate('synthetic-exercise-motion', ['qa/all-exercises-motion-e2e.mjs'], [],
    { ...screenBrowser, browserEvidence: 'exercise-motion' });
  // Protect durable wallet writes from continuous idle WebGL work.
  await gate('synthetic-forge-write-motion', ['qa/forge-write-motion-e2e.mjs'], [],
    { ...browser, browserEvidence:'forge-write-motion', expectedBuild:{indexSha256:index.sha256,entrySha256:entry.sha256} });
  const mobile = ['qa/mobile-e2e.mjs'];
  const mobilePass = ['BODYFORGE_MOBILE_E2E_PASS', 'QA_OWNED_CLEANUP PASS', 'remaining=0'];
  const firstMobile = await gate('synthetic-mobile', mobile, mobilePass, {
    ...browser, replayExit: 12, replayMarkers: ['BODYFORGE_MOBILE_CDP_TIMEOUT', 'QA_OWNED_CLEANUP PASS', 'remaining=0'],
  });
  if (!firstMobile) {
    await requirePreviewOrigin(origin, entry.sha256);
    await gate('synthetic-mobile-replay', mobile, mobilePass, { ...browser, env: {
      ...browser.env, BODYFORGE_QA_ARTIFACT_DIR: mkdtempSync(path.join(qaRoot, 'release-replay-')),
    } });
  }

  // Source-module fault injection is deliberately not a production preview test.
  await requirePreviewOrigin(origin, entry.sha256);
  receipt.stage = 'preview-cleanup';
  await server.close(); server = undefined;
  requireResources('source-dev-preflight');
  const previousNodeEnv = process.env.NODE_ENV;
  try {
    // Vite build/serve APIs share NODE_ENV. Explicitly switch only this owned
    // process after production build/preview have finished, then restore it.
    process.env.NODE_ENV = 'development';
    const { createServer } = await import('vite');
    const cacheDir = mkdtempSync(path.join(root, 'node_modules', '.vite-release-source-'));
    let enableRecoveredUi=false;
    const recoveryShell=recoveredUiShell(path.join(root,'dist'),build.distribution.files,()=>enableRecoveredUi);
    sourceServer = await createServer({ root, mode: 'development', cacheDir, logLevel: 'silent', plugins:[recoveryShell],
      server: { host: '127.0.0.1', port: 0, strictPort: true, hmr: false, open: false } });
    await sourceServer.listen();
    const boundDev = sourceServer.httpServer.address();
    if (!boundDev || typeof boundDev === 'string' || boundDev.address !== '127.0.0.1') throw Error('source binding differs');
    const devOrigin = 'http://127.0.0.1:' + boundDev.port;
    // Warm the exact optimized module imports before Chrome starts. This avoids
    // optimizer reload races without exposing the source server beyond loopback.
    const imports = new Set();
    const prefix = '/node_modules/' + path.basename(cacheDir) + '/deps/';
    for (const url of ['/src/main.tsx', '/src/App.tsx', '/src/lib/progression.ts']) {
      const response = await fetch(devOrigin + url, { redirect: 'error', signal: AbortSignal.timeout(20000) });
      if (!response.ok || !response.headers.get('content-type')?.includes('javascript')) throw Error('source module unavailable');
      const code = await response.text();
      for (const match of code.matchAll(/["'](\/node_modules\/\.vite[^/]*\/deps\/[^"']+\.js(?:\?[^"']*)?)["']/g)) {
        if (!match[1].startsWith(prefix)) throw Error('unexpected optimizer cache');
        imports.add(match[1]);
      }
    }
    if (!imports.size || ![...imports].some(url=>url.includes('/@mediapipe_tasks-vision.js?'))) throw Error('optimized pose import missing');
    for (const url of imports) {
      const response = await fetch(devOrigin + url, { redirect: 'error', signal: AbortSignal.timeout(30000) });
      if (!response.ok || !response.headers.get('content-type')?.includes('javascript')) throw Error('optimized module unavailable');
      await response.arrayBuffer();
    }
    await requireDevOrigin(devOrigin);
    receipt.sourceDev = { surface: 'vite-development', optimizedModules: imports.size, field: 'not-run' };
    receipt.checks['source-dev-preflight'] = { exit: 0, pass: true };
    const sourceBrowser = { base: { ...env, NODE_ENV: 'development' }, env: { BODYFORGE_QA_ORIGIN: devOrigin } };
    // The lifecycle probe reads runtime diagnostics from the Vite source module.
    // The Windows VM runs 20 real software-WebGL remounts and five heap
    // samples; give the full sequence its own budget without skipping cycles.
    await gate('source-avatar-lifecycle', ['qa/avatar-lifecycle-e2e.mjs'],
      ['BODYFORGE_AVATAR_LIFECYCLE_PASS', '"completedCycles":20', 'QA_OWNED_CLEANUP PASS', 'remaining=0'],
      { ...sourceBrowser, timeout: 540000 });
    await gate('source-resilience', ['qa/resilience-e2e.mjs'], [],
      { ...sourceBrowser, timeout: 240000, browserEvidence: 'resilience', env: { ...sourceBrowser.env,
        BODYFORGE_QA_ARTIFACT_DIR: path.join(browser.env.BODYFORGE_QA_ARTIFACT_DIR, 'source-resilience') } });
    // Candidate evidence is separate; it cannot replace the production-route multitab gate.
    await gate('source-profile-transaction-candidate', ['qa/profile-transaction-e2e.mjs'], [],
      { ...sourceBrowser, timeout: 180000, browserEvidence: 'profile-transaction-candidate' });
    await gate('source-recovery-anchor', ['qa/recovery-anchor-e2e.mjs'], [],
      { ...sourceBrowser, timeout: 180000, browserEvidence: 'recovery-anchor' });
    // All protected recovery stages must retain scoped, typed browser evidence.
    await gate('source-writer-version-fence', ['qa/writer-version-fence-e2e.mjs'], [],
      { ...sourceBrowser, timeout: 180000, browserEvidence: 'writer-version-fence' });
    await gate('source-initial-protection', ['qa/initial-protection-e2e.mjs'], [],
      { ...sourceBrowser, timeout: 180000, browserEvidence: 'initial-protection' });
    await gate('source-protected-writer', ['qa/protected-writer-e2e.mjs'], [],
      { ...sourceBrowser, timeout: 180000, browserEvidence: 'protected-writer' });
    await gate('source-protected-controller', ['qa/protected-controller-e2e.mjs'], [],
      { ...sourceBrowser, timeout: 180000, browserEvidence: 'protected-controller' });
    await gate('source-reserved-recovery-stage', ['qa/reserved-recovery-stage-e2e.mjs'], [],
      { ...sourceBrowser, timeout: 180000, browserEvidence: 'reserved-recovery-stage' });
    await gate('source-reserved-finalization', ['qa/reserved-finalization-e2e.mjs'], [],
      { ...sourceBrowser, timeout: 180000, browserEvidence: 'reserved-finalization' });
    // Explicit recovery activation is source-only evidence, not production admission.
    await gate('source-recovered-activation', ['qa/recovered-activation-e2e.mjs'], [],
      { ...sourceBrowser, timeout: 180000, browserEvidence: 'recovered-activation' });
    // Only these two UI gates receive the pinned compiled document and assets.
    enableRecoveredUi=true;
    try{
      const page=await fetch(devOrigin+'/',{headers:{'sec-fetch-dest':'document'},redirect:'error',signal:AbortSignal.timeout(5000)});
      if(!page.ok||sha(Buffer.from(await page.arrayBuffer()))!==index.sha256)throw Error('recovered UI shell differs');
      await gate('compiled-initial-protection-ui', ['qa/initial-protection-ui-e2e.mjs'], [],
        { ...sourceBrowser, timeout: 180000, browserEvidence: 'initial-protection-ui' });
      await gate('compiled-pending-recovery-ui', ['qa/pending-recovery-ui-e2e.mjs'], [],
        { ...sourceBrowser, timeout: 180000, browserEvidence: 'pending-recovery-ui' });
      await gate('compiled-recovered-ui', ['qa/recovered-ui-e2e.mjs'], [],
        { ...sourceBrowser, timeout: 180000, browserEvidence: 'recovered-ui' });
    }finally{enableRecoveredUi=false}
    await requireDevOrigin(devOrigin);
    await gate('source-legacy-transfer', ['qa/legacy-transfer-e2e.mjs'], [],
      { ...sourceBrowser, timeout: 180000, browserEvidence: 'legacy-transfer' });
    await gate('source-legacy-revision-publication', ['qa/legacy-revision-publication-e2e.mjs'],
      [], { ...sourceBrowser, timeout: 120000, browserEvidence: 'legacy-revision-publication' });
    await gate('source-multitab', ['qa/multitab-e2e.mjs'], [],
      { ...sourceBrowser, timeout: 240000, browserEvidence: 'multitab' });
    // Exercise both journal lock modes and strict commit/read-back on real Web Locks.
    await gate('source-journal-gate', ['qa/journal-gate-e2e.mjs'], [],
      { ...sourceBrowser, timeout: 120000, browserEvidence: 'journal-gate' });
    await gate('source-dedup-recovery', ['qa/journal-e2e.mjs', '--dedup-only'], [],
      { ...sourceBrowser, timeout: 180000, browserEvidence: 'dedup-recovery' });
    await gate('source-journal', ['qa/journal-e2e.mjs'], [],
      { ...sourceBrowser, timeout: 600000, browserEvidence: 'journal' });
    receipt.stage = 'source-dev-cleanup';
    await sourceServer.close(); sourceServer = undefined;
    receipt.checks['source-dev-cleanup'] = { exit: 0, pass: true };
  } finally {
    if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousNodeEnv;
  }
  receipt.stage = 'read-back';
  const dist = manifest(path.join(root, 'dist'), ['']);
  if (JSON.stringify(dist) !== JSON.stringify(build.distribution.files) ||
      JSON.stringify(manifest(root, stablePaths)) !== JSON.stringify(source)) throw Error('source or artifact drift');
  if (args[1]) requireCommit(args[1], 'pinned-checkout-read-back');
  receipt.checks['read-back'] = { exit: 0, pass: true };
  receipt.status = firstMobile && !browserReplayed ? 'tested-local' : 'tested-local-with-browser-replay';
  receipt.fieldDevice = 'not-run';
} catch {
  process.exitCode = 1;
} finally {
  try { await sourceServer?.close(); await server?.close(); }
  catch {
    receipt.status = 'failed';
    receipt.stage = 'preview-cleanup';
    process.exitCode = 1;
  }
  if (ciReceiptSession && !process.exitCode && receipt.status !== 'failed') {
    try { console.error('BF704_SAME_RUN_RECEIPT_CAPTURE_PASS', JSON.stringify(writeCiReceipt(ciReceiptSession, receipt))); }
    catch (error) {
      receipt.status = 'failed'; receipt.stage = 'ci-receipt'; process.exitCode = 1;
      console.error('BODYFORGE_CI_RECEIPT_FAIL', error?.name === 'BoundaryError' ? error.code : 'IO_ERROR');
    }
  }
  console.log(JSON.stringify(receipt, null, 2));
}
