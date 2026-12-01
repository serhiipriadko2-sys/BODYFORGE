// Real source settings export -> separate candidate settings import. Every
// profile, journal entry and file is synthetic in one owned Chrome profile.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawn} from 'node:child_process';
import assert from 'node:assert/strict';
import {requireDevOrigin,waitForOwnedBrowser,newOwnedPage,closeOwnedPage,cleanupOwnedChrome} from './owned-chrome.mjs';

const origin=process.env.BODYFORGE_QA_ORIGIN;
await requireDevOrigin(origin);
const prefix='bf-legacy-transfer-',profile=fs.mkdtempSync(path.join(os.tmpdir(),prefix));
const chrome=spawn(process.env.CHROME_PATH||'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',[
  '--headless=new','--disable-webgl','--disable-background-networking','--disable-component-update','--no-proxy-server',
  '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1','--no-first-run','--no-default-browser-check',
  '--remote-allow-origins=*','--remote-debugging-address=127.0.0.1','--remote-debugging-port=0','--user-data-dir='+profile,'about:blank'
],{stdio:'ignore'});
let browser,assertions=0;
const sockets=new Set(),q=JSON.stringify;
const eq=(a,b,label)=>{assert.deepEqual(a,b,label);assertions++};
const check=(a,label)=>{assert.ok(a,label);assertions++};
const wait=ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn,label){for(let i=0;i<240;i++){if(await fn())return;await wait(50)}throw Error('TIMEOUT '+label)}
const imports=['progression','game','profileEpoch','workoutJournal','durableJournal','profileTransactionMigration',
  'profileLegacyTransfer','profileLegacyTransferCapture','profilePartitionStore','profileTransactionSnapshot',
  'profileTransactionCopy','profileTransactionView','profileTransactionOperations','avatarLook','appearance','stepsLog','dailyPlan'];
