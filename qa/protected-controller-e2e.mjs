// Actual protected controller lifecycle, synthetic data only.
// No production route, actual player data, or restore operation.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawn} from 'node:child_process';
import assert from 'node:assert/strict';
import {requireDevOrigin,waitForOwnedBrowser,newOwnedPage,cleanupOwnedChrome} from './owned-chrome.mjs';

const origin=process.env.BODYFORGE_QA_ORIGIN;
await requireDevOrigin(origin);
const prefix='bf-protected-controller-',profile=fs.mkdtempSync(path.join(os.tmpdir(),prefix));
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
async function seed(t,coins=100){
  const initial=await t.js(SEED_EXPRESSION.replace('coins:100','coins:'+q(coins)));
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
try{
  browser=await waitForOwnedBrowser(profile,chrome);
  const a=await tab(),b=await tab();
  await setupFence(a);await setupFence(b);
  await noDB(a,'fresh isolated controller databases');
  const initial=await seed(a),binding=initial.binding,file=initial.file.json,revision=initial.read.snapshot.revision;
  await setProtected(a,binding);await setProtected(b,binding);
  eq(await controllerSetup(a),['allowFreshRecovery','databaseName','read','transact'],'controller receives narrow gameplay port');
  await controllerSetup(b);
  await reload(a);await blockedUI(a,'version one not admitted');
  eq((await plan(a,file,binding)).status,'planned','actual version fence planned');
  eq(await apply(a),verified(revision),'actual version fence applied');
  const fenced=await snapshot(a);
  eq(fenced,initial.read.snapshot,'fenced inspection exact wallet');
  await reload(a);await blockedUI(a,'missing anchor cannot admit gameplay');
  await onlyVersion(b,2,'gameplay refusal created no anchor');
  eq(await a.js('qaAnnouncements'),0,'no false commit announcement');
  const sealed=await seal(a,file);eq(sealed.status,'verified','explicit protected seal');
  const firstAnchor=await anchorPhysical(a);
  await reload(a);await reload(b);
  eq([(await ui(a)).status,(await ui(b)).status],['ready','ready'],'both controllers admitted');
  eq(await anchorPhysical(b),firstAnchor,'read-only controller hydration did not revoke checkpoint');
  eq(await snapshot(b),fenced,'hydration preserves exact wallet');
  check(await locksEmpty(a),'no queued or held profile lock after hydration');

  // Concurrent starts on one revision may not create competing preparations.
  const starts=await Promise.all([begin(a),begin(b)]);
  eq(starts.filter(Boolean).length,1,'one stale-revision preparation wins');
  const owner=starts[0]?a:b,other=starts[0]?b:a,session=starts.find(Boolean);
  check(session.sessionId.startsWith('epoch:'),'controller returned actual epoch-bound session');
  const prepared=await snapshot(other);
  const prepKey=PREP+encodeURIComponent(session.sessionId),parkedKey=PARKED+encodeURIComponent(session.sessionId);
  const ticket=raw(prepared,prepKey);
  check(!!ticket,'durable preparation exists');
  eq(JSON.parse(ticket).session,session,'exact preparation identity');
  eq(JSON.parse(ticket).baseProfileRaw,raw(fenced,KEY),'exact original wallet baseline');
  eq(raw(prepared,KEY),raw(fenced,KEY),'preparation does not pay');
  eq(sealedState(await anchorPhysical(other)),'revoked','start invalidated prior checkpoint');
  check(await locksEmpty(owner),'no nested-lock deadlock on prepare');

  // A second tab may park the exact ticket. The originating controller must
  // still be able to stage its immutable completion against the latest state.
  await reload(other);
  const observed=await ui(other);
  eq(observed.status,'ready','other controller reloaded winning preparation');
  eq(observed.openPreparations.length,1,'one visible open preparation');
  eq(await uiCall(other,'parkPreparation',session.sessionId,observed.revision),true,'other tab parked exact preparation');
  const parked=await snapshot(other);
  eq(raw(parked,prepKey),null,'open ticket removed only with park');
  eq(raw(parked,parkedKey),ticket,'parked ticket exact original');
  await uiCall(owner,'inspect');
  eq((await ui(owner)).status,'conflict','stale controller detects other tab mutation');
  const result={...session,durationMs:65000,finishedAt:'2026-11-25T10:00:00Z',repetitions:20};
  const entryKey=RESULT+encodeURIComponent(session.sessionId);
  await fault(owner);
  // Only settlement modifies the primary profile. Stage must succeed, and
  // the fault aborts the subsequent actual IndexedDB wallet transaction.
  await uiCall(owner,'completeWorkout',result);
  eq(await owner.js('qaControllerAborts'),1,'actual settlement transaction aborted');
  await resetFault(owner);
  const pendingUI=await ui(owner);
  eq(pendingUI.status,'unavailable','failed settlement not displayed as paid');
  eq(pendingUI.completionPhase,'durable-pending','controller reports durable pending');
  eq(pendingUI.pendingResult.sessionId,session.sessionId,'in-memory completion retained');
  const pending=await snapshot(other);
  eq(raw(pending,KEY),raw(fenced,KEY),'failed settlement preserves original wallet');
  eq(raw(pending,parkedKey),null,'exact parked ticket consumed by stage');
  const evidence=JSON.parse(raw(pending,EVIDENCE+entryKey));
  eq(evidence.state,'active','durable active evidence retained');
  eq(evidence.raw,raw(pending,entryKey),'active evidence retains exact result');
  eq(evidence.baseProfileRaw,JSON.parse(ticket).baseProfileRaw,'immutable preparation baseline retained');
  eq(sealedState(await anchorPhysical(other)),'revoked','failure cannot resurrect seal');

  // Reloading a new controller settles the saved result, then the original
  // controller resolves its pending receipt by readback, not a second payout.
  const c=await tab();
  await setProtected(c,binding);await controllerSetup(c);await reload(c);
  const reopened=await ui(c);
  eq(reopened.status,'ready','independent reopened controller settles durable result');
  eq([reopened.profile.xp,reopened.profile.coins,reopened.profile.workouts.length],[120,135,1],'exact single training reward');
  const paid=await snapshot(c);
  eq(raw(paid,entryKey),null,'paid result removed only with transaction');
  eq(JSON.parse(raw(paid,EVIDENCE+entryKey)),{...evidence,state:'settled'},'settled evidence keeps original result and baseline');
  await uiCall(owner,'retry');
  const recovered=await ui(owner);
  eq([recovered.status,recovered.completionPhase,recovered.pendingResult],['ready','credited',null],'original controller resolves exact paid receipt');
  await uiCall(owner,'completeWorkout',result);
  eq(await snapshot(other),paid,'repeated completion cannot pay twice');
  check(await locksEmpty(c),'no queued or held profile lock after settlement');

  const newFile=await exportProtected(c,paid,binding);
  eq(newFile.status,'ready','paid checkpoint exported');
  const paidSeal=await seal(c,newFile.json);
  eq(paidSeal.status,'verified','new paid checkpoint sealed');
  const paidAnchor=await anchorPhysical(c);
  // Synthetic fault: a stale yet well-formed sealed record must not admit.
  await anchorPut(c,firstAnchor.raw);
  await uiCall(owner,'inspect');await blockedUI(owner,'stale sealed checkpoint');
  eq(await snapshot(c),paid,'inspection remains available while gameplay blocked');
  await anchorPut(c,paidAnchor.raw);
  await reload(owner);eq((await ui(owner)).status,'ready','valid anchor permits explicit reload');
  // Synthetic reservation models the future restore coordinator's state.
  const reservation=await c.js('(async()=>{const p=await api.planRecoveryReservation('+q(newFile.json)+','+q(binding)+','+q(paidAnchor.raw)+',"reserve");return p.status==="planned"?p.plan.after:null})()');
  check(!!reservation,'actual reservation plan generated');
  await anchorPut(c,reservation);await reload(other);
  await blockedUI(other,'reserved anchor blocks gameplay');
  eq(await snapshot(c),paid,'reserved state leaves inspection and paid wallet intact');
  eq((await anchorPhysical(c)).raw,reservation,'reserved record not overwritten by controller');
  await anchorPut(c,'SYNTHETIC UNKNOWN CONTROLLER ANCHOR');
  await reload(other);await blockedUI(other,'corrupt anchor blocks gameplay');
  eq((await anchorPhysical(c)).raw,'SYNTHETIC UNKNOWN CONTROLLER ANCHOR','corrupt anchor retained');
  eq(await snapshot(c),paid,'corrupt anchor leaves paid wallet intact');
  await removeDB(c,ANCHOR);
  await reload(other);await blockedUI(other,'lost anchor blocks gameplay');
  await onlyVersion(c,2,'controller never creates lost anchor');
  eq(await snapshot(c),paid,'lost anchor still permits read-only evidence');
  await removeDB(c,DB);
  await reload(other);await blockedUI(other,'lost wallet blocks gameplay');
  await noDB(c,'controller never creates lost wallet');
  // A fresh synthetic wallet cannot represent a positive integer grant at this
  // balance. The protected controller must not report a payout or change any
  // durable evidence while trying to settle the same result.
  const arithmetic=await tab();
  await setupFence(arithmetic);
  const large=await seed(arithmetic,1e20);
  const largeBinding=large.binding,largeFile=large.file.json,largeRevision=large.read.snapshot.revision;
  await setProtected(arithmetic,largeBinding);
  eq((await plan(arithmetic,largeFile,largeBinding)).status,'planned','arithmetic fixture fence planned');
  eq(await apply(arithmetic),verified(largeRevision),'arithmetic fixture fenced');
  eq((await seal(arithmetic,largeFile)).status,'verified','arithmetic fixture sealed');
  await controllerSetup(arithmetic);await reload(arithmetic);
  eq((await ui(arithmetic)).status,'ready','arithmetic fixture admitted before workout');
  const before=await snapshot(arithmetic);
  eq(player(before).coins,1e20,'exact legacy large balance carried into protected wallet');
  const blockedSession=await begin(arithmetic);
  check(!!blockedSession,'real protected preparation for arithmetic case');
  const blockedResult={...blockedSession,durationMs:65000,finishedAt:'2026-12-02T12:00:00Z',repetitions:20};
  const blockedKey=RESULT+encodeURIComponent(blockedSession.sessionId);
  const blockedEntry=await arithmetic.js('(async()=>{const m=await import("/src/lib/workoutJournal.ts");return m.resultJournalEntry('+q(blockedResult)+')})()');
  check(!!blockedEntry&&blockedEntry.key===blockedKey,'valid canonical completed result');
  await uiCall(arithmetic,'completeWorkout',blockedResult);
  const refused=await snapshot(arithmetic),refusedUI=await ui(arithmetic);
  eq([refusedUI.status,refusedUI.writeIssue,refusedUI.completionPhase,refusedUI.isSaving],
    ['unavailable','reward-arithmetic','durable-pending',false],'actual protected settlement reports typed refusal');
  eq(refusedUI.revision,refused.revision,'refusal tied to independently read revision');
  eq(refusedUI.pendingResult.sessionId,blockedSession.sessionId,'completion identity retained');
  eq(refusedUI.journalEntries,[blockedEntry],'exact pending row visible');
  eq(raw(refused,KEY),raw(before,KEY),'arithmetic refusal preserves primary bytes');
  eq(raw(refused,BACKUP),raw(before,BACKUP),'arithmetic refusal preserves backup bytes');
  eq(raw(refused,blockedKey),blockedEntry.raw,'arithmetic refusal retains canonical result bytes');
  eq(raw(refused,PREP+encodeURIComponent(blockedSession.sessionId)),null,'stage consumed preparation exactly once');
  const refusedEvidence=JSON.parse(raw(refused,EVIDENCE+blockedKey));
  eq(refusedEvidence.state,'active','refused grant remains active evidence, not settled');
  eq(refusedEvidence.raw,blockedEntry.raw,'active evidence retains exact result');
  eq(refusedEvidence.baseProfileRaw,raw(before,KEY),'active evidence retains original primary');
  check(!player(refused).creditedWorkoutIds.includes(blockedSession.sessionId),'identity not spent on refused reward');
  const physicalBeforeRetry=await exactPhysical(arithmetic),anchorBeforeRetry=await anchorPhysical(arithmetic);
  eq(sealedState(anchorBeforeRetry),'revoked','refusal does not resurrect checkpoint');
  const announcements=await arithmetic.js('qaAnnouncements');
  await uiCall(arithmetic,'retry');
  const retried=await ui(arithmetic);
  eq([retried.status,retried.writeIssue,retried.revision,retried.isSaving],
    ['unavailable','reward-arithmetic',refused.revision,false],'retry repeats typed refusal');
  eq(await snapshot(arithmetic),refused,'retry preserves complete logical snapshot');
  eq(await exactPhysical(arithmetic),physicalBeforeRetry,'retry preserves physical records and head');
  eq(await anchorPhysical(arithmetic),anchorBeforeRetry,'retry preserves recovery anchor');
  // A different actual page and controller, with no pending result in memory.
  const reopenedArithmetic=await tab();
  await setProtected(reopenedArithmetic,largeBinding);await controllerSetup(reopenedArithmetic);await reload(reopenedArithmetic);
  const reopenedRefused=await ui(reopenedArithmetic);
  eq([reopenedRefused.status,reopenedRefused.writeIssue,reopenedRefused.revision,reopenedRefused.isSaving],
    ['unavailable','reward-arithmetic',refused.revision,false],'new controller independently diagnoses pending grant');
  eq(reopenedRefused.journalEntries,[blockedEntry],'new controller sees exact staged result');
  eq(await begin(reopenedArithmetic),null,'unresolved reward blocks new workouts');
  eq(await reopenedArithmetic.js('qaAnnouncements'),0,'rejected settlement announces no commit');
  eq(await snapshot(reopenedArithmetic),refused,'independent reopen preserves exact wallet and evidence');
  eq(await exactPhysical(reopenedArithmetic),physicalBeforeRetry,'independent reopen preserves physical records');
  eq(await anchorPhysical(reopenedArithmetic),anchorBeforeRetry,'independent reopen preserves anchor');
  const exported=await reopenedArithmetic.js('(async()=>{const m=await import("/src/lib/profileTransactionView.ts");const s=qaController.getSnapshot();return m.prepareTransactionalEvidence(qaProtected,s.profile,s.pendingResult,new Date("2026-12-02T12:00:00Z"))})()');
  const exportedBody=JSON.parse(exported.json);
  eq([exported.complete,exportedBody.complete,exportedBody.candidateOnly,exportedBody.authoritativeRead],
    [false,false,true,'ready'],'pending evidence is not an importable complete backup');
  eq(exportedBody.snapshot,refused,'export preserves exact authoritative snapshot including pending bytes');
  eq((await exportProtected(reopenedArithmetic,refused,largeBinding)).status,'blocked','quiet checkpoint export refuses pending grant');
  eq(await snapshot(reopenedArithmetic),refused,'evidence export changes no records');
  eq(await exactPhysical(reopenedArithmetic),physicalBeforeRetry,'export preserves physical head and records');
  eq(await arithmetic.js('qaAnnouncements'),announcements,'retry and export announce no payout');
  check(await locksEmpty(reopenedArithmetic),'no abandoned profile locks after refusal');
  eq(await arithmetic.js('unexpected'),0,'no forbidden access in arithmetic controller');
  eq(await reopenedArithmetic.js('unexpected'),0,'no forbidden access in reopened arithmetic controller');  eq(await a.js('unexpected'),0,'no forbidden access A');
  eq(await b.js('unexpected'),0,'no forbidden access B');
  eq(await c.js('unexpected'),0,'no forbidden access C');
  console.log('BF102_PROTECTED_CONTROLLER_PASS',JSON.stringify({assertions,actualIndexedDB:true,actualWebLocks:true,actualController:true,onePreparation:true,parkedCompletion:true,settlementAbort:true,reopenPaysOnce:true,inspectionSeparated:true,missingNoCreate:true,arithmeticRefusal:true,arithmeticExact:true,arithmeticReopen:true,arithmeticExport:true,syntheticOnly:true,productionRouting:false}));
}catch(e){console.error('BF102_PROTECTED_CONTROLLER_FAIL',e.stack||String(e));process.exitCode=1}
finally{
  for(const ws of sockets)ws.close();
  try{await cleanupOwnedChrome(profile,prefix,chrome,browser)}catch(error){console.error('QA_OWNED_CLEANUP FAIL',String(error));process.exitCode ||=2}
}
