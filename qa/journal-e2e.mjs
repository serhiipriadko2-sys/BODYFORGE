// Disposable Chrome only: real renderer crashes at the workout commit boundaries.
// --dedup-only checks damaged reward identity recovery with real IDB and reloads,
// without crashing a renderer or starting a camera.
// --identity-only checks malformed IDs, distinct keys and strict quarantine replay.
// --seeded-crash-only isolates real persistence crash boundaries from camera timing.
// Synthetic camera frames exercise App finish; no owner's profile, camera or Downloads.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createTowerSquatFixture } from './tower-squat-fixture.mjs';
import { navigateJournalDocument, reloadJournalDocument } from './journal-navigation.mjs';
import { journalQueueFailureMarker } from './journal-queue-evidence.mjs';
import { requireDevOrigin, waitForOwnedBrowser, waitForExpectedNavigation, newOwnedPage, closeOwnedPage, cleanupOwnedChrome } from './owned-chrome.mjs';

const origin = process.env.BODYFORGE_QA_ORIGIN || 'http://127.0.0.1:5173';
try { await requireDevOrigin(origin); }
catch (error) { console.error('QA_INFRA_BLOCKED', String(error)); process.exit(14); }
const ownedProfile = fs.mkdtempSync(path.join(os.tmpdir(), 'bf-journal-'));
const chrome = spawn(process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', [
  '--headless=new', '--disable-webgl', // Persistence QA, not avatar rendering.
  '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream',
  '--no-first-run', '--no-default-browser-check', '--remote-allow-origins=*',
  '--remote-debugging-address=127.0.0.1', '--remote-debugging-port=0', '--user-data-dir=' + ownedProfile,
  'about:blank',
], { stdio: 'ignore' });
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const key = 'bodyforge:pilot:v1', prefix = key + ':result:';
const player = { profileId: 'qa-player-journal', xp: 0, coins: 0, workouts: [],
  game: { created: true, nickname: 'JOURNAL QA', build: 'lean', muscles: { arms: 0, core: 0, legs: 0, back: 0 },
    outfit: 'base', ownedOutfits: ['base'], lastLoginDay: null, lastQuestClaimDay: null,
    highestClearedFloor: 0, bestGhost: null } };
const envelope = (sessionId, changes = {}) => ({ schemaVersion: 1, profileId: player.profileId,
  sessionId, mode: 'tower', floor: 1, durationMs: 32000, finishedAt: '2026-10-22T12:00:00.000Z',
  repetitions: 20, ...changes });
const resultKey = (sessionId) => prefix + encodeURIComponent(sessionId);
const clients = new Set(), observations = {};
let browser, observer, page, assertions = 0, crashes = 0, queueInterruption;

function check(condition, label) {
  if (!condition) throw Object.assign(Error('FAIL ' + label),{code:'QA_JOURNAL_ASSERTION'});
  assertions++; console.log('PASS', label);
}
async function waitFor(read, label, timeout = 20000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) { if (await read()) return; await sleep(100); }
  throw Object.assign(Error('TIMEOUT ' + label),{code:'QA_JOURNAL_READINESS_TIMEOUT'});
}
class Client {
  constructor(target) {
    this.target = target; this.socket = new WebSocket(target.webSocketDebuggerUrl);
    this.seq = 0; this.requests = new Map(); this.listeners = new Map(); this.crashed = false;
    this.ready = new Promise((resolve, reject) => {
      this.socket.addEventListener('open', resolve, { once: true });
      this.socket.addEventListener('error', reject, { once: true });
    });
    this.socket.addEventListener('message', (event) => {
      const message = JSON.parse(event.data.toString());
      if (message.method === 'Inspector.targetCrashed') this.crashed = true;
      const request = this.requests.get(message.id);
      if (request) {
        clearTimeout(request.timer); this.requests.delete(message.id);
        message.error ? request.reject(Object.assign(Error(JSON.stringify(message.error)),{code:'QA_CDP_PROTOCOL'})) : request.resolve(message.result);
      }
      for (const listener of this.listeners.get(message.method) || []) listener(message.params);
    });
    clients.add(this);
  }
  on(method, listener) {
    if (!this.listeners.has(method)) this.listeners.set(method, new Set());
    this.listeners.get(method).add(listener);
  }
  async cdp(method, params = {}, timeout = 20000) {
    await this.ready;
    return new Promise((resolve, reject) => {
      const id = ++this.seq;
      const timer = setTimeout(() => { this.requests.delete(id); reject(Object.assign(Error(method + ' timeout'),{code:'QA_CDP_TIMEOUT'})); }, timeout);
      this.requests.set(id, { timer, resolve, reject });
      this.socket.send(JSON.stringify({ id, method, params }));
    });
  }
  async js(expression) {
    const result = await this.cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (result.exceptionDetails) throw Object.assign(Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text),{code:'QA_JOURNAL_EVALUATION'});
    return result.result.value;
  }
  async until(expression, label, timeout) { return waitFor(() => this.js(expression), label, timeout); }
  dispose() {
    for (const request of this.requests.values()) { clearTimeout(request.timer); request.reject(Error('Owned target closed')); }
    this.requests.clear(); this.socket.close(); clients.delete(this);
  }
  async close() {
    await closeOwnedPage(browser, this.target);
    this.dispose();
  }
}
async function newPage(observerOnly = false, init, waitMounted = true) {
  const target = await newOwnedPage(browser);
  const tab = new Client(target);
  await tab.cdp('Runtime.enable'); await tab.cdp('Page.enable');
  await tab.cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await tab.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  if (observerOnly) {
    await tab.cdp('Fetch.enable', { patterns: [{ urlPattern: origin + '/?journal-observer=*', resourceType: 'Document', requestStage: 'Request' }] });
    tab.on('Fetch.requestPaused', ({ requestId }) => {
      void tab.cdp('Fetch.fulfillRequest', { requestId, responseCode: 200,
        responseHeaders: [{ name: 'Content-Type', value: 'text/html; charset=utf-8' }],
        body: Buffer.from('<!doctype html><title>BODYFORGE isolated journal observer</title>').toString('base64'),
      });
    });
  }
  if (init) tab.initScript = (await tab.cdp('Page.addScriptToEvaluateOnNewDocument', { source: init })).identifier;
  await navigateJournalDocument(tab, origin + (observerOnly ? '/?journal-observer=' + target.id : '/'));
  if (!observerOnly && waitMounted) await mounted(tab);
  return tab;
}
async function mounted(tab = page) {
  await tab.until("!!document.querySelector('.app-shell,[data-storage-status]')", 'new app or recovery document');
  await sleep(250);
}
async function reset(entries = [], value = player) {
  if (page) { await page.close(); page = undefined; }
  // Each test phase deliberately reuses the same fixture profileId. Clear the
  // durable IDB store BETWEEN independent phases, otherwise a settled result
  // from the preceding phase correctly replays after localStorage reset and
  // advances the tower to floor 2 before the next phase can begin.
  const erased = await observer.js(`(async()=>{
    const remove=name=>new Promise(resolve=>{
      const request=indexedDB.deleteDatabase(name);
      const timer=setTimeout(()=>resolve(false),5000);
      request.onsuccess=()=>{clearTimeout(timer);resolve(true)};
      request.onerror=request.onblocked=()=>{clearTimeout(timer);resolve(false)};
    });
    const result=await Promise.all(['bodyforge:durable-results:v1','bodyforge:legacy-profile-revision:v1'].map(remove));
    return result.every(Boolean);
  })()`);
  if (!erased) throw Error('Disposable journal or wallet receipt reset failed');
  if (process.argv.includes('--journal-v2')) {
    const prepared=await observer.js(`(async()=>{
      const {readDurableJournal}=await import('/src/lib/durableJournal.ts');
      const {prepareVersionedJournal}=await import('/src/lib/durableJournalV2.ts');
      const legacy=await readDurableJournal();
      if (legacy.status!=='ready' || legacy.entries.length) throw Error('fresh fixture journal is not empty');
      return prepareVersionedJournal();
    })()`);
    check(prepared.status==='prepared' && prepared.versionConfirmed===2,
      'only the reset disposable journal is explicitly prepared as v2');
  }
  await observer.js(`(()=>{localStorage.clear();localStorage.setItem(${JSON.stringify(key)},${JSON.stringify(JSON.stringify(value))});
    for(const [k,v] of ${JSON.stringify(entries)})localStorage.setItem(k,v);return true})()`);
}
async function readProfile() { return JSON.parse(await observer.js('localStorage.getItem(' + JSON.stringify(key) + ')')); }
async function journals() {
  return observer.js(`Object.keys(localStorage).filter(k=>k.startsWith(${JSON.stringify(prefix)})).map(k=>({key:k,raw:localStorage.getItem(k)}))`);
}
async function durableEntries() {
  const result=await observer.js("(async()=>{const {readDurableJournal}=await import('/src/lib/durableJournal.ts');return await readDurableJournal()})()");
  if(result.status!=='ready')throw Error('Durable journal unavailable in observer');
  return result.entries;
}
async function click(selector, tab = page) {
  check(await tab.js('(()=>{const b=document.querySelector(' + JSON.stringify(selector) + ');if(!b||b.disabled)return false;b.click();return true})()'), 'action: ' + selector);
  await sleep(100);
}
async function pressKey(key) {
  const code = key === 'Enter' ? 13 : 9;
  await page.cdp('Input.dispatchKeyEvent', {type:'keyDown',key,code:key,windowsVirtualKeyCode:code,nativeVirtualKeyCode:code,...(key==='Enter'?{text:'\r',unmodifiedText:'\r'}:{})});
  await page.cdp('Input.dispatchKeyEvent', {type:'keyUp',key,code:key,windowsVirtualKeyCode:code,nativeVirtualKeyCode:code});
}
const focused = selector => page.js("document.activeElement?.matches("+JSON.stringify(selector)+")===true");
async function focusAction(selector) {
  check(await page.js('(()=>{const e=document.querySelector('+JSON.stringify(selector)+');if(!e||e.disabled)return false;e.focus();return document.activeElement===e})()'), 'keyboard focus: '+selector);
}
async function exportSession() {
  await page.js(`(()=>{const create=URL.createObjectURL.bind(URL),click=HTMLAnchorElement.prototype.click;URL.createObjectURL=function(blob){window.__exportedBlob=blob;return create(blob)};HTMLAnchorElement.prototype.click=function(){if(this.download==='bodyforge-local-progress.json'){window.__exportRequested=true;return}return click.call(this)};return true})()`);
  await page.js('window.__exportRequested=false;window.__exportedBlob=null');
  await click('[data-action=export-session]');
  await page.until("!!document.querySelector('[data-action=download-session]')",'recovery file prepared');
  check(await page.js('!window.__exportRequested && window.__exportedBlob===null'),
    'preparation does not trigger the download');
  await click('[data-action=download-session]');
  return page.js('(async()=>JSON.parse(await window.__exportedBlob.text()))()');
}
async function reload(tab = page, removeInit = false) {
  if (removeInit && tab.initScript) { await tab.cdp('Page.removeScriptToEvaluateOnNewDocument', { identifier: tab.initScript }); tab.initScript = undefined; }
  const before = await reloadJournalDocument(tab, origin);
  await mounted(tab);
  return before;
}
async function waitAward(sessionId) {
  await waitFor(async () => { const profile = await readProfile(); return profile.creditedWorkoutIds?.includes(sessionId); }, 'durable credited result');
  await waitFor(async () => (await journals()).length === 0, 'journal removed after verified credit');
}
function isOneTower(profile, id) {
  return profile.xp === 185 && profile.coins === 65 && profile.workouts.length === 1 && profile.game.highestClearedFloor === 1
    && profile.workouts[0].id === id && profile.workouts[0].repetitions === 20 && profile.creditedWorkoutIds.filter((x) => x === id).length === 1;
}
async function startTower() {
  await page.cdp('Page.bringToFront');
  await page.until("document.visibilityState==='visible'", 'owned workout page visible');
  await page.js(`(async()=>{
    const source=await(await fetch('/src/App.tsx')).text();
    const marker=source.indexOf('@mediapipe_tasks-vision.js?v=');
    if(marker<0)throw Error('MediaPipe module URL missing');
    const prefix=source.slice(0,marker);
    const start=Math.max(prefix.lastIndexOf(String.fromCharCode(34)),prefix.lastIndexOf(String.fromCharCode(39)))+1;
    const url=source.slice(start).split(String.fromCharCode(34))[0].split(String.fromCharCode(39))[0];
    const mp=await import(url),factory=(${createTowerSquatFixture.toString()});
    window.__poseCalls=0;window.__modelsClosed=0;window.__tracks=[];
    const native=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia=async(...args)=>{const stream=await native(...args);window.__tracks.push(...stream.getTracks());return stream};
    mp.FilesetResolver.forVisionTasks=async()=>({});
    mp.PoseLandmarker.createFromOptions=async()=>{const fixture=factory();window.__towerFixture=fixture;return {close(){window.__modelsClosed++},detectForVideo(video,time){
      window.__poseCalls++;const angle=fixture.sample(time),r=(180-angle)*Math.PI/180;
      const p=Array.from({length:33},()=>({x:.5,y:.5,visibility:0}));
      p[23]={x:.5,y:.30,visibility:.98};p[25]={x:.5,y:.51,visibility:.98};
      p[27]={x:.5+.22*Math.sin(r)/(video.videoWidth/video.videoHeight),y:.51+.22*Math.cos(r),visibility:.98};
      p[11]={x:.46,y:.14,visibility:.98};p[12]={x:.54,y:.14,visibility:.98};return{landmarks:[p]};
    }}};return true;
  })()`);
  await click('.mobile-nav button:nth-child(4)');
  await click('#tower .forge-solid-button');
  await page.until("window.__poseCalls>0 && !!document.querySelector('.live-tag')", 'synthetic camera processes real observations');
}
// Finite independent pose fixture may stop at the twentieth credited rep before
// its final standing dwell completes. Stored result must independently be 20.
function validFixture(timing) {
  return !!timing && timing.failure === null && timing.cycles >= 19 && timing.cycles <= 20 &&
    timing.frames > 0 && timing.maxGapMs <= 850;
}
function assertFixture(timing, label) {
  console.log('QA_FIXTURE_TIMING', label, JSON.stringify(timing));
  check(validFixture(timing), label + ' finite timestamp-paced pose stream without timing failure');
}
async function waitCameraBoundary(expression, label) {
  try {
    await page.until('('+expression+') || !!window.__towerFixture?.diagnostics().failure || !!document.querySelector(".camera-error")', label, 90000);
    const info = await page.js('({fixture:window.__towerFixture?.diagnostics(),reached:!!('+expression+'),error:document.querySelector(".camera-error")?.textContent})');
    if (!info.reached || info.fixture?.failure || info.error) throw Object.assign(Error('Camera boundary not reached: '+JSON.stringify(info)),{code:'QA_JOURNAL_CAMERA_BOUNDARY'});
    return info.fixture;
  } catch (error) {
    const diagnostic = await page.js("({poseCalls:window.__poseCalls,fixture:window.__towerFixture?.diagnostics(),modelsClosed:window.__modelsClosed,cameraError:document.querySelector('.camera-error')?.textContent,counter:document.querySelector('.counter-number')?.textContent,completion:document.querySelector('.completion-stage')?.dataset.resultPersistence,visibility:document.visibilityState})").catch(() => null);
    console.error('QA_CAMERA_BOUNDARY_DIAGNOSTIC', label, JSON.stringify(diagnostic));
    throw error;
  }
}

