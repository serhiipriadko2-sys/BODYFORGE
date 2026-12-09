// Actual compiled same-origin cutover, disposable synthetic browser only.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {requirePreviewOrigin,waitForOwnedBrowser,newOwnedPage,cleanupOwnedChrome} from './owned-chrome.mjs';
import {buildLegacyCutover,serveTransactionalPilot} from './transactional-pilot-build.mjs';
import {serveOfflineCutover} from './cutover-offline-fixture.mjs';
import {loadCutoverRollbackBaseline} from './cutover-rollback-baseline.mjs';

const origin=process.env.BODYFORGE_QA_ORIGIN;
const crossRoot=process.env.BODYFORGE_QA_CUTOVER_BASELINE_ROOT;
const baseline=crossRoot===undefined?null:loadCutoverRollbackBaseline(crossRoot);
const currentProof=await requirePreviewOrigin(origin,process.env.BODYFORGE_QA_EXPECT_ENTRY_SHA256);
if(baseline){
 const expected=process.env.BODYFORGE_QA_EXPECT_INDEX_SHA256;
 assert.ok(/^[a-f0-9]{64}$/.test(expected??''),'Cross-version QA needs exact current index hash');
 const res=await fetch(origin+'/',{redirect:'error',signal:AbortSignal.timeout(10000)});
 assert.equal(res.status,200);assert.equal(createHash('sha256').update(Buffer.from(await res.arrayBuffer())).digest('hex'),expected);
 assert.notEqual(currentProof.sha256,baseline.sha256);assert.notEqual(expected,baseline.indexSha256);
 currentProof.indexSha256=expected;
}
const crossStages=[];
const artifact=await buildLegacyCutover();
console.log('CUTOVER_ARTIFACT',JSON.stringify({directory:artifact.directory,files:artifact.files.length,bytes:artifact.bytes,sha256:artifact.sha256,entry:artifact.entry}));
const sha=text=>createHash('sha256').update(text).digest('hex');
const prefix='bf-compiled-cutover-',profile=fs.mkdtempSync(path.join(os.tmpdir(),prefix));
const chrome=spawn(process.env.CHROME_PATH||'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',[
  '--headless=new','--disable-webgl','--disable-background-networking','--disable-component-update','--no-proxy-server',
  '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1','--no-first-run','--no-default-browser-check',
  '--remote-allow-origins=*','--remote-debugging-address=127.0.0.1','--remote-debugging-port=0','--user-data-dir='+profile,'about:blank'
],{stdio:'ignore'});
let browser,pilot,other,destination,recovery,offline,assertions=0;
const sockets=new Set(),tabs=[],q=JSON.stringify;
const eq=(a,b,label)=>{assert.deepEqual(a,b,label);assertions++};
const check=(a,label)=>{assert.ok(a,label);assertions++};
const wait=ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn,label){for(let i=0;i<240;i++){if(await fn())return;await wait(50)}throw Error('TIMEOUT '+label)}
const KEY='bodyforge:pilot:v1',BACKUP=KEY+':backup',EPOCH=KEY+':epoch',LEGACY_DB='bodyforge:durable-results:v1';
const LEGACY_REVISION_DB='bodyforge:legacy-profile-revision:v1';
const LEGACY_WITH_RECEIPT=[LEGACY_DB,LEGACY_REVISION_DB].sort();
const PILOT_DB='bodyforge:experimental-profile:v3:legacy-cutover';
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
    const id=++seq,timer=setTimeout(()=>{pending.delete(id);reject(Error('CDP timeout '+method))},20000);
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
  const tab={js,go,blank,cdp,listeners,errors:()=>errors};tabs.push(tab);return tab;
}
const click=async(t,selector)=>eq(await t.js('(()=>{const e=document.querySelector('+q(selector)+');if(!e||e.disabled)return false;e.click();return true})()'),true,'click '+selector);

