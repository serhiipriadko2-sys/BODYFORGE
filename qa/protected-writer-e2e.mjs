// Actual protected wallet and anchor coordination, synthetic data only.
// No production route, actual player data, or restore operation.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawn} from 'node:child_process';
import assert from 'node:assert/strict';
import {requireDevOrigin,waitForOwnedBrowser,newOwnedPage,cleanupOwnedChrome} from './owned-chrome.mjs';

const origin=process.env.BODYFORGE_QA_ORIGIN;
await requireDevOrigin(origin);
const prefix='bf-protected-writer-',profile=fs.mkdtempSync(path.join(os.tmpdir(),prefix));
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
try{
  browser=await waitForOwnedBrowser(profile,chrome);
  const a=await tab(),b=await tab();
  await setupFence(a);await setupFence(b);
  await noDB(a,'fresh isolated databases');
  const initial=await seed(a),binding=initial.binding,file=initial.file.json,revision=initial.read.snapshot.revision;
  const original=await exactPhysical(a);
  eq(await setProtected(a,binding),['allowFreshRecovery','databaseName','read','sealRecovery','transact'],'narrow protected API has no initialization capability');
  await setProtected(b,binding);
  denied(await read(a),'protected read cannot open version one');
  await noMutation(a,revision,'protected write cannot upgrade version one');
  eq((await seal(a,file)).status,'blocked','protected seal cannot upgrade version one');
  eq(await exactPhysical(b),original,'version-one wallet unchanged');
  await onlyVersion(a,1,'no implicit version upgrade or anchor creation');
  const forged=await a.js('(async()=>{const w=api.wrapProtectedCutoverStore(indexedDB,wallet,'+q(binding)+');return w.read()})()');
  denied(forged,'unbranded old adapter cannot enter protected wrapper');
  const legacyAnchor=await a.js('(async()=>{const p=await api.planRecoverySeal(wallet,'+q(file)+','+q(binding)+',null,"seal");if(p.status!=="planned")throw Error(p.reason);return anchorStore.apply(p.plan)})()');
  eq(legacyAnchor.status,'verified','old anchor fixture exists before barrier');
  const oldAnchor=await anchorPhysical(a);
  eq(oldAnchor.version,1,'old anchor version one');
  eq(await a.js('(async()=>{const p=api.planRecoveryRevocation('+q(oldAnchor.raw)+',"revoke");window.qaOldAnchorPlan=p.plan;return p.status})()'),'planned','old anchor plan issued before barrier');
  eq((await plan(a,file,binding)).status,'planned','actual wallet barrier planned');
  eq(await apply(a),verified(revision),'actual wallet barrier committed');
  eq(await exactPhysical(b),{...original,version:2},'barrier preserved complete physical wallet');
  eq(await snapshot(a),initial.read.snapshot,'protected reader opens exact fenced state');
  denied(await oldRead(a),'old wallet adapter refused');
  await noMutation(a,revision,'version-one anchor cannot grant write authority');
  eq((await seal(a,file)).status,'blocked','old anchor never implicitly upgraded');
  eq(await anchorPhysical(b),oldAnchor,'old anchor bytes preserved');
  await removeDB(a,ANCHOR); // deliberate, only the disposable v1 fixture
  await onlyVersion(b,2,'only fenced wallet remains');
  await noMutation(a,revision,'missing anchor refuses wallet write');
  await onlyVersion(b,2,'failed write creates no anchor');
  eq(await seal(a,file,'cancel'),{status:'blocked',reason:'cancelled'},'explicit seal cancellation');
  eq((await seal(a,file+' ')).status,'blocked','tampered file refused');
  await onlyVersion(b,2,'invalid seal creates no database');

  // Abort actual initial anchor creation during its versionchange transaction.
  await a.js('(()=>{window.qaOriginalPut=IDBObjectStore.prototype.put;window.qaAnchorBirthAborts=0;IDBObjectStore.prototype.put=function(...args){if(this.transaction.db.name===api.RECOVERY_ANCHOR_DATABASE&&this.transaction.mode==="versionchange"){qaAnchorBirthAborts++;this.transaction.abort();throw Error("synthetic anchor creation abort")}return Reflect.apply(qaOriginalPut,this,args)};return true})()');
  eq((await seal(a,file)).status,'blocked','aborted initial protected seal not acknowledged');
  eq(await a.js('qaAnchorBirthAborts'),1,'actual anchor creation transaction aborted');
  await a.js('IDBObjectStore.prototype.put=qaOriginalPut;true');
  await onlyVersion(b,2,'atomic anchor creation abort leaves no empty database');
  eq(await snapshot(b),initial.read.snapshot,'failed initial seal does not change wallet');

  const sealed=await seal(a,file);
  eq(sealed.status,'verified','protected anchor established explicitly');
  const firstAnchor=await anchorPhysical(b);
  eq(firstAnchor,{version:2,raw:sealed.raw,count:1},'protected seal exact durable record');
  eq(sealedState(firstAnchor),'sealed','initial checkpoint sealed');
  eq(await versions(b),bothVersions,'both actual databases at version two');
  eq(await seal(b,file),sealed,'exact seal retry is independently verified');
  eq(await anchorPhysical(a),firstAnchor,'idempotent seal changes no record');
  const distinct=await b.js('api.exportCutoverRecovery(qaProtected,'+q(revision)+','+q(binding)+',undefined,new Date("2026-11-30T10:00:00Z"))');
  eq(distinct.status,'ready','different file bytes for same snapshot');
  eq((await seal(b,distinct.json)).status,'blocked','different file cannot replace existing seal');
  denied(await a.js('anchorStore.read()'),'old anchor adapter cannot read version two');
  denied(await a.js('anchorStore.apply(qaOldAnchorPlan)'),'old issued anchor plan cannot mutate version two');
  eq(await anchorPhysical(b),firstAnchor,'historical plan leaves protected seal exact');
  const staleRevision=revision.replace(/:\d+$/,':0');
  eq((await callbackAttempt(a,staleRevision)).status,'conflict','stale wallet revision refused before revocation');
  eq(await a.js('qaCalls'),0,'stale callback not entered');
  eq(await anchorPhysical(b),firstAnchor,'stale request leaves seal intact');
  denied(await operation(a,'recoverTransactionalProfile',revision,'empty'),'explicit fresh reset forbidden');
  eq(await anchorPhysical(b),firstAnchor,'forbidden empty reset leaves seal intact');

  // A failed strict revocation must not enter the wallet operation.
  await a.js('(()=>{window.qaOriginalPut=IDBObjectStore.prototype.put;window.qaRevokeAborts=0;IDBObjectStore.prototype.put=function(...args){if(this.transaction.db.name===api.RECOVERY_ANCHOR_DATABASE&&this.transaction.mode==="readwrite"){qaRevokeAborts++;this.transaction.abort();throw Error("synthetic revoke abort")}return Reflect.apply(qaOriginalPut,this,args)};return true})()');
  await noMutation(a,revision,'actual anchor revocation abort refuses wallet mutation');
  eq(await a.js('qaRevokeAborts'),1,'actual revocation transaction aborted');
  await a.js('IDBObjectStore.prototype.put=qaOriginalPut;true');
  eq(await anchorPhysical(b),firstAnchor,'aborted revocation preserved sealed bytes');
  eq(await snapshot(b),initial.read.snapshot,'aborted revocation preserved wallet');

  // Revocation must commit before even a speculative wallet callback. If that
  // callback fails, the checkpoint must remain revoked, not be resurrected.
  await a.js('(()=>{window.qaOriginalPut=IDBObjectStore.prototype.put;window.qaRevocationCompleted=false;IDBObjectStore.prototype.put=function(...args){if(this.transaction.db.name===api.RECOVERY_ANCHOR_DATABASE&&this.transaction.mode==="readwrite"){this.transaction.addEventListener("complete",()=>{qaRevocationCompleted=true},{once:true})}return Reflect.apply(qaOriginalPut,this,args)};return true})()');
  const thrown=await a.js('(async()=>{window.qaCalledAfterRevoke=false;return qaProtected.transact('+q(revision)+',d=>{qaCalledAfterRevoke=qaRevocationCompleted;d.setItem(api.STORAGE_KEY,"{}");throw Error("synthetic wallet callback failure")})})()');
  denied(thrown,'wallet callback failure not committed');
  eq(await a.js('qaCalledAfterRevoke'),true,'durable revoke completed before callback');
  await a.js('IDBObjectStore.prototype.put=qaOriginalPut;true');
  const revoked=await anchorPhysical(b);
  eq(sealedState(revoked),'revoked','failed wallet mutation never resurrects seal');
  eq(await snapshot(b),initial.read.snapshot,'throw discards wallet draft exactly');
  eq((await seal(a,file)).status,'blocked','revoked file cannot reseal at same revision');

  const saves=await Promise.all([
    operation(a,'saveTransactionalProfile',revision,{...player(initial.read.snapshot),coins:110}),
    operation(b,'saveTransactionalProfile',revision,{...player(initial.read.snapshot),coins:120})
  ]);
  eq(saves.map(r=>r.status).sort(),['committed','conflict'],'one actual wallet save wins');
  const saveIndex=saves.findIndex(r=>r.status==='committed');
  eq(saves[saveIndex].value.status,'saved','actual production save operation acknowledged');
  const saved=await snapshot(b);
  eq(player(saved).coins,[110,120][saveIndex],'winner balance preserved');
  eq(raw(saved,BACKUP),raw(initial.read.snapshot,KEY),'exact previous primary preserved');
  eq(await snapshot(a),saved,'independent protected reader exact winning wallet');
  eq(await anchorPhysical(a),revoked,'later wallet writes keep old checkpoint revoked');
  eq((await seal(a,file)).status,'blocked','old file cannot reseal newer wallet');
  const preparation=await operation(a,'prepareTransactionalWorkout',saved.revision,'training');
  eq([preparation.status,preparation.value?.status],['committed','ready'],'actual epoch-bound workout preparation');
  const prepared=await snapshot(a);
  eq(prepared,saved,'existing identified wallet preparation changes no durable bytes');
  const latest=await exportProtected(a,prepared,binding);eq(latest.status,'ready','fresh checkpoint export through protected reader');
  const nextSeal=await seal(b,latest.json);eq(nextSeal.status,'verified','strictly later revision may seal');
  eq(sealedState(await anchorPhysical(a)),'sealed','new checkpoint independently sealed');

  // Existing game journal functions use the narrow protected transaction port.
  // A simultaneous seal retry and stage must never leave the old file sealed
  // after the stage succeeds.
  const workout={...preparation.value.session,durationMs:65000,finishedAt:'2026-11-25T10:00:00Z',repetitions:20};
  const [retry,stage]=await Promise.all([seal(a,latest.json),operation(b,'stageTransactionalWorkout',saved.revision,workout)]);
  check(['verified','blocked'].includes(retry.status),'seal race settled');
  eq([stage.status,stage.value?.status],['committed','staged'],'actual workout stage committed');
  const staged=await snapshot(a),entryKey=RESULT+encodeURIComponent(workout.sessionId);
  eq(raw(staged,KEY),raw(saved,KEY),'stage does not pay reward');
  const activeEvidence=JSON.parse(raw(staged,EVIDENCE+entryKey));
  eq(activeEvidence.state,'active','exact immutable stage evidence');
  eq(activeEvidence.raw,raw(staged,entryKey),'stage bytes and evidence match');
  eq(sealedState(await anchorPhysical(b)),'revoked','stage invalidated checkpoint before mutation');
  // Force actual wallet transaction abort during settlement.
  await a.js('(()=>{window.qaOriginalPut=IDBObjectStore.prototype.put;window.qaWalletAborts=0;IDBObjectStore.prototype.put=function(...args){if(this.transaction.db.name===api.CUTOVER_DATABASE&&this.transaction.mode==="readwrite"){qaWalletAborts++;this.transaction.abort();throw Error("synthetic wallet commit abort")}return Reflect.apply(qaOriginalPut,this,args)};return true})()');
  const abortedSettlement=await operation(a,'settleTransactionalWorkouts',staged.revision);
  eq(abortedSettlement.status,'unavailable','actual failed settlement unavailable');
  eq(await a.js('qaWalletAborts'),1,'actual wallet transaction aborted');
  await a.js('IDBObjectStore.prototype.put=qaOriginalPut;true');
  eq(await snapshot(b),staged,'failed settlement preserves pending result and wallet');
  eq(sealedState(await anchorPhysical(b)),'revoked','failed settlement keeps checkpoint revoked');
  const settlements=await Promise.all([operation(a,'settleTransactionalWorkouts',staged.revision),operation(b,'settleTransactionalWorkouts',staged.revision)]);
  eq(settlements.map(r=>r.status).sort(),['committed','conflict'],'one actual settlement wins');
  const settled=settlements.find(r=>r.status==='committed');
  eq(settled.value.settledSessionIds,[workout.sessionId],'settled receipt exact session');
  const paid=await snapshot(b);
  eq([player(paid).xp,player(paid).coins,player(paid).workouts.length],[120,player(saved).coins+35,1],'exact training payout once');
  eq(raw(paid,entryKey),null,'active journal removed only with payout');
  eq(JSON.parse(raw(paid,EVIDENCE+entryKey)),{...activeEvidence,state:'settled'},'settled evidence retained');
  const replay=await operation(a,'stageTransactionalWorkout',paid.revision,workout);
  eq([replay.status,replay.changed,replay.value?.status],['committed',false,'already-settled'],'duplicate workout never pays twice');
  eq(await snapshot(a),paid,'paid bytes unchanged after replay');
  const clear=await a.js('qaProtected.transact('+q(paid.revision)+',d=>{d.removeItem(api.STORAGE_KEY);d.removeItem(api.PROFILE_BACKUP_KEY);return {commit:true,value:null}})');
  denied(clear,'protected writer refuses empty-wallet mutation');
  eq(await snapshot(b),paid,'empty-wallet refusal preserved full paid history');
  const paidFile=await exportProtected(a,paid,binding);
  eq(paidFile.status,'ready','paid checkpoint exported');
  const paidSeal=await seal(a,paidFile.json);
  eq(paidSeal.status,'verified','paid checkpoint sealed');
  const paidAnchor=await anchorPhysical(b);
  // A corrupted or missing protected anchor is not implicit authorization.
  await b.js('(async()=>{const db=await new Promise((r,j)=>{const a=indexedDB.open(api.RECOVERY_ANCHOR_DATABASE,2);a.onsuccess=()=>r(a.result);a.onerror=()=>j(a.error)});try{await new Promise((r,j)=>{const tx=db.transaction("evidence","readwrite",{durability:"strict"});tx.objectStore("evidence").put("SYNTHETIC UNKNOWN ANCHOR","anchor");tx.oncomplete=r;tx.onabort=()=>j(tx.error)});return true}finally{db.close()}})()');
  const corrupt=await anchorPhysical(b);
  await noMutation(a,paid.revision,'corrupt anchor refuses writes');
  eq((await seal(a,paidFile.json)).status,'blocked','corrupt anchor refuses overwrite');
  eq(await anchorPhysical(b),corrupt,'corrupt raw anchor preserved');
  eq(await snapshot(b),paid,'corrupt anchor refusal leaves wallet exact');
  // Restore only the just-saved synthetic anchor bytes for the loss scenario.
  await b.js('(async()=>{const db=await new Promise((r,j)=>{const a=indexedDB.open(api.RECOVERY_ANCHOR_DATABASE,2);a.onsuccess=()=>r(a.result);a.onerror=()=>j(a.error)});try{await new Promise((r,j)=>{const tx=db.transaction("evidence","readwrite",{durability:"strict"});tx.objectStore("evidence").put('+q(paidAnchor.raw)+',"anchor");tx.oncomplete=r;tx.onabort=()=>j(tx.error)});return true}finally{db.close()}})()');
  await removeDB(b,DB);
  eq(await read(a),{status:'uninitialized'},'lost protected wallet is not recreated');
  eq((await callbackAttempt(a,paid.revision)).status,'uninitialized','lost target cannot transact');
  eq(await a.js('qaCalls'),0,'lost target callback never entered');
  eq((await seal(a,paidFile.json)).status,'blocked','seal cannot recreate lost wallet');
  eq(await anchorPhysical(b),paidAnchor,'surviving anchor exact after wallet loss');
  eq(await versions(a),[{name:ANCHOR,version:2}],'only anchor survives, no new wallet');
  eq(await a.js('unexpected'),0,'no forbidden access A');
  eq(await b.js('unexpected'),0,'no forbidden access B');
  console.log('BF102_PROTECTED_WRITER_PASS',JSON.stringify({assertions,actualIndexedDB:true,actualWebLocks:true,oldWalletRefused:true,oldAnchorRefused:true,atomicAnchorBirth:true,revocationBeforeCallback:true,failedRevocationNoMutation:true,failedWalletKeepsRevoked:true,exactSinglePayout:true,missingTargetNoCreate:true,syntheticOnly:true,productionRouting:false}));
}catch(e){console.error('BF102_PROTECTED_WRITER_FAIL',e.stack||String(e));process.exitCode=1}
finally{
  for(const ws of sockets)ws.close();
  try{await cleanupOwnedChrome(profile,prefix,chrome,browser)}catch(error){console.error('QA_OWNED_CLEANUP FAIL',String(error));process.exitCode ||=2}
}
