// Actual ordinary V3 initial protection; synthetic data only.
// This source-mode gate does not activate a production UI.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawn} from 'node:child_process';
import assert from 'node:assert/strict';
import {requireDevOrigin,waitForOwnedBrowser,newOwnedPage,cleanupOwnedChrome} from './owned-chrome.mjs';

const origin=process.env.BODYFORGE_QA_ORIGIN;
await requireDevOrigin(origin);
const prefix='bf-initial-protection-',profile=fs.mkdtempSync(path.join(os.tmpdir(),prefix));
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
 const initial=await seed(a),binding=initial.binding,original=initial.file.json;
 await seedLegacy(a);
 await b.js('window.qaLegacyKeys='+q(await a.js('qaLegacyKeys'))+';true');
 const legacy=await legacyBytes(a),first=await exactPhysical(a);
 eq(await versions(a),inventory(1,false),'only extant original and legacy journal');
 eq(await liveMarker(b),binding.retirement,'actual retired marker');
 eq((await a.js('api.inspectInitialProtectionEntry(indexedDB)')).status,'blocked','unprotected wallet has no protected entry');
 const freshExport=await a.js('api.exportInitialProtectionCopy(indexedDB)');
 eq(freshExport.status,'ready','read-only exact candidate export');
 eq(freshExport.summary.revision,initial.file.summary.revision,'candidate export exact revision');
 const p=await inspect(a,original);eq(p.status,'ready','exact V3 file preview');eq(p.phase,'begin','first step records non-seal intent');
 eq([p.summary.coins,p.summary.xp,p.summary.workouts],[100,0,0],'original totals');
 eq(await versions(a),inventory(1,false),'preview creates no anchor');
 eq(await exactPhysical(a),first,'preview does not mutate physical wallet');
 eq((await a.js('api.advanceInitialProtection(indexedDB,{...initialPreview},"begin")')).status,'blocked','cloned preview rejected');
 blockedAs(await advance(a,'cancel'),'cancelled','explicit cancellation');
 blockedAs(await advance(a,'begin'),'preview','cancelled preview spent');
 eq((await inspect(a,original+' ')).status,'blocked','noncanonical file refused');
 eq((await inspect(a,original)).phase,'begin','fresh preview');
 blockedAs(await advance(a,'seal'),'decision','wrong decision denied');
 eq((await inspect(a,original)).phase,'begin','preview before marker drift');
 await setMarker(b,'SYNTHETIC UNKNOWN MARKER');
 eq((await advance(a,'begin')).status,'blocked','cross-tab marker drift denied');
 eq(await versions(a),inventory(1,false),'marker drift creates no anchor');
 eq(await exactPhysical(a),first,'marker drift leaves wallet exact');
 await setMarker(b,binding.retirement);
 eq((await inspect(a,original)).phase,'begin','preview before worker drift');
 await a.js('(()=>{window.qaWorkerRegistrations=navigator.serviceWorker.getRegistrations;Object.defineProperty(navigator.serviceWorker,"getRegistrations",{configurable:true,value:async()=>[{}]});return true})()');
 eq((await advance(a,'begin')).status,'blocked','worker inventory drift denied');
 await a.js('Object.defineProperty(navigator.serviceWorker,"getRegistrations",{configurable:true,value:qaWorkerRegistrations});true');
 eq(await versions(a),inventory(1,false),'worker drift creates no anchor');
 eq((await inspect(a,original)).phase,'begin','review exact first intent');
 eq((await advance(a,'begin')).status,'intent-recorded','first intent persisted');
 eq(await versions(a),inventory(1,true),'anchor version two born without upgrading wallet');
 const firstIntent=await anchorRaw(a);
 eq([firstIntent.version,firstIntent.count,JSON.parse(firstIntent.raw).state],[2,1,'initial-protection-pending'],'not an authoritative seal');
 eq(await a.js('api.readRecoveryAnchor('+q(firstIntent.raw)+')'),null,'old anchor reader cannot treat pending as seal');
 eq(await exactPhysical(a),first,'intent creation leaves physical data exact');
 blockedAs(await a.js('api.exportInitialProtectionCopy(indexedDB)'),'original-file-required','same-revision pending intent cannot manufacture a different timestamp');
 eq(await anchorRaw(a),firstIntent,'refused export preserves exact pending intent');
 eq((await inspect(b,original)).phase,'fence','independent client sees interrupted intent');
 // An old version-one client may have changed data before its version is fenced.
 const write=await b.js('(async()=>{const s=await wallet.read();return wallet.transact(s.snapshot.revision,d=>{const p=JSON.parse(d.getItem(api.STORAGE_KEY));d.setItem(api.PROFILE_BACKUP_KEY,d.getItem(api.STORAGE_KEY));d.setItem(api.STORAGE_KEY,JSON.stringify({...p,coins:110}));return {commit:true,value:null}})})()');
 eq(write.status,'committed','synthetic old writer won before fence');
 const newer=await exactPhysical(a);
 check(newer.head.sequence>first.head.sequence,'revision advanced');
 eq((await advance(b,'fence')).status,'blocked','stale reviewed file cannot fence newer wallet');
 eq(await exactPhysical(a),newer,'winning older-client data preserved');
 eq(await anchorRaw(a),firstIntent,'stale fence preserves exact pending record');
 eq((await a.js('api.inspectInitialProtectionEntry(indexedDB)')).status,'select-file','pending evidence routes only to file review');
 eq((await a.js('api.exportInitialProtectionCopy(indexedDB)')).status,'ready','newer pre-fence revision permits fresh export');
 const latest=await exportNow(a,binding);eq(latest.status,'ready','new exact file available');
 eq((await inspect(a,latest.json)).phase,'refresh','only strictly newer pre-fence revision can refresh intent');
 eq((await advance(a,'refresh')).status,'intent-recorded','new explicitly confirmed intent');
 const pending=await anchorRaw(a);
 check(pending.raw!==firstIntent.raw,'newer checkpoint bound');
 eq(JSON.parse(pending.raw).revision,latest.summary.revision,'pending revision exact');
 eq(await exactPhysical(a),newer,'refresh preserves every physical row');
 eq((await inspect(a,latest.json)).phase,'fence','exact file permits version fence');
 // Fault exactly at the version-two open, not only before preview.
 await a.js('(()=>{window.qaBeforeFenceOpen=indexedDB.open;window.qaLateFenceDrifts=0;indexedDB.open=function(name,version){if(name===api.CUTOVER_DATABASE&&version===2){qaLateFenceDrifts++;localStorage.setItem(api.PROFILE_REPLACEMENT_MARKER_KEY,"SYNTHETIC LATE DRIFT")}return Reflect.apply(qaBeforeFenceOpen,this,[name,version])};return true})()');
 eq((await advance(a,'fence')).status,'blocked','late marker drift aborts versionchange');
 await a.js('indexedDB.open=qaBeforeFenceOpen;true');
 eq(await a.js('qaLateFenceDrifts'),1,'real upgrade attempt interrupted');
 eq(await exactPhysical(a),newer,'late drift preserves version one and rows');
 eq(await anchorRaw(a),pending,'late drift leaves pending intent exact');
 await setMarker(a,binding.retirement);
 eq((await inspect(b,latest.json)).phase,'fence','reopen exact pending evidence after fault');
 eq((await advance(b,'fence')).status,'fenced','actual version-two fence verified');
 eq(await versions(a),inventory(2,true),'wallet fenced, original journal and pending record retained');
 eq(await exactPhysical(a),{...newer,version:2},'version changed without rewriting any physical row');
 eq((await oldRead(a)).status,'unavailable','old client version one cannot reopen');
 eq(await anchorRaw(a),pending,'version fence leaves pending intent exact');
 eq((await a.js('api.exportInitialProtectionCopy(indexedDB)')).status,'blocked','fenced intent cannot generate a different checkpoint');
 eq((await a.js('api.inspectInitialProtectionEntry(indexedDB)')).status,'select-file','fenced pending intent grants no gameplay');
 eq((await inspect(a,original)).status,'blocked','old checkpoint refused after fence');
 eq((await inspect(a,latest.json)).phase,'seal','explicit seal after re-observing fenced data');
 await a.js('(()=>{window.qaProtected=api.createProtectedCutoverStore(indexedDB,'+q(binding)+');return true})()');
 eq((await a.js('api.profileGameplayPort(qaProtected).read()')).status,'unavailable','pending anchor never grants gameplay');
 eq((await a.js('qaProtected.sealRecovery('+q(latest.json)+',"seal")')).status,'blocked','generic seal cannot bypass pending intent');
 eq(await anchorRaw(a),pending,'generic operation did not change pending evidence');
 // Abort the actual final anchor CAS, then resume only from the same file.
 await a.js('(()=>{window.qaSealPut=IDBObjectStore.prototype.put;window.qaSealAborts=0;IDBObjectStore.prototype.put=function(...args){const result=Reflect.apply(qaSealPut,this,args);if(this.transaction.db.name===api.RECOVERY_ANCHOR_DATABASE&&typeof args[0]==="string"&&JSON.parse(args[0]).state==="sealed"){qaSealAborts++;this.transaction.abort()}return result};return true})()');
 eq((await advance(a,'seal')).status,'blocked','aborted strict seal not reported successful');
 await a.js('IDBObjectStore.prototype.put=qaSealPut;true');
 eq(await a.js('qaSealAborts'),1,'actual anchor transaction aborted');
 eq(await anchorRaw(a),pending,'pending record survives interrupted seal');
 eq(await exactPhysical(a),{...newer,version:2},'seal failure keeps all wallet bytes');
 eq((await inspect(b,latest.json)).phase,'seal','new client resumes exact unfinished seal');
 eq((await advance(b,'seal')).status,'sealed','explicit first seal readback verified');
 const sealed=await anchorRaw(a);
 eq(JSON.parse(sealed.raw),{...JSON.parse(pending.raw),initialProtection:'v1-to-v2',state:'sealed'},'seal exactly consumes pending intent');
 eq(await exactPhysical(a),{...newer,version:2},'seal preserves all wallet rows');
 eq(await legacyBytes(a),legacy,'old retired core remains byte exact');
 eq(await liveMarker(b),binding.retirement,'no implicit marker rewrite');
 eq((await a.js('api.inspectInitialProtectionEntry(indexedDB)')).status,'active','explicit provenance admits ordinary protected entry');
 await a.js('window.qaStrict=api.createProtectedCutoverStore(indexedDB,'+q(binding)+',true);true');
 eq((await a.js('api.profileGameplayPort(qaStrict).read()')).status,'ready','strict ordinary gameplay reads exact seal');
 eq((await a.js('qaStrict.sealRecovery('+q(latest.json)+',"seal")')).status,'verified','strict exact seal readback');
 await setMarker(b,'SYNTHETIC UNKNOWN MARKER');
 eq((await a.js('api.profileGameplayPort(qaStrict).read()')).status,'unavailable','strict ordinary marker drift denied');
 await setMarker(b,binding.retirement);
 eq(await anchorRaw(a),sealed,'strict review preserves exact anchor');
 const update=await a.js('(async()=>{const r=await api.profileGameplayPort(qaStrict).read();return qaStrict.transact(r.snapshot.revision,d=>{const p=JSON.parse(d.getItem(api.STORAGE_KEY));d.setItem(api.PROFILE_BACKUP_KEY,d.getItem(api.STORAGE_KEY));d.setItem(api.STORAGE_KEY,JSON.stringify({...p,coins:111}));return {commit:true,value:null}})})()');
 eq(update.status,'committed','strict ordinary writer can commit after admission');
 const revoked=JSON.parse((await anchorRaw(a)).raw);eq([revoked.state,revoked.initialProtection],['revoked','v1-to-v2'],'revocation retains migration provenance');
 const postPhysical=await exactPhysical(a);
 const postFile=await a.js('(async()=>{const r=await qaStrict.read();return api.exportCutoverRecovery(qaStrict,r.snapshot.revision,'+q(binding)+')})()');
 eq(postFile.status,'ready','strict ordinary fresh checkpoint available');
 eq((await a.js('qaStrict.sealRecovery('+q(postFile.json)+',"seal")')).status,'verified','strict ordinary reseal verified');
 const postSeal=JSON.parse((await anchorRaw(a)).raw);eq([postSeal.state,postSeal.initialProtection,postSeal.revision],['sealed','v1-to-v2',postFile.summary.revision],'reseal preserves explicit migration provenance');
 eq((await a.js('api.inspectInitialProtectionEntry(indexedDB)')).status,'active','resealed ordinary entry remains active');
 eq((await inspect(a,latest.json)).status,'blocked','completed seal cannot start another migration');
 await removeDB(a,ANCHOR);
 eq(await versions(b),inventory(2,false),'synthetic evidence loss after successful seal');
 eq((await inspect(b,latest.json)).status,'blocked','fenced wallet without anchor is not first migration');
 eq(await versions(b),inventory(2,false),'lost anchor never recreated');
 eq((await a.js('api.profileGameplayPort(qaStrict).read()')).status,'unavailable','strict ordinary lost anchor blocks gameplay');
 eq((await a.js('qaStrict.sealRecovery('+q(postFile.json)+',"seal")')).status,'blocked','strict ordinary seal cannot recreate lost anchor');
 eq(await versions(b),inventory(2,false),'strict route creates nothing after loss');
 eq(await exactPhysical(a),postPhysical,'lost evidence does not alter wallet');
 // Separate synthetic lineage: missing wallet with a surviving unfinished
 // intent must never authorize the existing recovery-stage protocol.
 await removeDB(a,DB);
 const fresh=await a.js(SEED_EXPRESSION);
 eq(fresh.active.status,'verified','second synthetic active lineage');eq(fresh.file.status,'ready','second synthetic exact file');
 await seedLegacy(a);
 eq((await inspect(a,fresh.file.json)).phase,'begin','second lineage starts at version one');
 eq((await advance(a,'begin')).status,'intent-recorded','second pending intent');
 const lostIntent=await anchorRaw(a);
 await removeDB(a,DB);
 eq(await versions(a),inventory(null,true),'actual target loss before version fence');
 eq((await inspect(a,fresh.file.json)).status,'blocked','missing original wallet not initial migration');
 eq((await a.js('api.stageProtectedRecovery(indexedDB,'+q(fresh.file.json)+','+q(fresh.binding)+',"stage")')).status,'blocked','pending intent cannot restore missing target');
 eq(await versions(a),inventory(null,true),'no replacement wallet created');
 eq(await anchorRaw(a),lostIntent,'missing target retains pending evidence');
 // A historical experimental seal is not a receipt of this explicit migration.
 await removeDB(a,ANCHOR);
 const historical=await a.js(SEED_EXPRESSION);eq(historical.active.status,'verified','third synthetic ordinary lineage');
 await seedLegacy(a);
 const historicalFence=await a.js('(async()=>{const f=await import("/src/lib/profileWriterVersionFence.ts");const p=await f.planWriterVersionFence(indexedDB,'+q(historical.file.json)+','+q(historical.binding)+',"fence");return p.status==="planned"?f.applyWriterVersionFence(indexedDB,p.plan,"fence"):p})()');
 eq(historicalFence.status,'verified','historical fixture fenced');
 await a.js('window.historical=api.createProtectedCutoverStore(indexedDB,'+q(historical.binding)+');window.historicalStrict=api.createProtectedCutoverStore(indexedDB,'+q(historical.binding)+',true);true');
 eq((await a.js('historical.sealRecovery('+q(historical.file.json)+',"seal")')).status,'verified','historical experimental seal created only in disposable fixture');
 const historicalAnchor=await anchorRaw(a),historicalPhysical=await exactPhysical(a);
 eq(JSON.parse(historicalAnchor.raw).initialProtection,undefined,'historical fixture seal has no migration provenance');
 eq((await a.js('api.inspectInitialProtectionEntry(indexedDB)')).status,'blocked','historical seal cannot admit ordinary protected entry');
 eq((await a.js('api.profileGameplayPort(historicalStrict).read()')).status,'unavailable','historical seal refused by strict writer');
 eq((await a.js('historicalStrict.sealRecovery('+q(historical.file.json)+',"seal")')).status,'blocked','strict writer cannot promote historical seal');
 eq(await anchorRaw(a),historicalAnchor,'refused promotion preserves historical anchor');
 eq(await exactPhysical(a),historicalPhysical,'refused promotion preserves historical wallet');
 check(await locksEmpty(a),'profile lock released');
 eq(await a.js('unexpected'),0,'no forbidden access A');eq(await b.js('unexpected'),0,'no forbidden access B');
 console.log('BF102_INITIAL_PROTECTION_PASS',JSON.stringify({assertions,actualIndexedDB:true,actualWebLocks:true,actualLocalStorage:true,
  noWritePreview:true,oneUsePreview:true,oldWriterPreserved:true,lateMarkerDriftBlocked:true,exactFence:true,strictSealResume:true,
  pendingNoGameplay:true,anchorLossNoCreate:true,targetLossNoCreate:true,explicitMigrationProof:true,strictAdmission:true,legacySealDenied:true,freshExportBoundary:true,syntheticOnly:true}));
}catch(e){console.error('BF102_INITIAL_PROTECTION_FAIL',e.stack||String(e));process.exitCode=1}
finally{
 for(const ws of sockets)ws.close();
 try{await cleanupOwnedChrome(profile,prefix,chrome,browser)}catch(error){console.error('QA_OWNED_CLEANUP FAIL',String(error));process.exitCode ||=2}
}
