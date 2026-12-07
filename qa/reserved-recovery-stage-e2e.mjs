// Actual reserved recovery staging, synthetic data only.
// No production route, actual player data, or activation.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawn} from 'node:child_process';
import assert from 'node:assert/strict';
import {requireDevOrigin,waitForOwnedBrowser,newOwnedPage,cleanupOwnedChrome} from './owned-chrome.mjs';

const origin=process.env.BODYFORGE_QA_ORIGIN;
await requireDevOrigin(origin);
const prefix='bf-reserved-recovery-',profile=fs.mkdtempSync(path.join(os.tmpdir(),prefix));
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


const ANCHOR='bodyforge:cutover-recovery-anchor:v1';
const KEY='bodyforge:pilot:v1',BACKUP=KEY+':backup',RESULT=KEY+':result:',EVIDENCE='bodyforge:experimental-profile:evidence:';
const anchorPhysical=t=>t.js('(async()=>{const db=await new Promise((r,j)=>{const a=indexedDB.open(api.RECOVERY_ANCHOR_DATABASE);a.onupgradeneeded=()=>a.transaction.abort();a.onsuccess=()=>r(a.result);a.onerror=()=>j(a.error)});try{return await new Promise((r,j)=>{const tx=db.transaction("evidence","readonly"),store=tx.objectStore("evidence"),get=store.get("anchor"),count=store.count();tx.oncomplete=()=>r({version:db.version,raw:get.result??null,count:count.result});tx.onabort=()=>j(tx.error)})}finally{db.close()}})()');
const removeDB=(t,name)=>{assert.ok([DB,ANCHOR].includes(name));return t.js('(async()=>{await new Promise((r,j)=>{const a=indexedDB.deleteDatabase('+q(name)+');a.onsuccess=r;a.onerror=()=>j(a.error);a.onblocked=()=>j(Error("synthetic database still open"))});return true})()')};
const setProtected=(t,binding)=>t.js('(async()=>{window.qaProtected=api.createProtectedCutoverStore(indexedDB,'+q(binding)+');window.qaOps=await import("/src/lib/profileTransactionOperations.ts");return Object.keys(qaProtected).sort()})()');
const read=t=>t.js('qaProtected.read()');
async function snapshot(t){const r=await read(t);eq(r.status,'ready','protected authoritative read');return r.snapshot}
const seal=(t,file,decision='seal')=>t.js('qaProtected.sealRecovery('+q(file)+','+q(decision)+')');
const operation=(t,method,...args)=>t.js('qaOps.'+method+'(qaProtected,'+args.map(q).join(',')+')');
const callbackAttempt=(t,revision)=>t.js('(async()=>{window.qaCalls=0;return qaProtected.transact('+q(revision)+',d=>{qaCalls++;d.setItem(api.STORAGE_KEY,"{}");return {commit:true,value:null}})})()');
const denied=(r,label)=>eq(r.status,'unavailable',label);
const raw=(s,key)=>s.entries.find(r=>r.key===key)?.raw??null;
const player=s=>JSON.parse(raw(s,KEY));
const sealedState=a=>JSON.parse(a.raw).state;
const exportProtected=(t,s,b)=>t.js('api.exportCutoverRecovery(qaProtected,'+q(s.revision)+','+q(b)+')');
const bothVersions=[{name:ANCHOR,version:2},{name:DB,version:2}].sort((a,b)=>a.name.localeCompare(b.name));
async function noMutation(t,revision,label){
  denied(await callbackAttempt(t,revision),label);
  eq(await t.js('qaCalls'),0,label+' callback not entered');
}


