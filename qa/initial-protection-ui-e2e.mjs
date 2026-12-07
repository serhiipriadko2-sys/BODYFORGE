// Compiled ordinary V3 initial protection UI; synthetic data only.
// Requires the pinned compiled UI shell on the same origin as fixture setup.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawn} from 'node:child_process';
import assert from 'node:assert/strict';
import {requireDevOrigin,waitForOwnedBrowser,newOwnedPage,cleanupOwnedChrome} from './owned-chrome.mjs';

const origin=process.env.BODYFORGE_QA_ORIGIN;
await requireDevOrigin(origin);
const prefix='bf-initial-protection-ui-',profile=fs.mkdtempSync(path.join(os.tmpdir(),prefix));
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
async function tab(){
  const target=await newOwnedPage(browser),ws=new WebSocket(target.webSocketDebuggerUrl);
  sockets.add(ws);let sequence=0;
  const pending=new Map(),listeners=new Map();
  await new Promise((resolve,reject)=>{ws.addEventListener('open',resolve,{once:true});ws.addEventListener('error',reject,{once:true})});
  ws.addEventListener('message',e=>{
    const m=JSON.parse(e.data.toString());
    if(pending.has(m.id)){const f=pending.get(m.id);pending.delete(m.id);f(m)}
    if(listeners.has(m.method))listeners.get(m.method)(m.params);
  });
  const cdp=(method,params={})=>new Promise((resolve,reject)=>{
    const id=++sequence,timer=setTimeout(()=>{pending.delete(id);reject(Error('CDP timeout '+method))},15000);
    pending.set(id,m=>{clearTimeout(timer);m.error?reject(Error(JSON.stringify(m.error))):resolve(m.result)});
    ws.send(JSON.stringify({id,method,params}));
  });
  const js=async expression=>{
    const result=await cdp('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
    if(result.exceptionDetails)throw Error(result.exceptionDetails.exception?.description??result.exceptionDetails.text);
    return result.result.value;
  };
  await cdp('Page.enable');
  await cdp('Fetch.enable',{patterns:[{urlPattern:origin+'/?recovery-anchor-qa=*',resourceType:'Document',requestStage:'Request'}]});
  listeners.set('Fetch.requestPaused',({requestId})=>{void cdp('Fetch.fulfillRequest',{requestId,responseCode:200,responseHeaders:[{name:'Content-Type',value:'text/html; charset=utf-8'}],
    body:Buffer.from('<!doctype html><title>Isolated BODYFORGE recovery anchor QA</title>').toString('base64')})});
  await cdp('Page.navigate',{url:origin+'/?recovery-anchor-qa='+target.id});
  for(let i=0;i<200;i++){if(await js('location.origin')===origin)break;await wait(50)}
  eq(await js('location.origin'),origin,'owned origin');
  await js('(async()=>{window.api={...await import("/src/lib/profileRecoveryAnchor.ts"),...await import("/src/lib/profileRecoveryAnchorStore.ts"),...await import("/src/lib/profileCutover.ts"),...await import("/src/lib/profileCutoverMetadata.ts"),...await import("/src/lib/profileCutoverRecovery.ts"),...await import("/src/lib/profilePartitionStore.ts"),...await import("/src/lib/profileTransactionSnapshot.ts"),...await import("/src/lib/progression.ts"),...await import("/src/lib/profileEpoch.ts"),...await import("/src/lib/game.ts")};window.anchorStore=api.createRecoveryAnchorStore(indexedDB);window.wallet=api.createPackedProfileStore(indexedDB,api.CUTOVER_NAMESPACE);window.unexpected=0;const allowedWrites=new Set([api.STORAGE_KEY,api.PROFILE_BACKUP_KEY,api.PROFILE_EPOCH_KEY,api.PROFILE_REPLACEMENT_MARKER_KEY]);const storageSet=Storage.prototype.setItem;Storage.prototype.setItem=function(key,value){if(!allowedWrites.has(key)){unexpected++;throw Error("foreign storage write forbidden")}return Reflect.apply(storageSet,this,[key,value])};for(const m of ["removeItem","clear"]){Object.defineProperty(Storage.prototype,m,{configurable:true,value(){unexpected++;throw Error("storage deletion forbidden")}})}const original=indexedDB.open.bind(indexedDB);indexedDB.open=function(name,...args){if(![api.CUTOVER_DATABASE,api.RECOVERY_ANCHOR_DATABASE,"bodyforge:durable-results:v1"].includes(name)){unexpected++;throw Error("foreign database forbidden")}return original(name,...args)};if(navigator.mediaDevices)Object.defineProperty(navigator.mediaDevices,"getUserMedia",{value(){unexpected++;throw Error("camera forbidden")},configurable:true});Object.defineProperty(navigator.serviceWorker,"register",{value(){unexpected++;throw Error("worker forbidden")},configurable:true});return true})()');
  return {js,cdp};
}

const SEED_EXPRESSION='(async()=>{const p={profileId:"synthetic-recovery-anchor",creditedWorkoutIds:[],xp:0,coins:100,workouts:[],game:{...api.freshGame(),created:true}};const capture={schemaVersion:1,local:api.normalizeRawSnapshot([{key:api.STORAGE_KEY,raw:JSON.stringify(p)},{key:api.PROFILE_BACKUP_KEY,raw:JSON.stringify(p)},{key:api.PROFILE_EPOCH_KEY,raw:crypto.randomUUID()}]),durable:[],auxiliary:{avatarLook:null,appearance:null,manualSteps:null,dailyPlan:null}};let marker=null;const port={origin:location.origin,readMarker:()=>marker,writeMarker:v=>{if(marker!==null)return false;marker=v;return true},inventory:async()=>((await indexedDB.databases()).some(x=>x.name===api.CUTOVER_DATABASE)),capture:async expected=>expected===marker?capture:null,exclusive:async fn=>fn()};const stage=await api.stageCutover(wallet,port,"stage");if(stage.status!=="verified")throw Error("stage "+stage.reason);const active=await api.activateCutover(wallet,port,stage.revision,"activate");if(active.status!=="verified")throw Error("activate "+active.reason);window.port=port;window.qaLegacyCapture=capture;window.binding={origin:location.origin,retirement:marker};const file=await api.exportCutoverRecovery(wallet,active.revision,binding);return {active,binding,file,read:await wallet.read()}})()';

const DB='bodyforge:experimental-profile:v3:legacy-cutover';
const versions=t=>t.js('indexedDB.databases().then(d=>d.map(r=>({name:r.name,version:r.version})).sort((a,b)=>a.name.localeCompare(b.name)))');
const oldRead=t=>t.js('wallet.read()');
const exactPhysical=t=>t.js('(async()=>{const db=await new Promise((r,j)=>{const a=indexedDB.open(api.CUTOVER_DATABASE);a.onupgradeneeded=()=>a.transaction.abort();a.onsuccess=()=>r(a.result);a.onerror=()=>j(a.error)});try{return await new Promise((r,j)=>{const tx=db.transaction(["revision","records"],"readonly"),head=tx.objectStore("revision").get("head"),rows=tx.objectStore("records").getAll();tx.oncomplete=()=>r({version:db.version,head:head.result,rows:rows.result});tx.onabort=()=>j(tx.error)})}finally{db.close()}})()');
const noDB=async(t,label)=>eq(await versions(t),[],label);
const onlyVersion=async(t,v,label)=>eq(await versions(t),[{name:DB,version:v}],label);
async function seed(t){
  const initial=await t.js(SEED_EXPRESSION);
  eq(initial.active.status,'verified','actual V3 fixture active');
  eq(initial.file.status,'ready','actual checkpoint available');
  eq(initial.read.status,'ready','actual old store readable');
  await onlyVersion(t,1,'seed only creates version one');
  return initial;
}
const exportNow=(t,binding)=>t.js('(async()=>{const r=await wallet.read();if(r.status!=="ready")throw Error("old wallet read "+r.status);return api.exportCutoverRecovery(wallet,r.snapshot.revision,'+q(binding)+')})()');
const blockedAs=(actual,reason,label)=>eq(actual,{status:'blocked',reason},label);

const inspect=(t,file)=>t.js('(async()=>{window.initialPreview=await api.inspectInitialProtection(indexedDB,'+q(file)+');return initialPreview})()');
const advance=(t,choice)=>t.js('api.advanceInitialProtection(indexedDB,initialPreview,'+q(choice)+')');
const anchorRaw=t=>t.js('(async()=>{const db=await new Promise((r,j)=>{const a=indexedDB.open(api.RECOVERY_ANCHOR_DATABASE,2);a.onupgradeneeded=()=>a.transaction.abort();a.onsuccess=()=>r(a.result);a.onerror=()=>j(a.error)});try{return await new Promise((r,j)=>{const tx=db.transaction("evidence","readonly"),store=tx.objectStore("evidence"),get=store.get("anchor"),count=store.count();tx.oncomplete=()=>r({version:db.version,raw:get.result??null,count:count.result});tx.onabort=()=>j(tx.error)})}finally{db.close()}})()');
const setMarker=(t,raw)=>t.js('localStorage.setItem(api.PROFILE_REPLACEMENT_MARKER_KEY,'+q(raw)+');true');
const liveMarker=t=>t.js('localStorage.getItem(api.PROFILE_REPLACEMENT_MARKER_KEY)');
const legacyBytes=t=>t.js('qaLegacyKeys.map(key=>({key,raw:localStorage.getItem(key)}))');
const removeDB=(t,name)=>{assert.ok([DB,ANCHOR].includes(name));return t.js('(async()=>{await new Promise((r,j)=>{const a=indexedDB.deleteDatabase('+q(name)+');a.onsuccess=r;a.onerror=()=>j(a.error);a.onblocked=()=>j(Error("synthetic database still open"))});return true})()')};
const LEGACY='bodyforge:durable-results:v1',ANCHOR='bodyforge:cutover-recovery-anchor:v1';
const inventory=(v,anchor)=>[{name:LEGACY,version:1},...(v?[{name:DB,version:v}]:[]),...(anchor?[{name:ANCHOR,version:2}]:[])].sort((a,b)=>a.name.localeCompare(b.name));
async function seedLegacy(t){
 await t.js('(async()=>{window.qaLegacyKeys=qaLegacyCapture.local.map(r=>r.key);for(const r of qaLegacyCapture.local)localStorage.setItem(r.key,r.raw);localStorage.setItem(api.PROFILE_REPLACEMENT_MARKER_KEY,binding.retirement);const journal=await import("/src/lib/durableJournal.ts");const r=await journal.readDurableJournal();if(r.status!=="ready"||r.entries.length)throw Error("legacy fixture journal");return true})()');
}
const locksEmpty=t=>t.js('(async()=>{const {PROFILE_WRITE_LOCK}=await import("/src/lib/profileLock.ts");const r=await navigator.locks.query();return [...r.held,...r.pending].filter(x=>x.name===PROFILE_WRITE_LOCK).length===0})()');

try{
 browser=await waitForOwnedBrowser(profile,chrome);
 const a=await tab(),b=await tab();
 await noDB(a,'fresh isolated databases');
 const initial=await seed(a),binding=initial.binding;
 await seedLegacy(a);
 const legacy=await legacyBytes(a),first=await exactPhysical(a);
 const downloads=path.join(profile,'bf-initial-ui-downloads');fs.mkdirSync(downloads);
 const stalePath=path.join(downloads,'invalid.json');fs.writeFileSync(stalePath,initial.file.json+' ',{flag:'wx'});
 const waitFor=async(fn,label)=>{
   for(let i=0;i<240;i++){try{if(await fn()){assertions++;return}}catch{/* page may navigate */}await wait(100)}
   throw Error('Initial protection UI timeout: '+label);
 };
 const phase=()=>b.js('document.querySelector("[data-initial-protection-state]")?.dataset.initialProtectionState');
 const nextStep=()=>b.js('document.querySelector("[data-initial-protection-state]")?.dataset.protectionNextStep');
 const has=selector=>b.js('!!document.querySelector('+q(selector)+')');
 const click=selector=>b.js('(()=>{const e=document.querySelector('+q(selector)+');if(!e||e.disabled)throw Error("Unavailable control");e.click();return true})()');
 const action='[data-action="advance-initial-protection"]';
 const reopen='[data-action="reopen-initial-protection"]';
 const prepare='[data-action="prepare-initial-protection"]';
 const navigate=()=>b.cdp('Page.navigate',{url:origin+'/'});
 async function upload(filePath,selector='#initial-protection-file'){
   const {root}=await b.cdp('DOM.getDocument',{depth:1});
   const {nodeId}=await b.cdp('DOM.querySelector',{nodeId:root.nodeId,selector});
   check(nodeId>0,'actual file input '+selector);
   await b.cdp('DOM.setFileInputFiles',{nodeId,files:[filePath]});
 }
 async function readyFor(step){
   await waitFor(async()=>await phase()==='ready'&&await nextStep()===step,'next '+step);
   eq(await b.js('document.querySelector('+q(action)+').disabled'),true,'separate confirmation required for '+step);
   eq(await has('.app-shell'),false,'game closed before '+step);
 }
 async function confirm(){
   await click('[data-initial-protection-state] input[type="checkbox"]');
   await waitFor(async()=>await b.js('!document.querySelector('+q(action)+').disabled'),'confirmation enabled');
   await click(action);
 }
 async function openPending(){
   await click(reopen);
   await waitFor(async()=>await phase()==='idle','reopened exact pending route');
   eq(await has('.app-shell'),false,'pending route never plays');
 }
 async function getCopy(){
   const before=new Set(fs.readdirSync(downloads));let filename;
   await click(prepare);await waitFor(async()=>await phase()==='prepared','actual export prepared');
   await click('[data-action="download-initial-protection"]');
   await waitFor(()=>{
     const newFiles=fs.readdirSync(downloads).filter(n=>n.startsWith('bodyforge-protection-')&&n.endsWith('.json')&&!before.has(n));
     if(newFiles.length!==1)return false;
     const f=path.join(downloads,newFiles[0]);
     if(!fs.statSync(f).size)return false;
     try{JSON.parse(fs.readFileSync(f,'utf8'));filename=f;return true}catch{return false}
   },'actual checkpoint downloaded');
   const json=fs.readFileSync(filename,'utf8');
   const checked=await a.js('api.inspectCutoverRecovery('+q(json)+','+q(binding)+')');
   eq(checked.status,'inspected','downloaded bytes independently verified');
   return {filename,json,summary:checked.summary};
 }
 await b.cdp('Page.setDownloadBehavior',{behavior:'allow',downloadPath:downloads});
 await navigate();
 await waitFor(async()=>await has('[data-entry-route="v3"] .app-shell'),'ordinary compiled route');
 await click('button[aria-label='+q('Настройки и FAQ')+']');
 await waitFor(async()=>await has('[data-action="begin-profile-protection"]'),'actual settings migration control');
 eq(await versions(a),inventory(1,false),'ordinary route creates no protection evidence');
 eq(await exactPhysical(a),first,'ordinary entry preserves exact wallet');
 await click('[data-action="begin-profile-protection"]');
 await waitFor(async()=>await phase()==='idle','migration opens separate blocking screen');
 eq(await has('.app-shell'),false,'game unmounted before migration');
 eq(await has(action),false,'no write control before file verification');
 const original=await getCopy();
 eq(original.summary.revision,initial.file.summary.revision,'first export exact source revision');
 eq(await versions(a),inventory(1,false),'download creates no anchor');
 await upload(stalePath);await waitFor(async()=>await phase()==='blocked','noncanonical file refused');
 eq(await versions(a),inventory(1,false),'invalid file creates nothing');
 await upload(original.filename);await readyFor('begin');
 eq(await exactPhysical(a),first,'file selection leaves all wallet bytes');
 eq(await versions(a),inventory(1,false),'preview creates no anchor');
 await confirm();await waitFor(async()=>await phase()==='completed','initial intent readback');
 const firstIntent=await anchorRaw(a);
 eq(JSON.parse(firstIntent.raw).state,'initial-protection-pending','first confirmed step not a seal');
 eq(await exactPhysical(a),first,'initial intent leaves wallet exact');
 await openPending();await upload(original.filename);await readyFor('fence');
 // A genuinely older version-one client may still finish a write before the
 // exclusive upgrade. The UI must refresh instead of losing that winner.
 const write=await a.js('(async()=>{const r=await wallet.read();return wallet.transact(r.snapshot.revision,d=>{const p=JSON.parse(d.getItem(api.STORAGE_KEY));d.setItem(api.PROFILE_BACKUP_KEY,d.getItem(api.STORAGE_KEY));d.setItem(api.STORAGE_KEY,JSON.stringify({...p,coins:110}));return {commit:true,value:null}})})()');
 eq(write.status,'committed','old client changes exact fixture before fence');
 const newer=await exactPhysical(a);
 await confirm();await waitFor(async()=>await phase()==='blocked','stale confirmation refuses fence');
 eq(await anchorRaw(a),firstIntent,'stale UI keeps exact pending evidence');
 eq(await exactPhysical(a),newer,'winning old write retained');
 await openPending();await upload(original.filename);await waitFor(async()=>await phase()==='blocked','stale file refused on reopen');
 const latest=await getCopy();eq(latest.summary.coins,110,'refresh includes winning old write');
 check(latest.summary.revision!==original.summary.revision,'refresh is strictly newer');
 await upload(latest.filename);await readyFor('refresh');await confirm();
 await waitFor(async()=>await phase()==='completed','refreshed intent readback');
 const pending=await anchorRaw(a);
 eq(JSON.parse(pending.raw).checkpointSha256,latest.summary.sha256,'refresh binds exact downloaded digest');
 eq(await exactPhysical(a),newer,'refresh preserves all rows');
 await openPending();await upload(latest.filename);await readyFor('fence');await confirm();
 await waitFor(async()=>await phase()==='completed','version fence readback');
 eq(await versions(a),inventory(2,true),'actual browser schema fenced');
 eq(await exactPhysical(a),{...newer,version:2},'version upgrade changes no wallet row');
 eq((await oldRead(a)).status,'unavailable','old client cannot reopen after fence');
 eq(await anchorRaw(a),pending,'fence keeps exact pending evidence');
 await openPending();await upload(original.filename);await waitFor(async()=>await phase()==='blocked','old copy refused after version fence');
 await upload(latest.filename);await readyFor('seal');
 await b.js('(()=>{const put=IDBObjectStore.prototype.put;window.qaSealAborts=0;IDBObjectStore.prototype.put=function(...args){const result=Reflect.apply(put,this,args);if(this.transaction.db.name==='+q(ANCHOR)+'&&typeof args[0]==="string"&&JSON.parse(args[0]).state==="sealed"){qaSealAborts++;this.transaction.abort()}return result};return true})()');
 await confirm();await waitFor(async()=>await phase()==='blocked','actual strict seal failure not reported successful');
 eq(await b.js('qaSealAborts'),1,'real anchor CAS aborted');
 eq(await anchorRaw(a),pending,'pending evidence survives seal abort');
 eq(await exactPhysical(a),{...newer,version:2},'failed seal preserves wallet');
 await openPending();await upload(latest.filename);await readyFor('seal');await confirm();
 await waitFor(async()=>await phase()==='sealed','first seal readback verified');
 const sealed=await anchorRaw(a);
 eq(JSON.parse(sealed.raw),{...JSON.parse(pending.raw),initialProtection:'v1-to-v2',state:'sealed'},'exact explicit migration proof');
 eq(await exactPhysical(a),{...newer,version:2},'seal preserves all wallet bytes');
 eq(await has('.app-shell'),false,'separate reopen required for admission');
 await click(reopen);await waitFor(async()=>await has('[data-entry-route="v3-protected"] .app-shell'),'ordinary protected compiled entry');
 eq((await a.js('api.inspectInitialProtectionEntry(indexedDB)')).status,'active','independent strict authority');
 eq(await exactPhysical(a),{...newer,version:2},'protected entry preserves exact wallet');
 await click('button[aria-label='+q('Настройки и FAQ')+']');
 await waitFor(async()=>await has('[data-action="inspect-v3-recovery"]'),'protected settings');
 eq(await has('[data-action="begin-profile-protection"]'),false,'no repeat migration control');
 await upload(latest.filename,'[data-action="inspect-v3-recovery"]');
 await waitFor(async()=>await has('[data-action="seal-v3-recovery"]'),'existing exact seal available');
 eq(await b.js('document.querySelector("[data-action=seal-v3-recovery]").disabled'),true,'ordinary reseal still requires confirmation');
 await click('[data-cutover-recovery-state] input[type="checkbox"]');
 await waitFor(async()=>await b.js('!document.querySelector("[data-action=seal-v3-recovery]").disabled'),'reseal enabled');
 await click('[data-action="seal-v3-recovery"]');
 await waitFor(async()=>await b.js('document.querySelector("[data-cutover-recovery-state]")?.dataset.cutoverRecoveryState==="sealed"'),'idempotent strict seal');
 eq(await anchorRaw(a),sealed,'strict UI reseal exact');
 await setMarker(a,'SYNTHETIC UNKNOWN MARKER');
 await waitFor(async()=>!await has('.app-shell')&&await has('[data-entry-route="blocked"]'),'cross-tab marker drift closes ordinary protected route');
 eq(await liveMarker(a),'SYNTHETIC UNKNOWN MARKER','UI never repairs marker automatically');
 await setMarker(a,binding.retirement);await navigate();
 await waitFor(async()=>await has('[data-entry-route="v3-protected"] .app-shell'),'explicit reopen after exact marker restored');
 await removeDB(a,ANCHOR);await navigate();
 await waitFor(async()=>await has('[data-entry-route="blocked"]')&&!await has('.app-shell'),'lost anchor blocks ordinary protected entry');
 eq(await has('[data-initial-protection-state]'),false,'missing anchor cannot restart migration');
 eq(await has('[data-pending-recovery-state]'),false,'missing anchor cannot restore');
 eq(await versions(a),inventory(2,false),'missing anchor not recreated');
 eq(await exactPhysical(a),{...newer,version:2},'lost evidence does not alter wallet');
 eq(await legacyBytes(a),legacy,'retired legacy bytes exact');
 check(await locksEmpty(a),'profile lock released');
 eq(await a.js('unexpected'),0,'no forbidden fixture access');
 console.log('BF102_INITIAL_PROTECTION_UI_PASS',JSON.stringify({assertions,compiledRoute:true,actualFileInputs:true,actualDownload:true,explicitSteps:true,
  oldWriterPreserved:true,strictSealResume:true,ordinaryAdmission:true,markerDriftBlocked:true,anchorLossNoCreate:true,syntheticOnly:true}));
}catch(e){console.error('BF102_INITIAL_PROTECTION_UI_FAIL',e.stack||String(e));process.exitCode=1}
finally{
 for(const ws of sockets)ws.close();
 try{await cleanupOwnedChrome(profile,prefix,chrome,browser)}catch(error){console.error('QA_OWNED_CLEANUP FAIL',String(error));process.exitCode ||=2}
}
