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
  await js('(async()=>{const {withLegacyProfileRevision,LEGACY_PROFILE_REVISION_DB}=await import("/src/lib/legacyProfileRevision.ts");const {STORAGE_KEY,PROFILE_BACKUP_KEY}=await import("/src/lib/progression.ts");const {PROFILE_EPOCH_KEY}=await import("/src/lib/profileEpoch.ts");const qa=window.qa={calls:0,faults:0,keys:[STORAGE_KEY,PROFILE_BACKUP_KEY,PROFILE_EPOCH_KEY],db:LEGACY_PROFILE_REVISION_DB};qa.raw=()=>qa.keys.map(k=>localStorage.getItem(k));qa.hash=async()=>{const [primary,backup,epoch]=qa.raw();return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(JSON.stringify({primary,backup,epoch})))),x=>x.toString(16).padStart(2,"0")).join("")};qa.call=(coins,cancel=false,mode)=>{const a=new AbortController();if(cancel)a.abort();return navigator.locks.request(STORAGE_KEY+":write",()=>withLegacyProfileRevision(()=>{qa.calls++;localStorage.setItem(STORAGE_KEY,JSON.stringify({coins}));localStorage.setItem(PROFILE_BACKUP_KEY,JSON.stringify({coins,backup:true}));localStorage.setItem(PROFILE_EPOCH_KEY,"11111111-1111-4111-8111-111111111111");return coins},a.signal,mode))};qa.receipt=async(value)=>{const db=await new Promise((r,j)=>{const q=indexedDB.open(qa.db);q.onupgradeneeded=()=>q.transaction.abort();q.onsuccess=()=>r(q.result);q.onerror=()=>j(q.error)});try{return await new Promise((r,j)=>{const tx=db.transaction("revision",value===undefined?"readonly":"readwrite");const store=tx.objectStore("revision"),q=value===undefined?store.get("wallet"):store.put(value,"wallet");tx.oncomplete=()=>r(value===undefined?q.result:value);tx.onabort=()=>j(tx.error)})}finally{db.close()}};qa.fail=(skip=0)=>{qa.putAttempts=0;qa.faults=0;qa.originalPut=IDBObjectStore.prototype.put;IDBObjectStore.prototype.put=function(...args){if(this.transaction.db.name===qa.db&&this.name==="revision"&&args[1]==="wallet"&&++qa.putAttempts>skip){qa.faults++;throw new DOMException("synthetic receipt quota","QuotaExceededError")}return Reflect.apply(qa.originalPut,this,args)}};qa.restore=()=>{IDBObjectStore.prototype.put=qa.originalPut};return true})()');
  await js('(async()=>{const r=await import("/src/lib/legacyProfileRevision.ts"),f=await import("/src/lib/legacyWriteFence.ts");qa.reset=async()=>{await new Promise((resolve,reject)=>{const q=indexedDB.deleteDatabase(qa.db);q.onsuccess=resolve;q.onerror=q.onblocked=reject});localStorage.clear();return true};qa.exists=async()=> (await indexedDB.databases()).some(x=>x.name===qa.db);qa.noop=()=>navigator.locks.request(qa.keys[0]+":write",()=>r.withLegacyProfileRevision(()=>true,undefined,"read-only"));qa.review=r.inspectLegacyRevisionRecovery;qa.confirm=f.reconcileLegacyProfileRevision;return true})()');
  return {js};
}
const unavailable=reason=>({status:'unavailable',reason});
const completed=value=>({status:'completed',value});
try{
  browser=await waitForOwnedBrowser(profile,chrome);
  const a=await page();
  // Real renderer: promise microtasks can run before an overdue timer task.
  // One short synthetic stall, no global clock patch or wallet mutation.
  const deadlineProof=await a.js(`(async()=>{
    const {withTimeout}=await import('/src/lib/withTimeout.ts');
    const resource={};let finish,disposed=0,timerRan=false;
    const pending=new Promise(resolve=>{finish=resolve});
    const result=withTimeout(pending,30,'synthetic deadline',value=>{if(value===resource)disposed++})
      .then(()=> 'accepted',error=>error.name);
    const marker=setTimeout(()=>{timerRan=true},0);
    try{
      const start=performance.now();while(performance.now()-start<45){}
      finish(resource);
      const status=await result;
      return {status,disposed,timerRan};
    }finally{clearTimeout(marker)}
  })()`);
  eq(deadlineProof,{status:'TimeoutError',disposed:1,timerRan:false},'late microtask cannot beat actual deadline');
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
  // First write after upgrade/installation: a receipt failure must not
  // leave a changed wallet with no independent predecessor.
  const c=await page();await c.js('qa.reset()');
  const empty=await c.js('qa.raw()');
  eq(await c.js('qa.noop()'),completed(true),'read-only preflight completes');
  eq(await c.js('qa.exists()'),false,'read-only preflight creates no receipt store');
  eq(await c.js('qa.raw()'),empty,'read-only preflight preserves empty wallet');
  eq(await c.js('qa.call(700,true)'),{status:'cancelled'},'cancelled first write');
  eq(await c.js('qa.exists()'),false,'cancelled first write creates no receipt store');
  await c.js('qa.fail()');
  eq(await c.js('qa.call(100)'),unavailable('failed'),'first preimage publication fails closed');
  await c.js('qa.restore()');
  eq(await c.js('qa.faults'),2,'both bootstrap publication attempts failed');
  eq(await c.js('qa.calls'),0,'bootstrap failure never invokes wallet callback');
  eq(await c.js('qa.raw()'),empty,'bootstrap failure preserves exact wallet');
  eq(await c.js('qa.receipt()'),undefined,'failed bootstrap leaves no invented receipt');
  const d=await page();
  eq(await d.js('qa.call(999)'),unavailable('stale-revision'),'empty existing receipt cannot silently rebaseline');
  eq(await d.js('qa.calls'),0,'independent tab cannot mutate an ambiguous wallet');
  eq(await d.js('qa.receipt()'),undefined,'unreviewed empty store remains empty');
  const review=await d.js('qa.review()');
  eq(review.status,'empty','explicit review shows actual empty wallet');
  eq(await d.js('qa.confirm('+JSON.stringify(review.digest)+')'),true,'explicit exact review recovers existing empty receipt');
  eq(await d.js('qa.raw()'),empty,'explicit bootstrap recovery changes no wallet bytes');
  eq(await d.js('qa.receipt()'),await d.js('qa.hash()'),'explicit recovered receipt is exact');
  // The next isolated fixture faults after a successful initial preimage.
  const f=await page();await f.js('qa.reset()');
  await f.js('(async()=>{const p=await import("/src/lib/progression.ts"),g=await import("/src/lib/game.ts");const initial=p.parseProfile({profileId:"first-write-qa",xp:100,coins:80,workouts:[],creditedWorkoutIds:[],game:{...g.freshGame(),created:true}});localStorage.setItem(qa.keys[0],JSON.stringify(initial));localStorage.setItem(qa.keys[1],JSON.stringify({...initial,coins:70}));return true})()');
  const predecessor=await f.js('qa.hash()');
  await f.js('qa.fail(1)');
  eq(await f.js('qa.call(100)'),unavailable('failed'),'first wallet mutation has failed postimage publication');
  await f.js('qa.restore()');
  eq(await f.js('qa.putAttempts'),3,'one verified preimage plus two failed postimage writes');
  eq(await f.js('qa.faults'),2,'both postimage publications failed');
  eq(await f.js('qa.calls'),1,'first mutation runs exactly once');
  eq(await f.js('qa.receipt()'),predecessor,'initial predecessor remains independently durable');
  const post=await f.js('qa.raw()'),postHash=await f.js('qa.hash()');
  const g=await page();
  eq(await g.js('qa.call(999)'),unavailable('stale-revision'),'fresh tab refuses unconfirmed first postimage');
  eq(await g.js('qa.calls'),0,'fresh tab cannot replay first mutation');
  eq(await g.js('qa.raw()'),post,'fresh refusal preserves exact first postimage');
  eq(await f.js('qa.call(999)'),unavailable('stale-revision'),'same document repairs first publication without callback');
  eq(await f.js('qa.calls'),1,'first callback is not repeated during repair');
  eq(await f.js('qa.receipt()'),postHash,'exact first postimage published after recovery');
  eq(await f.js('qa.raw()'),post,'first publication recovery leaves wallet unchanged');
  eq(await g.js('qa.call(150)'),completed(150),'subsequent ordinary mutation resumes');
  // Real non-cooperating receipt deletion between inventory and open.
  // This is the owned synthetic origin only, never the owner's browser.
  const h=await page(), beforeLoss=await h.js('qa.raw()');
  eq(await h.js('qa.exists()'),true,'receipt exists before controlled deletion');
  const loss=await h.js(`(async()=>{
    const factory=indexedDB, descriptor=Object.getOwnPropertyDescriptor(factory,'databases');
    const native=factory.databases.bind(factory);
    let injected=false;
    Object.defineProperty(factory,'databases',{configurable:true,value:async()=>{
      const inventory=await native();
      if(injected||!inventory.some(row=>row.name===qa.db))throw Error('missing deletion fixture');
      injected=true;
      await new Promise((resolve,reject)=>{
        const request=factory.deleteDatabase(qa.db);
        request.onsuccess=resolve;request.onerror=request.onblocked=reject;
      });
      return inventory;
    }});
    try{return {result:await qa.call(777),injected}}
    finally{if(descriptor)Object.defineProperty(factory,'databases',descriptor);else delete factory.databases}
  })()`);
  eq(loss,{result:unavailable('failed'),injected:true},'contradictory open refuses to replace an observed receipt');
  eq(await h.js('qa.calls'),0,'receipt loss does not invoke wallet callback');
  eq(await h.js('qa.raw()'),beforeLoss,'receipt loss preserves exact wallet bytes');
  eq(await h.js('qa.exists()'),false,'unexpected upgrade did not recreate deleted receipt');
  eq(await h.js('qa.call(888)'),unavailable('stale-revision'),'same document cannot bootstrap after observed loss');
  eq(await h.js('qa.calls'),0,'retry after observed loss never invokes wallet callback');
  eq(await h.js('qa.raw()'),beforeLoss,'retry leaves primary backup and epoch exact');
  eq(await h.js('qa.exists()'),false,'retry creates no replacement receipt');
  // Inject only an unresolved Web Crypto response in an owned synthetic
  // document. The actual IndexedDB and Web Locks implementations stay real.
  async function digestHold(target){
    await target.js(`(()=>{
      const subtle=crypto.subtle, native=subtle.digest.bind(subtle);
      const descriptor=Object.getOwnPropertyDescriptor(subtle,'digest');
      qa.holdDigest=at=>{
        let calls=0,release;
        const gate=new Promise(resolve=>{release=resolve});
        qa.digestHeld=false;qa.digestFlight=null;
        Object.defineProperty(subtle,'digest',{configurable:true,value:(...args)=>{
          if(++calls!==at)return native(...args);
          qa.digestHeld=true;
          return qa.digestFlight=(async()=>{const bytes=await native(...args);await gate;return bytes})();
        }});
        qa.releaseDigest=async()=>{
          if(descriptor)Object.defineProperty(subtle,'digest',descriptor);else delete subtle.digest;
          release();await qa.digestFlight;await Promise.resolve();return true;
        };
        return true;
      };
      return true;
    })()`);
  }
  const i=await page();await i.js('qa.reset()');await digestHold(i);
  eq(await i.js('qa.call(200)'),completed(200),'digest timeout fixture has exact predecessor');
  const digestBefore=await i.js('qa.receipt()'),walletBefore=await i.js('qa.raw()');
  eq(digestBefore,await i.js('qa.hash()'),'predecessor independently verified');
  const lockAvailable='navigator.locks.request(qa.keys[0]+":write",{ifAvailable:true},lock=>!!lock)';
  eq(await i.js('qa.holdDigest(1)'),true,'hold preimage hash response');
  eq(await i.js('qa.call(225)'),unavailable('failed'),'preimage hash deadline fails closed');
  eq(await i.js('qa.digestHeld'),true,'fault reached actual preimage hash');
  eq(await i.js('qa.calls'),1,'preimage timeout invokes no callback');
  eq(await i.js('qa.raw()'),walletBefore,'preimage timeout preserves all wallet bytes');
  eq(await i.js('qa.receipt()'),digestBefore,'preimage timeout preserves receipt');
  eq(await i.js(lockAvailable),true,'preimage timeout releases actual Web Lock');
  eq(await i.js('qa.releaseDigest()'),true,'late preimage response delivered');
  eq(await i.js('qa.raw()'),walletBefore,'late preimage cannot resume cancelled operation');
  eq(await i.js('qa.receipt()'),digestBefore,'late preimage cannot publish receipt');
  eq(await i.js('qa.call(225)'),completed(225),'new ordinary operation can succeed');
  eq(await i.js('qa.calls'),2,'new ordinary operation runs exactly once');
  const postPredecessor=await i.js('qa.receipt()');
  eq(postPredecessor,await i.js('qa.hash()'),'new predecessor exact');
  eq(await i.js('qa.holdDigest(2)'),true,'hold postimage hash response');
  eq(await i.js('qa.call(250)'),unavailable('failed'),'postimage hash deadline reports failed publication');
  eq(await i.js('qa.digestHeld'),true,'fault reached actual postimage hash');
  eq(await i.js('qa.calls'),3,'postimage timeout does not repeat callback');
  const hashPendingWallet=await i.js('qa.raw()');
  eq(JSON.parse(hashPendingWallet[0]).coins,250,'postimage remains available for explicit review');
  eq(await i.js('qa.receipt()'),postPredecessor,'postimage timeout keeps independent predecessor');
  eq(await i.js(lockAvailable),true,'postimage timeout releases actual Web Lock');
  eq(await i.js('qa.releaseDigest()'),true,'late postimage response delivered');
  eq(await i.js('qa.receipt()'),postPredecessor,'late postimage cannot publish receipt');
  eq(await i.js('qa.call(999)'),unavailable('stale-revision'),'unconfirmed postimage cannot authorize a new mutation');
  eq(await i.js('qa.calls'),3,'retry never repeats wallet callback');
  eq(await i.js('qa.raw()'),hashPendingWallet,'unconfirmed postimage bytes preserved');
  eq(await i.js('qa.receipt()'),postPredecessor,'retry preserves independent predecessor');
  const j=await page();await j.js('qa.reset()');await digestHold(j);
  eq(await j.js('qa.holdDigest(1)'),true,'hold read-only review hash response');
  eq(await j.js('qa.review()'),null,'review deadline returns no unverified snapshot');
  eq(await j.js('qa.releaseDigest()'),true,'late review response delivered');
  eq(await j.js('qa.exists()'),false,'read-only review timeout creates no receipt storage');
  // Native transaction aborts before wallet admission. The actual browser
  // dispatches the request error and terminal abort; no synthetic receipt.
  async function installAbortReadProbe(client){
  await client.js(`(()=>{
    const proto=IDBObjectStore.prototype, descriptor=Object.getOwnPropertyDescriptor(proto,'get');
    const native=descriptor.value;
    qa.abortPreimageReads=async(coins,count,drift=false,positions=null)=>{
      let reads=0,aborts=0;
      Object.defineProperty(proto,'get',{...descriptor,value:function(...args){
        const request=Reflect.apply(native,this,args);
        if(this.transaction.db.name===qa.db&&this.name==='revision'&&args[0]==='wallet'){
          reads++;
          if(aborts<count&&(!positions||positions.includes(reads))){
            aborts++;this.transaction.abort();
            if(drift)localStorage.setItem(qa.keys[1],'FOREIGN SYNTHETIC READ DRIFT');
          }
        }
        return request;
      }});
      try{return {result:await qa.call(coins),reads,aborts}}
      finally{Object.defineProperty(proto,'get',descriptor)}
    };
    return true;
  })()`);
  }
  const k=await page();await k.js('qa.reset()');await installAbortReadProbe(k);
  eq(await k.js('qa.abortPreimageReads(300,1)'),{result:completed(300),reads:4,aborts:1},'confirmed initial read abort retries before first durable receipt');
  eq(await k.js('qa.calls'),1,'first read retry invokes exactly one wallet callback');
  eq(JSON.parse((await k.js('qa.raw()'))[0]).coins,300,'first read retry preserves exact mutation');
  eq(await k.js('qa.receipt()'),await k.js('qa.hash()'),'first retry receipt independently exact');
  eq(await k.js('qa.abortPreimageReads(350,1)'),{result:completed(350),reads:3,aborts:1},'confirmed established receipt read abort retries once');
  eq(await k.js('qa.calls'),2,'established read retry invokes exactly one new callback');
  eq(JSON.parse((await k.js('qa.raw()'))[0]).coins,350,'established mutation exact');
  const readBefore=await k.js('qa.raw()'),readReceipt=await k.js('qa.receipt()');
  eq(readReceipt,await k.js('qa.hash()'),'established retry receipt independently exact');
  eq(await k.js('qa.abortPreimageReads(400,2)'),{result:unavailable('failed'),reads:2,aborts:2},'persistent native read abort refuses admission');
  eq(await k.js('qa.calls'),2,'persistent read abort invokes no callback');
  eq(await k.js('qa.raw()'),readBefore,'persistent read abort preserves all wallet bytes');
  eq(await k.js('qa.receipt()'),readReceipt,'persistent read abort preserves receipt');
  eq(await k.js('qa.abortPreimageReads(450,1,true)'),{result:unavailable('stale-revision'),reads:1,aborts:1},'foreign drift vetoes read retry');
  eq(await k.js('qa.calls'),2,'foreign drift invokes no callback');
  eq(await k.js('qa.raw()'),[readBefore[0],'FOREIGN SYNTHETIC READ DRIFT',readBefore[2]],'foreign drift remains untouched');
  eq(await k.js('qa.receipt()'),readReceipt,'foreign drift cannot replace independent receipt');
  // A native abort of the first committed preimage's read-back must not
  // repeat its put or admit an unverified wallet callback.
  const l=await page();await l.js('qa.reset()');await installAbortReadProbe(l);
  eq(await l.js('qa.abortPreimageReads(500,1,false,[2])'),{result:completed(500),reads:4,aborts:1},'confirmed bootstrap read-back abort retries exactly once');
  eq(await l.js('qa.calls'),1,'bootstrap read-back retry admits exactly one callback');
  eq(JSON.parse((await l.js('qa.raw()'))[0]).coins,500,'first mutation preserved');
  eq(await l.js('qa.receipt()'),await l.js('qa.hash()'),'postimage independently verified after bootstrap read-back retry');
  for(const [positions,label] of [[[2,3],'persistent bootstrap read-back abort'],[[1,3],'shared admission read retry budget']]){
    const client=await page();await client.js('qa.reset()');await installAbortReadProbe(client);
    const before=await client.js('qa.raw()'),digest=await client.js('qa.hash()');
    eq(await client.js('qa.abortPreimageReads(600,2,false,'+JSON.stringify(positions)+')'),{result:unavailable('failed'),reads:3,aborts:2},label+' refuses admission');
    eq(await client.js('qa.calls'),0,label+' invokes no callback');
    eq(await client.js('qa.raw()'),before,label+' preserves the exact wallet');
    eq(await client.js('qa.receipt()'),digest,label+' preserves the committed preimage receipt');
  }
  const o=await page();await o.js('qa.reset()');await installAbortReadProbe(o);
  const bootstrapBefore=await o.js('qa.raw()'),bootstrapDigest=await o.js('qa.hash()');
  eq(await o.js('qa.abortPreimageReads(700,1,true,[2])'),{result:unavailable('stale-revision'),reads:2,aborts:1},'bootstrap read-back drift refuses retry');
  eq(await o.js('qa.calls'),0,'bootstrap drift invokes no callback');
  eq(await o.js('qa.raw()'),[bootstrapBefore[0],'FOREIGN SYNTHETIC READ DRIFT',bootstrapBefore[2]],'bootstrap drift stays untouched');
  eq(await o.js('qa.receipt()'),bootstrapDigest,'bootstrap drift cannot replace preimage receipt');

  // Exercise the real authority wrapper, not just its lower revision layer.
  // Hold delivery of one native inventory snapshot; all subsequent reads,
  // Web Locks, strict IDB writes and receipt verification remain native.
  const authority=await page();await authority.js('qa.reset()');
  eq(await authority.js(`(async()=>{
    const {withLegacyProfileWriteLock}=await import('/src/lib/legacyWriteFence.ts');
    const factory=indexedDB,native=factory.databases;
    const descriptor=Object.getOwnPropertyDescriptor(factory,'databases');
    qa.guardCalls=0;
    qa.guardCall=(coins,signal)=>withLegacyProfileWriteLock(()=>{
      qa.guardCalls++;
      localStorage.setItem(qa.keys[0],JSON.stringify({coins}));
      localStorage.setItem(qa.keys[1],JSON.stringify({coins,backup:true}));
      localStorage.setItem(qa.keys[2],'11111111-1111-4111-8111-111111111111');
      return coins;
    },{signal});
    qa.startAuthority=async coins=>{
      let release,started,calls=0,nativeFlight;
      const gate=new Promise(resolve=>{release=resolve});
      const invoked=new Promise(resolve=>{started=resolve});
      qa.authorityController=new AbortController();
      Object.defineProperty(factory,'databases',{configurable:true,value:function(...args){
        const read=Reflect.apply(native,this,args);
        if(++calls!==1)return read;
        nativeFlight=Promise.resolve(read).then(async rows=>{await gate;return rows});
        started(true);return nativeFlight;
      }});
      qa.authorityFlight=qa.guardCall(coins,qa.authorityController.signal);
      qa.releaseAuthority=async()=>{
        if(descriptor)Object.defineProperty(factory,'databases',descriptor);else delete factory.databases;
        release();await nativeFlight;await Promise.resolve();return true;
      };
      return invoked;
    };
    return true;
  })()`),true,'install isolated authority delivery fault');
  eq(await authority.js('qa.guardCall(100)'),completed(100),'authority seed through actual guarded writer');
  const authorityBefore=await authority.js('qa.raw()'),authorityReceipt=await authority.js('qa.receipt()');
  eq(authorityReceipt,await authority.js('qa.hash()'),'authority predecessor verified');
  eq(await authority.js('qa.startAuthority(125)'),true,'native authority inventory requested under lock');
  eq(await authority.js(lockAvailable),false,'authority observation holds actual exclusive lock');
  eq(await authority.js('qa.authorityFlight'),unavailable('authority-unknown'),'inventory timeout fails before wallet admission');
  eq(await authority.js('qa.guardCalls'),1,'timed-out authority executes no wallet callback');
  eq(await authority.js('qa.raw()'),authorityBefore,'authority timeout preserves exact wallet');
  eq(await authority.js('qa.receipt()'),authorityReceipt,'authority timeout preserves independent receipt');
  eq(await authority.js(lockAvailable),true,'authority timeout releases actual Web Lock');
  eq(await authority.js('qa.releaseAuthority()'),true,'late native inventory response delivered');
  eq(await authority.js('qa.raw()'),authorityBefore,'late inventory cannot execute the refused mutation');
  eq(await authority.js('qa.receipt()'),authorityReceipt,'late inventory cannot publish a receipt');
  eq(await authority.js('qa.guardCall(125)'),completed(125),'explicit fresh guarded action succeeds');
  eq(await authority.js('qa.guardCalls'),2,'explicit retry invokes exactly one new callback');
  const cancelBefore=await authority.js('qa.raw()'),cancelReceipt=await authority.js('qa.receipt()');
  eq(cancelReceipt,await authority.js('qa.hash()'),'retry receipt independently exact');
  eq(await authority.js('qa.startAuthority(150)'),true,'second native inventory held');
  eq(await authority.js(lockAvailable),false,'cancelled read initially owns actual lock');
  eq(await authority.js('(async()=>{qa.authorityController.abort();return qa.authorityFlight})()'),{status:'cancelled'},'read cancellation settles before native delivery');
  eq(await authority.js('qa.guardCalls'),2,'cancelled read executes no wallet callback');
  eq(await authority.js('qa.raw()'),cancelBefore,'cancelled read preserves wallet');
  eq(await authority.js('qa.receipt()'),cancelReceipt,'cancelled read preserves receipt');
  eq(await authority.js(lockAvailable),true,'cancellation releases real lock before native delivery');
  eq(await authority.js('qa.guardCall(150)'),completed(150),'new guarded mutation succeeds before old inventory delivery');
  eq(await authority.js('qa.guardCalls'),3,'only new operation executed');
  const cancelAfter=await authority.js('qa.raw()'),afterReceipt=await authority.js('qa.receipt()');
  eq(afterReceipt,await authority.js('qa.hash()'),'new mutation exact independent receipt');
  eq(await authority.js('qa.releaseAuthority()'),true,'old cancelled inventory finally delivered');
  eq(await authority.js('qa.raw()'),cancelAfter,'cancelled late inventory cannot change later wallet');
  eq(await authority.js('qa.receipt()'),afterReceipt,'cancelled late inventory cannot change later receipt');
  eq(await authority.js('qa.guardCalls'),3,'late delivery never replays callback');
  // Only this disposable origin contains the deliberately damaged marker.
  // Losing it after cancelling a read must not reopen an observed authority.
  eq(await authority.js(`(async()=>{
    const {PROFILE_REPLACEMENT_MARKER_KEY:key}=await import('/src/lib/progression.ts');
    qa.retirementKey=key;
    localStorage.setItem(key,'{"format":"bodyforge-legacy-retired"}');
    return localStorage.getItem(key)==='{"format":"bodyforge-legacy-retired"}';
  })()`),true,'synthetic retirement marker installed');
  eq(await authority.js('qa.startAuthority(175)'),true,'retirement evidence precedes held inventory');
  eq(await authority.js(lockAvailable),false,'retirement observation owns real Web Lock');
  eq(await authority.js('(async()=>{qa.authorityController.abort();return qa.authorityFlight})()'),{status:'cancelled'},'retirement observation cancelled');
  eq(await authority.js(lockAvailable),true,'retirement cancellation releases real lock');
  eq(await authority.js('(localStorage.removeItem(qa.retirementKey),localStorage.getItem(qa.retirementKey)===null)'),true,'synthetic retirement evidence lost');
  eq(await authority.js('qa.guardCall(175)'),unavailable('authority-unknown'),'cancelled retirement cannot authorize a later mutation');
  eq(await authority.js('qa.releaseAuthority()'),true,'late cancelled inventory delivered after evidence loss');
  eq(await authority.js('qa.guardCall(175)'),unavailable('authority-unknown'),'late delivery cannot reopen fenced authority');
  eq(await authority.js('qa.guardCalls'),3,'observed retirement admits no further callback');
  eq(await authority.js('qa.raw()'),cancelAfter,'retirement cancellation preserves exact wallet');
  eq(await authority.js('qa.receipt()'),afterReceipt,'retirement cancellation preserves exact independent receipt');

  console.log('BF_LEGACY_REVISION_PUBLICATION_PASS',JSON.stringify({checks,actualIndexedDB:true,actualWebLocks:true,actualDeadlineRefused:true,sameDocumentOnly:true,noCallbackReplay:true,foreignDriftRefused:true,freshMismatchRefused:true,syntheticOnly:true,readOnlyNoCreate:true,bootstrapFailureNoMutation:true,emptyStoreRequiresReview:true,firstPostimageRecovery:true,observedReceiptLossRefused:true,sameDocumentRebootstrapRefused:true,preimageDigestTimeoutRefused:true,postimageDigestTimeoutUnconfirmed:true,lateDigestIgnored:true,reviewDigestTimeoutRefused:true,confirmedPreimageReadAbortRetried:true,persistentPreimageReadAbortRefused:true,preimageReadDriftRefused:true,confirmedBootstrapReadBackAbortRetried:true,admissionReadRetryBudgetBounded:true,bootstrapReadBackDriftRefused:true,authorityInventoryTimeoutRefused:true,authorityExplicitRetryOnce:true,cancelledAuthorityReleasesLock:true,lateCancelledAuthorityIgnored:true,cancelledRetirementRemainsFenced:true}));
}catch(error){console.error('BF_LEGACY_REVISION_PUBLICATION_FAIL',error.stack||String(error));process.exitCode=1}
finally{
  for(const ws of sockets)ws.close();
  try{await cleanupOwnedChrome(profile,prefix,chrome,browser)}catch(error){console.error('QA_OWNED_CLEANUP FAIL',String(error));process.exitCode ||=2}
}
