// Failure-path E2E. Every scenario uses a throwaway Chrome profile and synthetic
// camera data. Never reads or changes the owner's real browser save or webcam.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { installResiliencePoseFixture } from './resilience-pose-fixture.mjs';
import { connectPilotCdp } from './pilot-cdp.mjs';
import { resilienceLoginReceiptExpression, installResilienceQuotaFault } from './resilience-login-receipt.mjs';
import { requireDevOrigin, waitForOwnedBrowser, newOwnedPage, closeOwnedPage, cleanupOwnedChrome, waitForExpectedNavigation } from './owned-chrome.mjs';

const origin = process.env.BODYFORGE_QA_ORIGIN || 'http://127.0.0.1:5173';
await requireDevOrigin(origin);
const sourceResponse = await fetch(origin + '/src/App.tsx', { redirect: 'error', signal: AbortSignal.timeout(10000) });
if (!sourceResponse.ok) throw Error('App source unavailable');
const source = await sourceResponse.text();
const poseModules = [...new Set([...source.matchAll(/["'](\/node_modules\/\.vite[^/]*\/deps\/@mediapipe_tasks-vision\.js\?v=[a-f0-9]+)["']/g)].map(match => match[1]))];
if (poseModules.length !== 1) throw Error('Expected one optimized MediaPipe module');
const poseModule = poseModules[0];
const moduleResponse = await fetch(origin + poseModule, { redirect: 'error', signal: AbortSignal.timeout(10000) });
if (!moduleResponse.ok || !moduleResponse.headers.get('content-type')?.includes('javascript')) throw Error('MediaPipe module unavailable');
await moduleResponse.arrayBuffer();
const artifactDir = process.env.BODYFORGE_QA_ARTIFACT_DIR
  ? path.resolve(process.env.BODYFORGE_QA_ARTIFACT_DIR) : fs.mkdtempSync(path.join(os.tmpdir(), 'bf-resilience-evidence-'));
if (process.env.BODYFORGE_QA_ARTIFACT_DIR) fs.mkdirSync(artifactDir, { recursive: false });
let browser, target;
const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bf-resilience-'));
const chrome = spawn(process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', [
  '--headless=new', '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader',
  '--no-first-run', '--no-default-browser-check', '--remote-allow-origins=*',
  '--disable-background-networking', '--disable-component-update', '--no-proxy-server',
  '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',
  '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream',
  '--remote-debugging-address=127.0.0.1', '--remote-debugging-port=0', '--user-data-dir=' + profileDir, 'about:blank',
], { stdio: 'ignore' });
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
let socket, request, initScript = null, bootSerial = 0;
const intercepted = new Set();
let blockedRemote = 0, observedExternal = 0, expiredLocal = 0, guardFailed = false;
let assertions = 0;
const zoomOnly = process.argv.includes('--zoom-only');
let holdCameraControls = false, heldCameraRequest = null;
const check = (condition, message) => { if (!condition) throw Error('FAIL ' + message); assertions++; console.log('PASS ' + message); };
function cdp(method, params = {}) {
  if (!request) return Promise.reject(Error('Owned CDP not connected'));
  return request(method, params);
}
async function js(expression) {
  const r = await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result.value;
}
async function until(expression, label, milliseconds = 16000) {
  const end = Date.now() + milliseconds;
  while (Date.now() < end) { if (await js(expression)) return; await sleep(180); }
  throw Error('TIMEOUT ' + label);
}
async function click(selector) {
  check(await js('(()=>{const b=document.querySelector(' + JSON.stringify(selector) + ');if(!b||b.disabled)return false;b.click();return true})()'), 'enabled action: ' + selector);
  await sleep(100);
}
const key = 'bodyforge:pilot:v1', backupKey = key + ':backup';
const fighter = {
  xp: 360, coins: 70, workouts: [],
  game: { created: true, nickname: 'QA ONLY', build: 'solid', muscles: { arms: 1, core: 0, legs: 2, back: 0 }, outfit: 'ember', ownedOutfits: ['base', 'ember'], lastLoginDay: null, lastQuestClaimDay: null, highestClearedFloor: 0, bestGhost: null },
};
async function boot(primary = JSON.stringify(fighter), backup = JSON.stringify({ ...fighter, xp: 240, coins: 35 }), hook = '', blocked = []) {
  const bootId = ++bootSerial;
  // boot() inserts an independent synthetic wallet. Drop its predecessor's
  // revision receipt before replacing the fixture, never on a real reload.
  await js(`(async()=>{
    if(location.origin!==${JSON.stringify(origin)})return;
    await navigator.locks.request(${JSON.stringify(key + ':write')},()=>new Promise((resolve,reject)=>{
      const request=indexedDB.deleteDatabase('bodyforge:legacy-profile-revision:v1');
      request.onsuccess=resolve;
      request.onerror=request.onblocked=()=>reject(Error('Disposable wallet receipt reset failed'));
    }));
  })()`);
  await cdp('Page.navigate', { url: 'about:blank' });
  if (initScript) await cdp('Page.removeScriptToEvaluateOnNewDocument', { identifier: initScript });
  const seed = '(()=>{if(location.origin!==' + JSON.stringify(origin) + ')return;localStorage.clear();window.__bfQaBootId=' + bootId + ';const p=' + JSON.stringify(primary) + ',b=' + JSON.stringify(backup) + ';if(p!==null)localStorage.setItem(' + JSON.stringify(key) + ',p);if(b!==null)localStorage.setItem(' + JSON.stringify(backupKey) + ',b);' + hook + '})()';
  const added = await cdp('Page.addScriptToEvaluateOnNewDocument', { source: seed });
  initScript = added.identifier;
  await cdp('Network.setBlockedURLs', { urls: blocked });
  await cdp('Page.navigate', { url: origin + '/' });
  // Page.navigate resolves before the old renderer is necessarily replaced.
  // A fresh boot token prevents a stale DOM from passing the readiness gate.
  await waitForExpectedNavigation(() => js('location.origin===' + JSON.stringify(origin) +
    ' && window.__bfQaBootId===' + bootId + " && !!document.querySelector('.app-shell,[data-storage-status]')"),
    'fresh app document mounts');
  await sleep(300);
}
async function current() { return JSON.parse(await js('localStorage.getItem(' + JSON.stringify(key) + ')')); }
async function reloadSavedProfile() {
  // boot() seeds fixtures on each new document. Remove that hook to test a real
  // reload of the progress the application just saved, rather than reseeding it.
  if (initScript) {
    await cdp('Page.removeScriptToEvaluateOnNewDocument', { identifier: initScript });
    initScript = null;
  }
  await js('window.__bfQaOldDocument=true');
  await cdp('Page.reload', { ignoreCache: true });
  await waitForExpectedNavigation(() => js('location.origin===' + JSON.stringify(origin) +
    " && !window.__bfQaOldDocument && !!document.querySelector('.app-shell')"),
    'new document reloads durable progress');
  await sleep(300);
}
async function shot(name) {
  const data = await cdp('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  const file = path.join(artifactDir, name);
  fs.writeFileSync(file, Buffer.from(data.data, 'base64'), { flag: 'wx' });
  console.log('SCREENSHOT ' + file);
}
async function prepareFixedPose(mode = 'fixed') {
  const installed = await js('(async()=>{const mp=await import('+JSON.stringify(poseModule)+');('
    + installResiliencePoseFixture.toString()+')(mp,window,'+JSON.stringify(mode)+');return !!window.__bfResiliencePose})()');
  if (!installed) throw Error('Synthetic model fixture not installed');
}
async function assertPoseLifetime(created, closed, label) {
  const state = await js('window.__bfResiliencePose?.()');
  check(state && state.created === created && state.closed === closed && state.resolves === created &&
    state.calls > 0 && state.resolverFailures === 0 && state.afterClose === 0 &&
    state.duplicateClose === 0 && state.invalidCalls === 0, label);
}

async function cameraReady() {
  await click('.mobile-nav button:nth-child(2)');
  await click('#challenge .primary-button');
  await until("!!document.querySelector('.camera-error') || (!!document.querySelector('.live-tag') && !document.querySelector('.loading-overlay'))", 'pose model or explicit failure', 60000);
  if (await js("!!document.querySelector('.camera-error')")) throw Error('Pose initialization failed under isolated network');
  await until("document.querySelector('.pose-hud-angle strong')?.textContent.includes('°')", 'live angle', 5000);
}
try {
  browser = await waitForOwnedBrowser(profileDir, chrome);
  target = await newOwnedPage(browser);
  socket = new WebSocket(target.webSocketDebuggerUrl);
  const transport = await connectPilotCdp(socket, { openTimeoutMs: 3000, commandTimeoutMs: 20000 });
  request = transport.request;
  transport.listeners.set('Network.requestWillBeSent', ({request}) => {
    try {
      const url = new URL(request.url);
      if ((url.protocol === 'http:' || url.protocol === 'https:') && url.origin !== origin) observedExternal++;
    } catch (error) { guardFailed = true; throw error; }
  });
  transport.listeners.set('Fetch.requestPaused', async ({ requestId, request }) => {
    let allow = false;
    try { allow = new URL(request.url).origin === origin; } catch { guardFailed = true; }
    // Focused reproduction only: defer exactly the owned lazy camera module.
    // The full release run never holds a network request on purpose.
    if (allow && holdCameraControls && new URL(request.url).pathname === '/src/components/CameraControls.tsx') {
      if (heldCameraRequest !== null) guardFailed = true;
      else { heldCameraRequest = requestId; return; }
    }
    if (!allow) {
      blockedRemote++;
      const host = new URL(request.url).hostname;
      const kind = host === 'cdn.jsdelivr.net' ? 'pose-runtime' : host === 'storage.googleapis.com' ? 'pose-model' : 'other';
      console.log('QA_RESILIENCE_REMOTE_BLOCKED', kind);
    }
    const task = cdp(allow ? 'Fetch.continueRequest' : 'Fetch.failRequest',
      allow ? { requestId } : { requestId, errorReason: 'BlockedByClient' });
    intercepted.add(task);
    try { await task; }
    catch (error) {
      // Exact protocol rejection is not a transport timeout. Never repeat the
      // continuation, and never treat an external request as an expired local one.
      if (allow && error.code==='QA_CDP_PROTOCOL'&&error.protocolReason==='expired-interception') {
        expiredLocal++;
        return;
      }
      guardFailed = true;
      console.error('QA_RESILIENCE_INTERCEPTION_FAILED', allow ? 'local-continue' : 'external-block');
      throw error; // Terminal transport failure propagates to pending navigation.
    } finally { intercepted.delete(task); }
  });
  await cdp('Runtime.enable'); await cdp('Page.enable'); await cdp('Network.enable');
  await cdp('Network.setCacheDisabled', { cacheDisabled: true });
  await cdp('Network.setBypassServiceWorker', { bypass: true });
  await cdp('Fetch.enable', { patterns: ['http://*','https://*'].map(urlPattern => ({ urlPattern, requestStage: 'Request' })) });
  await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });

  if (!zoomOnly) {
  await boot('{broken original', JSON.stringify(fighter));
  check(await js("document.querySelector('[data-storage-status]')?.dataset.storageStatus==='recovery-required' && !document.querySelector('#onboarding')"), 'damaged save blocks misleading new-fighter onboarding');
  check(await js('localStorage.getItem(' + JSON.stringify(key) + ')==="{broken original"'), 'damaged original untouched on load');
  await shot('bf-audit-recovery.png');
  await click('[data-action=restore-backup]');
  await until("!!document.querySelector('.app-shell')", 'backup restored');
  check((await current()).xp === 360 && (await current()).game.nickname === 'QA ONLY', 'backup restores actual fighter and XP');
  check(await js('localStorage.getItem(' + JSON.stringify(key + ':quarantine:0') + ')==="{broken original"'), 'damaged original quarantined before replacement');

  await boot('{irrecoverable', null);
  await click('[data-action=request-fresh]');
  check(await js('localStorage.getItem(' + JSON.stringify(key) + ')==="{irrecoverable"'), 'fresh start needs explicit second confirmation');
  await click('[data-action=confirm-fresh]');
  await until("!!document.querySelector('#onboarding')", 'explicit fresh start');
  check((await current()).xp === 0, 'fresh start works without automatic data loss');

  await boot(null, null, "const get=Storage.prototype.getItem;Storage.prototype.getItem=function(){throw new DOMException('denied','SecurityError')};window.__restoreStorage=()=>{Storage.prototype.getItem=get};");
  check(await js("document.querySelector('[data-storage-status]')?.dataset.storageStatus==='unavailable'"), 'denied storage shows actionable warning');
  await js('window.__restoreStorage();true');
  await click('[data-action=retry-save]');
  await until("!!document.querySelector('#onboarding')", 'storage permission recovered');

  check(await js('localStorage.getItem(' + JSON.stringify(key) + ')===null && localStorage.getItem(' + JSON.stringify(backupKey) + ')===null'), 'empty startup retry does not create a wallet or backup');

  const originalPrimary = JSON.stringify(fighter), originalBackup = JSON.stringify({...fighter, coins: 35});
  const epochKey = key + ':epoch', epoch = 'a1234567-1234-4123-8123-123456789abc';
  await boot(originalPrimary, originalBackup, 'localStorage.setItem(' + JSON.stringify(epochKey) + ',' + JSON.stringify(epoch) + ');const get=Storage.prototype.getItem;Storage.prototype.getItem=function(){throw new DOMException("denied","SecurityError")};window.__restoreStorage=()=>{Storage.prototype.getItem=get};');
  check(await js("document.querySelector('[data-storage-status]')?.dataset.storageStatus==='unavailable'"), 'unreadable existing profile blocks onboarding');
  await click('[data-action=retry-save]');
  await until("document.querySelector('[data-storage-status]')?.dataset.storageStatus==='unavailable' && !document.querySelector('[data-action=retry-save]')?.disabled", 'still denied retry stays unavailable');
  await js('window.__restoreStorage();true');
  await click('[data-action=retry-save]');
  await until("!!document.querySelector('.app-shell') && !document.querySelector('#onboarding')", 'retry loads existing profile and lineage');
  check(await js('localStorage.getItem(' + JSON.stringify(key) + ')===' + JSON.stringify(originalPrimary) + '&&localStorage.getItem(' + JSON.stringify(backupKey) + ')===' + JSON.stringify(originalBackup) + '&&localStorage.getItem(' + JSON.stringify(epochKey) + ')===' + JSON.stringify(epoch)), 'startup retry preserves exact saved profile, backup and epoch');


  await boot(undefined, undefined, '(' + installResilienceQuotaFault.toString() + ')();');
  const quotaSnapshot = 'JSON.stringify(' + JSON.stringify([key, backupKey, epochKey]) + '.map(k=>localStorage.getItem(k)))';
  const beforeQuota = await js(quotaSnapshot);
  await js('window.__failWrite=true');
  await click('#quests .quest-button');
  await until("document.querySelector('[data-storage-status]')?.dataset.storageStatus==='unavailable' && document.querySelector('[data-action=retry-save]')?.disabled===false", 'quota error surfaced and failed operation settled');
  check(await js('window.__bfQuotaWalletFaults') === 1, 'one actual wallet write reached the injected quota failure');
  check(await js(quotaSnapshot) === beforeQuota, 'failed write preserves exact primary backup and epoch');
  // A generic unavailable screen does not prove a quota failure. The original
  // wallet must still have its exact receipt before retry is authorized.
  await until(resilienceLoginReceiptExpression(70), 'quota failure retains exact unclaimed wallet receipt', 30000);
  check(await js(quotaSnapshot) === beforeQuota, 'verified quota predecessor retains all exact wallet bytes');
  await js('window.__failWrite=false');
  await click('[data-action=retry-save]');
  await until("!!document.querySelector('.app-shell')", 'retry saves pending reward');
  await until(resilienceLoginReceiptExpression(80), 'retry publishes exact login receipt', 30000);
  check((await current()).coins === 80, 'retry saves pending login exactly once');

  await boot();
  await click('#quests .quest-button');
  await until(resilienceLoginReceiptExpression(80),
    'daily login write and exact revision receipt acknowledged before clock change', 30000);
  check(await js("document.querySelector('#quests .quest-button').disabled"), 'daily reward locked after claim');
  await js("(()=>{const Native=Date;const delta=86400000;window.__restoreClock=()=>{window.Date=Native};window.Date=class extends Native {constructor(...args){if(args.length)super(...args);else super(Native.now()+delta)}static now(){return Native.now()+delta}};document.dispatchEvent(new Event('visibilitychange'));return true})()");
  await until("!document.querySelector('#quests .quest-button').disabled", 'daily reward unlocked after midnight');
  await click('#quests .quest-button');
  await until(resilienceLoginReceiptExpression(90), 'second daily reward has exact settled receipt', 30000);
  check((await current()).coins === 90, 'one new daily reward after date change without reload');
  await js("window.__restoreClock();document.dispatchEvent(new Event('visibilitychange'));true");
  await until("document.querySelector('#quests .quest-button').disabled", 'old claimed day remains locked after clock rollback');
  check((await current()).coins === 90, 'A to B to A pays two daily login rewards, not three');
  await reloadSavedProfile();
  check(await js("document.querySelector('#quests .quest-button').disabled && document.querySelector('#quests .quest-button').textContent.includes('ПОЛУЧЕНО')"), 'reload shows the actual already-claimed daily login state');
  await until(resilienceLoginReceiptExpression(90), 'reloaded reward history retains exact receipt', 30000);
  check((await current()).coins === 90, 'daily reward history survives real reload');

  await boot();
  await js(`(async()=>{
    const {addCompletedWorkout,loadProfile}=await import('/src/lib/progression.ts');
    const {claimDailyQuest}=await import('/src/lib/game.ts');
    const a=new Date(),b=new Date(Date.now()+86400000);
    let p=addCompletedWorkout(loadProfile(),65000,a,{sessionId:'quest-A'});
    p=claimDailyQuest(p,a);
    p=addCompletedWorkout(p,65000,b,{sessionId:'quest-B'});
    p=claimDailyQuest(p,b);
    localStorage.setItem(${JSON.stringify(key)},JSON.stringify(p));return true;
  })()`);
  await reloadSavedProfile();
  check(await js("document.querySelector('#quests .quest-card:nth-child(2) button').disabled && document.querySelector('#quests .quest-card:nth-child(2) button').textContent.includes('ГОТОВО')"), 'quest UI preserves claimed status after a later day and reload');
  check((await current()).xp === 710 && (await current()).coins === 180, 'two daily quests preserve exact XP and coin rewards');

  await boot();
  await js(`(async()=>{
    const {addCompletedWorkout,loadProfile}=await import('/src/lib/progression.ts');
    let p=loadProfile();
    for(let i=0;i<65;i++)p=addCompletedWorkout(p,65000,new Date(),{sessionId:'durable-'+i,mode:i===0?'tower':'training'});
    localStorage.setItem(${JSON.stringify(key)},JSON.stringify(p));return true;
  })()`);
  await reloadSavedProfile();
  const mature = await current();
  check(mature.workouts.length === 60 && mature.totals.workouts === 65 && mature.creditedWorkoutIds.length === 65,
    '65 credited workout identities survive reload independently of the last-60 history');
  const replay = await js(`(async()=>{
    const {addCompletedWorkout,loadProfile}=await import('/src/lib/progression.ts');
    const p=loadProfile(),next=addCompletedWorkout(p,1000,new Date(),{sessionId:'durable-0',mode:'tower'});
    return {same:next===p,xp:next.xp,coins:next.coins,floor:next.game.highestClearedFloor,total:next.totals.workouts};
  })()`);
  check(replay.same && replay.xp === mature.xp && replay.coins === mature.coins && replay.floor === 1 && replay.total === 65,
    'old tower replay after history rotation changes neither reward, floor, record nor workout total');
  check(await js('document.documentElement.scrollWidth<=390'), 'mature profile balances and lifetime totals fit a 390px phone');

  await boot(undefined, undefined, "Object.defineProperty(window,'isSecureContext',{value:false});Object.defineProperty(crypto,'randomUUID',{value:undefined});window.__cameraRequests=0;navigator.mediaDevices.getUserMedia=()=>{window.__cameraRequests++;return Promise.reject(new Error('unexpected camera request'))};");
  const beforeInsecure = await js('localStorage.getItem(' + JSON.stringify(key) + ')');
  await click('.mobile-nav button:nth-child(2)');
  await until("document.querySelector('.camera-preflight strong')?.textContent.includes('HTTPS')", 'HTTP camera preflight without randomUUID');
  check(await js("!document.querySelector('#challenge .primary-button') && !document.querySelector('.camera-visible') && window.__cameraRequests===0"), 'HTTP preflight hides start and never requests camera');
  check(await js('localStorage.getItem(' + JSON.stringify(key) + ')===' + JSON.stringify(beforeInsecure)), 'HTTP preflight preserves exact profile');

  await boot();
  const external = JSON.stringify({ ...fighter, xp: 480, coins: 105 });
  await js('(()=>{const k=' + JSON.stringify(key) + ',raw=' + JSON.stringify(external) + ';localStorage.setItem(k,raw);dispatchEvent(new StorageEvent("storage",{key:k,newValue:raw,storageArea:localStorage}));return true})()');
  await until("document.querySelector('[data-storage-status]')?.dataset.storageStatus==='conflict'", 'external save conflict');
  check((await current()).coins === 105, 'stale UI never overwrites simulated other-tab progress');
  await click('[data-action=load-latest]');
  await until("!!document.querySelector('.app-shell')", 'explicit latest-save reload');

  await boot();
  await prepareFixedPose();
  await cameraReady();
  check(await js(`(()=>{
    const video=document.querySelector('#challenge video.camera-visible');
    const track=video?.srcObject?.getVideoTracks()[0];
    const time=video?.currentTime;
    if(track?.readyState!=='live'||video.paused||!Number.isFinite(time))return false;
    window.__track=track;
    window.__frozenVideo=video;
    Object.defineProperty(video,'currentTime',{configurable:true,get:()=>time});
    return Object.hasOwn(video,'currentTime')&&video.currentTime===time;
  })()`), 'freeze the active live video clock without stopping its track');
  try {
    // The watchdog's UI contract is the stalled HUD and live coaching status,
    // not the wording of the independently updated camera-settings message.
    await until("!!document.querySelector('#challenge [data-workout-hud=stalled]') && !!document.querySelector('#challenge [data-guidance=camera-stalled]')", 'frozen camera watchdog', 4000);
  } catch (error) {
    // A semantic deadline permits one bounded read, not a second camera action.
    // Do not probe a failed CDP transport or dump user data.
    if(error?.message==='TIMEOUT frozen camera watchdog') {
      const observed=await js(`(()=>{
        const video=document.querySelector('#challenge video.camera-visible');
        return {live:!!document.querySelector('#challenge .live-tag'),
          sameVideo:!!video&&video===window.__frozenVideo,
          hold:!!video&&Object.hasOwn(video,'currentTime'),
          trackLive:window.__track?.readyState==='live',muted:window.__track?.muted===true,
          visible:!document.hidden,
          stalled:!!document.querySelector('#challenge [data-workout-hud=stalled]'),
          coaching:!!document.querySelector('#challenge [data-guidance=camera-stalled]')};
      })()`).catch(()=>null);
      console.error('QA_RESILIENCE_WATCHDOG_STATE',JSON.stringify(observed));
    }
    throw error;
  }
  check(await js("document.querySelector('.pose-hud-angle strong')?.textContent==='—' && document.querySelector('.counter-number')?.textContent==='0'"), 'frozen frame clears obsolete pose without fake repetitions');
  check(await js("document.querySelector('[data-guidance=camera-stalled]')?.textContent.includes('Это не оценка твоей позы.')"), 'freeze explanation does not blame player framing');
  await shot('bf-audit-frozen-camera.png');
  check(await js("(()=>{const v=document.querySelector('#challenge video.camera-visible');return !!v&&v===window.__frozenVideo&&delete v.currentTime})()"), 'resume the same video clock');
  await until("!document.querySelector('[data-workout-hud=stalled]') && document.querySelector('.pose-hud-angle strong')?.textContent.includes('°')", 'video stream resumes');
  await click('#challenge .secondary-button');
  check(await js("window.__track.readyState==='ended'"), 'cancel actually stops physical stream track');
  check((await current()).xp === 360, 'cancelled attempt pays no workout XP');
  await assertPoseLifetime(1, 1, 'cancel closes the synthetic model exactly once');

  await boot(undefined, undefined, "navigator.mediaDevices.getUserMedia=()=>Promise.reject(new DOMException('denied','NotAllowedError'));");
  await click('.mobile-nav button:nth-child(2)');
  await click('#challenge .primary-button');
  await until("!!document.querySelector('.camera-error')", 'denied camera message');
  check(await js("document.querySelector('.app-shell').dataset.screen==='challenge' && !document.querySelector('.camera-visible')"), 'permission denial remains on camera screen without streaming');
  check((await current()).xp === 360, 'permission denial grants no XP');

  await boot(undefined, undefined, "const real=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);navigator.mediaDevices.getUserMedia=(...args)=>new Promise((resolve,reject)=>{window.__releaseCamera=()=>real(...args).then(s=>{window.__lateStream=s;resolve(s)},reject)});");
  await click('.mobile-nav button:nth-child(2)');
  await click('#challenge .primary-button');
  await until("!!document.querySelector('.loading-overlay') && typeof window.__releaseCamera === 'function'", 'pending camera request reaches media acquisition');
  await click('#challenge .secondary-button');
  await js('window.__releaseCamera();true');
  await until("window.__lateStream?.getTracks().every(t=>t.readyState==='ended')", 'late camera disposed', 8000);
  check(await js("!document.querySelector('.camera-visible')"), 'cancelled permission request cannot resurrect the camera');

  }
  await boot(undefined, undefined, "const get=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);\nwindow.__zoomResolvers=[];\nnavigator.mediaDevices.getUserMedia=async(...args)=>{\n const stream=await get(...args),track=stream.getVideoTracks()[0];\n const settings=track.getSettings.bind(track),caps=track.getCapabilities.bind(track);\n let zoom=1;\n track.getSettings=()=>({...settings(),zoom});\n track.getCapabilities=()=>({...caps(),zoom:{min:1,max:4,step:.1}});\n track.applyConstraints=(c)=>new Promise(resolve=>{window.__zoomResolvers.push(()=>{zoom=c.advanced[0].zoom;resolve()})});\n return stream;\n};");
  // Pose readiness and the independently lazy controls have distinct lifecycles.
  // Never replay a camera start or a slider mutation while waiting for the UI.
  holdCameraControls = zoomOnly;
  try {
    await prepareFixedPose();
    await cameraReady();
    if (zoomOnly) {
      check(heldCameraRequest !== null, 'owned lazy camera module request is genuinely held');
      check(await js("!!document.querySelector('.live-tag') && !document.querySelector('.camera-zoom-control input')"),
        'previous instantaneous zoom assertion would fail despite live camera');
    }
  } finally {
    holdCameraControls = false;
    const requestId = heldCameraRequest;
    heldCameraRequest = null;
    if (requestId !== null) await cdp('Fetch.continueRequest', { requestId });
  }
  const confirmedZoom = `(() => {
    const input = document.querySelector('.camera-zoom-control input');
    const track = document.querySelector('video')?.srcObject?.getVideoTracks()[0];
    const range = track?.getCapabilities()?.zoom;
    return !!input && input.getClientRects().length > 0 && !input.disabled &&
      input.type === 'range' && Number(input.min) === 1 && Number(input.max) === 4 &&
      Number(input.step) === .1 && Number(input.value) === 1 &&
      track?.readyState === 'live' && track.getSettings().zoom === 1 &&
      range?.min === 1 && range.max === 4 && range.step === .1;
  })()`;
  await until(confirmedZoom, 'confirmed live track and mounted zoom control', 16000);
  check(await js(confirmedZoom), 'zoom control reflects the advertised range and observed current setting');
  await js("(()=>{const slider=document.querySelector('.camera-zoom-control input');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(slider,'2');slider.dispatchEvent(new Event('input',{bubbles:true}));slider.dispatchEvent(new Event('change',{bubbles:true}));return true})()");
  await until("window.__zoomResolvers.length===1 && !!document.querySelector('.camera-switch-overlay')", 'zoom change in progress');
  const beforeZoomCalls=await js('window.__poseCalls');
  await sleep(500);
  check(await js('window.__poseCalls')===beforeZoomCalls, 'zoom transition cannot be counted as exercise');
  await click('#challenge .secondary-button');
  await assertPoseLifetime(1, 1, 'cancelled zoom closes the first synthetic model exactly once');
  await cameraReady();
  await until(confirmedZoom, 'replacement track and its own confirmed zoom control');
  await js('window.__zoomResolvers[0]();true');
  await sleep(450);
  check(await js("!!document.querySelector('.live-tag') && !document.querySelector('.camera-error') && !document.querySelector('.camera-switch-overlay')"), 'late zoom result from cancelled attempt cannot mutate the next workout');
  check(await js(confirmedZoom), 'late constraint resolution leaves the replacement track and slider at confirmed 1x');
  check((await current()).xp===360,'cancelled zoom attempt does not pay XP');
  // Browser pagehide is an explicit signal that the current attempt is no longer observed.
  await js("window.__hiddenTrack=document.querySelector('video').srcObject.getVideoTracks()[0];dispatchEvent(new Event('pagehide'));true");
  await until("!!document.querySelector('.camera-error')", 'background event stops workout');
  check(await js("window.__hiddenTrack.readyState==='ended' && !document.querySelector('.camera-visible')"), 'pagehide releases the stream and cannot finish an unseen squat');
  await assertPoseLifetime(2, 2, 'restart and background release both model instances without stale inference');

  if (!zoomOnly) {
  await boot(undefined, undefined, "const get=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);navigator.mediaDevices.getUserMedia=async(...args)=>{const s=await get(...args);window.__modelFailureStream=s;return s}");
  await prepareFixedPose('resolver-failure');
  await click('.mobile-nav button:nth-child(2)');
  await click('#challenge .primary-button');
  await until("!!document.querySelector('.camera-error')", 'model download failure is visible');
  check(await js("window.__modelFailureStream.getTracks().every(t=>t.readyState==='ended') && !document.querySelector('.loading-overlay')"), 'model load failure releases camera instead of leaving loading forever');
  check((await current()).xp===360, 'failed model initialization grants no XP');
  check(await js('(()=>{const s=window.__bfResiliencePose();return s.resolves===1&&s.resolverFailures===1&&s.created===0&&s.closed===0&&s.calls===0&&s.invalidCalls===0})()'), 'resolver rejection never creates or uses a pose model');

  // Real application model loader, with a synthetic SDK that consumes the reader.
  // Never contact the model host or substitute the hash function in this fixture.
  const pinnedModelURL='https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task';
  const modelFetchHook=(pending)=>"const realFetch=window.fetch.bind(window),get=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);window.__modelProbe={requests:0,attempts:0,delivered:0,cancelled:0,pulling:false};navigator.mediaDevices.getUserMedia=async(...args)=>{const s=await get(...args);window.__modelProbeTrack=s.getVideoTracks()[0];return s};window.fetch=(input,init)=>{if(input!=="+JSON.stringify(pinnedModelURL)+")return realFetch(input,init);const p=window.__modelProbe;p.requests++;p.signal=init.signal;return Promise.resolve("+ (pending?"new Response(new ReadableStream({pull(){p.pulling=true},cancel(){p.cancelled++}},{highWaterMark:0}))":"new Response(new Uint8Array(5777746))") +")};";
  const consumingPose=()=>js('(async()=>{const mp=await import('+JSON.stringify(poseModule)+');mp.FilesetResolver.forVisionTasks=async()=>({});mp.PoseLandmarker.createFromOptions=async(_vision,options)=>{const p=window.__modelProbe;p.attempts++;const reader=options.baseOptions.modelAssetBuffer;if(options.baseOptions.modelAssetPath||!reader||typeof reader.read!==\"function\")throw Error(\"Unverified model path\");const result=await reader.read();if(!result.done)p.delivered++;throw Error(\"Unexpected model bytes\")};return true})()');
  await boot(undefined,undefined,modelFetchHook(false));
  await consumingPose();
  await click('.mobile-nav button:nth-child(2)');
  await click('#challenge .primary-button');
  await until("!!document.querySelector('.camera-error')",'corrupt model refuses camera training');
  check(await js("(()=>{const p=window.__modelProbe;return p.requests===1&&p.attempts===1&&p.delivered===0&&window.__modelProbeTrack.readyState==='ended'&&!document.querySelector('.loading-overlay')})()"),'corrupt model never reaches SDK or CPU fallback and releases camera');
  check((await current()).xp===360,'corrupt model grants no reward');

  await boot(undefined,undefined,modelFetchHook(true));
  await consumingPose();
  await click('.mobile-nav button:nth-child(2)');
  await click('#challenge .primary-button');
  await until("window.__modelProbe.pulling && !!document.querySelector('.loading-overlay')",'model stream is pending');
  await click('#challenge .secondary-button');
  await until("window.__modelProbe.signal.aborted && window.__modelProbe.cancelled===1 && window.__modelProbeTrack.readyState==='ended'",'cancel aborts model download and camera');
  check(await js("window.__modelProbe.requests===1 && window.__modelProbe.attempts===1 && window.__modelProbe.delivered===0 && !document.querySelector('.camera-visible')"),'cancelled model cannot resurrect a training attempt');
  check((await current()).xp===360,'cancelled model grants no reward');

  await boot(undefined, undefined, '', ['*/src/components/Avatar3D.tsx*']);
  // The 3D chunk is intentionally on-demand: below-fold avatars never load
  // until scrolled into view. Trigger the import before testing its failure.
  await js("document.querySelector('.avatar-stage').scrollIntoView({block:'center',behavior:'instant'});true");
  await until("!!document.querySelector('[data-3d-status=fallback]')", 'lazy 3D failure fallback', 15000);
  check(await js(`(()=>{
    const buttons=[...document.querySelectorAll('.mobile-nav button')];
    const labels=['ГОРН','КАМЕРА','ГЕРОЙ','БАШНЯ','ОНЛАЙН','Настройки и FAQ'];
    return buttons.length===labels.length && buttons.every((button,index)=>
      button.getClientRects().length>0 &&
      (button.getAttribute('aria-label')||button.textContent.trim()).includes(labels[index]));
  })()`), 'missing 3D module preserves all six visible, labelled navigation actions');
  await sleep(300);
  await shot('bf-audit-3d-fallback.png');
  await cdp('Emulation.setDeviceMetricsOverride', { width: 360, height: 780, deviceScaleFactor: 1, mobile: true });
  check(await js('document.documentElement.scrollWidth<=360'), 'fallback fits 360px phone');
  }
  // Observe all in-flight interceptions before accepting the synthetic run.
  await js('true');
  await Promise.allSettled([...intercepted]);
  console.log('QA_RESILIENCE_NETWORK_COUNTS', JSON.stringify({ blockedRemote, observedExternal, expiredLocal }));
  check(!guardFailed && intercepted.size === 0 && blockedRemote === 0 && observedExternal === 0,
    'all page HTTP requests remained on the owned local origin');
  console.log('QA_RESILIENCE_NETWORK_PROOF', JSON.stringify({ externalRequests: blockedRemote, guardFailed, syntheticPose: true }));
  console.log((zoomOnly ? 'BODYFORGE_RESILIENCE_ZOOM_PASS' : 'BODYFORGE_RESILIENCE_E2E_PASS') + ' assertions=' + assertions);
} catch (error) {
  console.error('BODYFORGE_RESILIENCE_E2E_FAIL', error.stack || error);
  // Do not probe a failed page socket or dump profile bytes after an uncertain command.
  console.error('QA_RESILIENCE_FAILED_ASSERTIONS', assertions);
  process.exitCode = 12;
} finally {
  if (target && browser) try { await closeOwnedPage(browser, target); }
  catch (error) { console.error('QA_OWNED_PAGE_CLOSE FAIL', String(error.message).slice(0,200)); process.exitCode ||= 17; }
  socket?.close();
  // The shared connection rejects all pending commands on close or timeout.
  try { await cleanupOwnedChrome(profileDir, 'bf-resilience-', chrome, browser); }
  catch (error) { console.error('QA_OWNED_CLEANUP FAIL', String(error)); process.exitCode ||= 17; }
}
