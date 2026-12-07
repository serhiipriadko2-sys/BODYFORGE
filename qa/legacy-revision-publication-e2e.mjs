// Real IndexedDB publication-failure regression; disposable origin/profile only.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {requireDevOrigin,waitForOwnedBrowser,newOwnedPage,cleanupOwnedChrome} from './owned-chrome.mjs';

const origin=process.env.BODYFORGE_QA_ORIGIN;
await requireDevOrigin(origin);
const prefix='bf-legacy-revision-publication-',profile=fs.mkdtempSync(path.join(os.tmpdir(),prefix));
const chrome=spawn(process.env.CHROME_PATH||'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',[
  '--headless=new','--disable-webgl','--disable-background-networking','--disable-component-update','--no-proxy-server',
  '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1','--no-first-run','--no-default-browser-check',
  '--remote-allow-origins=*','--remote-debugging-address=127.0.0.1','--remote-debugging-port=0','--user-data-dir='+profile,'about:blank'
],{stdio:'ignore',windowsHide:true});
let browser,checks=0;
const sockets=new Set();
const eq=(a,b,label)=>{assert.deepEqual(a,b,label);checks++};
const wait=ms=>new Promise(r=>setTimeout(r,ms));
async function page(){
  const target=await newOwnedPage(browser),ws=new WebSocket(target.webSocketDebuggerUrl);
  sockets.add(ws);let sequence=0;
  const pending=new Map();
  await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('CDP open timeout')),5000);
    ws.addEventListener('open',()=>{clearTimeout(timer);resolve()},{once:true});
    ws.addEventListener('error',()=>{clearTimeout(timer);reject(Error('CDP open failed'))},{once:true});});
  function cdp(method,params={}){
    return new Promise((resolve,reject)=>{const id=++sequence,timer=setTimeout(()=>{pending.delete(id);reject(Error('CDP timeout '+method))},15000);
      pending.set(id,m=>{clearTimeout(timer);m.error?reject(Error(JSON.stringify(m.error))):resolve(m.result)});
      ws.send(JSON.stringify({id,method,params}));});
  }
  ws.addEventListener('message',e=>{const m=JSON.parse(e.data.toString());
    if(pending.has(m.id)){const f=pending.get(m.id);pending.delete(m.id);f(m)}
    if(m.method==='Fetch.requestPaused')void cdp('Fetch.fulfillRequest',{requestId:m.params.requestId,responseCode:200,responseHeaders:[{name:'Content-Type',value:'text/html; charset=utf-8'}],
      body:Buffer.from('<!doctype html><title>Isolated legacy revision QA</title>').toString('base64')});});
  async function js(expression){
    const r=await cdp('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
    if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description??r.exceptionDetails.text);
    return r.result.value;
  }
  await cdp('Page.enable');
  await cdp('Fetch.enable',{patterns:[{urlPattern:origin+'/?legacy-revision-qa=*',resourceType:'Document',requestStage:'Request'}]});
  await cdp('Page.navigate',{url:origin+'/?legacy-revision-qa='+target.id});
  for(let i=0;i<200;i++){if(await js('location.origin')===origin&&await js('document.title')==='Isolated legacy revision QA')break;await wait(50)}
  eq(await js('document.title'),'Isolated legacy revision QA','owned synthetic document');
  await js('(async()=>{const {withLegacyProfileRevision,LEGACY_PROFILE_REVISION_DB}=await import("/src/lib/legacyProfileRevision.ts");const {STORAGE_KEY,PROFILE_BACKUP_KEY}=await import("/src/lib/progression.ts");const {PROFILE_EPOCH_KEY}=await import("/src/lib/profileEpoch.ts");const qa=window.qa={calls:0,faults:0,keys:[STORAGE_KEY,PROFILE_BACKUP_KEY,PROFILE_EPOCH_KEY],db:LEGACY_PROFILE_REVISION_DB};qa.raw=()=>qa.keys.map(k=>localStorage.getItem(k));qa.hash=async()=>{const [primary,backup,epoch]=qa.raw();return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(JSON.stringify({primary,backup,epoch})))),x=>x.toString(16).padStart(2,"0")).join("")};qa.call=(coins,cancel=false)=>{const a=new AbortController();if(cancel)a.abort();return navigator.locks.request(STORAGE_KEY+":write",()=>withLegacyProfileRevision(()=>{qa.calls++;localStorage.setItem(STORAGE_KEY,JSON.stringify({coins}));localStorage.setItem(PROFILE_BACKUP_KEY,JSON.stringify({coins,backup:true}));localStorage.setItem(PROFILE_EPOCH_KEY,"11111111-1111-4111-8111-111111111111");return coins},a.signal))};qa.receipt=async(value)=>{const db=await new Promise((r,j)=>{const q=indexedDB.open(qa.db);q.onupgradeneeded=()=>q.transaction.abort();q.onsuccess=()=>r(q.result);q.onerror=()=>j(q.error)});try{return await new Promise((r,j)=>{const tx=db.transaction("revision",value===undefined?"readonly":"readwrite");const store=tx.objectStore("revision"),q=value===undefined?store.get("wallet"):store.put(value,"wallet");tx.oncomplete=()=>r(value===undefined?q.result:value);tx.onabort=()=>j(tx.error)})}finally{db.close()}};qa.fail=()=>{qa.originalPut=IDBObjectStore.prototype.put;IDBObjectStore.prototype.put=function(...args){if(this.transaction.db.name===qa.db&&this.name==="revision"&&args[1]==="wallet"){qa.faults++;throw new DOMException("synthetic receipt quota","QuotaExceededError")}return Reflect.apply(qa.originalPut,this,args)}};qa.restore=()=>{IDBObjectStore.prototype.put=qa.originalPut};return true})()');
  return {js};
}
const unavailable=reason=>({status:'unavailable',reason});
const completed=value=>({status:'completed',value});
try{
  browser=await waitForOwnedBrowser(profile,chrome);
  const a=await page();
  eq(await a.js('qa.call(100)'),completed(100),'seed receipt');
  const initial=await a.js('qa.receipt()');
  eq(initial,await a.js('qa.hash()'),'initial receipt exact');
  await a.js('qa.fail()');
  eq(await a.js('qa.call(135)'),unavailable('failed'),'both publication attempts fail after one wallet mutation');
  await a.js('qa.restore()');
  eq(await a.js('qa.faults'),2,'two failed receipt writes');
  eq(await a.js('qa.calls'),2,'wallet callback not retried');
  const changed=await a.js('qa.raw()'),next=await a.js('qa.hash()');
  eq(await a.js('qa.receipt()'),initial,'old receipt retained');
  eq(await a.js('qa.call(900,true)'),{status:'cancelled'},'cancelled retry has no effect');
  eq(await a.js('qa.receipt()'),initial,'cancel leaves receipt');
  const b=await page();
  eq(await b.js('qa.raw()'),changed,'independent document reads exact wallet');
  eq(await b.js('qa.call(999)'),unavailable('stale-revision'),'unexplained mismatch is never automatically accepted');
  eq(await b.js('qa.calls'),0,'fresh document cannot mutate mismatching wallet');
  eq(await b.js('qa.receipt()'),initial,'fresh document cannot rebaseline');
  eq(await a.js('qa.call(999)'),unavailable('stale-revision'),'same document repairs publication without invoking callback');
  eq(await a.js('qa.calls'),2,'reconciliation does not replay mutation');
  eq(await a.js('qa.receipt()'),next,'exact candidate receipt durably repaired');
  eq(await a.js('qa.raw()'),changed,'reconciliation changes no wallet bytes');
  eq(await b.js('qa.call(150)'),completed(150),'independent subsequent write succeeds');
  eq(await b.js('qa.receipt()'),await b.js('qa.hash()'),'subsequent receipt exact');
  const old=await b.js('qa.receipt()');
  await b.js('qa.fail()');
  eq(await b.js('qa.call(160)'),unavailable('failed'),'second interrupted publication');
  await b.js('qa.restore()');
  const candidate=await b.js('qa.raw()');
  await b.js('localStorage.setItem(qa.keys[1],"FOREIGN SYNTHETIC BACKUP")');
  const foreign=await b.js('qa.raw()');
  eq(await b.js('qa.call(999)'),unavailable('stale-revision'),'changed backup invalidates proof');
  eq(await b.js('qa.raw()'),foreign,'foreign bytes preserved');
  eq(await b.js('qa.receipt()'),old,'foreign backup cannot replace receipt');
  eq(await b.js('qa.calls'),2,'no callback on changed postimage');
  await b.js('localStorage.setItem(qa.keys[1],'+JSON.stringify(candidate[1])+')');
  eq(await b.js('qa.call(999)'),unavailable('stale-revision'),'invalidated proof cannot be replayed');
  eq(await b.js('qa.receipt()'),old,'no replayed receipt');
  console.log('BF_LEGACY_REVISION_PUBLICATION_PASS',JSON.stringify({checks,actualIndexedDB:true,actualWebLocks:true,sameDocumentOnly:true,noCallbackReplay:true,foreignDriftRefused:true,freshMismatchRefused:true,syntheticOnly:true}));
}catch(error){console.error('BF_LEGACY_REVISION_PUBLICATION_FAIL',error.stack||String(error));process.exitCode=1}
finally{
  for(const ws of sockets)ws.close();
  try{await cleanupOwnedChrome(profile,prefix,chrome,browser)}catch(error){console.error('QA_OWNED_CLEANUP FAIL',String(error));process.exitCode ||=2}
}