async function armPause(kind, tab = page) {
  await tab.cdp('Debugger.enable');
  tab.paused = false; tab.on('Debugger.paused', (params) => { tab.paused = true; tab.pauseFrame = params.callFrames[0].callFrameId; });
  await tab.js(`(()=>{const get=Storage.prototype.getItem,remove=Storage.prototype.removeItem;let armed=true;
    Storage.prototype.getItem=function(k){const raw=get.call(this,k);if(armed&&${JSON.stringify(kind)}==='journal'&&k.startsWith(${JSON.stringify(prefix)})&&raw!==null){armed=false;window.__boundary={kind:'journal',key:k,raw,poseCalls:window.__poseCalls,fixture:window.__towerFixture?.diagnostics()};debugger;}return raw};
    Storage.prototype.removeItem=function(k){if(armed&&${JSON.stringify(kind)}==='primary'&&k.startsWith(${JSON.stringify(prefix)})){armed=false;window.__boundary={kind:'primary',key:k,raw:get.call(this,k)};debugger;}return remove.call(this,k)};return true})()`);
}
async function crashPaused(tab = page) {
  check(tab.paused === true, 'writer paused exactly at requested persistence boundary');
  let crashed = false; tab.on('Inspector.targetCrashed', () => { crashed = true; });
  void tab.cdp('Page.crash', {}, 5000).catch(() => {});
  await waitFor(() => crashed, 'real owned renderer crash');
  crashes++; check(crashed, 'Chrome confirms actual renderer crash');
  await tab.close();
  // Chrome may place same-site disposable targets in one renderer process.
  if (observer.crashed) { await observer.close(); observer = await newPage(true); }
  page = await newPage();
}
// Only the disposable observer reads the existing receipt. No store creation
// or wallet writes are permitted during the explicit recovery review.
async function walletReceiptSnapshot() {
  const wallet = await observer.js('(()=>{const k='+JSON.stringify(key)+';return {primary:localStorage.getItem(k),backup:localStorage.getItem(k+":backup"),epoch:localStorage.getItem(k+":epoch")}})()');
  const receipt = await observer.js('(async()=>{const name="bodyforge:legacy-profile-revision:v1";if(!(await indexedDB.databases()).some(x=>x.name===name))throw Error("missing legacy receipt store");const db=await new Promise((resolve,reject)=>{const a=indexedDB.open(name,1);a.onupgradeneeded=()=>a.transaction.abort();a.onerror=a.onblocked=reject;a.onsuccess=()=>resolve(a.result)});try{return await new Promise((resolve,reject)=>{const tx=db.transaction("revision","readonly"),get=tx.objectStore("revision").get("wallet");tx.oncomplete=()=>resolve(get.result);tx.onabort=tx.onerror=reject})}finally{db.close()}})()');
  return {wallet,receipt};
}
const same = (a,b) => JSON.stringify(a)===JSON.stringify(b);
async function recoveryNavigation(selector, ready, label) {
  check(await page.js('(()=>{const e=document.querySelector('+JSON.stringify(selector)+');if(!e||e.disabled)return false;setTimeout(()=>e.click(),100);return true})()'),label);
  await waitForExpectedNavigation(()=>page.js(ready),label+' navigation');
}
async function recoverAcknowledgedCrash(sessionId) {
  const paid=await walletReceiptSnapshot(), pending=await journals(), durable=await durableEntries();
  const digest=createHash('sha256').update(JSON.stringify(paid.wallet)).digest('hex');
  check(/^[a-f0-9]{64}$/.test(paid.receipt)&&paid.receipt!==digest,
    'paused postimage has not yet published its independent receipt');
  if(pending.length!==1||durable.length!==1||durable[0].key!==pending[0].key||durable[0].raw!==pending[0].raw||durable[0].state!=='active')throw Error('Crash fixture must retain one exact active durable result');
  await crashPaused();
  const review='document.querySelector("[data-action=review-legacy-revision]")?.disabled===false';
  const confirm='document.querySelector("[data-revision-state=ready] [data-action=confirm-legacy-revision]")?.disabled===false';
  await page.until(review,'interrupted receipt requires explicit review');
  check(same(await walletReceiptSnapshot(),paid),'restart does not silently rebind wallet or receipt');
  check(same(await journals(),pending)&&same(await durableEntries(),durable),'restart retains exact local and durable result');
  // Hold precisely the lazy recovery module, proving that the visible loading
  // status is meaningful while the network is incomplete.
  await page.cdp('Network.enable'); await page.cdp('Network.setCacheDisabled',{cacheDisabled:true});
  let heldReviewModule;
  await page.cdp('Fetch.enable',{patterns:[{urlPattern:origin+'/src/components/LegacyRevisionRecovery.tsx*',requestStage:'Request'}]});
  page.on('Fetch.requestPaused',({requestId})=>{heldReviewModule=requestId});
  try {
    check(await page.js('(()=>{const e=document.querySelector("[data-action=review-legacy-revision]");if(!e||e.disabled)return false;setTimeout(()=>e.click(),100);return true})()'),'open interrupted wallet review');
    await waitFor(()=>!!heldReviewModule,'lazy recovery module request held');
    await waitForExpectedNavigation(()=>page.js('(()=>{const e=document.querySelector("main[role=status]");return !!e&&(/Проверяем сохранение|\\?{4,}/.test(e.textContent))})()'),'pending recovery fallback');
    check(await page.js('(()=>{const e=document.querySelector("main[role=status]");return e?.dataset.entryRoute==="checking"&&e.textContent.includes("Проверяем сохранение")&&!e.textContent.includes("????")})()'),'lazy recovery fallback has readable Russian status and checking route');
  } finally {
    if(heldReviewModule)await page.cdp('Fetch.continueRequest',{requestId:heldReviewModule});
    await page.cdp('Fetch.disable'); await page.cdp('Network.setCacheDisabled',{cacheDisabled:false});
  }
  await waitForExpectedNavigation(()=>page.js(confirm),'interrupted wallet review navigation');
  observations.recoveryLoading={heldModule:true,readableStatus:true};
  check(await page.js('!!document.querySelector("[data-revision-state=ready] [data-revision-source=primary]")&&Array.from(document.querySelectorAll("[data-revision-source=primary] dd")).map(e=>e.textContent).join("|").includes("185 XP")&&Array.from(document.querySelectorAll("[data-revision-source=primary] dd")).some(e=>e.textContent==="65")'),
    'review shows already credited wallet, not the preimage');
  check(same(await walletReceiptSnapshot(),paid)&&same(await journals(),pending)&&same(await durableEntries(),durable),'review is read only');
  await recoveryNavigation('[data-action=cancel-legacy-revision]',review,'cancel interrupted wallet review');
  check(same(await walletReceiptSnapshot(),paid)&&same(await journals(),pending)&&same(await durableEntries(),durable),'cancel preserves both journals and unconfirmed receipt');
  await recoveryNavigation('[data-action=review-legacy-revision]',confirm,'reopen exact wallet review');
  await recoveryNavigation('[data-action=confirm-legacy-revision]',
    '!!document.querySelector(".app-shell,[data-storage-status]")&&!document.querySelector("[data-entry-route=legacy-reconciliation]")','confirm reviewed wallet explicitly');
  await waitAward(sessionId);
  await waitFor(async()=>{const rows=await durableEntries();return rows.length===durable.length&&durable.every(entry=>rows.some(row=>row.key===entry.key&&row.raw===entry.raw&&row.state==='settled'));},'exact durable journal settled after confirmation');
  check(same(await walletReceiptSnapshot(),{wallet:paid.wallet,receipt:digest})&&isOneTower(await readProfile(),sessionId),
    'confirmation binds exact paid wallet and cleanup cannot duplicate reward');
  await reload();
  check(same(await walletReceiptSnapshot(),{wallet:paid.wallet,receipt:digest})&&(await journals()).length===0&&isOneTower(await readProfile(),sessionId),
    'independent reload retains exact wallet and verified receipt');
  observations.afterPrimary={explicitReview:true,cancelPreserved:true,walletBytesPreserved:true,receiptVerified:true,journalSettled:true,exactReload:true};
}
const primaryQuota = `(()=>{const set=Storage.prototype.setItem;Storage.prototype.setItem=function(k,v){if(k===${JSON.stringify(key)}&&JSON.parse(v).workouts.length>0)throw new DOMException('primary full','QuotaExceededError');return set.call(this,k,v)}})()`;

