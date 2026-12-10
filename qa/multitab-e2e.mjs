// Real independent Chrome pages, one disposable profile and one local origin.
// --red deliberately exercises the synchronous pre-lock API for RED evidence.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { requireDevOrigin, waitForOwnedBrowser, waitForExpectedNavigation, newOwnedPage, closeOwnedPage, cleanupOwnedChrome } from './owned-chrome.mjs';

import { multitabStatusMarker } from './release-gate-diagnostics.mjs';

const origin = process.env.BODYFORGE_QA_ORIGIN || 'http://127.0.0.1:5173';
try { await requireDevOrigin(origin); }
catch (error) { console.error('QA_INFRA_BLOCKED', String(error)); process.exit(14); }
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'bf-multitab-'));
const chrome = spawn(process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', [
  '--headless=new', '--disable-gpu', '--disable-webgl',
  '--no-first-run', '--no-default-browser-check', '--remote-allow-origins=*',
  '--remote-debugging-address=127.0.0.1', '--remote-debugging-port=0', '--user-data-dir=' + profile,
  'about:blank',
], { stdio: 'ignore' });
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const key = 'bodyforge:pilot:v1', backupKey = key + ':backup';
const legacy = process.argv.includes('--red');
const staleRenderer = !legacy && !process.argv.includes('--native-reader');
const clients = new Set(), observations = {};
let browser, assertions = 0;

function check(condition, label) {
  if (!condition) throw Error('FAIL ' + label);
  assertions++;
  console.log('PASS', label);
}
async function waitFor(read, label, timeout = 15000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) { if (await read()) return; await sleep(50); }
  throw Error('TIMEOUT ' + label);
}
class Client {
  constructor(target) {
    this.target = target;
    this.socket = new WebSocket(target.webSocketDebuggerUrl);
    this.seq = 0; this.requests = new Map(); this.listeners = new Map();
    this.ready = new Promise((resolve, reject) => {
      this.socket.addEventListener('open', resolve, { once: true });
      this.socket.addEventListener('error', reject, { once: true });
    });
    this.socket.addEventListener('message', (event) => {
      const message = JSON.parse(event.data.toString());
      if (this.requests.has(message.id)) {
        this.requests.get(message.id)(message); this.requests.delete(message.id);
      }
      for (const listener of this.listeners.get(message.method) || []) listener(message.params);
    });
    clients.add(this);
  }
  on(method, listener) {
    if (!this.listeners.has(method)) this.listeners.set(method, new Set());
    this.listeners.get(method).add(listener);
    return () => this.listeners.get(method).delete(listener);
  }
  async cdp(method, params = {}) {
    await this.ready;
    return new Promise((resolve, reject) => {
      const id = ++this.seq;
      const timer = setTimeout(() => { this.requests.delete(id); reject(Error(method + ' timeout')); }, 20000);
      this.requests.set(id, (message) => {
        clearTimeout(timer);
        message.error ? reject(Error(JSON.stringify(message.error))) : resolve(message.result);
      });
      this.socket.send(JSON.stringify({ id, method, params }));
    });
  }
  async js(expression) {
    const value = await this.cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (value.exceptionDetails) throw Error(value.exceptionDetails.exception?.description || value.exceptionDetails.text);
    return value.result.value;
  }
  async until(expression, label, timeout) { return waitFor(() => this.js(expression), label, timeout); }
  async close() {
    await closeOwnedPage(browser, this.target);
    this.socket.close(); clients.delete(this);
  }
}

