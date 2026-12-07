// Actual reserved recovery finalization, synthetic data only.
// No production route, actual player data, or activation.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawn} from 'node:child_process';
import assert from 'node:assert/strict';
import {requireDevOrigin,waitForOwnedBrowser,newOwnedPage,cleanupOwnedChrome} from './owned-chrome.mjs';

const activationMode=process.argv.includes('--activate-recovered');
const uiMode=process.argv.includes('--recovered-ui');
const pendingMode=process.argv.includes('--pending-recovery-ui');
const origin=process.env.BODYFORGE_QA_ORIGIN;
await requireDevOrigin(origin);
const prefix='bf-reserved-finalization-',profile=fs.mkdtempSync(path.join(os.tmpdir(),prefix));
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


const LEGACY='bodyforge:durable-results:v1';
const liveMarker=t=>t.js('localStorage.getItem(api.PROFILE_REPLACEMENT_MARKER_KEY)');
const setMarker=(t,raw)=>t.js('localStorage.setItem(api.PROFILE_REPLACEMENT_MARKER_KEY,'+q(raw)+');true');
const legacyBytes=t=>t.js('qaLegacyKeys.map(key=>({key,raw:localStorage.getItem(key)}))');
const finalization=(t,file,binding,choice='finalize')=>t.js('api.finalizeReservedRecovery(indexedDB,'+q(file)+','+q(binding)+','+q(choice)+')');
const prepare=(t,file,binding)=>t.js('api.prepareReservedRecoveryBinding(indexedDB,'+q(file)+','+q(binding)+',"prepare")');
try{
  browser=await waitForOwnedBrowser(profile,chrome);
  const a=await tab(),b=await tab();await setupFence(a);await setupFence(b);
  await noDB(a,'fresh isolated databases');
  const initial=await seed(a),binding=initial.binding,originalFile=initial.file.json,revision=initial.read.snapshot.revision;
  // Seed the exact synthetic original in actual localStorage, and create the
  // disposable legacy journal explicitly. The finalizer itself cannot create it.
  await a.js('(async()=>{window.qaLegacyKeys=qaLegacyCapture.local.map(r=>r.key);for(const r of qaLegacyCapture.local)localStorage.setItem(r.key,r.raw);localStorage.setItem(api.PROFILE_REPLACEMENT_MARKER_KEY,binding.retirement);const journal=await import("/src/lib/durableJournal.ts");const r=await journal.readDurableJournal();if(r.status!=="ready"||r.entries.length)throw Error("legacy fixture journal");return true})()');
  await b.js('window.qaLegacyKeys='+q(await a.js('qaLegacyKeys'))+';true');
  const legacy=await legacyBytes(a);
  eq(await legacyBytes(b),legacy,'independent tab reads exact original legacy core');
  eq(await liveMarker(b),binding.retirement,'actual retired marker');
  await setProtected(a,binding);await setProtected(b,binding);
  await controllerSetup(a);await controllerSetup(b);
  eq((await plan(a,originalFile,binding)).status,'planned','actual writer fence planned');
  eq(await apply(a),verified(revision),'actual writer fence applied');
  eq((await seal(a,originalFile)).status,'verified','protected anchor established');
  await reload(a);eq((await ui(a)).status,'ready','controller admitted for fixture setup');
  const session=await begin(a);check(!!session,'actual workout prepared');
  await uiCall(a,'completeWorkout',{...session,durationMs:65000,finishedAt:'2026-11-25T10:00:00Z',repetitions:20});
  const credited=await ui(a);
  eq([credited.status,credited.completionPhase,credited.profile.xp,credited.profile.coins,credited.profile.workouts.length],
    ['ready','credited',120,135,1],'real reward paid exactly once before synthetic loss');
  const second=await begin(a);check(!!second,'second session prepared');
  await reload(b);const uiBefore=await ui(b);
  eq(await uiCall(b,'parkPreparation',second.sessionId,uiBefore.revision),true,'actual parked preparation');
  const paid=await snapshot(b);
  const exported=await exportProtected(b,paid,binding);
  eq(exported.status,'ready','paid and parked checkpoint exported');
  const file=exported.json;
  eq((await seal(b,file)).status,'verified','latest exact checkpoint sealed');
  await removeDB(a,DB);
  const onlyLegacyAndAnchor=[{name:ANCHOR,version:2},{name:LEGACY,version:1}].sort((a,b)=>a.name.localeCompare(b.name));
  eq(await versions(b),onlyLegacyAndAnchor,'synthetic wallet lost; legacy and anchor retained');
  if(pendingMode){
    const pendingStart=assertions;
    const sealed=await anchorPhysical(a);
    const originalPrimary=legacy.find(x=>x.key===KEY).raw;
    const inspectSource=(raw=file)=>a.js('(async()=>{window.qaPending=await api.inspectPendingRecovery(indexedDB,'+q(raw)+');return qaPending})()');
    const advanceSource=(choice)=>a.js('api.advancePendingRecovery(indexedDB,qaPending,'+q(choice)+')');
    eq((await a.js('api.inspectPendingRecovery(indexedDB)')).status,'select-file','read-only selection with sealed absent target');
    await a.js('(()=>{window.qaPreviewWrites=0;window.qaPreviewPut=IDBObjectStore.prototype.put;window.qaPreviewSet=Storage.prototype.setItem;IDBObjectStore.prototype.put=function(){qaPreviewWrites++;throw Error("preview write forbidden")};Storage.prototype.setItem=function(){qaPreviewWrites++;throw Error("preview marker forbidden")};return true})()');
    const preview=await inspectSource();
    eq(preview.status,'ready','sealed exact file preview');eq(preview.phase,'stage','stage is only next step');
    eq([preview.summary.coins,preview.summary.xp,preview.summary.workouts],[135,120,1],'exact paid totals in preview');
    eq(await a.js('qaPreviewWrites'),0,'preview does not write');
    await a.js('IDBObjectStore.prototype.put=qaPreviewPut;Storage.prototype.setItem=qaPreviewSet;true');
    eq((await a.js('api.advancePendingRecovery(indexedDB,{...qaPending},"stage")')).status,'blocked','cloned preview cannot write');
    blockedAs(await advanceSource('cancel'),'cancelled','explicit cancellation');
    blockedAs(await advanceSource('stage'),'preview','cancelled preview cannot replay');
    eq((await inspectSource()).status,'ready','fresh preview after cancellation');
    blockedAs(await advanceSource('prepare'),'decision','wrong decision cannot write');
    eq(await anchorPhysical(a),sealed,'cancel and wrong choice preserve anchor');
    eq(await versions(a),onlyLegacyAndAnchor,'cancel and wrong choice create nothing');
    eq((await inspectSource()).status,'ready','preview before legacy core drift');
    await a.js('localStorage.setItem(api.STORAGE_KEY,'+q(originalPrimary+' ')+');true');
    eq((await advanceSource('stage')).status,'blocked','live legacy drift after preview refused');
    eq(await anchorPhysical(a),sealed,'legacy drift leaves seal exact');
    eq(await versions(a),onlyLegacyAndAnchor,'legacy drift creates no target');
    await a.js('localStorage.setItem(api.STORAGE_KEY,'+q(originalPrimary)+');true');
    eq((await inspectSource()).status,'ready','preview before marker drift');
    await setMarker(a,'SYNTHETIC UNKNOWN MARKER');
    eq((await advanceSource('stage')).status,'blocked','marker drift after preview refused');
    eq(await anchorPhysical(a),sealed,'marker drift leaves seal exact');
    eq(await versions(a),onlyLegacyAndAnchor,'marker drift creates no target');
    await setMarker(a,binding.retirement);
    eq((await inspectSource()).status,'ready','preview before worker drift');
    await a.js('(()=>{window.qaWorkerRegistrations=navigator.serviceWorker.getRegistrations;Object.defineProperty(navigator.serviceWorker,"getRegistrations",{configurable:true,value:async()=>[{}]});return true})()');
    eq((await advanceSource('stage')).status,'blocked','worker drift after preview refused');
    await a.js('Object.defineProperty(navigator.serviceWorker,"getRegistrations",{configurable:true,value:qaWorkerRegistrations});true');
    eq(await anchorPhysical(a),sealed,'worker drift leaves seal exact');
    eq(await versions(a),onlyLegacyAndAnchor,'worker drift creates no target');

    const uploads=path.join(profile,'bf-pending-ui-files');fs.mkdirSync(uploads);
    const exactPath=path.join(uploads,'exact.json'),stalePath=path.join(uploads,'stale.json');
    fs.writeFileSync(exactPath,file,{flag:'wx'});fs.writeFileSync(stalePath,originalFile,{flag:'wx'});
    const waitFor=async(fn,label)=>{
      for(let i=0;i<240;i++){try{if(await fn()){assertions++;return}}catch{/* page may navigate */}await wait(100)}
      throw Error('Pending recovery UI timeout: '+label);
    };
    const phase=()=>b.js('document.querySelector("[data-pending-recovery-state]")?.dataset.pendingRecoveryState');
    const nextStep=()=>b.js('document.querySelector("[data-pending-recovery-state]")?.dataset.recoveryNextStep');
    const has=(selector)=>b.js('!!document.querySelector('+q(selector)+')');
    const click=(selector)=>b.js('(()=>{const e=document.querySelector('+q(selector)+');if(!e||e.disabled)throw Error("Unavailable control");e.click();return true})()');
    const navigate=()=>b.cdp('Page.navigate',{url:origin+'/'});
    const action='[data-action="advance-pending-recovery"]';
    async function upload(filePath){
      const {root}=await b.cdp('DOM.getDocument',{depth:1});
      const {nodeId}=await b.cdp('DOM.querySelector',{nodeId:root.nodeId,selector:'#pending-recovery-original'});
      check(nodeId>0,'actual original file input');
      await b.cdp('DOM.setFileInputFiles',{nodeId,files:[filePath]});
    }
    async function readyFor(step){
      await waitFor(async()=>await phase()==='ready'&&await nextStep()===step,'next '+step);
      eq(await b.js('document.querySelector('+q(action)+').disabled'),true,'separate confirmation required for '+step);
      eq(await has('.app-shell'),false,'game closed before '+step);
    }
    async function confirm(){
      await click('[data-pending-recovery-state] input[type="checkbox"]');
      await waitFor(async()=>await b.js('!document.querySelector('+q(action)+').disabled'),'confirmation enabled');
      await click(action);
    }
    await navigate();await waitFor(async()=>await phase()==='idle','compiled initial recovery form');
    eq(await has(action),false,'no action before exact file');
    eq(await has('.app-shell'),false,'no gameplay while target absent');
    await upload(stalePath);await waitFor(async()=>await phase()==='blocked','stale file refused');
    eq(await anchorPhysical(a),sealed,'stale file leaves seal exact');
    eq(await versions(a),onlyLegacyAndAnchor,'stale file does not create target');
    await upload(exactPath);await readyFor('stage');
    eq(await anchorPhysical(a),sealed,'preview leaves seal exact');
    eq(await versions(a),onlyLegacyAndAnchor,'preview does not create target');
    await confirm();await readyFor('prepare');
    const reservation=await anchorPhysical(a),reserved=JSON.parse(reservation.raw);
    eq(reserved.state,'reserved','one durable reservation created');
    const staged=await exactPhysical(a);
    const stagedLogical=await decodeTarget(a);
    eq(stagedLogical.status,'ready','staged target exists');
    eq(stagedLogical.snapshot,{revision:reserved.targetGeneration+':0',entries:paid.entries},'all staged logical rows exact');
    eq(await liveMarker(a),binding.retirement,'no implicit marker switch');
    await removeDB(a,DB);
    eq(await versions(a),onlyLegacyAndAnchor,'synthetic target loss after reservation');
    await navigate();await waitFor(async()=>await phase()==='idle','reopen interrupted recovery');
    await upload(exactPath);await readyFor('resume');await confirm();await readyFor('prepare');
    eq(await anchorPhysical(a),reservation,'resume keeps exact original reservation');
    eq(await exactPhysical(a),staged,'resume creates same exact staged physical target');
    await confirm();await readyFor('finalize');
    const physical=await exactPhysical(a),logical=await decodeTarget(a);
    eq(logical.status,'ready','prepared target exists');
    eq(logical.snapshot.revision,reserved.targetGeneration+':1','metadata preparation once');
    eq(logical.snapshot.entries.filter(x=>x.key!==apiKey()),paid.entries.filter(x=>x.key!==apiKey()),'all paid/parked/backup rows preserved');
    function apiKey(){return 'bodyforge:experimental-profile:legacy-cutover:v1'}
    eq(await anchorPhysical(a),reservation,'preparation does not consume reservation');
    eq(await liveMarker(a),binding.retirement,'preparation does not move marker');
    await setMarker(a,'SYNTHETIC UNKNOWN MARKER');
    await waitFor(async()=>!await has(action)&&await has('[data-entry-route="blocked"]'),'cross-tab marker drift invalidates action');
    eq(await anchorPhysical(a),reservation,'cross-tab drift leaves reservation');
    eq(await exactPhysical(a),physical,'cross-tab drift leaves target');
    await setMarker(a,binding.retirement);
    await navigate();await waitFor(async()=>await phase()==='idle','reopen exact state');
    await upload(exactPath);await readyFor('finalize');
    // Force the actual anchor CAS to abort after the marker was committed.
    await b.js('(()=>{const put=IDBObjectStore.prototype.put;window.qaUiFinalizationAborts=0;IDBObjectStore.prototype.put=function(...args){if(this.transaction.db.name==='+q(ANCHOR)+'&&this.transaction.mode==="readwrite"&&typeof args[0]==="string"&&JSON.parse(args[0]).state==="finalized"){const r=Reflect.apply(put,this,args);window.qaUiFinalizationAborts++;this.transaction.abort();return r}return Reflect.apply(put,this,args)};return true})()');
    await confirm();await waitFor(async()=>await phase()==='blocked','unknown finalization outcome refuses success');
    eq(await b.js('qaUiFinalizationAborts'),1,'actual anchor transaction aborted');
    const next=await liveMarker(a);
    check(next!==binding.retirement,'marker advanced before forced anchor abort');
    eq(JSON.parse(next).recoveryReservationId,reserved.reservationId,'new marker binds exact reserved generation');
    eq(await anchorPhysical(a),reservation,'partial finalization leaves reservation');
    eq(await exactPhysical(a),physical,'partial finalization leaves prepared target');
    eq(await has('.app-shell'),false,'partial finalization cannot play');
    await navigate();await waitFor(async()=>await phase()==='idle','new marker plus old reservation offers exact resume');
    await upload(stalePath);await waitFor(async()=>await phase()==='blocked','stale old generation file refused after marker change');
    await upload(exactPath);await readyFor('finalize');await confirm();
    await waitFor(async()=>await phase()==='finalized','explicit finalization resume readback');
    const finalized=await anchorPhysical(a),receipt=JSON.parse(finalized.raw);
    eq(receipt.state,'finalized','durable finalization state');
    eq(receipt.reservation,reservation.raw,'exact consumed reservation');
    eq(receipt.retirement,next,'exact new marker');
    eq(await exactPhysical(a),physical,'finalization leaves wallet bytes exact');
    eq(await legacyBytes(a),legacy,'old legacy core unchanged across UI recovery');
    eq(await has('.app-shell'),false,'separate admission required');
    await click('[data-action="reopen-finalized-recovery"]');
    await waitFor(async()=>await has('[data-finalized-recovery-state="idle"]'),'handoff to separate activation screen');
    eq(await has('.app-shell'),false,'finalized profile still not active');
    await removeDB(a,ANCHOR);
    await navigate();await waitFor(async()=>await has('[data-entry-route="blocked"]')&&!await has('.app-shell'),'lost anchor blocks entry');
    eq(await has('[data-pending-recovery-state]'),false,'no pending recovery with absent anchor');
    eq(await has('[data-finalized-recovery-state]'),false,'no activation with absent anchor');
    eq((await versions(a)).some(x=>x.name===ANCHOR),false,'missing anchor not recreated');
    eq(await exactPhysical(a),physical,'missing anchor never overwrites target');
    eq(await legacyBytes(a),legacy,'legacy bytes retained');
    check(await locksEmpty(a),'profile lock released');
    eq(await a.js('unexpected'),0,'no forbidden fixture access');
    console.log('BF102_PENDING_RECOVERY_UI_PASS',JSON.stringify({assertions,uiAssertions:assertions-pendingStart,
      compiledRoute:true,readOnlyPreview:true,oneUsePreview:true,liveAuthority:true,actualFileInputs:true,
      explicitSteps:true,exactResume:true,partialFinalizationResume:true,markerDriftBlocked:true,
      anchorLossNoCreate:true,gameplayDenied:true,syntheticOnly:true}));
  }else{
  const stage=await recoveryStage(a,file,binding);
  eq(stage.status,'staged','durable reservation and target birth');
  const reservation=await anchorPhysical(a),reserved=JSON.parse(reservation.raw);
  const staged=await exactPhysical(b);
  blockedAs(await finalization(a,file,binding),'target-not-prepared','staged target cannot finalize');
  eq(await exactPhysical(b),staged,'staged target unchanged');
  eq(await liveMarker(b),binding.retirement,'staged refusal leaves old marker');
  const prepared=await prepare(a,file,binding);
  eq(prepared.status,'prepared','actual target binding prepared');
  const next=prepared.nextRetirement,nextBinding={origin:binding.origin,retirement:next};
  const physical=await exactPhysical(b),logical=await decodeTarget(b);
  eq(logical.status,'ready','prepared logical snapshot exists');
  eq(logical.snapshot.revision,reserved.targetGeneration+':1','reserved target revision');
  eq(logical.snapshot.entries.filter(x=>x.key!=='bodyforge:experimental-profile:legacy-cutover:v1'),
    paid.entries.filter(x=>x.key!=='bodyforge:experimental-profile:legacy-cutover:v1'),'all paid/parked/backup rows exact');
  blockedAs(await finalization(a,file,binding,'cancel'),'cancelled','explicit finalization cancellation');
  eq((await finalization(a,originalFile,binding)).status,'blocked','stale file cannot finalize');
  await setMarker(a,'SYNTHETIC UNKNOWN MARKER');
  blockedAs(await finalization(b,file,binding),'retirement','foreign marker refused');
  eq(await liveMarker(a),'SYNTHETIC UNKNOWN MARKER','foreign marker preserved');
  await setMarker(a,binding.retirement);
  const originalPrimary=legacy.find(x=>x.key===KEY).raw;
  await a.js('localStorage.setItem(api.STORAGE_KEY,'+q(originalPrimary+' ')+');true');
  blockedAs(await finalization(b,file,binding),'authority','legacy core byte drift refused');
  eq(await liveMarker(a),binding.retirement,'legacy drift leaves old marker');
  eq(await b.js('localStorage.getItem(api.STORAGE_KEY)'),originalPrimary+' ','legacy drift bytes preserved');
  await a.js('localStorage.setItem(api.STORAGE_KEY,'+q(originalPrimary)+');true');
  await a.js('(()=>{window.qaOriginalRegistrations=navigator.serviceWorker.getRegistrations;Object.defineProperty(navigator.serviceWorker,"getRegistrations",{configurable:true,value:async()=>[{}]});return true})()');
  blockedAs(await finalization(a,file,binding),'authority','unexpected worker inventory refused');
  await a.js('Object.defineProperty(navigator.serviceWorker,"getRegistrations",{configurable:true,value:qaOriginalRegistrations});true');
  eq(await anchorPhysical(b),reservation,'invalid preconditions preserve exact reservation');
  eq(await exactPhysical(b),physical,'invalid preconditions preserve prepared target');
  eq(await liveMarker(b),binding.retirement,'invalid preconditions never move marker');

  // Refuse an unavailable marker write before touching the anchor.
  await a.js('(()=>{window.qaOriginalSet=Storage.prototype.setItem;window.markerFaults=0;Storage.prototype.setItem=function(key,value){if(key===api.PROFILE_REPLACEMENT_MARKER_KEY&&value==='+q(next)+'){markerFaults++;throw Error("synthetic marker write failure")}return Reflect.apply(qaOriginalSet,this,[key,value])};return true})()');
  eq((await finalization(a,file,binding)).status,'blocked','marker write failure not acknowledged');
  eq(await a.js('markerFaults'),1,'actual marker write attempted once');
  await a.js('Storage.prototype.setItem=qaOriginalSet;true');
  eq(await liveMarker(b),binding.retirement,'failed marker write leaves old marker');
  eq(await anchorPhysical(b),reservation,'failed marker write does not consume reservation');
  // Force actual anchor transaction abort AFTER the marker has moved.
  await a.js('(()=>{window.qaOriginalPut=IDBObjectStore.prototype.put;window.finalizeAborts=0;IDBObjectStore.prototype.put=function(...args){if(this.transaction.db.name===api.RECOVERY_ANCHOR_DATABASE&&this.transaction.mode==="readwrite"&&JSON.parse(args[0]).state==="finalized"){const r=Reflect.apply(qaOriginalPut,this,args);finalizeAborts++;this.transaction.abort();return r}return Reflect.apply(qaOriginalPut,this,args)};return true})()');
  blockedAs(await finalization(a,file,binding),'finalization-unconfirmed','anchor abort not acknowledged');
  eq(await a.js('finalizeAborts'),1,'actual finalization transaction aborted');
  await a.js('IDBObjectStore.prototype.put=qaOriginalPut;true');
  eq(await liveMarker(b),next,'new marker persists after anchor abort; no blind rollback');
  eq(await anchorPhysical(b),reservation,'reservation exact after finalization abort');
  eq(await exactPhysical(b),physical,'finalization abort did not touch wallet');
  await setProtected(b,nextBinding);await controllerSetup(b);await reload(b);
  await blockedUI(b,'new marker with reserved anchor cannot admit gameplay');
  await noMutation(b,logical.snapshot.revision,'new marker with reservation cannot write');

  const resumed=await Promise.all([finalization(a,file,binding,'resume'),finalization(b,file,binding,'resume')]);
  eq(resumed.map(x=>x.status).sort(),['already-finalized','finalized'],'one anchor CAS, one exact resume');
  for(const x of resumed){
    eq(x.revision,logical.snapshot.revision,'receipt exact target revision');
    eq(x.reservationId,reserved.reservationId,'receipt same reservation');
    eq(x.nextRetirement,next,'receipt new live retirement');
  }
  const finalized=await anchorPhysical(b),receipt=JSON.parse(finalized.raw);
  eq(receipt.state,'finalized','durable finalization receipt');
  eq(receipt.reservation,reservation.raw,'exact consumed reservation retained');
  eq(receipt.retirement,next,'new generation retirement in receipt');
  eq(receipt.revision,logical.snapshot.revision,'receipt exact revision');
  const computed=await a.js('(async()=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode('+q(JSON.stringify(logical.snapshot))+'))),x=>x.toString(16).padStart(2,"0")).join(""))()');
  eq(receipt.targetSha256,computed,'receipt binds exact logical snapshot digest');
  eq(await exactPhysical(b),physical,'finalization changes no wallet bytes');
  eq(await legacyBytes(b),legacy,'only retirement marker changed in actual legacy storage');
  eq(await liveMarker(a),next,'new live marker exact');
  eq((await finalization(a,file,binding,'resume')).status,'already-finalized','idempotent finalization readback');
  eq(await anchorPhysical(b),finalized,'retry preserves exact receipt');
  eq(await exactPhysical(b),physical,'retry preserves exact target');
  denied(await oldRead(a),'historical version-one wallet remains fenced');
  denied(await read(a),'old binding cannot inspect new generation');
  eq(await snapshot(b),logical.snapshot,'new binding permits read-only inspection');
  await reload(b);await blockedUI(b,'finalized receipt alone grants no gameplay');
  await noMutation(b,logical.snapshot.revision,'finalized receipt alone grants no write');
  const newExport=await exportProtected(b,logical.snapshot,nextBinding);
  eq(newExport.status,'ready','diagnostic checkpoint export remains possible');

  // Admission evidence must describe the actual finalized generation, the
  // original consumed file and an exact new-lineage export. No seal is issued.
  const admissionStart=assertions;
  const admission=(t,oldJson=file,newJson=newExport.json,b=nextBinding)=>t.js(
    'api.inspectFinalizedRecoveryAdmission(indexedDB,'+q(oldJson)+','+q(newJson)+','+q(b)+')');
  const expectedAdmission={status:'matched',revision:logical.snapshot.revision,
    reservationId:reserved.reservationId,binding:nextBinding,finalizedRaw:finalized.raw,
    checkpointSha256:newExport.summary.sha256};
  await a.js('(()=>{window.qaAdmissionPuts=0;window.qaAdmissionSet=0;window.qaOriginalPut=IDBObjectStore.prototype.put;window.qaOriginalSet=Storage.prototype.setItem;IDBObjectStore.prototype.put=function(...args){qaAdmissionPuts++;throw Error("unexpected admission write")};Storage.prototype.setItem=function(...args){qaAdmissionSet++;throw Error("unexpected admission marker write")};return true})()');
  eq(await admission(a),expectedAdmission,'actual live admission evidence matches both files');
  eq(await a.js('[qaAdmissionPuts,qaAdmissionSet]'),[0,0],'admission does not write wallet anchor or marker');
  await a.js('IDBObjectStore.prototype.put=qaOriginalPut;Storage.prototype.setItem=qaOriginalSet;true');
  eq(await Promise.all([admission(a),admission(b)]),[expectedAdmission,expectedAdmission],'concurrent observations are read only and exact');
  blockedAs(await admission(a,file,file),'current-binding','old file not a current generation checkpoint');
  blockedAs(await admission(a,originalFile),'finalization-conflict','earlier original file refused');
  eq((await admission(a,file,newExport.json+' ')).status,'blocked','modified current file refused');
  blockedAs(await admission(a,file,newExport.json,binding),'authority','old binding cannot pass live marker check');
  blockedAs(await a.js('(async()=>{const c=new AbortController();c.abort();return api.inspectFinalizedRecoveryAdmission(indexedDB,'+q(file)+','+q(newExport.json)+','+q(nextBinding)+',c.signal)})()'),'cancelled','pre-cancelled admission');
  await setMarker(a,binding.retirement);
  blockedAs(await admission(b),'authority','regressed live marker refuses admission');
  eq(await liveMarker(b),binding.retirement,'admission does not repair regressed marker');
  await setMarker(a,next);
  await a.js('localStorage.setItem(api.STORAGE_KEY,'+q(originalPrimary+' ')+');true');
  blockedAs(await admission(b),'authority','legacy core drift refuses admission');
  eq(await b.js('localStorage.getItem(api.STORAGE_KEY)'),originalPrimary+' ','admission preserves unknown legacy bytes');
  await a.js('localStorage.setItem(api.STORAGE_KEY,'+q(originalPrimary)+');true');
  await a.js('(()=>{window.qaOriginalRegistrations=navigator.serviceWorker.getRegistrations;Object.defineProperty(navigator.serviceWorker,"getRegistrations",{configurable:true,value:async()=>[{}]});return true})()');
  blockedAs(await admission(a),'authority','unexpected worker inventory refuses admission');
  await a.js('Object.defineProperty(navigator.serviceWorker,"getRegistrations",{configurable:true,value:qaOriginalRegistrations});true');
  eq(await admission(b),expectedAdmission,'restored exact observations match again');
  eq(await anchorPhysical(b),finalized,'admission retains terminal finalized receipt');
  eq(await exactPhysical(b),physical,'admission preserves all paid and parked rows');
  eq(await legacyBytes(b),legacy,'admission preserves legacy core');
  await reload(b);await blockedUI(b,'matched admission evidence grants no gameplay');
  await noMutation(b,logical.snapshot.revision,'matched admission evidence grants no write');
  check(await locksEmpty(b),'no nested lock remains after admission checks');
  const admissionChecks=assertions-admissionStart;

  eq((await seal(b,newExport.json)).status,'blocked','finalized receipt is not a new seal');
  eq(await anchorPhysical(b),finalized,'refused seal preserves finalization receipt');
  await setMarker(a,binding.retirement);
  blockedAs(await finalization(b,file,binding,'resume'),'retirement','post-finalization marker regression not repaired automatically');
  eq(await liveMarker(b),binding.retirement,'regressed marker preserved for explicit review');
  await setMarker(a,next);
  check(await locksEmpty(b),'no nested profile lock remains');
  if(uiMode){
    const uiStart=assertions;
    const downloads=path.join(profile,'bf-ui-downloads');fs.mkdirSync(downloads);
    const oldPath=path.join(downloads,'original.json'),stalePath=path.join(downloads,'stale.json');
    fs.writeFileSync(oldPath,file,{flag:'wx'});fs.writeFileSync(stalePath,originalFile,{flag:'wx'});
    const waitFor=async(fn,label)=>{
      for(let i=0;i<240;i++){try{if(await fn()){assertions++;return}}catch{/* page may be navigating */}await wait(100)}
      throw Error('UI timeout: '+label);
    };
    const phase=()=>b.js('document.querySelector("[data-finalized-recovery-state]")?.dataset.finalizedRecoveryState');
    const has=(selector)=>b.js('!!document.querySelector('+q(selector)+')');
    const click=(selector)=>b.js('(()=>{const e=document.querySelector('+q(selector)+');if(!e||e.disabled)throw Error("Unavailable control");e.click();return true})()');
    async function upload(selector,filePath){
      const {root}=await b.cdp('DOM.getDocument',{depth:1});
      const {nodeId}=await b.cdp('DOM.querySelector',{nodeId:root.nodeId,selector});
      check(nodeId>0,'actual file input '+selector);
      await b.cdp('DOM.setFileInputFiles',{nodeId,files:[filePath]});
    }
    await b.cdp('Page.setDownloadBehavior',{behavior:'allow',downloadPath:downloads});
    await b.cdp('Page.navigate',{url:origin+'/'});
    await waitFor(async()=>await phase()==='idle','compiled finalized recovery form');
    eq(await has('.app-shell'),false,'no gameplay before activation');
    eq(await has('[data-action="activate-finalized-recovery"]'),false,'no activation before files');
    await upload('#finalized-original',stalePath);
    await waitFor(async()=>await phase()==='blocked','stale original refused');
    eq(await anchorPhysical(a),finalized,'stale original does not consume anchor');
    eq(await exactPhysical(a),physical,'stale original does not change wallet');
    await upload('#finalized-original',oldPath);
    await waitFor(async()=>await phase()==='prepared','current copy prepared from actual target');
    eq(await anchorPhysical(a),finalized,'preparation is read only');
    eq(await exactPhysical(a),physical,'preparation preserves wallet');
    eq(await has('[data-action="activate-finalized-recovery"]'),false,'prepared bytes are not authority');
    await click('[data-action="download-finalized-checkpoint"]');
    let freshPath;
    await waitFor(()=>{const files=fs.readdirSync(downloads).filter(x=>x.startsWith('bodyforge-v3-recovery-checkpoint-recovered-')&&x.endsWith('.json'));if(files.length!==1)return false;freshPath=path.join(downloads,files[0]);return fs.statSync(freshPath).size>0},'actual local download');
    const freshFile=fs.readFileSync(freshPath,'utf8');
    const currentInspection=await a.js('api.inspectCutoverRecovery('+q(freshFile)+','+q(nextBinding)+')');
    eq(currentInspection.status,'inspected','downloaded bytes independently verified');
    eq(currentInspection.snapshot,logical.snapshot,'download exact recovered wallet and history');
    await upload('#finalized-current',oldPath);
    await waitFor(async()=>await phase()==='blocked','wrong current file refused');
    eq(await has('[data-action="activate-finalized-recovery"]'),false,'different file cannot activate');
    eq(await anchorPhysical(a),finalized,'wrong current file preserves anchor');
    await upload('#finalized-current',freshPath);
    await waitFor(async()=>await phase()==='verified','reopened exact file verified');
    eq(await b.js('document.querySelector("[data-action=activate-finalized-recovery]").disabled'),true,'explicit confirmation required');
    eq(await anchorPhysical(a),finalized,'verified preview remains read only');
    await click('[data-finalized-recovery-state] input[type="checkbox"]');
    await waitFor(async()=>await b.js('!document.querySelector("[data-action=activate-finalized-recovery]").disabled'),'activation confirmation enabled');
    await click('[data-action="activate-finalized-recovery"]');
    await waitFor(async()=>await phase()==='activated','strict anchor activation readback');
    const activatedAnchor=await anchorPhysical(a),activatedValue=JSON.parse(activatedAnchor.raw);
    eq(activatedValue.state,'sealed','actual UI activation seals anchor');
    eq(activatedValue.checkpointSha256,currentInspection.summary.sha256,'seal binds the downloaded file');
    eq(await exactPhysical(a),physical,'UI activation preserves wallet bytes');
    eq(await legacyBytes(a),legacy,'UI activation preserves legacy core');
    eq(await has('.app-shell'),false,'explicit reopen required');
    await click('[data-action="reopen-recovered-profile"]');
    await waitFor(async()=>await has('[data-entry-route="v3-protected"] .app-shell'),'compiled protected game opened');
    eq(await liveMarker(a),next,'opening does not move marker');
    const activeRead=await a.js('(async()=>{const store=api.createProtectedCutoverStore(indexedDB,'+q(nextBinding)+');return api.profileGameplayPort(store).read()})()');
    eq(activeRead.status,'ready','gameplay authority independently ready');
    eq(activeRead.snapshot.entries.find(x=>x.key===KEY).raw,logical.snapshot.entries.find(x=>x.key===KEY).raw,'paid profile remains exact on opening');
    await click('button[aria-label="Настройки и FAQ"]');
    await waitFor(async()=>await has('[data-action="inspect-v3-recovery"]'),'protected settings checkpoint UI');
    await upload('[data-action="inspect-v3-recovery"]',freshPath);
    await waitFor(async()=>await has('[data-action="seal-v3-recovery"]'),'current file eligible for explicit seal');
    eq(await b.js('document.querySelector("[data-action=seal-v3-recovery]").disabled'),true,'seal confirmation required');
    await click('[data-cutover-recovery-state] input[type="checkbox"]');
    await waitFor(async()=>await b.js('!document.querySelector("[data-action=seal-v3-recovery]").disabled'),'seal confirmation enabled');
    await click('[data-action="seal-v3-recovery"]');
    await waitFor(async()=>await b.js('document.querySelector("[data-cutover-recovery-state]")?.dataset.cutoverRecoveryState==="sealed"'),'idempotent seal readback');
    eq(await anchorPhysical(a),activatedAnchor,'same file reseal preserves exact anchor');
    await setMarker(a,binding.retirement);
    await waitFor(async()=>!await has('.app-shell')&&await has('[data-entry-route="blocked"]'),'cross-tab marker drift closes protected UI');
    eq(await liveMarker(a),binding.retirement,'UI never repairs drift automatically');
    await setMarker(a,next);
    await b.cdp('Page.navigate',{url:origin+'/'});
    await waitFor(async()=>await has('[data-entry-route="v3-protected"] .app-shell'),'explicit reopen after exact marker restored');
    await removeDB(a,ANCHOR);
    await b.cdp('Page.navigate',{url:origin+'/'});
    await waitFor(async()=>await has('[data-entry-route="blocked"]')&&!await has('.app-shell'),'anchor loss fails closed');
    eq(await has('[data-action="activate-finalized-recovery"]'),false,'no recovery permit after anchor loss');
    eq((await versions(a)).some(x=>x.name===ANCHOR),false,'missing anchor not recreated');
    eq(await legacyBytes(a),legacy,'legacy core unchanged by compiled UI');
    eq(await a.js('unexpected'),0,'no forbidden fixture access');
    console.log('BF102_RECOVERED_UI_PASS',JSON.stringify({assertions,uiAssertions:assertions-uiStart,
      compiledRoute:true,actualFileInputs:true,actualDownload:true,confirmationRequired:true,
      exactActivation:true,sealReadback:true,markerDriftBlocked:true,anchorLossNoCreate:true,syntheticOnly:true}));
  }else if(activationMode){

    const activationStart=assertions;
    const activate=(t,oldJson=file,newJson=newExport.json,final=finalized.raw,b=nextBinding,choice='activate')=>
      t.js('api.activateFinalizedRecovery(indexedDB,'+q(oldJson)+','+q(newJson)+','+q(final)+','+q(b)+','+q(choice)+')');
    eq(JSON.parse(next).recoveryReservationId,reserved.reservationId,'retirement independently tags the restored generation');
    blockedAs(await activate(a,file,newExport.json,finalized.raw,nextBinding,'cancel'),'cancelled','explicit activation cancellation');
    blockedAs(await activate(a,file,file),'current-binding','old file cannot activate new generation');
    eq((await activate(a,originalFile)).status,'blocked','stale original cannot activate');
    eq((await activate(a,file,newExport.json,finalized.raw+' ')).status,'blocked','noncanonical receipt cannot activate');
    await setMarker(a,binding.retirement);
    blockedAs(await activate(b),'authority','regressed marker refuses activation');
    await setMarker(a,next);
    await a.js('localStorage.setItem(api.STORAGE_KEY,'+q(originalPrimary+' ')+');true');
    blockedAs(await activate(b),'authority','legacy drift refuses activation');
    await a.js('localStorage.setItem(api.STORAGE_KEY,'+q(originalPrimary)+');true');
    await a.js('(()=>{window.qaOriginalRegistrations=navigator.serviceWorker.getRegistrations;Object.defineProperty(navigator.serviceWorker,"getRegistrations",{configurable:true,value:async()=>[{}]});return true})()');
    blockedAs(await activate(a),'authority','worker inventory refuses activation');
    await a.js('Object.defineProperty(navigator.serviceWorker,"getRegistrations",{configurable:true,value:qaOriginalRegistrations});true');
    eq(await anchorPhysical(b),finalized,'failed requests preserve exact finalized receipt');
    eq(await exactPhysical(b),physical,'failed requests preserve exact target');
    await a.js('(()=>{window.qaOriginalPut=IDBObjectStore.prototype.put;window.activationAborts=0;IDBObjectStore.prototype.put=function(...args){if(this.transaction.db.name===api.RECOVERY_ANCHOR_DATABASE&&this.transaction.mode==="readwrite"&&JSON.parse(args[0]).state==="sealed"&&JSON.parse(args[0]).activationSha256){const r=Reflect.apply(qaOriginalPut,this,args);activationAborts++;this.transaction.abort();return r}return Reflect.apply(qaOriginalPut,this,args)};return true})()');
    blockedAs(await activate(a),'activation-unconfirmed','actual activation anchor transaction abort is not acknowledged');
    eq(await a.js('activationAborts'),1,'one actual aborted activation transaction');
    await a.js('IDBObjectStore.prototype.put=qaOriginalPut;true');
    eq(await anchorPhysical(b),finalized,'aborted activation preserves finalized receipt');
    eq(await exactPhysical(b),physical,'aborted activation preserves wallet');
    await reload(b);await blockedUI(b,'aborted activation does not admit gameplay');
    const activated=await Promise.all([activate(a),activate(b)]);
    eq(activated.map(r=>r.status).sort(),['activated','already-activated'],'one strict activation and one exact retry');
    const liveAnchor=await anchorPhysical(b),live=JSON.parse(liveAnchor.raw);
    eq(live.state,'sealed','admitted anchor is sealed');
    const receiptHash=await a.js('(async()=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode('+q(finalized.raw)+'))),x=>x.toString(16).padStart(2,"0")).join(""))()');
    eq(live.activationSha256,receiptHash,'new seal binds consumed finalization receipt');
    eq(live.checkpointSha256,newExport.summary.sha256,'new seal binds exact current checkpoint');
    eq(live.revision,logical.snapshot.revision,'activation revision exact');
    for(const result of activated){
      eq(result.activationSha256,receiptHash,'activation receipt digest exact');
      eq(result.reservationId,reserved.reservationId,'activation reservation exact');
    }
    eq(await exactPhysical(b),physical,'activation does not alter wallet');
    eq(await legacyBytes(b),legacy,'activation does not alter legacy core');
    eq(await liveMarker(a),next,'activation does not write retirement marker');
    await setProtected(a,nextBinding);await controllerSetup(a);
    await Promise.all([reload(a),reload(b)]);
    eq((await ui(a)).status,'ready','new controller admitted after explicit activation');
    eq((await ui(b)).status,'ready','independent controller admitted after activation');
    eq([(await ui(b)).profile.xp,(await ui(b)).profile.coins,(await ui(b)).profile.workouts.length],[120,135,1],'recovered paid balance exact');
    await setMarker(a,binding.retirement);
    await reload(b);await blockedUI(b,'live retirement drift withdraws gameplay admission');
    await noMutation(b,logical.snapshot.revision,'retirement drift blocks protected writes');
    eq((await seal(b,newExport.json)).status,'blocked','retirement drift blocks seal');
    eq(await anchorPhysical(b),liveAnchor,'retirement drift leaves seal unchanged');
    await setMarker(a,next);
    await a.js('localStorage.setItem(api.STORAGE_KEY,'+q(originalPrimary+' ')+');true');
    await reload(b);await blockedUI(b,'legacy byte drift withdraws gameplay admission');
    await noMutation(b,logical.snapshot.revision,'legacy drift blocks protected writes');
    await a.js('localStorage.setItem(api.STORAGE_KEY,'+q(originalPrimary)+');true');
    await a.js('(()=>{window.qaOriginalRegistrations=navigator.serviceWorker.getRegistrations;Object.defineProperty(navigator.serviceWorker,"getRegistrations",{configurable:true,value:async()=>[{}]});return true})()');
    await reload(a);await blockedUI(a,'worker inventory drift withdraws admission');
    await noMutation(a,logical.snapshot.revision,'worker inventory drift blocks writes');
    await a.js('Object.defineProperty(navigator.serviceWorker,"getRegistrations",{configurable:true,value:qaOriginalRegistrations});true');
    eq(await anchorPhysical(b),liveAnchor,'all pre-write drift checks preserve seal');
    const late=await a.js('(async()=>{window.qaLateCalls=0;return qaProtected.transact('+q(logical.snapshot.revision)+',d=>{qaLateCalls++;const p=JSON.parse(d.getItem(api.STORAGE_KEY));d.setItem(api.STORAGE_KEY,JSON.stringify({...p,coins:p.coins+1}));localStorage.setItem(api.PROFILE_REPLACEMENT_MARKER_KEY,'+q(binding.retirement)+');return {commit:true,value:null}})})()');
    denied(late,'marker changed after speculative draft prevents physical commit');
    eq(await a.js('qaLateCalls'),1,'late fault entered exactly one speculative callback');
    eq(await exactPhysical(b),physical,'late drift did not change wallet bytes');
    eq(JSON.parse((await anchorPhysical(b)).raw).state,'revoked','late drift preserves pre-write revocation');
    eq(await liveMarker(b),binding.retirement,'late drift marker is never repaired blindly');
    await setMarker(a,next);
    await reload(b);eq((await ui(b)).status,'ready','restored authority admits revoked generation');
    const session3=await begin(b);check(!!session3,'real recovered gameplay starts a workout');
    await uiCall(b,'completeWorkout',{...session3,durationMs:65000,finishedAt:'2026-11-25T10:15:00Z',repetitions:20});
    const paidAgain=await ui(b);
    eq([paidAgain.status,paidAgain.completionPhase,paidAgain.profile.xp,paidAgain.profile.coins,paidAgain.profile.workouts.length],
      ['ready','credited',240,170,2],'recovered generation earns one additional reward');
    const latest=await snapshot(b),oldPrivate=logical.snapshot.entries.filter(r=>r.key.startsWith(PARKED)||r.key.startsWith(EVIDENCE));
    for(const row of oldPrivate)eq(raw(latest,row.key),row.raw,'prior paid or parked evidence remains exact');
    eq((await activate(a)).status,'blocked','consumed activation cannot re-seal changed wallet');
    eq((await seal(b,newExport.json)).status,'blocked','older current-generation checkpoint cannot seal new revision');
    const newer=await exportProtected(b,latest,nextBinding);
    eq(newer.status,'ready','current paid and parked checkpoint can be exported');
    eq((await seal(b,newer.json)).status,'verified','fresh checkpoint can seal recovered generation');
    const latestAnchor=await anchorPhysical(b);
    eq(JSON.parse(latestAnchor.raw).activationSha256,receiptHash,'resealing preserves lineage digest');
    await removeDB(a,DB);
    eq((await recoveryStage(b,newExport.json,nextBinding,'stage')).status,'blocked','older recovered checkpoint cannot recreate latest wallet');
    await setMarker(a,binding.retirement);
    blockedAs(await recoveryStage(b,newer.json,nextBinding,'stage'),'authority','retirement drift blocks a second recovery');
    eq(await versions(b),onlyLegacyAndAnchor,'failed tagged restore creates no wallet');
    eq(await anchorPhysical(b),latestAnchor,'failed tagged restore preserves seal');
    await setMarker(a,next);
    const secondStage=await recoveryStage(b,newer.json,nextBinding,'stage');
    eq(secondStage.status,'staged','fresh recovered checkpoint can reserve a new generation');
    const secondReserved=await anchorPhysical(b),secondReservation=JSON.parse(secondReserved.raw);
    eq(secondReservation.activationSha256,receiptHash,'new reservation retains previous activation digest');
    const secondPrepared=await prepare(b,newer.json,nextBinding);
    eq(secondPrepared.status,'prepared','second recovery binding prepared');
    const secondBinding={origin:binding.origin,retirement:secondPrepared.nextRetirement};
    check(JSON.parse(secondBinding.retirement).recoveryReservationId===secondReservation.reservationId&&secondReservation.reservationId!==reserved.reservationId,'second recovery has a different reservation tag');
    const secondFinal=await finalization(b,newer.json,nextBinding);
    eq(secondFinal.status,'finalized','second recovery finalized');
    const secondReceipt=await anchorPhysical(b);
    await setProtected(b,secondBinding);await controllerSetup(b);
    const secondTarget=await snapshot(b),secondExport=await exportProtected(b,secondTarget,secondBinding);
    eq(secondExport.status,'ready','second exact current checkpoint exported');
    eq((await activate(b,newer.json,secondExport.json,secondReceipt.raw,secondBinding)).status,'activated','second recovered generation explicitly activated');
    await reload(b);eq((await ui(b)).status,'ready','second recovered generation admits gameplay');
    eq([(await ui(b)).profile.xp,(await ui(b)).profile.coins,(await ui(b)).profile.workouts.length],[240,170,2],'second recovery preserves all paid progress');
    const finalPhysical=await exactPhysical(b);
    await removeDB(a,ANCHOR);
    await reload(b);await blockedUI(b,'loss of anchor cannot convert recovered wallet into unprotected gameplay');
    await noMutation(b,secondTarget.revision,'anchor loss blocks writes');
    eq((await seal(b,secondExport.json)).status,'blocked','anchor loss cannot create a fresh ordinary seal');
    eq(await exactPhysical(b),finalPhysical,'anchor loss leaves surviving wallet bytes exact');
    eq((await versions(b)).some(x=>x.name===ANCHOR),false,'no anchor recreated');
    const oldRoute=await b.js('(async()=>{const {selectProfileEntry}=await import("/src/lib/profileEntryGate.ts");return selectProfileEntry({origin:location.origin,eligible:true,readMarker:()=>localStorage.getItem(api.PROFILE_REPLACEMENT_MARKER_KEY),listDatabases:()=>indexedDB.databases()})})()');
    eq(oldRoute,{route:'blocked',reason:'recovery-anchor'},'old production entry cannot select recovered wallet after anchor loss');
    eq((await activate(b,newer.json,secondExport.json,secondReceipt.raw,secondBinding)).status,'blocked','lost activation anchor cannot be reconstructed');
    await removeDB(a,DB);
    eq((await recoveryStage(b,secondExport.json,secondBinding,'stage')).status,'blocked','loss of both stores cannot recreate wallet');
    eq(await versions(b),[{name:LEGACY,version:1}],'no missing protected stores are recreated');
    eq(await legacyBytes(b),legacy,'legacy core stays exact across both recovery generations');
    check(await b.js('(async()=>{const {PROFILE_WRITE_LOCK}=await import("/src/lib/profileLock.ts"),{DURABLE_JOURNAL_WRITE_LOCK}=await import("/src/lib/durableJournalGate.ts");const r=await navigator.locks.query();return [...r.held,...r.pending].filter(x=>[PROFILE_WRITE_LOCK,DURABLE_JOURNAL_WRITE_LOCK].includes(x.name)).length===0})()'),'both cooperative locks released');
    eq(await a.js('unexpected'),0,'no forbidden access A');
    eq(await b.js('unexpected'),0,'no forbidden access B');
    console.log('BF102_RECOVERED_ACTIVATION_PASS',JSON.stringify({assertions,activationAssertions:assertions-activationStart,actualIndexedDB:true,actualWebLocks:true,
      activationAbort:true,oneActivation:true,liveAuthority:true,lateMarkerFence:true,oneReward:true,secondRecovery:true,anchorLossNoCreate:true,oldRouteBlocked:true,syntheticOnly:true,productionRouting:false}));

  }else{
  await removeDB(a,DB);
  blockedAs(await recoveryStage(b,file,binding,'resume'),'reservation-unconfirmed','consumed reservation cannot recreate target');
  blockedAs(await finalization(b,file,binding,'resume'),'target','finalization cannot recreate lost target');
  blockedAs(await admission(b),'authority','admission cannot recreate a lost finalized wallet');
  eq(await versions(b),onlyLegacyAndAnchor,'lost target remains absent');
  eq(await anchorPhysical(b),finalized,'surviving finalized receipt retained');
  eq(await liveMarker(b),next,'missing target does not restore old marker');
  eq(await legacyBytes(b),legacy,'legacy bytes retained after loss');
  eq(await a.js('unexpected'),0,'no forbidden access A');
  eq(await b.js('unexpected'),0,'no forbidden access B');
  console.log('BF102_FINALIZED_ADMISSION_EVIDENCE_PASS',JSON.stringify({assertions:admissionChecks+1,actualIndexedDB:true,actualWebLocks:true,readOnly:true,gameplayDenied:true,syntheticOnly:true}));
  console.log('BF102_RESERVED_FINALIZATION_PASS',JSON.stringify({assertions,actualIndexedDB:true,actualWebLocks:true,actualLocalStorage:true,
    paidHistoryExact:true,parkedEvidenceExact:true,coreDriftRefused:true,workerInventoryRefused:true,markerFault:true,
    finalizationAbort:true,oneFinalization:true,consumedReservationNoCreate:true,gameplayDenied:true,syntheticOnly:true}));
  }
  }
}catch(e){console.error(pendingMode?'BF102_PENDING_RECOVERY_UI_FAIL':uiMode?'BF102_RECOVERED_UI_FAIL':activationMode?'BF102_RECOVERED_ACTIVATION_FAIL':'BF102_RESERVED_FINALIZATION_FAIL',e.stack||String(e));process.exitCode=1}
finally{
  for(const ws of sockets)ws.close();
  try{await cleanupOwnedChrome(profile,prefix,chrome,browser)}catch(error){console.error('QA_OWNED_CLEANUP FAIL',String(error));process.exitCode ||=2}
}