const controllerSetup=t=>t.js('(async()=>{const {TransactionalProfileController}=await import("/src/lib/profileTransactionController.ts");window.qaAnnouncements=0;window.qaController=new TransactionalProfileController(qaProtected,()=>qaAnnouncements++);return Object.keys(qaController.store).sort()})()');
const ui=t=>t.js('qaController.getSnapshot()');
const uiCall=(t,name,...args)=>t.js('qaController.'+name+'('+args.map(q).join(',')+')');
const reload=t=>uiCall(t,'reload');
const begin=t=>uiCall(t,'beginWorkout','training');
const anchorPut=(t,value)=>t.js('(async()=>{const db=await new Promise((r,j)=>{const a=indexedDB.open(api.RECOVERY_ANCHOR_DATABASE,2);a.onsuccess=()=>r(a.result);a.onerror=()=>j(a.error);a.onupgradeneeded=()=>a.transaction.abort()});try{await new Promise((r,j)=>{const tx=db.transaction("evidence","readwrite",{durability:"strict"});tx.objectStore("evidence").put('+q(value)+',"anchor");tx.oncomplete=r;tx.onabort=()=>j(tx.error)});return true}finally{db.close()}})()');
const locksEmpty=t=>t.js('(async()=>{const {PROFILE_WRITE_LOCK}=await import("/src/lib/profileLock.ts");const r=await navigator.locks.query();return [...r.held,...r.pending].filter(x=>x.name===PROFILE_WRITE_LOCK).length===0})()');
const fault=t=>t.js('(()=>{window.qaOriginalPut=IDBObjectStore.prototype.put;window.qaControllerAborts=0;IDBObjectStore.prototype.put=function(...args){if(this.transaction.db.name===api.CUTOVER_DATABASE&&this.transaction.mode==="readwrite"&&this.name==="records"&&args[0]?.key===api.STORAGE_KEY){qaControllerAborts++;this.transaction.abort();throw Error("synthetic controller settlement abort")}return Reflect.apply(qaOriginalPut,this,args)};return true})()');
const resetFault=t=>t.js('IDBObjectStore.prototype.put=qaOriginalPut;true');
const PREP='bodyforge:experimental-profile:prepared:',PARKED='bodyforge:experimental-profile:parked:';
async function blockedUI(t,label){
  const s=await ui(t);
  eq([s.status,s.revision,s.isSaving],['unavailable',null,false],label);
  eq(await begin(t),null,label+' no workout start');
}


