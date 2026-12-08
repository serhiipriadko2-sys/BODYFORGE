// Local production/dev regression: a missing optional chunk must not erase the game.
// An owned temporary Chrome profile supplies all data; no physical camera is used.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { settingsFailureCode } from './release-gate-diagnostics.mjs';
import { requireDevOrigin, requirePreviewOrigin, waitForOwnedBrowser, newOwnedPage, closeOwnedPage, cleanupOwnedChrome } from './owned-chrome.mjs';

const origin = process.env.BODYFORGE_QA_ORIGIN || 'http://127.0.0.1:5173';
const expected = process.env.BODYFORGE_QA_EXPECT_ENTRY_SHA256;
const prefix = 'bf-settings-recovery-';
let shots, profile, chrome, identity, target, verified;
const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));
const pending = new Map(), requests = [], exceptions = [];
let socket, seq = 0, checks = 0, fault = null, loads = 0, complete = false;
let stage = 'preflight', caseName = 'none';
const typedError = (code, message) => Object.assign(Error(message), { code });
function check(ok, label) { if (!ok) throw typedError('ERR_ASSERTION', 'FAIL ' + label); checks++; console.log('PASS', label); }
function rejectPending() {
  for (const p of pending.values()) { clearTimeout(p.timer); p.reject(typedError('QA_CDP_CLOSED', 'CDP disconnected')); }
  pending.clear();
}
function cdp(method, params = {}) {
  if (socket?.readyState !== WebSocket.OPEN) return Promise.reject(typedError('QA_CDP_CLOSED', 'CDP not open'));
  return new Promise((resolve, reject) => {
    const id = ++seq;
    const timer = setTimeout(() => { pending.delete(id); reject(typedError('QA_CDP_TIMEOUT', 'CDP command timeout')); }, 20000);
    pending.set(id, { resolve, reject, timer });
    try { socket.send(JSON.stringify({ id, method, params })); }
    catch { clearTimeout(timer); pending.delete(id); reject(typedError('QA_CDP_SEND', 'CDP send failed')); }
  });
}
async function js(expression) {
  const result = await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (result.exceptionDetails) throw typedError('QA_SETTINGS_EVALUATION', 'Page evaluation failed');
  return result.result.value;
}
async function waitFor(predicate, label, timeout = 20000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) { if (await predicate()) return; await sleep(120); }
  throw typedError('QA_SETTINGS_READINESS_TIMEOUT', 'TIMEOUT ' + label);
}
const until = (expression, label) => waitFor(() => js(expression), label);
async function shot(name) {
  const image = await cdp('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  const file = path.join(shots, 'settings-' + name + '.png');
  const bytes = Buffer.from(image.data, 'base64');
  if (bytes.length <= 24 || !bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) throw typedError('QA_SETTINGS_SCREENSHOT', 'Invalid screenshot');
  fs.writeFileSync(file, bytes, { flag: 'wx' });
  console.log('SHOT', file);
}
async function tap(selector) {
  const point = await js(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});if(!e||e.disabled)return null;
    e.scrollIntoView({block:'center',behavior:'instant'});const r=e.getBoundingClientRect();
    const x=r.x+r.width/2,y=r.y+r.height/2;const hit=document.elementFromPoint(x,y);
    return r.width>0&&r.height>0&&hit&&(hit===e||e.contains(hit))?{x,y}:null})()`);
  check(point, 'visible, unobstructed touch control ' + selector);
  await cdp('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
  await cdp('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}
const settingsTab = '.mobile-nav [aria-label="Настройки и FAQ"]';
const primary = () => js("localStorage.getItem('bodyforge:pilot:v1')");
const forbidden = () => js('location.origin==='+JSON.stringify(origin)+'&&window.__qaGuardInstalled===true&&window.__qaCameraStarts===0&&window.__qaOfflineStarts===0');
const cases = [
  ['SettingsFaq','\u0417\u0430\u0433\u0440\u0443\u0436\u0430\u0435\u043c \u043d\u0430\u0441\u0442\u0440\u043e\u0439\u043a\u0438 \u0438 FAQ'],
  ['ProgressBackupPanel','\u0417\u0430\u0433\u0440\u0443\u0436\u0430\u0435\u043c \u0437\u0430\u0449\u0438\u0442\u0443 \u043f\u0440\u043e\u0433\u0440\u0435\u0441\u0441\u0430'],
  ['OfflineReadinessPanel','\u0417\u0430\u0433\u0440\u0443\u0436\u0430\u0435\u043c \u0430\u0432\u0442\u043e\u043d\u043e\u043c\u043d\u044b\u0439 \u0440\u0435\u0436\u0438\u043c'],
];
// A Vite modulepreload can fail before the real dynamic import retries it.
// Keep the exact optional module intercepted through the rendered error,
// and account for every paused request; never let a retry silently succeed.
function matchesOptional(f, raw) {
  try { const url = new URL(raw); return url.origin === origin && f.pattern.test(url.pathname); }
  catch { return false; }
}
function observeFault(message) {
  if (!fault) return;
  const p = message.params;
  if (message.method === 'Fetch.requestPaused') {
    if (!matchesOptional(fault, p.request?.url) || p.resourceType !== 'Script' ||
        p.responseStatusCode !== undefined || p.responseErrorReason !== undefined ||
        typeof p.requestId !== 'string' || typeof p.networkId !== 'string' ||
        fault.seen.has(p.requestId) || fault.network.has(p.networkId) || fault.seen.size >= 8) {
      fault.problem = true; return;
    }
    fault.seen.add(p.requestId); fault.network.add(p.networkId); fault.held.push(p);
  } else if (message.method === 'Network.loadingFailed' && fault.network.has(p.requestId)) {
    if (p.errorText !== 'net::ERR_FAILED') fault.problem = true;
    else fault.failed.add(p.requestId);
  } else if (message.method === 'Network.responseReceived' && matchesOptional(fault, p.response?.url)) {
    fault.response = true;
  }
}
function requireFault(f) {
  if (f !== fault || f.problem || f.response) throw typedError('QA_SETTINGS_FAULT_EVIDENCE', 'Optional chunk interception evidence invalid');
}
async function rejectHeld(f) {
  requireFault(f);
  while (f.held.length) {
    const p = f.held.shift();
    await cdp('Fetch.failRequest', { requestId: p.requestId, errorReason: 'Failed' });
    f.rejected++; requireFault(f);
  }
}
function faultAccounted(f) {
  requireFault(f);
  return f.rejected > 0 && f.rejected === f.seen.size && f.failed.size === f.network.size && f.held.length === 0;
}
async function reload(recovery = false) {
  check(await forbidden(), 'no camera or offline registration before reload');
  const before = loads;
  stage = 'reload-control';
  if (recovery) await tap('[data-action="reload-settings"]');
  else await cdp('Page.reload', { ignoreCache: true });
  stage = 'reload-navigation';
  await waitFor(() => loads > before, 'new document');
  stage = 'reload-ready';
  await until("!!document.querySelector('.app-shell[data-screen=dashboard] .mobile-nav')", 'hydrated dashboard after reload');
  check(await forbidden(), 'fresh document has guarded local origin');
}

try {
  if (expected !== undefined) verified = await requirePreviewOrigin(origin, expected);
  else await requireDevOrigin(origin);
  const artifactDir = process.env.BODYFORGE_QA_ARTIFACT_DIR;
  if (artifactDir) { shots = path.resolve(artifactDir); fs.mkdirSync(shots, { recursive: false }); }
  else shots = fs.mkdtempSync(path.join(os.tmpdir(), 'bf-settings-evidence-'));
  stage = 'browser';
  profile = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  chrome = spawn(process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', [
    '--headless=new', '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader',
    '--no-first-run', '--no-default-browser-check', '--disable-background-networking', '--disable-component-update',
    '--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1', '--remote-allow-origins=*',
    '--remote-debugging-address=127.0.0.1', '--remote-debugging-port=0', '--user-data-dir=' + profile, 'about:blank',
  ], { stdio: 'ignore', windowsHide: true });
  identity = await waitForOwnedBrowser(profile, chrome);
  target = await newOwnedPage(identity);
  stage = 'connect';
  socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(typedError('QA_CDP_OPEN', 'CDP open timeout')), 5000);
    socket.addEventListener('open', () => { clearTimeout(timer); resolve(); }, { once: true });
    socket.addEventListener('error', () => { clearTimeout(timer); reject(typedError('QA_CDP_OPEN', 'CDP open failed')); }, { once: true });
  });
  socket.addEventListener('close', rejectPending);
  socket.addEventListener('error', rejectPending);
  socket.addEventListener('message', event => {
    const message = JSON.parse(event.data.toString());
    const p = pending.get(message.id);
    if (p) { pending.delete(message.id); clearTimeout(p.timer); message.error ? p.reject(typedError('QA_CDP_PROTOCOL', 'CDP command failed')) : p.resolve(message.result); }
    observeFault(message);
    if (message.method === 'Page.loadEventFired') loads++;
    if (message.method === 'Network.requestWillBeSent') requests.push(message.params.request.url);
    if (message.method === 'Runtime.exceptionThrown') exceptions.push(message.params.exceptionDetails.text);
  });
  stage = 'configure';
  await cdp('Runtime.enable'); await cdp('Page.enable'); await cdp('Network.enable');
  await cdp('Network.setCacheDisabled', { cacheDisabled: true });
  await cdp('Network.setBypassServiceWorker', { bypass: true });
  await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await cdp('Page.addScriptToEvaluateOnNewDocument', { source: 'if(location.origin==='+JSON.stringify(origin)+'){window.__qaCameraStarts=0;window.__qaOfflineStarts=0;const media=navigator.mediaDevices,sw=navigator.serviceWorker;if(media&&sw){Object.defineProperty(media,"getUserMedia",{configurable:true,value:()=>{window.__qaCameraStarts++;return Promise.reject(new DOMException("QA camera disabled","NotAllowedError"))}});Object.defineProperty(sw,"register",{configurable:true,value:()=>{window.__qaOfflineStarts++;return Promise.reject(Error("QA offline registration disabled"))}});window.__qaGuardInstalled=true;}}' });
  stage = 'entry';
  const navigation = await cdp('Page.navigate', { url: origin + '/' });
  if (navigation.errorText) throw typedError('QA_SETTINGS_NAVIGATION', 'Navigation failed');
  await until("!!document.querySelector('#onboarding .forge-solid-button')", 'onboarding');
  check(await forbidden(), 'isolated local origin, camera and offline registration guarded');
  if (verified) {
    const digest = await js('(async()=>{const p='+JSON.stringify(verified.entry)+';if(!document.querySelector("script[src="+JSON.stringify(p)+"]"))return null;const r=await fetch(p);if(!r.ok)return null;return [...new Uint8Array(await crypto.subtle.digest("SHA-256",await r.arrayBuffer()))].map(x=>x.toString(16).padStart(2,"0")).join("")})()');
    check(digest===verified.sha256, 'browser entry SHA-256 matches production build');
  }
  stage = 'create';
  await tap('#onboarding .forge-solid-button');
  await until("JSON.parse(localStorage.getItem('bodyforge:pilot:v1')||'{}').game?.created===true", 'created profile saved');
  const saved = await primary();
  check(!requests.some(url => /(?:SettingsFaq|ProgressBackupPanel|OfflineReadinessPanel)(?:-|\.tsx)/.test(url)), 'home does not download settings, backup or offline UI');

  for (const [moduleName, loadingText] of cases) {
    caseName = moduleName;
    if (moduleName !== 'SettingsFaq') await reload();
    stage = 'fault-arm';
    const f = fault = { name: moduleName, pattern: new RegExp('/'+moduleName+'(?:-[A-Za-z0-9_-]+\\.js|\\.tsx)$'),
      held: [], seen: new Set(), network: new Set(), failed: new Set(), rejected: 0, problem: false, response: false };
    await cdp('Fetch.enable', { patterns: [{ urlPattern: origin + '/*' + moduleName + '*', resourceType: 'Script', requestStage: 'Request' }] });
    stage = 'fault-request';
    await tap(settingsTab);
    await waitFor(() => { requireFault(f); return f.held.length > 0; }, moduleName + ' download intercepted');
    check(matchesOptional(f, f.held[0].request.url), 'the intended local optional chunk is held: ' + moduleName);
    stage = 'fault-loading';
    await until('([...document.querySelectorAll("#settings [role=status]")].some(e=>e.textContent.includes('+JSON.stringify(loadingText)+')&&e.getBoundingClientRect().height>0))', 'specific loading feedback '+moduleName);
    check(true, 'specific loading feedback remains visible: '+moduleName);
    stage = 'fault-error';
    await waitFor(async () => {
      await rejectHeld(f);
      return faultAccounted(f) && await js("!!document.querySelector('#settings [role=alert]')||!document.querySelector('.app-shell')");
    }, 'failure rendered');
    stage = 'fault-layout';
    await shot(moduleName + '-failure');
    const failure = await js("({app:!!document.querySelector('.app-shell'),alert:!!document.querySelector('#settings [role=alert]'),cameraStarts:window.__qaCameraStarts})");
    console.log('OPTIONAL_CHUNK_FAILURE', JSON.stringify({ moduleName, ...failure }));
    check(failure.app && failure.alert, moduleName + ' failure stays inside settings and preserves navigation');
    check((await primary()) === saved, 'failed import preserves exact primary save');
    check(failure.cameraStarts === 0 && await forbidden(), 'opening failed settings does not start camera or offline registration');
    const target = await js("(()=>{const e=document.querySelector('[data-action=reload-settings]');const r=e.getBoundingClientRect(),n=document.querySelector('.mobile-nav').getBoundingClientRect();return {width:r.width,height:r.height,top:r.top,bottom:r.bottom,nav:n.top}})()");
    check(target.width >= 44 && target.height >= 44 && target.top >= 0 && target.bottom <= target.nav, 'recovery target is at least 44px and above navigation');
    stage = 'navigate-away';
    await tap('.mobile-nav button:first-child');
    await until("document.querySelector('.app-shell')?.dataset.screen==='dashboard'", 'home survives error');
    stage = 'navigate-return';
    await tap(settingsTab);
    await waitFor(async () => { await rejectHeld(f); return faultAccounted(f) && await js("!!document.querySelector('#settings [role=alert]')"); }, 'failed chunk remains recoverable after navigation');
    stage = 'fault-accounting';
    await cdp('Fetch.disable');
    // Round-trip CDP after disabling and verify no intercepted request escaped.
    await js('true');
    check(faultAccounted(f), 'every intercepted request failed with network proof: ' + moduleName);
    console.log('QA_OPTIONAL_FAULT_PROOF', JSON.stringify({ moduleName, intercepted: f.seen.size, failed: f.failed.size, successful: f.response }));
    fault = null;
    await reload(true);
    stage = 'recovered-settings';
    await tap(settingsTab);
    await until("!!document.querySelector('#progress-backup [data-action=prepare-progress]:not(:disabled)')&&!!document.querySelector('[data-help-topic=offline-readiness]')", 'settings, backup and offline UI recover after actual reload touch');
    check((await primary()) === saved, 'reload recovery preserves profile and credits no reward');
    check(await js("document.querySelectorAll('#settings .bf-faq-item').length>=4"), 'real FAQ renders after recovery');
  }
  caseName = 'none';
  for (const width of [320, 360, 390, 428]) {
    stage = 'viewport-' + width;
    await cdp('Emulation.setDeviceMetricsOverride', { width, height: 844, deviceScaleFactor: 1, mobile: true });
    await js('window.scrollTo(0,0)'); await sleep(180);
    const layout = await js("({width:innerWidth,scroll:document.documentElement.scrollWidth,buttons:[...document.querySelectorAll('.mobile-nav button')].map(e=>{const r=e.getBoundingClientRect();return {w:r.width,h:r.height}})})");
    check(layout.scroll <= width && layout.buttons.length === 6 && layout.buttons.every(r => r.w >= 44 && r.h >= 44), width + 'px settings: no horizontal overflow, six usable touch targets');
    await shot('recovered-' + width);
  }
  stage = 'final';
  check(exceptions.length === 0, 'no uncaught browser exceptions');
  check(!requests.some(url => /vision_bundle|mediapipe_tasks-vision/.test(url)), 'settings never downloads pose runtime');
  check((await primary()) === saved, 'all settings recovery and layout checks leave exact primary bytes intact');
  check(await forbidden(), 'no camera or offline registration in final document');
  complete = true;
} catch (error) {
  console.error('BF_SETTINGS_RECOVERY_DIAGNOSTIC', stage, caseName, settingsFailureCode(error), checks);
  console.error('BODYFORGE_SETTINGS_RECOVERY_FAIL', stage);
  process.exitCode = 12;
} finally {
  if (target && identity) try { await closeOwnedPage(identity, target); }
  catch (error) { console.error('QA_OWNED_PAGE_CLOSE FAIL', String(error.message).slice(0,200)); process.exitCode = 17; }
  socket?.close();
  rejectPending();
  if (chrome) try { await cleanupOwnedChrome(profile, prefix, chrome, identity); }
  catch (error) { console.error('QA_OWNED_CLEANUP FAIL', String(error.message).slice(0,200)); process.exitCode = 17; }
}
if (complete && !process.exitCode) console.log('BODYFORGE_SETTINGS_RECOVERY_PASS', JSON.stringify({ checks, cases: cases.length, widths: [320, 360, 390, 428], origin }));
