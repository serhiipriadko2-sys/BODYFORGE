// Real Chrome/IndexedDB and shared candidate UI in disposable browsers only.
// Never imports owner data or opens the physical camera.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import { createTowerSquatFixture } from './tower-squat-fixture.mjs';
import { requireDevOrigin, waitForOwnedBrowser, newOwnedPage, closeOwnedPage, cleanupOwnedChrome } from './owned-chrome.mjs';

const origin=process.env.BODYFORGE_QA_ORIGIN || 'http://127.0.0.1:5173';
await requireDevOrigin(origin);
const prefix='bf-profile-transaction-';
const profile=fs.mkdtempSync(path.join(os.tmpdir(),prefix));
const chrome=spawn(process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',[
  '--headless=new','--disable-webgl','--disable-background-networking','--disable-component-update','--no-proxy-server',
  '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1','--no-first-run','--no-default-browser-check',
  '--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--remote-allow-origins=*',
  '--remote-debugging-address=127.0.0.1','--remote-debugging-port=0','--user-data-dir='+profile,'about:blank'
],{stdio:'ignore'});
let browser,assertions=0;
const clients=new Set();
const check=(condition,label)=>{assert.ok(condition,label);assertions++};
const equal=(actual,expected,label)=>{assert.deepEqual(actual,expected,label);assertions++};
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function until(fn,label,attempts=200){for(let i=0;i<attempts;i++){if(await fn())return;await delay(50)}throw Error('TIMEOUT '+label)}
async function newTab(allowAuxiliary=false){
  const target=await newOwnedPage(browser);
  const ws=new WebSocket(target.webSocketDebuggerUrl);
  const pending=new Map(), listeners=new Map();
  let seq=0;
  clients.add(ws);
  await new Promise((resolve,reject)=>{ws.addEventListener('open',resolve,{once:true});ws.addEventListener('error',reject,{once:true})});
  ws.addEventListener('message',e=>{
    const m=JSON.parse(e.data.toString());
    if(pending.has(m.id)){const f=pending.get(m.id);pending.delete(m.id);f(m)}
    if(listeners.has(m.method))listeners.get(m.method)(m.params);
  });
  const cdp=(method,params={})=>new Promise((resolve,reject)=>{
    const id=++seq,timer=setTimeout(()=>{pending.delete(id);reject(Error('CDP timeout '+method))},15000);
    pending.set(id,m=>{clearTimeout(timer);m.error?reject(Error(JSON.stringify(m.error))):resolve(m.result)});
    ws.send(JSON.stringify({id,method,params}));
  });
  const js=async expression=>{
    const out=await cdp('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
    if(out.exceptionDetails)throw Error(out.exceptionDetails.exception?.description??out.exceptionDetails.text);
    return out.result.value;
  };
  await cdp('Page.enable');
  await cdp('Fetch.enable',{patterns:[{urlPattern:origin+'/?profile-transaction-qa=*',resourceType:'Document',requestStage:'Request'}]});
  listeners.set('Fetch.requestPaused',({requestId})=>{
    void cdp('Fetch.fulfillRequest',{requestId,responseCode:200,responseHeaders:[{name:'Content-Type',value:'text/html; charset=utf-8'}],
      body:Buffer.from('<!doctype html><title>Isolated BODYFORGE profile transaction QA</title>').toString('base64')});
  });
  await cdp('Page.navigate',{url:origin+'/?profile-transaction-qa='+target.id});
  await until(async()=>await js('location.origin')===origin,'same-origin disposable page');
  await js('(async()=>{window.api={...await import("/src/lib/profileTransactionStore.ts"),...await import("/src/lib/profilePartitionStore.ts"),...await import("/src/lib/profileTransactionCopy.ts"),...await import("/src/lib/profileTransactionOperations.ts"),...await import("/src/lib/profileTransactionMigration.ts"),...await import("/src/lib/profileTransactionSession.ts"),...await import("/src/lib/profileTransactionView.ts"),...await import("/src/lib/profileTransactionController.ts"),...await import("/src/lib/profileTransactionSnapshot.ts"),...await import("/src/lib/progression.ts"),...await import("/src/lib/game.ts"),...await import("/src/lib/workoutJournal.ts")};return true})()');
  // Any unintended legacy storage access is a failure, even a read.
  await js('(()=>{window.legacyCalls=0;const allowAuxiliary='+JSON.stringify(allowAuxiliary)+';for(const key of ["getItem","setItem","removeItem","key","clear"]){const original=Storage.prototype[key];Object.defineProperty(Storage.prototype,key,{configurable:true,value(...args){if(allowAuxiliary&&["getItem","setItem","removeItem"].includes(key)&&typeof args[0]==="string"&&!args[0].startsWith("bodyforge:pilot:v1")&&!args[0].startsWith("bodyforge:experimental-profile:"))return original.apply(this,args);legacyCalls++;throw Error("legacy storage forbidden")}})}const open=indexedDB.open.bind(indexedDB);indexedDB.open=function(name,...args){if(name==="bodyforge:durable-results:v1"){legacyCalls++;throw Error("legacy journal forbidden")}return open(name,...args)};return true})()');
  await js('(()=>{window.mediaStarts=0;window.offlineStarts=0;window.fixtureArmed=false;const m=navigator.mediaDevices,s=navigator.serviceWorker;if(m){const get=m.getUserMedia.bind(m);m.getUserMedia=(c)=>{mediaStarts++;if(!fixtureArmed||c?.audio)return Promise.reject(new DOMException("fixture only","NotAllowedError"));return get(c)}}if(s)Object.defineProperty(s,"register",{configurable:true,value(){offlineStarts++;return Promise.reject(Error("offline registration forbidden"))}});return true})()');
  return {js,cdp,target,async close(){await closeOwnedPage(browser,target);ws.close();clients.delete(ws)}};
}
const q=JSON.stringify;
const select=(tab,name)=>tab.js('window.store=api.createExperimentalProfileStore(indexedDB,'+q(name)+');store.databaseName');
const call=(tab,method,...args)=>tab.js('store.'+method+'('+args.map(q).join(',')+')');
const operation=(tab,method,...args)=>tab.js('api.'+method+'(store,'+args.map(q).join(',')+')');
async function snapshot(tab){
  const read=await call(tab,'read');
  equal(read.status,'ready','authoritative read ready');
  return read.snapshot;
}
const raw=(s,key)=>s.entries.find(e=>e.key===key)?.raw??null;
const KEY='bodyforge:pilot:v1', BACKUP=KEY+':backup', EPOCH=KEY+':epoch', MARKER=KEY+':replace-pending:v1';
const RESULT=KEY+':result:', EVIDENCE='bodyforge:experimental-profile:evidence:';
const player=()=>({profileId:'synthetic-fighter',creditedWorkoutIds:[],xp:0,coins:100,workouts:[],game:{
  created:true,nickname:'DISPOSABLE QA',build:'lean',muscles:{arms:0,core:0,legs:0,back:0},outfit:'base',
  ownedOutfits:['base'],lastLoginDay:null,lastQuestClaimDay:null,highestClearedFloor:0,bestGhost:null}});
const wallet=s=>JSON.parse(raw(s,KEY));
const completion=(sessionId,extra={})=>({schemaVersion:1,profileId:'synthetic-fighter',sessionId,mode:'training',floor:null,
  durationMs:65000,finishedAt:'2026-11-25T10:00:00Z',repetitions:20,...extra});
const terminal=(s,id)=>JSON.parse(raw(s,EVIDENCE+RESULT+encodeURIComponent(id)));
const apiKey=ticket=>'bodyforge:experimental-profile:prepared:'+encodeURIComponent(ticket.session.sessionId);
async function stage(tab,s,result){
  const out=await operation(tab,'stageTransactionalWorkout',s.revision,result);
  equal(out.status,'committed','stage committed');
  equal(out.value.status,'staged','stage acknowledged');
  return snapshot(tab);
}
async function seed(tab,name,entries){
  await select(tab,name);
  const out=await call(tab,'initialize',entries);
  equal(out.status,'committed','explicit initialization');
  return snapshot(tab);
}
try{
  browser=await waitForOwnedBrowser(profile,chrome);
  const a=await newTab(),b=await newTab();
  const dbName=await select(a,'race');await select(b,'race');
  equal(await call(a,'read'),{status:'uninitialized'},'read without database does not auto-seed');
  check(await a.js('(async()=>!(await indexedDB.databases()).some(db=>db.name==='+q(dbName)+'))()'),'read does not create database');
  equal((await call(a,'initialize',[{key:'unrelated',raw:'x'}])).status,'unavailable','invalid seed rejected');
  check(await a.js('(async()=>!(await indexedDB.databases()).some(db=>db.name==='+q(dbName)+'))()'),'invalid seed creates no database');
  const original=JSON.stringify(player(),null,2), fallback=JSON.stringify({...player(),coins:90});
  const initialized=await call(a,'initialize',[{key:BACKUP,raw:fallback},{key:KEY,raw:original}]);
  equal(initialized.status,'committed','valid exact seed committed');
  const first=await snapshot(a);
  equal(raw(first,KEY),original,'primary bytes unmodified on seed');
  equal(raw(first,BACKUP),fallback,'backup bytes unmodified on seed');
  equal(await snapshot(b),first,'independent tab reads exact initial snapshot');
  equal((await call(b,'initialize',[{key:KEY,raw:'{wrong'}])).status,'conflict','second initialization cannot replace existing wallet');
  equal(await snapshot(a),first,'reinitialization does not write');
  let s=first;
  for(let i=0;i<30;i++){
    const p=wallet(s),prev=s;
    const results=await Promise.all([
      operation(a,'saveTransactionalProfile',s.revision,{...p,coins:p.coins+1}),
      operation(b,'saveTransactionalProfile',s.revision,{...p,coins:p.coins+2})
    ]);
    equal(results.map(x=>x.status).sort(),['committed','conflict'],'one transaction wins per concurrent pair');
    const win=results.findIndex(x=>x.status==='committed');
    s=await snapshot(a);
    equal(wallet(s).coins,p.coins+win+1,'winning exact wallet readback');
    equal(JSON.parse(raw(s,BACKUP)).coins,p.coins,'backup is previous wallet');
    equal(await snapshot(b),s,'two pages read same winning bytes');
    check(s.revision!==prev.revision,'mutation advances revision');
    equal(results[win].revision,s.revision,'commit acknowledges own revision');
  }
  console.log('PASS 30 concurrent profile pairs, 30 stale rejections');
  const unchanged=await operation(a,'saveTransactionalProfile',s.revision,wallet(s));
  equal(unchanged.status,'committed','unchanged canonical save acknowledged');
  equal(unchanged.changed,false,'no revision churn for unchanged save');
  equal(await snapshot(b),s,'unchanged save has no side effect');
  const before=s;
  const rejected=await a.js('store.transact('+q(s.revision)+',p=>{p.setItem(api.STORAGE_KEY,"{temporary");return {commit:false,value:"rejected"}})');
  equal(rejected.status,'rejected','draft explicitly rejected');
  equal(await snapshot(b),before,'rejected mutation does not write');
  const thrown=await a.js('store.transact('+q(s.revision)+',p=>{p.setItem(api.STORAGE_KEY,"{temporary");throw Error("fixture failure")})');
  equal(thrown.status,'unavailable','throw rejected');
  equal(await snapshot(b),before,'thrown mutation does not write');
  const abort=await a.js('(async()=>{const c=new AbortController(),put=IDBObjectStore.prototype.put;IDBObjectStore.prototype.put=function(...args){const result=put.apply(this,args);c.abort();return result};try{return await store.transact('+q(s.revision)+',p=>{p.setItem(api.STORAGE_KEY,"{abort");return {commit:true,value:null}},c.signal)}finally{IDBObjectStore.prototype.put=put}})()');
  equal(abort.status,'unavailable','abort after actual put has no success receipt');
  equal(await snapshot(b),before,'aborted actual transaction preserves exact snapshot');
  const noop=await a.js('(async()=>{const put=IDBObjectStore.prototype.put;IDBObjectStore.prototype.put=function(...args){return this.get(args[1])};try{return await store.transact('+q(s.revision)+',p=>{p.setItem(api.STORAGE_KEY,"{no-op");return {commit:true,value:null}})}finally{IDBObjectStore.prototype.put=put}})()');
  equal(noop,{status:'unavailable',reason:'readback'},'no-op put cannot be acknowledged');
  equal(await snapshot(b),before,'no-op put preserves prior exact head');
  const fakeDurability=await a.js('(async()=>{const descriptor=Object.getOwnPropertyDescriptor(IDBTransaction.prototype,"durability");Object.defineProperty(IDBTransaction.prototype,"durability",{configurable:true,get(){return "relaxed"}});try{return await store.transact('+q(s.revision)+',p=>{p.setItem(api.STORAGE_KEY,"{relaxed");return {commit:true,value:null}})}finally{Object.defineProperty(IDBTransaction.prototype,"durability",descriptor)}})()');
  equal(fakeDurability.status,'unavailable','strict durability refusal');
  equal(await snapshot(b),before,'unsupported durability leaves head untouched');
  const aba=await a.js('store.transact('+q(s.revision)+',p=>{p.setItem(api.STORAGE_KEY,"{aba");return {commit:true,value:null}})');
  equal(aba.status,'committed','synthetic A to B');
  const again=await a.js('store.transact('+q(aba.revision)+',p=>{p.setItem(api.STORAGE_KEY,'+q(raw(before,KEY))+');return {commit:true,value:null}})');
  equal(again.status,'committed','synthetic B to A');
  s=await snapshot(b);
  equal(s.entries,before.entries,'ABA exact raw restored');
  check(s.revision!==before.revision,'ABA still has different generation sequence');
  let stale=await b.js('store.transact('+q(before.revision)+',()=>{throw Error("stale callback ran")})');
  equal(stale.status,'conflict','stale ABA revision rejected before callback');
  console.log('PASS reject / throw / actual abort / readback / durability / ABA');

  s=await seed(a,'journal',[{key:KEY,raw:JSON.stringify(player())}]);await select(b,'journal');
  const session=completion('training-one');
  const baseline=raw(s,KEY);
  s=await stage(a,s,session);
  equal(raw(s,KEY),baseline,'staging does not pay reward');
  const e=terminal(s,session.sessionId);
  equal(e.state,'active','stage evidence active');
  equal(e.raw,raw(s,RESULT+session.sessionId),'exact raw result duplicated into immutable evidence');
  equal(e.baseProfileRaw,baseline,'exact stage baseline retained');
  const duplicate=await operation(b,'stageTransactionalWorkout',s.revision,session);
  equal(duplicate.status,'committed','same stage idempotent');
  equal(duplicate.changed,false,'same stage does not rewrite');
  equal((await operation(a,'stageTransactionalWorkout',s.revision,{...session,durationMs:66000})).status,'rejected','different raw under same session ID rejected');
  equal(await snapshot(b),s,'conflicting stage leaves bytes unchanged');
  equal((await operation(a,'saveTransactionalProfile',s.revision,{...wallet(s),coins:999})).status,'rejected','routine wallet change blocked by active result');
  const settled=await Promise.all([operation(a,'settleTransactionalWorkouts',s.revision),operation(b,'settleTransactionalWorkouts',s.revision)]);
  equal(settled.map(x=>x.status).sort(),['committed','conflict'],'one atomic settlement wins');
  const winner=settled.find(x=>x.status==='committed');
  equal(winner.value.status,'saved','settlement acknowledged');
  equal(winner.value.settledSessionIds,[session.sessionId],'settled identity receipt');
  s=await snapshot(b);
  equal([wallet(s).xp,wallet(s).coins,wallet(s).workouts.length],[120,135,1],'exact training payout once');
  equal(raw(s,RESULT+session.sessionId),null,'active record removed only with payout');
  equal(terminal(s,session.sessionId),{...e,state:'settled'},'settled evidence keeps exact original and baseline');
  const replay=await operation(a,'stageTransactionalWorkout',s.revision,session);
  equal([replay.status,replay.changed,replay.value.status],['committed',false,'already-settled'],'settled replay cannot restage');
  const clean=await operation(a,'settleTransactionalWorkouts',s.revision);
  equal([clean.status,clean.changed],['committed',false],'empty reconciliation has no writes');
  equal(await snapshot(a),s,'paid wallet byte-identical after replay');
  const valid=completion('tower-one',{mode:'tower',floor:1});
  const foreign=completion('foreign-one',{profileId:'foreign-fighter'});
  s=await stage(a,s,valid);s=await stage(b,s,foreign);
  const foreignBefore=terminal(s,foreign.sessionId);
  const mixed=await operation(a,'settleTransactionalWorkouts',s.revision);
  equal([mixed.status,mixed.value.status],['committed','mismatch'],'valid subset may settle while unresolved result remains');
  equal(mixed.value.settledSessionIds,[valid.sessionId],'receipt lists only valid settled subset');
  s=await snapshot(b);
  equal([wallet(s).xp,wallet(s).coins,wallet(s).game.highestClearedFloor],[305,200,1],'tower 185 XP 65 coins first clear unchanged');
  equal(terminal(s,foreign.sessionId),foreignBefore,'foreign active evidence unchanged');
  const confirm=await b.js('api.readResultJournal(api.createProfileDraft('+q(s.entries)+')).entries');
  equal(confirm.length,1,'only foreign active result remains');
  equal((await operation(a,'quarantineTransactionalWorkouts',s.revision,[])).status,'rejected','stale quarantine confirmation rejected');
  const quarantine=await operation(b,'quarantineTransactionalWorkouts',s.revision,confirm);
  equal(quarantine.status,'committed','explicit quarantine commits');
  s=await snapshot(a);
  equal(terminal(s,foreign.sessionId),{...foreignBefore,state:'quarantined'},'quarantine preserves immutable original');
  equal((await operation(a,'stageTransactionalWorkout',s.revision,foreign)).value.status,'already-quarantined','tombstone prevents resurrection');
  const plank=completion('plank-one',{exerciseId:'plank',durationMs:31000,repetitions:0,holdSeconds:30});
  s=await stage(a,s,plank);
  const c=await newTab();await select(c,'journal');
  await a.close();
  equal(await snapshot(c),s,'staged completion survives closing originating tab');
  const plankPaid=await operation(c,'settleTransactionalWorkouts',s.revision);
  equal(plankPaid.status,'committed','independent page settles staged plank');
  s=await snapshot(b);
  equal([wallet(s).xp,wallet(s).coins,wallet(s).totals.holdSeconds],[425,235,30],'plank reward and timed total unchanged');
  equal(wallet(s).workouts[0].repetitions,0,'seconds not repetitions');
  console.log('PASS training / tower / plank / duplicate / mixed result / quarantine / independent reopen');

  const broken='{broken original '+String.fromCharCode(0xd800);
  const backup=JSON.stringify(player());
  let recovery=await seed(c,'recovery',[{key:KEY,raw:broken},{key:BACKUP,raw:backup}]);await select(b,'recovery');
  equal((await operation(c,'saveTransactionalProfile',recovery.revision,player())).status,'rejected','damaged primary refuses ordinary save');
  equal(await snapshot(b),recovery,'damaged exact bytes preserved');
  const restored=await operation(b,'recoverTransactionalProfile',recovery.revision,'backup');
  equal(restored.status,'committed','explicit recovery committed');
  recovery=await snapshot(c);
  equal(raw(recovery,KEY+':quarantine:0'),broken,'exact malformed UTF-16 original quarantined');
  equal(wallet(recovery),player(),'backup restored');
  for(const [name,key] of [['pending-marker',MARKER],['invalid-epoch',EPOCH]]){
    const x=await seed(c,name,[{key:KEY,raw:backup},{key,raw:'invalid'}]);
    equal((await operation(c,'saveTransactionalProfile',x.revision,player())).status,'rejected','existing marker/epoch fence preserved');
    equal(await snapshot(c),x,'marker/epoch untouched');
  }
  const old=await c.js('(()=>{let p={...'+q(player())+'};delete p.profileId;delete p.creditedWorkoutIds;const rows=[];for(let i=0;i<65;i++){p=api.addCompletedWorkout(p,65000,new Date("2026-11-25T10:00:00Z"),{sessionId:"legacy-"+i});rows.unshift(p.workouts[0])}delete p.creditedWorkoutIds;return JSON.stringify({...p,workouts:rows})})()');
  const legacy=await seed(c,'legacy-history',[{key:KEY,raw:old}]);
  const prepared=await operation(c,'prepareTransactionalWorkout',legacy.revision,'training');
  equal(prepared.status,'committed','legacy identity adoption');
  const migrated=await snapshot(c);
  equal(wallet(migrated).workouts,JSON.parse(old).workouts,'65 detailed originals retained');
  equal(wallet(migrated).creditedWorkoutIds.length,65,'known identities preserved');
  equal([wallet(migrated).xp,wallet(migrated).coins],[7800,2375],'legacy balance unchanged');
  const pending=await c.js('api.resultJournalEntry('+q(completion('legacy-pending'))+')');
  const unknown=await seed(c,'legacy-pending',[{key:KEY,raw:backup},{key:pending.key,raw:pending.raw}]);
  equal((await operation(c,'settleTransactionalWorkouts',unknown.revision)).status,'rejected','legacy pending without migrated evidence never invented');
  equal(await snapshot(c),unknown,'unmigrated pending original preserved');
  console.log('PASS damaged profile / exact originals / legacy history / unresolved migration fences');

  const migrationDb=await select(c,'migration-copy');
  await select(b,'migration-copy');
  const paidResult=completion('historically-paid');
  const activeResult=completion('durable-active');
  const paidRaw=await c.js('JSON.stringify(api.addCompletedWorkout('+q(player())+',65000,new Date('+q(paidResult.finishedAt)+'),{sessionId:'+q(paidResult.sessionId)+'}),null,2)');
  const paidEntry=await c.js('api.resultJournalEntry('+q(paidResult)+')');
  const activeEntry=await c.js('api.resultJournalEntry('+q(activeResult)+')');
  const malformedKey=RESULT+'opaque-local';
  const quarantinedKey=RESULT+'opaque-durable-quarantine';
  const capture={schemaVersion:1,local:[{key:KEY,raw:paidRaw},{key:BACKUP,raw:backup},
    {key:paidEntry.key,raw:paidEntry.raw},{key:malformedKey,raw:'{opaque active'}],
    durable:[{key:paidEntry.key,raw:paidEntry.raw,baseProfileRaw:backup,state:'settled'},
      {key:activeEntry.key,raw:activeEntry.raw,baseProfileRaw:paidRaw,state:'active'},
      {key:quarantinedKey,raw:'{opaque terminal',baseProfileRaw:null,state:'quarantined'}],
    auxiliary:{avatarLook:null,appearance:'{opaque appearance',manualSteps:null,dailyPlan:null}};
  const captureRaw=JSON.stringify(capture);
  await c.js('window.capture='+q(capture)+';true');
  equal(await c.js('(async()=>{const r=await api.planLegacyProfileTransaction(capture,structuredClone(capture));window.migrationPlan=r.plan;return r.status})()'),'planned','exact legacy observations produce a candidate-only plan');
  equal(await c.js('store.initializeMigration(migrationPlan,capture,"cancel")'),{status:'cancelled'},'cancel does not initialize candidate');
  equal(await c.js('store.initializeMigration({...migrationPlan},capture,"copy")'),{status:'stale-source'},'forged plan refused');
  equal(await c.js('store.initializeMigration(migrationPlan,{...capture,auxiliary:{...capture.auxiliary,appearance:"changed"}},"copy")'),{status:'stale-source'},'changed third observation refused');
  check(await c.js('(async()=>!(await indexedDB.databases()).some(db=>db.name==='+q(migrationDb)+'))()'),'cancelled, forged and stale copies create no database');
  equal(await c.js('store.initializeMigration(migrationPlan,capture,"copy").then(r=>r.status)'),'committed','explicit exact copy initialized');
  let copied=await snapshot(b);
  equal(copied.entries,await c.js('migrationPlan.entries'),'independent page reads entire exact migration plan');
  equal(raw(copied,KEY),paidRaw,'migration keeps original primary bytes');
  equal(raw(copied,BACKUP),backup,'migration keeps original fallback bytes');
  equal(raw(copied,paidEntry.key),null,'proven paid duplicate removed only in candidate');
  equal(terminal(copied,paidResult.sessionId),{schemaVersion:1,...capture.durable[0]},'original settled evidence retained');
  equal(raw(copied,activeEntry.key),activeEntry.raw,'durable active restored without a payment');
  equal(raw(copied,malformedKey),'{opaque active','opaque local pending original preserved');
  equal(JSON.parse(raw(copied,EVIDENCE+malformedKey)).baseProfileRaw,null,'no fabricated baseline for local-only original');
  equal(JSON.parse(raw(copied,EVIDENCE+quarantinedKey)).raw,'{opaque terminal','opaque durable quarantine retained');
  equal(await c.js('JSON.stringify(capture)'),captureRaw,'migration source capture byte-identical');
  equal(await c.js('store.initializeMigration(migrationPlan,capture,"copy").then(r=>r.status)'),'conflict','repeat initialization cannot overwrite');
  const migratedSettlement=await operation(b,'settleTransactionalWorkouts',copied.revision);
  equal([migratedSettlement.status,migratedSettlement.value.status],['committed','invalid'],'valid legacy active settles while opaque pending stays');
  equal(migratedSettlement.value.settledSessionIds,[activeResult.sessionId],'only active valid original newly settled');
  copied=await snapshot(c);
  equal([wallet(copied).xp,wallet(copied).coins,wallet(copied).workouts.length],[240,170,2],'settled duplicate never re-awarded');
  equal(raw(copied,malformedKey),'{opaque active','opaque pending not silently removed');
  const hold=await c.js('api.readResultJournal(api.createProfileDraft('+q(copied.entries)+')).entries');
  equal(hold.length,1,'only malformed pending remains');
  equal((await operation(c,'quarantineTransactionalWorkouts',copied.revision,hold)).status,'committed','explicit opaque quarantine succeeds');
  copied=await snapshot(b);
  equal(raw(copied,malformedKey),null,'active opaque result removed only after preservation');
  equal(JSON.parse(raw(copied,EVIDENCE+malformedKey)).state,'quarantined','opaque terminal evidence preserved');
  equal(await c.js('JSON.stringify(capture)'),captureRaw,'settlement never mutates legacy capture');
  console.log('PASS explicit migration copy / settled proof / active recovery / opaque quarantine / no source writes');

  // Prepared identity survives another wallet revision and independent tabs.
  let bound=await seed(c,'bound-session',[{key:KEY,raw:backup}]);await select(b,'bound-session');
  const preparedBound=await operation(c,'prepareBoundWorkout',bound.revision,'training');
  equal([preparedBound.status,preparedBound.value.status],['committed','ready'],'bound preparation committed');
  const ticket=preparedBound.value.preparation;
  bound=await snapshot(b);
  equal(ticket.baseProfileRaw,backup,'prepared ticket has exact pre-workout baseline');
  const ticketKey=apiKey(ticket);
  equal(JSON.parse(raw(bound,ticketKey)),ticket,'independent tab observes persisted ticket');
  const result={...ticket.session,durationMs:65000,finishedAt:'2026-11-30T12:00:00.000Z',repetitions:20};
  const forged={...ticket,baseProfileRaw:JSON.stringify({...player(),coins:999})};
  equal((await operation(b,'stageBoundWorkout',result,forged)).status,'rejected','forged baseline rejected');
  equal(await snapshot(c),bound,'forged stage zero writes');
  equal((await operation(b,'saveTransactionalProfile',bound.revision,{...player(),coins:110})).status,'committed','independent wallet update');
  const stagedBound=await Promise.all([operation(b,'stageBoundWorkout',result,ticket),operation(c,'stageBoundWorkout',result,ticket)]);
  check(stagedBound.every(x=>x.status==='committed'&&x.value.status==='staged'),'two exact completion appends converge');
  bound=await snapshot(c);
  equal(wallet(bound).coins,110,'append does not overwrite competing wallet');
  equal(raw(bound,ticketKey),null,'ticket consumed atomically with stage');
  equal(terminal(bound,result.sessionId).baseProfileRaw,backup,'original preparation baseline retained');
  equal((await operation(c,'abandonBoundWorkout',ticket)).status,'rejected','abandon cannot erase staged result');
  const settledBound=await operation(b,'settleTransactionalWorkouts',bound.revision);
  equal([settledBound.status,settledBound.value.status],['committed','saved'],'bound result settles');
  bound=await snapshot(c);
  equal([wallet(bound).xp,wallet(bound).coins,wallet(bound).workouts.length],[120,145,1],'bound result pays once on current wallet');
  equal((await operation(c,'stageBoundWorkout',result,ticket)).value.status,'already-settled','bound terminal duplicate');
  equal(await snapshot(b),bound,'terminal retry zero writes');
  console.log('PASS persisted prepared binding / forged rejection / concurrent stage / baseline / one-time settlement');

  // Shared actual application UI, never the default legacy main entry.
  const uiA=await newTab(true),uiB=await newTab(true);
  const initialUi=await seed(uiA,'app-ui',[{key:KEY,raw:JSON.stringify(player())}]);
  await select(uiB,'app-ui');
  async function mountApp(tab){
    await tab.js('(async()=>{const r=(await import("/@react-refresh")).default;r.injectIntoGlobalHook(window);window.$RefreshReg$=()=>{};window.$RefreshSig$=()=>type=>type;window.__vite_plugin_react_preamble_installed__=true;const m=await import("/qa/profile-transaction-app-entry.tsx");window.unmountCandidate=m.mountTransactionalApp(store,window.qaRestoreName,window.qaRestorePacked);return true})()');
    await until(()=>tab.js('!!document.querySelector(".app-shell")'),'shared AppView ready');
  }
  const coins=tab=>tab.js('Number(document.querySelector(".currency-pill strong")?.textContent)');
  async function click(tab,selector){
    await until(()=>tab.js('(()=>{const n=document.querySelector('+q(selector)+');return !!n&&!n.disabled})()'),'enabled '+selector);
    await tab.js('document.querySelector('+q(selector)+').click();true');
  }
  await mountApp(uiA);await mountApp(uiB);
  equal(await coins(uiA),100,'real AppView displays seeded authoritative wallet');
  equal(await coins(uiB),100,'second AppView displays same seed');
  const login='#quests .quest-card:first-child button';
  await click(uiA,login);
  await until(async()=>await coins(uiA)===110,'daily login committed before display');
  await until(()=>uiB.js('document.querySelector("[data-storage-status]")?.dataset.storageStatus==="conflict"'),'other AppView sees revision conflict');
  equal((await snapshot(uiA)).revision===initialUi.revision,false,'UI claim advances authoritative revision');
  await click(uiB,'[data-action=load-latest]');
  await until(async()=>await coins(uiB)===110,'explicit reload opens latest authoritative wallet');
  equal(await uiB.js('document.querySelector('+q(login)+').disabled'),true,'duplicate login disabled after reload');
  await click(uiA,'.mobile-nav button:nth-child(3)');
  const upgrade='.studio-muscle-panel .muscle-card:first-child button';
  const cost=await uiA.js('api.muscleCost(0)');
  await click(uiA,upgrade);
  await until(async()=>await coins(uiA)===110-cost,'muscle upgrade acknowledged');
  await until(()=>uiB.js('document.querySelector("[data-storage-status]")?.dataset.storageStatus==="conflict"'),'purchase invalidates other view');
  const upgraded=await snapshot(uiA);
  equal(wallet(upgraded).game.muscles.arms,1,'real upgrade persisted in IDB');
  equal(wallet(upgraded).coins,110-cost,'exact purchase deduction');
  await click(uiB,'[data-action=load-latest]');
  await until(async()=>await coins(uiB)===110-cost,'other UI reads purchased wallet');
  await click(uiA,'.mobile-nav button:nth-child(6)');
  await until(()=>uiA.js('!!document.querySelector("[data-profile-surface=transaction-candidate]")'),'candidate settings export selected');
  equal(await uiA.js('!!document.querySelector("[data-action=inspect-progress-file]")'),false,'legacy file replacement is not offered');
  await click(uiA,'[data-action=export-session]');
  await until(()=>uiA.js('!!document.querySelector("[data-action=download-session]")'),'authoritative evidence prepared');
  // Capture the real download Blob without writing user files.
  await uiA.js('(()=>{const original=URL.createObjectURL;URL.createObjectURL=function(b){window.candidateExportBlob=b;return original.call(URL,b)};HTMLAnchorElement.prototype.click=function(){};return true})()');
  await click(uiA,'[data-action=download-session]');
  const exported=await uiA.js('candidateExportBlob.text().then(JSON.parse)');
  equal(exported.exportFormat,'bodyforge-transactional-evidence','settings uses distinct exact-evidence format');
  equal(exported.complete,false,'not labeled a restorable backup');
  equal(exported.snapshot,upgraded,'download carries complete exact observed transaction snapshot');
  equal(await uiA.js('legacyCalls'),0,'actual UI A never reads or writes legacy wallet');
  equal(await uiB.js('legacyCalls'),0,'actual UI B never reads or writes legacy wallet');
  await uiA.js('unmountCandidate();true');await uiB.js('unmountCandidate();true');
  await uiA.close();await uiB.close();
  console.log('PASS actual shared AppView / daily claim / purchase / cross-tab conflict / reload / exact evidence export');

  // Complete the actual UI camera path using only the finite synthetic fixture.
  const workoutUi=await newTab(true);
  await seed(workoutUi,'app-workout',[{key:KEY,raw:backup}]);await select(b,'app-workout');
  await workoutUi.cdp('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
  await workoutUi.cdp('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
  await workoutUi.cdp('Page.bringToFront');
  await mountApp(workoutUi);
  const appSource=await (await fetch(origin+'/src/App.tsx',{redirect:'error'})).text();
  const posePaths=[...new Set([...appSource.matchAll(/["'](\/node_modules\/\.vite[^/]*\/deps\/@mediapipe_tasks-vision\.js\?v=[^"']+)["']/g)].map(m=>m[1]))];
  equal(posePaths.length,1,'one optimized pose module on source surface');
  const poseUrl=new URL(posePaths[0],origin);
  equal(poseUrl.origin,origin,'pose module remains local');
  await workoutUi.js(`(async()=>{
    const mp=await import(${q(posePaths[0])}),factory=(${createTowerSquatFixture.toString()});
    window.fixtureArmed=true;window.fixtureTracks=[];window.fixtureModelsClosed=0;
    const native=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia=async(...args)=>{const s=await native(...args);fixtureTracks.push(...s.getTracks());return s};
    mp.FilesetResolver.forVisionTasks=async()=>({});
    mp.PoseLandmarker.createFromOptions=async()=>{
      const f=factory();window.fixture=f;
      return {close(){fixtureModelsClosed++},detectForVideo(video,time){
        const angle=f.sample(time),r=(180-angle)*Math.PI/180;
        const p=Array.from({length:33},()=>({x:.5,y:.5,visibility:0}));
        p[23]={x:.5,y:.30,visibility:.98};p[25]={x:.5,y:.51,visibility:.98};
        p[27]={x:.5+.22*Math.sin(r)/(video.videoWidth/video.videoHeight),y:.51+.22*Math.cos(r),visibility:.98};
        p[11]={x:.46,y:.14,visibility:.98};p[12]={x:.54,y:.14,visibility:.98};
        return {landmarks:[p]};
      }};
    };
    window.abortSettlement=true;window.settlementAborts=0;
    const put=IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put=function(value,key){
      if(abortSettlement&&this.name==='profile'&&key==='head'&&value?.entries?.some(row=>
        row.key.startsWith(${q(EVIDENCE)})&&JSON.parse(row.raw).state==='settled')){
        settlementAborts++;this.transaction.abort();throw new DOMException('fixture settlement abort','AbortError');
      }
      return put.call(this,value,key);
    };
    return true;
  })()`);
  equal(await workoutUi.js('mediaStarts'),0,'no media started before user workout action');
  await click(workoutUi,'.mobile-nav button:nth-child(4)');
  await click(workoutUi,'#tower .forge-solid-button');
  await until(()=>workoutUi.js('!!document.querySelector(".live-tag")'),'synthetic camera active');
  await until(()=>workoutUi.js('document.querySelector("[data-storage-status]")?.dataset.storageStatus==="unavailable"||!!window.fixture?.diagnostics().failure'),'settlement abort after finite synthetic workout',1400);
  const timing=await workoutUi.js('fixture.diagnostics()');
  check(!timing.failure&&timing.cycles>=19&&timing.cycles<=20&&timing.frames>0,'finite timestamp-paced completion');
  check(await workoutUi.js('fixtureTracks.length>0&&fixtureTracks.every(t=>t.readyState==="ended")&&fixtureModelsClosed===1'),'synthetic camera and model released');
  check(await workoutUi.js('settlementAborts===1&&mediaStarts===1'),'one actual aborted settlement after one fake media acquisition');
  let interrupted=await snapshot(b);
  equal([wallet(interrupted).xp,wallet(interrupted).coins,wallet(interrupted).workouts.length],[0,100,0],'aborted settlement never pays');
  const activeRows=interrupted.entries.filter(row=>row.key.startsWith(EVIDENCE));
  equal(activeRows.length,1,'completed original durably staged before aborted settlement');
  const activeRow=JSON.parse(activeRows[0].raw);
  equal(activeRow.state,'active','durable active result remains after abort');
  equal(activeRow.baseProfileRaw,backup,'prepared baseline survives UI failure');
  equal(interrupted.entries.filter(row=>row.key.startsWith('bodyforge:experimental-profile:prepared:')).length,0,'stage consumed preparation exactly once');
  await click(workoutUi,'[data-action=retry-save]');
  await until(()=>workoutUi.js('settlementAborts===2&&!!document.querySelector("[data-storage-status=unavailable]")'),'retry while settlement abort remains enabled');
  equal(await snapshot(b),interrupted,'second actual abort preserves identical authoritative bytes');
  await workoutUi.js('abortSettlement=false;true');
  await click(workoutUi,'[data-action=retry-save]');
  await until(async()=>await coins(workoutUi)===165,'confirmed tower reward displays');
  const paidUi=await snapshot(b);
  equal([wallet(paidUi).xp,wallet(paidUi).coins,wallet(paidUi).game.highestClearedFloor,wallet(paidUi).workouts.length],[185,165,1,1],'exact UI tower payout once');
  const paidRow=JSON.parse(paidUi.entries.find(row=>row.key===activeRows[0].key).raw);
  equal(paidRow,{...activeRow,state:'settled'},'settlement keeps original bytes and preparation baseline');
  await click(workoutUi,'.mobile-nav button:nth-child(2)');
  await until(()=>workoutUi.js('!!document.querySelector("[data-history-index=ready]") && document.querySelector("[data-history-index=ready]").getAttribute("data-history-known")==="1"'),'activity history reads authoritative receipt');
  equal(await workoutUi.js('legacyCalls'),0,'actual workout and activity use no legacy profile reads or writes');
  equal(await workoutUi.js('offlineStarts'),0,'candidate app did not register a service worker');
  await workoutUi.js('unmountCandidate();true');
  await workoutUi.close();
  const reopenedUi=await newTab(true);await select(reopenedUi,'app-workout');await mountApp(reopenedUi);
  equal(await coins(reopenedUi),165,'fresh actual UI reopens paid wallet without seeding');
  equal(await snapshot(reopenedUi),paidUi,'independent reopen neither repays nor mutates completed result');
  equal(await reopenedUi.js('legacyCalls'),0,'reopen avoids legacy stores');
  await reopenedUi.js('unmountCandidate();true');await reopenedUi.close();
  console.log('PASS actual UI synthetic tower / durable stage / actual abort / retry / activity / independent reopen');

  {
  const a=await newTab();
  // V2 is a separate candidate database; v1 remains independently readable.
  const selectPart=(tab,name)=>tab.js('window.store=api.createPartitionedProfileStore(indexedDB,'+q(name)+');store.databaseName');
  const sourceBeforeCopy=await snapshot(b);
  equal(sourceBeforeCopy,paidUi,'v1 paid source stays intact before explicit copy');
  const copyFile=await b.js('api.exportCandidateCopy(store,'+q(sourceBeforeCopy.revision)+')');
  equal(copyFile.status,'ready','quiet v1 snapshot can be exported to candidate copy format');
  const copyName=await selectPart(a,'partition-copy');await selectPart(c,'partition-copy');
  equal(await call(a,'read'),{status:'uninitialized'},'partition read never creates a database');
  check(await a.js('(async()=>!(await indexedDB.databases()).some(db=>db.name==='+q(copyName)+'))()'),'no partition database created by read');
  await a.js('(async()=>{const r=await api.inspectCandidateCopy('+q(copyFile.json)+');window.copyPlan=r.plan;return r.status})()').then(v=>equal(v,'planned','digest and semantic copy inspection'));
  equal(await a.js('store.initializeCopy(copyPlan,"cancel")'),{status:'cancelled'},'cancelled copy no initialization');
  equal(await a.js('store.initializeCopy({...copyPlan},"copy")'),{status:'invalid-plan'},'forged copy plan denied');
  check(await a.js('(async()=>!(await indexedDB.databases()).some(db=>db.name==='+q(copyName)+'))()'),'cancel and forged plan leave no database');
  equal((await a.js('store.initializeCopy(copyPlan,"copy")')).status,'committed','explicit restore into fresh partition');
  const restored=await snapshot(c);
  equal(restored.entries,sourceBeforeCopy.entries,'independent tab reads exact restored originals');
  check(restored.revision!==sourceBeforeCopy.revision,'restore has a new revision generation');
  equal(await snapshot(b),sourceBeforeCopy,'v1 source unchanged after v2 restore');
  equal((await a.js('store.initializeCopy(copyPlan,"copy")')).status,'conflict','existing destination cannot be overwritten');
  equal(await snapshot(c),restored,'repeat restore zero writes');
  equal((await operation(c,'settleTransactionalWorkouts',restored.revision)).changed,false,'restored paid history does not replay');
  equal(await snapshot(a),restored,'settled restore exact bytes unchanged');

  let p2=restored;
  for(let i=0;i<10;i++){
    const p=wallet(p2),before=p2;
    const pair=await Promise.all([
      operation(a,'saveTransactionalProfile',p2.revision,{...p,coins:p.coins+1}),
      operation(c,'saveTransactionalProfile',p2.revision,{...p,coins:p.coins+2})
    ]);
    equal(pair.map(x=>x.status).sort(),['committed','conflict'],'v2 concurrent revision has exactly one winner');
    const win=pair.findIndex(x=>x.status==='committed');p2=await snapshot(a);
    equal(wallet(p2).coins,p.coins+win+1,'v2 winning balance exact');
    equal(JSON.parse(raw(p2,BACKUP)).coins,p.coins,'v2 fallback equals previous wallet');
    equal(await snapshot(c),p2,'independent v2 page sees exact same records');
    check(p2.revision!==before.revision,'v2 revision advances');
    equal(pair[win].revision,p2.revision,'v2 acknowledges committed revision');
  }
  const p2before=p2;
  const aborted=await a.js('(async()=>{const put=IDBObjectStore.prototype.put;let writes=0;IDBObjectStore.prototype.put=function(...args){const result=put.apply(this,args);if(this.name==="records")writes++;if(this.name==="revision"){this.transaction.abort();throw new DOMException("fixture abort","AbortError")}return result};try{const result=await store.transact('+q(p2.revision)+',p=>{p.setItem(api.STORAGE_KEY,"temporary");p.removeItem(api.PROFILE_BACKUP_KEY);return {commit:true,value:null}});return {result,writes}}finally{IDBObjectStore.prototype.put=put}})()');
  equal(aborted.result.status,'unavailable','v2 actual abort after records and head put has no receipt');
  equal(aborted.writes,1,'v2 actually enqueued changed record');
  equal(await snapshot(c),p2before,'v2 abort restores changed and deleted records and revision');
  const noWrite=await a.js('(async()=>{const put=IDBObjectStore.prototype.put;IDBObjectStore.prototype.put=function(...args){if(this.name==="records")return this.get(args[0].key);return put.apply(this,args)};try{return await store.transact('+q(p2.revision)+',p=>{p.setItem(api.STORAGE_KEY,"temporary");return {commit:true,value:null}})}finally{IDBObjectStore.prototype.put=put}})()');
  equal(noWrite,{status:'unavailable',reason:'readback'},'v2 missing record write aborts before acknowledgement');
  equal(await snapshot(c),p2before,'v2 failed readback preserves previous head and records');
  equal((await a.js('store.transact('+q(p2.revision)+',p=>{p.setItem(api.STORAGE_KEY,"rejected");return {commit:false,value:null}})')).status,'rejected','v2 rejected draft');
  equal(await snapshot(c),p2before,'v2 rejected draft has zero writes');
  equal(await snapshot(b),sourceBeforeCopy,'v2 mutations do not alter original v1 source');
  console.log('PASS partitioned v2 copy / explicit restore / 10 competing pairs / atomic abort / exact readback / source retained');

  // Actual settings file flow on v2: export, strict inspection, cancel,
  // explicit copy into a distinct namespace, readback and independent reopen.
  const sourceUi=await newTab(true);await selectPart(sourceUi,'partition-copy');
  const restoreNamespace='partition-ui-restore',destinationName='bodyforge:experimental-profile:v2:'+restoreNamespace;
  await sourceUi.js('window.qaRestoreName='+q(restoreNamespace)+';true');
  await mountApp(sourceUi);
  equal(await coins(sourceUi),wallet(p2before).coins,'actual v2 AppView opens correct wallet');
  await click(sourceUi,'.mobile-nav button:nth-child(6)');
  await click(sourceUi,'[data-action=prepare-candidate-copy]');
  await until(()=>sourceUi.js('!!document.querySelector("[data-action=download-candidate-copy]")'),'copy ready for separate download click');
  await sourceUi.js('(()=>{const original=URL.createObjectURL;URL.createObjectURL=function(b){window.verifiedCopyBlob=b;return original.call(URL,b)};HTMLAnchorElement.prototype.click=function(){};return true})()');
  await click(sourceUi,'[data-action=download-candidate-copy]');
  check(await sourceUi.js('verifiedCopyBlob instanceof Blob'),'actual download uses local JSON Blob');
  const targetAbsent=()=>sourceUi.js('(async()=>!(await indexedDB.databases()).some(db=>db.name==='+q(destinationName)+'))()');
  async function pickCopy(tamper){
    return sourceUi.js(`(async()=>{
      const payload=${tamper?'JSON.stringify({...JSON.parse(await verifiedCopyBlob.text()),sha256:"0".repeat(64)})':'verifiedCopyBlob'};
      const input=document.querySelector('[data-action=inspect-candidate-copy]'),dt=new DataTransfer();
      dt.items.add(new File([payload],'candidate.json',{type:'application/json'}));input.files=dt.files;
      input.dispatchEvent(new Event('change',{bubbles:true}));return true;
    })()`);
  }
  await pickCopy(true);
  await until(()=>sourceUi.js('(()=>{const p=document.querySelector("[data-candidate-copy-state]");return p?.querySelector("[role=status]")?.textContent.includes("не прошёл проверку")})()'),'tampered file rejected in actual UI');
  equal(await sourceUi.js('!!document.querySelector("[data-action=confirm-candidate-copy]")'),false,'tampered file offers no restore');
  check(await targetAbsent(),'tampered file makes no target DB');
  await pickCopy(false);
  await until(()=>sourceUi.js('!!document.querySelector("[data-action=confirm-candidate-copy]")'),'valid file offers separate explicit copy');
  check(await targetAbsent(),'inspection alone creates no target DB');
  await click(sourceUi,'[data-action=cancel-candidate-copy]');
  equal(await sourceUi.js('!!document.querySelector("[data-action=confirm-candidate-copy]")'),false,'cancel removes confirmation');
  check(await targetAbsent(),'cancel creates no target DB');
  await pickCopy(false);
  await click(sourceUi,'[data-action=confirm-candidate-copy]');
  await until(()=>sourceUi.js('!!document.querySelector("[data-candidate-copy-state=verified]")'),'actual restore readback verified');
  await selectPart(c,restoreNamespace);
  const targetSnapshot=await snapshot(c);
  equal(targetSnapshot.entries,p2before.entries,'separate UI restore exact originals independently read');
  check(targetSnapshot.revision!==p2before.revision,'separate UI restore new generation');
  equal(await snapshot(sourceUi),p2before,'source UI database unchanged');
  equal(await sourceUi.js('legacyCalls'),0,'actual copy UI never accesses legacy profile stores');
  await sourceUi.js('unmountCandidate();true');await sourceUi.close();
  const restoredUi=await newTab(true);await selectPart(restoredUi,restoreNamespace);await mountApp(restoredUi);
  equal(await coins(restoredUi),wallet(p2before).coins,'fresh v2 UI reopens verified target');
  equal(await snapshot(restoredUi),targetSnapshot,'opening verified copy does not replay rewards');
  equal(await restoredUi.js('legacyCalls'),0,'restored UI avoids legacy wallet');
  await restoredUi.js('unmountCandidate();true');await restoredUi.close();
  console.log('PASS actual v2 settings / copy Blob / tamper rejection / cancel / explicit restore / fresh UI reopen');

  // Interrupted preparations must never consume the open-ticket limit
  // forever, or be deleted on an assumed timeout. Only explicit parking.
  const prepName='partition-preparation-recovery';
  await selectPart(a,prepName);await selectPart(c,prepName);
  const prepInitial=await call(a,'initialize',[{key:KEY,raw:backup}]);
  equal(prepInitial.status,'committed','preparation recovery fixture initialized');
  const filled=await a.js(`(async()=>{
    let revision=${q(prepInitial.revision)};
    for(let i=0;i<32;i++){
      const r=await api.prepareBoundWorkout(store,revision,'training');
      if(r.status!=='committed'||r.value.status!=='ready')throw Error('prepare '+i+' '+JSON.stringify(r));
      revision=r.revision;
    }
    const limit=await api.prepareBoundWorkout(store,revision,'training');
    return {revision,status:limit.status,reason:limit.value?.status};
  })()`);
  equal([filled.status,filled.reason],['rejected','preparation-limit'],'32-ticket limit returns distinct recoverable status');
  const filledSnapshot=await snapshot(c);
  equal(filledSnapshot.revision,filled.revision,'limit rejection has zero revision change');
  const openRows=filledSnapshot.entries.filter(r=>r.key.startsWith('bodyforge:experimental-profile:prepared:'));
  equal(openRows.length,32,'independent tab observes all 32 exact open tickets');
  const openTicket=JSON.parse(openRows[0].raw),parkedKey='bodyforge:experimental-profile:parked:'+encodeURIComponent(openTicket.session.sessionId);
  equal(wallet(filledSnapshot).coins,100,'uncompleted tickets do not pay');
  const capController=await a.js('(async()=>{const controller=new api.TransactionalProfileController(store);await controller.reload();const before=controller.getSnapshot();const started=await controller.beginWorkout("training");const after=controller.getSnapshot();return {before:before.status,after:after.status,started,open:after.openPreparations.length,revision:after.revision}})()');
  equal(capController,{before:'ready',after:'ready',started:null,open:32,revision:filled.revision},'actual controller keeps settings accessible at preparation capacity');
  equal(await snapshot(c),filledSnapshot,'controller limit refusal has zero writes');
  const failedPark=await a.js('(async()=>{const put=IDBObjectStore.prototype.put;let attempted=0;IDBObjectStore.prototype.put=function(value,...args){const result=put.call(this,value,...args);if(this.name==="records"&&value.key.startsWith("bodyforge:experimental-profile:parked:")){attempted++;this.transaction.abort();throw new DOMException("park fault","QuotaExceededError")}return result};try{const result=await api.parkBoundWorkout(store,'+q(filled.revision)+','+q(openTicket)+');return {status:result.status,attempted}}finally{IDBObjectStore.prototype.put=put}})()');
  equal(failedPark,{status:'unavailable',attempted:1},'injected abort during actual parking transaction is not acknowledged');
  equal(await snapshot(c),filledSnapshot,'aborted park retains all original records and wallet');

  const parkUi=await newTab(true);await selectPart(parkUi,prepName);await mountApp(parkUi);
  await click(parkUi,'.mobile-nav button:nth-child(6)');
  await until(()=>parkUi.js('document.querySelector("[data-open-preparations]")?.dataset.openPreparations==="32"'),'actual settings exposes all unresolved tickets at capacity');
  await click(parkUi,'[data-action=select-park-preparation]');
  check(await parkUi.js('!!document.querySelector("[data-action=confirm-park-preparation]")'),'parking requires separate confirmation');
  await click(parkUi,'[data-action=cancel-park-preparation]');
  equal(await parkUi.js('!!document.querySelector("[data-action=confirm-park-preparation]")'),false,'cancel closes parking confirmation');
  equal(await snapshot(c),filledSnapshot,'cancel leaves all open tickets byte-identical');
  await click(parkUi,'[data-action=select-park-preparation]');
  await click(parkUi,'[data-action=confirm-park-preparation]');
  await until(()=>parkUi.js('document.querySelector("[data-open-preparations]")?.dataset.openPreparations==="31"&&document.querySelector("[data-parked-preparations]")?.dataset.parkedPreparations==="1"'),'parking readback reflected in actual settings');
  const parked=await snapshot(c);
  equal(raw(parked,openRows[0].key),null,'open slot released');
  equal(raw(parked,parkedKey),openRows[0].raw,'parked exact original persists');
  equal(raw(parked,KEY),raw(filledSnapshot,KEY),'parking never changes wallet');
  equal((await operation(a,'parkBoundWorkout',filled.revision,openTicket)).status,'conflict','stale parking decision never rebases');
  equal(await snapshot(a),parked,'stale park has zero writes');
  equal(await parkUi.js('legacyCalls'),0,'actual parking UI avoids legacy profile stores');
  await parkUi.js('unmountCandidate();true');await parkUi.close();

  const newTicket=await operation(a,'prepareBoundWorkout',parked.revision,'training');
  equal(newTicket.status,'committed','released capacity permits one new preparation');
  const restoredCapacity=await snapshot(c);
  equal(restoredCapacity.entries.filter(r=>r.key.startsWith('bodyforge:experimental-profile:prepared:')).length,32,'new ticket fills only released slot');
  equal(raw(restoredCapacity,parkedKey),openRows[0].raw,'new preparation leaves parked original intact');
  equal((await operation(a,'abandonBoundWorkout',openTicket)).value.status,'parked','owner abandonment does not delete already parked evidence');
  equal(await snapshot(c),restoredCapacity,'parked abandonment acknowledgement has zero writes');
  const late={...openTicket.session,durationMs:65000,finishedAt:'2026-11-30T12:00:00.000Z',repetitions:20};
  const competing=await Promise.all([operation(a,'stageBoundWorkout',late,openTicket),operation(c,'stageBoundWorkout',late,openTicket)]);
  check(competing.every(r=>r.status==='committed'&&r.value.status==='staged'),'two exact late results converge on one staged original');
  const afterLate=await snapshot(c);
  equal(raw(afterLate,parkedKey),null,'late result consumes parked original only with durable stage');
  equal(terminal(afterLate,late.sessionId).baseProfileRaw,openTicket.baseProfileRaw,'late result preserves exact original baseline');
  equal(raw(afterLate,KEY),raw(filledSnapshot,KEY),'late stage does not pay before settlement');
  const latePaid=await operation(a,'settleTransactionalWorkouts',afterLate.revision);
  equal(latePaid.status,'committed','late result settles successfully');
  const lateSnapshot=await snapshot(c);
  equal([wallet(lateSnapshot).xp,wallet(lateSnapshot).coins,wallet(lateSnapshot).workouts.length],[120,135,1],'late parked completion pays once');
  equal((await operation(c,'stageBoundWorkout',late,openTicket)).value.status,'already-settled','late duplicate does not repay');
  equal(await snapshot(a),lateSnapshot,'duplicate preserves complete authoritative state');

  // A concurrent parking attempt must not erase a result that wins the race.
  const raceTicket=newTicket.value.preparation;
  const raceResult={...raceTicket.session,durationMs:65000,finishedAt:'2026-11-30T12:01:00.000Z',repetitions:20};
  const racePark=await Promise.all([operation(a,'parkBoundWorkout',lateSnapshot.revision,raceTicket),
    operation(c,'stageBoundWorkout',raceResult,raceTicket)]);
  check(['committed','conflict'].includes(racePark[0].status)&&racePark[1].status==='committed','park/stage race retains completion regardless of winner');
  const stagedRace=await snapshot(a);
  equal(terminal(stagedRace,raceResult.sessionId).state,'active','winning completion durably staged');
  equal(raw(stagedRace,'bodyforge:experimental-profile:parked:'+encodeURIComponent(raceResult.sessionId)),null,'no contradictory parked ticket after stage');
  equal((await operation(c,'parkBoundWorkout',stagedRace.revision,raceTicket)).status,'rejected','fresh parking cannot erase staged result');
  equal(await snapshot(c),stagedRace,'rejected post-stage park zero writes');
  equal((await operation(a,'settleTransactionalWorkouts',stagedRace.revision)).status,'committed','racing completion settles');
  const paidRace=await snapshot(c);
  equal([wallet(paidRace).xp,wallet(paidRace).coins,wallet(paidRace).workouts.length],[240,170,2],'race pays each distinct session once');
  console.log('PASS preparation capacity / actual park UI / cancel / actual abort / late completion / competing park and stage');

  // A quiet candidate copy preserves parked originals without crediting them.
  await selectPart(a,'partition-park-copy');await selectPart(c,'partition-park-copy');
  const copySeed=await call(a,'initialize',[{key:KEY,raw:backup}]);
  const copyPrepared=await operation(a,'prepareBoundWorkout',copySeed.revision,'training');
  const parkedCopyTicket=copyPrepared.value.preparation;
  equal((await operation(a,'parkBoundWorkout',copyPrepared.revision,parkedCopyTicket)).status,'committed','copy fixture has a parked ticket');
  const parkedSource=await snapshot(c);
  const parkedCopy=await a.js('api.exportCandidateCopy(store,'+q(parkedSource.revision)+')');
  equal(parkedCopy.status,'ready','copy supports parked originals without dropping them');
  const inspectParked=await a.js('(async()=>{const r=await api.inspectCandidateCopy('+q(parkedCopy.json)+');window.parkCopyPlan=r.plan;return r.status})()');
  equal(inspectParked,'planned','parked copy inspected and digest verified');
  await selectPart(a,'partition-park-copy-restore');
  equal((await a.js('store.initializeCopy(parkCopyPlan,"copy")')).status,'committed','parked copy restored into new isolated namespace');
  const parkedRestored=await snapshot(a);
  equal(parkedRestored.entries,parkedSource.entries,'parked preparation preserved exactly on restore');
  check(parkedRestored.revision!==parkedSource.revision,'restored candidate revision distinct');
  equal([wallet(parkedRestored).xp,wallet(parkedRestored).coins],[0,100],'copy never credits parked ticket');
  equal(await snapshot(c),parkedSource,'original parked source unchanged after restoration');
  console.log('PASS exact parked-original copy / independent source retention');


  // V3 stores tagged packed rows in a separate namespace and exposes the
  // same exact logical API. All source copies remain read-only.
  const selectPacked=(tab,name)=>tab.js('window.store=api.createPackedProfileStore(indexedDB,'+q(name)+');store.databaseName');
  async function physicalRows(tab){
    return tab.js('(async()=>{const db=await new Promise((r,j)=>{const q=indexedDB.open(store.databaseName,1);q.onsuccess=()=>r(q.result);q.onerror=()=>j(q.error)});try{return await new Promise((r,j)=>{const t=db.transaction(["revision","records"],"readonly"),a=t.objectStore("records").getAll(),h=t.objectStore("revision").get("head");t.oncomplete=()=>r({rows:a.result,head:h.result});t.onabort=()=>j(t.error)})}finally{db.close()}})()');
  }
  const packedName=await selectPacked(a,'partition-copy');await selectPacked(c,'partition-copy');
  check(packedName.startsWith('bodyforge:experimental-profile:v3:'),'packed namespace distinct from original v2');
  equal(await call(a,'read'),{status:'uninitialized'},'packed read does not create database');
  check(await a.js('(async()=>!(await indexedDB.databases()).some(db=>db.name==='+q(packedName)+'))()'),'packed read leaves absent database absent');
  equal((await call(a,'initialize',[{key:EVIDENCE+'forged',raw:'x'}])).status,'unavailable','packed private seed rejected');
  check(await a.js('(async()=>!(await indexedDB.databases()).some(db=>db.name==='+q(packedName)+'))()'),'packed private seed creates no database');
  equal(await a.js('(async()=>{const r=await api.inspectCandidateCopy('+q(copyFile.json)+');window.v3Plan=r.plan;return r.status})()'),'planned','existing exact copy inspected for v3');
  equal(await a.js('store.initializeCopy(v3Plan,"cancel")'),{status:'cancelled'},'packed copy cancel');
  equal(await a.js('store.initializeCopy({...v3Plan},"copy")'),{status:'invalid-plan'},'packed copy forged plan rejected');
  equal((await a.js('store.initializeCopy(v3Plan,"copy")')).status,'committed','explicit v3 exact copy initialized');
  let v3=await snapshot(c);
  equal(v3.entries,sourceBeforeCopy.entries,'packed independent read exact logical originals');
  check(v3.revision!==sourceBeforeCopy.revision,'packed independent generation');
  const wireSeed=await physicalRows(c);
  equal(wireSeed.rows.length,v3.entries.length,'packed physical record count');
  check(wireSeed.rows.every(row=>row.raw.startsWith('r:')||row.raw.startsWith('g:')),'packed physical envelopes versioned');
  equal((await a.js('store.initializeCopy(v3Plan,"copy")')).status,'conflict','packed repeat copy cannot overwrite');
  equal(await snapshot(a),v3,'repeat packed initialization zero writes');
  equal((await operation(c,'settleTransactionalWorkouts',v3.revision)).changed,false,'packed restored paid originals do not replay');
  equal(await snapshot(a),v3,'packed no-op settlement exact');
  for(let i=0;i<10;i++){
    const p=wallet(v3),before=v3;
    const pair=await Promise.all([operation(a,'saveTransactionalProfile',v3.revision,{...p,coins:p.coins+1}),
      operation(c,'saveTransactionalProfile',v3.revision,{...p,coins:p.coins+2})]);
    equal(pair.map(x=>x.status).sort(),['committed','conflict'],'packed speculative writers one CAS winner');
    const win=pair.findIndex(x=>x.status==='committed');v3=await snapshot(a);
    equal(wallet(v3).coins,p.coins+win+1,'packed winning exact balance');
    equal(JSON.parse(raw(v3,BACKUP)).coins,p.coins,'packed exact fallback');
    equal(await snapshot(c),v3,'packed independent read after competing writes');
    check(v3.revision!==before.revision,'packed revision advances');
    equal(pair[win].revision,v3.revision,'packed acknowledged exact revision');
  }
  const wireBefore=await physicalRows(a);
  const packedAbort=await a.js('(async()=>{const put=IDBObjectStore.prototype.put;let attempted=0;IDBObjectStore.prototype.put=function(value,...args){const result=put.call(this,value,...args);if(this.name==="records"){attempted++}if(this.name==="revision"){this.transaction.abort();throw new DOMException("packed abort","AbortError")}return result};try{const r=await store.transact('+q(v3.revision)+',p=>{p.setItem(api.STORAGE_KEY,"x".repeat(4096));p.removeItem(api.PROFILE_BACKUP_KEY);return {commit:true,value:null}});return {status:r.status,attempted}}finally{IDBObjectStore.prototype.put=put}})()');
  equal(packedAbort,{status:'unavailable',attempted:1},'packed actual abort after encoded record and head write');
  equal(await physicalRows(c),wireBefore,'packed abort restores exact physical originals');
  equal(await snapshot(c),v3,'packed abort restores logical originals');
  const packedReadback=await a.js('(async()=>{const put=IDBObjectStore.prototype.put;IDBObjectStore.prototype.put=function(...args){if(this.name==="records")return this.get(args[0].key);return put.apply(this,args)};try{return await store.transact('+q(v3.revision)+',p=>{p.setItem(api.STORAGE_KEY,"x".repeat(4096));return {commit:true,value:null}})}finally{IDBObjectStore.prototype.put=put}})()');
  equal(packedReadback,{status:'unavailable',reason:'readback'},'packed missing encoded write fails readback');
  equal(await physicalRows(c),wireBefore,'packed readback failure exact physical state unchanged');
  const cancelPacked=await a.js('(async()=>{const ctl=new AbortController();return await store.transact('+q(v3.revision)+',p=>{p.setItem(api.STORAGE_KEY,"x".repeat(4096));ctl.abort();return {commit:true,value:null}},ctl.signal)})()');
  equal(cancelPacked,{status:'unavailable',reason:'cancelled-or-unknown'},'packed cancellation before physical commit');
  equal(await physicalRows(c),wireBefore,'packed cancelled operation leaves physical state unchanged');
  equal((await a.js('store.transact('+q(v3.revision)+',p=>{p.setItem(api.STORAGE_KEY,"unwanted");return {commit:false,value:null}})')).status,'rejected','packed rejected speculative draft');
  equal(await physicalRows(c),wireBefore,'packed rejected draft makes zero physical writes');
  await selectPart(c,'partition-copy');
  equal(await snapshot(c),p2before,'same namespace v2 source remains exact after v3 operations');
  equal(await snapshot(b),sourceBeforeCopy,'v1 source remains exact after v3 operations');
  console.log('PASS packed v3 namespace / exact copy / 10 competing pairs / actual abort / readback / cancel / source retained');

  // Corrupt an actual compressed row without changing its length or revision.
  await selectPacked(a,'packed-corrupt');await selectPacked(c,'packed-corrupt');
  const opaque='opaque \u0000 \ud800 \u041f '.repeat(400);
  const corruptSeed=await call(a,'initialize',[{key:KEY,raw:opaque}]);
  equal(corruptSeed.status,'committed','packed opaque exact original seeded');
  equal(raw(await snapshot(c),KEY),opaque,'packed preserves opaque UTF-16 in independent browser');
  const validWire=await physicalRows(a);
  check(validWire.rows[0].raw.startsWith('g:'),'actual opaque row compressed');
  const wrongWire=validWire.rows[0].raw.replace(/^(g:[0-9]+:)./,'$1A');
  check(wrongWire!==validWire.rows[0].raw&&wrongWire.length===validWire.rows[0].raw.length,'corruption fixture keeps same physical length');
  await a.js('(async()=>{const db=await new Promise((r,j)=>{const q=indexedDB.open(store.databaseName,1);q.onsuccess=()=>r(q.result);q.onerror=()=>j(q.error)});try{await new Promise((r,j)=>{const t=db.transaction("records","readwrite",{durability:"strict"});t.objectStore("records").put('+q({key:KEY,raw:wrongWire})+');t.oncomplete=r;t.onabort=()=>j(t.error)})}finally{db.close()}return true})()');
  equal(await call(c,'read'),{status:'unavailable',reason:'invalid-record'},'same-length packed corruption fails closed');
  equal((await c.js('store.transact('+q(corruptSeed.revision)+',()=>{throw Error("must not run")})')).status,'unavailable','packed damaged original blocks operation');
  equal((await call(c,'initialize',[{key:KEY,raw:backup}])).status,'conflict','packed damaged destination cannot be replaced by initialization');
  equal(await physicalRows(c),{rows:[{key:KEY,raw:wrongWire}],head:validWire.head},'corrupted original remains untouched');
  console.log('PASS packed same-length codec corruption / no silent reset');

  // Real candidate UI uses v3 through the same shared application, and
  // explicit restore may target another separately injected v3 namespace.
  const packedUi=await newTab(true);
  await selectPacked(packedUi,'packed-app-ui');
  equal((await call(packedUi,'initialize',[{key:KEY,raw:backup}])).status,'committed','packed actual app seed');
  await packedUi.js('window.qaRestoreName="packed-app-copy";window.qaRestorePacked=true;true');
  await mountApp(packedUi);
  equal(await coins(packedUi),100,'packed actual UI opens exact initial balance');
  await click(packedUi,'#quests .quest-card:first-child button');
  await until(async()=>await coins(packedUi)===110,'packed actual UI daily claim');
  const packedUiPaid=await snapshot(packedUi);
  equal(wallet(packedUiPaid).coins,110,'packed UI shows authoritative committed wallet');
  await click(packedUi,'.mobile-nav button:nth-child(6)');
  await click(packedUi,'[data-action=prepare-candidate-copy]');
  await until(()=>packedUi.js('!!document.querySelector("[data-action=download-candidate-copy]")'),'packed UI copy ready');
  await packedUi.js('(()=>{const original=URL.createObjectURL;URL.createObjectURL=function(b){window.packedCopyBlob=b;return original.call(URL,b)};HTMLAnchorElement.prototype.click=function(){};return true})()');
  await click(packedUi,'[data-action=download-candidate-copy]');
  check(await packedUi.js('packedCopyBlob instanceof Blob'),'packed UI exports logical copy Blob');
  await packedUi.js('(async()=>{const input=document.querySelector("[data-action=inspect-candidate-copy]"),dt=new DataTransfer();dt.items.add(new File([packedCopyBlob],"packed.json",{type:"application/json"}));input.files=dt.files;input.dispatchEvent(new Event("change",{bubbles:true}));return true})()');
  await until(()=>packedUi.js('!!document.querySelector("[data-action=confirm-candidate-copy]")'),'packed UI explicit copy confirmation');
  check(await packedUi.js('(async()=>!(await indexedDB.databases()).some(db=>db.name==="bodyforge:experimental-profile:v3:packed-app-copy"))()'),'packed UI inspection alone creates no target');
  await click(packedUi,'[data-action=confirm-candidate-copy]');
  await until(()=>packedUi.js('!!document.querySelector("[data-candidate-copy-state=verified]")'),'packed UI verified restore');
  await selectPacked(c,'packed-app-copy');
  const packedUiRestored=await snapshot(c);
  equal(packedUiRestored.entries,packedUiPaid.entries,'packed UI target exact independently read');
  equal(await snapshot(packedUi),packedUiPaid,'packed UI source unchanged');
  equal(await packedUi.js('legacyCalls'),0,'packed actual app avoids legacy profile stores');
  await packedUi.js('unmountCandidate();true');await packedUi.close();
  console.log('PASS actual packed AppView / daily claim / exact copy export / explicit v3 restore');
  // Long history is generated only inside the disposable browser, never sent
  // through CDP as a huge payload or derived from the owner.
  const longName=await selectPart(a,'partition-long');await selectPart(c,'partition-long');
  const longInitial=await call(a,'initialize',[{key:KEY,raw:backup}]);
  equal(longInitial.status,'committed','long fixture has explicit empty-history seed');
  const longCount=1024;
  const fixture=await a.js(`(async()=>{
    let p=JSON.parse(${q(backup)}),entries=[];
    const date=new Date('2026-11-25T10:00:00.000Z');
    for(let i=0;i<${longCount};i++){
      const sessionId='partition-history-'+String(i).padStart(6,'0');
      const original=api.resultJournalEntry({schemaVersion:1,profileId:p.profileId,sessionId,mode:'training',floor:null,
        durationMs:65000,finishedAt:date.toISOString(),repetitions:20});
      if(!original)throw Error('fixture original');
      entries.push({key:api.TRANSACTION_EVIDENCE_PREFIX+original.key,raw:JSON.stringify({schemaVersion:1,key:original.key,
        raw:original.raw,baseProfileRaw:JSON.stringify(p),state:'settled'})});
      p=api.addCompletedWorkout(p,65000,date,{sessionId,mode:'training'});
    }
    const primary=JSON.stringify(p);
    entries.push({key:api.STORAGE_KEY,raw:primary},{key:api.PROFILE_BACKUP_KEY,raw:primary});
    const normalized=api.normalizeRawSnapshot(entries,'partitioned');
    if(!normalized)throw Error('fixture exceeds v2 bound');
    const units=normalized.reduce((n,r)=>n+r.key.length+r.raw.length,0);
    const before=performance.now();
    const result=await store.transact(${q(longInitial.revision)},draft=>{
      for(const row of normalized)draft.setItem(row.key,row.raw);
      return {commit:true,value:null};
    });
    window.longOriginals=normalized;
    return {result,units,count:normalized.length,legacyAccepts:!!api.normalizeRawSnapshot(normalized),elapsedMs:Math.round(performance.now()-before)};
  })()`);
  equal(fixture.result.status,'committed','1024 paid receipts and baselines stored in partitioned IDB');
  equal(fixture.count,longCount+2,'exact fixture row count');
  check(fixture.units>16*1024*1024&&fixture.units<=64*1024*1024,'actual long fixture exceeds old total bound');
  equal(fixture.legacyAccepts,false,'old single-head bound remains in force');
  const observed=await c.js('(async()=>{const r=await store.read();if(r.status!=="ready")return r;const v=api.projectTransactionalView(r.snapshot),a=await api.readTransactionalActivity(store,v.state.profile,new AbortController().signal);return {status:v.status,revision:r.snapshot.revision,count:r.snapshot.entries.length,known:a.records.length,expected:a.expectedCount,complete:a.complete,xp:v.state.profile.xp,coins:v.state.profile.coins}})()');
  equal([observed.status,observed.count,observed.known,observed.expected,observed.complete,observed.xp,observed.coins],
    ['ready',longCount+2,longCount,longCount,true,longCount*120,100+longCount*35],'independent long-history read proves entire paid history');
  equal(observed.revision,fixture.result.revision,'long snapshot revision independently confirmed');
  const delta=await a.js(`(async()=>{
    const read=await store.read(),v=api.projectTransactionalView(read.snapshot);
    const put=IDBObjectStore.prototype.put,del=IDBObjectStore.prototype.delete;
    let records=0,heads=0,removals=0,units=0,headUnits=0;
    IDBObjectStore.prototype.put=function(value,...args){
      if(this.name==='records'){records++;units+=value.key.length+value.raw.length}
      if(this.name==='revision'){heads++;headUnits+=JSON.stringify(value).length}
      return put.call(this,value,...args)
    };
    IDBObjectStore.prototype.delete=function(...args){if(this.name==='records')removals++;return del.apply(this,args)};
    const t=performance.now();
    try{
      const r=await api.saveTransactionalProfile(store,read.snapshot.revision,{...v.state.profile,coins:v.state.profile.coins+10});
      return {result:r.status,revision:r.revision,records,heads,removals,units,headUnits,elapsedMs:Math.round(performance.now()-t)}
    }finally{IDBObjectStore.prototype.put=put;IDBObjectStore.prototype.delete=del}
  })()`);
  equal(delta.result,'committed','long history wallet delta committed');
  check(delta.records>=1&&delta.records<=2,'one ordinary save writes at most two wallet rows');
  equal([delta.heads,delta.removals],[1,0],'one revision update and no removals');
  check(delta.units+delta.headUnits<fixture.units/10,'record plus head logical payload is below one tenth of full history');
  const preserved=await a.js('(async()=>{const r=await store.read();if(r.status!=="ready")return false;const before=new Map(longOriginals.filter(e=>e.key.startsWith(api.TRANSACTION_EVIDENCE_PREFIX)).map(e=>[e.key,e.raw]));return r.snapshot.entries.filter(e=>e.key.startsWith(api.TRANSACTION_EVIDENCE_PREFIX)).every(e=>before.get(e.key)===e.raw)&&before.size==='+longCount+'})()');
  check(preserved,'all 1024 original result/baseline strings unchanged after wallet delta');
  const longCopy=await a.js(`(async()=>{
    const before=await store.read();if(before.status!=='ready')return {status:before.status};
    const exported=await api.exportCandidateCopy(store,before.snapshot.revision);
    if(exported.status!=='ready')return {status:exported.status,reason:exported.reason};
    const parsed=await api.inspectCandidateCopy(exported.json);
    if(parsed.status!=='planned')return {status:parsed.status,reason:parsed.reason};
    window.packedLongPlan=parsed.plan;
    const target=api.createPartitionedProfileStore(indexedDB,'partition-long-restore');
    const result=await target.initializeCopy(parsed.plan,'copy');
    const after=await target.read(),source=await store.read();
    return {status:result.status,byteLength:exported.byteLength,digest:exported.sha256,
      exact:after.status==='ready'&&api.sameRawSnapshot(after.snapshot.entries,before.snapshot.entries),
      newGeneration:after.status==='ready'&&after.snapshot.revision!==before.snapshot.revision,
      sourceUnchanged:source.status==='ready'&&source.snapshot.revision===before.snapshot.revision&&api.sameRawSnapshot(source.snapshot.entries,before.snapshot.entries)};
  })()`);
  equal(longCopy.status,'committed','long candidate copy exported inspected and restored');
  check(longCopy.byteLength>16*1024*1024&&/^[a-f0-9]{64}$/.test(longCopy.digest),'large copy has verified SHA-256 and exact format');
  equal([longCopy.exact,longCopy.newGeneration,longCopy.sourceUnchanged],[true,true,true],'large restore preserves all originals and source');
  await selectPart(c,'partition-long-restore');
  const independentCopy=await c.js('(async()=>{const r=await store.read();if(r.status!=="ready")return r;const v=api.projectTransactionalView(r.snapshot);return {status:v.status,count:r.snapshot.entries.length,xp:v.state.profile.xp,coins:v.state.profile.coins}})()');
  equal(independentCopy,{status:'ready',count:longCount+2,xp:longCount*120,coins:110+longCount*35},'large restored balance independently observed');
  console.log('PASS partitioned long history / bounded row delta / exact large copy',JSON.stringify({count:longCount,logicalCodeUnits:fixture.units,
    seedElapsedMs:fixture.elapsedMs,changedRows:delta.records,changedCodeUnits:delta.units,headCodeUnits:delta.headUnits,
    walletElapsedMs:delta.elapsedMs,copyBytes:longCopy.byteLength}));


  // Use the identical long-history copy plan, not a separately generated
  // dataset. Physical measurements are encoded string units, not disk bytes.
  const packedLarge=await a.js(`(async()=>{
    const source=await store.read();
    if(source.status!=='ready')return {status:source.status};
    const target=api.createPackedProfileStore(indexedDB,'packed-long-restore');
    const started=performance.now();
    const result=await target.initializeCopy(packedLongPlan,'copy');
    const seedMs=Math.round(performance.now()-started);
    if(result.status!=='committed')return {status:result.status};
    const t=performance.now(),read=await target.read(),readMs=Math.round(performance.now()-t);
    if(read.status!=='ready')return {status:read.status};
    const db=await new Promise((resolve,reject)=>{const q=indexedDB.open(target.databaseName,1);q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error)});
    const wire=await new Promise((resolve,reject)=>{const tx=db.transaction(["revision","records"],"readonly"),r=tx.objectStore("records").getAll(),h=tx.objectStore("revision").get("head");tx.oncomplete=()=>resolve({rows:r.result,head:h.result});tx.onabort=()=>reject(tx.error)});
    db.close();
    window.packedWireBefore=wire.rows;
    window.packedLongPlan=null;
    return {status:result.status,exact:api.sameRawSnapshot(source.snapshot.entries,read.snapshot.entries),
      newGeneration:source.snapshot.revision!==read.snapshot.revision,revision:read.snapshot.revision,
      logicalUnits:read.snapshot.entries.reduce((n,r)=>n+r.key.length+r.raw.length,0),
      physicalUnits:wire.rows.reduce((n,r)=>n+r.key.length+r.raw.length,0),headUnits:JSON.stringify(wire.head).length,
      compressed:wire.rows.filter(r=>r.raw.startsWith('g:')).length,rows:wire.rows.length,seedMs,readMs};
  })()`);
  equal(packedLarge.status,'committed','large exact copy restored to packed storage');
  equal([packedLarge.exact,packedLarge.newGeneration,packedLarge.rows],[true,true,longCount+2],'packed long history exact and new generation');
  check(packedLarge.compressed>=longCount,'long historical originals actually compressed');
  check(packedLarge.physicalUnits<packedLarge.logicalUnits*0.4,'packed physical row strings below 40 percent of exact logical strings');
  await selectPacked(c,'packed-long-restore');
  const packedIndependent=await c.js('(async()=>{const r=await store.read();if(r.status!=="ready")return r;const v=api.projectTransactionalView(r.snapshot),a=await api.readTransactionalActivity(store,v.state.profile,new AbortController().signal);return {status:v.status,revision:r.snapshot.revision,count:r.snapshot.entries.length,known:a.records.length,expected:a.expectedCount,complete:a.complete,xp:v.state.profile.xp,coins:v.state.profile.coins}})()');
  equal(packedIndependent,{status:'ready',revision:packedLarge.revision,count:longCount+2,known:longCount,expected:longCount,
    complete:true,xp:longCount*120,coins:110+longCount*35},'packed long history independent complete activity projection');
  await selectPacked(a,'packed-long-restore');
  const packedDelta=await a.js(`(async()=>{
    const before=await store.read();if(before.status!=='ready')return {status:before.status};
    const view=api.projectTransactionalView(before.snapshot),put=IDBObjectStore.prototype.put,del=IDBObjectStore.prototype.delete;
    let records=0,heads=0,removals=0,units=0,headUnits=0;
    IDBObjectStore.prototype.put=function(value,...args){if(this.name==='records'){records++;units+=value.key.length+value.raw.length}if(this.name==='revision'){heads++;headUnits+=JSON.stringify(value).length}return put.call(this,value,...args)};
    IDBObjectStore.prototype.delete=function(...args){if(this.name==='records')removals++;return del.apply(this,args)};
    const t=performance.now();
    let result,elapsedMs;
    try{result=await api.saveTransactionalProfile(store,before.snapshot.revision,{...view.state.profile,coins:view.state.profile.coins+10});elapsedMs=Math.round(performance.now()-t)}
    finally{IDBObjectStore.prototype.put=put;IDBObjectStore.prototype.delete=del}
    const db=await new Promise((resolve,reject)=>{const q=indexedDB.open(store.databaseName,1);q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error)});
    const wire=await new Promise((resolve,reject)=>{const tx=db.transaction("records","readonly"),r=tx.objectStore("records").getAll();tx.oncomplete=()=>resolve(r.result);tx.onabort=()=>reject(tx.error)});db.close();
    const originals=new Map(packedWireBefore.filter(r=>r.key.startsWith(api.TRANSACTION_EVIDENCE_PREFIX)).map(r=>[r.key,r.raw]));
    const retained=wire.filter(r=>r.key.startsWith(api.TRANSACTION_EVIDENCE_PREFIX));
    const exactWire=retained.length===originals.size&&retained.every(r=>originals.get(r.key)===r.raw);
    window.packedWireBefore=null;
    const read=await store.read();
    const after=read.status==='ready'?read.snapshot.entries.filter(r=>r.key.startsWith(api.TRANSACTION_EVIDENCE_PREFIX)):[];
    const originalLogical=before.snapshot.entries.filter(r=>r.key.startsWith(api.TRANSACTION_EVIDENCE_PREFIX));
    return {status:result.status,revision:result.revision,records,heads,removals,units,headUnits,elapsedMs,exactWire,
      exactLogical:api.sameRawSnapshot(after,originalLogical),coins:read.status==='ready'?api.projectTransactionalView(read.snapshot).state.profile.coins:null};
  })()`);
  equal(packedDelta.status,'committed','packed long wallet mutation committed');
  equal([packedDelta.records,packedDelta.heads,packedDelta.removals],[2,1,0],'packed long ordinary save writes only two wallet rows plus head');
  check(packedDelta.units<delta.units,'packed changed wallet rows smaller than uncompressed delta');
  equal([packedDelta.exactWire,packedDelta.exactLogical,packedDelta.coins],[true,true,120+longCount*35],'packed unchanged historical originals remain exact physically and logically');
  const packedAfter=await c.js('(async()=>{const r=await store.read();if(r.status!=="ready")return r;const v=api.projectTransactionalView(r.snapshot);return {revision:r.snapshot.revision,coins:v.state.profile.coins,xp:v.state.profile.xp,count:r.snapshot.entries.length}})()');
  equal(packedAfter,{revision:packedDelta.revision,coins:120+longCount*35,xp:longCount*120,count:longCount+2},'packed large save independently confirmed');
  await selectPart(c,'partition-long');
  const v2AfterPacked=await c.js('(async()=>{const r=await store.read();if(r.status!=="ready")return r;return {revision:r.snapshot.revision,coins:api.projectTransactionalView(r.snapshot).state.profile.coins}})()');
  equal(v2AfterPacked,{revision:delta.revision,coins:110+longCount*35},'packed long operations leave source v2 untouched');
  console.log('PASS packed long history / exact migration copy / bounded physical delta',JSON.stringify({count:longCount,
    logicalCodeUnits:packedLarge.logicalUnits,physicalCodeUnits:packedLarge.physicalUnits,headCodeUnits:packedLarge.headUnits,
    compressedRows:packedLarge.compressed,seedElapsedMs:packedLarge.seedMs,readElapsedMs:packedLarge.readMs,
    changedRows:packedDelta.records,changedCodeUnits:packedDelta.units,changedHeadCodeUnits:packedDelta.headUnits,walletElapsedMs:packedDelta.elapsedMs}));

  // Structural corruption is fail closed, not automatic reset.
  await selectPart(a,'partition-corrupt');await selectPart(c,'partition-corrupt');
  equal((await call(a,'initialize',[{key:KEY,raw:backup},{key:BACKUP,raw:backup}])).status,'committed','corruption fixture initialized');
  await a.js('(async()=>{const db=await new Promise((r,j)=>{const q=indexedDB.open(store.databaseName,1);q.onsuccess=()=>r(q.result);q.onerror=()=>j(q.error)});await new Promise((r,j)=>{const t=db.transaction(["revision","records"],"readwrite");t.objectStore("records").delete(api.PROFILE_BACKUP_KEY);t.oncomplete=r;t.onabort=()=>j(t.error)});db.close();return true})()');
  equal(await call(c,'read'),{status:'unavailable',reason:'invalid-record'},'missing v2 record detected by head');
  equal((await call(c,'initialize',[{key:KEY,raw:backup}])).status,'unavailable','damaged v2 destination is never reinitialized');
  equal((await c.js('store.transact("stale",()=>{throw Error("must not run")})')).status,'unavailable','invalid v2 snapshot blocks mutations');
  equal(await a.js('(async()=>{const db=await new Promise((r,j)=>{const q=indexedDB.open(store.databaseName,1);q.onsuccess=()=>r(q.result);q.onerror=()=>j(q.error)});const rows=await new Promise((r,j)=>{const t=db.transaction("records","readonly"),q=t.objectStore("records").getAll();q.onsuccess=()=>r(q.result);q.onerror=()=>j(q.error)});db.close();return rows})()'),[{key:KEY,raw:backup}],'damaged original left untouched');
  const orphan=await selectPart(a,'partition-orphan');
  await a.js('(async()=>{const db=await new Promise((r,j)=>{const q=indexedDB.open(store.databaseName,1);q.onupgradeneeded=()=>{q.result.createObjectStore("revision");q.result.createObjectStore("records",{keyPath:"key"})};q.onsuccess=()=>r(q.result);q.onerror=()=>j(q.error)});await new Promise((r,j)=>{const t=db.transaction("records","readwrite");t.objectStore("records").put({key:api.STORAGE_KEY,raw:"orphan"});t.oncomplete=r;t.onabort=()=>j(t.error)});db.close();return true})()');
  equal(await call(a,'read'),{status:'unavailable',reason:'invalid-record'},'orphan records without head are not empty');
  equal((await call(a,'initialize',[])).status,'unavailable','orphan originals never overwritten by initialization');
  console.log('PASS partitioned invalid-record / missing row / orphan fence');
  equal(await a.js('legacyCalls'),0,'partitioned page avoids legacy wallet');
  await a.close();

  }

  const corrupt=await seed(c,'corrupt-head',[{key:KEY,raw:backup}]);
  await c.js('(async()=>{const db=await new Promise((r,j)=>{const q=indexedDB.open(store.databaseName,1);q.onsuccess=()=>r(q.result);q.onerror=()=>j(q.error)});await new Promise((r,j)=>{const t=db.transaction("profile","readwrite",{durability:"strict"});t.objectStore("profile").put({schemaVersion:99,opaque:"preserve"},"head");t.oncomplete=r;t.onabort=()=>j(t.error)});db.close();return true})()');
  equal(await call(c,'read'),{status:'unavailable',reason:'invalid-record'},'unknown stored schema fails closed');
  equal((await call(c,'initialize',[{key:KEY,raw:backup}])).status,'unavailable','unknown head not overwritten by initialization');
  equal((await operation(c,'saveTransactionalProfile',corrupt.revision,player())).status,'unavailable','unknown head not overwritten by mutation');
  equal(await c.js('(async()=>{const db=await new Promise((r,j)=>{const q=indexedDB.open(store.databaseName,1);q.onsuccess=()=>r(q.result);q.onerror=()=>j(q.error)});const row=await new Promise((r,j)=>{const t=db.transaction("profile","readonly"),q=t.objectStore("profile").get("head");q.onsuccess=()=>r(q.result);q.onerror=()=>j(q.error)});db.close();return row})()'),{schemaVersion:99,opaque:'preserve'},'unknown head exact evidence unchanged');
  equal(await b.js('legacyCalls'),0,'no production localStorage access in second page');
  equal(await c.js('legacyCalls'),0,'no production localStorage access in independent page');
  check(await c.js('(async()=>!(await indexedDB.databases()).some(db=>db.name==="bodyforge:durable-results:v1"))()'),'production journal database never opened');
  console.log('BODYFORGE_PROFILE_TRANSACTION_CANDIDATE_PASS',JSON.stringify({assertions,competingPairs:30,strictAbort:true,readbackFault:true,aba:true,actualIndexedDB:true,legacyHistory:65,migrationCopy:true,preparedBinding:true,sharedAppView:true,syntheticWorkout:true,settlementAbortRetry:true,partitionedRecords:true,partitionedPairs:10,longHistory:1024,exactCopyRestore:true,candidateCopyUi:true,preparationParking:true,preparationCapacity:32,lateParkedSettlement:true,parkedCopy:true,packedRows:true,packedPairs:10,packedHistory:1024,packedCopyUi:true,productionRouting:false,physicalCamera:false}));
}catch(error){console.error('BODYFORGE_PROFILE_TRANSACTION_CANDIDATE_FAIL',error.stack||String(error));process.exitCode=1}
finally{
  for(const ws of clients)ws.close();
  try{await cleanupOwnedChrome(profile,prefix,chrome,browser)}catch(error){console.error('QA_OWNED_CLEANUP FAIL',String(error));process.exitCode ||= 2}
}
