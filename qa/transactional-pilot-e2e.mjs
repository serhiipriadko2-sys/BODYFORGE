// Real compiled ordinary application -> isolated compiled V3 pilot -> second
// isolated origin. Only synthetic records and an owned disposable browser.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {requirePreviewOrigin,waitForOwnedBrowser,newOwnedPage,cleanupOwnedChrome} from './owned-chrome.mjs';
import {buildTransactionalPilot,serveTransactionalPilot} from './transactional-pilot-build.mjs';

const origin=process.env.BODYFORGE_QA_ORIGIN;
await requirePreviewOrigin(origin,process.env.BODYFORGE_QA_EXPECT_ENTRY_SHA256);
const artifact=await buildTransactionalPilot();
console.log('PILOT_ARTIFACT',JSON.stringify({directory:artifact.directory,files:artifact.files.length,bytes:artifact.bytes,sha256:artifact.sha256,entry:artifact.entry}));
const sha=text=>createHash('sha256').update(text).digest('hex');
const prefix='bf-compiled-pilot-',profile=fs.mkdtempSync(path.join(os.tmpdir(),prefix));
const chrome=spawn(process.env.CHROME_PATH||'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',[
  '--headless=new','--disable-webgl','--disable-background-networking','--disable-component-update','--no-proxy-server',
  '--disable-background-timer-throttling','--disable-renderer-backgrounding','--disable-backgrounding-occluded-windows',
  '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1','--no-first-run','--no-default-browser-check',
  '--remote-allow-origins=*','--remote-debugging-address=127.0.0.1','--remote-debugging-port=0','--user-data-dir='+profile,'about:blank'
],{stdio:'ignore'});
let browser,pilot,other,destination,recovery,assertions=0;
const sockets=new Set(),tabs=[],q=JSON.stringify;
const eq=(a,b,label)=>{assert.deepEqual(a,b,label);assertions++};
const check=(a,label)=>{assert.ok(a,label);assertions++};
const wait=ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn,label){for(let i=0;i<240;i++){if(await fn())return;await wait(50)}throw Error('TIMEOUT '+label)}
const KEY='bodyforge:pilot:v1',BACKUP=KEY+':backup',EPOCH=KEY+':epoch',LEGACY_DB='bodyforge:durable-results:v1';
const LEGACY_REVISION_DB='bodyforge:legacy-profile-revision:v1';
const PILOT_DB='bodyforge:experimental-profile:v3:compiled-pilot';
const AUX='bodyforge:experimental-profile:legacy-auxiliary:v1';
const AUTHORITY='bodyforge:experimental-profile:authority:v1';
const EVIDENCE='bodyforge:experimental-profile:evidence:';
const epoch='11111111-1111-4111-8111-111111111111';
const finishedAt='2026-11-25T10:00:00.000Z';
const player={profileId:'synthetic-cross-origin',creditedWorkoutIds:[],xp:0,coins:100,workouts:[],game:{created:true,
  nickname:'SYNTHETIC PILOT',build:'lean',muscles:{arms:0,core:0,legs:0,back:0},outfit:'base',ownedOutfits:['base'],
  lastLoginDay:null,lastQuestClaimDay:null,highestClearedFloor:0,bestGhost:null}};
const workout={id:'pilot-paid',finishedAt,durationMs:65000,repetitions:20,xp:120,mode:'training'};
const paid={...player,creditedWorkoutIds:[workout.id],xp:120,coins:135,workouts:[workout],
  totals:{workouts:1,repetitions:20,bestDurationMs:65000}};
const primary=JSON.stringify(paid,null,2),backup=JSON.stringify(player);
const auxAppearance='{"version":1,"palette":"copper","customAccent":"#65ead0","material":"glass","highContrast":false}';
const durable={key:KEY+':result:'+workout.id,raw:JSON.stringify({schemaVersion:1,profileId:player.profileId,
  sessionId:workout.id,mode:'training',floor:null,durationMs:65000,finishedAt,repetitions:20}),baseProfileRaw:backup,state:'settled'};