const importApi='(async()=>{window.api={};for(const name of '+q(imports)+')Object.assign(api,await import("/src/lib/"+name+".ts"));return true})()';
async function tab(){
  const target=await newOwnedPage(browser),ws=new WebSocket(target.webSocketDebuggerUrl);
  sockets.add(ws);
  const pending=new Map(),listeners=new Map();let seq=0;
  await new Promise((resolve,reject)=>{ws.addEventListener('open',resolve,{once:true});ws.addEventListener('error',reject,{once:true})});
  ws.addEventListener('message',e=>{
    const m=JSON.parse(e.data.toString());
    if(pending.has(m.id)){const f=pending.get(m.id);pending.delete(m.id);f(m)}
    listeners.get(m.method)?.(m.params);
  });
  const cdp=(method,params={})=>new Promise((resolve,reject)=>{
    const id=++seq,timer=setTimeout(()=>{pending.delete(id);reject(Error('CDP timeout '+method))},20000);
    pending.set(id,m=>{clearTimeout(timer);m.error?reject(Error(JSON.stringify(m.error))):resolve(m.result)});
    ws.send(JSON.stringify({id,method,params}));
  });
  const js=async expression=>{
    const out=await cdp('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
    if(out.exceptionDetails)throw Error(out.exceptionDetails.exception?.description??out.exceptionDetails.text);
    return out.result.value;
  };
  await cdp('Page.enable');
  await cdp('Page.addScriptToEvaluateOnNewDocument',{source:'(()=>{window.qaMedia=0;window.qaOffline=0;const m=navigator.mediaDevices,s=navigator.serviceWorker;if(m)m.getUserMedia=()=>{qaMedia++;return Promise.reject(Error("camera forbidden"))};if(s)Object.defineProperty(s,"register",{configurable:true,value(){qaOffline++;return Promise.reject(Error("offline forbidden"))}})})()'});
  await cdp('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
  await cdp('Fetch.enable',{patterns:[{urlPattern:origin+'/?legacy-transfer-qa=*',resourceType:'Document',requestStage:'Request'}]});
  listeners.set('Fetch.requestPaused',({requestId})=>{void cdp('Fetch.fulfillRequest',{requestId,responseCode:200,responseHeaders:[{name:'Content-Type',value:'text/html; charset=utf-8'}],body:Buffer.from('<!doctype html><title>Disposable transfer QA</title>').toString('base64')})});
  await cdp('Page.navigate',{url:origin+'/?legacy-transfer-qa='+target.id});
  await until(async()=>await js('location.origin')===origin,'owned loopback page');
  await js(importApi);
  return {js,cdp,target,async actual(){
    await cdp('Fetch.disable');let loaded=false;listeners.set('Page.loadEventFired',()=>{loaded=true});
    await cdp('Page.navigate',{url:origin+'/'});await until(async()=>loaded,'ordinary app document loaded');
    listeners.delete('Page.loadEventFired');
    await until(()=>js('!!document.querySelector(".app-shell")'),'ordinary app mounted');
    await js(importApi);
  },async close(){await closeOwnedPage(browser,target);ws.close();sockets.delete(ws)}};
}
const click=async(t,selector)=>eq(await t.js('(()=>{const e=document.querySelector('+q(selector)+');if(!e||e.disabled)return false;e.click();return true})()'),true,'click '+selector);
const coins=t=>t.js('Number(document.querySelector(".currency-pill strong")?.textContent)');
const settings=async t=>{await click(t,'.mobile-nav button:nth-child(6)');await until(()=>t.js('!!document.querySelector("#progress-backup")'),'settings backup visible')};
const capture=t=>t.js('(async()=>api.captureLegacyTransactionSource(localStorage,await api.readExistingDurableJournal()))()');
const dbAbsent=(t,name)=>t.js('(async()=>!(await indexedDB.databases()).some(db=>db.name==='+q(name)+'))()');
const snapshot=async t=>{const r=await t.js('store.read()');eq(r.status,'ready','candidate ready');return r.snapshot};
async function mount(t,name,destination){
  await t.js('window.store=api.createPackedProfileStore(indexedDB,'+q(name)+');true');
  await t.js('(async()=>{const r=(await import("/@react-refresh")).default;r.injectIntoGlobalHook(window);window.$RefreshReg$=()=>{};window.$RefreshSig$=()=>type=>type;window.__vite_plugin_react_preamble_installed__=true;const m=await import("/qa/profile-transaction-app-entry.tsx");window.unmountCandidate=m.mountTransactionalApp(store,'+q(destination)+',true);return true})()');
  await until(()=>t.js('!!document.querySelector(".app-shell")'),'candidate actual app mounted');
}
async function guardCandidate(t){
  await t.js('(()=>{window.legacyCalls=0;for(const name of ["getItem","setItem","removeItem","key","clear"]){const original=Storage.prototype[name];Object.defineProperty(Storage.prototype,name,{configurable:true,value(...args){if(["getItem","setItem","removeItem"].includes(name)&&typeof args[0]==="string"&&!args[0].startsWith("bodyforge:pilot:v1")&&!args[0].startsWith("bodyforge:experimental-profile:"))return original.apply(this,args);legacyCalls++;throw Error("legacy profile access")}})}const open=indexedDB.open.bind(indexedDB);indexedDB.open=function(name,...args){if(name==="bodyforge:durable-results:v1"){legacyCalls++;throw Error("legacy journal access")}return open(name,...args)};return true})()');
}
try{
  browser=await waitForOwnedBrowser(profile,chrome);
  const source=await tab();
  const legacyDb='bodyforge:durable-results:v1';
  check(await dbAbsent(source,legacyDb),'legacy DB absent in disposable profile');
  eq(await source.js('api.readExistingDurableJournal()'),{status:'unavailable',entries:[]},'read-only export does not manufacture empty journal');
  check(await dbAbsent(source,legacyDb),'read-only open left missing DB absent');
  eq(await source.js('api.prepareCurrentLegacyTransfer()'),{status:'blocked',reason:'unavailable'},'missing journal blocks export');
  check(await dbAbsent(source,legacyDb),'blocked capture creates no DB');
  const seed=await source.js('(async()=>{const p={profileId:"transfer-synthetic",creditedWorkoutIds:[],xp:0,coins:100,workouts:[],game:{...api.freshGame(),created:true,nickname:"DISPOSABLE TRANSFER"}};const done={schemaVersion:1,profileId:p.profileId,sessionId:"transfer-paid",mode:"training",floor:null,durationMs:65000,finishedAt:"2026-11-25T10:00:00.000Z",repetitions:20};const paid=api.addCompletedWorkout(p,65000,new Date(done.finishedAt),{sessionId:done.sessionId,mode:"training"});const raw=JSON.stringify(paid,null,2),backup=JSON.stringify(p);const epoch="11111111-1111-4111-8111-111111111111";localStorage.setItem(api.STORAGE_KEY,raw);localStorage.setItem(api.PROFILE_BACKUP_KEY,backup);localStorage.setItem(api.PROFILE_EPOCH_KEY,epoch);localStorage.setItem(api.AVATAR_LOOK_KEY,JSON.stringify({version:1,skin:"sand",hair:"ink",trim:"glacier",visor:false},null,2));localStorage.setItem(api.APPEARANCE_KEY,JSON.stringify({...api.DEFAULT_APPEARANCE,palette:"copper"},null,2));const entry=api.resultJournalEntry(done);const staged=await api.stageDurableResults([entry],backup),marked=await api.markDurableResults([entry],"settled");return {raw,backup,epoch,staged:staged.status,marked:marked.status}})()');
  eq([seed.staged,seed.marked],['saved','saved'],'actual legacy durable paid original seeded');
  await source.actual();
  await until(async()=>await coins(source)===135&&!await source.js('!!document.querySelector("[data-storage-status]")'),'ordinary app ready with exact paid wallet');
  await settings(source);
  await until(()=>source.js('!!document.querySelector("[data-legacy-transfer-export]")'),'actual lazy source export UI visible');
  const before=await capture(source);
  eq(before.status,'captured','source exact pre-export observation');
  eq(before.capture.local.find(r=>r.key==='bodyforge:pilot:v1').raw,seed.raw,'source exact primary preserved before export');
  eq(before.capture.local.find(r=>r.key==='bodyforge:pilot:v1:epoch').raw,seed.epoch,'source epoch present');
  eq(before.capture.durable.length,1,'one paid durable original');
  check(before.capture.auxiliary.avatarLook!==null&&before.capture.auxiliary.appearance!==null,'source auxiliary originals present');
  await source.js('(()=>{window.qaWrites=0;for(const method of ["setItem","removeItem","clear"]){const old=Storage.prototype[method];Storage.prototype[method]=function(...args){qaWrites++;return old.apply(this,args)}}for(const method of ["put","add","delete","clear"]){const old=IDBObjectStore.prototype[method];IDBObjectStore.prototype[method]=function(...args){qaWrites++;return old.apply(this,args)}}const make=URL.createObjectURL;URL.createObjectURL=function(b){window.transferBlob=b;return make.call(URL,b)};HTMLAnchorElement.prototype.click=function(){};return true})()');
  await click(source,'[data-legacy-transfer-export] summary');
  await click(source,'[data-action=prepare-legacy-transfer]');
  await until(()=>source.js('!!document.querySelector("[data-action=download-legacy-transfer]")'),'actual transfer file prepared');
  await click(source,'[data-action=download-legacy-transfer]');
  check(await source.js('transferBlob instanceof Blob'),'actual local Blob download without owner filesystem');
  const json=await source.js('transferBlob.text()'),decoded=JSON.parse(json);
  eq(decoded.exportFormat,'bodyforge-legacy-transfer','versioned transfer format');
  eq(decoded.capture,before.capture,'actual source file retains every observed raw string');
  eq(await source.js('qaWrites'),0,'actual export performs zero localStorage/IDB record writes');
  eq(await capture(source),before,'source exact readback after download preparation');
  eq(await source.js('qaMedia'),0,'source no camera');
  const bad=JSON.stringify({...decoded,sha256:'0'.repeat(64)});
  const unresolved=await source.js('(async()=>{const c='+q(before.capture)+';const changed={...c,durable:c.durable.map(r=>({...r,state:"active"}))};return (await api.exportLegacyTransfer(changed,changed)).json})()');
  check(typeof unresolved==='string','unresolved evidence file exported without silently dropping records');

  const target=await tab();await guardCandidate(target);
  const targetName='legacy-transfer-target',targetDb='bodyforge:experimental-profile:v3:'+targetName;
  await target.js('(async()=>{const p={profileId:"separate-candidate",creditedWorkoutIds:[],xp:0,coins:100,workouts:[],game:{...api.freshGame(),created:true}};const s=api.createPackedProfileStore(indexedDB,"legacy-transfer-host");return await s.initialize([{key:api.STORAGE_KEY,raw:JSON.stringify(p)}])})()').then(r=>eq(r.status,'committed','separate candidate host seeded'));
  await mount(target,'legacy-transfer-host',targetName);
  await until(async()=>await coins(target)===100,'candidate host initial wallet');
  const hostBefore=await snapshot(target);
  await settings(target);
  await until(()=>target.js('!!document.querySelector("[data-action=inspect-legacy-transfer]")'),'actual import UI visible');
  async function pick(text){
    await target.js('(()=>{const input=document.querySelector("[data-action=inspect-legacy-transfer]"),dt=new DataTransfer();dt.items.add(new File(['+q(text)+'],"transfer.json",{type:"application/json"}));input.files=dt.files;input.dispatchEvent(new Event("change",{bubbles:true}));return true})()');
  }
  const status=()=>target.js('document.querySelector("[data-legacy-transfer-import]")?.dataset.legacyTransferImport');
  await pick(bad);await until(async()=>await status()==='rejected','tampered digest rejected in actual UI');
  eq(await target.js('!!document.querySelector("[data-action=confirm-legacy-transfer]")'),false,'tamper offers no write');
  check(await dbAbsent(target,targetDb),'tamper creates no target DB');
  await pick(unresolved);await until(async()=>await status()==='evidence-only','active result retains evidence only');
  eq(await target.js('!!document.querySelector("[data-action=confirm-legacy-transfer]")'),false,'unresolved source offers no write');
  check(await dbAbsent(target,targetDb),'unresolved source creates no target');
  await pick(json);await until(async()=>await status()==='planned','valid transfer preview ready');
  check(await dbAbsent(target,targetDb),'valid inspection makes no target write');
  check(await target.js('document.querySelector("[data-legacy-transfer-import] [role=group]")?.textContent.includes("135")'),'preview shows actual incoming wallet');
  await click(target,'[data-action=cancel-legacy-transfer]');
  eq(await status(),'idle','cancel removes plan');
  check(await dbAbsent(target,targetDb),'cancel makes no target DB');
  eq(await snapshot(target),hostBefore,'preview and cancellation do not change host');
  await pick(json);await until(async()=>await status()==='planned','second valid inspection');
  await click(target,'[data-action=confirm-legacy-transfer]');
  await until(async()=>await status()==='verified','explicit restore independently verified');
  const restored=await target.js('(async()=>{const s=api.createPackedProfileStore(indexedDB,'+q(targetName)+');return await s.read()})()');
  eq(restored.status,'ready','new V3 target ready');
  const expected=await target.js('(async()=>{const r=await api.inspectLegacyTransfer('+q(json)+');return r.plan.migration.entries})()');
  eq(restored.snapshot.entries,expected,'exact copied logical records');
  const aux=restored.snapshot.entries.find(r=>r.key==='bodyforge:experimental-profile:legacy-auxiliary:v1');
  eq(JSON.parse(aux.raw),{schemaVersion:1,sourceDigest:decoded.sha256,auxiliary:before.capture.auxiliary},'inert exact auxiliary originals and source digest retained atomically');
  eq(await snapshot(target),hostBefore,'candidate host unchanged by restore');
  eq(await coins(target),100,'source host UI not switched');
  eq(await capture(source),before,'original legacy profile and journal unchanged after V3 restore');
  await pick(json);await until(async()=>await status()==='planned','repeat file inspection');
  await click(target,'[data-action=confirm-legacy-transfer]');
  await until(async()=>await status()==='unknown','repeat restore refuses existing destination');
  eq(await target.js('(async()=>api.createPackedProfileStore(indexedDB,'+q(targetName)+').read())()'),restored,'existing destination exact after refused repeat');
  eq(await target.js('legacyCalls'),0,'candidate uses no legacy wallet or journal');
  eq(await target.js('qaMedia'),0,'candidate no camera');
  await target.js('unmountCandidate();true');await target.close();

  const reopened=await tab();await guardCandidate(reopened);await mount(reopened,targetName,null);
  await until(async()=>await coins(reopened)===135,'independent actual app reopens imported wallet');
  eq(await snapshot(reopened),restored.snapshot,'reopen does not replay paid result or alter originals');
  const next=await reopened.js('(async()=>{const r=await store.read();return await api.exportCandidateCopy(store,r.snapshot.revision)})()');
  eq(next.status,'ready','candidate backup remains available after transfer');
  const retained=await reopened.js('(async()=>{const r=await api.inspectCandidateCopy('+q(next.json)+');return r.status==="planned"?r.plan.entries:null})()');
  eq(retained,restored.snapshot.entries,'candidate backup preserves exact auxiliary archive');
  eq(await reopened.js('legacyCalls'),0,'independent reopen uses no legacy wallet or journal');
  eq(await capture(source),before,'source remains unchanged through independent reopen');
  eq(await source.js('qaWrites'),0,'no source writes through transfer flow');
  await reopened.js('unmountCandidate();true');await reopened.close();
  console.log('BODYFORGE_LEGACY_TRANSFER_PASS',JSON.stringify({assertions,sourceExportUi:true,targetImportUi:true,exactSource:true,
    inertAuxiliary:true,tamperReject:true,evidenceOnly:true,cancelNoWrites:true,existingDestinationFence:true,
    independentReopen:true,readAbsentNoCreate:true,productionRouting:false,physicalCamera:false}));
}catch(error){console.error('BODYFORGE_LEGACY_TRANSFER_FAIL',error.stack||String(error));process.exitCode=1}
finally{
  for(const ws of sockets)ws.close();
  try{await cleanupOwnedChrome(profile,prefix,chrome,browser)}catch(error){console.error('QA_OWNED_CLEANUP FAIL',String(error));process.exitCode ||= 2}
}
