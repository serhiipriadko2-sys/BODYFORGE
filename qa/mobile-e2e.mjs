import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {connectMobileCdp,waitForMobileCondition} from './mobile-cdp.mjs';
import { waitForOwnedBrowser, newOwnedPage, cleanupOwnedChrome, requirePreviewOrigin } from './owned-chrome.mjs';
import { waitForExpectedNavigation } from './owned-chrome.mjs';
import { mobileWalletProbeExpression, inspectMobileWalletFailureContext, mobileWalletFailureMarker, mobileInventoryEvidenceMarker } from './mobile-wallet-evidence.mjs';
import { createMobileFighter } from './mobile-fighter-creation.mjs';
import { waitForMobileWallet, verifyMobileWalletRefusal, collectMobileWalletTrace, runWithMobileWalletTraceCleanup } from './mobile-wallet-settlement.mjs';
import { installCreationRevisionTrace, summarizeCreationRevisionTrace } from './creation-revision-trace.mjs';
import { installProfileLockTrace, profileLockTraceRequested } from './profile-lock-trace.mjs';
import { installMobileLockTrace, summarizeMobileLockTrace } from './mobile-lock-trace.mjs';
import { mobileQueueSample, runMobileQueueWorker, beginMobileQueueObservation, summarizeMobileLockQueue, mobileQueueEvidenceMarker } from './mobile-lock-queue.mjs';
const workerSource='('+runMobileQueueWorker.toString()+')('+mobileQueueSample.toString()+')';
const summarizeWalletTrace=trace=>({...summarizeCreationRevisionTrace(trace?.revision),...summarizeMobileLockTrace(trace?.lock)});