// CDP fulfills only the document, with no application UI. Imports below still
// execute the actual Vite-served product module in each same-origin tab.
async function newTab() {
  const target = await newOwnedPage(browser);
  const tab = new Client(target);
  await tab.cdp('Runtime.enable'); await tab.cdp('Page.enable');
  await tab.cdp('Fetch.enable', { patterns: [{ urlPattern: origin + '/?multitab-qa=*', resourceType: 'Document', requestStage: 'Request' }] });
  tab.on('Fetch.requestPaused', ({ requestId }) => {
    void tab.cdp('Fetch.fulfillRequest', { requestId, responseCode: 200,
      responseHeaders: [{ name: 'Content-Type', value: 'text/html; charset=utf-8' }],
      body: Buffer.from('<!doctype html><title>BODYFORGE disposable two-tab QA</title>').toString('base64'),
    });
  });
  await tab.cdp('Page.navigate', { url: origin + '/?multitab-qa=' + target.id });
  await tab.until('location.origin===' + JSON.stringify(origin), 'same-origin test document');
  await tab.js('(async()=>{window.mod=await import("/src/lib/progression.ts");window.gameMod=await import("/src/lib/game.ts");return true})()');
  if (legacy) {
    await tab.js('window.persist=(profile,options)=>mod.saveProfile(profile,options);true');
  } else {
    await tab.js(`(async()=>{window.lockMod=await import('/src/lib/legacyWriteFence.ts');window.persist=(profile,options)=>lockMod.withLegacyProfileWriteLock(()=>{
    const observed=localStorage.getItem('bodyforge:pilot:v1');
    window.__beforeWrite={actual:observed===null?null:JSON.parse(observed).coins,expected:JSON.parse(options.expectedRaw).coins,equal:observed===options.expectedRaw};
    return mod.saveProfile(profile,{expectedRaw:options.expectedRaw});
  },options).then(result=>result.status==='completed'?result.value:result.reason==='stale-revision'?{status:'conflict'}:result);return true})()`);
  }
  return tab;
}
async function seed(tab) {
  await tab.js(`(async()=>{
    const {LEGACY_PROFILE_REVISION_DB}=await import('/src/lib/legacyProfileRevision.ts');
    await new Promise((resolve,reject)=>{
      const request=indexedDB.deleteDatabase(LEGACY_PROFILE_REVISION_DB);
      request.onsuccess=resolve; request.onerror=request.onblocked=reject;
    });
    window.base=mod.parseProfile({xp:0,coins:100,workouts:[],game:{...gameMod.freshGame(),created:true,nickname:'TWO TAB QA'}});
    localStorage.clear();window.raw=JSON.stringify(base);localStorage.setItem(${JSON.stringify(key)},raw);
    localStorage.setItem(${JSON.stringify(backupKey)},JSON.stringify({...base,coins:80}));return true;
  })()`);
}
async function prepare(tab, coins) {
  await tab.js(`(()=>{window.raw=localStorage.getItem(${JSON.stringify(key)});window.next={...mod.parseProfile(JSON.parse(raw)),coins:${coins}};window.result=null;window.started=false;return true})()`);
}
async function startSave(tab) {
  await tab.js('(()=>{window.started=true;Promise.resolve(persist(next,{expectedRaw:raw})).then(value=>{window.result=value},error=>{window.result={thrown:String(error)}});return true})()');
}
async function storage(tab) {
  return tab.js(`({primary:localStorage.getItem(${JSON.stringify(key)}),backup:localStorage.getItem(${JSON.stringify(backupKey)})})`);
}
async function actualApp(tab, reload = false) {
  await tab.cdp('Fetch.disable');
  await tab.cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await tab.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  let loaded = false;
  const remove = tab.on('Page.loadEventFired', () => { loaded = true; });
  try {
    if (reload) await tab.cdp('Page.reload', { ignoreCache: true });
    else await tab.cdp('Page.navigate', { url: origin + '/' });
    await waitFor(async () => loaded, 'fresh application document loaded');
  } finally { remove(); }
  await tab.cdp('Page.bringToFront');
  await tab.until('!!document.querySelector(".app-shell")', 'actual application hook mounted');
  await tab.js('(async()=>{window.mod=await import("/src/lib/progression.ts");window.gameMod=await import("/src/lib/game.ts");return true})()');
  await sleep(200);
}
async function hold(tab, lockName, operation = '') {
  await tab.js(`(()=>{window.holding=false;navigator.locks.request(${JSON.stringify(lockName)},async()=>{
    window.holding=true;${operation}await new Promise(resolve=>window.release=resolve);
  });return true})()`);
  await tab.until('holding', 'actual browser lock held for UI scheduling');
}