const recoveryStage=(t,file,binding,choice='stage')=>t.js('api.stageProtectedRecovery(indexedDB,'+q(file)+','+q(binding)+','+q(choice)+')');
const reservedOnly=[{name:ANCHOR,version:2}];
const createEmpty=(t,v)=>t.js('(async()=>{const db=await new Promise((r,j)=>{const a=indexedDB.open(api.CUTOVER_DATABASE,'+v+');a.onupgradeneeded=()=>{a.result.createObjectStore("revision");a.result.createObjectStore("records",{keyPath:"key"})};a.onsuccess=()=>r(a.result);a.onerror=()=>j(a.error)});db.close();return true})()');
const decodeTarget=t=>t.js('(async()=>{const s=await api.readFencedCutoverPartition(indexedDB);if(s.status!=="ready")return s;const {unpackProfileRows}=await import("/src/lib/profilePackedRows.ts");return {status:"ready",snapshot:{revision:s.snapshot.revision,entries:await unpackProfileRows(s.snapshot.entries)}}})()');
try{
  browser=await waitForOwnedBrowser(profile,chrome);
  const a=await tab(),b=await tab();
  await setupFence(a);await setupFence(b);
  await noDB(a,'fresh isolated databases');
  const initial=await seed(a),binding=initial.binding,originalFile=initial.file.json,revision=initial.read.snapshot.revision;
  await setProtected(a,binding);await setProtected(b,binding);
  await controllerSetup(a);await controllerSetup(b);
  blockedAs(await recoveryStage(a,originalFile,binding,'cancel'),'cancelled','explicit cancel');
  blockedAs(await recoveryStage(a,originalFile,binding),'anchor','no protected anchor, no target mutation');
  await onlyVersion(b,1,'missing anchor cannot create or upgrade wallet');
  // A genuine version-one anchor is not authority for the protected restore.
  const old=await a.js('(async()=>{const r=await api.planRecoverySeal(wallet,'+q(originalFile)+','+q(binding)+',null,"seal");return r.status==="planned"?anchorStore.apply(r.plan):r})()');
  eq(old.status,'verified','synthetic old anchor sealed');
  const oldAnchor=await anchorPhysical(a);
  eq(oldAnchor.version,1,'legacy anchor version one');
  blockedAs(await recoveryStage(a,originalFile,binding),'anchor','old anchor cannot authorize recovery');
  eq(await anchorPhysical(b),oldAnchor,'legacy anchor preserved');
  await removeDB(a,ANCHOR);
  eq((await plan(a,originalFile,binding)).status,'planned','actual writer fence planned');
  eq(await apply(a),verified(revision),'actual writer fence applied');
  eq((await seal(a,originalFile)).status,'verified','protected anchor established');
  await reload(a);eq((await ui(a)).status,'ready','controller admitted');
  const session=await begin(a);check(!!session,'actual workout prepared');
  const result={...session,durationMs:65000,finishedAt:'2026-11-25T10:00:00Z',repetitions:20};
  await uiCall(a,'completeWorkout',result);
  const credited=await ui(a);
  eq([credited.status,credited.completionPhase,credited.profile.xp,credited.profile.coins,credited.profile.workouts.length],
    ['ready','credited',120,135,1],'real reward paid exactly once');
  const second=await begin(a);check(!!second,'second session prepared');
  await reload(b);const observed=await ui(b);
  eq(await uiCall(b,'parkPreparation',second.sessionId,observed.revision),true,'exact parked preparation preserved for checkpoint');
  const paid=await snapshot(b);
  check(!!raw(paid,PARKED+encodeURIComponent(second.sessionId)),'parked evidence exists');
  const newFile=await exportProtected(b,paid,binding);
  eq(newFile.status,'ready','actual paid and parked checkpoint exported');
  const file=newFile.json;
  eq((await seal(b,file)).status,'verified','latest exact checkpoint sealed');
  const sealed=await anchorPhysical(a),before=await exactPhysical(a);
  eq(sealedState(sealed),'sealed','latest protected anchor sealed');
  blockedAs(await recoveryStage(a,file,binding),'target-not-absent','live target never overwritten');
  eq((await recoveryStage(a,file,binding,'resume')).status,'blocked','resume cannot implicitly reserve');
  eq(await exactPhysical(b),before,'live target physical bytes preserved');
  eq(await anchorPhysical(b),sealed,'live target refusal preserves seal');
  await removeDB(a,DB);
  eq(await versions(b),reservedOnly,'only protected anchor survives synthetic loss');
  blockedAs(await recoveryStage(a,originalFile,binding),'anchor','stale valid file cannot reserve');
  eq((await recoveryStage(a,file+' ',binding)).status,'blocked','tampered file refused');
  eq(await anchorPhysical(b),sealed,'invalid candidates preserve exact seal');
  eq(await versions(b),reservedOnly,'invalid candidates do not create a target');
  // Real reservation transaction abort before any target birth.
  await a.js('(()=>{window.qaOriginalPut=IDBObjectStore.prototype.put;window.reserveAborts=0;IDBObjectStore.prototype.put=function(...args){if(this.transaction.db.name===api.RECOVERY_ANCHOR_DATABASE&&this.transaction.mode==="readwrite"){reserveAborts++;this.transaction.abort();throw Error("synthetic reservation abort")}return Reflect.apply(qaOriginalPut,this,args)};return true})()');
  blockedAs(await recoveryStage(a,file,binding),'reservation-unconfirmed','reservation abort not acknowledged');
  eq(await a.js('reserveAborts'),1,'real anchor transaction aborted');
  await a.js('IDBObjectStore.prototype.put=qaOriginalPut;true');
  eq(await anchorPhysical(b),sealed,'aborted reserve preserves original seal');
  eq(await versions(b),reservedOnly,'no target after reservation failure');
  // Real creation transaction abort AFTER durable reservation; schema, head
  // and rows must not survive as a partial initialized database.
  await a.js('(()=>{window.qaOriginalAdd=IDBObjectStore.prototype.add;window.birthAborts=0;IDBObjectStore.prototype.add=function(...args){if(this.transaction.db.name===api.CUTOVER_DATABASE&&this.transaction.mode==="versionchange"&&this.name==="records"){birthAborts++;this.transaction.abort();throw Error("synthetic recovery birth abort")}return Reflect.apply(qaOriginalAdd,this,args)};return true})()');
  blockedAs(await recoveryStage(a,file,binding),'reserved-target-unconfirmed','target abort not acknowledged');
  eq(await a.js('birthAborts'),1,'real creation transaction aborted');
  await a.js('IDBObjectStore.prototype.add=qaOriginalAdd;true');
  const reserved=await anchorPhysical(b),r=JSON.parse(reserved.raw);
  eq(r.state,'reserved','reservation remains durable after target abort');
  eq(r.revision,paid.revision,'reservation bound to exact paid checkpoint');
  check(r.targetGeneration!==paid.revision.split(':')[0],'new generation differs from old');
  check(r.reservationId!==r.targetGeneration,'reservation ID distinct from generation');
  eq(await versions(b),reservedOnly,'aborted creation leaves no partial database');
  blockedAs(await recoveryStage(a,file,binding),'anchor','stage cannot issue second reservation');
  eq((await recoveryStage(a,originalFile,binding,'resume')).status,'blocked','stale file cannot resume reserved generation');
  eq(await anchorPhysical(b),reserved,'failed retries preserve exact reservation');
  // Independent contexts concurrently resume the single durable reservation.
  const results=await Promise.all([recoveryStage(a,file,binding,'resume'),recoveryStage(b,file,binding,'resume')]);
  eq(results.map(x=>x.status).sort(),['already-staged','staged'],'one target birth, one exact readback');
  for(const x of results){
    eq(x.revision,r.targetGeneration+':0','reserved generation, staged revision zero');
    eq(x.sourceRevision,paid.revision,'source revision retained');
    eq(x.reservationId,r.reservationId,'both receipts name same reservation');
    eq(x.rows,paid.entries.length,'all logical rows retained');
  }
  eq(await versions(b),bothVersions,'only existing version-two anchor and new version-two target');
  eq(await decodeTarget(b),{status:'ready',snapshot:{revision:r.targetGeneration+':0',entries:paid.entries}},'all checkpoint logical bytes including paid and parked evidence exact');
  const staged=await exactPhysical(b);
  eq(await anchorPhysical(a),reserved,'staging does not activate or consume reservation');
  denied(await oldRead(a),'historical version-one adapter refused');
  denied(await read(a),'protected read refuses staged generation');
  await reload(b);await blockedUI(b,'controller cannot admit unactivated target');
  await noMutation(a,r.targetGeneration+':0','protected writer cannot mutate staged target');
  eq((await recoveryStage(a,file,binding,'resume')).status,'already-staged','fresh readback retries idempotent');
  eq(await exactPhysical(b),staged,'idempotent resume changes no physical bytes');
  check(await locksEmpty(b),'no nested lock remains after recovery');
  // Inject a valid-layout but different logical snapshot at the exact same
  // reserved revision, then verify the coordinator refuses to replace it.
  await b.js('(async()=>{const s=await api.readFencedCutoverPartition(indexedDB);const {unpackProfileRows,packProfileRows}=await import("/src/lib/profilePackedRows.ts");const {makePartitionState}=await import("/src/lib/profilePartitionLayout.ts");const entries=await unpackProfileRows(s.snapshot.entries);const changed=entries.map(x=>x.key===api.STORAGE_KEY?{...x,raw:JSON.stringify({...JSON.parse(x.raw),coins:136})}:x);const next=makePartitionState('+q(r.targetGeneration)+',0,await packProfileRows(changed));if(!next)throw Error("fixture layout");const db=await new Promise((resolve,reject)=>{const req=indexedDB.open(api.CUTOVER_DATABASE,2);req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);req.onupgradeneeded=()=>req.transaction.abort()});try{await new Promise((resolve,reject)=>{const tx=db.transaction(["revision","records"],"readwrite",{durability:"strict"});tx.objectStore("revision").put(next.head,"head");for(const row of next.entries)tx.objectStore("records").put(row);tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error)});return true}finally{db.close()}})()');
  const drift=await exactPhysical(b);
  check(JSON.stringify(drift)!==JSON.stringify(staged),'synthetic same-revision drift exists');
  blockedAs(await recoveryStage(a,file,binding,'resume'),'reserved-target-conflict','same-revision logical drift refused');
  eq(await exactPhysical(b),drift,'drift bytes preserved, never overwritten');
  eq(await anchorPhysical(b),reserved,'drift does not mutate reservation');
  // The target binding preparation must not repair or overwrite a divergent
  // target. Recreate only this disposable QA fixture, from the same reservation.
  const prepare=(t,choice='prepare',json=file,b=binding)=>t.js('api.prepareReservedRecoveryBinding(indexedDB,'+q(json)+','+q(b)+','+q(choice)+')');
  blockedAs(await prepare(a),'reserved-target-conflict','binding preparation refuses same-revision drift');
  eq(await exactPhysical(b),drift,'binding preparation leaves conflicting bytes exact');
  await removeDB(b,DB);
  blockedAs(await prepare(a),'inventory','binding preparation cannot create missing target');
  eq(await versions(b),reservedOnly,'binding preparation leaves missing target absent');
  eq((await recoveryStage(a,file,binding,'resume')).status,'staged','disposable staged fixture recreated with same reservation');
  const stagedAgain=await exactPhysical(b);
  eq(await decodeTarget(b),{status:'ready',snapshot:{revision:r.targetGeneration+':0',entries:paid.entries}},'recreated staged logical bytes exact');
  blockedAs(await prepare(a,'cancel'),'cancelled','explicit binding cancellation');
  eq((await prepare(a,'prepare',originalFile)).status,'blocked','stale file cannot prepare binding');
  eq(await exactPhysical(b),stagedAgain,'cancelled/stale preparation does not change target');
  // Force a real transaction abort after the metadata write request. All
  // physical rows and the head must roll back together.
  await a.js('(()=>{window.qaOriginalPut=IDBObjectStore.prototype.put;window.bindingAborts=0;IDBObjectStore.prototype.put=function(...args){if(this.transaction.db.name===api.CUTOVER_DATABASE&&this.transaction.mode==="readwrite"&&this.name==="records"&&args[0]?.key===api.CUTOVER_KEY){const result=Reflect.apply(qaOriginalPut,this,args);bindingAborts++;this.transaction.abort();return result}return Reflect.apply(qaOriginalPut,this,args)};return true})()');
  blockedAs(await prepare(a),'binding-unconfirmed','aborted strict binding transaction not acknowledged');
  eq(await a.js('bindingAborts'),1,'real binding transaction aborted');
  await a.js('IDBObjectStore.prototype.put=qaOriginalPut;true');
  eq(await exactPhysical(b),stagedAgain,'binding abort rolls back head and every row');
  eq(await anchorPhysical(b),reserved,'binding abort preserves exact reservation');
  const preparedResults=await Promise.all([prepare(a,'resume'),prepare(b,'resume')]);
  eq(preparedResults.map(x=>x.status).sort(),['already-prepared','prepared'],'one binding CAS and one read-only resume');
  const newMeta={...JSON.parse(paid.entries.find(x=>x.key==='bodyforge:experimental-profile:legacy-cutover:v1').raw),stagedRevision:r.targetGeneration+':0',recoveryReservationId:r.reservationId};
  const newMarker=await a.js('JSON.stringify(api.retirementFor('+q(newMeta)+','+q(newMeta.stagedRevision)+'))');
  for(const x of preparedResults){
    eq(x.revision,r.targetGeneration+':1','prepared target advances exactly once');
    eq(x.sourceRevision,paid.revision,'prepared source identity retained');
    eq(x.reservationId,r.reservationId,'same reservation retained');
    eq(x.nextRetirement,newMarker,'candidate retirement binds new generation');
  }
  const preparedPhysical=await exactPhysical(b);
  const markerKey='bodyforge:experimental-profile:legacy-cutover:v1';
  eq(preparedPhysical.rows.filter(x=>x.key!==markerKey),stagedAgain.rows.filter(x=>x.key!==markerKey),'all non-metadata physical bytes unchanged');
  eq(await decodeTarget(b),{status:'ready',snapshot:{revision:r.targetGeneration+':1',entries:paid.entries.map(x=>x.key===markerKey?{...x,raw:JSON.stringify(newMeta)}:x)}},'prepared logical history and wallet exact');
  eq(await anchorPhysical(b),reserved,'binding CAS never consumes reservation');
  eq((await prepare(a,'resume')).status,'already-prepared','prepared readback idempotent');
  eq(await exactPhysical(b),preparedPhysical,'prepared retry performs no mutation');
  denied(await oldRead(a),'historical version-one writer remains fenced');
  denied(await read(a),'old protected binding cannot read new generation');
  const candidateBinding={origin:binding.origin,retirement:newMarker};
  const guarded=await b.js('(async()=>{const p=api.createProtectedCutoverStore(indexedDB,'+q(candidateBinding)+');let called=0;const gameplay=await api.profileGameplayPort(p).read();const write=await p.transact('+q(r.targetGeneration+':1')+',()=>{called++;return {commit:true,value:null}});return {gameplay,write,called}})()');
  denied(guarded.gameplay,'candidate binding does not admit reserved gameplay');
  denied(guarded.write,'candidate binding does not permit reserved write');
  eq(guarded.called,0,'candidate gameplay callback never runs');
  eq(await exactPhysical(b),preparedPhysical,'blocked gameplay preserves prepared target');
  eq(await anchorPhysical(b),reserved,'blocked gameplay preserves reservation');
  check(await locksEmpty(b),'binding preparation releases profile lock');

  // A new version-one or empty version-two target is also not a seed slot.
  await removeDB(b,DB);await createEmpty(b,1);
  const versionOne=await exactPhysical(b);
  eq((await recoveryStage(a,file,binding,'resume')).status,'blocked','version-one target conflicts');
  eq(await exactPhysical(b),versionOne,'version-one target is not upgraded or overwritten');
  await removeDB(b,DB);await createEmpty(b,2);
  const empty=await exactPhysical(b);
  blockedAs(await recoveryStage(a,file,binding,'resume'),'reserved-target-conflict','existing empty target not initialized');
  eq(await exactPhysical(b),empty,'existing empty target preserved');
  eq(await anchorPhysical(b),reserved,'reservation preserved across conflicts');
  await removeDB(b,DB);await removeDB(b,ANCHOR);
  blockedAs(await recoveryStage(a,file,binding,'resume'),'anchor','lost anchor cannot authorize resume');
  await noDB(b,'lost anchor and wallet never recreated');
  eq(await a.js('unexpected'),0,'no forbidden access A');
  eq(await b.js('unexpected'),0,'no forbidden access B');
  console.log('BF102_RESERVED_RECOVERY_STAGE_PASS',JSON.stringify({assertions,actualIndexedDB:true,actualWebLocks:true,paidHistoryExact:true,parkedEvidenceExact:true,reserveAbort:true,birthAbort:true,oneGeneration:true,sameRevisionDriftRefused:true,existingEmptyRefused:true,bindingAbort:true,bindingPreparedOnce:true,preparedGameplayDenied:true,noActivation:true,syntheticOnly:true}));
}catch(e){console.error('BF102_RESERVED_RECOVERY_STAGE_FAIL',e.stack||String(e));process.exitCode=1}
finally{
  for(const ws of sockets)ws.close();
  try{await cleanupOwnedChrome(profile,prefix,chrome,browser)}catch(error){console.error('QA_OWNED_CLEANUP FAIL',String(error));process.exitCode ||=2}
}
