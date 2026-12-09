// BF-407: production-only recovery-help regression; no real user data.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {recoveryFailureCode} from './release-gate-diagnostics.mjs';
import {observeBackupCreationEvidence,formatBackupCreationEvidence} from './backup-create-evidence.mjs';
import {confirmCreatedReceipt} from './receipt-pair.mjs';
import {installCreationRevisionTrace,summarizeCreationRevisionTrace} from './creation-revision-trace.mjs';
import {requirePreviewOrigin,waitForOwnedBrowser,newOwnedPage,cleanupOwnedChrome} from './owned-chrome.mjs';

const origin=process.env.BODYFORGE_QA_ORIGIN;
const prefix='bf-backup-help-';
let profile,chrome,identity,ws,seq=0,checks=0,stage='preflight';
const pending=new Map(),errors=[];
let createPersistTrace;
const pause=ms=>new Promise(r=>setTimeout(r,ms));
function check(value,label){assert.ok(value,label);checks++;console.log('PASS',label);}
function cdp(method,params={}){
  return new Promise((resolve,reject)=>{
    const id=++seq,timer=setTimeout(()=>{pending.delete(id);reject(Error('CDP timeout: '+method));},12000);
    pending.set(id,{resolve,reject,timer,method});ws.send(JSON.stringify({id,method,params}));
  });
}
async function js(expression,awaitPromise=false){
  const r=await cdp('Runtime.evaluate',{expression,returnByValue:true,awaitPromise});
  if(r.exceptionDetails)throw Error('page evaluation failed');
  return r.result.value;
}
async function until(expression,label,{timeoutMs=30000,awaitPromise=false}={}){
  const end=Date.now()+timeoutMs;
  while(Date.now()<end){if(await js(expression,awaitPromise))return;await pause(150);}
  throw Object.assign(Error('TIMEOUT '+label),{code:'QA_READINESS_TIMEOUT'});
}
const shortcut='[data-action="open-backup-inspector"]';
const faq='[data-help-topic="backup-recovery"]';
const checker='#progress-backup-file-checker';
const stored='JSON.stringify(Object.entries(localStorage).filter(([k])=>k.startsWith("bodyforge:")).sort(([a],[b])=>a.localeCompare(b)))';
async function viewport(width){
  await cdp('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:1,mobile:true});
}
async function go(index,screen){
  check(await js('(()=>{const b=document.querySelectorAll(".mobile-nav button")['+index+'];if(!b||b.disabled)return false;b.click();return true})()'),'navigation '+screen);
  await until('document.querySelector(".app-shell")?.dataset.screen==='+JSON.stringify(screen),'screen '+screen);
}
// Executed only in the owned, disposable preview. A UI render or a raw
// localStorage value cannot prove that the independent receipt has settled.
async function verifyCreatedReceipt(){
  const key='bodyforge:pilot:v1',name='bodyforge:legacy-profile-revision:v1';
  const read=()=>({primary:localStorage.getItem(key),backup:localStorage.getItem(key+':backup'),epoch:localStorage.getItem(key+':epoch')});
  const note=(state,reason)=>{globalThis.__bfBackupReceiptProbe=reason;return state};
  try {
    return await navigator.locks.request(key+':write',{mode:'exclusive',ifAvailable:true},async lock=>{
      if(!lock)return note('write-busy','write-busy');
      if(document.querySelector('[data-storage-status]')||localStorage.getItem(key+':replace-pending:v1')!==null)return note('unsettled','wallet-unavailable');
      const before=read(),wallet=JSON.parse(before.primary);
      if(wallet?.game?.created!==true||wallet.game.build!=='solid'||wallet.coins!==0||wallet.xp!==0||
        !Array.isArray(wallet.workouts)||wallet.workouts.length!==0)return note('unsettled','wallet-mismatch');
      let inventoryTimer;
      const inventory=await Promise.race([indexedDB.databases(),new Promise(resolve=>{inventoryTimer=setTimeout(()=>resolve(null),2500)})]).finally(()=>clearTimeout(inventoryTimer));
      if(!Array.isArray(inventory))return note('unsettled','inventory-unavailable');
      if(!inventory.some(x=>x.name===name))return note('unsettled','receipt-absent');
      const receipt=await new Promise(resolve=>{
        let done=false,db;
        const finish=value=>{if(done)return;done=true;clearTimeout(timer);db?.close();resolve(value)};
        const timer=setTimeout(()=>finish(null),2500);
        try{
          const q=indexedDB.open(name,1);
          q.onupgradeneeded=()=>{q.transaction.abort();finish(null)};
          q.onerror=q.onblocked=()=>finish(null);
          q.onsuccess=()=>{
            db=q.result;if(done){db.close();return}
            try{const tx=db.transaction('revision','readonly'),get=tx.objectStore('revision').get('wallet');
              tx.oncomplete=()=>finish(get.result);tx.onabort=tx.onerror=()=>finish(null);
            }catch{finish(null)}
          };
        }catch{finish(null)}
      });
      if(receipt===null)return note('unsettled','receipt-read-unavailable');
      if(typeof receipt!=='string'||!/^[a-f0-9]{64}$/.test(receipt))return note('unsettled','receipt-invalid');
      // A stalled digest must not retain this read-only exclusive lock indefinitely.
      // Keep the production digest budget and reject late results even if the
      // timer callback was delayed. Never retry a write or accept a stale hash.
      let digestTimer;
      const digestDeadline=performance.now()+5000;
      const bytes=await Promise.race([
        crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(before))),
        new Promise(resolve=>{digestTimer=setTimeout(()=>resolve(null),5000)}),
      ]).finally(()=>clearTimeout(digestTimer));
      if(bytes===null||performance.now()>=digestDeadline)return note('unsettled','digest-timeout');
      const digest=Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
      if(JSON.stringify(read())!==JSON.stringify(before)||localStorage.getItem(key+':replace-pending:v1')!==null||
        document.querySelector('[data-storage-status]'))return note('unsettled','wallet-changed');
      return receipt===digest?note('settled','settled'):note('unsettled','receipt-mismatch');
    });
  }catch{return note('unsettled','probe-unavailable')}
}
// Observe one QA-owned profile lock without acquiring another lock or recording data.
function observeCreateWriteLock() {
  const locks=navigator.locks, request=locks.request;
  const descriptor=Object.getOwnPropertyDescriptor(locks,'request');
  const start=performance.now(), events=[];
  let seq=0;
  const add=(id,event)=>{if(events.length<20)events.push([id,event,Math.round(performance.now()-start)]);};
  Object.defineProperty(locks,'request',{configurable:true,value:function(...args){
    const first=args[0], options=args.length===3?args[1]:null, index=args.length-1, callback=args[index];
    if(first!=='bodyforge:pilot:v1:write'||typeof callback!=='function')return Reflect.apply(request,this,args);
    const id=++seq,signal=options?.signal,abort=()=>add(id,'signal-abort');
    add(id,'request');
    if(signal?.aborted)abort();else signal?.addEventListener('abort',abort,{once:true});
    args[index]=function(lock){add(id,lock?'granted':'not-granted');return Reflect.apply(callback,this,[lock]);};
    try {
      const result=Reflect.apply(request,this,args);
      const settled=event=>{signal?.removeEventListener('abort',abort);add(id,event);};
      void result.then(()=>settled('fulfilled'),()=>settled('rejected'));
      return result;
    } catch(error) {
      signal?.removeEventListener('abort',abort);
      add(id,'threw');
      throw error;
    }
  }});
  window.__bfCreateTrace={
    events,
    restore(){if(descriptor)Object.defineProperty(locks,'request',descriptor);else delete locks.request;delete window.__bfCreateTrace;}
  };
}
async function inspectCreatePersist() {
  const key='bodyforge:pilot:v1', app=document.querySelector('.app-shell');
  const view=document.querySelector('[data-storage-status]'), issue=view?.dataset.writeIssue;
  let primaryCreated=null;
  try { primaryCreated=JSON.parse(localStorage.getItem(key)||'null')?.game?.created===true; } catch {}
  const q=await navigator.locks.query();
  return {
    domCreated:app?.dataset.fighterCreated==='true', appPresent:!!app, primaryCreated,
    status:['unavailable','conflict','corrupt','pending-result'].includes(view?.dataset.storageStatus)?view.dataset.storageStatus:view?'other':null,
    issue:['timeout','authority-unknown','stale-revision','failed','blocked','quota','conflict'].includes(issue)?issue:issue?'other':null,
    held:q.held.filter(lock=>lock.name===key+':write').length,
    pending:q.pending.filter(lock=>lock.name===key+':write').length,
    lock:window.__bfCreateTrace?.events?.at(-1)?.[1]??'not-started',
    revisionTrace:window.__bfCreateRevision?.snapshot()??null,
  };
}