// Distinct malformed identities and unverified calendar instants must remain original bytes.
// Real localStorage, strict IndexedDB, confirmation, export and restart.
async function identityRecovery() {
  const calendarOriginals = [
    [resultKey('impossible-calendar'), JSON.stringify(envelope('impossible-calendar', { finishedAt: '2026-02-30T12:00:00Z' }))],
    [resultKey('ambiguous-zone'), JSON.stringify(envelope('ambiguous-zone', { finishedAt: '2026-03-02T12:00:00' }))],
  ];
  const originals = [
    ...calendarOriginals,
    [prefix + 'bad-envelope', JSON.stringify(envelope('bad-\uD800'))],
    [prefix + 'key-\uD800', '{broken high'],
    [prefix + 'key-\uDFFF', '{broken low'],
    [prefix + 'key-\uFFFD', '{replacement character'],
  ];
  await reset(originals);
  page = await newPage();
  const expected = new Map(originals);
  const exact = rows => rows.length === expected.size && new Set(rows.map(row => row.key)).size === expected.size &&
    rows.every(row => expected.get(row.key) === row.raw);
  const wallet = () => observer.js('localStorage.getItem(' + JSON.stringify(key) + ')');
  const baseline = JSON.stringify(player);
  await page.until("document.querySelector('[data-storage-status]')?.dataset.storageStatus==='pending-result'", 'malformed identity is recoverable');
  check(exact(await journals()), 'all distinct malformed originals remain in the active journal');
  const active = await durableEntries();
  check(exact(active) && active.every(row => row.state === 'active'), 'strict IndexedDB retains every original exactly');
  check(await wallet() === baseline, 'malformed identifiers and dates never award or rewrite the profile');
  const pendingExport = await exportSession();
  check(exact(pendingExport.pendingResultOriginals), 'recovery export retains every malformed original');
  await click('[data-action=request-quarantine]');
  check(exact(await journals()) && await wallet() === baseline, 'confirmation alone changes neither journal nor wallet');
  await click('[data-action=confirm-quarantine]');
  await page.until("!!document.querySelector('.app-shell') && !!document.querySelector('[data-quarantined-results]')", 'explicit quarantine restores the working profile');
  check((await journals()).length === 0 && await wallet() === baseline, 'confirmed quarantine moves only the unresolved results');
  const held = await durableEntries();
  check(exact(held) && held.every(row => row.state === 'quarantined'), 'all strict quarantine tombstones are verified');
  function exactExport(archive) {
    const rows = archive.quarantinedResults;
    return rows.length === expected.size && new Set(rows.map(row => row.key)).size === expected.size &&
      exact(rows.map(row => { const parsed = JSON.parse(row.raw); return {key:parsed.sourceKey,raw:parsed.raw}; }));
  }
  check(exactExport(await exportSession()), 'quarantine export has distinct keys and original bytes');
  await reload();
  await page.until("!!document.querySelector('.app-shell') && !!document.querySelector('[data-quarantined-results]')", 'quarantine survives reload');
  check(await wallet() === baseline && exactExport(await exportSession()), 'reload preserves wallet and every quarantined original');

  // Simulate loss of the local mirror only; strict tombstones must repair it.
  await page.close(); page = undefined;
  const removed = await observer.js("(()=>{const keys=Object.keys(localStorage).filter(k=>k.startsWith(" +
    JSON.stringify(key + ':result-quarantine:') + "));for(const k of keys)localStorage.removeItem(k);return keys.length})()");
  check(removed === originals.length, 'fixture removed only its local quarantine mirrors');
  page = await newPage();
  await page.until("!!document.querySelector('.app-shell') && !!document.querySelector('[data-quarantined-results]')", 'durable mirror replay');
  check((await journals()).length === 0 && await wallet() === baseline, 'tombstone replay never resurrects active results or rewards');
  check(exactExport(await exportSession()), 'strict IndexedDB repairs missing mirrors without altering original identities');
  observations.identityRecovery = { originals: originals.length, calendarOriginals: calendarOriginals.length,
    distinct: true, walletUnchanged: true, reload: true, mirrorReplay: true };
}