const chromePath='C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const origin=process.env.BODYFORGE_QA_ORIGIN||'http://127.0.0.1:5173';
const profileLockTrace=profileLockTraceRequested(process.env);
const width=390, height=844;
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'bf-mobile-'));
const chrome=spawn(chromePath,[
  '--headless=new','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader',
  '--no-first-run','--no-default-browser-check','--remote-allow-origins=*',
  '--remote-debugging-address=127.0.0.1','--remote-debugging-port=0','--user-data-dir='+profile,
  '--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream',
  'about:blank',
],{stdio:'ignore'});
const sleep=(ms)=>new Promise(ok=>setTimeout(ok,ms));
let browser,socket,connection,pageLoads=0;
// Inspect actual resource pathnames in dev AND hashed production builds.
function downloadedPanels(){
  const paths=performance.getEntriesByType('resource').map(e=>new URL(e.name).pathname);
  const has=name=>paths.some(url=>url.endsWith('/src/components/'+name+'.tsx')||
    new RegExp('/assets/'+name+'-[\\w-]+\\.js$').test(url));
  return {catalog:has('ExerciseCatalog'),diagnostics:has('RuntimeDiagnosticsPanel'),
    controls:has('CameraControls'),dailyPlan:has('DailyPlanBoard')};
}
const downloadedPanelsExpression='('+downloadedPanels.toString()+')()';
function cdp(method,params={},options){
  return connection.request(method,params,options);
}
async function js(expression,options){
  const result=await cdp('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true},options);
  if(result.exceptionDetails)throw Error(result.exceptionDetails.exception?.description||result.exceptionDetails.text);
  return result.result.value;
}
async function until(expression,label,timeoutMs=20000){
  await waitForMobileCondition(budget=>js(expression,{timeoutMs:budget}),label,{timeoutMs});
}
async function read(expression){return JSON.parse(await js('JSON.stringify('+expression+')'));}
const mobileWalletExpression=mobileWalletProbeExpression;
async function waitMobileWallet(stage,expected,previous=null,trace=false){
  const observe=()=>js('('+inspectMobileWalletFailureContext.toString()+')('+JSON.stringify(expected)+','+JSON.stringify(previous)+')');
  const result=await waitForMobileWallet(observe,()=>js(mobileWalletExpression(expected)));
  if(result.settled){console.log('BF_MOBILE_WALLET_SETTLED',stage);return;}
  const context=await observe().catch(()=>result.context);
  const boundary=trace?summarizeWalletTrace(await js('window.__bfMobileWalletTrace?.snapshot()??null').catch(()=>null)):undefined;
  const diagnostic=mobileWalletFailureMarker(stage,result.status,context,boundary);
  if(diagnostic)console.error(diagnostic);
  if(profileLockTrace){
    const lockEvidence=await js('window.__bfProfileLockTrace?.snapshot()??null').catch(()=>null);
    console.error('BF_MOBILE_LOCK_TRACE',stage,JSON.stringify(lockEvidence));
  }
  throw Error('TIMEOUT exact mobile wallet receipt: '+stage);
}
async function withWalletTrace(stage,operation,capture=()=>{}){
  const reportCleanup=()=>console.error('BF_MOBILE_REVISION_CLEANUP_UNVERIFIED');
  try{
    check(await js('(async()=>{if(window.__bfMobileWalletTrace)return false;const queue=await ('+beginMobileQueueObservation.toString()+')('+JSON.stringify(workerSource)+');let revision;try{revision=('+installCreationRevisionTrace.toString()+')(globalThis,true);const lock=('+installMobileLockTrace.toString()+')();window.__bfMobileWalletTrace={snapshot:()=>({revision:revision.snapshot(),lock:lock.snapshot()}),openReceiptProbe:revision.openReceiptProbe,queue:async()=>({raw:await queue.stop(),interval:lock.interval?.()??null}),restore:()=>{let a=false;try{a=lock.restore()}finally{try{const b=revision.restore();a=a&&b}finally{queue.close()}}return a}};return true}catch(error){try{revision?.restore()}finally{queue.close()}throw error}})()'),
      stage+' isolated revision observation installed');
  }catch(error){reportCleanup();throw error;}
  await runWithMobileWalletTraceCleanup(operation,async()=>{
    const trace=await js('('+collectMobileWalletTrace.toString()+')()').catch(()=>null);
    const boundary=summarizeWalletTrace(trace);
    capture(boundary);
    console.log('BF_MOBILE_REVISION_BOUNDARY',stage,JSON.stringify(boundary));
    const queue=summarizeMobileLockQueue(trace?.queue?.raw,trace?.queue?.interval);
    console.log('BF_MOBILE_QUEUE_OBSERVATION',stage,JSON.stringify(queue));
    if(trace?.restored!==true)throw Error('Mobile wallet revision observation cleanup unverified');
    if(profileLockTrace){
      const lockEvidence=await js('window.__bfProfileLockTrace?.snapshot()??null').catch(()=>null);
      console.log('BF_MOBILE_LOCK_OBSERVATION',stage,JSON.stringify(lockEvidence));
    }
    const evidence=mobileQueueEvidenceMarker(stage,queue);
    if(evidence)console.log(evidence);
    const inventory=mobileInventoryEvidenceMarker(stage,trace?.revision?.inventory);
    if(inventory)console.log(inventory);
  },reportCleanup);
}
async function tracedWalletAction(stage,selector,expected,previous){
  await withWalletTrace(stage,async()=>{
    await click(selector);
    await waitMobileWallet(stage,expected,previous,true);
  });
}
async function reloadApp(touchSelector){
  const previous=pageLoads;
  if(touchSelector){
    const point=await js("(()=>{const r=document.querySelector("+JSON.stringify(touchSelector)+").getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}})()");
    await cdp('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]});
    await cdp('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  }else await cdp('Page.reload',{ignoreCache:true});
  await waitForMobileCondition(()=>pageLoads>previous,'new document load',{timeoutMs:30000,pollMs:80});
  await until('!!document.querySelector(".app-shell .mobile-nav button:nth-child(3)")','profile hydrated and navigation ready after reload',30000);
}
async function screenshot(name){
  const shot=await cdp('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
  const directory=process.env.BODYFORGE_QA_ARTIFACT_DIR||os.tmpdir();
  fs.mkdirSync(directory,{recursive:true});
  const file=path.join(directory,name);
  fs.writeFileSync(file,Buffer.from(shot.data,'base64'));
  console.log('SHOT',file,fs.statSync(file).size);
}
function check(ok,message){if(!ok)throw Error('FAIL '+message);console.log('PASS',message);}
async function click(selector){
  const target='document.querySelector('+JSON.stringify(selector)+')';
  // Check readiness and dispatch in the same page task. A false result
  // means no click occurred; a lost CDP response must still fail immediately.
  await until('(()=>{const el='+target+';if(!el?.isConnected||el.disabled)return false;el.click();return true})()',
    'enabled '+selector);
  console.log('PASS', 'click '+selector);
  await sleep(300);
}
async function snapshot(){
 return await read("({screen:document.querySelector('.app-shell')?.dataset.screen,scroll:document.documentElement.scrollWidth,viewport:innerWidth,setup:!!document.querySelector('#onboarding'), coins:JSON.parse(localStorage.getItem('bodyforge:pilot:v1')||'{}').coins,game:JSON.parse(localStorage.getItem('bodyforge:pilot:v1')||'{}').game,three:[...document.querySelectorAll('[data-3d-status]')].map(x=>x.dataset['3dStatus'])})");
}
try{
  if (process.env.BODYFORGE_QA_EXPECT_ENTRY_SHA256) {
    await requirePreviewOrigin(origin, process.env.BODYFORGE_QA_EXPECT_ENTRY_SHA256);
  }
  browser=await waitForOwnedBrowser(profile, chrome);
  const target=await newOwnedPage(browser);
  socket=new WebSocket(target.webSocketDebuggerUrl);
  connection=await connectMobileCdp(socket,{report:marker=>console.error(marker)});
  connection.listeners.set('Page.loadEventFired',()=>{pageLoads++});
  connection.listeners.set('Runtime.exceptionThrown',params=>console.log('BROWSER_EXCEPTION',(params?.exceptionDetails?.exception?.description||params?.exceptionDetails?.text||'').slice(0,270)));
  connection.listeners.set('Runtime.consoleAPICalled',params=>{
    if(params?.type==='error')console.log('BROWSER_ERROR',JSON.stringify(params.args?.map(a=>a.value??a.description).slice(0,2)).slice(0,440));
  });
  await cdp('Runtime.enable');await cdp('Page.enable');await cdp('Network.enable');
  // Disposable fake Wake Lock: prove the actual app requests and releases it.
  // No system-wide settings or the owner's real screen state are changed.
  await cdp('Page.addScriptToEvaluateOnNewDocument',{source:`
    window.__bfWakeLog = {requests: 0, releases: 0};
    Object.defineProperty(navigator, 'wakeLock', {configurable: true, value: {
      request: async (type) => {
        if (type !== 'screen') throw Error('Unexpected Wake Lock request');
        window.__bfWakeLog.requests++;
        let released = false;
        return {release: async () => {
          if (!released) { released = true; window.__bfWakeLog.releases++; }
        }};
      },
    }});
  `});
  await cdp('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:true});
  // Observe only the disposable origin; the application does not acquire a new lock.
  if(profileLockTrace)await cdp('Page.addScriptToEvaluateOnNewDocument',{source:'if(location.origin==='+JSON.stringify(origin)+'){window.__bfProfileLockTrace=('+installProfileLockTrace.toString()+')();}'});
  await cdp('Page.navigate',{url:origin+'/'});
  await cdp('Page.bringToFront');
  await until("document.visibilityState==='visible'", 'owned onboarding tab visible');
  // A cold lazy chunk can take longer than a fixed sleep under CPU/GPU load.
  // Wait for a terminal 3D status; fallback still fails the active-WebGL check.
  await until("!!document.querySelector('#onboarding [data-3d-status]')",'initial 3D character');
  let s=await snapshot();
  console.log('INITIAL',JSON.stringify(s).slice(0,470));
  check(s.setup&&s.scroll<=width,'fresh mobile onboarding no overflow');
  check(s.three.includes('active'),'WebGL 3D hero active');
  const initialPanels = await js(downloadedPanelsExpression);
  check(!initialPanels.catalog && !initialPanels.diagnostics && !initialPanels.controls,
    'training-only panels are not downloaded on mobile home');
  check(!initialPanels.dailyPlan,'removed daily-plan editor is not downloaded on mobile onboarding');
  let photoHuman=false;
  for(let i=0;i<70;i++){
    photoHuman=await js("document.querySelector('#onboarding [data-avatar-source]')?.dataset.avatarSource==='cc0'");
    if(photoHuman)break;
    await sleep(200);
  }
  check(photoHuman,'licensed anatomical CC0 human 3D loaded instead of procedural fallback');
  // Model readiness and IntersectionObserver's visibility notification are independent.
  const onboardingCanvas = "document.querySelector('#onboarding canvas')";
  await until(`(() => {
    const bounds = ${onboardingCanvas}?.getBoundingClientRect();
    return !document.hidden && bounds?.width > 0 && bounds.height > 0 &&
      bounds.top < innerHeight && bounds.bottom > 0 &&
      bounds.left < innerWidth && bounds.right > 0;
  })()`, 'onboarding canvas intersects the visible viewport', 6000);
  await until(onboardingCanvas + "?.dataset.renderLoop==='on-demand'", 'visible onboarding 3D renderer in on-demand mode', 6000);
  check(await js(onboardingCanvas + "?.dataset.renderLoop==='on-demand'"),
    'visible static 3D hero uses on-demand GPU rendering without an idle animation loop');
  await js("document.querySelector('#onboarding canvas').style.display='none'");
  await until("document.querySelector('#onboarding canvas')?.dataset.renderLoop==='paused'", 'hidden 3D rendering suspended', 4500);
  check(await js("document.querySelector('#onboarding canvas')?.dataset.renderLoop==='paused'"),
    'off-screen or hidden avatar suspends rendering');
  await js("document.querySelector('#onboarding canvas').style.removeProperty('display')");
  await until("document.querySelector('#onboarding canvas')?.dataset.renderLoop==='on-demand'", 'visible 3D redraw enabled', 4500);
  check(await js("document.querySelector('#onboarding canvas')?.dataset.renderLoop==='on-demand'"),
    'avatar redraws after returning to the screen without perpetual RAF');
  await screenshot('bf-qa-mobile-setup.png');
  // First launch: tapping Camera before fighter setup must not silently jump
  // to the home screen. The user should see why they cannot train yet.
  await click('.mobile-nav button:nth-child(2)');
  await until("!!document.querySelector('#challenge .bf-catalog-trigger') && !!document.querySelector('#challenge .perf-toggle')", 'training panels loaded', 6000);
  const requestedPanels = await js(downloadedPanelsExpression);
  check(requestedPanels.catalog && requestedPanels.diagnostics && requestedPanels.controls,
    'training-only panels are downloaded after opening the camera tab');
  await click('#challenge .primary-button');
  const notCreated=await read("({screen:document.querySelector('.app-shell').dataset.screen,error:document.querySelector('.camera-error[role=alert]')?.textContent||'',cta:document.querySelector('#challenge .primary-button')?.textContent||''})");
  console.log('NO_FIGHTER_CAMERA',JSON.stringify(notCreated));
  check(notCreated.screen==='challenge'&&notCreated.error.includes('создай бойца')&&notCreated.cta.includes('СОЗДАТЬ БОЙЦА'),
    'camera stays open and offers fighter creation instead of redirecting');
  await click('#challenge .primary-button');
  const returned=await snapshot();
  check(returned.screen==='dashboard'&&returned.setup,'explicit fighter creation button returns to onboarding');
  await withWalletTrace('fighter-create',()=>createMobileFighter({
    cdp,js,until,check,report:message=>console.error(message),
    readBoundary:async()=>summarizeWalletTrace(await js('window.__bfMobileWalletTrace?.snapshot()??null').catch(()=>null)),
  }));
  // Missions belong to Forge; steps belong to Camera.
  const profileBeforeNavigation=await js("localStorage.getItem('bodyforge:pilot:v1')");
  await click('.mobile-nav button:nth-child(2)');
  await until("document.querySelector('.app-shell')?.dataset.screen==='challenge' && document.querySelector('#quests')?.getClientRects().length===0 && document.querySelector('#step-log')?.getClientRects().length>0",
    'Camera shows manual steps but not Forge missions');
  check(await js("document.querySelector('#daily-plan')===null"),'removed daily-plan card is absent from the mobile DOM');
  check(!(await js(downloadedPanelsExpression)).dailyPlan,'removed daily-plan chunk is never downloaded');
  check(await js("localStorage.getItem('bodyforge:pilot:v1')")===profileBeforeNavigation,
    'opening Camera without the removed plan does not rewrite progression');
  s=await snapshot();
  console.log('CREATED',JSON.stringify(s).slice(0,440));
  check(!s.setup&&s.game?.created&&s.game.build==='solid','fighter creation persisted');
  // Backup controls live on the separate FAQ tab in the current navigation.
  await click('.mobile-nav button:nth-child(6)');
  await until("document.querySelector('.app-shell')?.dataset.screen==='settings'", 'FAQ tab visible');
  // The local backup is opt-in. Prepare asynchronously, then download from a
  // second direct click; inspect only this disposable browser's fake export.
  await until("!!document.querySelector('#progress-backup [data-action=prepare-progress]:not(:disabled)')", 'backup panel ready', 12000);
  const beforeBackup = await js("localStorage.getItem('bodyforge:pilot:v1')");
  // Capacity observation is explicit and read-only. Pad only this disposable origin.
  const capacityBytes = await js("(()=>{localStorage.setItem('bf-qa-capacity-pad','x'.repeat(1600*1024));window.__bfCapacityBefore=Object.keys(localStorage).sort().map(k=>[k,localStorage.getItem(k)]);window.__bfPersistCalls=0;Object.defineProperty(navigator.storage,'persist',{configurable:true,value:async()=>{window.__bfPersistCalls++;return false}});return window.__bfCapacityBefore.reduce((n,[k,v])=>n+2*(k.length+v.length),0)})()");
  await js("document.querySelector('.progress-storage-capacity').open=true;true");
  await click('[data-action=measure-storage-capacity]');
  await until("document.querySelector('[data-storage-capacity]')?.dataset.storageCapacity==='observed'", 'storage observation complete', 10000);
  check(await js("document.querySelector('[data-capacity-warning]')?.dataset.capacityWarning==='advisory'&&Number(document.querySelector('[data-local-storage-bytes]')?.dataset.localStorageBytes)==="+capacityBytes),
    'storage panel measures observed string size and displays advisory warning');
  check(await js("JSON.stringify(Object.keys(localStorage).sort().map(k=>[k,localStorage.getItem(k)]))===JSON.stringify(window.__bfCapacityBefore)&&window.__bfPersistCalls===0"),
    'capacity check performs no local mutation or persistence request');
  await js("(()=>{localStorage.removeItem('bf-qa-capacity-pad');delete window.__bfCapacityBefore;window.dispatchEvent(new StorageEvent('storage',{key:'bf-qa-capacity-pad',newValue:null}));return true})()");
  await until("document.querySelector('[data-storage-capacity]')?.dataset.storageCapacity==='idle'", 'capacity invalidated after external change');
  await click('[data-action=measure-storage-capacity]');
  await until("document.querySelector('[data-capacity-warning]')?.dataset.capacityWarning==='none'", 'new low-usage observation');
  check(await js("localStorage.getItem('bf-qa-capacity-pad')===null&&window.__bfPersistCalls===0"),'refresh reports new observation without claiming quota');
  await js("document.querySelector('.progress-storage-capacity').open=false;true");

  await js(`(()=>{
    const actualUrl = URL.createObjectURL.bind(URL);
    const actualClick = HTMLAnchorElement.prototype.click;
    window.__bfExportBlobs = new Map();
    URL.createObjectURL = (blob) => {
      const uri = actualUrl(blob);
      if (blob.type.includes('application/json') || blob.type==='application/gzip') window.__bfExportBlobs.set(uri, blob);
      return uri;
    };
    HTMLAnchorElement.prototype.click = function() {
      if (this.download.startsWith('bodyforge-backup-')) {
        const sample={filename:this.download,blob:window.__bfExportBlobs.get(this.href)};
        if(this.download.endsWith('.gz'))window.__bfArchiveSample=sample;
        else window.__bfExportSample=sample;
        return;
      }
      return actualClick.call(this);
    };
    return true;
  })()`);
  await click('#progress-backup [data-action=prepare-progress]');
  await until("document.querySelector('#progress-backup')?.dataset.backupStage==='ready'", 'backup data assembled', 12000);
  check(!!(await js("document.querySelector('#progress-backup .progress-install-help summary')?.textContent.includes('УСТАНОВИТЬ')")),
    'mobile app offers an accessible install guide');
  await js("window.dispatchEvent(new StorageEvent('storage', {key:'bodyforge:avatar-look:v1',newValue:'changed-in-another-tab'}));true");
  await sleep(240);
  console.log('BACKUP_CROSS_TAB_STATE',JSON.stringify(await read("({stage:document.querySelector('#progress-backup')?.dataset.backupStage,message:document.querySelector('#progress-backup .progress-backup-actions [role=status]')?.textContent||'',exists:!!document.querySelector('#progress-backup')})")));
  // React may already be in 'idle' while an earlier profile revision settles.
  // Wait for the actual cross-tab warning before asserting invalidation.
  await until("document.querySelector('#progress-backup .progress-backup-actions [role=status]')?.textContent.includes('другой вкладке')", 'cross-tab stale-backup warning rendered', 4000);
  check(await js("document.querySelector('#progress-backup')?.dataset.backupStage==='idle'"),
    'changed settings invalidate a prepared download');
  await click('#progress-backup [data-action=prepare-progress]');
  await until("document.querySelector('#progress-backup')?.dataset.backupStage==='ready'", 'refreshed backup assembled', 12000);
  check(await js("document.querySelector('[data-backup-capacity]')?.dataset.backupCapacity==='within-limit'&&Number(document.querySelector('[data-backup-bytes]')?.dataset.backupBytes)>0"),
    'prepared file exposes its measured byte size and capacity classification');
  await click('#progress-backup [data-action=download-progress]');
  const saved = JSON.parse(await js(`(async()=>{
    const sample = window.__bfExportSample;
    const value = JSON.parse(await sample.blob.text());
    return JSON.stringify({name:sample.filename,format:value.exportFormat,version:value.exportSchemaVersion,
      rawProfile:value.storedProfileRaw,lookStatus:value.auxiliaryReadStatus?.avatarLook,
      profileQuarantineStatus:value.profileQuarantineReadStatus,
      profileQuarantineCount:value.storedProfileQuarantineRaw?.length,
      durableStatus:value.durableReadStatus, complete:value.complete});
  })()`));
  check(saved.name.startsWith('bodyforge-backup-') && saved.format==='bodyforge-manual-backup'
    && saved.version===1 && saved.rawProfile===beforeBackup && saved.lookStatus==='ready'
    && saved.profileQuarantineStatus==='ready' && saved.profileQuarantineCount===0,
    'two-click local backup preserves the actual profile and settings');
  check((await js("localStorage.getItem('bodyforge:pilot:v1')"))===beforeBackup,
    'export does not rewrite user progress or rewards');
  // Inspect the actual exported Blob using a local File input; never upload or
  // restore it. Exercise success, broken JSON and a moving-source warning.
  await js("document.querySelector('#progress-backup-file-checker').open=true;true");
  await js(`(async()=>{
    const blob=window.__bfExportSample.blob;
    const input=document.querySelector('[data-action=inspect-progress-file]');
    const transfer=new DataTransfer();
    transfer.items.add(new File([blob], 'saved-bodyforge.json', {type:'application/json'}));
    input.files=transfer.files;
    input.dispatchEvent(new Event('change', {bubbles:true}));
    return true;
  })()`);
  await until("document.querySelector('#progress-backup-file-checker')?.dataset.inspectionState==='readable'",
    'downloaded backup inspection succeeds', 10000);
  check(!!(await js("document.querySelector('#progress-backup-file-checker [role=status]')?.textContent.includes('Структура резервной копии BODYFORGE проверена')")),
    'manual selected-file inspection confirms structure without claiming a restore');
  // GZIP is an optional exact wrapper around the same v1 backup.
  await click('[data-action=prepare-progress]');
  await until("document.querySelector('#progress-backup')?.dataset.backupStage==='ready'",'gzip source prepared',12000);
  const archiveSourceBytes = await js("Number(document.querySelector('[data-backup-bytes]').dataset.backupBytes)");
  await click('[data-action=prepare-progress-archive]');
  await until("document.querySelector('[data-archive-stage]')?.dataset.archiveStage==='ready'",'gzip round trip verified',20000);
  const archiveBytes = await js("Number(document.querySelector('[data-archive-bytes]').dataset.archiveBytes)");
  check(archiveBytes>0&&archiveBytes<archiveSourceBytes,'gzip is smaller than the prepared JSON');
  await click('[data-action=download-progress-archive]');
  const archiveSample = await js("(async()=>{const s=window.__bfArchiveSample;const text=await new Response(s.blob.stream().pipeThrough(new DecompressionStream('gzip'))).text();const p=JSON.parse(text);return {name:s.filename,bytes:s.blob.size,sourceBytes:new Blob([text]).size,primary:p.storedProfileRaw,version:p.exportSchemaVersion,complete:p.complete}})()");
  check(archiveSample.name.endsWith('.json.gz')&&archiveSample.bytes===archiveBytes&&archiveSample.sourceBytes===archiveSourceBytes&&archiveSample.primary===beforeBackup&&archiveSample.version===1&&archiveSample.complete,'actual GZIP download preserves exact profile evidence');
  console.log('GZIP_SAMPLE',JSON.stringify({sourceBytes:archiveSourceBytes,archiveBytes}));
  await js("(()=>{const input=document.querySelector('[data-action=inspect-progress-file]'),dt=new DataTransfer();dt.items.add(new File([window.__bfArchiveSample.blob],'backup.json.gz',{type:'application/gzip'}));input.files=dt.files;input.dispatchEvent(new Event('change',{bubbles:true}));return true})()");
  await until("document.querySelector('[data-import-preview]')?.dataset.importPreview==='preview-ready'",'selected gzip preview ready',10000);
  check(await js("document.querySelector('#progress-backup-file-checker').dataset.inspectionState==='readable'"),'selected gzip uses the existing strict comparison');
  await js("(async()=>{const data=new Uint8Array(await window.__bfArchiveSample.blob.arrayBuffer());data[data.length-8]^=1;const input=document.querySelector('[data-action=inspect-progress-file]'),dt=new DataTransfer();dt.items.add(new File([data],'corrupt.json.gz',{type:'application/gzip'}));input.files=dt.files;input.dispatchEvent(new Event('change',{bubbles:true}));return true})()");
  await until("document.querySelector('#progress-backup-file-checker')?.dataset.inspectionState==='invalid'",'corrupt gzip rejected',10000);
  check(await js("!document.querySelector('[data-import-preview]')&&localStorage.getItem('bodyforge:pilot:v1')!==null"),'corrupt archive exposes no comparison');
  check(await js("localStorage.getItem('bodyforge:pilot:v1')")===beforeBackup,'gzip export and inspection never rewrite the wallet');
  // A stale prepared archive must be invalidated just like the JSON.
  await click('[data-action=prepare-progress]');
  await until("document.querySelector('#progress-backup')?.dataset.backupStage==='ready'",'stale test source ready',12000);
  await click('[data-action=prepare-progress-archive]');
  await until("document.querySelector('[data-archive-stage]')?.dataset.archiveStage==='ready'",'stale test archive ready',20000);
  await js("window.dispatchEvent(new StorageEvent('storage',{key:'bodyforge:avatar-look:v1'}));true");
  await until("document.querySelector('#progress-backup')?.dataset.backupStage==='idle'&&!document.querySelector('[data-action=download-progress-archive]')",'archive invalidated by another tab');
  check(await js("!document.querySelector('[data-action=download-progress-archive]')"),'stale gzip is not offered for download');

  await js(`(()=>{
    const input=document.querySelector('[data-action=inspect-progress-file]');
    const transfer=new DataTransfer();
    transfer.items.add(new File(['{broken backup'], 'broken.json', {type:'application/json'}));
    input.files=transfer.files;
    input.dispatchEvent(new Event('change', {bubbles:true}));
    return true;
  })()`);
  await until("document.querySelector('#progress-backup-file-checker')?.dataset.inspectionState==='invalid'",
    'invalid local JSON detected', 10000);
  // Validate the rejected-file contract, not the old inspector's error wording.
  const rejectedBackup=await read("(()=>{const panel=document.querySelector('#progress-backup-file-checker'),notice=panel?.querySelector('[data-inspection-result]');return {state:panel?.dataset.inspectionState,result:notice?.dataset.inspectionResult,message:notice?.textContent?.trim(),hasPreview:!!panel?.querySelector('[data-import-preview]'),primary:localStorage.getItem('bodyforge:pilot:v1')}})()");
  check(rejectedBackup.state==='invalid' && rejectedBackup.result==='invalid' &&
    !!rejectedBackup.message && !rejectedBackup.hasPreview,
    'broken backup is rejected with no verified comparison');
  check(rejectedBackup.primary===beforeBackup,
    'rejecting malformed backup preserves exact wallet and reward history');
  await js(`(async()=>{
    const payload=JSON.parse(await window.__bfExportSample.blob.text());
    payload.complete=false;
    payload.sourcesChangedDuringRead=true;
    const input=document.querySelector('[data-action=inspect-progress-file]');
    const transfer=new DataTransfer();
    transfer.items.add(new File([JSON.stringify(payload)],'stale.json',{type:'application/json'}));
    input.files=transfer.files;
    input.dispatchEvent(new Event('change', {bubbles:true}));
    return true;
  })()`);
  await until("document.querySelector('#progress-backup-file-checker')?.dataset.inspectionState==='incomplete'",
    'outdated export detected', 10000);
  check(!!(await js("document.querySelector('#progress-backup-file-checker [role=status]')?.textContent.includes('изменялись во время экспорта')")),
    'cross-tab race is never presented as a complete backup');
  check((await js("localStorage.getItem('bodyforge:pilot:v1')"))===beforeBackup,
    'inspecting downloaded, broken or stale backup never rewrites wallet and rewards');

  // Read-only preview on a synthetic settled history in this disposable profile.
  const checkpointSeed=await js("(async()=>{const k='bodyforge:pilot:v1';return navigator.locks.request(k+':write',()=>navigator.locks.request(k+':durable-write',{mode:'exclusive'},async()=>{const db=await new Promise((res,rej)=>{const r=indexedDB.open('bodyforge:durable-results:v1',1);r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error)});try{const rows=Array.from({length:4},(_,i)=>({schemaVersion:1,key:k+':result:qa-checkpoint-'+i,raw:JSON.stringify({opaqueTest:i}),baseProfileRaw:'checkpoint history '.repeat(1024),state:'settled'}));await new Promise((res,rej)=>{const tx=db.transaction('results','readwrite',{durability:'strict'});for(const row of rows)tx.objectStore('results').add(row);tx.oncomplete=res;tx.onabort=tx.onerror=()=>rej(Error('checkpoint fixture failed'))});return rows.length}finally{db.close()}}))})()");
  check(checkpointSeed===4,'disposable journal includes four exact repeated checkpoint snapshots');
  await js("(async()=>{window.__bfCheckpointBefore=await new Promise((resolve,reject)=>{const open=indexedDB.open('bodyforge:durable-results:v1',1);open.onerror=()=>reject(open.error);open.onsuccess=()=>{const db=open.result,tx=db.transaction('results','readonly'),r=tx.objectStore('results').getAll();tx.oncomplete=()=>{db.close();resolve(JSON.stringify(r.result))};tx.onabort=tx.onerror=()=>{db.close();reject(tx.error)}}});return true})()");
  await click('[data-action=prepare-progress]');
  await until("document.querySelector('#progress-backup')?.dataset.backupStage==='ready'",'checkpoint source prepared',12000);
  await js("document.querySelector('[data-checkpoint-preview]').open=true;true");
  await click('[data-action=estimate-journal-checkpoints]');
  await until("document.querySelector('[data-checkpoint-preview]')?.dataset.checkpointPreview==='ready'",'checkpoint preview measured',20000);
  const measured=await js("(()=>{const size=document.querySelector('[data-checkpoint-original]');return {sample:Number(document.querySelector('[data-checkpoint-sample]').dataset.checkpointSample),original:Number(size.dataset.checkpointOriginal),packed:Number(size.dataset.checkpointPacked)}})()");
  check(measured.sample===4&&measured.packed<measured.original,'UI reports bounded actual checkpoint sample savings');
  console.log('CHECKPOINT_UI_SAMPLE',JSON.stringify(measured));
  check(await js("(async()=>{const rows=await new Promise((resolve,reject)=>{const open=indexedDB.open('bodyforge:durable-results:v1',1);open.onerror=()=>reject(open.error);open.onsuccess=()=>{const db=open.result,tx=db.transaction('results','readonly'),r=tx.objectStore('results').getAll();tx.oncomplete=()=>{db.close();resolve(JSON.stringify(r.result))};tx.onabort=tx.onerror=()=>{db.close();reject(tx.error)}}});return rows===window.__bfCheckpointBefore})()")&&await js("localStorage.getItem('bodyforge:pilot:v1')")===beforeBackup,'checkpoint estimate preserves exact journal and wallet');
  await js("window.dispatchEvent(new StorageEvent('storage',{key:'bodyforge:avatar-look:v1'}));true");
  await until("document.querySelector('#progress-backup')?.dataset.backupStage==='idle'&&!document.querySelector('[data-checkpoint-preview]')",'stale checkpoint preview invalidated');
  check(await js("!document.querySelector('[data-checkpoint-preview]')"),'stale checkpoint estimate not presented as current');
  await js("(async()=>{const k='bodyforge:pilot:v1';return navigator.locks.request(k+':write',()=>navigator.locks.request(k+':durable-write',{mode:'exclusive'},async()=>{const db=await new Promise((res,rej)=>{const r=indexedDB.open('bodyforge:durable-results:v1',1);r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error)});try{await new Promise((res,rej)=>{const tx=db.transaction('results','readwrite',{durability:'strict'});for(let i=0;i<4;i++)tx.objectStore('results').delete(k+':result:qa-checkpoint-'+i);tx.oncomplete=res;tx.onabort=tx.onerror=()=>rej(Error('checkpoint fixture cleanup failed'))});delete window.__bfCheckpointBefore;return true}finally{db.close()}}))})()");
  // Oversized opaque IndexedDB evidence; only the disposable QA origin is seeded.
  const largeFixture = await js("(async()=>{const k='bodyforge:pilot:v1';return navigator.locks.request(k+':write',()=>navigator.locks.request(k+':durable-write',{mode:'exclusive'},async()=>{const db=await new Promise((res,rej)=>{const r=indexedDB.open('bodyforge:durable-results:v1',1);r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error)});try{const row={schemaVersion:1,key:k+':result:qa-large-evidence',raw:'{}',baseProfileRaw:'я'.repeat(8*1024*1024),state:'quarantined'};await new Promise((res,rej)=>{const tx=db.transaction('results','readwrite',{durability:'strict'});tx.objectStore('results').add(row);tx.oncomplete=res;tx.onabort=tx.onerror=()=>rej(Error('large fixture failed'))});return row.baseProfileRaw.length}finally{db.close()}}))})()");
  check(largeFixture===8*1024*1024,'disposable journal contains oversized multibyte evidence');
  await click('[data-action=prepare-progress]');
  await until("document.querySelector('[data-backup-capacity]')?.dataset.backupCapacity==='oversize'",'oversize prepared warning',20000);
  check(await js("Number(document.querySelector('[data-backup-bytes]')?.dataset.backupBytes)>16*1024*1024&&document.querySelector('[data-action=download-progress]')?.textContent.includes('ДЛЯ РАЗБОРА')&&document.querySelector('[data-backup-status]')?.textContent.includes('Не очищай')"),
    'oversize evidence download is not presented as an inspectable backup');
  await click('[data-action=prepare-progress-archive]');
  await until("document.querySelector('[data-archive-stage]')?.dataset.archiveStage==='ready'",'oversized gzip evidence prepared',30000);
  check(await js("document.querySelector('[data-action=download-progress-archive]').textContent.includes('ДЛЯ РАЗБОРА')&&Number(document.querySelector('[data-archive-bytes]').dataset.archiveBytes)<16*1024*1024"),'small gzip still warns about oversized inflated JSON');
  await click('[data-action=download-progress-archive]');
  const gzipEvidence=await js("(async()=>{const s=window.__bfArchiveSample,text=await new Response(s.blob.stream().pipeThrough(new DecompressionStream('gzip'))).text(),p=JSON.parse(text),row=p.durableResults.find(x=>x.key==='bodyforge:pilot:v1:result:qa-large-evidence');return {bytes:s.blob.size,sourceBytes:new Blob([text]).size,exact:row?.baseProfileRaw==='я'.repeat(8*1024*1024)&&p.storedProfileRaw!==null}})()");
  check(gzipEvidence.exact&&gzipEvidence.sourceBytes>16*1024*1024&&gzipEvidence.bytes<gzipEvidence.sourceBytes,'oversize gzip preserves original journal evidence');
  console.log('GZIP_LARGE_SAMPLE',JSON.stringify(gzipEvidence));
  await js("(()=>{const input=document.querySelector('[data-action=inspect-progress-file]'),dt=new DataTransfer();dt.items.add(new File([window.__bfArchiveSample.blob],'large.json.gz',{type:'application/gzip'}));input.files=dt.files;input.dispatchEvent(new Event('change',{bubbles:true}));return true})()");
  await until("document.querySelector('#progress-backup-file-checker')?.dataset.inspectionState==='invalid'",'inflated gzip over limit rejected',20000);
  check(await js("document.querySelector('[data-inspection-result]').textContent.includes('Распакованный JSON')&&!document.querySelector('[data-import-preview]')"),'gzip cannot bypass the decoded size limit');
  await click('[data-action=prepare-progress]');
  await until("document.querySelector('[data-backup-capacity]')?.dataset.backupCapacity==='oversize'",'plain evidence remains available',20000);

  await click('[data-action=download-progress]');
  const largeExport = await js("(async()=>{const sample=window.__bfExportSample,value=JSON.parse(await sample.blob.text());const row=value.durableResults.find(r=>r.key==='bodyforge:pilot:v1:result:qa-large-evidence');return {name:sample.filename,size:sample.blob.size,rawPreserved:row?.raw==='{}'&&row?.baseProfileRaw==='я'.repeat(8*1024*1024),profile:value.storedProfileRaw}})()");
  check(largeExport.name.startsWith('bodyforge-backup-evidence-')&&largeExport.size>16*1024*1024&&largeExport.rawPreserved&&largeExport.profile===beforeBackup,
    'large export retains exact original evidence and unchanged wallet');
  await js("(()=>{const input=document.querySelector('[data-action=inspect-progress-file]'),transfer=new DataTransfer();transfer.items.add(new File([window.__bfExportSample.blob],'large-evidence.json',{type:'application/json'}));input.files=transfer.files;input.dispatchEvent(new Event('change',{bubbles:true}));return true})()");
  await until("document.querySelector('#progress-backup-file-checker')?.dataset.inspectionState==='invalid'",'oversize import preflight rejected',10000);
  check(await js("!document.querySelector('[data-import-preview]')&&document.querySelector('[data-inspection-result]')?.textContent.includes('16 МБ')"),'actual selected oversize file is refused before import');
  await js("(async()=>{const k='bodyforge:pilot:v1';return navigator.locks.request(k+':write',()=>navigator.locks.request(k+':durable-write',{mode:'exclusive'},async()=>{const db=await new Promise((res,rej)=>{const r=indexedDB.open('bodyforge:durable-results:v1',1);r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error)});try{await new Promise((res,rej)=>{const tx=db.transaction('results','readwrite',{durability:'strict'});tx.objectStore('results').delete(k+':result:qa-large-evidence');tx.oncomplete=res;tx.onabort=tx.onerror=()=>rej(Error('fixture cleanup failed'))});window.__bfExportBlobs.clear();delete window.__bfExportSample;delete window.__bfArchiveSample;return true}finally{db.close()}}))})()");
  check(await js("localStorage.getItem('bodyforge:pilot:v1')")===beforeBackup,'large backup and rejected import never rewrite the wallet');
  await cdp('Emulation.setDeviceMetricsOverride',{width:320,height:740,deviceScaleFactor:1,mobile:true});
  await sleep(300);
  const narrowBackup=await read("(()=>{const card=document.querySelector('#progress-backup');card.scrollIntoView({block:'start',behavior:'instant'});const box=card.querySelector('[data-action=inspect-progress-file]').getBoundingClientRect();return {width:innerWidth,scroll:document.documentElement.scrollWidth,inputRight:box.right,inputLeft:box.left}})()");
  check(narrowBackup.width===320&&narrowBackup.scroll<=320&&narrowBackup.inputRight<=321&&narrowBackup.inputLeft>=-1,
    'backup JSON file picker fits a narrow 320px phone without horizontal overflow');
  await screenshot('bf-qa-mobile-backup-json-inspection.png');
  await cdp('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:true});
  await click('.mobile-nav button:nth-child(1)');
  await until("document.querySelector('.app-shell')?.dataset.screen==='dashboard'", 'home tab visible');
  await js("document.querySelector('.dashboard-player')?.scrollIntoView({block:'start',behavior:'instant'});true");
  await sleep(260);
  const premium=await read("({player:!!document.querySelector('.dashboard-player'),dark:!!document.querySelector('link[href*=premium]')||getComputedStyle(document.body).backgroundColor,firstRect:document.querySelector('.character-card')?.getBoundingClientRect().top})");
  console.log('PREMIUM_HOME',JSON.stringify(premium));
  check(premium.player && premium.firstRect>0,'home has real fighter status and 3D hero');
  const primaryCta=await read("(()=>{const c=document.querySelector('.dashboard-player .profile-training-cta')?.getBoundingClientRect(),n=document.querySelector('.mobile-nav')?.getBoundingClientRect();return {visible:!!c,withinViewport:!!c&&!!n&&c.top>=0&&c.bottom<n.top,bodyBg:getComputedStyle(document.body).backgroundColor}})()");
  check(primaryCta.visible&&primaryCta.withinViewport&&primaryCta.bodyBg==='rgb(10, 16, 24)',
    'training CTA visible above bottom navigation on configurable dark home');
  await screenshot('bf-qa-mobile-home-premium.png');
  await cdp('Emulation.setDeviceMetricsOverride',{width:360,height:800,deviceScaleFactor:1,mobile:true});
  await sleep(280);
  const compact=await read("(()=>{const c=document.querySelector('.dashboard-player .profile-training-cta')?.getBoundingClientRect(),n=document.querySelector('.mobile-nav')?.getBoundingClientRect();return {viewport:innerWidth,scroll:document.documentElement.scrollWidth,cta:!!c&&!!n&&c.bottom<n.top}})()");
  check(compact.viewport===360&&compact.scroll<=360&&compact.cta,'360 px first screen keeps training button visible and has no horizontal overflow');
  await screenshot('bf-qa-mobile-home-360-premium.png');
  await cdp('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:true});
  await sleep(280);
  await click('.mobile-nav button:nth-child(3)');
  const nav=await read("({screen:document.querySelector('.app-shell').dataset.screen,studioTop:document.querySelector('#forge')?.getBoundingClientRect().top,introDisplay:getComputedStyle(document.querySelector('.intro')).display,studioDisplay:getComputedStyle(document.querySelector('#forge')).display})");
  console.log('FORGE_NAV',JSON.stringify(nav));
  check(nav.screen==='forge'&&nav.studioTop>=0&&nav.studioTop<340&&nav.introDisplay==='none'&&nav.studioDisplay!=='none','mobile tab reveals actual forge screen');
  await sleep(1600);
  const studio=await read("({three:document.querySelector('#forge [data-3d-status]')?.dataset['3dStatus'],canvas:!!document.querySelector('#forge canvas'),scroll:document.documentElement.scrollWidth})");
  console.log('STUDIO_3D',JSON.stringify(studio));
  check(studio.three==='active'&&studio.canvas,'studio renders real 3D avatar');
  // Each fresh Forge document starts its own lazy GLB and first WebGL render.
  // Wait for that setup before testing wallet semantics, not just for a button.
  // The separate forge-write-motion gate still tests writes with idle motion.
  async function waitForForgeAvatar(label){
    await js('document.querySelector("#forge .studio-preview")?.scrollIntoView({block:"start",behavior:"instant"});true');
    await until(`(()=>{
      const avatar=document.querySelector('#forge [data-avatar-source="cc0"]');
      const canvas=avatar?.querySelector('canvas'), loop=canvas?.dataset.renderLoop;
      const staticPreference=matchMedia('(prefers-reduced-motion: reduce)').matches||
        document.documentElement.dataset.bfGraphics==='economy';
      return canvas?.isConnected===true && Number(canvas.dataset.renderScale)>0 &&
        (staticPreference ? loop==='on-demand' : loop==='idle-motion' && canvas.dataset.idleBreath!==undefined);
    })()`,label,30000);
    console.log('PASS '+label);
  }
  await waitForForgeAvatar('studio CC0 asset fully loaded');
  await screenshot('bf-qa-mobile-forge.png');
  // Daily quest actions belong to Forge.
  await click('.mobile-nav button:nth-child(1)');
  await until("document.querySelector('#quests')?.getClientRects().length>0",'Forge missions visible before reward');
  await tracedWalletAction('daily-login','#quests .quest-button',{coins:10,arms:0,outfit:'base'},{coins:0,arms:0,outfit:'base',loginClaimed:false});
  s=await snapshot();
  check(s.coins===10&&s.game.lastLoginDay,'daily login reward once');
  // Separate intentional external drift from the ordinary paid purchase.
  // Never delete a known receipt to make an injected wallet look like a first
  // installation. A disposable top-up must retain its old receipt until the
  // real recovery UI has explicitly reviewed and confirmed the changed bytes.
  const walletPair = "JSON.stringify(['bodyforge:pilot:v1','bodyforge:pilot:v1:backup','bodyforge:pilot:v1:epoch'].map(k=>localStorage.getItem(k)))";
  check(await js(`(async()=>navigator.locks.request('bodyforge:pilot:v1:write',async()=>{
    const key='bodyforge:pilot:v1',raw=localStorage.getItem(key),p=JSON.parse(raw);
    const backup=localStorage.getItem(key+':backup'),epoch=localStorage.getItem(key+':epoch');
    if(p.coins!==10||p.game?.muscles?.arms!==0||p.game?.outfit!=='base'||!p.game?.lastLoginDay||localStorage.getItem(key+':replace-pending:v1')!==null)throw Error('Disposable wallet preimage mismatch');
    p.coins=180;const expected=JSON.stringify(p);localStorage.setItem(key,expected);
    return localStorage.getItem(key)===expected&&localStorage.getItem(key+':backup')===backup&&localStorage.getItem(key+':epoch')===epoch;
  }))()`),'synthetic top-up changes only primary wallet after exact settled preimage');
  const topupPair=await js(walletPair);
  const topupReceipt=mobileWalletExpression({coins:180,arms:0,outfit:'base'});
  await until(topupReceipt+".then(value=>value==='receipt-mismatch')",'injected balance has an existing mismatching receipt');
  await reloadApp();
  await click('.mobile-nav button:nth-child(3)');
  await waitForForgeAvatar('fresh Forge render ready before testing refusal');
  // Keep the action trace separate from subsequent independent QA receipt reads.
  // An unconfirmed refusal is a semantic failure, never transport replay evidence.
  let refusalBoundary;
  await verifyMobileWalletRefusal({
    review:()=>withWalletTrace('unreviewed-purchase',async()=>{
      await click('#forge [data-muscle-upgrade=arms]');
      await until('document.querySelector("[data-action=review-legacy-revision]")?.disabled===false',
        'unreviewed wallet refuses the purchase',30000);
    },boundary=>{refusalBoundary=boundary}),
    wallet:async()=>{check(await js(walletPair)===topupPair,'refused purchase preserves primary backup and epoch exactly')},
    receipt:()=>until(topupReceipt+".then(value=>value==='receipt-mismatch')",'refused purchase retains the old receipt'),
    report:async status=>{
      const expected={coins:155,arms:1,outfit:'base'},previous={coins:180,arms:0,outfit:'base'};
      const context=await js('('+inspectMobileWalletFailureContext.toString()+')('+JSON.stringify(expected)+','+JSON.stringify(previous)+')').catch(()=>undefined);
      const marker=mobileWalletFailureMarker('unreviewed-purchase',status,context,refusalBoundary);
      if(marker)console.error(marker);
    },
  });
  async function navigateWalletReview(selector,ready,label){
    const target=JSON.stringify(selector),previous=pageLoads;
    check(await js('(()=>{const e=document.querySelector('+target+');if(!e||e.disabled)return false;setTimeout(()=>e.click(),100);return true})()'),label);
    await waitForExpectedNavigation(async()=>pageLoads>previous&&await js(ready,{navigationProbe:true})===true,label+' navigation',{timeoutMs:30000});
  }
  await navigateWalletReview('[data-action=review-legacy-revision]',
    'document.querySelector("[data-revision-state=ready] [data-action=confirm-legacy-revision]")?.disabled===false',
    'open exact wallet review');
  check(await js(walletPair)===topupPair,'review is read-only before explicit confirmation');
  check(await js('Array.from(document.querySelectorAll("[data-revision-source=primary] dd")).some(e=>e.textContent.trim()==="180")'),
    'review shows the actual injected balance');
  await navigateWalletReview('[data-action=confirm-legacy-revision]',
    '!!document.querySelector(".app-shell .mobile-nav button:nth-child(3)")&&!document.querySelector("[data-entry-route=legacy-reconciliation]")',
    'explicitly confirm the reviewed wallet');
  await until(topupReceipt+".then(value=>value==='settled')",'reviewed top-up has an exact settled receipt',30000);
  check(await js(walletPair)===topupPair,'review confirms receipt without changing wallet bytes');
  await click('.mobile-nav button:nth-child(3)');
  await waitForForgeAvatar('fresh Forge render ready before testing reviewed purchase');
  await until('document.querySelector("#forge [data-muscle-upgrade=arms]")?.disabled===false', 'specific arm improvement available after reviewed wallet reload');
  await tracedWalletAction('muscle-upgrade','#forge [data-muscle-upgrade=arms]',{coins:155,arms:1,outfit:'base'},{coins:180,arms:0,outfit:'base'});
  s=await snapshot();
  check(s.game.muscles.arms===1&&s.coins===155,'muscle upgrade spends coins and changes state');
  if (!await js('document.querySelector("[data-studio-panel=wardrobe]")?.open')) await click('[data-studio-panel="wardrobe"]>summary');
  await until("document.querySelector('#forge .outfit-item:nth-child(2)')?.disabled===false", 'outfit purchase enabled after muscle save');
  const outfitSaveBefore = await read('JSON.stringify(["bodyforge:pilot:v1","bodyforge:pilot:v1:backup"].map(key=>localStorage.getItem(key)))');
  await click('#forge .outfit-item:nth-child(2)');
  await until('document.querySelector("#forge [data-outfit-preview=ember]")?.getClientRects().length>0', 'paid outfit opens a visible preview');
  check(await js('document.activeElement?.matches("[data-outfit-cancel]")'), 'preview focuses the cancel button');
  check(await js('document.querySelector("#forge [data-outfit-preview=ember]").textContent.includes("60")'), 'preview states the exact price');
  check(await read('JSON.stringify(["bodyforge:pilot:v1","bodyforge:pilot:v1:backup"].map(key=>localStorage.getItem(key)))') === outfitSaveBefore, 'preview changes neither primary nor backup');
  await click('[data-outfit-cancel]');
  check(await js('!document.querySelector("[data-outfit-preview]")&&document.activeElement?.matches("#forge .outfit-item:nth-child(2)")'), 'cancel closes preview and restores focus to the outfit');
  check(await read('JSON.stringify(["bodyforge:pilot:v1","bodyforge:pilot:v1:backup"].map(key=>localStorage.getItem(key)))') === outfitSaveBefore, 'cancel keeps both saves exactly as they were');
  await click('#forge .outfit-item:nth-child(2)');
  await tracedWalletAction('outfit-purchase','[data-outfit-confirm]',{coins:95,arms:1,outfit:'ember'},{coins:155,arms:1,outfit:'base'});
  s=await snapshot();
  check(s.game.outfit==='ember'&&s.coins===95,'outfit purchase persists color choice');
  const purchasedSaves = await read('JSON.stringify(["bodyforge:pilot:v1","bodyforge:pilot:v1:backup"].map(key=>localStorage.getItem(key)))');
  await click('#forge .outfit-item:nth-child(3)');
  await until('document.querySelector("#forge [data-outfit-preview=steel]")?.getClientRects().length>0', 'unaffordable outfit can still be previewed');
  check(await js('document.querySelector("[data-outfit-confirm]").disabled'), 'insufficient balance disables confirmation');
  const escape = {key:'Escape', code:'Escape', windowsVirtualKeyCode:27, nativeVirtualKeyCode:27};
  await cdp('Input.dispatchKeyEvent', {type:'keyDown', ...escape});
  await cdp('Input.dispatchKeyEvent', {type:'keyUp', ...escape});
  check(await js('!document.querySelector("[data-outfit-preview]")&&document.activeElement?.matches("#forge .outfit-item:nth-child(3)")'), 'Escape cancels try-on and restores focus');
  check(await read('JSON.stringify(["bodyforge:pilot:v1","bodyforge:pilot:v1:backup"].map(key=>localStorage.getItem(key)))') === purchasedSaves, 'unaffordable try-on leaves both saved copies untouched');
  await screenshot('bf-qa-mobile-forge-upgraded.png');
  await reloadApp();
  s=await snapshot();
  check(!s.setup&&s.game.muscles.arms===1&&s.game.outfit==='ember'&&s.coins===95,'save survives reload');
  await waitMobileWallet('outfit-reload',{coins:95,arms:1,outfit:'ember'});
  // Session-only diagnostics reset on Page.reload, by design. Open the hero
  // again and measure a NEW GLB load before navigating back to the camera.
  await click('.mobile-nav button:nth-child(3)');
  await js('document.querySelector("#forge .studio-preview")?.scrollIntoView({block:"start",behavior:"instant"});true');
  await until('document.querySelector("#forge [data-avatar-source]")?.dataset.avatarSource==="cc0"', 'GLB measured after full reload', 30000);
  await click('.mobile-nav button:nth-child(4)');
  const tower=await read("({screen:document.querySelector('.app-shell').dataset.screen,top:document.querySelector('#tower').getBoundingClientRect().top,floors:document.querySelectorAll('.tower-floor').length,challengeDisplay:getComputedStyle(document.querySelector('#tower')).display})");
  console.log('TOWER',JSON.stringify(tower));
  check(tower.screen==='tower'&&tower.floors===5&&tower.top<340&&tower.challengeDisplay!=='none','solo tower shown on its own tab');
  await screenshot('bf-qa-mobile-tower.png');
  await click('.mobile-nav button:nth-child(5)');
  const online=await read("({visible:getComputedStyle(document.querySelector('#online')).display,body:document.querySelector('#online')?.textContent?.includes('ОНЛАЙН ЕЩЁ НЕ ПОДКЛЮЧЁН')})");
  check(online.visible!=='none'&&online.body,'online properly marked upcoming');
  await click('.mobile-nav button:nth-child(2)');
  const camera=await read("({screen:document.querySelector('.app-shell').dataset.screen,card:document.querySelector('#challenge')?.getBoundingClientRect().top,button:!!document.querySelector('#challenge .primary-button'),ratio:(()=>{const b=document.querySelector('.training-visual').getBoundingClientRect();return b.width/b.height})()})");
  console.log('CAMERA_TAB',JSON.stringify(camera));
  check(camera.screen==='challenge'&&camera.card<340&&camera.button&&Math.abs(camera.ratio-9/16)<.006,'mobile camera tab with portrait stage');
  const framingCopy = await js("document.querySelector('.framing-primer')?.textContent || ''");
  check(/боком|сбоку|45°/i.test(framingCopy) && /колен/i.test(framingCopy) && /стоп/i.test(framingCopy),
    'camera offers side-view and full-leg framing before the workout');
  await click('.perf-toggle');
  const preflightDiagnostics = await read("({open:!!document.querySelector('[data-diagnostics=open]'),glb:document.querySelector('[data-glb-load]')?.dataset.glbLoad,privacy:document.querySelector('.perf-body')?.textContent.includes('Никакие кадры камеры')})");
  console.log('PREFLIGHT_DIAGNOSTICS',JSON.stringify(preflightDiagnostics));
  check(preflightDiagnostics.open&&Number(preflightDiagnostics.glb)>0&&preflightDiagnostics.privacy,
    'device diagnostics offers a locally measured GLB load and privacy notice');
  check((await read('window.__bfWakeLog')).requests === 0,
    'screen lock remains off before starting a workout');
  await click('#challenge .primary-button');
  await until('window.__bfWakeLog.requests >= 1', 'screen wake lock requested', 10000);
  check((await read('window.__bfWakeLog')).releases === 0,
    'phone screen wake lock stays held during camera startup');
  for(let i=0;i<60;i++){await sleep(250);const mode=await read("({active:!!document.querySelector('.camera-visible'),error:document.querySelector('.camera-error')?.textContent||'',loading:!!document.querySelector('.loading-overlay')})");if(mode.active||mode.error){console.log('CAMERA_START',JSON.stringify(mode));check(mode.active&&!mode.error,'camera starts after 3D navigation');break;}if(i===59)throw Error('Camera did not start after 15 s');}
  const context=await read("({active3d:[...document.querySelectorAll('[data-3d-status=active]')].length,stageRatio:(()=>{const b=document.querySelector('.training-visual').getBoundingClientRect();return b.width/b.height})()})");
  console.log('CAMERA_GPU',JSON.stringify(context));
  check(context.active3d===0,'3D renderer suspends during camera inference');
  let framing={visible:false,guidance:'',text:''};
  for(let i=0;i<90;i++){
    await sleep(300);
    const live=await js("!!document.querySelector('#challenge .live-tag')");
    framing=await read("({visible:!!document.querySelector('.pose-camera-coach'),guidance:document.querySelector('.pose-camera-coach')?.dataset.guidance||'',text:document.querySelector('.pose-camera-coach')?.textContent||''})");
    if(live && framing.visible && framing.text.length>12) break;
  }
  console.log('POSE_GUIDANCE',JSON.stringify(framing));
  check(framing.visible && framing.guidance && framing.text.length>12,
    'on-screen camera coach explains tracking problem once pose model is running');
  await sleep(1200);
  const performanceReport=await read("(()=>{const metrics=JSON.parse(document.querySelector('#perf-report').value);return {frames:metrics.camera.frames,p95:metrics.camera.p95Ms,private:!/landmarks|nickname|deviceId|workouts|video/i.test(JSON.stringify(metrics)),scroll:document.documentElement.scrollWidth}})()");
  console.log('PERF_DIAGNOSTICS',JSON.stringify(performanceReport));
  check(performanceReport.frames>0 && (performanceReport.p95===null ? performanceReport.frames<20 : performanceReport.p95>=0) && performanceReport.private && performanceReport.scroll<=390,
    'live MediaPipe timings appear on mobile without video or profile data');
  const renderPolicy=await js("({mode:document.querySelector('[data-avatar-render-mode]')?.dataset.avatarRenderMode,help:document.querySelector('.perf-hint')?.textContent||''})");
  check(renderPolicy.mode==='off' && renderPolicy.help.includes('Неподвижный 3D-боец'),
    'diagnostics explain event-driven 3D and disabled GPU during camera inference');
  await js("document.querySelector('.perf-panel').scrollIntoView({block:'start'});true");
  await sleep(200);
  await screenshot('bf-qa-mobile-performance-panel.png');
  const controls=await read("({lenses:document.querySelectorAll('.camera-lenses button').length,wideDisabled:document.querySelector('.camera-lenses button:nth-child(3)')?.disabled,zoom:!!document.querySelector('.camera-zoom-control')})");
  console.log('CAMERA_CONTROLS',JSON.stringify(controls));
  check(controls.lenses===3,'front, rear and ultra-wide controls visible on mobile');
  const fit = await read(`(() => {
    const video = document.querySelector('.camera-feed'), overlay = document.querySelector('.pose-overlay');
    const box = video.getBoundingClientRect(), skeleton = overlay.getBoundingClientRect();
    return { full: document.querySelector('.training-visual').dataset.cameraFormat === 'full',
      visible: box.width > 0 && box.height > 0 && [video,overlay].every(el => getComputedStyle(el).objectFit === 'contain'),
      aligned: ['x','y','width','height'].every(k => Math.abs(box[k] - skeleton[k]) < 1),
      clear: [...document.querySelectorAll('.counter-center,.pose-hud,.pose-camera-coach')].every(el => el.getBoundingClientRect().top >= box.bottom) };
  })()`);
  check(fit.full && fit.visible && fit.aligned && fit.clear,'full video and overlay align by default without controls over the athlete');
  await click('.camera-frame-toggle');
  check(await js("(()=>{const el=document.querySelector('.training-visual'),b=el.getBoundingClientRect();return !el.classList.contains('camera-fit-whole')&&Math.abs(b.width/b.height-9/16)<.006})()"),'optional cropped view retains the 9:16 container');
  await click('.camera-frame-toggle');
  check(await js("document.querySelector('.training-visual')?.classList.contains('camera-fit-whole')"),'full view can be restored');
  let detectorReady=false;
  for(let i=0;i<80;i++){
    await sleep(300);
    detectorReady=await js("!!document.querySelector('#challenge .live-tag') && !document.querySelector('.camera-lenses button:nth-child(2)').disabled");
    if(detectorReady)break;
  }
  check(detectorReady,'pose model fully active before switching lens');
  // Chrome's fake webcam is a single camera. Switching to the rear-facing
  // preference must keep inference alive without wiping a workout reward.
  await click('.camera-lenses button:nth-child(2)');
  let changed=false;
  for(let i=0;i<40;i++){
    await sleep(350);
    const status=await read("({active:!!document.querySelector('.camera-visible'),error:document.querySelector('.camera-error')?.textContent||'',selected:document.querySelector('.camera-lenses button:nth-child(2)')?.getAttribute('aria-pressed'),front:document.querySelector('.camera-lenses button:nth-child(1)')?.getAttribute('aria-pressed'),verification:document.querySelector('.camera-control-deck')?.dataset.cameraSourceVerification,message:document.querySelector('.camera-control-help')?.textContent?.trim().slice(0,170)||'',busy:!!document.querySelector('.camera-switch-overlay')})");
    if(status.error)throw Error('Camera switch broke capture: '+status.error);
    if(i%5===0)console.log('REAR_SWITCH_STEP',i,JSON.stringify(status));
    if(status.active&&!status.busy&&(
      (status.verification==='mismatch'&&status.selected==='false'&&status.message.includes('другой объектив'))||
      (status.verification!=='mismatch'&&status.selected==='true'&&status.message.includes(status.verification==='confirmed'?'подтвердил':'не подтвердил'))
    )){changed=true;break;}
  }
  check(changed,'live switch to rear camera resumes tracking');
  await screenshot('bf-qa-mobile-lenses.png');
  await click('.camera-lenses button:nth-child(1)');
  changed=false;
  for(let i=0;i<40;i++){
    await sleep(350);
    const status=await read("({active:!!document.querySelector('.camera-visible'),error:document.querySelector('.camera-error')?.textContent||'',selected:document.querySelector('.camera-lenses button:nth-child(1)')?.getAttribute('aria-pressed'),busy:!!document.querySelector('.camera-switch-overlay')})");
    if(status.error)throw Error('Returning to front camera broke capture: '+status.error);
    if(status.active&&status.selected==='true'&&!status.busy){changed=true;break;}
  }
  check(changed,'live switch back to front camera resumes tracking');
  // Force a browser that ignores ideal facingMode, and verify the UI refuses
  // to claim the rear lens is selected. Do not expose deviceId to the UI.
  await js(`(()=>{
    const proto=MediaStreamTrack.prototype;
    const original=proto.getSettings;
    window.__bfRestoreCameraSettings=()=>{proto.getSettings=original};
    proto.getSettings=function(){return {...original.call(this),facingMode:'user',deviceId:'qa-wrong-device'}};
    return true;
  })()`);
  await click('.camera-lenses button:nth-child(2)');
  await until("document.querySelector('.camera-control-deck')?.dataset.cameraSourceVerification==='mismatch'", 'ignored lens preference detected', 14000);
  const mismatch=await read("({pressed:document.querySelector('.camera-lenses button:nth-child(2)')?.getAttribute('aria-pressed'),message:document.querySelector('.camera-control-help')?.textContent||'',active:!!document.querySelector('.camera-visible')})");
  check(mismatch.active&&mismatch.pressed==='false'&&mismatch.message.includes('другой объектив')&&!mismatch.message.includes('qa-wrong-device'),
    'ignored camera preference warns without claiming a rear lens or leaking device ID');
  await js("window.__bfRestoreCameraSettings();true");
  // A privacy-restricted browser may reject getSettings(). A working video
  // stream must not be discarded just because camera metadata is unavailable.
  await js(`(()=>{
    const proto=MediaStreamTrack.prototype;
    const original=proto.getSettings;
    window.__bfRestoreCameraSettings=()=>{proto.getSettings=original};
    proto.getSettings=function(){throw new DOMException('metadata denied','SecurityError')};
    return true;
  })()`);
  await click('.camera-lenses button:nth-child(1)');
  await until("document.querySelector('.camera-control-deck')?.dataset.cameraSourceVerification==='unverified' && document.querySelector('.camera-control-help')?.textContent.includes('не подтвердил')", 'privacy-hidden camera settings allowed', 14000);
  check(await js("!!document.querySelector('.camera-visible') && document.querySelector('.camera-lenses button:nth-child(1)')?.getAttribute('aria-pressed')==='true'"),
    'missing camera metadata does not interrupt capture or invent a verified lens');
  await js("window.__bfRestoreCameraSettings();true");
  await click('#challenge .secondary-button');
  await until('window.__bfWakeLog.releases >= window.__bfWakeLog.requests', 'wake lock released on stop', 10000);
  check((await read('window.__bfWakeLog')).releases >= 1,
    'stopping the camera releases the screen wake lock');
  const stopped=await read("({video:!!document.querySelector('.camera-visible'),rewards:JSON.parse(localStorage.getItem('bodyforge:pilot:v1')||'{}').xp})");
  check(!stopped.video&&stopped.rewards===0,'manual camera stop grants no XP');
  await cdp('Emulation.setDeviceMetricsOverride',{width:360,height:800,deviceScaleFactor:1,mobile:true});
  await sleep(500);
  const small=await read("({viewport:innerWidth,scroll:document.documentElement.scrollWidth})");
  console.log('SMALL_VIEWPORT',JSON.stringify(small));
  check(small.viewport===360&&small.scroll<=360,'360 px mobile no horizontal overflow');
  await screenshot('bf-qa-mobile-360-premium.png');
  console.log('BODYFORGE_MOBILE_E2E_PASS');
}catch(error){
  if (error?.code==='QA_OWNED_TARGET_TIMEOUT' && ['confirm','create'].includes(error.phase))
    console.error('BODYFORGE_MOBILE_CDP_TIMEOUT', 'target-'+error.phase);
  console.error('BODYFORGE_MOBILE_E2E_FAIL',error.stack||String(error));process.exitCode=12;
  if(connection?.usable()&&socket?.readyState===1)try{
    console.log('FAILURE_STATE',await js("JSON.stringify({url:location.href,screen:document.querySelector('.app-shell')?.dataset.screen,storageStatus:document.querySelector('[data-storage-status]')?.dataset.storageStatus,loading:!!document.querySelector('.avatar-3d-wait'),message:document.body.innerText.slice(0,2000)})"));
  }catch{}
}
finally{
  if(profileLockTrace){
    const restored=connection?.usable()&&socket?.readyState===WebSocket.OPEN
      ?await js('(()=>{const t=window.__bfProfileLockTrace;if(!t)return null;const result=t.restore();if(result===true)delete window.__bfProfileLockTrace;return result})()').catch(()=>null):null;
    if(restored!==true){console.error('BF_MOBILE_LOCK_TRACE_RESTORE_FAIL');process.exitCode ||= 12;}
  }
  socket?.close();
  try {
    await cleanupOwnedChrome(profile, 'bf-mobile-', chrome, browser);
  } catch (error) {
    console.error('QA_CHROME_PROFILE_CLEANUP_FAIL',String(error));
    process.exitCode=12;
  }
}