async function createSyntheticFighter(){
  stage='create-select';
  await cdp('Page.bringToFront');
  await until('document.visibilityState==="visible"&&!!document.querySelector("#onboarding")','onboarding ready after dashboard navigation');
  const build='.build-options button:nth-child(2)',create='#onboarding .forge-solid-button';
  const click=selector=>'(()=>{const e=document.querySelector('+JSON.stringify(selector)+');if(!e||!e.isConnected||e.disabled)return false;e.click();return true})()';
  check(await js(click(build)),'synthetic build selection dispatched');
  await until('document.querySelector('+JSON.stringify(build)+')?.getAttribute("aria-pressed")==="true"','solid build selected');
  await until('document.querySelector('+JSON.stringify(create)+')?.disabled===false','create button enabled');
  const walletBytes='JSON.stringify(["bodyforge:pilot:v1","bodyforge:pilot:v1:backup","bodyforge:pilot:v1:epoch"].map(k=>localStorage.getItem(k)))';
  const before=await js(walletBytes);
  stage='create-lock';
  await js('(async()=>new Promise((resolve,reject)=>{navigator.locks.request("bodyforge:pilot:v1:write",{mode:"exclusive"},()=>new Promise(release=>{window.__bfCreateHoldExpired=false;const timer=setTimeout(()=>{window.__bfCreateHoldExpired=true;release()},8000);window.__bfCreateRelease=()=>{clearTimeout(timer);release()};resolve(true)})).catch(reject)}))()',true);
  let released=false;
  try {
    await js('('+observeCreateWriteLock.toString()+')()');
    await js('(()=>{window.__bfCreateRevision=('+installCreationRevisionTrace.toString()+')();return true})()');
    stage='create-click';
    check(await js(click(create)),'synthetic create action dispatched');
    stage='create-lock';
    await until('(async()=>{const q=await navigator.locks.query();return document.querySelector(".app-shell")?.dataset.fighterCreated==="true"&&q.pending.some(l=>l.name==="bodyforge:pilot:v1:write")})()','creation queued behind synthetic write lock',{timeoutMs:5000,awaitPromise:true});
    check(await js('window.__bfCreateHoldExpired===false')&&await js(walletBytes)===before,
      'optimistic created view does not prove a durable fighter while the write is queued');
  }finally{
    released=await js('(()=>{if(typeof window.__bfCreateRelease!=="function")return false;window.__bfCreateRelease();delete window.__bfCreateRelease;return window.__bfCreateHoldExpired===false})()');
  }
  check(released,'released only the synthetic creation lock before deadline');
  stage='create-persist';
  try {
    await until('document.querySelector(".app-shell")?.dataset.fighterCreated==="true"&&JSON.parse(localStorage.getItem("bodyforge:pilot:v1")||"null")?.game?.created===true','synthetic fighter saved');
  }catch(error){
    const detail=await js('('+inspectCreatePersist.toString()+')()',true).catch(()=>null);
    createPersistTrace=detail?{lock:detail.lock,...summarizeCreationRevisionTrace(detail.revisionTrace)}:undefined;
    throw error;
  }finally{
    const trace=await js('(()=>{const lock=window.__bfCreateTrace?.events?.at(-1)?.[1]??"not-started";window.__bfCreateTrace?.restore();const t=window.__bfCreateRevision;if(!t)return null;const result=t.snapshot();const restored=t.restore();delete window.__bfCreateRevision;return {...result,restored,lock}})()').catch(()=>null);
    console.log('BF_BACKUP_REVISION_TRACE '+JSON.stringify(trace));
    if(trace?.restored!==true)throw Error('Creation trace cleanup unverified');
    if(createPersistTrace===undefined)createPersistTrace={lock:trace.lock,...summarizeCreationRevisionTrace(trace)};
  }
  stage='create-receipt';
  check(await confirmCreatedReceipt(()=>js('('+verifyCreatedReceipt.toString()+')()',true)),
    'created fighter has exact settled zero-reward wallet receipt');
}
async function focusShortcut(){
  await js('(()=>{const b=document.querySelector('+JSON.stringify(shortcut)+');b.scrollIntoView({block:"center",behavior:"instant"});b.focus({preventScroll:true})})()');
  await pause(120);
  check(await js('(()=>{const b=document.querySelector('+JSON.stringify(shortcut)+'),r=b.getBoundingClientRect();return b===document.activeElement&&!b.disabled&&r.width>=44&&r.height>=44&&b.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2))})()'),'keyboard focus and 44px shortcut hit target');
}
async function activate(){
  await js('(()=>{window.__bfKeyEvents=[];const b=document.querySelector('+JSON.stringify(shortcut)+');for(const type of ["keydown","keyup","click"])b.addEventListener(type,e=>window.__bfKeyEvents.push({type:e.type,key:e.key,trusted:e.isTrusted}),{once:true})})()');
  await cdp('Input.dispatchKeyEvent',{type:'keyDown',key:'Enter',code:'Enter',text:'\r',unmodifiedText:'\r',windowsVirtualKeyCode:13,nativeVirtualKeyCode:13});
  await cdp('Input.dispatchKeyEvent',{type:'keyUp',key:'Enter',code:'Enter',windowsVirtualKeyCode:13,nativeVirtualKeyCode:13});
  await pause(250);
  console.log('KEY_ACTIVATION',JSON.stringify(await js('({events:window.__bfKeyEvents,open:document.querySelector('+JSON.stringify(checker)+')?.open,active:document.activeElement?.tagName})')));
  check(await js('window.__bfKeyEvents.some(e=>e.type==="click"&&e.trusted)'),'trusted keyboard activation');
  await until('(()=>{const d=document.querySelector('+JSON.stringify(checker)+');return d?.open&&d.querySelector("summary")===document.activeElement})()','open and focused inspector');
  await pause(150);
  check(await js('(()=>{const e=document.activeElement,r=e.getBoundingClientRect();return r.top>=0&&r.bottom<=innerHeight&&e.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2))})()'),'inspector focus visible and unobscured');
  check(await js('(()=>{const d=document.querySelector('+JSON.stringify(checker)+');return d.dataset.inspectionState==="idle"&&d.querySelector("input[type=file]").files.length===0&&!d.querySelector("[data-action=confirm-file-replacement]")})()'),'no selected file, inspection or replacement');
}
async function checkOfflineFreshness() {
  const panel='document.querySelector("[data-help-topic=offline-readiness]")';
  const state=value=>panel+'?.dataset.offlineState==='+JSON.stringify(value);
  const clickCheck=()=>js('document.querySelector("[data-action=offline-check]").click()');
  const before=await js(stored);
  const fixtureName='bodyforge-offline-v1-'+'c'.repeat(64);
  const fixtureKey=JSON.stringify(fixtureName);
  const retiredFixtureKey=JSON.stringify('bodyforge-offline-v1-'+'d'.repeat(64));
  const ownedFixtures=new Set();
  async function createFixtureCache(key=fixtureKey){
    const created=await js('(async()=>{const name='+key+';if((await caches.keys()).includes(name))return false;await caches.open(name);return (await caches.keys()).includes(name)})()',true);
    if(created)ownedFixtures.add(key);
    check(created,'created only a disposable worker-status cache');
  }
  async function removeFixtureCache(key=fixtureKey){
    assert.ok(ownedFixtures.has(key),'fixture cache ownership');
    const removed=await js('(async()=>{const name='+key+';return await caches.delete(name)&&!(await caches.keys()).includes(name)})()',true);
    if(removed)ownedFixtures.delete(key);
    check(removed,'removed only a disposable worker-status cache');
  }
  // A controlled worker/status fixture in an owned Chrome profile. The real
  // offline client and React panel run unchanged; no worker is registered.
  await js('(()=>{const s=navigator.serviceWorker,f={delay:false,pending:null,requests:0,mutations:0,descriptors:{}};window.__bfOfflineFreshness=f;const worker={state:"activated",scriptURL:location.origin+"/bodyforge-offline.js",postMessage(message,ports){if(message!=="BODYFORGE_OFFLINE_STATUS_V1"){f.mutations++;ports[0].postMessage(null);ports[0].close();return;}f.requests++;const reply=()=>{ports[0].postMessage({schema:1,kind:"training",version:"c".repeat(64),state:"ready",bytes:1024,count:10});ports[0].close()};if(f.delay){f.pending=reply}else reply()}};const registration={scope:location.origin+"/",active:worker,waiting:null,installing:null,unregister:async()=>{f.mutations++;return false}};for(const [key,value] of Object.entries({getRegistration:async()=>registration,getRegistrations:async()=>[registration],controller:worker})){f.descriptors[key]=Object.getOwnPropertyDescriptor(s,key)||null;Object.defineProperty(s,key,{configurable:true,value})}return true})()');
  try {
    await createFixtureCache();
    await clickCheck();await until(state('ready'),'fresh synthetic worker observation');
    check(await js('!!document.querySelector("[data-action=offline-disable]")&&!!document.querySelector("[data-help-topic=offline-readiness] [role=status]")'),'offline freshness stable read exposes verified fixture state');
    // The later native cache inventory contradicts an otherwise valid worker reply.
    // The UI must withhold readiness, not initiate maintenance or registration.
    await removeFixtureCache();
    await clickCheck();await until(state('unknown'),'contradictory cache inventory');
    check(await js('!'+panel+'.querySelector("[data-offline-capacity]")&&!document.querySelector("[data-action=offline-cleanup],[data-action=offline-repair],[data-action=offline-prepare]")&&window.__bfOfflineFreshness.mutations===0'),'missing current cache invalidates positive worker observation');
    await createFixtureCache();
    await clickCheck();await until(state('ready'),'cache inventory agrees after explicit recheck');
    check(await js('window.__bfOfflineFreshness.mutations===0'),'fresh agreement restores readiness without worker mutation');
    await createFixtureCache(retiredFixtureKey);
    await clickCheck();await until(state('ready')+'&&!!document.querySelector("[data-action=offline-cleanup]")','retired cache maintenance offered');
    await js('document.querySelector("[data-action=offline-cleanup]").click()');
    await until('!!document.querySelector("[data-action=offline-confirm-cleanup]:not(:disabled)")','maintenance confirmation visible');
    await removeFixtureCache(retiredFixtureKey);
    await js('document.querySelector("[data-action=offline-confirm-cleanup]").click()');
    await until(state('ready')+'&&!!document.querySelector("[data-offline-cleanup=blocked]")','stale maintenance confirmation blocked');
    check(await js('!document.querySelector("[data-action=offline-cleanup]")&&window.__bfOfflineFreshness.mutations===0'),'retired-cache disappearance after confirmation prevents worker mutation');
    for(const [target,event] of [['navigator.serviceWorker','controllerchange'],['document','visibilitychange'],['window','offline'],['window','online']]){
      await js('window.__bfOfflineFreshness.delay=true;true');await clickCheck();
      await until(state('working')+'&&typeof window.__bfOfflineFreshness.pending==="function"','pending offline observation');
      await js('(()=>{const f=window.__bfOfflineFreshness;'+target+'.dispatchEvent(new Event('+JSON.stringify(event)+'));f.delay=false;const reply=f.pending;f.pending=null;reply();return true})()');
      await until('!('+state('working')+')','settled offline observation');
      check(await js(state('unobserved')+'&&'+panel+'.dataset.offlineObservationStale==="true"&&!document.querySelector("[data-action=offline-disable],[data-action=offline-cleanup],[data-action=offline-prepare],[data-action=offline-repair]")&&!'+panel+'.querySelector("[data-offline-capacity]")'),'offline freshness discards delayed result after '+event);
      await clickCheck();await until(state('ready'),'explicit new observation '+event);
      check(await js(panel+'.dataset.offlineObservationStale!=="true"&&!!document.querySelector("[data-action=offline-disable]")'),'offline freshness explicit recheck recovers '+event);
    }
    await js('navigator.serviceWorker.dispatchEvent(new Event("controllerchange"));true');
    await until(state('unobserved'),'idle observation invalidated');
    check(await js('!document.querySelector("[data-action=offline-disable]")&&window.__bfOfflineFreshness.requests>=9&&window.__bfOfflineFreshness.mutations===0'),'offline freshness idle invalidation makes no worker mutation');
  } finally {
    try { for(const key of ownedFixtures)await removeFixtureCache(key); } finally {
    await js('(()=>{const s=navigator.serviceWorker,f=window.__bfOfflineFreshness;if(f?.pending)f.pending();for(const [key,desc] of Object.entries(f?.descriptors||{})){if(desc)Object.defineProperty(s,key,desc);else delete s[key]}delete window.__bfOfflineFreshness;s.dispatchEvent(new Event("controllerchange"));return true})()');
    }
  }
  await clickCheck();await until(state('unprepared'),'real unprepared state restored');
  // Delay the quota preflight. An invalidating event before the register gate
  // must cancel the obsolete authorization, even though the fixture is online.
  await js('(()=>{const s=navigator.storage;window.__bfOfflineEstimateDescriptor=Object.getOwnPropertyDescriptor(s,"estimate")||null;Object.defineProperty(s,"estimate",{configurable:true,value:()=>new Promise(resolve=>{window.__bfOfflineResolveEstimate=resolve})});return true})()');
  try {
    await js('document.querySelector("[data-action=offline-prepare]").click()');
    await until(state('working')+'&&typeof window.__bfOfflineResolveEstimate==="function"','preparation quota preflight pending');
    await js('(()=>{navigator.serviceWorker.dispatchEvent(new Event("controllerchange"));window.__bfOfflineResolveEstimate({usage:0,quota:1024*1024*1024});return true})()');
    await until('!('+state('working')+')','obsolete preparation settled');
    check(await js(state('unobserved')+'&&'+panel+'.dataset.offlineObservationStale==="true"&&window.__bfOfflineRegisterAttempts===0'),'offline freshness prevents obsolete preparation from registering');
  } finally {
    await js('(()=>{const s=navigator.storage,d=window.__bfOfflineEstimateDescriptor;if(d)Object.defineProperty(s,"estimate",d);else delete s.estimate;delete window.__bfOfflineEstimateDescriptor;delete window.__bfOfflineResolveEstimate;return true})()');
  }
  await clickCheck();await until(state('unprepared'),'fresh real state after cancelled preparation');
  check(await js(stored)===before&&await js('(async()=>window.__bfOfflineRegisterAttempts===0&&(await navigator.serviceWorker.getRegistrations()).length===0)()',true),'offline freshness preserves all game bytes and real worker registrations');
}
try{
  const verified=await requirePreviewOrigin(origin,process.env.BODYFORGE_QA_EXPECT_ENTRY_SHA256);
  const dir=process.env.BODYFORGE_QA_ARTIFACT_DIR;
  if(dir)fs.mkdirSync(dir,{recursive:false});
  // The functional gate checks controls and storage. Keep WebGL for optional captures.
  const graphics=dir?['--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader']:
    ['--disable-gpu','--disable-webgl'];
  stage='browser';
  profile=fs.mkdtempSync(path.join(os.tmpdir(),prefix));
  chrome=spawn(process.env.CHROME_PATH||'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',[
    '--headless=new','--no-first-run','--no-default-browser-check','--disable-background-networking',
    '--disable-component-update','--no-proxy-server',...graphics,
    '--remote-debugging-address=127.0.0.1','--remote-debugging-port=0',
    '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',
    '--user-data-dir='+profile,'about:blank'
  ],{stdio:'ignore',windowsHide:true});
  identity=await waitForOwnedBrowser(profile,chrome);const tab=await newOwnedPage(identity);ws=new WebSocket(tab.webSocketDebuggerUrl);
  await new Promise((resolve,reject)=>{const t=setTimeout(()=>reject(Error('CDP open timeout')),5000);
    ws.addEventListener('open',()=>{clearTimeout(t);resolve();},{once:true});
    ws.addEventListener('error',()=>{clearTimeout(t);reject(Error('CDP open failed'));},{once:true});});
  ws.addEventListener('message',e=>{
    const m=JSON.parse(e.data),p=pending.get(m.id);
    if(p){pending.delete(m.id);clearTimeout(p.timer);m.error?p.reject(Error('CDP command failed: '+p.method+' code='+m.error.code+' '+String(m.error.message).slice(0,100))):p.resolve(m.result);}
    else if(m.method==='Runtime.exceptionThrown')errors.push('runtime-exception');
  });
  await cdp('Page.enable');await cdp('Runtime.enable');await cdp('Network.enable');
  await cdp('Network.setCacheDisabled',{cacheDisabled:true});
  await cdp('Network.setBypassServiceWorker',{bypass:true});
  await cdp('Page.addScriptToEvaluateOnNewDocument',{source:'window.__bfCameraAttempts=0;if(navigator.mediaDevices)Object.defineProperty(navigator.mediaDevices,"getUserMedia",{configurable:true,value:()=>{window.__bfCameraAttempts++;return Promise.reject(new DOMException("QA camera disabled","NotAllowedError"))}})'});
  await cdp('Page.addScriptToEvaluateOnNewDocument',{source:'window.__bfOfflineRegisterAttempts=0;Object.defineProperty(navigator.serviceWorker,"register",{configurable:true,value:()=>{window.__bfOfflineRegisterAttempts++;return Promise.reject(Error("unexpected offline install in backup QA"))}})'});
  await viewport(390);
  stage='fresh';
  const navigation=await cdp('Page.navigate',{url:origin+'/'});assert.ok(!navigation.errorText);
  await cdp('Page.bringToFront');
  await until('document.visibilityState==="visible"','owned recovery-help tab visible');
  await until('document.querySelector(".app-shell")?.dataset.fighterCreated==="false"&&!!document.querySelector("#onboarding")','fresh onboarding');
  check(await js('(async()=>{const p='+JSON.stringify(verified.entry)+';if(!document.querySelector("script[src="+JSON.stringify(p)+"]"))return false;const b=await(await fetch(p)).arrayBuffer();const h=await crypto.subtle.digest("SHA-256",b);return Array.from(new Uint8Array(h),x=>x.toString(16).padStart(2,"0")).join("")})()',true)===verified.sha256,'browser entry SHA-256 matches build');
  await go(5,'settings');
  await until('!!document.querySelector('+JSON.stringify(faq)+')','fresh FAQ');
  check(await js('!document.querySelector('+JSON.stringify(shortcut)+')&&!document.querySelector('+JSON.stringify(checker)+')'),'fresh player has no replacement shortcut');
  await go(0,'dashboard');
  await createSyntheticFighter();
  await go(5,'settings');
  await until('!!document.querySelector('+JSON.stringify(checker)+')','backup inspector loaded');
  const before=await js(stored);
  const notice='[data-help-topic="third-party-notices"]';
  await until('!!document.querySelector('+JSON.stringify(notice)+')','third-party notice panel');
  check(await js('document.querySelector('+JSON.stringify(notice)+').dataset.noticeState==="idle"'),'notices are not loaded automatically');
  await js('document.querySelector('+JSON.stringify(notice+' > summary')+').click()');
  check(await js('document.querySelector('+JSON.stringify(notice)+').dataset.noticeState==="idle"'),'opening notice panel does not fetch');
  await js('document.querySelector("[data-action=load-third-party-notices]").click()');
  await until('document.querySelector('+JSON.stringify(notice)+').dataset.noticeState==="ready"','license texts opened');
  const noticeSha=await js('(async()=>{const t=document.querySelector(".bf-third-party-notices").textContent;const h=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(t));return Array.from(new Uint8Array(h),x=>x.toString(16).padStart(2,"0")).join("")})()',true);
  check(noticeSha==='3a42112b3594638805388847f07dd8d9243322a5bfe97ac6a53dd2b6077196f6','complete displayed notice bytes match pinned public file');
  await viewport(320);check(await js('document.documentElement.scrollWidth<=innerWidth+1'),'notice viewer fits 320px');await viewport(390);
  await js('document.querySelector('+JSON.stringify(notice+' > summary')+').click()');
  check(await js(stored)===before,'license reading preserves all synthetic game bytes');
  const offline='[data-help-topic="offline-readiness"]';
  await until('document.querySelector('+JSON.stringify(offline)+')?.dataset.offlineState==="unobserved"','offline readiness mounted without observation');
  check(await js('!document.querySelector('+JSON.stringify(offline)+').open&&window.__bfOfflineRegisterAttempts===0'),'offline panel initially closed and no automatic registration');
  await js('document.querySelector('+JSON.stringify(offline+' > summary')+').click()');
  check(await js('document.querySelector('+JSON.stringify(offline)+').dataset.offlineState==="unobserved"&&window.__bfOfflineRegisterAttempts===0'),'opening offline panel does not install');
  await js('document.querySelector("[data-action=offline-check]").click()');
  await until('document.querySelector('+JSON.stringify(offline)+')?.dataset.offlineState==="unprepared"','read-only offline check');
  check(await js('(async()=>window.__bfOfflineRegisterAttempts===0&&(await navigator.serviceWorker.getRegistrations()).length===0)()',true),'read-only check does not register');
  stage='offline-observation-freshness';
  await checkOfflineFreshness();
  stage='offline-capacity-fixture';
  const fakeNames=['bodyforge-offline-v1-'+'a'.repeat(64),'bodyforge-offline-v1-'+'b'.repeat(64)];
  check(await js('(async()=>{const names='+JSON.stringify(fakeNames)+';const before=await caches.keys();if(names.some(n=>before.includes(n)))return false;for(const n of names)await caches.open(n);return true})()',true),'created only fresh disposable cache fixtures');
  stage='offline-capacity-warning';
  await js('document.querySelector("[data-action=offline-check]").click()');
  await until('!!document.querySelector("[data-offline-capacity=full]")','capacity warning');
  check(await js('!document.querySelector("[data-action=offline-cleanup]")'),'uncontrolled page cannot clean caches');
  check(await js('(async()=>(await caches.keys()).filter(n=>'+JSON.stringify(fakeNames)+'.includes(n)).length===2)()',true),'unidentified cache names preserved');
  check(await js('(async()=>{const names='+JSON.stringify(fakeNames)+';for(const n of names)if(!await caches.delete(n))return false;return !(await caches.keys()).some(n=>names.includes(n))})()',true),'removed only disposable cache fixtures');
  stage='offline-low-quota';
  await js('Object.defineProperty(navigator.storage,"estimate",{configurable:true,value:async()=>({usage:0,quota:1})});true');
  await js('document.querySelector("[data-action=offline-prepare]").click()');
  await until('document.querySelector('+JSON.stringify(offline)+')?.dataset.offlineState==="space-low"','insufficient storage blocks preparation');
  check(await js('(async()=>window.__bfOfflineRegisterAttempts===0&&(await navigator.serviceWorker.getRegistrations()).length===0)()',true),'low quota does not install or register');
  check(await js(stored)===before,'offline check and denied preparation preserve all synthetic game bytes');
  await js('delete navigator.storage.estimate;document.querySelector('+JSON.stringify(offline+' > summary')+').click();true');
  check(await js('!document.querySelector('+JSON.stringify(checker)+').open'),'inspector initially closed');
  await js('document.querySelector('+JSON.stringify(faq+' > summary')+').click()');
  for(const width of [320,390,428]){
    stage='viewport-'+width;
    await viewport(width);
    await until('matchMedia("(width: '+width+'px)").matches','viewport '+width);
    await focusShortcut();await activate();
    check(await js('document.documentElement.scrollWidth<=document.documentElement.clientWidth+1'),'no horizontal overflow '+width);
    if(width===390&&dir){const s=await cdp('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});fs.writeFileSync(path.join(dir,'inspector-390.png'),Buffer.from(s.data,'base64'),{flag:'wx'});}
    await js('document.querySelector('+JSON.stringify(checker)+').querySelector("summary").click()');
    await until('!document.querySelector('+JSON.stringify(checker)+').open','inspector closes normally');
  }
  check(await js(stored)===before,'all synthetic BODYFORGE local storage bytes unchanged');
  check(await js('window.__bfOfflineRegisterAttempts===0'),'no offline registration in backup QA');
  check(await js('window.__bfCameraAttempts===0'),'no real camera request');
  check(errors.length===0,'no uncaught page exceptions');
  stage='complete';
}catch(error){
  const code=error?.code==='QA_READINESS_TIMEOUT'?'readiness-timeout':recoveryFailureCode(error);
  process.exitCode=16;
  // Read-only, bounded observation after failure; never retry the write or hide the first error.
  let suffix='';
  if(['create-persist','create-receipt'].includes(stage)){
    let observation;
    if(ws?.readyState===1)try{observation=await js('({...('+observeBackupCreationEvidence.toString()+
      ')(),receipt:globalThis.__bfBackupReceiptProbe})')}catch{/* retain unknown evidence */}
    suffix=' '+formatBackupCreationEvidence({...observation,...createPersistTrace});
  }
  console.error('BF_BACKUP_HELP_DIAGNOSTIC '+stage+' '+code+' '+checks+suffix);
  console.error('BF_BACKUP_HELP_FAIL',stage,String(error.message).slice(0,200));
}finally{
  ws?.close();
  for(const p of pending.values()){clearTimeout(p.timer);p.reject(Error('CDP closed'));}pending.clear();
  if(chrome)try{await cleanupOwnedChrome(profile,prefix,chrome,identity);}
  catch{console.error('BF_BACKUP_HELP_CLEANUP_UNVERIFIED');process.exitCode=17;}
}
if(stage==='complete'&&!process.exitCode)console.log('BF_BACKUP_HELP_PASS',JSON.stringify({checks,widths:[320,390,428],playerBytesUnchanged:true,creation:{selectionVerified:true,queuedBeforeWrite:true,receiptVerified:true}}));