// Isolate real persistence crashes from synthetic camera timing. The fixture
// already represents a completed workout; this is NOT a camera-finish test.
async function seededCrashBoundaries() {
  for (const kind of ['journal', 'primary']) {
    await reset();
    const input = envelope('seeded-crash-' + kind);
    const source = { key: resultKey(input.sessionId), raw: JSON.stringify(input) };
    const baseline = await observer.js('localStorage.getItem(' + JSON.stringify(key) + ')');
    const staged = await observer.js("(async()=>{const m=await import('/src/lib/durableJournal.ts');return m.stageDurableResults([" +
      JSON.stringify(source) + "],localStorage.getItem(" + JSON.stringify(key) + "))})()");
    check(staged.status === 'saved' && staged.entries.length === 1 &&
      staged.entries[0].raw === source.raw && staged.entries[0].state === 'active' &&
      staged.entries[0].baseProfileRaw === baseline, kind + ' exact strict stage acknowledged');
    check((await journals()).length === 0 && (await readProfile()).xp === 0, kind + ' no local reward before replay');
    await observer.js("window.__holding=false;window.__held=new Promise(resolve=>window.__release=resolve);void navigator.locks.request(" +
      JSON.stringify(key + ':write') + ",async()=>{window.__holding=true;await window.__held});true");
    await observer.until('window.__holding===true', 'observer holds replay lock');
    page = await newPage(false, undefined, false);
    await armPause(kind);
    await observer.js('window.__release();true');
    await waitFor(() => page.paused, kind + ' seeded replay boundary', 30000);
    const local = await journals(), before = await readProfile();
    check(local.length === 1 && local[0].key === source.key && local[0].raw === source.raw, kind + ' exact local result still present');
    check(kind === 'journal' ? before.xp === 0 && before.coins === 0 && before.workouts.length === 0 :
      isOneTower(before, input.sessionId), kind + ' expected wallet at interruption');
    const rows = await durableEntries();
    check(rows.length === 1 && rows[0].raw === source.raw && rows[0].state === 'active', kind + ' strict record retained before crash');
    if(kind==='primary')await recoverAcknowledgedCrash(input.sessionId);
    else { await crashPaused(); await waitAward(input.sessionId); }
    await waitFor(async () => (await durableEntries()).some(row => row.key === source.key && row.state === 'settled' && row.raw === source.raw),
      kind + ' strict settled read-back');
    check(isOneTower(await readProfile(), input.sessionId), kind + ' actual crash restores exactly one reward and floor');
    const paid = await observer.js('localStorage.getItem(' + JSON.stringify(key) + ')');
    await reload();
    check(await observer.js('localStorage.getItem(' + JSON.stringify(key) + ')') === paid &&
      (await journals()).length === 0 && isOneTower(await readProfile(), input.sessionId), kind + ' reload preserves exact paid profile');
    observations['seeded-' + kind] = { sessionId: input.sessionId, actualRendererCrash: true, settled: true, exactReload: true };
  }
}

async function stageContracts() {
  for (const terminal of ['settled','quarantined']) {
    await reset();
    const input=envelope('stage-race-'+terminal,{mode:'training',floor:null});
    const observed=await observer.js(`(async()=>{
      const m=await import('/src/lib/durableJournal.ts');
      const source=${JSON.stringify({key:resultKey(input.sessionId),raw:JSON.stringify(input)})};
      const base=localStorage.getItem(${JSON.stringify(key)});
      const native=IDBDatabase.prototype.transaction;
      let armed=true,changed=false;
      // Queue a real second transaction BEFORE the stage's readonly verification.
      IDBDatabase.prototype.transaction=function(...args){
        const tx=native.apply(this,args);
        if(armed&&args[1]==='readwrite'){
          armed=false;
          tx.addEventListener('complete',()=>{
            const update=native.call(this,'results','readwrite',{durability:'strict'});
            const store=update.objectStore('results'),request=store.get(source.key);
            request.onsuccess=()=>store.put({...request.result,state:${JSON.stringify(terminal)}});
            update.oncomplete=()=>{changed=true};
          },{once:true});
        }
        return tx;
      };
      let staged;
      try{staged=await m.stageDurableResults([source],base)}finally{IDBDatabase.prototype.transaction=native}
      const duplicate=await m.stageDurableResults([source],'later revision');
      const conflict=await m.stageDurableResults([{...source,raw:'conflicting bytes'}],base);
      const rows=await m.readDurableJournal();
      const resurrection=${JSON.stringify(terminal)}==='quarantined'?await m.markDurableResults([source],'settled'):null;
      return {staged,duplicate,conflict,changed,rows,resurrection,primaryUnchanged:localStorage.getItem(${JSON.stringify(key)})===base};
    })()`);
    check(observed.changed&&observed.staged.status==='saved'&&observed.staged.entries[0].state===terminal,
      'strict staging acknowledges a concurrent active to '+terminal+' read-back');
    check(observed.duplicate.status==='saved'&&observed.duplicate.entries[0].baseProfileRaw===JSON.stringify(player),
      'same-payload stage preserves original base and terminal '+terminal+' state');
    check(observed.conflict.status==='invalid'&&observed.rows.entries[0].raw===JSON.stringify(input)&&observed.primaryUnchanged,
      'conflicting staged payload never overwrites the result or profile');
    if(terminal==='quarantined')check(observed.resurrection.status==='invalid','quarantined tombstone never returns to settled');
  }
}

async function foregroundReconciliation() {
  await reset();
  const input=envelope('hidden-startup',{mode:'training',floor:null});
  await observer.js(`(async()=>{const m=await import('/src/lib/durableJournal.ts');return m.stageDurableResults([${JSON.stringify({key:resultKey(input.sessionId),raw:JSON.stringify(input)})}],localStorage.getItem(${JSON.stringify(key)}))})()`);
  const visibility="window.__qaHidden=true;Object.defineProperty(document,'hidden',{configurable:true,get:()=>window.__qaHidden});";
  page=await newPage(false,visibility);
  await page.until("document.querySelector('[data-storage-status]')?.dataset.storageStatus==='checking'",'hidden startup defers reward reconciliation');
  check((await readProfile()).xp===0,'hidden startup does not start a new reward write');
  await page.js("window.__qaHidden=false;document.dispatchEvent(new Event('visibilitychange'));true");
  await waitAward(input.sessionId);
  check((await readProfile()).xp===120,'foreground resumes durable startup without a RAM completion');

  await reset();page=await newPage();
  await observer.js(`window.__held=new Promise(resolve=>window.__release=resolve);window.__holding=false;void navigator.locks.request(${JSON.stringify(key+':write')},async()=>{window.__holding=true;await window.__held});true`);
  await observer.until('window.__holding===true','hold lock for ordinary profile mutation');
  await click('#quests .quest-button');
  await page.js(visibility+"document.dispatchEvent(new Event('visibilitychange'));true");
  await observer.js('window.__release();true');
  await waitFor(async()=>(await readProfile()).coins===10,'ordinary profile save settles in the background');
  await page.js("window.__qaHidden=false;document.dispatchEvent(new Event('visibilitychange'));true");
  // Backup controls are lazy-mounted on Settings, not on the Camera/Home screen.
  // A completed save must first unlock navigation, then the real backup action.
  await page.until('document.querySelector(\'.mobile-nav button[aria-label="Настройки и FAQ"]\')?.disabled===false',
    'ordinary profile save unlocks Settings after foreground');
  await click('.mobile-nav button[aria-label="Настройки и FAQ"]');
  await page.until("document.querySelector('#settings [data-action=prepare-progress]')?.disabled===false",
    'ordinary profile save clears its saving flag after foreground');
  check((await readProfile()).coins===10,'foreground never duplicates the ordinary reward');
}

