// Synthetic 20-rep finish + storage failures. Own Chrome, no owner's save/video.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { requireDevOrigin, requirePreviewOrigin, waitForOwnedBrowser, newOwnedPage, closeOwnedPage, cleanupOwnedChrome } from './owned-chrome.mjs';
import { createTowerSquatFixture } from './tower-squat-fixture.mjs';
import { connectPilotCdp } from './pilot-cdp.mjs';
import { finishSaveTransportMarker } from './finish-save-transport-evidence.mjs';

const origin = process.env.BODYFORGE_QA_ORIGIN || 'http://127.0.0.1:5173';
const expectedEntry = process.env.BODYFORGE_QA_EXPECT_ENTRY_SHA256;
const prefix = 'bf-finish-save-';
// The normal release gate tests without WebGL. This opt-in uses the private
// local V31 export and real software WebGL to verify the paid handoff.
const referenceV31 = process.argv.includes('--v31');
const webglFlags = referenceV31
  ? ['--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader']
  : ['--disable-webgl'];
let build, profile, chrome, identity, target, socket, connection, loads = 0;
let caseName='preflight',phase='resolve-build';
let assertions = 0, completedCases = 0, complete = false, initScript;
const observations = {}, exceptions = [];

async function resolvePoseModule() {
  let sourcePath = '/src/App.tsx';
  if (expectedEntry !== undefined) {
    const { entry } = await requirePreviewOrigin(origin, expectedEntry);
    sourcePath = entry;
  } else {
    await requireDevOrigin(origin);
  }
  const response = await fetch(origin + sourcePath, { redirect: 'error', signal: AbortSignal.timeout(5000) });
  if (!response.ok) throw Error('Could not load application entry for test setup');
  const bytes = Buffer.from(await response.arrayBuffer());
  if (expectedEntry !== undefined && createHash('sha256').update(bytes).digest('hex') !== expectedEntry.toLowerCase()) {
    throw Error('Production entry changed while resolving MediaPipe');
  }
  const source = bytes.toString('utf8');
  const pattern = expectedEntry !== undefined
    ? /import\(\s*["'`](\.\/vision_bundle-[\w-]+\.js)["'`]/g
    : /["'](\/node_modules\/\.vite\/deps\/@mediapipe_tasks-vision\.js\?v=[^"']+)["']/g;
  const paths = [...new Set([...source.matchAll(pattern)].map((match) => match[1]))];
  if (paths.length !== 1) throw Error('Expected one MediaPipe module in the application entry');
  const url = new URL(paths[0], origin + sourcePath);
  if (url.origin !== origin) throw Error('Pose module escaped verified origin');
  const pose = url.pathname + url.search;
  const module = await fetch(origin + pose, {redirect:'error', signal:AbortSignal.timeout(5000)});
  if (!module.ok || !/javascript|ecmascript/i.test(module.headers.get('content-type')||'')) throw Error('Pose module unavailable');
  return {entry:expectedEntry===undefined?null:sourcePath, entrySha256:expectedEntry?.toLowerCase(), pose, poseSha256:createHash('sha256').update(Buffer.from(await module.arrayBuffer())).digest('hex')};
}
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const key = 'bodyforge:pilot:v1';
const player = {
  xp: 0, coins: 0, workouts: [],
  game: { created: true, nickname: 'SAVE QA', build: 'lean', muscles: { arms: 0, core: 0, legs: 0, back: 0 },
    outfit: 'base', ownedOutfits: ['base'], lastLoginDay: null, lastQuestClaimDay: null,
    highestClearedFloor: 0, bestGhost: null },
};
const external = { ...player, xp: 500, coins: 900,
  game: { ...player.game, nickname: 'OTHER TAB', highestClearedFloor: 1 } };

function check(condition, label) {
  if (!condition) throw Error('FAIL ' + label);
  assertions++;
  console.log('PASS', label);
}
function cdp(method, params = {}) {
  if(!connection)return Promise.reject(Object.assign(Error('QA_CDP_CLOSED'),{code:'QA_CDP_CLOSED'}));
  return connection.request(method,params);
}
async function js(expression) {
  const result = await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (result.exceptionDetails) throw Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
  return result.result.value;
}
async function until(expression, label, timeout = 15000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) { if (await js(expression)) return; await sleep(100); }
  throw Error('TIMEOUT ' + label);
}
async function click(selector) {
  await until('(()=>{const b=document.querySelector('+JSON.stringify(selector)+');return !!b&&!b.disabled&&b.getClientRects().length>0})()', 'enabled control '+selector);
  check(await js('(()=>{const b=document.querySelector(' + JSON.stringify(selector) + ');if(!b||b.disabled)return false;b.click();return true})()'), 'action: ' + selector);
  await sleep(150);
}
// Each fault case gets a new browser and storage partition. Never clear or reseed a reused profile.
async function closeCase() {
  const own={profile,chrome,identity,target,socket};
  profile=chrome=identity=target=socket=connection=undefined;
  initScript=undefined;
  let failure;
  if(own.target&&own.identity)try{await closeOwnedPage(own.identity,own.target);}
  catch(error){failure=error;console.error('QA_OWNED_PAGE_CLOSE FAIL',error.message);}
  if(own.socket)try{own.socket.close();}catch{failure??=Error('Owned socket close unconfirmed');}
  if(own.chrome)await cleanupOwnedChrome(own.profile,prefix,own.chrome,own.identity);
  if(failure)throw failure;
}
async function finishCase() {
  phase='verify-case';
  check(await js('location.origin==='+JSON.stringify(origin)+'&&window.__bfGuardInstalled===true&&window.__bfOfflineStarts===0'), 'case remains isolated with no offline registration');
  check(exceptions.length===0,'no uncaught exceptions in '+caseName);
  phase='close-case';
  await closeCase();completedCases++;
  console.log('QA_CASE_CLOSED',caseName);
}
async function boot(name,value=player) {
  if(chrome)await finishCase();
  caseName=name;phase='launch';loads=0;exceptions.length=0;
  profile=fs.mkdtempSync(path.join(os.tmpdir(),prefix));
  chrome=spawn(process.env.CHROME_PATH||'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',[
    '--headless=new',...webglFlags,'--disable-background-networking','--disable-component-update','--no-proxy-server',
    '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1','--no-first-run','--no-default-browser-check',
    '--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--remote-allow-origins=*',
    '--remote-debugging-address=127.0.0.1','--remote-debugging-port=0','--user-data-dir='+profile,'about:blank'
  ],{stdio:'ignore',windowsHide:true});
  identity=await waitForOwnedBrowser(profile,chrome);target=await newOwnedPage(identity);
  phase='connect';
  const ws=socket=new WebSocket(target.webSocketDebuggerUrl);
  connection=await connectPilotCdp(ws);
  connection.listeners.set('Page.loadEventFired',()=>{if(socket===ws)loads++;});
  connection.listeners.set('Runtime.exceptionThrown',params=>{if(socket===ws)exceptions.push(params.exceptionDetails.text);});
  phase='configure';
  await cdp('Runtime.enable');await cdp('Page.enable');await cdp('Network.enable');
  await cdp('Network.setCacheDisabled',{cacheDisabled:true});await cdp('Network.setBypassServiceWorker',{bypass:true});
  await cdp('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
  await cdp('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
  await cdp('Page.addScriptToEvaluateOnNewDocument',{source:'if(location.origin==='+JSON.stringify(origin)+'){window.__bfOfflineStarts=0;window.__bfCameraStarts=0;window.__bfFixtureArmed=false;const sw=navigator.serviceWorker,m=navigator.mediaDevices;if(sw&&m){Object.defineProperty(sw,"register",{configurable:true,value:()=>{window.__bfOfflineStarts++;return Promise.reject(Error("QA forbids offline registration"))}});const native=m.getUserMedia.bind(m);m.getUserMedia=(constraints)=>{window.__bfCameraStarts++;if(!window.__bfFixtureArmed||constraints?.audio) return Promise.reject(new DOMException("QA forbids non-fixture media","NotAllowedError"));return native(constraints);};window.__bfGuardInstalled=true;}}'});
  const seed=await cdp('Page.addScriptToEvaluateOnNewDocument',{source:'if(location.origin==='+JSON.stringify(origin)+'){window.__bfFreshFixture=localStorage.length===0;if(window.__bfFreshFixture)localStorage.setItem('+JSON.stringify(key)+','+JSON.stringify(JSON.stringify(value))+');window.__bfCase='+JSON.stringify(name)+';}'});
  initScript=seed.identifier;
  phase='navigate';
  const nav=await cdp('Page.navigate',{url:origin+'/'});if(nav.errorText)throw Error('Navigation failed '+nav.errorText);
  phase='ready';
  await until('window.__bfCase==='+JSON.stringify(name)+'&&document.querySelector(".app-shell")?.dataset.fighterCreated==="true"&&!document.querySelector("[data-storage-status]")','fresh synthetic profile',30000);
  check(await js('window.__bfFreshFixture===true&&window.__bfGuardInstalled===true&&location.origin==='+JSON.stringify(origin)),'fresh owned storage for '+name);
  await cdp('Page.removeScriptToEvaluateOnNewDocument',{identifier:initScript});initScript=undefined;
  phase='verify-build';
  if(build.entry){const digest=await js('(async()=>{const p='+JSON.stringify(build.entry)+';if(!document.querySelector("script[src="+JSON.stringify(p)+"]"))return null;const r=await fetch(p);if(!r.ok)return null;return [...new Uint8Array(await crypto.subtle.digest("SHA-256",await r.arrayBuffer()))].map(x=>x.toString(16).padStart(2,"0")).join("")})()');check(digest===build.entrySha256,'browser entry SHA-256 matches build '+name);}
  const poseDigest=await js('(async()=>{const r=await fetch('+JSON.stringify(build.pose)+');if(!r.ok)return null;return [...new Uint8Array(await crypto.subtle.digest("SHA-256",await r.arrayBuffer()))].map(x=>x.toString(16).padStart(2,"0")).join("")})()');
  check(poseDigest===build.poseSha256,'browser pose module SHA-256 matches '+name);
  check(await js('window.__bfCameraStarts===0&&window.__bfOfflineStarts===0'),'no media or offline acquisition at startup');
  await sleep(300);
  phase='scenario';
}
async function reloadSaved() {
  phase='reload';
  if(initScript)throw Error('Seed injection still active');
  const previous=loads;
  await cdp('Page.reload',{ignoreCache:true});
  const end=Date.now()+30000;while(loads<=previous){if(Date.now()>end)throw Error('Reload document timeout');await sleep(100);}
  await until('document.querySelector(".app-shell")?.dataset.fighterCreated==="true"&&!document.querySelector("[data-storage-status]")','real saved profile reload',30000);
  check(await js('window.__bfCase===undefined&&window.__bfFreshFixture===undefined&&window.__bfGuardInstalled===true'),'reload did not reseed synthetic progress');
  await sleep(300);
  phase='scenario';
}
async function readProfile() { return JSON.parse(await js('localStorage.getItem(' + JSON.stringify(key) + ')')); }

async function startTower() {
  phase='start-tower';
  await js(`(async()=>{
    const mp=await import(${JSON.stringify(build.pose)});
    const fixtureFactory=(${createTowerSquatFixture.toString()});
    window.__bfFixtureArmed=true;
    window.__poseCalls=0;window.__modelsClosed=0;window.__tracks=[];
    const native=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia=async(...args)=>{const stream=await native(...args);window.__tracks.push(...stream.getTracks());return stream};
    mp.FilesetResolver.forVisionTasks=async()=>({});
    mp.PoseLandmarker.createFromOptions=async()=>{const fixture=fixtureFactory();window.__bfFixture=fixture;return {close(){window.__modelsClosed++},detectForVideo(video,time){
      window.__poseCalls++;const angle=fixture.sample(time),r=(180-angle)*Math.PI/180;
      const p=Array.from({length:33},()=>({x:.5,y:.5,visibility:0}));
      p[23]={x:.5,y:.30,visibility:.98};p[25]={x:.5,y:.51,visibility:.98};
      p[27]={x:.5+.22*Math.sin(r)/(video.videoWidth/video.videoHeight),y:.51+.22*Math.cos(r),visibility:.98};
      p[11]={x:.46,y:.14,visibility:.98};p[12]={x:.54,y:.14,visibility:.98};return {landmarks:[p]};
    }}};
    return true;
  })()`);
  await click('.mobile-nav button:nth-child(4)');
  await click('#tower .forge-solid-button');
  await until("!!document.querySelector('.live-tag')", 'synthetic camera active');
}
async function waitFinishFailure(status) {
  phase='wait-finish';
  try {
    await until("document.querySelector('[data-storage-status]')?.dataset.storageStatus===" + JSON.stringify(status)+"||!!window.__bfFixture?.diagnostics().failure", '20-rep ' + status, 60000);
    if(await js('window.__bfFixture?.diagnostics().failure'))throw Error('Synthetic timing invalid');
  } catch (error) {
    const details = await js(`(()=>({poseCalls:window.__poseCalls??null,modelsClosed:window.__modelsClosed??null,
      liveTag:document.querySelector('.live-tag')?.textContent??null,
      storageStatus:document.querySelector('[data-storage-status]')?.dataset.storageStatus??null,
      completionStatus:document.querySelector('.completion-stage')?.dataset.resultPersistence??null,
      screen:document.querySelector('.app-shell')?.dataset.screen??null,
      tracks:window.__tracks?.map(track=>track.readyState)??[],
      banner:document.querySelector('[role="alert"]')?.textContent?.slice(0,160)??null,
      wallet:(()=>{try{const p=JSON.parse(localStorage.getItem('bodyforge:pilot:v1'));return {xp:p?.xp,coins:p?.coins,workouts:p?.workouts?.length}}catch{return null}})()
    }))()` ).catch(() => ({ unavailable: true }));
    console.error('FINISH_TIMEOUT_DIAGNOSTIC', JSON.stringify(details));
    throw error;
  }
  const timing=await js('window.__bfFixture.diagnostics()');
  console.log('QA_FIXTURE_TIMING',JSON.stringify(timing));
  check(!timing.failure&&timing.cycles>=19&&timing.cycles<=20&&timing.frames>0, 'failure follows finite timestamp-paced 20-rep sequence');
  check(await js("window.__tracks.length>0 && window.__tracks.every(t=>t.readyState==='ended') && window.__modelsClosed===1"), 'finish releases fake camera tracks and pose runtime');
  phase='scenario';
}

try {
  build=await resolvePoseModule();
  console.log('QA_BUILD',JSON.stringify(build));
  // Another tab writes immediately after our successful primary read-back, before
  // the hook performs its later load. Delay storage events to exercise the CAS boundary.
  await boot('race',{ ...player, coins: 100 });
  await js(`(()=>{
    const get=Storage.prototype.getItem,set=Storage.prototype.setItem;
    window.__injectAfterRead=true;let awaiting=false;
    Storage.prototype.setItem=function(k,v){const result=set.call(this,k,v);if(k===${JSON.stringify(key)}&&window.__injectAfterRead)awaiting=true;return result};
    Storage.prototype.getItem=function(k){const raw=get.call(this,k);if(k===${JSON.stringify(key)}&&awaiting){awaiting=false;window.__injectAfterRead=false;set.call(this,k,${JSON.stringify(JSON.stringify(external))});window.__raceInjected=true;}return raw};
    return true;
  })()`);
  await click('#quests .quest-button');
  await until('window.__raceInjected===true', 'injected write after the asynchronous save read-back', 10000);
  check(await js('window.__raceInjected===true'), 'foreign write injected after the successful primary read-back');
  await click('.mobile-nav button:nth-child(3)');
  const raceV31 = await js("document.querySelector('#forge')?.hasAttribute('data-v31')");
  await click(raceV31 ? '[data-zone-upgrade=biceps]' : '[data-muscle-upgrade=arms]');
  observations.race = { profile: await readProfile(), status: await js("document.querySelector('[data-storage-status]')?.dataset.storageStatus") };
  check(await js('localStorage.getItem(' + JSON.stringify(key) + ')===' + JSON.stringify(JSON.stringify(external))), 'a different read-back revision never authorizes overwriting the other writer');
  await until("document.querySelector('[data-storage-status]')?.dataset.storageStatus==='conflict'", 'race refused');
  await click('[data-action=load-latest]');
  await until("!!document.querySelector('.app-shell')", 'explicit latest profile');
  check((await readProfile()).coins === 900, 'explicit reload keeps the other tab balance');

  check(await js('window.__bfCameraStarts===0'),'race case acquires no camera');
  if (!process.argv.includes('--race-only')) {
    await boot('quota');
    // Pass the profile key as data, not through an interpolated expression.
    const objectGroup = 'finish-save-quota-fixture';
    const global = await cdp('Runtime.evaluate', { expression: 'window', objectGroup });
    if (global.exceptionDetails || !global.result?.objectId) throw Error('Finish quota fixture window unavailable');
    try {
      const installed = await cdp('Runtime.callFunctionOn', {
        objectId: global.result.objectId,
        functionDeclaration: `function(profileKey) {
          const set = Storage.prototype.setItem;
          window.__quota = true;
          window.__quotaDenied = 0;
          Storage.prototype.setItem = function(k, v) {
            if (k === profileKey && window.__quota && JSON.parse(v).workouts.length > 0) {
              window.__quotaDenied++;
              throw new DOMException('full', 'QuotaExceededError');
            }
            return set.call(this, k, v);
          };
          return true;
        }`,
        arguments: [{ value: key }],
        returnByValue: true,
      });
      if (installed.exceptionDetails || installed.result?.value !== true) throw Error('Finish quota fixture not installed');
    } finally {
      await cdp('Runtime.releaseObjectGroup', { objectGroup });
    }
    await startTower();
    await waitFinishFailure('unavailable');
    check((await readProfile()).xp === 0 && (await readProfile()).workouts.length === 0, 'quota failure preserves the durable pre-workout save');
    check(await js("!document.querySelector('.completion-rewards, [data-action=workout-to-hero]')"),
      'an unresolved result offers neither a credited reward nor the hero handoff');
    check(await js("document.querySelector('[data-storage-status]')?.dataset.recoveryReason!=='reward-arithmetic'"), 'quota failure is not an arithmetic refusal');
    // A previous unavailable status alone is not evidence that the next
    // asynchronous retry has completed. Reproduce this race using the real
    // cooperative lock, while all storage remains disposable and synthetic.
    const lock=key+':write',lockLiteral=JSON.stringify(lock);
    const originalBytes='JSON.stringify(Object.entries(localStorage).filter(([k])=>k==='+JSON.stringify(key)+'||k==='+JSON.stringify(key+':backup')+'||k==='+JSON.stringify(key+':epoch')+'||k.startsWith('+JSON.stringify(key+':result:')+')).sort(([a],[b])=>a<b?-1:a>b?1:0))';
    const originals=await js(originalBytes),initialDenials=await js('window.__quotaDenied');
    const pendingOriginals=JSON.parse(originals).filter(([k])=>k.startsWith(key+':result:'));
    check(Number.isSafeInteger(initialDenials)&&initialDenials>0&&pendingOriginals.length===1&&JSON.parse(pendingOriginals[0][1]).repetitions===20,
      'initial quota failure has a denied wallet write and one exact completed journal');
    await js('(async()=>new Promise((resolve,reject)=>{navigator.locks.request('+lockLiteral+',{mode:"exclusive"},()=>new Promise(release=>{window.__bfQuotaHoldExpired=false;const timer=setTimeout(()=>{window.__bfQuotaHoldExpired=true;release()},8000);window.__bfQuotaRelease=()=>{clearTimeout(timer);release()};resolve(true)})).catch(reject)}))()');
    let released=false;
    try{
      await click('[data-action=retry-save]');
      await until('(async()=>{const q=await navigator.locks.query();return document.querySelector("[data-action=retry-save]")?.disabled===true&&q.pending.some(l=>l.name==='+lockLiteral+')})()','quota retry is actually queued behind held lock',5000);
      check(await js('window.__quota===true&&window.__bfQuotaHoldExpired===false&&window.__quotaDenied==='+initialDenials+
        '&&document.querySelector("[data-storage-status]")?.dataset.storageStatus==="unavailable"')&&await js(originalBytes)===originals,
        'old unavailable status is visible while the new retry has not attempted a write');
    }finally{
      released=await js('(()=>{if(typeof window.__bfQuotaRelease!=="function")return false;window.__bfQuotaRelease();delete window.__bfQuotaRelease;return window.__bfQuotaHoldExpired===false})()');
    }
    check(released,'release only the synthetic hold before its safety deadline');
    await until('(async()=>{const q=await navigator.locks.query(),b=document.querySelector("[data-action=retry-save]");return window.__quota===true&&window.__quotaDenied>'+initialDenials+
      '&&document.querySelector("[data-storage-status]")?.dataset.storageStatus==="unavailable"&&b?.disabled===false&&!q.held.some(l=>l.name==='+lockLiteral+')&&!q.pending.some(l=>l.name==='+lockLiteral+')})()',
      'first retry finished with quota still enforced',30000);
    check(await js('window.__quota===true&&window.__quotaDenied>'+initialDenials+'&&document.querySelector("[data-action=retry-save]")?.disabled===false'),
      'a distinct denied retry settled before clearing quota');
    check(await js(originalBytes)===originals,'failed retry preserves exact wallet, backup and original pending result');
    observations.quotaRetry={staleStatusObserved:true,blockedUntilLockReleased:true,denialObserved:true,originalsUnchanged:true,settledBeforeQuotaRelease:true};
    await js('window.__quota=false');
    await click('[data-action=retry-save]');
    await until("!!document.querySelector('.completion-stage')", 'saved completed result');
    const completed = await readProfile();
    observations.quota = { xp: completed.xp, coins: completed.coins, workouts: completed.workouts.length, id: completed.workouts[0]?.id };
    check(completed.xp === 185 && completed.coins === 65 && completed.game.highestClearedFloor === 1 && completed.workouts.length === 1, 'retry pays one workout and one floor bonus');
    const heroAction = '[data-action=workout-to-hero]';
    await until("document.querySelector('[data-workout-wallet]')?.textContent==='65'", 'credited result shows the saved wallet');
    check(await js("document.querySelector('.training-visual-done').getBoundingClientRect().height<310&&"+
      "!document.querySelector('#challenge .training-visual-done .portrait-frame-label')"),
      'completed result replaces the tall camera frame with a compact panel');
    const readWalletPair = "['',':backup'].map(suffix=>localStorage.getItem("+JSON.stringify(key)+"+suffix))";
    const savedWallet = await js(readWalletPair);
    await click(heroAction);
    await until("document.querySelector('.app-shell')?.dataset.screen==='forge'", 'result opens the Hero screen');
    check(JSON.stringify(await js(readWalletPair))===JSON.stringify(savedWallet), 'opening the hero does not debit or rewrite the save');

    const v31 = await js("document.querySelector('#forge')?.hasAttribute('data-v31')");
    if (referenceV31) check(v31, 'opt-in verifies the local V31 asset route');
    await click(v31 ? '[data-zone-upgrade=biceps]' : '[data-muscle-upgrade=arms]');
    const memoryProfile = 'JSON.parse(localStorage.getItem('+JSON.stringify(key)+'))';
    const muscle = v31 ? '.game.zoneProgress?.levels.biceps' : '.game.muscles.arms';
    await until(memoryProfile+'.coins===40 && '+memoryProfile+muscle+'===1', 'one earned upgrade persisted');
    check((await readProfile()).workouts[0]?.id===completed.workouts[0]?.id, 'purchase keeps the credited workout identity');
    if (v31) {
      await until("JSON.parse(document.querySelector('#forge canvas')?.dataset.v31Weights||'[]').filter(row=>Math.abs(row[2]-1/12)<1e-10).length===2",
        'body and shorts reflect one purchased biceps point');
    }
    await click('.mobile-nav button:nth-child(1)');
    const pulse = "document.querySelector('#pulse-progress [data-pulse-percent]')";
    await until(pulse+"?.dataset.developmentPoints==='1' && "+pulse+".dataset.developmentMax==="+JSON.stringify(v31?'180':'20'),
      'home reflects the saved purchase');
    await reloadSaved();
    const reloaded = await readProfile();
    check(reloaded.xp === 185 && reloaded.coins === 40 && reloaded.workouts.length === 1 &&
      reloaded.workouts[0].id === completed.workouts[0].id &&
      (v31 ? reloaded.game.zoneProgress?.levels.biceps : reloaded.game.muscles.arms) === 1,
      'reward, workout identity and a single upgrade survive real reload');

    await boot('conflict');
    await js(`(()=>{const get=Storage.prototype.getItem,set=Storage.prototype.setItem;window.__atFinish=true;
      Storage.prototype.getItem=function(k){if(k===${JSON.stringify(key)}&&window.__atFinish&&document.querySelector('.completion-stage')){window.__atFinish=false;window.__completedBeforeConflict=true;set.call(this,k,${JSON.stringify(JSON.stringify(external))});}return get.call(this,k)};return true})()`);
    await startTower();
    await waitFinishFailure('pending-result');
    check(await js('window.__completedBeforeConflict===true'), 'conflict is injected at the completed result, not during an unfinished workout');
    check(await js("document.querySelector('[data-storage-status]')?.dataset.recoveryReason!=='reward-arithmetic'"), 'foreign result is not an arithmetic refusal');
    check(await js('localStorage.getItem(' + JSON.stringify(key) + ')===' + JSON.stringify(JSON.stringify(external))), 'finish conflict leaves the other tab save intact');
    await js(`(()=>{const create=URL.createObjectURL.bind(URL),click=HTMLAnchorElement.prototype.click;
      URL.createObjectURL=function(blob){window.__exportedBlob=blob;return create(blob)};
      HTMLAnchorElement.prototype.click=function(){if(this.download==='bodyforge-local-progress.json'){window.__exportRequested=true;return;}return click.call(this)};return true})()`);
    await click('[data-action=export-session]');
    await until("!!document.querySelector('[data-action=download-session]')", 'recovery export ready to download');
    await click('[data-action=download-session]');
    const exported = await js('(async()=>JSON.parse(await window.__exportedBlob.text()))()');
    const active = exported.durableResults.filter(row => row.state === 'active' &&
      row.raw === JSON.stringify(exported.pendingResult));
    check(exported.xp === 500 && exported.coins === 900 && exported.workouts.length === 0 &&
      active.length === 1 && exported.pendingResult.repetitions === 20 &&
      exported.pendingResult.floor === 1 && active[0].key.endsWith(encodeURIComponent(exported.pendingResult.sessionId)),
      'local export retains the original completed result without replacing the newer profile balance');
    check(await js('window.__exportRequested===true'), 'export is exercised without downloading to the owner Downloads folder');
    observations.conflict = { exportedResults: active.length, durableCoins: (await readProfile()).coins };
    await click('[data-action=open-current-profile]');
    await until("!!document.querySelector('.app-shell')", 'latest after export');
    check((await readProfile()).coins === 900 && (await readProfile()).game.highestClearedFloor === 1, 'latest save is loaded without applying a stale tower result to the next floor');
    // Startup replay of a completed synthetic result. No camera or real player data.
    const arithmeticPlayer={...player,profileId:'synthetic-arithmetic-qa',creditedWorkoutIds:[],coins:1e20};
    await boot('arithmetic',arithmeticPlayer);
    const pending={schemaVersion:1,profileId:arithmeticPlayer.profileId,sessionId:'synthetic-arithmetic-result',
      mode:'tower',floor:1,durationMs:60000,finishedAt:'2026-12-02T12:00:00.000Z',repetitions:20};
    const pendingKey=key+':result:'+encodeURIComponent(pending.sessionId),raw=JSON.stringify(pending);
    const walletRaw=JSON.stringify(arithmeticPlayer),backupKey=key+':backup';
    check(await js('(()=>{if(localStorage.getItem('+JSON.stringify(key)+')!=='+JSON.stringify(walletRaw)+')return false;localStorage.setItem('+JSON.stringify(backupKey)+','+JSON.stringify(walletRaw)+');localStorage.setItem('+JSON.stringify(pendingKey)+','+JSON.stringify(raw)+');return true})()'),
      'seed only the fresh synthetic wallet and pending journal');
    const exactState='(()=>{return localStorage.getItem('+JSON.stringify(key)+')==='+JSON.stringify(walletRaw)+
      '&&localStorage.getItem('+JSON.stringify(backupKey)+')==='+JSON.stringify(walletRaw)+
      '&&localStorage.getItem('+JSON.stringify(pendingKey)+')==='+JSON.stringify(raw)+
      '&&Object.keys(localStorage).filter(k=>k.startsWith('+JSON.stringify(key+':result:')+')).length===1})()';
    const reason="(()=>{const root=document.querySelector('[data-storage-status]'),alert=root?.querySelector('[role=alert]'),retry=root?.querySelector('[data-action=retry-save]');return root?.dataset.storageStatus==='unavailable'&&root.dataset.recoveryReason==='reward-arithmetic'&&root.dataset.writeIssue==='reward-arithmetic'&&!!alert&&alert.getClientRects().length>0&&alert.textContent.includes('Награда не начислена')&&retry?.disabled===false})()";
    const reopen=async()=>{
      await js('window.__arithmeticBeforeReload=true');
      await cdp('Page.reload',{ignoreCache:true});
      await until('window.__arithmeticBeforeReload===undefined&&window.__bfGuardInstalled===true&&('+reason+')','real arithmetic recovery after reload',30000);
      check(await js(reason),'visible specific accessible arithmetic refusal');
      check(await js(exactState),'primary, backup and one original result remain byte-identical');
      check(await js("window.__bfFreshFixture===undefined&&window.__bfCameraStarts===0"),'no reseeding or camera after reload');
    };
    await reopen();
    check(await js("!document.querySelector('[data-action=request-fresh],[data-action=request-quarantine],[data-action=open-current-profile]')"),'arithmetic refusal has no destructive or bypass action');
    await click('[data-action=retry-save]');
    await until(reason,'retry recomputes arithmetic refusal');
    check(await js(reason),'retry reports the same typed refusal');
    check(await js(exactState),'retry preserves wallet and pending bytes');
    await reopen();
    await js("(()=>{const create=URL.createObjectURL.bind(URL),click=HTMLAnchorElement.prototype.click;URL.createObjectURL=function(blob){window.__exportedBlob=blob;return create(blob)};HTMLAnchorElement.prototype.click=function(){if(this.download==='bodyforge-local-progress.json'){window.__exportRequested=true;return;}return click.call(this)};return true})()");
    await click('[data-action=export-session]');
    await until("!!document.querySelector('[data-action=download-session]')",'arithmetic evidence ready');
    await click('[data-action=download-session]');
    const evidence=await js('(async()=>JSON.parse(await window.__exportedBlob.text()))()');
    check(evidence.exportFormat==='bodyforge-recovery-evidence'&&evidence.complete===false&&
      evidence.storedProfileRaw===walletRaw&&evidence.storedBackupRaw===walletRaw&&
      evidence.pendingResultOriginals.length===1&&evidence.pendingResultOriginals[0].key===pendingKey&&
      evidence.pendingResultOriginals[0].raw===raw,'export preserves exact local originals without claiming a complete backup');
    check(evidence.durableReadStatus==='ready'&&evidence.durableResults.length===1&&
      evidence.durableResults[0].key===pendingKey&&evidence.durableResults[0].raw===raw&&
      evidence.durableResults[0].baseProfileRaw===walletRaw&&evidence.durableResults[0].state==='active',
      'export proves the unchanged active IndexedDB original');
    check(await js('window.__exportRequested===true&&('+exactState+')'),'export is local and does not change originals');
    observations.arithmetic={typedReason:true,unchangedWallet:true,reload:true,export:true,durableOriginal:true};
  }
  await finishCase();
  if(completedCases!==(process.argv.includes('--race-only')?1:4))throw Error('Fault case coverage incomplete');
  complete=true;
} catch (error) {
  const transport=finishSaveTransportMarker(error,caseName,phase,assertions);
  if(transport)console.error(transport);
  console.error('BODYFORGE_FINISH_SAVE_FAIL', error.stack || String(error));
  console.log('READBACK', JSON.stringify({ assertions, observations }));
  process.exitCode = 14;
} finally {
  if(chrome)try{await closeCase();}
  catch(error){console.error('QA_OWNED_CLEANUP FAIL',String(error.message).slice(0,200));process.exitCode=15;}
}
if(complete&&!process.exitCode)console.log('BODYFORGE_FINISH_SAVE_PASS',JSON.stringify({assertions,completedCases,observations}));
