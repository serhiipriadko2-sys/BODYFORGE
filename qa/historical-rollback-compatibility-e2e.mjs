// BF-704: exact historical rollback is NOT equivalent to save compatibility.
// Local, synthetic, same-origin browser probe. Never deploys or reads a player profile.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import http from 'node:http';
import {createHash} from 'node:crypto';
import {spawn} from 'node:child_process';
import {requirePreviewOrigin,waitForOwnedBrowser,newOwnedPage,cleanupOwnedChrome} from './owned-chrome.mjs';

const args=process.argv.slice(2);
assert.ok(args.length===0||(args.length===1&&args[0]==='--probe'),'Only --probe is supported');
const probe=args[0]==='--probe';
const archive='docs/audits/BF_FIREBASE_RELEASE_20261110_733e18b';
const sha=b=>createHash('sha256').update(b).digest('hex');
const hex=/^[a-f0-9]{64}$/;
const key='bodyforge:pilot:v1';
const expectedIndex=process.env.BODYFORGE_QA_EXPECT_INDEX_SHA256;
const expectedEntry=process.env.BODYFORGE_QA_EXPECT_ENTRY_SHA256;
assert.ok(hex.test(expectedIndex??'')&&hex.test(expectedEntry??''),'Exact current build hashes required');
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.webmanifest':'application/manifest+json','.svg':'image/svg+xml','.wasm':'application/wasm','.woff2':'font/woff2','.png':'image/png','.webp':'image/webp','.jpg':'image/jpeg','.glb':'model/gltf-binary'};
const canonical=p=>process.platform==='win32'?path.resolve(p).toLowerCase():path.resolve(p);
function exactFile(p){
 const st=fs.lstatSync(p);assert.ok(st.isFile()&&!st.isSymbolicLink()&&st.nlink===1);
 assert.equal(canonical(fs.realpathSync.native(p)),canonical(p));
 assert.ok(st.size>0&&st.size<=64*1024*1024);
 return fs.readFileSync(p);
}
const manifestRaw=exactFile(archive+'/release-manifest.json');
assert.equal(sha(manifestRaw),'e0b55c4fb3187627370faafece7b03b4c22c20daecef392fef5f06c454e10d60');
const manifest=JSON.parse(manifestRaw);
assert.deepEqual(manifest.counts,{files:51,bytes:30722265});
function slot(root,items){
 const map=new Map(),seen=new Set();
 function add(rel,expected){
  assert.ok(rel.split('/').every(s=>/^[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(s)&&s!=='.'&&s!=='..'));
  assert.ok(!seen.has(rel.toLowerCase()));seen.add(rel.toLowerCase());
  const bytes=exactFile(path.join(root,...rel.split('/')));
  const digest=sha(bytes);
  if(expected){assert.equal(bytes.length,expected.bytes);assert.equal(digest,expected.sha256)}
  map.set('/'+rel,{bytes,digest,mime:mime[path.extname(rel)]||'application/octet-stream'});
 }
 function walk(dir,rel=''){
  const st=fs.lstatSync(dir);
  assert.ok(st.isDirectory()&&!st.isSymbolicLink());
  assert.equal(canonical(fs.realpathSync.native(dir)),canonical(dir));
  for(const name of fs.readdirSync(dir).sort()){
   const p=path.join(dir,name),r=rel?rel+'/'+name:name,s=fs.lstatSync(p);
   assert.ok(!s.isSymbolicLink());
   if(s.isDirectory())walk(p,r);else add(r);
  }
 }
 if(items){for(const i of items)add(i.path,i)}else walk(root);
 const index=map.get('/index.html');assert.ok(index);
 const matches=[...index.bytes.toString().matchAll(/<script\b[^>]*\bsrc=["'](\/assets\/index-[\w-]+\.js)["']/g)];
 assert.equal(matches.length,1);const entry=matches[0][1];assert.ok(map.has(entry));
 return {map,index:index.digest,entry,entryHash:map.get(entry).digest};
}
const old=slot(archive+'/site',manifest.items),modern=slot('dist');
assert.equal(old.map.size,51);
assert.equal(old.index,'1f8b32d5379d9520ef8fb1b1932077dca44f54b9727fdcd8bf1c64ff8e0e1e72');
assert.equal(modern.index,expectedIndex);assert.equal(modern.entryHash,expectedEntry);
assert.notEqual(old.index,modern.index);
let active=old;
const server=http.createServer((req,res)=>{
 if(req.method!=='GET'||req.headers.host!=='127.0.0.1:'+server.address().port){res.writeHead(404);res.end();return}
 const file=active.map.get(req.url==='/'?'/index.html':req.url);
 if(!file){res.writeHead(404,{'Cache-Control':'no-store'});res.end();return}
 res.writeHead(200,{'Cache-Control':'no-store','Content-Type':file.mime,'Content-Length':file.bytes.length,'X-Content-Type-Options':'nosniff'});
 res.end(file.bytes);
});
const pause=ms=>new Promise(r=>setTimeout(r,ms));
const date='2026-12-08';
const workout={id:'rollback-qa-workout',finishedAt:'2026-12-07T10:00:00.000Z',durationMs:35000,repetitions:20,xp:120};
const seed={profileId:'rollback-qa-profile',creditedWorkoutIds:[workout.id],totals:{workouts:1,repetitions:20,bestDurationMs:35000},xp:120,coins:35,workouts:[workout],game:{created:true,nickname:'ROLLBACK QA',build:'lean',muscles:{arms:0,core:0,legs:0,back:0},outfit:'base',ownedOutfits:['base'],lastLoginDay:null,lastQuestClaimDay:null,highestClearedFloor:0,bestGhost:null}};
const seedRaw=JSON.stringify(seed),priorRaw=JSON.stringify({...seed,coins:25});
const staged=JSON.stringify({version:2,transactionId:'11111111-2222-4333-8444-555555555555',beforeEpoch:null,before:{primary:seedRaw,backup:priorRaw},after:{primary:JSON.stringify({...seed,coins:45}),backup:seedRaw},auxiliary:{avatarLook:null,appearance:null,manualSteps:null,dailyPlan:null}});
function fixture(origin,raw,fallback,stagedValue){
 if(location.origin!==origin)return;
 const D=Date,start=D.parse('2026-12-08T12:00:00Z'),offset=start-D.now();
 globalThis.Date=new Proxy(D,{construct(t,args){return Reflect.construct(t,args.length?args:[D.now()+offset])},apply(){return new D(D.now()+offset).toString()},get(t,k,r){return k==='now'?()=>D.now()+offset:Reflect.get(t,k,r)}});
 Object.defineProperty(navigator,'language',{value:'ru-RU',configurable:true});
 const key='bodyforge:pilot:v1';
 if(localStorage.getItem('bf-rollback-qa:seed')===null){
  localStorage.setItem(key,raw);localStorage.setItem(key+':backup',fallback);
  if(stagedValue!==null)localStorage.setItem(key+':replace-pending:v1',stagedValue);
  localStorage.setItem('bf-rollback-qa:seed','1');
 }
 window.__bfRollbackDocument=crypto.randomUUID();
 window.__bfCameraCalls=0;
 if(navigator.mediaDevices)Object.defineProperty(navigator.mediaDevices,'getUserMedia',{configurable:true,value:()=>{window.__bfCameraCalls++;return Promise.reject(new DOMException('QA camera denied','NotAllowedError'))}});
}
async function runCase(origin,mode){
 const prefix='bf-rollback-qa-'+mode+'-',dir=fs.mkdtempSync(path.join(os.tmpdir(),prefix));
 let chrome,identity,ws,seq=0,stage='startup',exceptions=0,checks=0,documentId=null;
 const pending=new Map();
 function check(ok,label){assert.ok(ok,label);checks++;console.log('CHECK '+mode+' '+label)}
 function cdp(method,params={}){
  return new Promise((resolve,reject)=>{
   const id=++seq,timer=setTimeout(()=>{pending.delete(id);reject(Error('CDP timeout'))},15000);
   pending.set(id,{resolve,reject,timer});
   try{ws.send(JSON.stringify({id,method,params}))}catch(e){clearTimeout(timer);pending.delete(id);reject(e)}
  });
 }
 async function js(expression){
  const r=await cdp('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
  if(r.exceptionDetails)throw Error('evaluation failed');return r.result.value;
 }
 async function until(expr){
  const deadline=Date.now()+35000;
  while(Date.now()<deadline){
   if(await js(expr))return;
   await pause(120);
  }
  throw Error('readiness timeout');
 }
 const wallet='(()=>{const p=JSON.parse(localStorage.getItem("bodyforge:pilot:v1")||"null");return p?{xp:p.xp,coins:p.coins,id:p.profileId,ids:p.creditedWorkoutIds,workouts:p.workouts.map(w=>[w.id,w.repetitions,w.durationMs]),last:p.game.lastLoginDay}:null})()';
 const bytes='JSON.stringify(["bodyforge:pilot:v1","bodyforge:pilot:v1:backup","bodyforge:pilot:v1:replace-pending:v1"].map(k=>localStorage.getItem(k)))';
 const created='document.querySelector(".app-shell")?.dataset.fighterCreated==="true"&&document.visibilityState==="visible"';
 const blocked='!!document.querySelector("[data-replacement-recovery]")&&!document.querySelector(".app-shell")';
 async function navigate(slot,expectBlocked){
  if(documentId!==null)assert.equal(await js('window.__bfCameraCalls'),0);
  active=slot;stage='navigate-'+(slot===old?'old':'modern');
  await requirePreviewOrigin(origin,slot.entryHash);
  const nav=await cdp('Page.navigate',{url:origin+'/'});assert.ok(!nav.errorText);await cdp('Page.bringToFront');
  await until('typeof window.__bfRollbackDocument==="string"&&window.__bfRollbackDocument!=='+JSON.stringify(documentId)+'&&document.readyState!=="loading"&&'+(expectBlocked?'('+blocked+')':'('+created+')'));
  documentId=await js('window.__bfRollbackDocument');
  const hashes=await js('(async()=>{const sha=async u=>{const r=await fetch(u,{cache:"no-store",redirect:"error"});return [...new Uint8Array(await crypto.subtle.digest("SHA-256",await r.arrayBuffer()))].map(x=>x.toString(16).padStart(2,"0")).join("")};return [await sha("/"),await sha('+JSON.stringify(slot.entry)+')];})()');
  check(hashes[0]===slot.index&&hashes[1]===slot.entryHash,'pinned '+(slot===old?'old':'modern')+' served');
  check(await js('window.__bfCameraCalls===0'),'no camera request');
 }
 async function claim(expected){
  stage='claim-login';
  await until('!!document.querySelector(".mobile-nav button:nth-child(3):not(:disabled)")');
  check(await js('(()=>{const b=document.querySelector(".mobile-nav button:nth-child(3)");if(!b||b.disabled)return false;b.click();return true})()'),'open forge');
  await until('document.querySelector(".app-shell")?.dataset.screen==="forge"&&!!document.querySelector("#quests button:not(:disabled)")');
  check(await js('(()=>{const b=document.querySelector("#quests button");if(!b||b.disabled||!b.isConnected)return false;b.click();return true})()'),'single synthetic login action');
  await until('JSON.parse(localStorage.getItem("bodyforge:pilot:v1")).coins==='+expected+'&&JSON.parse(localStorage.getItem("bodyforge:pilot:v1")).game.lastLoginDay==='+JSON.stringify(date));
  check((await js(wallet)).coins===expected,'reward read-back');
 }
 try{
  chrome=spawn(process.env.CHROME_PATH||'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',['--headless=new','--disable-webgl','--no-first-run','--no-default-browser-check','--disable-background-networking','--disable-component-update','--no-proxy-server','--remote-debugging-address=127.0.0.1','--remote-debugging-port=0','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1','--user-data-dir='+dir,'about:blank'],{stdio:'ignore',windowsHide:true});
  identity=await waitForOwnedBrowser(dir,chrome);const tab=await newOwnedPage(identity);ws=new WebSocket(tab.webSocketDebuggerUrl);
  await new Promise((resolve,reject)=>{const t=setTimeout(()=>reject(Error('CDP open timeout')),5000);ws.addEventListener('open',()=>{clearTimeout(t);resolve()},{once:true});ws.addEventListener('error',()=>{clearTimeout(t);reject(Error('CDP open failed'))},{once:true})});
  ws.addEventListener('message',e=>{const m=JSON.parse(e.data),p=pending.get(m.id);if(p){pending.delete(m.id);clearTimeout(p.timer);m.error?p.reject(Error('CDP protocol')):p.resolve(m.result)}else if(m.method==='Runtime.exceptionThrown')exceptions++});
  await cdp('Page.enable');await cdp('Runtime.enable');await cdp('Network.enable');
  await cdp('Network.setCacheDisabled',{cacheDisabled:true});await cdp('Network.setBypassServiceWorker',{bypass:true});
  await cdp('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});await cdp('Emulation.setTimezoneOverride',{timezoneId:'UTC'});
  await cdp('Page.addScriptToEvaluateOnNewDocument',{source:'('+fixture.toString()+')('+[origin,seedRaw,priorRaw,mode==='pending'?staged:null].map(JSON.stringify).join(',')+')'});
  if(mode==='legacy'){
   await navigate(old,false);
   const before=await js(wallet);check(before.coins===35&&before.xp===120&&before.id===seed.profileId,'old legacy wallet visible');
   await navigate(modern,false);check(JSON.stringify(await js(wallet))===JSON.stringify(before),'upgrade preserves semantic wallet/history');
   await navigate(old,false);check(JSON.stringify(await js(wallet))===JSON.stringify(before),'downgrade preserves semantic wallet/history');
   await claim(45);
   await navigate(modern,false);const after=await js(wallet);
   check(after.coins===45&&after.xp===120&&after.id===before.id&&JSON.stringify(after.workouts)===JSON.stringify(before.workouts)&&JSON.stringify(after.ids)===JSON.stringify(before.ids),'forward reload keeps reward and ledger');
  }else{
   await navigate(modern,true);
   const original=await js(bytes);
   check(original===JSON.stringify([seedRaw,priorRaw,staged]),'new client blocks staged replacement and preserves original pair');
   await navigate(old,false);
   check(await js('localStorage.getItem('+JSON.stringify(key+':replace-pending:v1')+')=== '+JSON.stringify(staged)),'unresolved marker still present on old client');
   await claim(45);
   const changed=await js(bytes);
   check(changed!==original,'old client writes while replacement unresolved');
   check(JSON.parse(changed)[2]===staged,'old client does not settle replacement marker');
   await navigate(modern,true);
   check(await js(bytes)===changed,'new client blocks again without rewriting divergent pair');
  }
  check(exceptions===0&&await js('window.__bfCameraCalls===0'),'no uncaught exceptions or camera request');
  return {mode,checks,syntheticOnly:true,oldWriteObserved:mode==='pending'};
 }catch(e){console.error('BF704_ROLLBACK_PROBE_INCOMPLETE',mode,stage);throw e}
 finally{for(const p of pending.values()){clearTimeout(p.timer);p.reject(Error('cleanup'))}pending.clear();ws?.close();if(chrome)await cleanupOwnedChrome(dir,prefix,chrome,identity)}
}
try{
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)});
 const origin='http://127.0.0.1:'+server.address().port;
 const results=[];
 for(const mode of ['legacy','pending'])results.push(await runCase(origin,mode));
 assert.equal(results[0].checks,16);assert.equal(results[1].checks,15);
 const receipt={schemaVersion:1,status:'blocked',reason:'historical-client-ignores-replacement-marker',rollbackEligible:false,
  oldIndexSha256:old.index,oldEntrySha256:old.entryHash,modernIndexSha256:modern.index,modernEntrySha256:modern.entryHash,
  results,ownedBrowsersCleaned:2,syntheticOnly:true,liveDeployment:false};
 console.log('BF704_ROLLBACK_COMPATIBILITY_BLOCKED '+JSON.stringify(receipt));
 // Default is a fail-closed eligibility check. Explicit --probe is diagnostic only.
 process.exitCode=probe?0:2;
}finally{await new Promise(resolve=>{server.close(resolve);server.closeAllConnections()})}