async function interruptedQueuedCompletion(kind) {
  queueInterruption={kind,phase:'prepare'};
  await reset(); page=await newPage(); await startTower();
  queueInterruption.phase='hold';
  const before=await observer.js(`({primary:localStorage.getItem(${JSON.stringify(key)}),backup:localStorage.getItem(${JSON.stringify(key+':backup')})})`);
  await observer.js(`window.__holding=false;window.__held=new Promise(resolve=>window.__release=resolve);void navigator.locks.request(${JSON.stringify(key+':write')},async()=>{window.__holding=true;await window.__held});true`);
  await observer.until('window.__holding===true','second tab holds profile lock before '+kind);
  queueInterruption.phase='stage';
  assertFixture(await waitCameraBoundary("document.querySelector('.completion-stage')?.dataset.resultPersistence==='durable-pending'",'real App strictly staged 20-rep completion before '+kind), 'prelock '+kind);
  queueInterruption.phase='readback';
  const staged=(await durableEntries()).find(e=>e.state==='active');
  check(!!staged,'durable completion exists before '+kind);
  const result=JSON.parse(staged.raw);
  check(result.repetitions===20&&result.profileId===player.profileId&&result.floor===1,kind+' freezes exactly 20 reps and the original identities');
  const current=await observer.js(`({primary:localStorage.getItem(${JSON.stringify(key)}),backup:localStorage.getItem(${JSON.stringify(key+':backup')})})`);
  check(current.primary===before.primary&&current.backup===before.backup&&staged.baseProfileRaw===before.primary,
    kind+' boundary changes neither primary nor backup and retains prepared revision');
  queueInterruption.phase='interrupt';
  let holderSurvived=true;
  if(kind==='reload')await reload();
  else if(kind==='close'){await page.close();page=await newPage()}
  else {
    void page.cdp('Page.crash',{},5000).catch(()=>{});
    await waitFor(()=>page.crashed,'actual pre-lock renderer crash');
    crashes++;check(page.crashed,'actual renderer crash after strict stage and before manual lock release');
    await page.close();
    if(observer.crashed){holderSurvived=false;await observer.close();observer=await newPage(true)}
    page=await newPage();
  }
  queueInterruption.phase='holder';
  if(holderSurvived){
    check((await readProfile()).xp===0,'no reward while second tab still holds lock after '+kind);
    await observer.js('window.__release();true');
  }
  queueInterruption.phase='award';
  await waitAward(result.sessionId);
  check(isOneTower(await readProfile(),result.sessionId),kind+' recovers exactly one original session and original floor reward');
  queueInterruption.phase='verify-reload';
  await reload();await reload();
  check(isOneTower(await readProfile(),result.sessionId),'two more reloads do not duplicate '+kind+' recovery');
  observations['prelock-'+kind]={sessionId:result.sessionId,profileId:result.profileId,floor:result.floor,holderSurvived};
  queueInterruption=undefined;
}

async function queuedCompletion() {
  await reset(); page = await newPage(); await startTower();
  // Session preparation already completed. Block only its eventual finish write.
  await observer.js(`window.__holding=false;window.__held=new Promise(resolve=>window.__release=resolve);void navigator.locks.request(${JSON.stringify(key + ':write')},async()=>{window.__holding=true;await window.__held});true`);
  await observer.until('window.__holding===true', 'observer holds finish-write lock');
  assertFixture(await waitCameraBoundary("!!document.querySelector('.completion-stage')", '20th rep queues its journal write'), 'queued completion');
  check(await page.js("document.querySelector('.completion-stage [role=status]')?.textContent.includes('РЕЗУЛЬТАТ')"),
    'accessible completion status announces the unconfirmed save');
  await waitFor(async()=> (await durableEntries()).some(e=>e.state==='active'), 'strict durable result before profile lock release',5000);
  const staged=(await durableEntries()).find(e=>e.state==='active');
  const queued=JSON.parse(staged.raw);
  await page.until("document.querySelector('.completion-stage')?.dataset.resultPersistence==='durable-pending'", 'UI acknowledges durable result separately from reward');
  check(await page.js("!document.querySelector('.completion-rewards')"),'uncredited completion never shows awarded XP');
  check(queued.profileId===player.profileId&&queued.floor===1&&queued.repetitions===20,'pre-lock record keeps original profile, session and floor');
  check((await readProfile()).xp === 0 && (await journals()).length === 0, 'held profile lock changes no rewards or local reward journal');
  const restart = JSON.stringify('#challenge [data-action="restart-workout"]');
  check(await page.js('document.querySelector(' + restart + ')?.disabled === true'),
    'repeat workout is disabled while the result waits for its award');
  await page.js('document.querySelector(' + restart + ').click()');
  check(await page.js('window.__tracks.length===1 && window.__tracks.every(t=>t.readyState===\'ended\')'),
    'starting another workout cannot launch a second stream while the result waits');
  await click('.mobile-nav button:nth-child(1)');
  check(await page.js("document.querySelector('#quests .quest-button')?.disabled===true"),
    'ordinary reward action explains the pending save instead of silently ignoring a click');
  await observer.js('window.__release();true');
  await waitFor(async () => { const value = await readProfile(); return value.xp !== 0 || value.coins !== 0; }, 'queued completion or competing action settles');
  const completed = await readProfile(), sessionId = queued.sessionId;
  observations.queue = { xp: completed.xp, coins: completed.coins, workouts: completed.workouts.length, sessionId };
  check(isOneTower(completed, sessionId), 'normal UI mutation never cancels the queued journal or credits its own stale snapshot');
  await waitFor(async () => (await journals()).length === 0, 'queued result cleanup');
  await click('.mobile-nav button:nth-child(2)');
  await page.until('document.querySelector(' + restart + ')?.disabled === false',
    'repeat workout becomes available after credit');
  await reload();
  check(isOneTower(await readProfile(), sessionId), 'queued finish survives reload with one stable workout identity and one reward');
}

async function dedupRecovery() {
  await reset();
  const fixture = await observer.js(`(async()=>{
    const p=await import('/src/lib/progression.ts'),j=await import('/src/lib/workoutJournal.ts'),d=await import('/src/lib/durableJournal.ts');
    let profile=${JSON.stringify(player)};
    const finishedAt='2026-10-22T12:00:00.000Z';
    for(let i=0;i<65;i++)profile=p.addCompletedWorkout(profile,65000,new Date(finishedAt),{sessionId:'qa-dedup-session-'+i,mode:'training'});
    const entry=j.resultJournalEntry({schemaVersion:1,profileId:profile.profileId,sessionId:'qa-dedup-session-0',mode:'training',floor:null,durationMs:65000,finishedAt,repetitions:20});
    const original=JSON.stringify({...profile,creditedWorkoutIds:{malformed:true}}),backup=JSON.stringify(profile);
    await navigator.locks.request(${JSON.stringify(key + ':write')},async()=>{
      if((await d.stageDurableResults([entry],localStorage.getItem(${JSON.stringify(key)}))).status!=='saved')throw Error('Real durable staging failed');
      if((await d.markDurableResults([entry],'settled')).status!=='saved')throw Error('Real durable settlement failed');
      localStorage.setItem(${JSON.stringify(key)},original);localStorage.setItem(p.PROFILE_BACKUP_KEY,backup);
    });
    const quarantinedProfile={key:p.STORAGE_KEY+':quarantine:older-fighter',raw:'{legacy profile evidence'};
    localStorage.setItem(quarantinedProfile.key,quarantinedProfile.raw);
    return{profile,original,backup,entry,quarantinedProfile,durable:await d.readDurableJournal()};
  })()`);
  check(fixture.profile.workouts.length === 60 && fixture.profile.totals.workouts === 65,
    'production-generated fixture trims visible history but retains 65 total workouts');
  check(fixture.profile.xp === 7800 && fixture.profile.coins === 2275 &&
    !fixture.profile.workouts.some((w) => w.id === 'qa-dedup-session-0') && fixture.profile.creditedWorkoutIds.includes('qa-dedup-session-0'),
    'old paid session exists only in the reward ledger before deliberate corruption');
  check(fixture.durable.status === 'ready' && fixture.durable.entries.length === 1 &&
    fixture.durable.entries[0].state === 'settled' && fixture.durable.entries[0].raw === fixture.entry.raw,
    'actual strict IndexedDB retains one verified settled result before App boot');
  check((await journals()).length === 0, 'dedup fixture starts without a local pending result');
  page = await newPage();
  const waitRecovery = () => page.until("document.querySelector('[data-storage-status]')?.dataset.storageStatus==='recovery-required' && document.querySelector('[data-recovery-reason]')?.dataset.recoveryReason==='reward-identities'",
    'App reports reward identity recovery without claiming a usable ledger');
  const originalIntact = () => observer.js(`localStorage.getItem(${JSON.stringify(key)})===${JSON.stringify(fixture.original)}&&localStorage.getItem(${JSON.stringify(key + ':backup')})===${JSON.stringify(fixture.backup)}`);
  await waitRecovery();
  check(await originalIntact(), 'App boot preserves exact damaged primary and trusted backup');
  check((await readProfile()).xp === 7800 && (await readProfile()).coins === 2275 && (await readProfile()).totals.workouts === 65,
    'retained settled receipt cannot pay an old workout again after ledger corruption');
  const recoveryText = (await page.js("document.querySelector('.storage-panel').innerText")).replace(/\s/g, '');
  check(recoveryText.includes('7800') && recoveryText.includes('2275') && /XP/i.test(recoveryText),
    'recovery screen exposes readable XP and coin balances');
  check(await page.js("!document.querySelector('[data-action=restore-backup]').disabled"),
    'only the explicitly available trusted backup can be restored');
  await reload(); await waitRecovery();
  check(await originalIntact() && (await journals()).length === 0,
    'real reload leaves both exact stored strings and the reward journal unchanged');
  const exported = await exportSession();
  check(await page.js('window.__exportRequested===true'), 'real export button is exercised without an owner Downloads write');
  check(exported.profileId === player.profileId && exported.xp === 7800 && exported.coins === 2275 &&
    exported.totals.workouts === 65 && exported.creditedWorkoutIds === null,
    'download payload preserves readable progress and an explicit ambiguous-ledger sentinel');
  check(exported.exportFormat==='bodyforge-recovery-evidence' && exported.complete===false,
    'recovery file identifies evidence separately from restorable backups');
  check(exported.profileQuarantineReadStatus === 'ready' &&
    exported.storedProfileQuarantineRaw?.some(row => row.key===fixture.quarantinedProfile.key && row.raw===fixture.quarantinedProfile.raw),
    'recovery download includes exact quarantined profile');
  check(exported.storedProfileRaw === fixture.original && exported.storedBackupRaw === fixture.backup,
    'download payload preserves exact damaged primary and trusted backup bytes');
  check(exported.durableReadStatus === 'ready' && exported.durableResults.length === 1 &&
    exported.durableResults[0].state === 'settled' && exported.durableResults[0].raw === fixture.entry.raw,
    'download payload includes the actual preserved IndexedDB settled receipt');
  check(await originalIntact(), 'reading and exporting recovery data never normalizes or overwrites the stored error');
  await page.js('window.__exportRequested=false;window.__exportedBlob=null');
  await click('[data-action=export-session]');
  await page.until("!!document.querySelector('[data-action=download-session]')",'fresh file prepared before peer update');
  await observer.js("localStorage.setItem('bodyforge:qa:recovery-export-invalidation','1')");
  await page.until("!!document.querySelector('[data-action=export-session]') && !document.querySelector('[data-action=download-session]')",
    'native storage event invalidates the prepared file');
  check(await page.js('!window.__exportRequested && window.__exportedBlob===null'),
    'invalidated recovery data are never downloaded');
  await click('[data-action=restore-backup]');
  await page.until("!!document.querySelector('.app-shell') && !document.querySelector('[data-storage-status]')", 'explicit trusted backup recovery opens the application');
  const restored = await readProfile();
  check(restored.profileId === player.profileId && restored.xp === 7800 && restored.coins === 2275 &&
    restored.totals.workouts === 65 && restored.workouts.length === 60 &&
    restored.creditedWorkoutIds.filter((id) => id === 'qa-dedup-session-0').length === 1,
    'trusted backup recovery restores reward identity without a second payout');
  check(await observer.js(`localStorage.getItem(${JSON.stringify(key + ':quarantine:0')})===${JSON.stringify(fixture.original)}`),
    'explicit recovery preserves the exact damaged primary in local quarantine');
  check((await journals()).length === 0, 'successful recovery leaves no resurrected pending result');
  const restoredRaw = await observer.js('localStorage.getItem(' + JSON.stringify(key) + ')');
  await reload();
  await page.until("!!document.querySelector('.app-shell') && !document.querySelector('[data-storage-status]')", 'recovered progress survives another real reload');
  check(await observer.js('localStorage.getItem(' + JSON.stringify(key) + ')===' + JSON.stringify(restoredRaw)),
    'post-recovery reload keeps the exact acknowledged profile revision and one payout');
  const durableAfter = await observer.js("(async()=>await(await import('/src/lib/durableJournal.ts')).readDurableJournal())()");
  check(durableAfter.status === 'ready' && durableAfter.entries.length === 1 &&
    durableAfter.entries[0].state === 'settled' && durableAfter.entries[0].raw === fixture.entry.raw,
    'settled evidence stays available after recovery and reload');
  check(await page.js("window.__poseCalls===undefined && [...document.querySelectorAll('video')].every(v=>!v.srcObject)"),
    'dedup recovery never starts a camera or synthetic pose sequence');
  observations.dedupRecovery = { fixtureWorkouts: 65, visibleHistory: 60, xp: restored.xp, coins: restored.coins,
    actualIndexedDB: true, actualReloads: 2, explicitBackupRestore: true, cameraInvoked: false };
}

