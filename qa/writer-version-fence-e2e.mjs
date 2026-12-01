// Real browser writer-version barrier, synthetic data only.
// This does not restore a wallet or activate gameplay on version two.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawn} from 'node:child_process';
import assert from 'node:assert/strict';
import {requireDevOrigin,waitForOwnedBrowser,newOwnedPage,cleanupOwnedChrome} from './owned-chrome.mjs';

const origin=process.env.BODYFORGE_QA_ORIGIN;
await requireDevOrigin(origin);
const prefix='bf-writer-version-fence-',profile=fs.mkdtempSync(path.join(os.tmpdir(),prefix));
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
  await js('(async()=>{window.api={...await import("/src/lib/profileRecoveryAnchor.ts"),...await import("/src/lib/profileRecoveryAnchorStore.ts"),...await import("/src/lib/profileCutover.ts"),...await import("/src/lib/profileCutoverMetadata.ts"),...await import("/src/lib/profileCutoverRecovery.ts"),...await import("/src/lib/profilePartitionStore.ts"),...await import("/src/lib/profileTransactionSnapshot.ts"),...await import("/src/lib/progression.ts"),...await import("/src/lib/profileEpoch.ts"),...await import("/src/lib/game.ts")};window.anchorStore=api.createRecoveryAnchorStore(indexedDB);window.wallet=api.createPackedProfileStore(indexedDB,api.CUTOVER_NAMESPACE);window.unexpected=0;for(const m of ["getItem","setItem","removeItem","key","clear"]){Object.defineProperty(Storage.prototype,m,{configurable:true,value(){unexpected++;throw Error("legacy storage forbidden")}})}const original=indexedDB.open.bind(indexedDB);indexedDB.open=function(name,...args){if(![api.CUTOVER_DATABASE,api.RECOVERY_ANCHOR_DATABASE].includes(name)){unexpected++;throw Error("foreign database forbidden")}return original(name,...args)};if(navigator.mediaDevices)Object.defineProperty(navigator.mediaDevices,"getUserMedia",{value(){unexpected++;throw Error("camera forbidden")},configurable:true});Object.defineProperty(navigator.serviceWorker,"register",{value(){unexpected++;throw Error("worker forbidden")},configurable:true});return true})()');
  return {js};
}

const SEED_EXPRESSION='(async()=>{const p={profileId:"synthetic-recovery-anchor",creditedWorkoutIds:[],xp:0,coins:100,workouts:[],game:{...api.freshGame(),created:true}};const capture={schemaVersion:1,local:api.normalizeRawSnapshot([{key:api.STORAGE_KEY,raw:JSON.stringify(p)},{key:api.PROFILE_BACKUP_KEY,raw:JSON.stringify(p)},{key:api.PROFILE_EPOCH_KEY,raw:crypto.randomUUID()}]),durable:[],auxiliary:{avatarLook:null,appearance:null,manualSteps:null,dailyPlan:null}};let marker=null;const port={origin:location.origin,readMarker:()=>marker,writeMarker:v=>{if(marker!==null)return false;marker=v;return true},inventory:async()=>((await indexedDB.databases()).some(x=>x.name===api.CUTOVER_DATABASE)),capture:async expected=>expected===marker?capture:null,exclusive:async fn=>fn()};const stage=await api.stageCutover(wallet,port,"stage");if(stage.status!=="verified")throw Error("stage "+stage.reason);const active=await api.activateCutover(wallet,port,stage.revision,"activate");if(active.status!=="verified")throw Error("activate "+active.reason);window.port=port;window.binding={origin:location.origin,retirement:marker};const file=await api.exportCutoverRecovery(wallet,active.revision,binding);return {active,binding,file,read:await wallet.read()}})()';
const moduleUrl='/src/lib/profileWriterVersionFence.ts';

