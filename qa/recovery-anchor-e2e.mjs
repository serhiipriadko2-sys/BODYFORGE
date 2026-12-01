// Real browser CAS of the independent recovery anchor, synthetic data only.
// This is NOT a restore or an end-to-end writer-fence test.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawn} from 'node:child_process';
import assert from 'node:assert/strict';
import {requireDevOrigin,waitForOwnedBrowser,newOwnedPage,cleanupOwnedChrome} from './owned-chrome.mjs';

const origin=process.env.BODYFORGE_QA_ORIGIN;
await requireDevOrigin(origin);
const prefix='bf-recovery-anchor-',profile=fs.mkdtempSync(path.join(os.tmpdir(),prefix));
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
const inventory=t=>t.js('indexedDB.databases().then(d=>d.map(r=>r.name).sort())');
const read=t=>t.js('anchorStore.read()');
const walletRead=t=>t.js('wallet.read()');
const apply=t=>t.js('anchorStore.apply(window.plan)');
async function prepare(t,kind,raw,file,binding){
  const exp=kind==='seal'?'api.planRecoverySeal(wallet,'+q(file)+','+q(binding)+','+q(raw)+',"seal")':
    kind==='reserve'?'api.planRecoveryReservation('+q(file)+','+q(binding)+','+q(raw)+',"reserve")':
    'Promise.resolve(api.planRecoveryRevocation('+q(raw)+',"revoke"))';
  return t.js('(async()=>{const r=await '+exp+';window.plan=r.status==="planned"?r.plan:null;return r})()');
}
try{
  browser=await waitForOwnedBrowser(profile,chrome);
  const a=await tab(),b=await tab();
  eq(await read(a),{status:'absent'},'read without database');
  eq(await inventory(a),[],'absent observation never creates a database');
  eq(await a.js('anchorStore.apply({kind:"seal",before:null,after:"{}"})'),{status:'unavailable',reason:'invalid-plan'},'forged plan refused');
  eq(await inventory(a),[],'forged plan never creates database');
  const initial=await a.js('(async()=>{const p={profileId:"synthetic-recovery-anchor",creditedWorkoutIds:[],xp:0,coins:100,workouts:[],game:{...api.freshGame(),created:true}};const capture={schemaVersion:1,local:api.normalizeRawSnapshot([{key:api.STORAGE_KEY,raw:JSON.stringify(p)},{key:api.PROFILE_BACKUP_KEY,raw:JSON.stringify(p)},{key:api.PROFILE_EPOCH_KEY,raw:crypto.randomUUID()}]),durable:[],auxiliary:{avatarLook:null,appearance:null,manualSteps:null,dailyPlan:null}};let marker=null;const port={origin:location.origin,readMarker:()=>marker,writeMarker:v=>{if(marker!==null)return false;marker=v;return true},inventory:async()=>((await indexedDB.databases()).some(x=>x.name===api.CUTOVER_DATABASE)),capture:async expected=>expected===marker?capture:null,exclusive:async fn=>fn()};const stage=await api.stageCutover(wallet,port,"stage");if(stage.status!=="verified")throw Error("stage "+stage.reason);const active=await api.activateCutover(wallet,port,stage.revision,"activate");if(active.status!=="verified")throw Error("activate "+active.reason);window.port=port;window.binding={origin:location.origin,retirement:marker};const file=await api.exportCutoverRecovery(wallet,active.revision,binding);return {active,binding,file,read:await wallet.read()}})()');
  eq(initial.active.status,'verified','actual V3 activated only in synthetic browser');
  eq(initial.file.status,'ready','actual V3 file exported');
  const {binding}=initial,first=initial.file.json;
  eq(await walletRead(b),initial.read,'second client sees exact V3 snapshot');
  eq(await inventory(a),['bodyforge:experimental-profile:v3:legacy-cutover'],'only synthetic V3 exists before anchor');
  const cancelled=await a.js('api.planRecoverySeal(wallet,'+q(first)+','+q(binding)+',null,"cancel")');
  eq(cancelled,{status:'blocked',reason:'cancelled'},'explicit cancellation');
  eq(await read(a),{status:'absent'},'cancellation leaves anchor absent');
  const pa=await prepare(a,'seal',null,first,binding),pb=await prepare(b,'seal',null,first,binding);
  eq(pa.status,'planned','A exact seal plan');
  eq(pb.status,'planned','B exact seal plan');
  eq(pa.plan.after,pb.plan.after,'same bytes planned independently');
  const race=await Promise.all([apply(a),apply(b)]);
  eq(race.map(r=>r.status).sort(),['conflict','verified'],'one seal wins real IndexedDB CAS');
  const sealed=await read(a);
  eq(sealed.status,'ready','durable seal ready');
  eq(sealed.anchor.state,'sealed','sealed state');
  eq(sealed.anchor.revision,initial.read.snapshot.revision,'exact wallet revision bound');
  eq(sealed.anchor.checkpointSha256,initial.file.summary.sha256,'exact file digest bound');
  eq(await read(b),sealed,'independent tab reads exact seal');
  eq(await apply(a),{status:'unavailable',reason:'invalid-plan'},'spent plan cannot replay');
  eq(await walletRead(a),initial.read,'sealing never writes wallet');
  eq((await prepare(a,'revoke',sealed.raw)).status,'planned','prepare revocation');
  await a.js('(()=>{const original=IDBObjectStore.prototype.put;window.aborts=0;IDBObjectStore.prototype.put=function(...args){if(this.transaction.db.name===api.RECOVERY_ANCHOR_DATABASE&&aborts===0){aborts++;this.transaction.abort();throw Error("synthetic anchor abort")}return Reflect.apply(original,this,args)};return true})()');
  eq((await apply(a)).status,'unavailable','actual write transaction abort not acknowledged');
  eq(await a.js('aborts'),1,'real anchor transaction aborted');
  eq(await read(b),sealed,'aborted revoke leaves exact original');
  eq(await apply(a),{status:'unavailable',reason:'invalid-plan'},'aborted plan not replayable');
  eq((await prepare(b,'revoke',sealed.raw)).status,'planned','fresh revoke after readback');
  eq((await apply(b)).status,'verified','revocation committed');
  const revoked=await read(a);
  eq(revoked.anchor.state,'revoked','independent durable revocation');
  eq((await prepare(a,'reserve',revoked.raw,first,binding)).status,'blocked','revoked file cannot reserve');
  eq((await prepare(a,'seal',revoked.raw,first,binding)).status,'blocked','same revision cannot reseal');
  // Explicit synthetic wallet mutation AFTER observed revocation. Integration
  // with every product writer remains a separate required gate.
  const next=await b.js('(async()=>{const before=await wallet.read();const result=await wallet.transact(before.snapshot.revision,d=>{const p=JSON.parse(d.getItem(api.STORAGE_KEY));d.setItem(api.STORAGE_KEY,JSON.stringify({...p,coins:80}));return {commit:true,value:null}});const file=await api.exportCutoverRecovery(wallet,result.revision,'+q(binding)+');return {result,file,read:await wallet.read()}})()');
  eq(next.result.status,'committed','synthetic mutation after revocation');
  eq(next.file.status,'ready','new checkpoint exported');
  eq(JSON.parse(next.read.snapshot.entries.find(r=>r.key==='bodyforge:pilot:v1').raw).coins,80,'actual newer wallet value');
  eq((await prepare(b,'seal',revoked.raw,next.file.json,binding)).status,'planned','strictly newer revision can reseal');
  eq((await apply(b)).status,'verified','new seal committed');
  const latest=await read(a);
  eq(latest.anchor.revision,next.read.snapshot.revision,'new seal revision');
  eq((await prepare(a,'reserve',latest.raw,first,binding)).reason,'stale-file','older checkpoint cannot reserve');
  const c=await tab();
  eq(await read(c),latest,'fresh document reads durable latest seal');
  await c.js('(async()=>{await new Promise((resolve,reject)=>{const r=indexedDB.deleteDatabase(api.CUTOVER_DATABASE);r.onsuccess=resolve;r.onerror=()=>reject(r.error);r.onblocked=()=>reject(Error("owned database blocked"))});return true})()');
  eq(await walletRead(c),{status:'uninitialized'},'actual synthetic V3 removed');
  eq(await inventory(c),['bodyforge:cutover-recovery-anchor:v1'],'anchor survives V3 deletion');
  eq(await read(c),latest,'exact seal survives V3 deletion');
  eq((await prepare(b,'reserve',latest.raw,next.file.json,binding)).status,'planned','B exact reservation');
  eq((await prepare(c,'reserve',latest.raw,next.file.json,binding)).status,'planned','C exact reservation');
  const reserves=await Promise.all([apply(b),apply(c)]);
  eq(reserves.map(r=>r.status).sort(),['conflict','verified'],'one reservation wins strict CAS');
  const reserved=await read(c);
  eq(reserved.anchor.state,'reserved','reservation terminal in v1');
  check(reserved.anchor.targetGeneration!==latest.anchor.revision.split(':')[0],'new generation distinct from lost one');
  eq(await read(b),reserved,'independent reservation readback');
  eq((await prepare(c,'reserve',reserved.raw,next.file.json,binding)).status,'blocked','reservation cannot be repeated');
  eq(await walletRead(b),{status:'uninitialized'},'reservation never recreates wallet');
  eq(await inventory(b),['bodyforge:cutover-recovery-anchor:v1'],'no target creation on reservation');
  // Corruption of the independent evidence is never treated as absence.
  await c.js('(async()=>{const db=await new Promise((r,j)=>{const a=indexedDB.open(api.RECOVERY_ANCHOR_DATABASE,1);a.onsuccess=()=>r(a.result);a.onerror=()=>j(a.error)});await new Promise((r,j)=>{const t=db.transaction("evidence","readwrite",{durability:"strict"});t.objectStore("evidence").put("opaque-invalid-original","anchor");t.oncomplete=r;t.onabort=()=>j(t.error)});db.close();return true})()');
  eq(await read(b),{status:'unavailable',reason:'invalid-record'},'damaged anchor fails closed');
  eq(await b.js('(async()=>{const db=await new Promise((r,j)=>{const a=indexedDB.open(api.RECOVERY_ANCHOR_DATABASE,1);a.onsuccess=()=>r(a.result);a.onerror=()=>j(a.error)});const raw=await new Promise((r,j)=>{const t=db.transaction("evidence","readonly"),v=t.objectStore("evidence").get("anchor");v.onsuccess=()=>r(v.result);v.onerror=()=>j(v.error)});db.close();return raw})()'),'opaque-invalid-original','corrupt evidence retained byte-exact');
  for(const t of [a,b,c])eq(await t.js('unexpected'),0,'no production storage, camera or worker');
  console.log('BODYFORGE_RECOVERY_ANCHOR_PASS',JSON.stringify({assertions,actualIndexedDB:true,exactLiveCheckpoint:true,sealRace:true,strictAbort:true,
    revokeBeforeSyntheticWrite:true,staleCheckpointBlocked:true,actualTargetDeletion:true,oneReservation:true,corruptionPreserved:true,
    walletRecreated:false,productionRouting:false,physicalCamera:false}));
}catch(error){console.error('BODYFORGE_RECOVERY_ANCHOR_FAIL',error.stack||String(error));process.exitCode=1}
finally{
  for(const ws of sockets)ws.close();
  try{await cleanupOwnedChrome(profile,prefix,chrome,browser)}catch(error){console.error('QA_OWNED_CLEANUP FAIL',String(error));process.exitCode||=2}
}