async function tab(staleHints=false){
  const target=await newOwnedPage(browser),ws=new WebSocket(target.webSocketDebuggerUrl);
  sockets.add(ws);
  const pending=new Map(),listeners=new Map();let seq=0,errors=0;
  await new Promise((resolve,reject)=>{ws.addEventListener('open',resolve,{once:true});ws.addEventListener('error',reject,{once:true})});
  ws.addEventListener('message',e=>{
    const m=JSON.parse(e.data.toString());
    if(pending.has(m.id)){const f=pending.get(m.id);pending.delete(m.id);f(m)}
    listeners.get(m.method)?.(m.params);
  });
  const cdp=(method,params={})=>new Promise((resolve,reject)=>{
    const id=++seq,timer=setTimeout(()=>{pending.delete(id);reject(Object.assign(Error('CDP timeout '+method),{code:'QA_CDP_TIMEOUT'}))},20000);
    pending.set(id,m=>{clearTimeout(timer);m.error?reject(Error(JSON.stringify(m.error))):resolve(m.result)});
    ws.send(JSON.stringify({id,method,params}));
  });
  const js=async expression=>{
    const out=await cdp('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
    if(out.exceptionDetails)throw Error(out.exceptionDetails.exception?.description??out.exceptionDetails.text);
    return out.result.value;
  };
  await cdp('Page.enable');await cdp('Runtime.enable');
  listeners.set('Runtime.exceptionThrown',()=>errors++);
  const init='(()=>{window.qaMedia=0;window.qaWorkerRegistrations=0;const m=navigator.mediaDevices,s=navigator.serviceWorker;if(m)m.getUserMedia=()=>{qaMedia++;return Promise.reject(Error("camera forbidden"))};if(s){const register=s.register.bind(s);Object.defineProperty(s,"register",{configurable:true,value(...args){qaWorkerRegistrations++;return register(...args)}})}'+
    (staleHints?'const BC=window.BroadcastChannel;if(BC)window.BroadcastChannel=class extends BC{set onmessage(_value){}get onmessage(){return null}};window.addEventListener("focus",e=>e.stopImmediatePropagation(),true);document.addEventListener("visibilitychange",e=>e.stopImmediatePropagation(),true);':'')+
    '})()';
  await cdp('Page.addScriptToEvaluateOnNewDocument',{source:init});
  await cdp('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
  async function go(url){
    let loaded=false;listeners.set('Page.loadEventFired',()=>{loaded=true});
    const result=await cdp('Page.navigate',{url});
    if(result.errorText)throw Error(result.errorText);
    await until(async()=>loaded&&await js('location.href')===url,'document '+url);
    listeners.delete('Page.loadEventFired');
  }
  async function blank(base){
    const url=base+'/?compiled-pilot-seed='+target.id;
    await cdp('Fetch.enable',{patterns:[{urlPattern:url,resourceType:'Document',requestStage:'Request'}]});
    listeners.set('Fetch.requestPaused',({requestId})=>{void cdp('Fetch.fulfillRequest',{requestId,responseCode:200,responseHeaders:[{name:'Content-Type',value:'text/html; charset=utf-8'}],body:Buffer.from('<!doctype html><title>Disposable pilot fixture</title>').toString('base64')})});
    try{await go(url)}finally{await cdp('Fetch.disable');listeners.delete('Fetch.requestPaused')}
  }
  const tab={js,go,blank,errors:()=>errors};tabs.push(tab);return tab;
}
const click=async(t,selector)=>eq(await t.js('(()=>{const e=document.querySelector('+q(selector)+');if(!e||e.disabled)return false;e.click();return true})()'),true,'click '+selector);
const coins=t=>t.js('Number(document.querySelector(".currency-pill strong")?.textContent)');
const status=t=>t.js('document.querySelector("[data-pilot-state]")?.dataset.pilotState');
const ready=(t,n)=>until(async()=>await coins(t)===n&&!await t.js('!!document.querySelector("[data-storage-status]")'),'ready wallet '+n);
const settings=async t=>{await click(t,'.mobile-nav button:nth-child(6)');await until(()=>t.js('!!document.querySelector("#progress-backup")'),'settings backup visible')};
const inventory=t=>t.js('(async()=>(await indexedDB.databases()).map(x=>x.name).sort())()');
async function snapshot(t){
  return t.js('(async()=>{const name='+q(PILOT_DB)+',db=await new Promise((r,j)=>{const a=indexedDB.open(name,1);a.onupgradeneeded=()=>a.transaction.abort();a.onsuccess=()=>r(a.result);a.onerror=()=>j(a.error)});let read;try{read=await new Promise((r,j)=>{const tx=db.transaction(["revision","records"],"readonly"),head=tx.objectStore("revision").get("head"),rows=tx.objectStore("records").getAll();tx.oncomplete=()=>r({head:head.result,rows:rows.result});tx.onabort=()=>j(tx.error)})}finally{db.close()}const entries=[];for(const row of read.rows){let raw;if(row.raw.startsWith("r:"))raw=row.raw.slice(2);else{const end=row.raw.indexOf(":",2),bytes=Uint8Array.from(atob(row.raw.slice(end+1)),c=>c.charCodeAt(0)),expanded=await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"))).text();raw=JSON.parse(expanded);if(raw.length!==Number(row.raw.slice(2,end)))throw Error("decoded size")};entries.push({key:row.key,raw})}return {revision:read.head.generation+":"+read.head.sequence,entries}})()');
}
const raw=(s,key)=>s.entries.find(r=>r.key===key)?.raw;
const wallet=s=>JSON.parse(raw(s,KEY));
const interceptDownload=t=>t.js('(()=>{const make=URL.createObjectURL;URL.createObjectURL=function(b){window.qaBlob=b;return make.call(URL,b)};HTMLAnchorElement.prototype.click=function(){};return true})()');
async function pick(t,text,selector='[data-action=inspect-pilot-file]'){
  await t.js('(()=>{const input=document.querySelector('+q(selector)+'),dt=new DataTransfer();dt.items.add(new File(['+q(text)+'],"pilot.json",{type:"application/json"}));input.files=dt.files;input.dispatchEvent(new Event("change",{bubbles:true}));return true})()');
}
const hasPlan=(t,kind)=>t.js('document.querySelector("[data-pilot-plan]")?.dataset.pilotPlan==='+q(kind));
async function legacyRead(t){
  return t.js('(async()=>{const db=await new Promise((r,j)=>{const a=indexedDB.open('+q(LEGACY_DB)+',1);a.onupgradeneeded=()=>a.transaction.abort();a.onsuccess=()=>r(a.result);a.onerror=()=>j(a.error)});try{const rows=await new Promise((r,j)=>{const tx=db.transaction("results","readonly"),get=tx.objectStore("results").getAll();tx.oncomplete=()=>r(get.result);tx.onabort=()=>j(tx.error)});return {primary:localStorage.getItem('+q(KEY)+'),backup:localStorage.getItem('+q(BACKUP)+'),epoch:localStorage.getItem('+q(EPOCH)+'),appearance:localStorage.getItem("bodyforge:appearance:v1"),rows}}finally{db.close()}})()');
}
async function legacyReceipt(t){
  return t.js('(async()=>{const name='+q(LEGACY_REVISION_DB)+';if(!(await indexedDB.databases()).some(x=>x.name===name))throw Error("missing legacy receipt store");const db=await new Promise((resolve,reject)=>{const a=indexedDB.open(name,1);a.onupgradeneeded=()=>a.transaction.abort();a.onerror=a.onblocked=reject;a.onsuccess=()=>resolve(a.result)});try{return await new Promise((resolve,reject)=>{const tx=db.transaction("revision","readonly"),get=tx.objectStore("revision").get("wallet");tx.oncomplete=()=>resolve(get.result);tx.onabort=tx.onerror=reject})}finally{db.close()}})()');
}
function verifyDigest(json){
  const parsed=JSON.parse(json),{sha256,...payload}=parsed;
  eq(sha256,sha(JSON.stringify(payload)),'independent file digest');
  return parsed;
}
try{
  pilot=await serveTransactionalPilot(artifact);other=await serveTransactionalPilot(artifact);
  check(new Set([origin,pilot.origin,other.origin]).size===3,'three distinct loopback origins');
  const response=await fetch(pilot.url,{redirect:'error',signal:AbortSignal.timeout(3000)});
  eq(response.status,200,'compiled pilot shell served');
  eq(sha(Buffer.from(await response.arrayBuffer())),artifact.files.find(f=>f.path==='qa/transactional-pilot.html').sha256,'served HTML exact artifact');
  eq(response.headers.get('cache-control'),'no-store','pilot shell not cached');
  for(const name of ['/','/index.html','/manifest.webmanifest','/bodyforge-offline.js','/qa/transactional-pilot.html',
    '/src/main.tsx','/.bodyforge-qa/private.json','/pilot?activate=1','/%2e%2e/index.html']){
    eq((await fetch(pilot.origin+name,{redirect:'error',signal:AbortSignal.timeout(3000)})).status,404,'pilot denies '+name);
  }
  const ordinary=await (await fetch(origin+'/',{signal:AbortSignal.timeout(3000)})).text();
  check(!ordinary.includes(artifact.entry),'ordinary shell has no pilot entry');
  browser=await waitForOwnedBrowser(profile,chrome);
  const source=await tab();await source.blank(origin);
  await source.js('(async()=>{localStorage.setItem('+q(KEY)+','+q(primary)+');localStorage.setItem('+q(BACKUP)+','+q(backup)+');localStorage.setItem('+q(EPOCH)+','+q(epoch)+');localStorage.setItem("bodyforge:appearance:v1",'+q(auxAppearance)+');const db=await new Promise((r,j)=>{const a=indexedDB.open('+q(LEGACY_DB)+',1);a.onupgradeneeded=()=>a.result.createObjectStore("results",{keyPath:"key"});a.onsuccess=()=>r(a.result);a.onerror=()=>j(a.error)});try{await new Promise((r,j)=>{const tx=db.transaction("results","readwrite",{durability:"strict"});tx.objectStore("results").put('+q({schemaVersion:1,...durable})+');tx.oncomplete=r;tx.onabort=()=>j(tx.error)})}finally{db.close()}return true})()');
  await source.go(origin+'/');await ready(source,135);
  await settings(source);await until(()=>source.js('!!document.querySelector("[data-legacy-transfer-export]")'),'compiled legacy export visible');
  const sourceBefore=await legacyRead(source);
  const sourceInventory=[LEGACY_DB,LEGACY_REVISION_DB].sort();
  eq(await inventory(source),sourceInventory,'ordinary replay creates only legacy journal and revision receipt');
  const sourceReceipt=sha(JSON.stringify({primary,backup,epoch}));
  eq(await legacyReceipt(source),sourceReceipt,'ordinary receipt binds exact original wallet');
  eq(sourceBefore,{primary,backup,epoch,appearance:auxAppearance,rows:[{schemaVersion:1,...durable}]},'actual ordinary source exact fixture');
  await source.js('(()=>{window.qaWrites=0;for(const m of ["setItem","removeItem","clear"]){const old=Storage.prototype[m];Storage.prototype[m]=function(...args){qaWrites++;return old.apply(this,args)}}for(const m of ["put","add","delete","clear"]){const old=IDBObjectStore.prototype[m];IDBObjectStore.prototype[m]=function(...args){qaWrites++;return old.apply(this,args)}}return true})()');
  await interceptDownload(source);
  await click(source,'[data-legacy-transfer-export] summary');
  await click(source,'[data-action=prepare-legacy-transfer]');
  await until(()=>source.js('!!document.querySelector("[data-action=download-legacy-transfer]")'),'source export prepared');
  await click(source,'[data-action=download-legacy-transfer]');
  const legacy=await source.js('qaBlob.text()'),legacyFile=verifyDigest(legacy);
  eq(legacyFile.capture.durable,[durable],'file exact paid history');
  eq(legacyFile.capture.auxiliary.appearance,auxAppearance,'file exact auxiliary');
  eq(await source.js('qaWrites'),0,'ordinary export zero record writes');
  eq(await legacyReceipt(source),sourceReceipt,'read-only export preserves exact revision receipt');

  const a=await tab();await a.go(pilot.url);
  await until(async()=>await status(a)==='import','absent pilot import only');
  eq(await inventory(a),[],'opening absent pilot creates no DB');
  eq(await a.js('!!document.querySelector(".app-shell")'),false,'absent profile cannot enter gameplay');
  eq(await a.js('localStorage.getItem('+q(KEY)+')'),null,'no legacy wallet on pilot origin');
  const bad=JSON.stringify({...legacyFile,sha256:'0'.repeat(64)});
  await pick(a,bad);await until(()=>a.js('document.querySelector(".bf-pilot-start [role=status]")?.textContent.includes("не прошёл")'),'tampered file rejected');
  eq(await a.js('!!document.querySelector("[data-action=confirm-pilot-file]")'),false,'tamper no confirmation');
  eq(await inventory(a),[],'tamper no destination DB');
  await pick(a,legacy);await until(()=>hasPlan(a,'legacy'),'valid legacy preview');
  eq(await inventory(a),[],'valid inspection still no destination');
  await click(a,'[data-action=cancel-pilot-file]');
  eq(await a.js('!!document.querySelector("[data-pilot-plan]")'),false,'cancel removes plan');
  eq(await inventory(a),[],'cancel no write');
  await pick(a,legacy);await until(()=>hasPlan(a,'legacy'),'second file preview');
  await click(a,'[data-action=confirm-pilot-file]');await until(async()=>await status(a)==='verified','explicit copy and exact readback');
  eq(await a.js('!!document.querySelector(".app-shell")'),false,'copy verified before explicit open');
  eq(await inventory(a),[PILOT_DB],'only new pilot database created');
  const imported=await snapshot(a);
  eq(raw(imported,KEY),primary,'cross-origin exact primary');
  eq(raw(imported,BACKUP),backup,'cross-origin exact fallback');
  eq(raw(imported,EPOCH),epoch,'cross-origin exact generation');
  eq(JSON.parse(raw(imported,EVIDENCE+durable.key)),{schemaVersion:1,...durable},'cross-origin exact settled original');
  eq(JSON.parse(raw(imported,AUX)),{schemaVersion:1,sourceDigest:legacyFile.sha256,auxiliary:legacyFile.capture.auxiliary},'cross-origin exact inert settings');
  eq(await a.js('localStorage.getItem("bodyforge:appearance:v1")'),null,'archived preferences not applied');
  eq(await legacyRead(source),sourceBefore,'ordinary source untouched by target import');
  eq(await legacyReceipt(source),sourceReceipt,'isolated import preserves source receipt');
  await click(a,'[data-action=open-pilot-copy]');await ready(a,135);
  await a.go(pilot.url);await ready(a,135);
  eq(await snapshot(a),imported,'reload exact and no reward replay');
  eq(await a.js('!!document.querySelector("[data-action=inspect-pilot-file]")'),false,'existing profile has no overwrite import');

  // A stale ordinary client can change its own origin but cannot address the
  // pilot origin. Deliberate synthetic mutation only; no owner data involved.
  await source.js('localStorage.setItem('+q(KEY)+','+q(JSON.stringify({...paid,coins:900}))+');true');
  eq(JSON.parse((await legacyRead(source)).primary).coins,900,'old-origin stale mutation actually happened');
  eq(await snapshot(a),imported,'old origin cannot mutate pilot wallet or originals');
  eq(await inventory(source),sourceInventory,'old origin has only its legacy journal and revision receipt');
  eq(await legacyReceipt(source),sourceReceipt,'uncooperative stale write cannot silently publish a new receipt');
  eq(await inventory(a),[PILOT_DB],'pilot origin has no legacy database');

  // Lost invalidation hints in one tab are injected to test the real stale
  // CAS boundary, not the convenience BroadcastChannel notification path.
  const b=await tab(true);await b.go(pilot.url);await ready(b,135);
  await click(a,'.mobile-nav button:nth-child(4)'); // navigation only; use actual quests below
  await click(a,'.mobile-nav button:nth-child(3)');
  await click(b,'.mobile-nav button:nth-child(3)');
  // The actual quest route is detected from the DOM, not a fabricated reward.
  if(!await a.js('!!document.querySelector("#quests .quest-card:first-child button")')){
    await click(a,'.mobile-nav button:nth-child(1)');
  }
  if(!await b.js('!!document.querySelector("#quests .quest-card:first-child button")')){
    await click(b,'.mobile-nav button:nth-child(1)');
  }
  await until(()=>a.js('!!document.querySelector("#quests .quest-card:first-child button")'),'first daily quest actual UI');
  await until(()=>b.js('!!document.querySelector("#quests .quest-card:first-child button")'),'second daily quest actual UI');
  eq(await coins(b),135,'second tab stale proposal begins at original wallet');
  await click(a,'#quests .quest-card:first-child button');await ready(a,145);
  const afterClaim=await snapshot(a);
  eq(wallet(afterClaim).coins,145,'exact one daily login grant');
  eq(raw(afterClaim,BACKUP),primary,'previous primary is exact fallback');
  eq(raw(afterClaim,EVIDENCE+durable.key),raw(imported,EVIDENCE+durable.key),'paid original unchanged');
  eq(raw(afterClaim,AUX),raw(imported,AUX),'inert auxiliary archive unchanged');
  check(afterClaim.revision!==imported.revision,'new wallet revision');
  eq(await coins(b),135,'lost hint leaves second UI stale before commit');
  await click(b,'#quests .quest-card:first-child button');
  await until(()=>b.js('document.querySelector("[data-storage-status]")?.dataset.storageStatus==="conflict"'),'actual stale proposal conflicts');
  eq(await snapshot(b),afterClaim,'stale proposal zero changes to durable snapshot');
  await b.go(pilot.url);await ready(b,145);
  eq(await snapshot(b),afterClaim,'independent tab reload authoritative wallet');

  await settings(b);await interceptDownload(b);
  await click(b,'[data-action=prepare-candidate-copy]');
  await until(()=>b.js('!!document.querySelector("[data-action=download-candidate-copy]")'),'candidate export prepared');
  await click(b,'[data-action=download-candidate-copy]');
  const copy=await b.js('qaBlob.text()'),copyFile=verifyDigest(copy);
  eq(copyFile.snapshot,afterClaim,'compiled candidate file exact snapshot');

  const c=await tab();await c.blank(other.origin);
  await c.js('localStorage.setItem('+q(KEY)+',"synthetic-foreign-wallet");true');
  await c.go(other.url);await until(async()=>await status(c)==='blocked','foreign local wallet blocks pilot startup');
  eq(await inventory(c),[],'foreign wallet block creates no pilot database');
  eq(await c.js('localStorage.getItem('+q(KEY)+')'),'synthetic-foreign-wallet','foreign wallet is not removed');
  // Remove only this test-created fixture, then reobserve absent storage.
  await c.js('localStorage.removeItem('+q(KEY)+');true');
  await click(c,'[data-action=recheck-pilot]');await until(async()=>await status(c)==='import','fresh second isolated origin');
  await pick(c,copy);await until(()=>hasPlan(c,'candidate'),'candidate copy file preview');
  eq(await inventory(c),[],'second origin preview no writes');
  await click(c,'[data-action=confirm-pilot-file]');await until(async()=>await status(c)==='verified','second origin exact copy verified');
  const restored=await snapshot(c);
  eq(restored.entries,afterClaim.entries,'cross-origin candidate copy exact all originals');
  check(restored.revision!==afterClaim.revision,'independent generation for restored copy');
  await click(c,'[data-action=open-pilot-copy]');await ready(c,145);
  await c.go(other.url);await ready(c,145);
  eq(await snapshot(c),restored,'second origin reopen exact');
  eq(await snapshot(a),afterClaim,'first pilot source unchanged by reverse copy');

  // Preserve a damaged primary plus valid fallback in a structurally valid
  // partition. The actual pilot recovery UI must never offer a fresh reset.
  await c.js('(async()=>{const db=await new Promise((r,j)=>{const a=indexedDB.open('+q(PILOT_DB)+',1);a.onsuccess=()=>r(a.result);a.onerror=()=>j(a.error)});try{await new Promise((r,j)=>{const tx=db.transaction(["records","revision"],"readwrite",{durability:"strict"}),rows=tx.objectStore("records"),meta=tx.objectStore("revision"),old=rows.get('+q(KEY)+'),head=meta.get("head");head.onsuccess=()=>{const replacement="r:{damaged";const next={...head.result,codeUnits:head.result.codeUnits-old.result.raw.length+replacement.length};rows.put({key:'+q(KEY)+',raw:replacement});meta.put(next,"head")};tx.oncomplete=r;tx.onabort=()=>j(tx.error)})}finally{db.close()}return true})()');
  await c.go(other.url);
  await until(()=>c.js('document.querySelector("[data-storage-status]")?.dataset.storageStatus==="recovery-required"'),'damaged wallet recovery without reset');
  eq(await c.js('!!document.querySelector("[data-action=request-fresh]")'),false,'pilot recovery has no fresh reset');
  check(await c.js('!!document.querySelector("[data-action=restore-backup]")'),'pilot recovery retains explicit backup option');
  const damaged=await snapshot(c);
  eq(raw(damaged,KEY),'{damaged','damaged original retained');
  eq(raw(damaged,BACKUP),raw(restored,BACKUP),'fallback unchanged during recovery observation');

  // Corrupt a single physical row in the disposable restored target. The
  // head still names it. Reload must block rather than create/reset a wallet.
  await c.js('(async()=>{const db=await new Promise((r,j)=>{const a=indexedDB.open('+q(PILOT_DB)+',1);a.onsuccess=()=>r(a.result);a.onerror=()=>j(a.error)});try{await new Promise((r,j)=>{const tx=db.transaction("records","readwrite",{durability:"strict"});tx.objectStore("records").delete('+q(KEY)+');tx.oncomplete=r;tx.onabort=()=>j(tx.error)})}finally{db.close()}return true})()');
  await c.go(other.url);await until(async()=>await status(c)==='blocked','corrupted destination blocked');
  eq(await c.js('!!document.querySelector(".app-shell")'),false,'damaged destination not opened as empty');
  eq(await c.js('!!document.querySelector("[data-action=inspect-pilot-file]")'),false,'damaged existing database not overwriteable');
  eq(await inventory(c),[PILOT_DB],'damaged database retained');
  eq(await snapshot(a),afterClaim,'damaging isolated copy does not affect first pilot');
  // Directed handover: close writes at the source, then transfer exact
  // latest data to the chosen fresh origin. Keep the two retired originals.
  destination=await serveTransactionalPilot(artifact);recovery=await serveTransactionalPilot(artifact);
  check(new Set([origin,pilot.origin,other.origin,destination.origin,recovery.origin]).size===5,'five isolated origins');
  const dataRows=s=>s.entries.filter(row=>row.key!==AUTHORITY);
  const marker=s=>JSON.parse(raw(s,AUTHORITY));
  async function fillDestination(t,value){
    eq(await t.js('(()=>{const e=document.querySelector("[data-action=handover-destination]");if(!e||e.disabled)return false;Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(e,'+q(value)+');e.dispatchEvent(new Event("input",{bubbles:true}));return true})()'),true,'enter handover destination');
  }
  async function sealAt(t,receiver,target,wrongReceiver=null){
    const sourceBefore=await snapshot(t);
    await settings(t);await until(()=>t.js('!!document.querySelector("[data-handover-panel]")'),'handover settings visible');
    await fillDestination(t,target);
    await until(()=>t.js('document.querySelector("[data-action=prepare-handover]")?.disabled===false'),'valid destination accepted');
    eq(await t.js('!!document.querySelector("[data-action=confirm-handover]")'),false,'no seal without receipt');
    await interceptDownload(t);
    await click(t,'[data-action=prepare-handover]');
    await until(()=>t.js('!!document.querySelector("[data-action=download-handover-offer]")'),'offer ready');
    await click(t,'[data-action=download-handover-offer]');
    const offer=await t.js('qaBlob.text()'),offerFile=verifyDigest(offer);
    eq(offerFile.snapshot,sourceBefore,'offer exact source before seal');
    eq(await snapshot(t),sourceBefore,'offer export read-only');
    eq(await t.js('!!document.querySelector("[data-action=confirm-handover]")'),false,'offer alone cannot seal');
    if(wrongReceiver){
      await pick(wrongReceiver,offer);
      await until(()=>wrongReceiver.js('document.querySelector(".bf-pilot-start [role=status]")?.textContent.includes("не прошёл")'),'offer wrong target refused');
      eq(await inventory(wrongReceiver),[],'wrong target offer zero writes');
    }
    await pick(receiver,offer);await until(()=>hasPlan(receiver,'offer'),'receiver offer preview');
    eq(await inventory(receiver),[],'offer preview no database');
    await click(receiver,'[data-action=cancel-pilot-file]');
    eq(await inventory(receiver),[],'offer cancel no database');
    await pick(receiver,offer);await until(()=>hasPlan(receiver,'offer'),'offer preview after cancel');
    await click(receiver,'[data-action=confirm-pilot-file]');
    await until(async()=>await status(receiver)==='reserved','actual durable reservation');
    const reserved=await snapshot(receiver),res=marker(reserved);
    eq(dataRows(reserved),dataRows(sourceBefore),'receiver exact staged rows before source seal');
    eq(res.phase,'reserved','reservation is nonplaying authority');
    eq(res.reservation.offerSha256,offerFile.sha256,'receiver binds original offer');
    eq(res.reservation.offer.sourceRevision,sourceBefore.revision,'receiver binds source revision');
    eq(await receiver.js('!!document.querySelector(".app-shell")'),false,'reserved no gameplay');
    eq(await receiver.js('!!document.querySelector("[data-action=open-pilot-copy]")'),false,'reserved no opening button');
    eq(await snapshot(t),sourceBefore,'source remains unchanged during reservation');
    await receiver.go(target+'/pilot');
    await until(async()=>await status(receiver)==='reserved','reservation survives reload');
    eq(await snapshot(receiver),reserved,'reserved durable exact reload');
    await pick(receiver,offer);
    await until(()=>receiver.js('document.querySelector(".bf-pilot-start [role=status]")?.textContent.includes("не прошёл")'),'reserved rejects repeat offer');
    eq(await snapshot(receiver),reserved,'repeat offer zero writes');
    async function receiptFile(){
      await interceptDownload(receiver);
      await click(receiver,'[data-action=prepare-reservation-receipt]');
      await until(()=>receiver.js('!!document.querySelector("[data-action=download-reservation-receipt]")'),'reservation receipt ready');
      await click(receiver,'[data-action=download-reservation-receipt]');
      return receiver.js('qaBlob.text()');
    }
    const receipt=await receiptFile(),receiptValue=verifyDigest(receipt);
    eq(receiptValue.binding.receiverRevision,reserved.revision,'receipt exact durable receiver revision');
    eq(receiptValue.binding.token,res.reservation.token,'receipt exact receiver token');
    eq(receiptValue.binding.offerSha256,offerFile.sha256,'receipt exact offer digest');
    await receiver.go(target+'/pilot');await until(async()=>await status(receiver)==='reserved','reserved reload for receipt');
    eq(await receiptFile(),receipt,'receipt reexport deterministic');
    eq(await snapshot(receiver),reserved,'receipt export read-only');
    await pick(t,JSON.stringify({...receiptValue,sha256:'0'.repeat(64)}),'[data-action=inspect-handover-receipt]');
    await until(()=>t.js('document.querySelector("[data-handover-panel] [role=status]")?.textContent.includes("не прошла")'),'tampered receipt rejected');
    eq(await t.js('!!document.querySelector("[data-action=confirm-handover]")'),false,'tampered receipt no seal button');
    eq(await snapshot(t),sourceBefore,'tampered receipt no source write');
    await pick(t,receipt,'[data-action=inspect-handover-receipt]');
    await until(()=>t.js('!!document.querySelector("[data-action=confirm-handover]")'),'verified receipt enables confirm');
    await click(t,'[data-action=cancel-handover]');
    eq(await snapshot(t),sourceBefore,'cancel confirmed receipt no source write');
    await pick(t,receipt,'[data-action=inspect-handover-receipt]');
    await until(()=>t.js('!!document.querySelector("[data-action=confirm-handover]")'),'receipt reinspection after cancellation');
    await click(t,'[data-action=confirm-handover]');
    await until(async()=>await status(t)==='sealed','actual durable seal');
    eq(await t.js('document.querySelector("[data-handover-target]")?.textContent'),target,'sealed screen exact target');
    eq(await t.js('!!document.querySelector(".app-shell")'),false,'sealed source has no gameplay');
    eq(await t.js('!!document.querySelector("[data-action=inspect-pilot-file]")'),false,'sealed source cannot overwrite');
    eq(marker(await snapshot(t)).outgoing.reservation,receiptValue.binding,'sealed binding exact receiver receipt');
    eq(await snapshot(receiver),reserved,'seal does not mutate receiver before activation');
    return {reserved,receipt,offer};
  }
  async function sealedFile(t){
    await interceptDownload(t);
    await click(t,'[data-action=prepare-sealed-file]');
    await until(()=>t.js('!!document.querySelector("[data-action=download-sealed-file]")'),'sealed file prepared');
    await click(t,'[data-action=download-sealed-file]');
    return t.js('qaBlob.text()');
  }
  const upgrade='#forge .muscle-card button';
  await click(b,'.mobile-nav button:nth-child(3)');
  await until(()=>b.js('document.querySelector('+q(upgrade)+')?.disabled===false'),'stale tab ready to purchase');
  await settings(a);
  await fillDestination(a,pilot.origin);
  eq(await a.js('document.querySelector("[data-action=prepare-handover]")?.disabled'),true,'self destination refused');
  const d=await tab();await d.go(destination.url);
  await until(async()=>await status(d)==='import','fresh intended destination');
  const r=await tab();await r.go(recovery.url);
  await until(async()=>await status(r)==='import','fresh recovery origin');
  const firstReservation=await sealAt(a,d,destination.origin,r);
  const sealedA=await snapshot(a),authorityA=marker(sealedA);
  eq(dataRows(sealedA),afterClaim.entries,'seal retains exact source rows');
  eq(authorityA.phase,'sealed','durable sealed authority');
  eq(authorityA.origin,pilot.origin,'seal names source origin');
  eq(authorityA.outgoing.to,destination.origin,'seal binds receiver');
  eq(authorityA.outgoing.priorRevision,afterClaim.revision,'seal names previous wallet revision');
  eq(authorityA.outgoing.dataSha256,sha(JSON.stringify(dataRows(sealedA))),'independent exact-data digest');
  check(sealedA.revision!==afterClaim.revision,'seal advances revision');
  eq(await coins(b),145,'stale tab missed seal notification');
  await click(b,upgrade);
  await until(()=>b.js('["conflict","unavailable"].includes(document.querySelector("[data-storage-status]")?.dataset.storageStatus)'),'stale purchase after seal refused');
  eq(await snapshot(b),sealedA,'stale purchase writes zero changes to sealed wallet');
  await b.go(pilot.url);
  await until(async()=>await status(b)==='sealed','sealed source survives independent reload');
  const transfer=await sealedFile(a),transferFile=verifyDigest(transfer);
  eq(transferFile.snapshot,sealedA,'sealed file exact durable snapshot');
  eq(await sealedFile(b),transfer,'deterministic re-export after independent reload');
  eq(await snapshot(a),sealedA,'file preparation and download are read-only');

  await pick(r,transfer);
  await until(()=>r.js('document.querySelector(".bf-pilot-start [role=status]")?.textContent.includes("не прошёл")'),'wrong receiving origin rejects sealed file');
  eq(await inventory(r),[],'wrong target zero database writes');
  eq(await r.js('!!document.querySelector("[data-action=confirm-pilot-file]")'),false,'wrong target no confirm');
  // Even a rehashed sealed file with a different token cannot activate
  // the actual staged receiver.
  const forged=JSON.parse(transfer),row=forged.snapshot.entries.find(r=>r.key===AUTHORITY);
  const changed=JSON.parse(row.raw);
  changed.outgoing.reservation.token='99999999-9999-4999-8999-999999999999';
  row.raw=JSON.stringify(changed);
  const {sha256:unused,...forgedBody}=forged;
  const wrongToken=JSON.stringify({...forgedBody,sha256:sha(JSON.stringify(forgedBody))});
  await pick(d,wrongToken);
  await until(()=>d.js('document.querySelector(".bf-pilot-start [role=status]")?.textContent.includes("не прошёл")'),'wrong token refuses activation');
  eq(await snapshot(d),firstReservation.reserved,'wrong token no receiver writes');
  await pick(d,transfer);await until(()=>hasPlan(d,'handover'),'handover preview');
  eq(await snapshot(d),firstReservation.reserved,'handover preview read-only');
  await click(d,'[data-action=cancel-pilot-file]');
  eq(await snapshot(d),firstReservation.reserved,'activation cancel no write');
  await pick(d,transfer);await until(()=>hasPlan(d,'handover'),'handover preview after cancel');
  await click(d,'[data-action=confirm-pilot-file]');await until(async()=>await status(d)==='verified','handover explicit import verified');
  const received=await snapshot(d),authorityD=marker(received);
  eq(dataRows(received),dataRows(sealedA),'exact source data installed with new authority');
  eq(authorityD.phase,'active','received active authority');
  eq(received.revision,firstReservation.reserved.revision.replace(/:0$/,':1'),'activation increments reserved revision within same generation');
  eq(authorityD.origin,destination.origin,'received exact origin');
  eq(authorityD.lineageId,authorityA.lineageId,'same handover lineage');
  eq(authorityD.incoming,{id:authorityA.outgoing.id,from:pilot.origin,revision:sealedA.revision,sha256:transferFile.sha256},'received exact incoming receipt');
  await click(d,'[data-action=open-pilot-copy]');await ready(d,145);
  await d.go(destination.url);await ready(d,145);
  eq(await snapshot(d),received,'managed wallet reopen exact');
  eq(await d.js('!!document.querySelector("[data-action=inspect-pilot-file]")'),false,'received wallet refuses repeated import');
  await settings(d);
  eq(await d.js('!!document.querySelector("[data-action=prepare-candidate-copy]")'),false,'managed wallet has no unmanaged copy action');
  await click(d,'.mobile-nav button:nth-child(3)');
  await until(()=>d.js('document.querySelector('+q(upgrade)+')?.disabled===false'),'new wallet purchase available');
  await click(d,upgrade);await ready(d,120);
  const newest=await snapshot(d);
  eq(wallet(newest).game.muscles.arms,1,'post-handover purchase actual committed state');
  eq(wallet(newest).coins,120,'post-handover coins');
  eq(raw(newest,AUTHORITY),raw(received,AUTHORITY),'gameplay cannot mutate active marker');
  eq(raw(newest,EVIDENCE+durable.key),raw(sealedA,EVIDENCE+durable.key),'paid workout original unchanged');
  eq(raw(newest,AUX),raw(sealedA,AUX),'auxiliary original unchanged');
  const secondReservation=await sealAt(d,r,recovery.origin);
  const sealedD=await snapshot(d);
  eq(dataRows(sealedD),dataRows(newest),'onward seal preserves latest progress');
  eq(marker(sealedD).lineageId,authorityA.lineageId,'onward same lineage');
  const onward=await sealedFile(d);verifyDigest(onward);
  await pick(r,onward);await until(()=>hasPlan(r,'handover'),'latest recovery preview');
  await click(r,'[data-action=confirm-pilot-file]');await until(async()=>await status(r)==='verified','latest recovery verified');
  const recovered=await snapshot(r);
  eq(dataRows(recovered),dataRows(newest),'onward exact latest data including purchase');
  eq(marker(recovered).phase,'active','latest receiver active');
  eq(recovered.revision,secondReservation.reserved.revision.replace(/:0$/,':1'),'onward activation is same reserved generation');
  eq(marker(recovered).lineageId,authorityA.lineageId,'latest receiver same lineage');
  await click(r,'[data-action=open-pilot-copy]');await ready(r,120);
  await r.go(recovery.url);await ready(r,120);
  eq(await snapshot(r),recovered,'latest recovery survives reload');
  eq(await snapshot(a),sealedA,'first retired source unchanged');
  eq(await snapshot(d),sealedD,'second retired source unchanged');

  for(const t of tabs){
    eq(await t.js('qaMedia'),0,'no physical camera');
    eq(await t.js('qaWorkerRegistrations'),0,'no offline registration');
    eq(t.errors(),0,'no uncaught exceptions');
  }
  console.log('BODYFORGE_COMPILED_PILOT_PASS',JSON.stringify({assertions,compiledSource:true,compiledPilot:true,isolatedOrigins:5,
    exactLegacyTransfer:true,legacyReceiptBound:true,legacyExportReceiptPreserved:true,
    legacyImportReceiptPreserved:true,legacyStaleReceiptPreserved:true,explicitOpen:true,noEmptyBootstrap:true,oldWriterIsolated:true,staleTabConflict:true,
    exactCandidateTransfer:true,foreignWalletBlocked:true,corruptionBlocked:true,freshResetBlocked:true,noOfflineRegistration:true,
    sealedSource:true,sealedStaleWriteBlocked:true,targetBound:true,exactHandover:true,onwardRecovery:true,sealedReexport:true,
    receiverReservedBeforeSeal:true,reservationReceiptBound:true,reservationReload:true,wrongTokenBlocked:true,
    productionRouting:false,physicalCamera:false}));
}catch(error){
  if (error?.code === 'QA_CDP_TIMEOUT') console.error('QA_BROWSER_TRANSPORT_TIMEOUT');
  console.error('BODYFORGE_COMPILED_PILOT_FAIL',error.stack||String(error));
  process.exitCode=1;
}
finally{
  for(const ws of sockets)ws.close();
  try{await cleanupOwnedChrome(profile,prefix,chrome,browser)}catch(error){console.error('QA_OWNED_CLEANUP FAIL',String(error));process.exitCode ||= 2}
  let closed=0;
  for(const server of [recovery,destination,other,pilot])if(server)try{await server.close();closed++}catch(error){console.error('PILOT_SERVER_CLEANUP_FAIL',String(error));process.exitCode ||=2}
  console.log('PILOT_OWNED_SERVERS_CLOSED='+closed);
}