const DB='bodyforge:experimental-profile:v3:legacy-cutover';
const versions=t=>t.js('indexedDB.databases().then(d=>d.map(r=>({name:r.name,version:r.version})).sort((a,b)=>a.name.localeCompare(b.name)))');
const oldRead=t=>t.js('wallet.read()');
const exactPhysical=t=>t.js('(async()=>{const db=await new Promise((r,j)=>{const a=indexedDB.open(api.CUTOVER_DATABASE);a.onupgradeneeded=()=>a.transaction.abort();a.onsuccess=()=>r(a.result);a.onerror=()=>j(a.error)});try{return await new Promise((r,j)=>{const tx=db.transaction(["revision","records"],"readonly"),head=tx.objectStore("revision").get("head"),rows=tx.objectStore("records").getAll();tx.oncomplete=()=>r({version:db.version,head:head.result,rows:rows.result});tx.onabort=()=>j(tx.error)})}finally{db.close()}})()');
const setupFence=t=>t.js('(async()=>{window.qaVersionFence=await import('+q(moduleUrl)+');return true})()');
const noDB=async(t,label)=>eq(await versions(t),[],label);
const onlyVersion=async(t,v,label)=>eq(await versions(t),[{name:DB,version:v}],label);
const removeSynthetic=t=>t.js('(async()=>{await new Promise((r,j)=>{const a=indexedDB.deleteDatabase(api.CUTOVER_DATABASE);a.onsuccess=r;a.onerror=()=>j(a.error);a.onblocked=()=>j(Error("synthetic wallet still open"))});return true})()');
async function seed(t){
  const initial=await t.js(SEED_EXPRESSION);
  eq(initial.active.status,'verified','actual V3 fixture active');
  eq(initial.file.status,'ready','actual checkpoint available');
  eq(initial.read.status,'ready','actual old store readable');
  await onlyVersion(t,1,'seed only creates version one');
  return initial;
}
const plan=(t,file,binding,choice='fence')=>t.js('(async()=>{const r=await qaVersionFence.planWriterVersionFence(indexedDB,'+q(file)+','+q(binding)+','+q(choice)+');window.plan=r.status==="planned"?r.plan:null;return r})()');
const apply=(t,choice='fence')=>t.js('qaVersionFence.applyWriterVersionFence(indexedDB,window.plan,'+q(choice)+')');
const inspect=(t,file,binding)=>t.js('qaVersionFence.inspectWriterVersionFence(indexedDB,'+q(file)+','+q(binding)+')');
const exportNow=(t,binding)=>t.js('(async()=>{const r=await wallet.read();if(r.status!=="ready")throw Error("old wallet read "+r.status);return api.exportCutoverRecovery(wallet,r.snapshot.revision,'+q(binding)+')})()');
const blockedAs=(actual,reason,label)=>eq(actual,{status:'blocked',reason},label);
const verified=(revision)=>({status:'verified',version:2,revision});
const pause=ms=>new Promise(r=>setTimeout(r,ms));
let initial;
try{
  browser=await waitForOwnedBrowser(profile,chrome);
  const a=await tab(),b=await tab();
  await setupFence(a);await setupFence(b);
  await noDB(a,'fresh isolated database inventory');
  blockedAs(await a.js('qaVersionFence.applyWriterVersionFence(indexedDB,{kind:"writer-version-fence",revision:"fake",origin:location.origin},"fence")'),'invalid-plan','forged plan refused');
  await noDB(a,'forged plan cannot create database');
  initial=await seed(a);
  const file=initial.file.json,binding=initial.binding,revision=initial.read.snapshot.revision;
  const before=await exactPhysical(a);
  eq(await exactPhysical(b),before,'independent version-one exact bytes');
  blockedAs(await inspect(a,file,binding),'version','inspection cannot auto-upgrade version one');
  eq(await exactPhysical(a),before,'inspection left version and bytes exact');
  blockedAs(await plan(a,file,binding,'cancel'),'cancelled','explicit preparation cancellation');
  blockedAs(await plan(a,file+' ',binding),'binding','modified checkpoint refused');
  blockedAs(await plan(a,file,{...binding,origin:'http://127.0.0.1:1'}),'binding','foreign origin refused');
  eq(await exactPhysical(a),before,'invalid requests made no durable changes');

  // A plan must be bound to the exact physical records, not just revision.
  eq((await plan(a,file,binding)).status,'planned','initial exact plan');
  eq(await a.js('Object.isFrozen(plan)'),true,'plan cannot be edited');
  blockedAs(await a.js('qaVersionFence.applyWriterVersionFence(indexedDB,{...window.plan},"fence")'),'invalid-plan','copied plan refused');
  blockedAs(await a.js('qaVersionFence.applyWriterVersionFence({open:()=>{throw Error("wrong factory")}},window.plan,"fence")'),'invalid-plan','different factory refused');
  const stale=await b.js('(async()=>{const s=await wallet.read();return wallet.transact(s.snapshot.revision,d=>{const p=JSON.parse(d.getItem(api.STORAGE_KEY));d.setItem(api.PROFILE_BACKUP_KEY,d.getItem(api.STORAGE_KEY));d.setItem(api.STORAGE_KEY,JSON.stringify({...p,coins:110}));return {commit:true,value:null}})})()');
  eq(stale.status,'committed','old client changes wallet after plan');
  const newPhysical=await exactPhysical(b);
  check(newPhysical.head.sequence>before.head.sequence,'old write advanced revision');
  blockedAs(await apply(a),'conflict','exclusive upgrade detects stale revision');
  eq(await exactPhysical(a),newPhysical,'winning old write exact after rejected upgrade');
  blockedAs(await apply(a),'invalid-plan','stale plan spent');
  blockedAs(await plan(a,file,binding),'conflict','old checkpoint rejected during planning');
  const latest=await exportNow(a,binding);eq(latest.status,'ready','fresh checkpoint after old write');

  // Same revision with altered physical bytes: a fault-injection surrogate for
  // a damaged or independently rewritten row, not a permitted product write.
  eq((await plan(a,latest.json,binding)).status,'planned','plan before same-revision drift');
  const altered=await b.js('(async()=>{const db=await new Promise((r,j)=>{const a=indexedDB.open(api.CUTOVER_DATABASE,1);a.onsuccess=()=>r(a.result);a.onerror=()=>j(a.error)});try{return await new Promise((r,j)=>{const tx=db.transaction("records","readwrite",{durability:"strict"}),store=tx.objectStore("records"),get=store.get(api.STORAGE_KEY);get.onsuccess=()=>{const row=get.result;if(typeof row?.raw!=="string"||row.raw.length<3){tx.abort();return}store.put({...row,raw:row.raw.slice(0,-1)+(row.raw.endsWith("X")?"Y":"X")})};tx.oncomplete=()=>r(true);tx.onabort=()=>j(Error("synthetic physical drift failed"))})}finally{db.close()}})()');
  eq(altered,true,'same revision raw-byte fault applied only to fixture');
  const drift=await exactPhysical(b);eq(drift.head,newPhysical.head,'fault kept exact head and revision');
  check(JSON.stringify(drift.rows)!==JSON.stringify(newPhysical.rows),'actual raw bytes differ');
  blockedAs(await apply(a),'conflict','exclusive upgrade rejects same-revision byte drift');
  eq(await exactPhysical(a),drift,'refusal preserves unknown modified bytes exactly');

  // Use fresh independent synthetic generation for the remaining acceptance.
  await removeSynthetic(a);await noDB(a,'only synthetic target removed');
  blockedAs(await plan(a,latest.json,binding),'missing','missing source refused without creation');
  blockedAs(await inspect(a,latest.json,binding),'missing','missing fenced source not created');
  await noDB(a,'read-only missing operations create no target');
  initial=await seed(a);
  const f=initial.file.json,bind=initial.binding,rev=initial.read.snapshot.revision;
  const original=await exactPhysical(a);
  eq((await plan(a,f,bind)).status,'planned','plan before deliberate synthetic target loss');
  await removeSynthetic(b);
  blockedAs(await apply(a),'missing','missing target cannot be resurrected during apply');
  await noDB(a,'failed upgrade did not recreate missing database');

  initial=await seed(a);
  const fresh=initial.file.json,bound=initial.binding,expectedRevision=initial.read.snapshot.revision;
  const exact=await exactPhysical(a);
  eq((await plan(a,fresh,bound)).status,'planned','plan before blocked connection');
  await b.js('(async()=>{window.held=await new Promise((r,j)=>{const a=indexedDB.open(api.CUTOVER_DATABASE,1);a.onsuccess=()=>r(a.result);a.onerror=()=>j(a.error)});window.versionEvents=0;held.onversionchange=()=>{versionEvents++};return true})()');
  blockedAs(await apply(a),'blocked','old open connection refuses upgrade');
  eq(await b.js('versionEvents'),1,'real versionchange delivered to old connection');
  await b.js('held.close();held=null;true');
  eq(await exactPhysical(a),exact,'late upgrade aborts after old connection closes');
  await onlyVersion(a,1,'blocked upgrade cannot commit later');
  blockedAs(await apply(a),'invalid-plan','blocked plan spent');

  // Actual upgrade transaction abort and exact rollback of version.
  eq((await plan(a,fresh,bound)).status,'planned','plan before injected abort');
  await a.js('(()=>{window.originalGetAll=IDBObjectStore.prototype.getAll;window.aborts=0;IDBObjectStore.prototype.getAll=function(...args){if(this.transaction.mode==="versionchange"&&this.transaction.db.name===api.CUTOVER_DATABASE){aborts++;this.transaction.abort();throw Error("synthetic upgrade abort")}return Reflect.apply(originalGetAll,this,args)};return true})()');
  const aborted=await apply(a);eq(aborted.status,'blocked','aborted upgrade not verified');
  eq(await a.js('aborts'),1,'actual versionchange transaction aborted');
  await a.js('IDBObjectStore.prototype.getAll=originalGetAll;true');
  eq(await exactPhysical(b),exact,'abort rolled back version and preserved all rows');
  await onlyVersion(b,1,'old client retains version one after abort');
  blockedAs(await apply(a),'invalid-plan','aborted plan spent');

  // A cooperative already-open connection must close before a winner upgrades.
  eq((await plan(a,fresh,bound)).status,'planned','A exact plan');
  eq((await plan(b,fresh,bound)).status,'planned','B exact plan');
  await a.js('(async()=>{window.held=await new Promise((r,j)=>{const a=indexedDB.open(api.CUTOVER_DATABASE,1);a.onsuccess=()=>r(a.result);a.onerror=()=>j(a.error)});window.closedOnVersion=0;held.onversionchange=()=>{closedOnVersion++;held.close();held=null};return true})()');
  const race=await Promise.all([apply(a),apply(b)]);
  eq(race.map(r=>r.status).sort(),['blocked','verified'],'exactly one version upgrade acknowledged');
  eq(race.find(r=>r.status==='verified'),verified(expectedRevision),'winner verifies exact revision');
  eq(await a.js('closedOnVersion'),1,'old cooperative connection closed for upgrade');
  await onlyVersion(a,2,'only database now at version two');
  eq(await exactPhysical(b),{...exact,version:2},'version transition preserved exact head and every physical row');
  eq(await inspect(a,fresh,bound),verified(expectedRevision),'independent fenced checkpoint readback');
  eq(await inspect(b,fresh,bound),verified(expectedRevision),'second tab reads exact fenced checkpoint');
  blockedAs(await inspect(a,file,binding),'conflict','previous-generation file refused after fence');
  blockedAs(await apply(a),'invalid-plan','A plan cannot replay');
  blockedAs(await apply(b),'invalid-plan','B plan cannot replay');
  eq((await oldRead(a)).status,'unavailable','actual old adapter read refused');
  eq((await oldRead(b)).status,'unavailable','old adapter in second tab refused');
  const oldWrite=await b.js('(async()=>{window.oldCallbacks=0;return wallet.transact('+q(expectedRevision)+',d=>{oldCallbacks++;d.setItem(api.STORAGE_KEY,"{}");return {commit:true,value:null}})})()');
  eq(oldWrite.status,'unavailable','actual old adapter cannot transact');
  eq(await b.js('oldCallbacks'),0,'old gameplay callback never runs');
  eq(await b.js('(async()=>await new Promise(r=>{const a=indexedDB.open(api.CUTOVER_DATABASE,1);a.onerror=()=>r(a.error.name);a.onsuccess=()=>{a.result.close();r("unexpected success")}}))()'),'VersionError','real IDB rejects lower explicit version');
  eq(await exactPhysical(a),{...exact,version:2},'old write refusal leaves exact fenced state');
  eq(await a.js('unexpected'),0,'no forbidden legacy or foreign access A');
  eq(await b.js('unexpected'),0,'no forbidden legacy or foreign access B');
  console.log('BF102_WRITER_VERSION_FENCE_PASS',JSON.stringify({assertions,actualIndexedDB:true,exactPhysicalPreserved:true,staleRevisionRefused:true,sameRevisionDriftRefused:true,missingNoCreate:true,lateBlockedUpgradeAborted:true,actualUpgradeAbort:true,oneWinner:true,oldAdapterRefused:true,syntheticOnly:true,gameplayIntegration:false}));
}catch(e){console.error('BF102_WRITER_VERSION_FENCE_FAIL',e.stack||String(e));process.exitCode=1}
finally{
  for(const ws of sockets)ws.close();
  try{await cleanupOwnedChrome(profile,prefix,chrome,browser)}catch(error){console.error('QA_OWNED_CLEANUP FAIL',String(error));process.exitCode ||=2}
}