async function hotDedupRecovery() {
  // Empty durable/local result stores exercise load-latest's read-only boot path,
  // independently of the settled-receipt recovery in the preceding phase.
  await reset();
  const fixture = await observer.js(`(async()=>{
    const p=await import('/src/lib/progression.ts'),d=await import('/src/lib/durableJournal.ts');
    const old=p.addCompletedWorkout(${JSON.stringify(player)},32000,new Date('2026-10-22T12:00:00.000Z'),{sessionId:'qa-hot-dedup-0',mode:'training'});
    const latest=p.addCompletedWorkout(old,32000,new Date('2026-10-22T12:01:00.000Z'),{sessionId:'qa-hot-dedup-1',mode:'training'});
    const oldRaw=JSON.stringify(old),latestRaw=JSON.stringify({...latest,creditedWorkoutIds:{malformed:true}});
    localStorage.setItem(${JSON.stringify(key)},oldRaw);localStorage.setItem(p.PROFILE_BACKUP_KEY,oldRaw);
    return{old,latest,oldRaw,latestRaw,durable:await d.readDurableJournal()};
  })()`);
  check(fixture.old.xp === 120 && fixture.old.coins === 35 && fixture.latest.xp === 240 && fixture.latest.coins === 70,
    'hot recovery fixture distinguishes old and latest readable wallet values');
  check(fixture.durable.status === 'ready' && fixture.durable.entries.length === 0 && (await journals()).length === 0,
    'hot recovery starts with genuinely empty IndexedDB and local result journals');
  page = await newPage();
  await page.until("!!document.querySelector('.app-shell') && !document.querySelector('[data-storage-status]')", 'old valid profile opens before another tab changes it');
  await page.js(`window.__hotStorageEvents=0;window.addEventListener('storage',e=>{if(e.key===${JSON.stringify(key)})window.__hotStorageEvents++});true`);
  await observer.js('localStorage.setItem(' + JSON.stringify(key) + ',' + JSON.stringify(fixture.latestRaw) + ');true');
  await page.until("window.__hotStorageEvents>0 && document.querySelector('[data-storage-status]')?.dataset.storageStatus==='conflict'",
    'actual cross-tab storage event places the old profile view in conflict');
  check(await page.js('window.__hotStorageEvents>0'), 'native second-tab event is observed without a synthetic dispatch');
  check(await observer.js('localStorage.getItem(' + JSON.stringify(key) + ')===' + JSON.stringify(fixture.latestRaw)),
    'conflict never rewrites the latest damaged primary with the old valid snapshot');
  await click('[data-action=load-latest]');
  await page.until("!!document.querySelector('[data-storage-status]') && document.querySelector('[data-storage-status]').dataset.storageStatus!=='checking'",
    'explicit latest read settles after checking both empty journals');
  const recoveredView = await page.js(`({status:document.querySelector('[data-storage-status]')?.dataset.storageStatus,
    reason:document.querySelector('[data-recovery-reason]')?.dataset.recoveryReason,
    xp:document.querySelector('[data-recovery-xp]')?.dataset.recoveryXp,
    coins:document.querySelector('[data-recovery-coins]')?.dataset.recoveryCoins})`);
  observations.hotDedupRecovery = { nativeStorageEvent: true, emptyJournals: true, recoveredView };
  check(recoveredView.status === 'recovery-required' && recoveredView.reason === 'reward-identities',
    'load latest acknowledges the damaged revision and enters recovery instead of repeating conflict');
  check(recoveredView.xp === '240' && recoveredView.coins === '70',
    'hot recovery exposes the latest readable wallet rather than the stale in-memory balance');
  const exported = await exportSession();
  check(exported.xp === 240 && exported.coins === 70 && exported.totals.workouts === 2 && exported.creditedWorkoutIds === null,
    'hot recovery export uses the latest readable profile and explicit ambiguity');
  check(exported.storedProfileRaw === fixture.latestRaw && exported.storedBackupRaw === fixture.oldRaw,
    'hot recovery export preserves exact latest primary and prior trusted backup bytes');
  check(exported.durableReadStatus === 'ready' && exported.durableResults.length === 0 && exported.pendingResults.length === 0,
    'hot recovery does not manufacture or stage a completed result');
  check(await observer.js('localStorage.getItem(' + JSON.stringify(key) + ')===' + JSON.stringify(fixture.latestRaw)),
    'accepting a recovery read never claims or performs a profile write');
}