try {
  browser = await waitForOwnedBrowser(profile, chrome);
  let a = await newTab(), b = await newTab();
  check(a.target.id !== b.target.id, 'independent page targets share one disposable Chrome profile');
  check(await a.js('!!navigator.locks?.request') && await b.js('!!navigator.locks?.request'), 'Web Locks available in both actual loopback tabs');
  check(await b.js('typeof mod.saveProfile==="function"'), 'actual product persistence API loaded in the second tab');
  await seed(a); await prepare(a, 110); await prepare(b, 900);
  const initial = await storage(b);
  check(await a.js('raw') === await b.js('raw'), 'both writers start with the same actual localStorage revision');

  // Hold an actual exclusive Web Lock before saving A; B queues with its
  // original expectedRaw. This is deterministic and does not inject a debugger
  // pause in the middle of Storage.setItem across two Chrome execution contexts.
  const explicitLock = key + ':write';
   await a.js(`(()=>{window.holding=false;
     const write=async()=>{
    window.holding=true;await new Promise(resolve=>window.release=resolve);
     return mod.saveProfile(next,{expectedRaw:raw});
   };
   const run=${legacy}?navigator.locks.request(${JSON.stringify(explicitLock)},write):
     lockMod.withLegacyProfileWriteLock(write).then(result=>result.status==='completed'?result.value:result);
   run.then(result=>window.result=result);return true})()`);
  await a.until('holding', 'first writer holds exclusive product Web Lock');
  if (staleRenderer) {
    await b.js(`(() => {
      const read = Storage.prototype.getItem, write = Storage.prototype.setItem;
      const snapshot = new Map([[${JSON.stringify(key)}, raw], [${JSON.stringify(backupKey)}, read.call(localStorage, ${JSON.stringify(backupKey)})]]);
      window.staleWallet = {reads: 0, writes: 0};
      Storage.prototype.getItem = function(name) {
        if (this === localStorage && snapshot.has(name)) {
          staleWallet.reads++;
          return snapshot.get(name);
        }
        return read.call(this, name);
      };
      Storage.prototype.setItem = function(name, value) {
        if (this === localStorage && snapshot.has(name)) staleWallet.writes++;
        return write.call(this, name, value);
      };
      window.restoreWalletReader = () => {
        Storage.prototype.getItem = read;
        Storage.prototype.setItem = write;
      };
      return true;
    })()`);
  }
  await startSave(b);
  await sleep(200);
  const bBeforeRelease = await b.js('({started,result})');
  const lockSnapshot = await b.js('(async()=>await navigator.locks.query())()');
  await a.js('release();true');
  await a.until('result!==null', 'first writer result');
  await b.until('result!==null', 'second writer result');
  let staleWallet;
  if (staleRenderer) {
    const fault = await b.js('(() => { restoreWalletReader(); return staleWallet; })()');
    check(fault.reads > 0 && fault.writes === 0, 'stale renderer cannot modify either wallet key');
    staleWallet = fault;
  }
  const afterRace = await storage(a);
  const resultA = await a.js('result'), resultB = await b.js('result');
  observations.criticalSection = { bBeforeRelease, lockSnapshot, resultA, resultB, staleWallet,
    finalCoins: JSON.parse(afterRace.primary).coins, backupCoins: JSON.parse(afterRace.backup).coins };
  console.log('READBACK criticalSection', JSON.stringify(observations.criticalSection));
  console.log('PREFLIGHT_SEEN_BY_B', JSON.stringify(await b.js('window.__beforeWrite')));
  check(bBeforeRelease.started && bBeforeRelease.result === null, 'second tab waits while the first holds the write lock');
  check(lockSnapshot.held.length === 1 && lockSnapshot.pending.length === 1, 'browser observes one held exclusive lock and one queued request');
  if(resultA?.status!=='saved'||resultB?.status!=='conflict')console.log(multitabStatusMarker(resultA,resultB));
  check(resultA.status === 'saved' && resultB.status === 'conflict', 'first save succeeds and the queued stale writer conflicts');
  check(JSON.parse(afterRace.primary).coins === 110 && afterRace.backup === initial.primary, 'stale queued save changes neither primary nor validated backup');
  const lockName = lockSnapshot.held[0].name;
  await b.until('localStorage.getItem(' + JSON.stringify(key) + ')===' + JSON.stringify(resultA.revision), 'other tab observes the acknowledged winning revision');
  check(await b.js('localStorage.getItem(' + JSON.stringify(key) + ')') === resultA.revision, 'other tab reads exactly the acknowledged winning revision');

  await prepare(a, 120);
  await a.js(`(() => {
    const put = IDBObjectStore.prototype.put, write = Storage.prototype.setItem;
    window.revisionPutAttempts = 0;
    window.walletWrites = [];
    Storage.prototype.setItem = function (key) {
      if (key === 'bodyforge:pilot:v1' || key === 'bodyforge:pilot:v1:backup') walletWrites.push(key);
      return Reflect.apply(write, this, arguments);
    };
    IDBObjectStore.prototype.put = function () {
      if (this.transaction.db.name === 'bodyforge:legacy-profile-revision:v1' &&
          this.name === 'revision' && ++revisionPutAttempts === 1) {
        throw new DOMException('Synthetic journal write failure', 'QuotaExceededError');
      }
      return Reflect.apply(put, this, arguments);
    };
    window.restoreRevisionFault = () => {
      Storage.prototype.setItem = write;
      IDBObjectStore.prototype.put = put;
    };
    return true;
  })()`);
  await startSave(a);
  await a.until('result!==null', 'wallet publication fault returned');
  const savedAfterFault = await storage(a);
  const publication = await a.js('(()=>{restoreRevisionFault();return {revisionPutAttempts,walletWrites}})()');
  check((await a.js('result')).status === 'saved' && publication.revisionPutAttempts === 2 &&
    JSON.parse(savedAfterFault.primary).coins === 120 && savedAfterFault.backup === afterRace.primary &&
    JSON.stringify(publication.walletWrites) === JSON.stringify([backupKey,key]),
    'a transient receipt failure retries only the receipt, never the wallet');
  observations.publication = { retriedOnce: true, exactWalletWrites: true };

  // An abort signal cancels an actual queued lock request before any storage IO.
  // Preserve the acknowledged receipt and wallet across these lifecycle tests.
  // Resetting IndexedDB in a live, already-witnessing document is a storage-loss
  // fault, not a clean fixture: the product must refuse to rebootstrap it.
  await b.until('localStorage.getItem(' + JSON.stringify(key) + ')===' + JSON.stringify(savedAfterFault.primary),
    'peer observes the acknowledged publication before lifecycle tests');
  check(JSON.stringify(await storage(b)) === JSON.stringify(savedAfterFault), 'lifecycle starts from the acknowledged wallet and backup');
  await prepare(b, 700);
  await a.js(`(()=>{window.holding=false;window.holder=navigator.locks.request(${JSON.stringify(lockName)},async()=>{window.holding=true;await new Promise(resolve=>window.release=resolve)});return true})()`);
  await a.until('holding', 'explicit disposable lock holder');
  await b.js('(()=>{window.controller=new AbortController();window.result=null;persist(next,{expectedRaw:raw,signal:controller.signal}).then(value=>window.result=value,error=>window.result={thrown:String(error)});return true})()');
  await b.until('(async()=> (await navigator.locks.query()).pending.length===1)()', 'actual queued save before abort');
  const beforeAbort = await storage(b);
  await b.js('controller.abort();true');
  await b.until('result!==null', 'aborted save acknowledges cancellation');
  const abortResult = await b.js('result');
  check(abortResult.status === 'cancelled', 'aborted queued product save reports cancelled');
  check(JSON.stringify(await storage(b)) === JSON.stringify(beforeAbort), 'aborted save leaves primary and backup byte-identical');
  await a.js('release();true');
  await b.until('(async()=> (await navigator.locks.query()).held.length===0)()', 'holder release after abort');

  // Cancellation after a real grant does not prove a started operation failed harmlessly.
  const ownedFailure = await b.js('(async()=>{const {withProfileWriteLock,PROFILE_WRITE_LOCK}=await import("/src/lib/profileLock.ts");const controller=new AbortController();let calls=0;const result=await withProfileWriteLock(async()=>{calls++;controller.abort();await Promise.resolve();throw Error("synthetic owned write failure")},{signal:controller.signal});const locks=await navigator.locks.query();return {result,calls,released:!locks.held.some(lock=>lock.name===PROFILE_WRITE_LOCK)&&!locks.pending.some(lock=>lock.name===PROFILE_WRITE_LOCK)}})()');
  check(ownedFailure.result.status === 'unavailable' && ownedFailure.result.reason === 'failed' &&
    ownedFailure.calls === 1 && ownedFailure.released, 'real granted lock preserves failure classification without replay');
  check(JSON.stringify(await storage(b)) === JSON.stringify(beforeAbort), 'synthetic owned failure leaves wallet and backup byte-identical');
  observations.ownedWriteFailure = { failed: true, noReplay: true, released: true, walletUnchanged: true };

  // Closing a holder must release its real Web Lock and let a live peer save.
  await prepare(b, 600);
  const beforeHolderClose = await storage(b);
  await a.js(`(()=>{window.holding=false;navigator.locks.request(${JSON.stringify(lockName)},async()=>{window.holding=true;await new Promise(()=>{})});return true})()`);
  await a.until('holding', 'holder before page close');
  await startSave(b);
  await b.until('(async()=> (await navigator.locks.query()).pending.length===1)()', 'queued peer before holder close');
  await a.close();
  await b.until('result!==null', 'peer proceeds after holder tab closes');
  const holderCloseResult = await b.js('result');
  const holderCloseWallet = await storage(b);
  if (holderCloseResult.status !== 'saved') console.log('BF_HOLDER_CLOSE_DIAGNOSTIC', JSON.stringify({
    status: holderCloseResult.status, reason: holderCloseResult.reason,
    primaryUnchanged: holderCloseWallet.primary === beforeHolderClose.primary,
    backupUnchanged: holderCloseWallet.backup === beforeHolderClose.backup,
    revisionStorePresent: await b.js('(async()=> (await indexedDB.databases()).some(db=>db.name==="bodyforge:legacy-profile-revision:v1"))()'),
  }));
  check(holderCloseResult.status === 'saved' && JSON.parse(holderCloseWallet.primary).coins === 600 &&
    holderCloseWallet.backup === beforeHolderClose.primary, 'closing the holder releases its lock and the queued live peer saves');
  check(await b.js('(async()=>{const s=await navigator.locks.query();return !s.held.length&&!s.pending.length})()'), 'no abandoned browser locks remain after holder close');

  // A direct module caller owns its lifecycle signal: Chrome may keep the old
  // document in BFCache rather than destroy it. Actual-hook tests below verify
  // that the production pagehide handler supplies that cancellation itself.
  a = await newTab();
  await a.until('localStorage.getItem(' + JSON.stringify(key) + ')===' + JSON.stringify(holderCloseWallet.primary),
    'new holder observes the acknowledged peer save');
  await prepare(b, 300);
  await a.js(`(()=>{window.holding=false;navigator.locks.request(${JSON.stringify(lockName)},async()=>{window.holding=true;await new Promise(resolve=>window.release=resolve)});return true})()`);
  await a.until('holding', 'holder before queued page navigation');
  await b.js('(()=>{const controller=new AbortController();window.addEventListener("pagehide",()=>controller.abort(),{once:true});persist(next,{expectedRaw:raw,signal:controller.signal}).then(value=>window.result=value);return true})()');
  await b.until('(async()=> (await navigator.locks.query()).pending.length===1)()', 'queued page before navigation');
  const beforeNavigation = await storage(a);
  await b.cdp('Page.navigate', { url: 'about:blank' });
  await a.until('(async()=> (await navigator.locks.query()).pending.length===0)()', 'caller pagehide signal cancels the queued request');
  await a.js('release();true');
  await a.until('(async()=> (await navigator.locks.query()).held.length===0)()', 'holder released after navigation');
  check(JSON.stringify(await storage(a)) === JSON.stringify(beforeNavigation), 'pagehide-cancelled direct caller never writes its obsolete primary or backup');

  // Missing lock support cannot silently enable an unprotected write fallback.
  b = await newTab(); await prepare(b, 400);
  const beforeUnsupported = await storage(b);
  await b.js('Object.defineProperty(navigator,"locks",{value:undefined,configurable:true});true');
  await startSave(b); await b.until('result!==null', 'missing lock result');
  check((await b.js('result')).status === 'unavailable', 'missing Web Locks reports unavailable');
  check(JSON.stringify(await storage(b)) === JSON.stringify(beforeUnsupported), 'missing Web Locks makes zero primary or backup writes');
  observations.lifecycle = { abortResult, navigationPreserved: true, unsupportedPreserved: true };

  // Real app hooks and real storage events, with no synthetic StorageEvent.
  await b.close(); b = await newTab();
  await seed(a);
  for (const tab of [a, b]) await actualApp(tab);
  check(await a.js('localStorage.getItem(' + JSON.stringify(key) + ')') === await b.js('localStorage.getItem(' + JSON.stringify(key) + ')'), 'actual app tabs agree on their starting disk save');
  await a.js('document.querySelector("#quests .quest-button").click();true');
  await a.until('JSON.parse(localStorage.getItem(' + JSON.stringify(key) + ')).coins===110', 'first tab login reward durable');
  await b.until('document.querySelector("[data-storage-status]")?.dataset.storageStatus==="conflict"', 'real cross-tab storage event blocks stale app');
  const afterLogin = await storage(a);
  check(JSON.parse(afterLogin.primary).coins === 110, 'login from the first real UI tab pays exactly once');
  check(await b.js('!!document.querySelector("[data-action=load-latest]")'), 'stale real UI offers an explicit latest-save action');
  await b.js('document.querySelector("[data-action=load-latest]").click();true');
  await b.until('!!document.querySelector(".app-shell")&&!document.querySelector("[data-storage-status]")', 'second app loads latest revision');
  await b.js('document.querySelector("#quests .quest-button").click();true');
  await sleep(250);
  check(JSON.stringify(await storage(b)) === JSON.stringify(afterLogin), 'loading latest then revisiting the login claim does not duplicate or rewrite its reward');

  // The actual hook must cancel a queued mutation when the user chooses latest.
  // Tab A writes only inside its acquired lock, then keeps holding it so B has
  // time to inspect the real event and explicitly discard its obsolete profile.
  await seed(a); for (const tab of [a, b]) await actualApp(tab);
  await hold(a, lockName, `await new Promise(resolve=>window.writeNow=resolve);
    window.heldResult=mod.saveProfile({...mod.parseProfile(JSON.parse(localStorage.getItem(${JSON.stringify(key)}))),coins:900},{expectedRaw:localStorage.getItem(${JSON.stringify(key)})});`);
  await b.js('document.querySelector("#quests .quest-button").click();true');
  await a.until('(async()=> (await navigator.locks.query()).pending.length===1)()', 'actual hook queues its login write');
  await a.js('writeNow();true');
  await a.until('heldResult?.status==="saved"', 'holder publishes its actual competing save');
  await b.until('document.querySelector("[data-storage-status]")?.dataset.storageStatus==="conflict"', 'queued hook detects the real competing write');
  const beforeLatest = await storage(a);
  await b.js('document.querySelector("[data-action=load-latest]").click();true');
  await b.until('!!document.querySelector(".app-shell")&&!document.querySelector("[data-storage-status]")', 'explicit latest replaces pending in-memory state');
  await a.until('(async()=> (await navigator.locks.query()).pending.length===0)()', 'explicit latest cancels the obsolete queued hook write');
  await a.js('release();true');
  await a.until('(async()=> (await navigator.locks.query()).held.length===0)()', 'holder exits after explicit latest');
  check(JSON.stringify(await storage(a)) === JSON.stringify(beforeLatest) && JSON.parse(beforeLatest.primary).coins === 900,
    'actual hook reload action prevents its queued stale login from changing primary or backup');

  // A real page reload destroys the queued operation; mounting the unchanged
  // profile must not enqueue an automatic stale replacement or pay the reward.
  await seed(a); for (const tab of [a, b]) await actualApp(tab);
  await hold(a, lockName);
  await b.js('document.querySelector("#quests .quest-button").click();true');
  await a.until('(async()=> (await navigator.locks.query()).pending.length===1)()', 'hook write queued before real page reload');
  const beforeReload = await storage(a);
  await actualApp(b, true);
  await a.until('(async()=> (await navigator.locks.query()).pending.length===0)()', 'page reload drops the obsolete write and does not enqueue unchanged profile');
  await a.js('release();true');
  await a.until('(async()=> (await navigator.locks.query()).held.length===0)()', 'holder exits after page reload');
  check(JSON.stringify(await storage(a)) === JSON.stringify(beforeReload), 'actual page reload never commits the abandoned login or rewrites backup');

  await hold(a, lockName);
  await b.js('document.querySelector("#quests .quest-button").click();true');
  await a.until('(async()=> (await navigator.locks.query()).pending.length===1)()', 'hook write queued before closing its page');
  const beforeClose = await storage(a);
  await b.close();
  await a.until('(async()=> (await navigator.locks.query()).pending.length===0)()', 'closing the queued UI page removes its request');
  await a.js('release();true');
  await a.until('(async()=> (await navigator.locks.query()).held.length===0)()', 'holder exits after queued UI closes');
  check(JSON.stringify(await storage(a)) === JSON.stringify(beforeClose), 'closing an actual app page never commits its queued obsolete profile');

  // While a login write is queued, the Forge must refuse upgrades. Once
  // the first write is acknowledged, a new purchase may spend those coins.
  // The older QA expected a simultaneous click, but the product deliberately
  // disables purchase controls while isSaving=true.
  b = await newTab(); await seed(a);
  for (const tab of [a, b]) await actualApp(tab);
  await hold(a, lockName);
  await b.js('document.querySelector("#quests .quest-button").click();true');
  await a.until('(async()=> (await navigator.locks.query()).pending.length===1)()', 'first same-tab action queued');
  await b.js('document.querySelector(".mobile-nav button:nth-child(3)").click();true');
  await b.until('!!document.querySelector("#forge .muscle-card button")', 'actual upgrade action available');
  check(await b.js('document.querySelector("#forge .muscle-card button")?.disabled===true'),
    'pending login write safely disables spending coins before read-back');
  check(await a.js('(async()=> (await navigator.locks.query()).pending.length===1)()'),
    'queued write remains protected under a held lock');
  await a.js('release();true');
  await b.until('JSON.parse(localStorage.getItem(' + JSON.stringify(key) + ')).coins===110',
    'login credit acknowledged before new purchase');
  await b.until('document.querySelector("#forge .muscle-card button")?.disabled===false',
    'upgrade available after successful login write');
  check(await b.js('(()=>{const button=document.querySelector("#forge .muscle-card button");if(button.disabled)return false;button.click();return true})()'),
    'same tab purchases an upgrade only after the bonus is durable');
  await b.until('document.querySelector("#forge .muscle-pips")?.getAttribute("aria-label")==="Уровень 1 из 5"',
    'muscle level updates after authorized purchase');
  await b.until('(()=>{const value=JSON.parse(localStorage.getItem(' + JSON.stringify(key) + '));return value.coins===85&&value.game.muscles.arms===1})()', 'combined login and upgrade durable');
  const combined = await storage(b);
  await actualApp(b, true);
  check(JSON.stringify(await storage(b)) === JSON.stringify(combined), 'combined earned and spent coins plus muscle upgrade survive reload without replay');

  // A real timeout must leave the purchase pending only in this page, then
  // persist the same exact purchase once after an explicit retry.
  await seed(a); await actualApp(b);
  await b.js('document.querySelector(".mobile-nav button:nth-child(3)").click();true');
  await b.until('document.querySelector("#forge .muscle-card button")?.disabled===false', 'upgrade available before timeout fixture');
  const beforeTimeout = await storage(b);
  await b.js(`(() => {
    const original = Storage.prototype.setItem;
    window.__walletWrites = [];
    Storage.prototype.setItem = function (name, value) {
      if (this === localStorage && [${JSON.stringify(key)}, ${JSON.stringify(backupKey)}].includes(name)) {
        window.__walletWrites.push(name);
      }
      return Reflect.apply(original, this, arguments);
    };
    return true;
  })()`);
  await hold(a, lockName);
  await b.js('document.querySelector("#forge .muscle-card button").click();true');
  await a.until('(async()=> (await navigator.locks.query()).pending.length===1)()', 'purchase waits behind the held Web Lock');
  await b.until('document.querySelector("[data-storage-status]")?.dataset.storageStatus==="unavailable" && document.querySelector("[data-action=retry-save]")?.disabled===false',
    'purchase timeout presents an explicit retry', 20000);
  const timeoutCopy = await b.js('document.querySelector("[data-storage-status] [role=alert]")?.textContent');
  check(await a.js('(async()=>{const locks=await navigator.locks.query();return locks.held.length===1&&locks.pending.length===0})()'),
    'timed-out purchase leaves only the original holder in the browser lock manager');
  check(JSON.stringify(await storage(b)) === JSON.stringify(beforeTimeout) && (await b.js('__walletWrites')).length === 0,
    'purchase timeout preserves primary and backup bytes with zero wallet writes');
  await a.js('release();true');
  await a.until('(async()=> (await navigator.locks.query()).held.length===0)()', 'original holder released before purchase retry');
  await b.js('document.querySelector("[data-action=retry-save]").click();true');
  await b.until('!!document.querySelector(".app-shell") && !document.querySelector("[data-storage-status]")',
    'explicit retry returns to the app after durable purchase');
  const afterTimeoutRetry = await storage(b);
  const purchase = JSON.parse(beforeTimeout.primary);
  purchase.coins -= 25;
  purchase.game.muscles.arms += 1;
  check(afterTimeoutRetry.primary === JSON.stringify(purchase) && afterTimeoutRetry.backup === beforeTimeout.primary,
    'retry spends exactly 25 coins for one upgrade and retains the previous primary as backup');
  check(JSON.stringify(await b.js('__walletWrites')) === JSON.stringify([backupKey, key]),
    'retry writes only the backup and the new primary once each');
  await actualApp(b, true);
  check(JSON.stringify(await storage(b)) === JSON.stringify(afterTimeoutRetry),
    'reload preserves the retried purchase and fallback bytes');
  check(timeoutCopy?.includes('Сохранение занято') && timeoutCopy.includes('Повторить сохранение') &&
    timeoutCopy.includes('Оставь страницу открытой') && !timeoutCopy.includes('Закрой зависшую вкладку'),
    'timeout guidance describes the known state and offers retry without blaming another tab');

  // Explicit recovery uses the same lock as routine saves. It may not quarantine
  // or replace anything until the competing protected operation has released it.
  await seed(a);
  await a.js('localStorage.setItem(' + JSON.stringify(key) + ',"{broken");true');
  await b.close(); b = await newTab(); await b.cdp('Fetch.disable');
  await b.cdp('Page.navigate', { url: origin + '/' });
  await b.until('document.querySelector("[data-storage-status]")?.dataset.storageStatus==="recovery-required"', 'real recovery UI for disposable damaged fixture');
  await hold(a, lockName);
  const beforeRecovery = await storage(a);
  await b.js('document.querySelector("[data-action=restore-backup]").click();true');
  await a.until('(async()=> (await navigator.locks.query()).pending.length===1)()', 'explicit recovery queues behind a live write lock');
  check(JSON.stringify(await storage(a)) === JSON.stringify(beforeRecovery)
    && await a.js('!Object.keys(localStorage).some(key=>key.includes(":quarantine:"))'),
  'queued recovery preserves exact damaged primary, backup, and quarantine until lock grant');
  await a.js('release();true');
  await b.until('!!document.querySelector(".app-shell")', 'recovery completes after lock grant');
  check(JSON.parse((await storage(a)).primary).coins === 80
    && await a.js('Object.keys(localStorage).some(key=>key.includes(":quarantine:")&&localStorage.getItem(key)==="{broken")'),
  'protected recovery restores the valid backup and quarantines the exact damaged original');

  // The supported browser normally has Web Locks; remove that property only in
  // this disposable page to verify the actual app's refusal and recovery copy.
  await seed(a); await actualApp(b);
  const beforeUnsupportedUI = await storage(b);
  await b.js('Object.defineProperty(navigator,"locks",{value:undefined,configurable:true});document.querySelector("#quests .quest-button").click();true');
  await b.until('document.querySelector("[data-storage-status]")?.dataset.storageStatus==="unavailable"', 'actual app fails closed without Web Locks');
  check(JSON.stringify(await storage(b)) === JSON.stringify(beforeUnsupportedUI), 'unsupported actual app mutation makes zero durable writes');
  check(await b.js('/HTTPS/.test(document.querySelector("[data-storage-status]").textContent)'), 'unsupported browser UI explains the secure-context or browser requirement');
  // The reviewer scenario: both publication attempts fail after the wallet
  // has changed and that page closes. A reopened user may reconcile only the
  // exact wallet shown for confirmation, without rewriting either save.
  const interrupted = await newTab();
  await seed(interrupted);
  await prepare(interrupted, 110);
  await startSave(interrupted);
  await interrupted.until('result?.status==="saved"', 'baseline wallet checkpoint acknowledged');
  await prepare(interrupted, 120);
  await interrupted.js(`(() => {
    const put = IDBObjectStore.prototype.put;
    window.revisionFailures = 0;
    IDBObjectStore.prototype.put = function () {
      if (this.transaction.db.name === 'bodyforge:legacy-profile-revision:v1' && this.name === 'revision') {
        revisionFailures++;
        throw new DOMException('Synthetic journal write failure', 'QuotaExceededError');
      }
      return Reflect.apply(put, this, arguments);
    };
    return true;
  })()`);
  await startSave(interrupted);
  await interrupted.until('result!==null', 'both publications returned');
  const stalled = await storage(interrupted);
  check((await interrupted.js('result')).reason === 'failed' && await interrupted.js('revisionFailures===2') &&
    JSON.parse(stalled.primary).coins === 120, 'wallet advances when both confirmation attempts fail');
  await interrupted.close();

  await actualApp(b, true);
  await b.js('document.querySelector("#quests .quest-button").click();true');
  await b.until('!!document.querySelector("[data-action=review-legacy-revision]")', 'interrupted publication requires explicit review');
  check(JSON.stringify(await storage(b)) === JSON.stringify(stalled), 'reopening alone does not advance the wallet or its backup');
  const clickBeforeReload = selector => b.js('(()=>{const e=document.querySelector('+JSON.stringify(selector)+');if(!e||e.disabled)return false;setTimeout(()=>e.click(),100);return true})()');
  check(await clickBeforeReload('[data-action=review-legacy-revision]'), 'recovery begins with an explicit browser reload');
  await waitForExpectedNavigation(() => b.js('document.querySelector("[data-action=confirm-legacy-revision]")?.disabled===false'),
    'fresh recovery page and exact wallet display');
  check(await b.js('document.querySelector("[data-entry-route=legacy-reconciliation]").textContent.includes("120")'),
    'review shows the newer persisted wallet balance');

  // A cooperating older writer changes the bytes after the review was shown.
  await a.js(`navigator.locks.request(${JSON.stringify(lockName)},()=>{
    const k=${JSON.stringify(key)},current=JSON.parse(localStorage.getItem(k));
    current.coins=121;localStorage.setItem(k,JSON.stringify(current));return true;
  })`);
  const changed = await storage(a);
  await b.js('document.querySelector("[data-action=confirm-legacy-revision]").click();true');
  await b.until('document.querySelector("[data-entry-route=legacy-reconciliation] [role=alert]")!==null&&document.querySelector("[data-action=confirm-legacy-revision]")?.disabled===false',
    'confirmation of changed bytes refused');
  check(JSON.stringify(await storage(b)) === JSON.stringify(changed) &&
    await b.js('document.querySelector("[data-entry-route=legacy-reconciliation]").textContent.includes("121")'),
    'changed wallet must be reviewed again and its exact bytes are retained');
  check(await clickBeforeReload('[data-action=confirm-legacy-revision]'), 'user confirms the refreshed wallet');
  await waitForExpectedNavigation(() => b.js('document.querySelector("#quests .quest-button")?.disabled===false'),
    'confirmed wallet returns to gameplay');
  check(JSON.stringify(await storage(b)) === JSON.stringify(changed), 'reconciliation updates only the IndexedDB receipt');
  await b.js('document.querySelector("#quests .quest-button").click();true');
  await b.until('JSON.parse(localStorage.getItem("bodyforge:pilot:v1")).coins===131',
    'normal save after reconciliation');
  check((await storage(b)).backup === changed.primary, 'ordinary saving resumes using the exact reviewed wallet');
  observations.explicitReconciliation = { bothWritesFailed: true, changedReviewRefused: true, exactWalletPreserved: true, normalSavingResumed: true };

  // A damaged primary with an existing receipt must not make its valid backup
  // inaccessible. Review binds the exact pair; reconciliation is not restore.
  await a.js(`navigator.locks.request(${JSON.stringify(lockName)},()=>{
    localStorage.setItem(${JSON.stringify(key)},"{broken-after-receipt");return true;
  })`);
  const damaged = await storage(a);
  await b.cdp('Page.reload',{ignoreCache:true});
  await waitForExpectedNavigation(()=>b.js('document.querySelector("[data-storage-status]")?.dataset.storageStatus==="recovery-required"'), 'damaged wallet recovery screen');
  await b.js('document.querySelector("[data-action=restore-backup]").click();true');
  await b.until('!!document.querySelector("[data-action=review-legacy-revision]")','damaged wallet receipt blocks mutation before review');
  check(JSON.stringify(await storage(b))===JSON.stringify(damaged),'damaged primary and backup survive blocked restoration');
  check(await clickBeforeReload('[data-action=review-legacy-revision]'),'explicit damaged-wallet review begins');
  await waitForExpectedNavigation(()=>b.js('document.querySelector("[data-revision-state=recovery-required] [data-action=confirm-legacy-revision]")?.disabled===false'),'damaged wallet review displays exact fallback');
  check(await b.js('document.querySelector("[data-backup-coins]")?.dataset.backupCoins')===String(JSON.parse(damaged.backup).coins),'review displays verified backup balance, not empty defaults');
  await a.js(`navigator.locks.request(${JSON.stringify(lockName)},()=>{
    const k=${JSON.stringify(backupKey)},v=JSON.parse(localStorage.getItem(k));v.coins=122;
    localStorage.setItem(k,JSON.stringify(v));return true;
  })`);
  const reviewedDamage=await storage(a);
  await b.js('document.querySelector("[data-action=confirm-legacy-revision]").click();true');
  await b.until('document.querySelector("[data-backup-coins]")?.dataset.backupCoins==="122"&&document.querySelector("[data-action=confirm-legacy-revision]")?.disabled===false','changed damaged pair requires another review');
  check(JSON.stringify(await storage(b))===JSON.stringify(reviewedDamage),'changed damaged pair not overwritten or restored on stale confirmation');
  check(await clickBeforeReload('[data-action=confirm-legacy-revision]'),'explicitly confirm latest damaged pair');
  await waitForExpectedNavigation(()=>b.js('document.querySelector("[data-storage-status]")?.dataset.storageStatus==="recovery-required"'),'reconciliation returns to normal recovery without replacing wallet');
  check(JSON.stringify(await storage(b))===JSON.stringify(reviewedDamage)&&await b.js('!Object.keys(localStorage).some(k=>k.includes(":quarantine:"))'),'confirmation only updates receipt; no restore or quarantine yet');
  await b.js('document.querySelector("[data-action=restore-backup]").click();true');
  await b.until('!!document.querySelector(".app-shell")&&!document.querySelector("[data-storage-status]")','verified backup restoration completes');
  check(JSON.parse((await storage(b)).primary).coins===122&&(await storage(b)).backup===reviewedDamage.backup&&await b.js('Object.keys(localStorage).some(k=>k.includes(":quarantine:")&&localStorage.getItem(k)==="{broken-after-receipt")'),'explicit restoration preserves exact damaged original and valid fallback');
  observations.damagedReconciliation={blockedBeforeReview:true,changedBackupRefused:true,confirmationReadOnlyWallet:true,explicitRestoreQuarantined:true};

  observations.ui = { durableCoins: JSON.parse(afterLogin.primary).coins, realStorageEvent: true,
    queuedLatestCancelled: true, queuedPageReloadCancelled: true, queuedPageCloseCancelled: true,
    supersededSnapshotPreserved: true, purchaseTimeoutRetryOnce: true, recoveryProtected: true, unsupportedMutationRefused: true };
  console.log('BODYFORGE_MULTITAB_PASS', JSON.stringify({ assertions, observations }));
} catch (error) {
  console.error('BODYFORGE_MULTITAB_FAIL', error.stack || String(error));
  console.log('READBACK', JSON.stringify({ assertions, observations, legacy }));
  process.exitCode = 16;
} finally {
  for (const tab of clients) tab.socket.close();
  try { await cleanupOwnedChrome(profile, 'bf-multitab-', chrome, browser); }
  catch (error) { console.error('QA_OWNED_CLEANUP FAIL', String(error)); process.exitCode ||= 17; }
}