const MARKER=KEY+':replace-pending:v1',CUTOVER='bodyforge:experimental-profile:legacy-cutover:v1';
const status=t=>t.js('document.querySelector("[data-cutover-state]")?.dataset.cutoverState');
const state=async(t,s)=>until(async()=>await status(t)===s,'cutover '+s);
const coins=t=>t.js('Number(document.querySelector(".currency-pill strong")?.textContent)');
const ready=(t,n)=>until(async()=>await status(t)==='active'&&await coins(t)===n&&!await t.js('!!document.querySelector("[data-storage-status]")'),'ready wallet '+n);
const inventory=t=>t.js('(async()=>(await indexedDB.databases()).map(x=>x.name).sort())()');
async function snapshot(t){
  return t.js('(async()=>{const name='+q(PILOT_DB)+',db=await new Promise((r,j)=>{const a=indexedDB.open(name,1);a.onupgradeneeded=()=>a.transaction.abort();a.onsuccess=()=>r(a.result);a.onerror=()=>j(a.error)});let read;try{read=await new Promise((r,j)=>{const tx=db.transaction(["revision","records"],"readonly"),head=tx.objectStore("revision").get("head"),rows=tx.objectStore("records").getAll();tx.oncomplete=()=>r({head:head.result,rows:rows.result});tx.onabort=()=>j(tx.error)})}finally{db.close()}const entries=[];for(const row of read.rows){let raw;if(row.raw.startsWith("r:"))raw=row.raw.slice(2);else{const end=row.raw.indexOf(":",2),bytes=Uint8Array.from(atob(row.raw.slice(end+1)),c=>c.charCodeAt(0)),expanded=await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"))).text();raw=JSON.parse(expanded);if(raw.length!==Number(row.raw.slice(2,end)))throw Error("decoded size")};entries.push({key:row.key,raw})}return {revision:read.head.generation+":"+read.head.sequence,entries}})()');
}
const raw=(s,key)=>s.entries.find(r=>r.key===key)?.raw;
const wallet=s=>JSON.parse(raw(s,KEY));
const metadata=s=>JSON.parse(raw(s,CUTOVER));
const dataRows=s=>s.entries.filter(r=>r.key!==CUTOVER);
async function legacyRead(t){
  return t.js('(async()=>{const db=await new Promise((r,j)=>{const a=indexedDB.open('+q(LEGACY_DB)+',1);a.onupgradeneeded=()=>a.transaction.abort();a.onsuccess=()=>r(a.result);a.onerror=()=>j(a.error)});try{const rows=await new Promise((r,j)=>{const tx=db.transaction("results","readonly"),get=tx.objectStore("results").getAll();tx.oncomplete=()=>r(get.result);tx.onabort=()=>j(tx.error)});return {primary:localStorage.getItem('+q(KEY)+'),backup:localStorage.getItem('+q(BACKUP)+'),epoch:localStorage.getItem('+q(EPOCH)+'),marker:localStorage.getItem('+q(MARKER)+'),rows}}finally{db.close()}})()');
}
async function legacyReceipt(t){
  return t.js('(async()=>{const name='+q(LEGACY_REVISION_DB)+';if(!(await indexedDB.databases()).some(x=>x.name===name))throw Error("missing legacy receipt store");const db=await new Promise((resolve,reject)=>{const a=indexedDB.open(name,1);a.onupgradeneeded=()=>a.transaction.abort();a.onerror=a.onblocked=reject;a.onsuccess=()=>resolve(a.result)});try{return await new Promise((resolve,reject)=>{const tx=db.transaction("revision","readonly"),get=tx.objectStore("revision").get("wallet");tx.oncomplete=()=>resolve(get.result);tx.onabort=tx.onerror=reject})}finally{db.close()}})()');
}
const expectedLegacyReceipt=sha(JSON.stringify({primary,backup,epoch}));
const verifyLegacyReceipt=async(t,label)=>eq(await legacyReceipt(t),expectedLegacyReceipt,label);
async function seed(t,server){
  await t.blank(server.origin);
  await t.js('(async()=>{localStorage.setItem('+q(KEY)+','+q(primary)+');localStorage.setItem('+q(BACKUP)+','+q(backup)+');localStorage.setItem('+q(EPOCH)+','+q(epoch)+');localStorage.setItem("bodyforge:appearance:v1",'+q(auxAppearance)+');const db=await new Promise((r,j)=>{const a=indexedDB.open('+q(LEGACY_DB)+',1);a.onupgradeneeded=()=>a.result.createObjectStore("results",{keyPath:"key"});a.onsuccess=()=>r(a.result);a.onerror=()=>j(a.error)});try{await new Promise((r,j)=>{const tx=db.transaction("results","readwrite",{durability:"strict"});tx.objectStore("results").put('+q({schemaVersion:1,...durable})+');tx.oncomplete=r;tx.onabort=()=>j(tx.error)})}finally{db.close()}return true})()');
  eq(await legacyRead(t),{primary,backup,epoch,marker:null,rows:[{schemaVersion:1,...durable}]},'exact original synthetic fixture');
  await t.go(server.url);await state(t,'prepare');
  eq(await inventory(t),[LEGACY_DB],'initial observation creates no target DB');
  eq(await t.js('!!document.querySelector(".app-shell")'),false,'no legacy gameplay mounted');
}
async function stage(t,legacyReceiptExpected=false){
  const expected=legacyReceiptExpected?LEGACY_WITH_RECEIPT:[LEGACY_DB];
  eq(await inventory(t),expected,'exact legacy inventory before stage');
  if(legacyReceiptExpected)await verifyLegacyReceipt(t,'receipt exact before stage');
  await click(t,'[data-action=request-stage]');
  await click(t,'[data-action=cancel-cutover]');
  eq(await inventory(t),expected,'cancel stage creates no DB');
  if(legacyReceiptExpected)await verifyLegacyReceipt(t,'cancel stage preserves receipt');
  await click(t,'[data-action=request-stage]');
  await click(t,'[data-action=confirm-stage]');
  await state(t,'staged');
  const staged=await snapshot(t),m=metadata(staged);
  eq(staged.revision.split(':')[1],'0','initial staged generation');
  eq(m.phase,'staged','durable staged marker');
  eq(raw(staged,KEY),primary,'stage exact primary');
  eq(raw(staged,BACKUP),backup,'stage exact backup');
  eq(raw(staged,EPOCH),epoch,'stage exact epoch');
  eq(JSON.parse(raw(staged,EVIDENCE+durable.key)),{schemaVersion:1,...durable},'stage exact settled evidence');
  eq(JSON.parse(raw(staged,AUX)).auxiliary.appearance,auxAppearance,'stage original auxiliary evidence');
  eq(await legacyRead(t),{primary,backup,epoch,marker:null,rows:[{schemaVersion:1,...durable}]},'stage zero legacy writes');
  eq(await t.js('!!document.querySelector(".app-shell")'),false,'staged target not playable');
  eq(await inventory(t),[...expected,PILOT_DB].sort(),'stage creates only the designated target');
  if(legacyReceiptExpected)await verifyLegacyReceipt(t,'stage preserves exact legacy receipt');
  return staged;
}
// Real browser download and independent file input, restricted to this owned QA profile.
async function downloadRecovery(t,label,expected){
  const directory=path.join(profile,'bf-recovery-'+label);
  fs.mkdirSync(directory);
  await t.cdp('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:directory});
  await click(t,'.mobile-nav button:nth-child(6)');
  await until(()=>t.js('document.querySelector("[data-action=prepare-v3-recovery]")?.disabled===false'),'V3 recovery export available');
  await click(t,'[data-action=prepare-v3-recovery]');
  await until(()=>t.js('document.querySelector("[data-action=download-v3-recovery]")?.disabled===false'),'V3 recovery export prepared');
  await click(t,'[data-action=download-v3-recovery]');
  await until(()=>{const names=fs.readdirSync(directory);return names.length===1&&/^bodyforge-v3-recovery-checkpoint-.*\.json$/.test(names[0])},'actual recovery file downloaded');
  const filename=path.join(directory,fs.readdirSync(directory)[0]);
  const json=fs.readFileSync(filename,'utf8'),file=JSON.parse(json),{sha256,...payload}=file;
  eq(file.exportFormat,'bodyforge-v3-recovery-checkpoint','versioned recovery file');
  eq(file.purpose,'inspection-only','no restoration authority in downloaded file');
  eq(sha(Buffer.from(JSON.stringify(payload),'utf8')),sha256,'independent file checksum');
  eq(file.snapshot,expected,'download contains exact latest observed snapshot including authority and history');
  eq(await snapshot(t),expected,'preparation and download do not mutate V3');
  return {filename,json,file};
}
async function inspectRecovery(t,filename,status){
  await until(()=>t.js('document.querySelector("[data-action=inspect-v3-recovery]")?.disabled===false'),'local recovery file input');
  const {root}=await t.cdp('DOM.getDocument',{depth:0});
  const {nodeId}=await t.cdp('DOM.querySelector',{nodeId:root.nodeId,selector:'[data-action=inspect-v3-recovery]'});
  check(nodeId>0,'actual file input node');
  await t.cdp('DOM.setFileInputFiles',{nodeId,files:[filename]});
  await until(()=>t.js('document.querySelector("[data-cutover-recovery-state]")?.dataset.cutoverRecoveryState==='+q(status)),'recovery inspection '+status);
}
const recoverySummary=t=>t.js('(()=>{const e=document.querySelector("[data-recovery-revision]");return e?{revision:e.dataset.recoveryRevision,freshness:e.dataset.recoveryFreshness,coins:Number(e.dataset.recoveryCoins),xp:Number(e.dataset.recoveryXp),workouts:Number(e.dataset.recoveryWorkouts),rows:Number(e.dataset.recoveryRows)}:null})()');
async function watchRecoveryWrites(t){
  await t.js('(()=>{window.qaRecoveryWrites=0;window.qaRecoveryDbOpens=0;for(const m of ["setItem","removeItem","clear"]){const old=Storage.prototype[m];Storage.prototype[m]=function(...args){qaRecoveryWrites++;return old.apply(this,args)}}for(const m of ["put","add","delete","clear"]){const old=IDBObjectStore.prototype[m];IDBObjectStore.prototype[m]=function(...args){qaRecoveryWrites++;return old.apply(this,args)}}for(const m of ["open","deleteDatabase"]){const old=IDBFactory.prototype[m];IDBFactory.prototype[m]=function(...args){qaRecoveryDbOpens++;return old.apply(this,args)}}return true})()');
}
async function activate(t){
  await click(t,'[data-action=request-activate]');
  await click(t,'[data-action=confirm-activate]');
}
async function serveMainAt(t,server,previewProof,expected,expectedCoins,reason){
  await t.cdp('Fetch.disable');t.listeners.delete('Fetch.requestPaused');
  if(baseline)await t.cdp('Network.setCacheDisabled',{cacheDisabled:true});
  // Fetch only the exact compiled ordinary preview at the same origin through
  // a per-tab document interception. No user browser, credentials or URLs.
  const served=new Set(),errors=[];
  await t.cdp('Fetch.enable',{patterns:[{urlPattern:server.origin+'/*',requestStage:'Request'}]});
  t.listeners.set('Fetch.requestPaused',({requestId,request})=>{
    void (async()=>{
      try{
        const u=new URL(request.url);
        if(u.origin!==server.origin||u.search||request.method!=='GET'||!(u.pathname==='/'||/^\/(?:assets|fonts|icons)\/[A-Za-z0-9_./-]+$/.test(u.pathname)||['/favicon.svg','/manifest.webmanifest','/third-party-notices.txt'].includes(u.pathname))||u.pathname.includes('..')){
          await t.cdp('Fetch.fulfillRequest',{requestId,responseCode:404,body:Buffer.from('Not found').toString('base64')});return;
        }
        let bytes,type;
        if(previewProof===baseline){
          const asset=baseline.readAsset(u.pathname);
          if(!asset)throw Error('baseline asset unavailable');
          ({bytes,type}=asset);
        }else{
          const response=await fetch(origin+u.pathname,{redirect:'error',signal:AbortSignal.timeout(10000)});
          if(!response.ok)throw Error('ordinary asset '+u.pathname+' '+response.status);
          bytes=Buffer.from(await response.arrayBuffer());type=response.headers.get('content-type')||'application/octet-stream';
        }
        if(u.pathname==='/'&&previewProof.indexSha256&&sha(bytes)!==previewProof.indexSha256)throw Error('ordinary index changed');
        if(u.pathname===previewProof.entry&&sha(bytes)!==previewProof.sha256)throw Error('ordinary entry changed');
        served.add(u.pathname);
        await t.cdp('Fetch.fulfillRequest',{requestId,responseCode:200,responseHeaders:[
          {name:'Content-Type',value:type},
          {name:'Cache-Control',value:'no-store'}],body:bytes.toString('base64')});
      }catch(error){errors.push(String(error));try{await t.cdp('Fetch.failRequest',{requestId,errorReason:'Failed'})}catch{}}
    })();
  });
  await t.go(server.origin+'/');
  await until(async()=>expected==='legacy'?
    await coins(t)===expectedCoins&&!await t.js('!!document.querySelector("[data-storage-status],[data-entry-route]")')&&await t.js('!!document.querySelector(".app-shell")'):
    await t.js('document.querySelector("[data-entry-route]")?.dataset.entryRoute')===expected&&
    (expected!=='v3'||await coins(t)===expectedCoins&&!await t.js('!!document.querySelector("[data-storage-status]")')),'compiled main entry '+expected);
  check(served.has('/')&&served.has(previewProof.entry),'actual compiled ordinary entry served at cutover origin');
  eq(errors,[],'ordinary interception no errors');
  eq(await t.js('!!document.querySelector(".app-shell")'),expected==='v3'||expected==='legacy','only selected authority mounts gameplay');
  if(reason)eq(await t.js('document.querySelector("[data-entry-reason]")?.dataset.entryReason'),reason,'main entry exact refusal');
  eq(await t.js('!!document.querySelector("[data-action=request-stage],[data-action=confirm-stage],[data-action=request-activate],[data-action=confirm-activate]")'),false,'main entry exposes no migration');
  eq(await t.js('!!document.querySelector("[data-action=request-replacement-rollback],[data-action=request-replacement-keep],[data-action=open-restored-profile]")'),false,'ordinary route cannot clear retirement marker through recovery');
  // Keep the pinned asset interception for lazy-loaded gameplay chunks.
}
async function verifyBaselineAt(t,server,label,expected,n,reason,source,target,dbs){
  const before=assertions;
  await serveMainAt(t,server,baseline,expected,n,reason);
  eq(await legacyRead(t),source,'baseline '+label+' preserves exact legacy source');
  await verifyLegacyReceipt(t,'baseline '+label+' preserves original receipt');
  eq(await inventory(t),dbs,'baseline '+label+' preserves DB inventory');
  if(target)eq(await snapshot(t),target,'baseline '+label+' preserves exact target');
  crossStages.push({label,assertions:assertions-before});
}
// An already-mounted compiled legacy document that receives neither the
// retirement marker nor invalidation hints. Only its real IDB inventory can
// stop the next cooperating wallet write.
async function openStaleLegacy(server,proof){
  const t=await tab(true);
  await t.cdp('Page.addScriptToEvaluateOnNewDocument',{source:'(()=>{window.addEventListener("storage",e=>e.stopImmediatePropagation(),true);const old=Storage.prototype.getItem;Storage.prototype.getItem=function(key){if(this===localStorage&&key==='+q(MARKER)+')return null;return old.call(this,key)}})()'});
  await serveMainAt(t,server,proof,'legacy',135);
  await until(()=>t.js('document.querySelector("#quests .quest-button")?.disabled===false'),'legacy login action available before stage');
  return t;
}
async function refuseMountedLegacy(t,observer,expectedSource,expectedTarget,phase){
  eq(await t.js('localStorage.getItem('+q(MARKER)+')'),null,'stale legacy '+phase+' sees no retirement marker');
  eq(await t.js('!!document.querySelector(".app-shell")'),true,'legacy '+phase+' document still mounted before write');
  await watchRecoveryWrites(t);
  await click(t,'#quests .quest-button');
  await until(()=>t.js('document.querySelector("[data-write-issue]")?.dataset.writeIssue==="retired"'),'legacy write fence '+phase);
  eq(await t.js('qaRecoveryWrites'),0,'legacy '+phase+' refusal performs zero local or IDB writes');
  eq(await legacyRead(observer),expectedSource,'legacy '+phase+' exact source retained');
  eq(await snapshot(observer),expectedTarget,'legacy '+phase+' exact V3 target retained');
  await verifyLegacyReceipt(observer,'legacy '+phase+' refusal preserves exact receipt');
  eq(await t.js('!!document.querySelector(".app-shell")'),false,'legacy '+phase+' wallet cannot continue');
}
async function actualWorkerReady(t,fixture){
  // The registration is a deliberate QA fixture; never a player-facing permit.
  await t.js('navigator.serviceWorker.register("/bodyforge-offline.js",{scope:"/",updateViaCache:"none"}).then(()=>true)');
  const end=Date.now()+45000;
  while(Date.now()<end){
    if(await t.js('(async()=>((await navigator.serviceWorker.getRegistration())?.active?.state==="activated"))()'))break;
    await wait(100);
  }
  eq(await t.js('(async()=>((await navigator.serviceWorker.getRegistration())?.active?.state))()'),'activated','real worker activated');
  const status=await t.js('(async()=>{const w=(await navigator.serviceWorker.getRegistration()).active;return new Promise(resolve=>{const c=new MessageChannel(),timer=setTimeout(()=>{c.port1.close();resolve(null)},12000);c.port1.onmessage=e=>{clearTimeout(timer);c.port1.close();resolve(e.data)};w.postMessage("BODYFORGE_OFFLINE_STATUS_V1",[c.port2])})})()');
  eq(status,{schema:1,kind:'shell',version:fixture.manifest.version,state:'ready',
    bytes:fixture.manifest.entries.reduce((n,r)=>n+r.bytes,0),count:fixture.manifest.entries.length},'real local shell bytes verified by worker');
}
const workerControlled=t=>t.js('navigator.serviceWorker.controller?.scriptURL??null');
const workerCount=t=>t.js('navigator.serviceWorker.getRegistrations().then(x=>x.length)');
async function releaseWorker(t,fixture){
  eq(await t.js('(async()=>{const r=await navigator.serviceWorker.getRegistration();return !!r&&await r.unregister()})()'),true,'actual worker unregistration accepted');
  // The current controlled document must not be interpreted as retired merely
  // because unregister() succeeded.
  eq(await workerControlled(t),fixture.origin+'/bodyforge-offline.js','existing real controller survives unregister acknowledgement');
}
async function offlineBoundary(proof){
  offline=await serveOfflineCutover(artifact,proof,origin);
  const a=await tab();await seed(a,offline);
  const initial=await legacyRead(a);
  await actualWorkerReady(a,offline);
  eq(await workerControlled(a),null,'first registration does not force claim');
  await click(a,'[data-action=recheck-cutover]');await state(a,'blocked');
  eq(await a.js('document.querySelector("[data-cutover-reason]")?.dataset.cutoverReason'),'inventory','registered worker blocks cutover before control');
  eq(await inventory(a),[LEGACY_DB],'worker refusal creates no V3');
  eq(await legacyRead(a),initial,'worker refusal preserves source');

  const served=new Set();await a.cdp('Network.enable');await a.cdp('Network.setCacheDisabled',{cacheDisabled:true});
  a.listeners.set('Network.responseReceived',e=>{if(e.response.fromServiceWorker)served.add(e.response.url)});
  offline.online(false);
  try{
    await a.go(offline.origin+'/');
    await until(async()=>await coins(a)===135&&await a.js('!!document.querySelector(".app-shell")&&!document.querySelector("[data-storage-status]")'),'cached real legacy wallet ready');
    eq(await inventory(a),LEGACY_WITH_RECEIPT,'cached legacy reconciliation creates only receipt');
    await verifyLegacyReceipt(a,'cached legacy wallet receipt exact');
    eq(await workerControlled(a),offline.origin+'/bodyforge-offline.js','actual controller on cached legacy entry');
    check(served.has(offline.origin+'/')&&served.has(offline.origin+proof.entry),'ordinary root and pinned JS supplied by real worker');
    eq(await offline.offlineApplicationRequests(),0,'no network application response needed for cached legacy startup');
    eq(await legacyRead(a),initial,'cached startup preserves exact source');
  }finally{offline.online(true)}
  await a.go(offline.url);await state(a,'blocked');
  eq(await workerControlled(a),offline.origin+'/bodyforge-offline.js','cutover document is actually controlled');
  eq(await a.js('document.querySelector("[data-cutover-reason]")?.dataset.cutoverReason'),'inventory','controlled cutover blocks');
  await releaseWorker(a,offline);
  await click(a,'[data-action=recheck-cutover]');
  await until(()=>a.js('document.querySelector("[data-action=recheck-cutover]")?.disabled===false'),'released controller recheck completed');
  eq(await status(a),'blocked','still controlled document stays blocked after unregister');
  eq(await inventory(a),LEGACY_WITH_RECEIPT,'unregistration did not create target');
  await verifyLegacyReceipt(a,'unregistration preserves receipt');
  eq(await legacyRead(a),initial,'unregistration preserved source');
  await a.go('about:blank');await a.go(offline.url);await state(a,'prepare');
  eq(await workerControlled(a),null,'fresh cutover has no controller');
  eq(await workerCount(a),0,'fresh cutover has no registration');
  const cacheName='bodyforge-offline-v1-'+offline.manifest.version;
  eq(await a.js('caches.has('+q(cacheName)+')'),true,'unregistration retained exact cache namespace');

  // Open the real Settings panel before staging, suppressing only invalidation
  // hints. The registration decision must be made from durable inventory.
  const stale=await tab(true);
  await stale.cdp('Page.addScriptToEvaluateOnNewDocument',{source:'window.addEventListener("storage",e=>e.stopImmediatePropagation(),true)'});
  await stale.go(offline.origin+'/');
  await until(async()=>await coins(stale)===135&&await stale.js('!!document.querySelector(".app-shell")&&!document.querySelector("[data-storage-status]")'),'stale ordinary client ready');
  await stale.cdp('Page.bringToFront');
  await click(stale,'.mobile-nav button:nth-child(6)');
  await until(()=>stale.js('!!document.querySelector("[data-action=offline-check]")'),'actual offline settings');
  await stale.js('document.querySelector("[data-help-topic=offline-readiness]").open=true;true');
  await click(stale,'[data-action=offline-check]');
  await until(()=>stale.js('document.querySelector("[data-offline-state]")?.dataset.offlineState==="unprepared"'),'ordinary offline prepare available');
  const staged=await stage(a,true);
  await stale.cdp('Page.bringToFront');
  eq(await stale.js('document.visibilityState'),'visible','stale settings visible for explicit action');
  const requests=offline.workerRequests();
  await click(stale,'[data-action=offline-prepare]');
  await until(()=>stale.js('document.querySelector("[data-offline-state]")?.dataset.offlineState==="authority-blocked"'),'stale prepare rejected by profile authority');
  eq(await stale.js('qaWorkerRegistrations'),0,'stale product UI never called register');
  eq(await offline.workerRequests(),requests,'stale prepare fetched no worker script');
  eq(await workerCount(stale),0,'stale prepare created no worker');
  eq(await snapshot(a),staged,'stale prepare preserved staged V3');
  eq(await legacyRead(a),initial,'stale prepare preserved legacy source');
  await verifyLegacyReceipt(a,'stale prepare preserves exact receipt');
  await stale.go('about:blank');

  await a.cdp('Page.bringToFront');
  await until(async()=>await status(a)==='staged'&&await a.js('document.querySelector("[data-action=request-activate]")?.disabled===false'),'staged authority re-observed after focus');
  await activate(a);await ready(a,135);
  const active=await snapshot(a),retired=await legacyRead(a);
  await a.go(offline.origin+'/');
  await until(async()=>await coins(a)===135&&await a.js('document.querySelector("[data-entry-route]")?.dataset.entryRoute==="v3"'),'main V3 without worker');
  // Simulate an out-of-band historical registration, not a supported product
  // operation. A real controlled cached main entry must fail closed.
  await actualWorkerReady(a,offline);
  served.clear();const beforeOffline=offline.offlineApplicationRequests();offline.online(false);
  try{
    await a.go(offline.origin+'/');
    await until(()=>a.js('document.querySelector("[data-entry-reason]")?.dataset.entryReason==="inventory"'),'actual cached main refuses active V3 with worker');
    eq(await workerControlled(a),offline.origin+'/bodyforge-offline.js','refused active main has real controller');
    check(served.has(offline.origin+'/')&&served.has(offline.origin+proof.entry),'active main refusal ran cached compiled bytes');
    eq(offline.offlineApplicationRequests(),beforeOffline,'active refusal needs no network app response');
    eq(await a.js('!!document.querySelector(".app-shell")'),false,'cached active main mounts no wallet');
    eq(await snapshot(a),active,'cached active refusal preserves V3');
    eq(await legacyRead(a),retired,'cached active refusal preserves source');
  }finally{offline.online(true)}
  await releaseWorker(a,offline);
  await a.go('about:blank');await a.go(offline.origin+'/');
  await until(async()=>await coins(a)===135&&await a.js('document.querySelector("[data-entry-route]")?.dataset.entryRoute==="v3"'),'main V3 recovers after release and reopen');
  eq(await workerControlled(a),null,'reopened V3 is uncontrolled');
  eq(await workerCount(a),0,'reopened V3 has no registration');
  eq(await a.js('caches.has('+q(cacheName)+')'),true,'reopen did not delete cache');
  eq(await snapshot(a),active,'reopen preserves exact V3');
  eq(await legacyRead(a),retired,'reopen preserves exact retired source');
  await verifyLegacyReceipt(a,'worker lifecycle preserves retired receipt');
  eq(await a.js('qaMedia'),0,'real-worker scenario used no physical camera');
  eq(a.errors(),0,'no uncaught exception in real-worker lifecycle');
  eq(stale.errors(),0,'no uncaught exception in stale settings');
}
try{
  pilot=await serveTransactionalPilot(artifact);other=await serveTransactionalPilot(artifact);
  const proof=currentProof;
  await requirePreviewOrigin(origin,proof.sha256);
  const response=await fetch(pilot.url,{redirect:'error',signal:AbortSignal.timeout(3000)});
  eq(response.status,200,'compiled cutover shell served');
  eq(sha(Buffer.from(await response.arrayBuffer())),artifact.files.find(f=>f.path==='qa/legacy-cutover.html').sha256,'served HTML exact artifact');
  eq(response.headers.get('cache-control'),'no-store','cutover shell not cached');
  for(const name of ['/','/index.html','/manifest.webmanifest','/bodyforge-offline.js','/pilot','/qa/legacy-cutover.html','/src/main.tsx','/.bodyforge-qa/private.json','/cutover?activate=1']){
    eq((await fetch(pilot.origin+name,{redirect:'error',signal:AbortSignal.timeout(3000)})).status,404,'cutover denies '+name);
  }
  browser=await waitForOwnedBrowser(profile,chrome);
  const changed=await tab();await seed(changed,other);
  const foreign='bodyforge:experimental-profile:v3:another-authority';
  await changed.js('(async()=>{const db=await new Promise((r,j)=>{const a=indexedDB.open('+q(foreign)+',1);a.onupgradeneeded=()=>a.result.createObjectStore("test");a.onsuccess=()=>r(a.result);a.onerror=()=>j(a.error)});db.close();return true})()');
  await changed.go(other.url);await state(changed,'blocked');
  eq(await changed.js('document.querySelector("[data-cutover-reason]")?.dataset.cutoverReason'),'inventory','foreign experimental authority blocks staging');
  eq(await inventory(changed),[LEGACY_DB,foreign].sort(),'foreign database preserved, target absent');
  eq(await changed.js('!!document.querySelector("[data-action=request-stage]")'),false,'foreign authority no staging action');
  eq(await changed.js('localStorage.getItem('+q(MARKER)+')'),null,'foreign authority no retirement write');
  await changed.js('(async()=>{await new Promise((r,j)=>{const a=indexedDB.deleteDatabase('+q(foreign)+');a.onsuccess=r;a.onerror=()=>j(a.error);a.onblocked=()=>j(Error("fixture blocked"))});return true})()');
  await changed.go(other.url);await state(changed,'prepare');
  eq(await inventory(changed),[LEGACY_DB],'disposable foreign fixture removed, target still absent');
  const changedStaged=await stage(changed);
  await changed.js('localStorage.setItem('+q(KEY)+','+q(JSON.stringify({...paid,coins:900}))+');true');
  await activate(changed);
  await until(()=>changed.js('document.querySelector(".bf-pilot-start [role=status]")?.textContent.includes("source-changed")'),'changed legacy source rejected');
  eq(await changed.js('localStorage.getItem('+q(MARKER)+')'),null,'stale source retirement not written');
  eq(await snapshot(changed),changedStaged,'stale source no staged wallet write');
  eq((await legacyRead(changed)).primary,JSON.stringify({...paid,coins:900}),'competing legacy source not overwritten');

  const a=await tab();await seed(a,pilot);
  const staleStage=await openStaleLegacy(pilot,proof),staleActive=await openStaleLegacy(pilot,proof);
  const initialSource=await legacyRead(a);
  eq(initialSource,{primary,backup,epoch,marker:null,rows:[{schemaVersion:1,...durable}]},'opening legacy clients preserves original source');
  const staged=await stage(a,true);
  await refuseMountedLegacy(staleStage,a,initialSource,staged,'staged');
  const stagedMain=await tab();await serveMainAt(stagedMain,pilot,proof,'blocked',undefined,'retirement-missing');
  eq(await snapshot(stagedMain),staged,'main entry cannot activate staged target');
  eq((await legacyRead(stagedMain)).marker,null,'main entry cannot retire staged source');
  if(baseline)await verifyBaselineAt(stagedMain,pilot,'staged','blocked',undefined,'retirement-missing',initialSource,staged,[...LEGACY_WITH_RECEIPT,PILOT_DB].sort());
  await a.go(pilot.url);await state(a,'staged');
  eq(await snapshot(a),staged,'staged copy survives independent reload');
  await click(a,'[data-action=request-activate]');await click(a,'[data-action=cancel-cutover]');
  eq(await a.js('localStorage.getItem('+q(MARKER)+')'),null,'cancel activation no retirement');
  eq(await snapshot(a),staged,'cancel activation no target write');
  // Force a real IndexedDB transaction abort AFTER the legacy marker is set.
  // The target CAS must roll back, retain both originals and allow explicit resume.
  await a.js('(()=>{const original=IDBObjectStore.prototype.put;window.qaAbort=0;IDBObjectStore.prototype.put=function(value,...args){if(this.transaction.db.name==='+q(PILOT_DB)+'&&this.name==="records"&&value?.key==='+q(CUTOVER)+'&&localStorage.getItem('+q(MARKER)+')&&qaAbort===0){qaAbort++;this.transaction.abort();throw Error("synthetic activation abort")}return Reflect.apply(original,this,[value,...args])};return true})()');
  await activate(a);
  await until(()=>a.js('!!document.querySelector("[data-cutover-interrupted]")'),'actual aborted activation shows resumable stage');
  eq(await a.js('qaAbort'),1,'real activation transaction aborted once');
  const retired=await legacyRead(a),retirement=JSON.parse(retired.marker);
  eq(retirement.format,'bodyforge-legacy-retired','legacy compatibility fence');
  eq(retirement.stagedRevision,staged.revision,'retirement exact staged generation');
  eq(retirement.sourceSha256,metadata(staged).sourceSha256,'retirement exact source digest');
  eq({...retired,marker:null},{primary,backup,epoch,marker:null,rows:[{schemaVersion:1,...durable}]},'retirement never edits original primary backup or journal');
  eq(await snapshot(a),staged,'aborted activation leaves staged target byte exact');
  await serveMainAt(stagedMain,pilot,proof,'blocked',undefined,'activation-incomplete');
  eq(await snapshot(stagedMain),staged,'main entry cannot resume interrupted activation');
  eq(await legacyRead(stagedMain),retired,'main entry leaves interrupted source unchanged');
  if(baseline)await verifyBaselineAt(stagedMain,pilot,'interrupted','blocked',undefined,'activation-incomplete',retired,staged,[...LEGACY_WITH_RECEIPT,PILOT_DB].sort());
  await a.go(pilot.url);await state(a,'staged');
  check(await a.js('!!document.querySelector("[data-cutover-interrupted]")'),'interrupted stage survives reload');
  await activate(a);await ready(a,135);
  const active=await snapshot(a);
  eq(dataRows(active),dataRows(staged),'activation only changes authority marker');
  eq(active.revision,staged.revision.replace(/:0$/,':1'),'activation increments same generation');
  eq(metadata(active).phase,'active','durable active route');
  eq(await legacyRead(a),retired,'activation no second legacy write');
  await refuseMountedLegacy(staleActive,a,retired,active,'active');
  const old=await tab();await serveMainAt(old,pilot,proof,'v3',135);
  eq(await legacyRead(old),retired,'main entry preserves retirement and source');
  eq(await snapshot(old),active,'main entry open is read only');
  if(baseline)await verifyBaselineAt(old,pilot,'active','v3',135,undefined,retired,active,[...LEGACY_WITH_RECEIPT,PILOT_DB].sort());
  const worker=await tab();
  // Synthetic registration inventory only; no service worker is installed.
  await worker.cdp('Page.addScriptToEvaluateOnNewDocument',{source:'Object.defineProperty(navigator.serviceWorker,"getRegistrations",{value:async()=>[{}],configurable:true})'});
  await serveMainAt(worker,pilot,proof,'blocked',undefined,'inventory');
  eq(await snapshot(worker),active,'registered-worker observation changes no V3 data');
  eq(await legacyRead(worker),retired,'registered-worker observation changes no legacy data');

  const b=await tab(true);await b.go(pilot.url);await ready(b,135);
  await click(b,'.mobile-nav button:nth-child(3)');
  const upgrade='#forge .muscle-card button';
  await until(()=>b.js('document.querySelector('+q(upgrade)+')?.disabled===false'),'stale tab ready to purchase');
  await click(a,'#quests .quest-button');await ready(a,145);
  const winner=await snapshot(a);
  eq(wallet(winner).coins,145,'new authority pays daily exactly once');
  eq(raw(winner,BACKUP),primary,'new authority exact previous fallback');
  eq(raw(winner,CUTOVER),raw(active,CUTOVER),'gameplay cannot change authority binding');
  eq(await coins(b),135,'stale tab missed invalidation hint');
  await click(b,upgrade);
  await until(()=>b.js('document.querySelector("[data-storage-status]")?.dataset.storageStatus==="conflict"'),'stale V3 writer conflicts');
  eq(await snapshot(b),winner,'stale writer changes no V3 records');
  eq(await legacyRead(a),retired,'new game never dual-writes legacy wallet');
  await serveMainAt(old,pilot,proof,'v3',145);
  const olderRecovery=await downloadRecovery(old,'older',winner);
  eq(olderRecovery.file.retirement,retired.marker,'download binds original retirement marker');
  await inspectRecovery(old,olderRecovery.filename,'inspected');
  eq((await recoverySummary(old)).freshness,'unknown','even live file inspection does not grant freshness');
  if(baseline)await verifyBaselineAt(old,pilot,'paid','v3',145,undefined,retired,winner,[...LEGACY_WITH_RECEIPT,PILOT_DB].sort());
  await click(old,'.mobile-nav button:nth-child(3)');
  if(baseline){await until(()=>old.js('!!document.querySelector("#quests .quest-button")'),'baseline daily action visible');eq(await old.js('document.querySelector("#quests .quest-button").disabled'),true,'baseline cannot pay same daily reward again');}
  await until(()=>old.js('document.querySelector('+q(upgrade)+')?.disabled===false'),'main entry purchase');
  await click(old,upgrade);
  await until(async()=>await coins(old)===120&&!await old.js('!!document.querySelector("[data-storage-status]")'),'main entry committed purchase');
  const newest=await snapshot(old);
  if(baseline){
    const before=assertions;
    const [generation,sequence]=winner.revision.split(':');
    eq(newest.revision,generation+':'+(Number(sequence)+1),'baseline purchase commits one revision');
    eq(wallet(newest).coins,120,'baseline purchase exact balance');
    eq(raw(newest,BACKUP),raw(winner,KEY),'baseline purchase preserves prior wallet as fallback');
    eq(raw(newest,CUTOVER),raw(active,CUTOVER),'baseline purchase retains authority binding');
    eq(await legacyRead(old),retired,'baseline purchase does not dual-write');
    await verifyLegacyReceipt(old,'baseline purchase preserves old receipt');
    await serveMainAt(old,pilot,proof,'v3',120);
    eq(await snapshot(old),newest,'candidate reload preserves exact baseline purchase');
    eq(await legacyRead(old),retired,'candidate reload preserves retired source');
    crossStages.push({label:'baseline-purchase-return',assertions:assertions-before});
  }
  const latestRecovery=await downloadRecovery(old,'latest',newest);
  check(latestRecovery.file.snapshot.revision!==olderRecovery.file.snapshot.revision,'separate revisions exported');
  eq(latestRecovery.file.retirement,retired.marker,'latest file retains original retirement marker');
  await until(()=>old.js('!!document.querySelector("[data-help-topic=offline-readiness]")'),'main entry settings');
  eq(await old.js('!!document.querySelector("[data-offline-state]")'),false,'V3 cannot install offline worker');
  eq(await snapshot(old),newest,'settings preserve V3 wallet');
  // A synthetic controller-change event stops this document until reopen.
  await old.js('navigator.serviceWorker.dispatchEvent(new Event("controllerchange"));true');
  await until(()=>old.js('document.querySelector("[data-entry-reason]")?.dataset.entryReason==="worker-changed"'),'main entry blocks on controller change');
  eq(await snapshot(old),newest,'controller change preserves V3 wallet');
  await b.go(pilot.url);await ready(b,120);
  eq(wallet(newest).game.muscles.arms,1,'fresh purchase persists exact level');
  eq(raw(newest,EVIDENCE+durable.key),raw(staged,EVIDENCE+durable.key),'paid history retained');
  eq(await legacyRead(b),retired,'purchase leaves legacy originals exact');
  // Legitimate cosmetic changes are not wallet divergence.
  await b.js('localStorage.setItem("bodyforge:appearance:v1",'+q(auxAppearance.replace('copper','emerald'))+');true');
  await b.go(pilot.url);await ready(b,120);
  eq(await snapshot(b),newest,'cosmetic change does not change V3 wallet');
  // Simulate an older non-cooperating writer. Its bytes remain recoverable;
  // the new route does not silently merge or downgrade to the old balance.
  await old.js('localStorage.setItem('+q(KEY)+','+q(JSON.stringify({...paid,coins:999}))+');true');
  await b.go(pilot.url);await state(b,'blocked');
  eq(await b.js('document.querySelector("[data-cutover-reason]")?.dataset.cutoverReason'),'legacy-drift','legacy divergence blocks reopen');
  eq(await b.js('!!document.querySelector(".app-shell")'),false,'legacy drift no fallback gameplay');
  eq(await snapshot(b),newest,'old wallet mutation does not change V3');
  eq((await legacyRead(b)).primary,JSON.stringify({...paid,coins:999}),'divergent legacy source retained');
  await serveMainAt(old,pilot,proof,'blocked',undefined,'legacy-drift');
  eq(await snapshot(old),newest,'main entry rejects divergent legacy without writes');
  // Disposable fixture repairs only the injected old bytes, then tests
  // each lost binding independently. Never perform this on owner data.
  await old.js('localStorage.setItem('+q(KEY)+','+q(primary)+');localStorage.removeItem('+q(MARKER)+');true');
  await b.go(pilot.url);await state(b,'blocked');
  eq(await b.js('document.querySelector("[data-cutover-reason]")?.dataset.cutoverReason'),'retirement-missing','lost retirement marker blocks');
  eq(await snapshot(b),newest,'lost marker retains V3');
  await serveMainAt(old,pilot,proof,'blocked',undefined,'retirement-missing');
  eq(await snapshot(old),newest,'main entry refuses missing retirement marker');
  await old.js('localStorage.setItem('+q(MARKER)+','+q(retired.marker)+');true');
  await b.go(pilot.url);await ready(b,120);
  eq(await snapshot(b),newest,'exact binding restored in disposable fixture');
  // Actual loss of target DB at a retired source must not open old wallet.
  await a.go(pilot.url);await ready(a,120);
  await a.blank(pilot.origin);await b.blank(pilot.origin);
  await old.js('(async()=>{await new Promise((r,j)=>{const x=indexedDB.deleteDatabase('+q(PILOT_DB)+');x.onsuccess=r;x.onerror=()=>j(x.error);x.onblocked=()=>j(Error("blocked deletion fixture"))});return true})()');
  await b.go(pilot.url);await state(b,'blocked');
  eq(await b.js('document.querySelector("[data-cutover-reason]")?.dataset.cutoverReason'),'missing-target','missing retired V3 target blocks');
  eq(await inventory(b),LEGACY_WITH_RECEIPT,'no recreation of missing retired target');
  await verifyLegacyReceipt(b,'target loss retains exact legacy receipt');
  eq(await legacyRead(b),retired,'missing target retains exact old records and marker');
  await serveMainAt(old,pilot,proof,'blocked',undefined,'missing-target');
  eq(await inventory(old),LEGACY_WITH_RECEIPT,'main entry never recreates missing V3 database');
  eq(await legacyRead(old),retired,'main entry missing target preserves source');
  if(baseline){await verifyBaselineAt(old,pilot,'missing-target','blocked',undefined,'missing-target',retired,null,LEGACY_WITH_RECEIPT);await serveMainAt(old,pilot,proof,'blocked',undefined,'missing-target');}
  await watchRecoveryWrites(old);
  await inspectRecovery(old,latestRecovery.filename,'inspected');
  eq(await recoverySummary(old),{revision:newest.revision,freshness:'unknown',coins:120,xp:120,workouts:1,rows:newest.entries.length},'latest file readable after real V3 database deletion');
  await inspectRecovery(old,olderRecovery.filename,'inspected');
  eq(await recoverySummary(old),{revision:winner.revision,freshness:'unknown',coins:145,xp:120,workouts:1,rows:winner.entries.length},'older valid file explicitly remains unproven freshness');
  const corruptFile=path.join(profile,'bf-recovery-corrupt.json');
  fs.writeFileSync(corruptFile,JSON.stringify({...latestRecovery.file,sha256:'0'.repeat(64)}),{flag:'wx'});
  await inspectRecovery(old,corruptFile,'blocked');
  eq(await recoverySummary(old),null,'tampered file removes prior positive inspection');
  eq(await old.js('document.querySelector("[data-cutover-recovery-state] [role=status]")?.textContent.includes("digest-mismatch")'),true,'tampered file rejected by checksum');
  eq(await old.js('qaRecoveryWrites'),0,'inspection performs zero storage mutations');
  eq(await old.js('qaRecoveryDbOpens'),0,'inspection does not open or create database');
  eq(await old.js('!!document.querySelector(".app-shell")'),false,'inspection cannot open gameplay');
  eq(await old.js('!!document.querySelector("[data-action=prepare-v3-recovery],[data-action=confirm-v3-recovery]")'),false,'missing target exposes no write action');
  eq(await inventory(old),LEGACY_WITH_RECEIPT,'both recovery files leave missing target absent');
  await verifyLegacyReceipt(old,'file inspection leaves legacy receipt exact');
  eq(await legacyRead(old),retired,'file inspection leaves legacy originals exact');
  await watchRecoveryWrites(b);
  await inspectRecovery(b,latestRecovery.filename,'inspected');
  eq((await recoverySummary(b)).revision,newest.revision,'dedicated cutover loss screen supports same file');
  eq(await b.js('qaRecoveryWrites'),0,'cutover loss inspection has no writes');
  eq(await b.js('qaRecoveryDbOpens'),0,'cutover loss inspection has no database opens');
  eq(await inventory(b),LEGACY_WITH_RECEIPT,'cutover inspection does not recreate target');
  await verifyLegacyReceipt(b,'cutover inspection leaves legacy receipt exact');
  for(const t of tabs){
    eq(await t.js('qaMedia'),0,'no physical camera');
    eq(await t.js('qaWorkerRegistrations'),0,'no offline registration');
    eq(t.errors(),0,'no uncaught exceptions');
  }
  await offlineBoundary(proof);
  if(baseline){
    assert.deepEqual(crossStages.map(s=>s.label),['staged','interrupted','active','paid','baseline-purchase-return','missing-target']);
    console.log('BF704_V3_BASELINE_BOUNDED_PASS',JSON.stringify({schemaVersion:1,status:'bounded-pass',scope:'compiled-cross-version-v3',baselineCommit:baseline.commit,baselineManifestSha256:baseline.manifestSha256,baselineFiles:baseline.count,baselineBytes:baseline.bytes,baselineEntrySha256:baseline.sha256,currentEntrySha256:proof.sha256,currentIndexSha256:proof.indexSha256,stages:crossStages,rollbackEligible:false,syntheticOnly:true,liveDeployment:false}));
  }
  console.log('BODYFORGE_SAME_ORIGIN_CUTOVER_PASS',JSON.stringify({assertions,compiledSource:true,compiledCutover:true,
    exactStaging:true,staleSourceBlocked:true,actualActivationAbort:true,explicitResume:true,mainEntryV3Routing:true,
    staleWriterBlocked:true,noDualWrite:true,legacyDriftBlocked:true,missingMarkerBlocked:true,missingTargetBlocked:true,
    foreignAuthorityBlocked:true,mainEntryNoAutoMigration:true,mainEntryWorkerFence:true,
    mainEntryLostBindingBlocked:true,portableRecoveryDownloaded:true,recoveryReadAfterLoss:true,
    staleRecoveryUnknown:true,tamperedRecoveryRejected:true,recoveryNoWrites:true,
    liveLegacyStagedFence:true,liveLegacyActiveFence:true,realWorkerLifecycle:true,lateOfflineRegistrationBlocked:true,
    realCachedEntryBlocked:true,reopenAfterWorkerRelease:true,legacyReceiptPreserved:true,productionRouting:true,physicalCamera:false}));
}catch(error){console.error('BODYFORGE_SAME_ORIGIN_CUTOVER_FAIL',error.stack||String(error));process.exitCode=1}
finally{
  for(const ws of sockets)ws.close();
  try{await cleanupOwnedChrome(profile,prefix,chrome,browser)}catch(error){console.error('QA_OWNED_CLEANUP FAIL',String(error));process.exitCode ||= 2}
  let closed=0;
  for(const server of [offline,other,pilot])if(server)try{await server.close();closed++}catch(error){console.error('CUTOVER_SERVER_CLEANUP_FAIL',String(error));process.exitCode ||=2}
  console.log('CUTOVER_OWNED_SERVERS_CLOSED='+closed);
}