async function pendingReviewRecovery() {
  // If journal itself cannot be written, the actual App keeps an exportable RAM result.
  await reset(); page = await newPage();
  // Keep the storage prefix as protocol data, not part of browser-side code.
  const objectGroup = 'journal-quota-fixture';
  const global = await page.cdp('Runtime.evaluate', { expression: 'window', objectGroup });
  if (global.exceptionDetails || !global.result?.objectId) throw Error('Journal quota fixture window unavailable');
  try {
    const installed = await page.cdp('Runtime.callFunctionOn', {
      objectId: global.result.objectId,
      functionDeclaration: `function(resultPrefix) {
        const set = Storage.prototype.setItem;
        window.__journalFull = true;
        Storage.prototype.setItem = function(k, v) {
          if (window.__journalFull && k.startsWith(resultPrefix)) {
            throw new DOMException('journal full', 'QuotaExceededError');
          }
          return set.call(this, k, v);
        };
        return true;
      }`,
      arguments: [{ value: prefix }],
      returnByValue: true,
    });
    if (installed.exceptionDetails || installed.result?.value !== true) throw Error('Journal quota fixture not installed');
  } finally {
    await page.cdp('Runtime.releaseObjectGroup', { objectGroup });
  }
  await startTower();
  assertFixture(await waitCameraBoundary("document.querySelector('[data-storage-status]')?.dataset.storageStatus==='unavailable'", 'journal quota after 20 reps'), 'journal quota after actual finish');
  check((await readProfile()).xp === 0 && (await journals()).length === 0, 'journal quota awards nothing and claims no durable pending result');
  const exported = await exportSession();
  check(exported.pendingResult?.repetitions === 20 && exported.pendingResult.profileId === player.profileId && exported.pendingResult.floor === 1,
    'journal quota exports the honest RAM-only result with its frozen identities');
  check(exported.xp === 0 && await page.js('window.__exportRequested===true'), 'RAM-only export does not misrepresent credited XP or write owner Downloads');
  const newer = { ...player, coins: 50 };
  await observer.js('localStorage.setItem(' + JSON.stringify(key) + ',' + JSON.stringify(JSON.stringify(newer)) + ');true');
  await page.until("document.querySelector('[data-storage-status]')?.dataset.storageStatus==='conflict'", 'another tab changes primary while result is only in RAM');
  await click('[data-action=load-latest]');
  await page.until("document.querySelector('[data-write-issue]')?.dataset.writeIssue==='stale-revision'&&document.querySelector('[data-action=review-pending-legacy-revision]')?.disabled===false", 'latest profile requires an exact in-document review');
  const retained = await exportSession();
  check(retained.pendingResult?.sessionId === exported.pendingResult.sessionId && retained.coins === 50,
    'loading latest never drops the RAM-only result or overwrites the newer balance');
  const unconfirmed=await walletReceiptSnapshot(), pendingStrict=await durableEntries();
  const documentToken=await page.js('window.__pendingReviewDocument=crypto.randomUUID();window.__pendingReviewDocument');
  const reviewReady='document.querySelector("[data-pending-revision-state=ready] [data-action=confirm-pending-legacy-revision]")?.disabled===false';
  await focusAction('[data-action=review-pending-legacy-revision]'); await pressKey('Enter');
  await page.until(reviewReady,'in-document review available');
  check(await focused('[data-pending-review-heading]'),'opening review puts keyboard focus on its heading');
  check(await page.js('(()=>{const e=document.querySelector("[data-pending-review-heading]"),g=e?.closest("[role=group]"),r=g?.querySelector("[role=status]");return !!e&&g?.getAttribute("aria-labelledby")===e.id&&e.tabIndex===-1&&r?.getAttribute("aria-atomic")==="true"&&r.textContent.includes("Снимок готов")})()'),'review heading labels its group and a persistent live status announces readiness');
  await pressKey('Tab');
  check(await focused('[data-action=confirm-pending-legacy-revision]'),'first Tab from review heading reaches confirmation');
  await pressKey('Tab');
  check(await focused('[data-action=cancel-pending-legacy-revision]'),'second Tab reaches cancellation');
  check(await page.js('document.querySelector("[data-pending-review-coins]")?.dataset.pendingReviewCoins==="50"'),'in-document review shows current wallet balance');
  await pressKey('Enter');
  await page.until("document.querySelector('[data-action=review-pending-legacy-revision]')?.disabled===false",'cancel returns to review trigger');
  check(await focused('[data-action=review-pending-legacy-revision]'),'cancelling restores keyboard focus to the review trigger');
  check(same(await walletReceiptSnapshot(),unconfirmed)&&same(await durableEntries(),pendingStrict),'cancel in-document review changes neither wallet nor durable result');
  await click('[data-action=review-pending-legacy-revision]');await page.until(reviewReady,'review reopened');
  // Change only the backup after review. The primary storage event does not
  // remount the panel; the independently verified digest must still refuse it.
  await observer.js('localStorage.setItem('+JSON.stringify(key+':backup')+','+JSON.stringify(JSON.stringify({...player,coins:49}))+');true');
  const drifted=await walletReceiptSnapshot();
  await focusAction('[data-action=confirm-pending-legacy-revision]'); await pressKey('Enter');
  await page.until('!!document.querySelector("[data-pending-review-refused]")&&'+reviewReady,'stale review refused and requires fresh confirmation');
  check(await focused('[data-pending-review-heading]'),'rejected confirmation keeps keyboard focus in refreshed review');
  check(await page.js('document.querySelector("[data-pending-review-refused]")?.getAttribute("role")==="alert"'),'rejected confirmation has an accessible error announcement');
  check(same(await walletReceiptSnapshot(),drifted)&&same(await durableEntries(),pendingStrict),'changed backup is not silently rebound and result stays exact');
  await click('[data-action=cancel-pending-legacy-revision]');
  await observer.js(unconfirmed.wallet.backup===null?'localStorage.removeItem('+JSON.stringify(key+':backup')+');true':'localStorage.setItem('+JSON.stringify(key+':backup')+','+JSON.stringify(unconfirmed.wallet.backup)+');true');
  check(same(await walletReceiptSnapshot(),unconfirmed),'synthetic observer restores only its injected backup');
  await click('[data-action=review-pending-legacy-revision]');await page.until(reviewReady,'fresh in-document review');
  await click('[data-action=confirm-pending-legacy-revision]');
  await page.until("document.querySelector('[data-storage-status]')?.dataset.storageStatus==='unavailable'&&!document.querySelector('[data-pending-revision-state]')", 'confirmed wallet with journal still blocked');
  const confirmed=await walletReceiptSnapshot(), confirmedDigest=createHash('sha256').update(JSON.stringify(unconfirmed.wallet)).digest('hex');
  check(same(confirmed,{wallet:unconfirmed.wallet,receipt:confirmedDigest})&&same(await durableEntries(),pendingStrict),'confirmation changes only receipt while journal is still unavailable');
  const preserved=await exportSession();
  check(preserved.pendingResult?.sessionId===exported.pendingResult.sessionId&&preserved.coins===50&&await page.js('window.__pendingReviewDocument')===documentToken,'same live document retains exact pending identity and current balance');
  observations.pendingReview={cancelPreserved:true,changedBackupRefused:true,receiptOnly:true,sameDocument:true,pendingIdentityPreserved:true,keyboardReview:true,keyboardCancel:true,refusedFocus:true,liveStatus:true};
  await page.js('window.__journalFull=false;true');
  // An unrelated malformed entry must not keep an already-credited RAM result busy forever.
  await observer.js('localStorage.setItem(' + JSON.stringify(prefix + 'unrelated') + ',"{unrelated");true');
  await click('[data-action=retry-save]');
  await page.until("document.querySelector('[data-storage-status]')?.dataset.storageStatus==='pending-result'", 'mixed batch reports unrelated invalid result');
  check((await readProfile()).xp === 185 && (await readProfile()).coins === 115, 'retry awards own RAM result once onto the fresh balance');
  check((await exportSession()).pendingResult === null, 'confirmed own completion clears RAM independently of unrelated journal failure');
  check((await readProfile()).creditedWorkoutIds.filter(id=>id===exported.pendingResult.sessionId).length===1&&await page.js('window.__pendingReviewDocument')===documentToken,'reviewed result receives one grant in the same live document');
  observations.pendingReview.oneReward=true;
  await click('[data-action=request-quarantine]');
  await click('[data-action=confirm-quarantine]');
  await page.until("!!document.querySelector('.app-shell')", 'explicit quarantine resolves mixed-batch recovery');
  check(await page.js("document.querySelector('#quests .quest-button')?.disabled===false"), 'confirmed result no longer leaves normal actions permanently busy');
  await reload();
  check((await readProfile()).xp === 185 && (await readProfile()).workouts.length === 1, 'RAM recovery plus quarantine survives reload without duplicate XP');
}

try {
  browser = await waitForOwnedBrowser(ownedProfile, chrome);
  observer = await newPage(true);

  if (process.argv.includes('--pending-review-only')) { await pendingReviewRecovery(); }
  else if (process.argv.includes('--seeded-crash-only')) { await seededCrashBoundaries(); }
  else if (process.argv.includes('--identity-only')) { await identityRecovery(); }
  else if (process.argv.includes('--dedup-only')) { await dedupRecovery(); await hotDedupRecovery(); }
  else {
  if (!process.argv.includes('--recovery-only')) {
    await identityRecovery();
    await stageContracts();
    await foregroundReconciliation();
    await queuedCompletion();
    for(const kind of ['reload','close','crash'])await interruptedQueuedCompletion(kind);
  }
  if (!process.argv.includes('--queue-only') && !process.argv.includes('--recovery-only')) {

  // A real App finish reaches journal read-back, then the renderer is killed.
  await reset(); page = await newPage();
  await armPause('journal'); await startTower();
  await waitFor(() => page.paused, '20-rep journal boundary', 90000);
  const first = await journals(), beforeAward = await readProfile();
  const boundary = await page.cdp('Debugger.evaluateOnCallFrame', { callFrameId: page.pauseFrame, expression: 'window.__boundary', returnByValue: true });
  assertFixture(boundary.result.value.fixture, 'journal-before-primary crash');
  check(first.length === 1, 'complete App result is durably journaled before profile reward');
  const firstResult = JSON.parse(first[0].raw);
  check(firstResult.profileId === player.profileId && firstResult.floor === 1 && firstResult.repetitions === 20 && !!firstResult.sessionId,
    'journal freezes profile, session and original floor identity');
  check(beforeAward.xp === 0 && beforeAward.coins === 0 && beforeAward.workouts.length === 0, 'first crash boundary precedes all reward writes');
  await crashPaused(); await waitAward(firstResult.sessionId);
  check(isOneTower(await readProfile(), firstResult.sessionId), 'journal-before-primary crash recovers one workout and one floor bonus');
  await reload();
  check(isOneTower(await readProfile(), firstResult.sessionId) && (await journals()).length === 0, 'second real reload does not duplicate recovered rewards');
  observations.beforePrimary = { sessionId: firstResult.sessionId, repetitions: firstResult.repetitions };

  // A seeded valid result reaches primary read-back, but deletion never runs.
  const second = envelope('qa-journal-after-primary');
  await reset([[resultKey(second.sessionId), JSON.stringify(second)]]);
  // Hold the common lock so App boot cannot reconcile until the fault is armed.
  await observer.js(`window.__holding=false;window.__held=new Promise(resolve=>window.__release=resolve);void navigator.locks.request(${JSON.stringify(key + ':write')},async()=>{window.__holding=true;await window.__held});true`);
  await observer.until('window.__holding===true', 'observer holds shared write lock');
  page = await newPage(false, undefined, false); await armPause('primary');
  await observer.js('window.__release();true');
  await waitFor(() => page.paused, 'primary-before-delete boundary');
  check(isOneTower(await readProfile(), second.sessionId) && (await journals()).length === 1, 'primary is credited and verified while its journal still exists');
  await recoverAcknowledgedCrash(second.sessionId);
  check(isOneTower(await readProfile(), second.sessionId), 'primary-before-delete crash cleans residue without a second reward or next floor');

  // Primary quota persists over a real new document, then recovery credits once.
  const quota = envelope('qa-journal-primary-quota');
  await reset([[resultKey(quota.sessionId), JSON.stringify(quota)]]); page = await newPage(false, primaryQuota);
  await page.until("document.querySelector('[data-storage-status]')?.dataset.storageStatus==='unavailable'", 'primary quota UI');
  check((await readProfile()).xp === 0 && (await journals()).length === 1, 'primary quota leaves durable journal and uncredited profile');
  await reload();
  check((await readProfile()).xp === 0 && (await journals()).length === 1, 'quota-blocked real reload preserves pending result without fake reward');
  await reload(page, true); await waitAward(quota.sessionId);
  check(isOneTower(await readProfile(), quota.sessionId), 'capacity restored after reload credits durable pending result exactly once');

  await pendingReviewRecovery();

  for (const item of [
    { name: 'foreign-profile', profile: { ...player, profileId: 'qa-other-player', xp: 500, coins: 900 }, value: envelope('qa-journal-foreign') },
    { name: 'stale-floor', profile: { ...player, game: { ...player.game, highestClearedFloor: 1 } }, value: envelope('qa-journal-stale') },
    { name: 'invalid-json', profile: player, raw: '{broken journal', sessionId: 'qa-journal-invalid' },
    { name: 'unknown-version', profile: player, value: envelope('qa-journal-future', { schemaVersion: 2 }) },
  ]) {
    const sessionId = item.value?.sessionId || item.sessionId, raw = item.raw || JSON.stringify(item.value);
    await reset([[resultKey(sessionId), raw]], item.profile); page = await newPage();
    await page.until("document.querySelector('[data-storage-status]')?.dataset.storageStatus==='pending-result'", item.name + ' explicit pending recovery');
    check((await observer.js('localStorage.getItem(' + JSON.stringify(key) + ')')) === JSON.stringify(item.profile), item.name + ' never mutates or resets the valid primary');
    check((await journals())[0]?.raw === raw, item.name + ' retains exact unresolved journal for recovery');
    if (item.name === 'foreign-profile' || item.name === 'unknown-version') {
      const archive = await exportSession();
      check(archive.pendingResults?.some((entry) => item.name === 'unknown-version'
        ? entry.raw === raw : entry.profileId === item.value.profileId && entry.sessionId === sessionId && entry.floor === item.value.floor),
      item.name + ' export preserves the unresolved result or unknown original bytes');
    }
    await reload();
    check((await journals())[0]?.raw === raw && (await readProfile()).xp === item.profile.xp, item.name + ' stays preserved through real reload');
  }

  if (!process.argv.includes('--queue-only')) {
    for (const item of [
      { name: 'foreign', profile: { ...player, profileId: 'qa-other-player' }, raw: JSON.stringify(envelope('held-foreign')), id: 'held-foreign' },
      { name: 'stale-floor', profile: { ...player, game: { ...player.game, highestClearedFloor: 1 } }, raw: JSON.stringify(envelope('held-floor')), id: 'held-floor' },
      { name: 'malformed', profile: player, raw: '{original malformed', id: 'held-malformed' },
      { name: 'future', profile: player, raw: JSON.stringify(envelope('held-future', { schemaVersion: 99 })), id: 'held-future' },
    ]) {
      const sourceKey = resultKey(item.id);
      await reset([[sourceKey, item.raw]], item.profile); page = await newPage();
      await page.until("document.querySelector('[data-storage-status]')?.dataset.storageStatus==='pending-result'", item.name + ' unresolved recovery');
      await click('[data-action=request-quarantine]');
      check((await journals()).length === 1, item.name + ' confirmation alone never removes the active original');
      await click('[data-action=confirm-quarantine]');
      await page.until("!!document.querySelector('.app-shell')", item.name + ' explicit quarantine opens current profile');
      check((await journals()).length === 0 && (await readProfile()).xp === item.profile.xp, item.name + ' quarantined result gives no reward and leaves profile intact');
      // The notice has its own lazy boundary; app-shell alone is not readiness.
      await page.until("!!document.querySelector('[data-quarantined-results]')", item.name + ' quarantine notice resolved');
      check(await page.js("!!document.querySelector('[data-quarantined-results]')"), item.name + ' preserved result remains visible in the working application');
      const exported = await exportSession();
      check(exported.quarantinedResults.some((entry) => {
        const saved = JSON.parse(entry.raw); return saved.sourceKey === sourceKey && saved.raw === item.raw;
      }), item.name + ' normal-profile export retains exact original bytes and source key');
      await reload();
      await page.until("!!document.querySelector('[data-quarantined-results]')", item.name + ' quarantine notice after reload');
      check(await page.js("!!document.querySelector('.app-shell') && !!document.querySelector('[data-quarantined-results]')"), item.name + ' quarantine and usable profile survive real reload');
      await page.js(`(async()=>{const {prepareWorkoutSession}=await import('/src/lib/workoutJournal.ts');window.__prepared=await navigator.locks.request(${JSON.stringify(key + ':write')},()=>prepareWorkoutSession(localStorage.getItem(${JSON.stringify(key)}),'training'));return true})()`);
      check(await page.js("window.__prepared.status==='ready'"), item.name + ' new session preparation works without applying quarantined rewards');
    }
    const legacy = { xp: 120, coins: 35, workouts: [{ id: 'legacy-export', repetitions: 20, durationMs: 32000, finishedAt: '2026-10-21T12:00:00.000Z' }] };
    await reset([], legacy); page = await newPage();
    await observer.js('localStorage.setItem(' + JSON.stringify(key) + ',' + JSON.stringify(JSON.stringify({ ...legacy, coins: 40 })) + ');true');
    await page.until("document.querySelector('[data-storage-status]')?.dataset.storageStatus==='conflict'", 'legacy profile conflict');
    check((await exportSession()).xp === 120, 'valid legacy progress without a created fighter remains exportable');
  }
  }
  }

  console.log(process.argv.includes('--pending-review-only') ? 'BODYFORGE_PENDING_REVIEW_PASS' :
    process.argv.includes('--seeded-crash-only') ? 'BODYFORGE_SEEDED_CRASH_PASS' :
    process.argv.includes('--identity-only') ? 'BODYFORGE_JOURNAL_IDENTITY_PASS' :
    process.argv.includes('--dedup-only') ? 'BODYFORGE_DEDUP_RECOVERY_PASS' : 'BODYFORGE_JOURNAL_PASS',
    JSON.stringify({ assertions, crashes, queueOnly: process.argv.includes('--queue-only'), observations }));
} catch (error) {
  const queueFailure=journalQueueFailureMarker(queueInterruption,error,assertions);
  if(queueFailure)console.error(queueFailure);
  console.error('BODYFORGE_JOURNAL_FAIL', error.stack || String(error));
  if (page && !page.paused && !page.crashed) console.log('QA_LAST_CAMERA', JSON.stringify(await page.js('({fixture:window.__towerFixture?.diagnostics(),counter:document.querySelector(".counter-number")?.textContent,visibility:document.visibilityState})').catch(() => null)));
  console.log('READBACK', JSON.stringify({ assertions, crashes, observations }));
  if (observer) console.log('STORAGE', JSON.stringify({ profile: await readProfile().catch(() => null), journals: await journals().catch(() => null) }));
  process.exitCode = 16;
} finally {
  for (const client of clients) client.dispose();
  try { await cleanupOwnedChrome(ownedProfile, 'bf-journal-', chrome, browser); }
  catch (error) { console.error('QA_OWNED_CLEANUP FAIL', String(error)); process.exitCode ||= 17; }
}
