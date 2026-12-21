// BF-704: exact historical rollback is NOT equivalent to save compatibility.
// Local, synthetic, same-origin browser probe. Never deploys or reads a player profile.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import http from 'node:http';
import {createHash} from 'node:crypto';
import {spawn} from 'node:child_process';
import {isDeepStrictEqual} from 'node:util';
import {offlineManifestForFiles,renderOfflineWorker,OFFLINE_WORKER_FILE,POSE_RUNTIME_PINS} from './offline-worker-build.mjs';
import {MODEL_REQUIREMENT,RUNTIME_FILES,verifyInstalledRuntime} from './offline-pose-pack.mjs';
import {expectedShellKeys,expectedTrainingCount,allPinsServedByWorker} from './rollback-probe-inventory.mjs';
import {MODEL_DIR,readVerifiedModel} from './offline-pose-model.mjs';
import {requirePreviewOrigin,waitForOwnedBrowser,newOwnedPage,cleanupOwnedChrome} from './owned-chrome.mjs';

const args=process.argv.slice(2);
assert.ok(args.length===0||(args.length===1&&['--probe','--baseline-probe','--offline-probe','--training-probe'].includes(args[0])),'Unsupported rollback probe mode');
const offlineProbe=args[0]==='--offline-probe';
const trainingProbe=args[0]==='--training-probe';
const workerProbe=offlineProbe||trainingProbe;
const baselineProbe=args[0]==='--baseline-probe'||workerProbe;
const probe=args[0]==='--probe'||baselineProbe;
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
// Baseline is the independently measured 6dd8a5f distribution from CI 48290144353.
const baselineRoot=process.env.BODYFORGE_QA_BASELINE_ROOT;
function baselineManifest(){
 assert.ok(typeof baselineRoot==='string'&&path.isAbsolute(baselineRoot),'Absolute baseline worktree required');
 const raw=exactFile(path.join(baselineRoot,'.bodyforge-qa','bf704-rehearsal','release-manifest.json'));
 assert.equal(sha(raw),'7f240fa6202857b492a5aa2e531c99c21c6504c1c3600b20b345c22d38a28b74','Baseline manifest is not the measured CI-matching artifact');
 const m=JSON.parse(raw);
 assert.equal(m.schemaVersion,1);assert.equal(m.count,102);assert.equal(m.bytes,36247293);
 assert.equal(m.files.length,m.count);
 assert.equal(sha(JSON.stringify(m.files)),'90f030b8d6c1a1fab77452a5fd6e02bce1d1df6d993e67f756635d7381985b62');
 assert.equal(m.files.reduce((n,f)=>n+f.bytes,0),m.bytes);
 return m.files;
}
function historicalManifest(){
 const raw=exactFile(archive+'/release-manifest.json');
 assert.equal(sha(raw),'e0b55c4fb3187627370faafece7b03b4c22c20daecef392fef5f06c454e10d60');
 const m=JSON.parse(raw);assert.deepEqual(m.counts,{files:51,bytes:30722265});
 assert.equal(m.items.length,m.counts.files);
 return m.items;
}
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
const old=baselineProbe?slot(path.join(baselineRoot??'','dist'),baselineManifest()):slot(archive+'/site',historicalManifest());
const modern=slot('dist');
assert.equal(old.map.size,baselineProbe?102:51);
assert.equal(old.index,baselineProbe?'89c8f4d42eba041cefed76e62393390d06bd23a93ee81f30cfaabf99a7bfd2b5':'1f8b32d5379d9520ef8fb1b1932077dca44f54b9727fdcd8bf1c64ff8e0e1e72');
if(baselineProbe)assert.equal(old.entryHash,'cf931b5c7f20a3b1f8dfe3d0318cc2e2b08720bb1f2490da95fd43e558a1c394');
assert.equal(modern.index,expectedIndex);assert.equal(modern.entryHash,expectedEntry);
assert.notEqual(old.index,modern.index);
const workerPath='/'+OFFLINE_WORKER_FILE;
async function prepareShell(slot,root){
 const rows=[...slot.map].filter(([url])=>url!==workerPath).map(([url,f])=>({path:url.slice(1),bytes:f.bytes.length,sha256:f.digest}));
 // Regenerate the exact distribution worker first. This binds the local shell
 // to the same worker implementation and verified app bytes, without fetching
 // the training runtime or model.
 const training=Buffer.from(await renderOfflineWorker(root,offlineManifestForFiles(rows,'training')),'utf8');
 assert.ok(slot.map.get(workerPath)?.bytes.equals(training),'Production worker differs from regenerated worker');
 const manifest=offlineManifestForFiles(rows,'shell');
 const bytes=Buffer.from(await renderOfflineWorker(root,manifest),'utf8');
 return {manifest,bytes,digest:sha(bytes)};
}
if(offlineProbe){
 old.shell=await prepareShell(old,baselineRoot);
 modern.shell=await prepareShell(modern,process.cwd());
 assert.notEqual(old.shell.manifest.version,modern.shell.manifest.version);
 for(const slot of [old,modern]) {
  const expected=expectedShellKeys(slot.map.keys(),workerPath,POSE_RUNTIME_PINS);
  assert.deepEqual(slot.shell.manifest.entries.map(entry=>entry.key).sort(),expected);
 }
}
// Training probe uses the exact production worker, not a local-only shell.
 // Seed only verified pose assets into an incomplete synthetic cache. The
 // production worker must verify and populate the complete inventory and commit readiness.
const trainingSeedFiles=new Map();
let trainingManifest,trainingImage,trainingPins,trainingBundle,trainingReceipt;
// BF-603: the pinned runtime is served from the app origin and cached by the worker.
const wasmBase='/mediapipe';
if(trainingProbe){
 const fixtureRoot=process.env.BODYFORGE_QA_TRAINING_FIXTURE_ROOT;
 assert.ok(typeof fixtureRoot==='string'&&path.isAbsolute(fixtureRoot),'Absolute synthetic fixture root required');
 const sdk=path.resolve('node_modules','@mediapipe','tasks-vision');
 await verifyInstalledRuntime(sdk);
 const rows=[...modern.map].filter(([url])=>url!==workerPath).map(([url,f])=>({path:url.slice(1),bytes:f.bytes.length,sha256:f.digest}));
 trainingManifest=offlineManifestForFiles(rows,'training');
 const generated=Buffer.from(await renderOfflineWorker(process.cwd(),trainingManifest),'utf8');
 assert.ok(modern.map.get(workerPath)?.bytes.equals(generated),'Exact production training worker required');
 const bundles=[...modern.map.keys()].filter(k=>/^\/assets\/vision_bundle-[A-Za-z0-9_-]{8}\.js$/.test(k));
 assert.equal(bundles.length,1);trainingBundle=bundles[0];
 trainingImage=exactFile(path.join(fixtureRoot,'.bodyforge-qa/bf703-repro-20261127-r2/mobile/screenshots/bf-qa-mobile-forge.png'));
 assert.equal(trainingImage.length,195637);assert.equal(sha(trainingImage),'c8afd6a636f47349acb985c24dac5ccce3149519faeb69861477c8f4ecc75b0e');
 const model=await readVerifiedModel(path.join(fixtureRoot,MODEL_DIR));
 const assets=new Map(RUNTIME_FILES.filter(p=>p.path.startsWith('wasm/')).map(p=>{
  const key=wasmBase+'/'+p.path.slice(5);
  const shipped=modern.map.get(key);
  assert.ok(shipped&&shipped.bytes.length===p.bytes&&shipped.digest===p.sha256,'shipped runtime bytes must equal the SDK pin');
  return [key,exactFile(path.join(sdk,...p.path.split('/')))];
 }));
 assets.set(MODEL_REQUIREMENT.url,model);
 trainingPins=trainingManifest.entries.filter(e=>e.key.startsWith(wasmBase+'/')||e.key.startsWith('https://')).map((pin,i)=>{
  const bytes=assets.get(pin.key);
  assert.ok(bytes&&bytes.length===pin.bytes&&sha(bytes)===pin.sha256);
  // Seed verified local runtime bytes from the artifact fixture and the remote
  // model from a synthetic same-origin route; both must match their pins.
  const remote=pin.key.startsWith('https://');
  const route=remote?'/__bf704_training_seed/'+i:pin.key;
  const type=mime[path.extname(pin.key)]||'application/octet-stream';
  if(remote)trainingSeedFiles.set(route,{bytes,mime:type});
  return {...pin,route,type};
 });
 assert.equal(trainingPins.length,7);assert.equal(assets.size,7);
 assert.equal(trainingPins.filter(p=>!p.key.startsWith('https://')).length,6);
 assert.equal(trainingManifest.entries.length,expectedTrainingCount(modern.map.keys(),workerPath,trainingPins));
}
let active=old,online=true,corrupt=false,offlineAssetRequests=0;
const server=http.createServer((req,res)=>{
 if(req.method!=='GET'||req.headers.host!=='127.0.0.1:'+server.address().port){res.writeHead(404);res.end();return}
 if(!online){
  if(req.url!==workerPath)offlineAssetRequests++;
  res.writeHead(503,{'Cache-Control':'no-store'});res.end('QA offline');return;
 }
 if(offlineProbe&&req.url===workerPath){
  const body=active.shell.bytes;
  res.writeHead(200,{'Cache-Control':'no-store','Content-Type':'text/javascript; charset=utf-8','Content-Length':body.length});res.end(body);return;
 }
 const route=req.url==='/'?'/index.html':req.url;
 const file=active.map.get(route)??trainingSeedFiles.get(route);
 if(!file){res.writeHead(404,{'Cache-Control':'no-store'});res.end();return}
 const body=offlineProbe&&corrupt&&route==='/index.html'?old.map.get('/index.html').bytes:file.bytes;
 res.writeHead(200,{'Cache-Control':'no-store','Content-Type':file.mime,'Content-Length':body.length,'X-Content-Type-Options':'nosniff','Permissions-Policy':'camera=(), microphone=(), geolocation=()'});
 res.end(body);
});
const pause=ms=>new Promise(r=>setTimeout(r,ms));
const date='2026-12-08';
const workout={id:'rollback-qa-workout',finishedAt:'2026-12-07T10:00:00.000Z',durationMs:35000,repetitions:20,xp:120};
const seed={profileId:'rollback-qa-profile',creditedWorkoutIds:[workout.id],totals:{workouts:1,repetitions:20,bestDurationMs:35000},xp:120,coins:35,workouts:[workout],game:{created:true,nickname:'ROLLBACK QA',build:'lean',muscles:{arms:0,core:0,legs:0,back:0},outfit:'base',ownedOutfits:['base'],lastLoginDay:null,lastQuestClaimDay:null,highestClearedFloor:0,bestGhost:null}};
if(baselineProbe)workout.receipt={schemaVersion:1,workoutId:workout.id,goal:{unit:'repetitions',target:20},grants:[
 {schemaVersion:1,policyVersion:1,rewardId:'workout-base:'+workout.id,sourceType:'workout-base',sourceId:workout.id,xpDelta:120,coinDelta:35,grantedAt:workout.finishedAt}]};
const seedRaw=JSON.stringify(seed),priorRaw=JSON.stringify({...seed,coins:25});
const staged=JSON.stringify({version:2,transactionId:'11111111-2222-4333-8444-555555555555',beforeEpoch:null,before:{primary:seedRaw,backup:priorRaw},after:{primary:JSON.stringify({...seed,coins:45}),backup:seedRaw},auxiliary:{avatarLook:null,appearance:null,manualSteps:null,dailyPlan:null}});
const markerForMode=mode=>mode==='pending'?staged:mode==='malformed'?'{broken':mode==='retired'?'{"format":"bodyforge-legacy-retired"}':null;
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
 const pending=new Map(),servedByWorker=new Set(),workerResponses=new Set();
 function check(ok,label){assert.ok(ok,label);checks++;console.log('CHECK '+mode+' '+label)}
 function cdp(method,params={},timeout=15000){
  return new Promise((resolve,reject)=>{
   const id=++seq,timer=setTimeout(()=>{pending.delete(id);reject(Error('CDP timeout'))},timeout);
   pending.set(id,{resolve,reject,timer});
   try{ws.send(JSON.stringify({id,method,params}))}catch(e){clearTimeout(timer);pending.delete(id);reject(e)}
  });
 }
 async function js(expression,timeout=15000){
  const r=await cdp('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true},timeout);
  if(r.exceptionDetails)throw Error('evaluation failed');return r.result.value;
 }
 async function until(expr,timeout=35000){
  const deadline=Date.now()+timeout;
  while(Date.now()<deadline){
   if(await js(expr))return;
   await pause(120);
  }
  throw Error('readiness timeout');
 }
 const wallet='(()=>{const p=JSON.parse(localStorage.getItem("bodyforge:pilot:v1")||"null");return p?{xp:p.xp,coins:p.coins,id:p.profileId,ids:p.creditedWorkoutIds,workouts:p.workouts.map(w=>[w.id,w.repetitions,w.durationMs,w.receipt??null]),totals:p.totals,last:p.game.lastLoginDay}:null})()';
 const bytes='JSON.stringify(["bodyforge:pilot:v1","bodyforge:pilot:v1:backup","bodyforge:pilot:v1:replace-pending:v1"].map(k=>localStorage.getItem(k)))';
 const created='document.querySelector(".app-shell")?.dataset.fighterCreated==="true"&&document.visibilityState==="visible"';
 const blocked=mode==='retired'?'document.querySelector("[data-entry-route=blocked]")?.dataset.entryReason==="retirement-invalid"&&!document.querySelector(".app-shell")':'!!document.querySelector("[data-replacement-recovery]")&&!document.querySelector(".app-shell")';
 async function navigate(slot,expectBlocked){
  if(documentId!==null)assert.equal(await js('window.__bfCameraCalls'),0);
  active=slot;stage='navigate-'+(slot===old?'old':'modern');
  if(online)await requirePreviewOrigin(origin,slot.entryHash);
  servedByWorker.clear();workerResponses.clear();
  const nav=await cdp('Page.navigate',{url:origin+'/'});assert.ok(!nav.errorText);await cdp('Page.bringToFront');
  await until('typeof window.__bfRollbackDocument==="string"&&window.__bfRollbackDocument!=='+JSON.stringify(documentId)+'&&document.readyState!=="loading"&&'+(expectBlocked?'('+blocked+')':'('+created+')'));
  documentId=await js('window.__bfRollbackDocument');
  const hashes=await js('(async()=>{const sha=async u=>{const r=await fetch(u,{cache:"no-store",redirect:"error"});return [...new Uint8Array(await crypto.subtle.digest("SHA-256",await r.arrayBuffer()))].map(x=>x.toString(16).padStart(2,"0")).join("")};return [await sha('+JSON.stringify(workerProbe?"/index.html":"/")+'),await sha('+JSON.stringify(slot.entry)+')];})()');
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
  ws.addEventListener('message',e=>{const m=JSON.parse(e.data),p=pending.get(m.id);if(p){pending.delete(m.id);clearTimeout(p.timer);m.error?p.reject(Error('CDP protocol')):p.resolve(m.result)}else if(m.method==='Runtime.exceptionThrown')exceptions++;else if(m.method==='Network.responseReceived'&&m.params.response.fromServiceWorker){workerResponses.add(m.params.response.url);if(['Document','Script'].includes(m.params.type))servedByWorker.add(m.params.response.url)}});
  await cdp('Page.enable');await cdp('Runtime.enable');await cdp('Network.enable');
  await cdp('Network.setCacheDisabled',{cacheDisabled:true});await cdp('Network.setBypassServiceWorker',{bypass:!workerProbe});
  await cdp('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});await cdp('Emulation.setTimezoneOverride',{timezoneId:'UTC'});
  await cdp('Page.addScriptToEvaluateOnNewDocument',{source:'('+fixture.toString()+')('+[origin,seedRaw,priorRaw,markerForMode(mode)].map(JSON.stringify).join(',')+')'});
  if(trainingProbe){
   stage='training-load-candidate';
   await navigate(modern,false);
   const original=await js(bytes);
   check(isDeepStrictEqual(JSON.parse(original),[seedRaw,priorRaw,null]),'synthetic profile and backup loaded');
   check(await js('!navigator.serviceWorker.controller'),'no automatic registration');
   const name='bodyforge-offline-v1-'+trainingManifest.version;
   const marker=origin+'/__bodyforge_offline/commit/'+trainingManifest.version;
   const pinned=JSON.stringify(trainingPins);
   stage='training-seed';
   const seeded=await js('(async()=>{if((await caches.keys()).length)throw Error("unexpected cache");const c=await caches.open('+JSON.stringify(name)+');for(const p of '+pinned+'){const r=await fetch(p.route,{cache:"no-store",redirect:"error",credentials:"omit"});if(!r.ok)throw Error("seed HTTP");const b=await r.arrayBuffer(),h=[...new Uint8Array(await crypto.subtle.digest("SHA-256",b))].map(x=>x.toString(16).padStart(2,"0")).join("");if(b.byteLength!==p.bytes||h!==p.sha256)throw Error("seed bytes");await c.put(p.key,new Response(b,{headers:{"Content-Type":p.type,"Access-Control-Allow-Origin":"*","Cache-Control":"no-store"}}))}return {count:(await c.keys()).length,committed:!!await c.match('+JSON.stringify(marker)+')}})()',90000);
   check(seeded.count===7&&!seeded.committed,'only pinned pose bytes seeded without a commit marker');
   check(await js(bytes)===original,'seeding preserves save');
   stage='training-install';
   await js('navigator.serviceWorker.register('+JSON.stringify(workerPath)+',{scope:"/",updateViaCache:"none"}).then(()=>true)');
   await until('(async()=>{const r=await navigator.serviceWorker.getRegistration();return r?.active?.state==="activated"})()',90000);
   const askStatus=activeWorker=>js('(async()=>{const w='+(activeWorker?'(await navigator.serviceWorker.getRegistration())?.active':'navigator.serviceWorker.controller')+';if(!w)return null;return new Promise(resolve=>{const c=new MessageChannel(),t=setTimeout(()=>{c.port1.close();resolve(null)},30000);c.port1.onmessage=e=>{clearTimeout(t);c.port1.close();resolve(e.data)};w.postMessage("BODYFORGE_OFFLINE_STATUS_V1",[c.port2])})})()',35000);
   const total=trainingManifest.entries.reduce((n,p)=>n+p.bytes,0);
   const ready=s=>s?.schema===1&&s.kind==='training'&&s.state==='ready'&&s.version===trainingManifest.version&&s.count===trainingManifest.entries.length&&s.bytes===total;
   check(ready(await askStatus(true)),'production worker verified and committed complete training cache');
   check(await js('(async()=>{const c=await caches.open('+JSON.stringify(name)+');return (await c.keys()).length=== '+(trainingManifest.entries.length+1)+'&&!!await c.match('+JSON.stringify(marker)+')})()'),'worker created full inventory and commit marker');
   check(await js('!navigator.serviceWorker.controller'),'installation does not force claim');
   check(await js(bytes)===original,'installation preserves exact save');
   stage='training-offline-reload';
   online=false;
   await cdp('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
   await navigate(modern,false);
   check(await js('navigator.onLine===false&&!!navigator.serviceWorker.controller'),'actual application controlled while offline');
   check(servedByWorker.has(origin+'/')&&servedByWorker.has(origin+modern.entry),'actual document and entry served by worker');
   check(ready(await askStatus(false)),'complete training cache remains ready offline');
   check(await js(bytes)===original,'offline reopen preserves save');
   stage='training-inference';
   const dataUrl='data:image/png;base64,'+trainingImage.toString('base64');
   const result=await js('(async()=>{const pins='+pinned+';const checkPin=async p=>{const r=await fetch(p.key,{mode:"cors",cache:"no-store",redirect:"error",credentials:"omit"});if(!r.ok)throw Error("offline asset unavailable");const b=await r.arrayBuffer(),h=[...new Uint8Array(await crypto.subtle.digest("SHA-256",b))].map(x=>x.toString(16).padStart(2,"0")).join("");if(b.byteLength!==p.bytes||h!==p.sha256)throw Error("offline asset hash");return new Uint8Array(b)};let model;for(const p of pins){const b=await checkPin(p);if(p.key==='+JSON.stringify(MODEL_REQUIREMENT.url)+')model=b}if(!model)throw Error("model missing");const {FilesetResolver,PoseLandmarker}=await import('+JSON.stringify(trainingBundle)+');const f=await FilesetResolver.forVisionTasks('+JSON.stringify(wasmBase)+');if(!pins.some(p=>p.key===f.wasmLoaderPath)||!pins.some(p=>p.key===f.wasmBinaryPath)||f.wasmLoaderPath.slice(0,-3)!==f.wasmBinaryPath.slice(0,-5))throw Error("resolver pair");let task;try{task=await PoseLandmarker.createFromOptions(f,{baseOptions:{modelAssetBuffer:model,delegate:"CPU"},runningMode:"VIDEO",numPoses:1,outputSegmentationMasks:false,minPoseDetectionConfidence:.55,minPosePresenceConfidence:.55,minTrackingConfidence:.55});const image=new Image();image.src='+JSON.stringify(dataUrl)+';await image.decode();if(image.naturalWidth!==390||image.naturalHeight!==844)throw Error("fixture geometry");const canvas=document.createElement("canvas");canvas.width=320;canvas.height=480;const ctx=canvas.getContext("2d",{alpha:false});ctx.fillStyle="#18202a";ctx.fillRect(0,0,320,480);const count=r=>{if(!Array.isArray(r.landmarks)||!Array.isArray(r.worldLandmarks)||r.landmarks.length!==r.worldLandmarks.length||r.landmarks.length>1)throw Error("pose shape");for(const list of [r.landmarks,r.worldLandmarks])for(const pose of list)if(pose.length!==33||!pose.every(p=>Number.isFinite(p.x)&&Number.isFinite(p.y)&&Number.isFinite(p.z)))throw Error("landmark shape");return r.landmarks.length};const negative=[0,33,66].map(t=>count(task.detectForVideo(canvas,t)));ctx.drawImage(image,85,35,220,330,0,0,320,480);const positive=[100,133,166].map(t=>count(task.detectForVideo(canvas,t)));return {hashes:pins.length,modelBytes:model.byteLength,negative,positive,landmarks:33,delegate:"CPU",loader:f.wasmLoaderPath,binary:f.wasmBinaryPath}}finally{task?.close()}})()',120000);
   check(result.hashes===7&&result.modelBytes===MODEL_REQUIREMENT.bytes,'all external training assets verified offline');
   check(allPinsServedByWorker(trainingPins,workerResponses,origin),'all seven pinned pose assets served by worker');
   check(workerResponses.has(origin+trainingBundle),'production MediaPipe bundle served by worker');
   check(isDeepStrictEqual(result.negative,[0,0,0]),'blank synthetic frames do not produce a pose');
   check(result.positive.includes(1)&&result.landmarks===33,'actual offline CPU inference detects synthetic pose');
   check(await js(bytes)===original,'inference preserves exact save');
   check(offlineAssetRequests===0,'no application asset request reached offline server');
   stage='training-missing-model';
   check(await js('(async()=>{const c=await caches.open('+JSON.stringify(name)+');return c.delete('+JSON.stringify(MODEL_REQUIREMENT.url)+')})()'),'remove only synthetic cached model');
   check((await askStatus(false))?.state==='corrupt','missing model invalidates readiness');
   check(await js('fetch('+JSON.stringify(MODEL_REQUIREMENT.url)+',{mode:"cors",credentials:"omit",cache:"no-store"}).then(r=>r.status)')===503,'missing model fails closed offline');
   check(await js(bytes)===original,'failed model fetch preserves save');
   trainingReceipt={workerSha256:modern.map.get(workerPath).digest,version:trainingManifest.version,entries:trainingManifest.entries.length,bytes:total,seededPoseEntries:7,seededRemoteEntries:1,liveDownload:'not-run',inference:result,offlineAssetRequests};
  }else if(offlineProbe){
   const cacheName=slot=>'bodyforge-offline-v1-'+slot.shell.manifest.version;
   const cacheExists=slot=>js('caches.has('+JSON.stringify(cacheName(slot))+')');
   const status=async(activeWorker=false)=>js('(async()=>{const w='+ (activeWorker?'(await navigator.serviceWorker.getRegistration())?.active':'navigator.serviceWorker.controller')+';if(!w)return null;return new Promise(resolve=>{const c=new MessageChannel(),t=setTimeout(()=>{c.port1.close();resolve(null)},12000);c.port1.onmessage=e=>{clearTimeout(t);c.port1.close();resolve(e.data)};w.postMessage("BODYFORGE_OFFLINE_STATUS_V1",[c.port2])})})()',20000);
   async function ready(slot,activeWorker=false){
    const s=await status(activeWorker);
    return s?.schema===1&&s.kind==='shell'&&s.state==='ready'&&s.version===slot.shell.manifest.version&&s.count===slot.shell.manifest.entries.length;
   }
   async function controlled(slot){
    await navigate(slot,false);
    check(await js('!!navigator.serviceWorker.controller')&&await ready(slot),'expected shell worker controls application');
    check(servedByWorker.has(origin+'/')&&servedByWorker.has(origin+slot.entry),'actual navigation and entry served by worker');
   }
   async function waitUpdate(slot,state){
    active=slot;
    const result=await js('(async()=>{const r=await navigator.serviceWorker.getRegistration();const states=[];const found=()=>{const w=r.installing;if(w){states.push(w.state);w.addEventListener("statechange",()=>states.push(w.state))}};r.addEventListener("updatefound",found);try{await r.update();const end=Date.now()+60000;while(Date.now()<end){if(states.includes('+JSON.stringify(state)+')||('+JSON.stringify(state)+'==="installed"&&r.waiting))return {states,waiting:!!r.waiting};await new Promise(r=>setTimeout(r,150))}return {timeout:true,states}}finally{r.removeEventListener("updatefound",found)}})()',75000);
    check(!result.timeout&&(state==='installed'?result.waiting:result.states.includes('redundant')&&!result.waiting),'worker transition '+state);
   }
   async function reopen(slot){
    assert.equal(await js('window.__bfCameraCalls'),0);
    await cdp('Page.navigate',{url:'about:blank'});
    documentId=null;
    await pause(2000);
    await controlled(slot);
   }
   stage='offline-install-baseline';
   await navigate(old,false);
   check(await js('!navigator.serviceWorker.controller'),'no automatic registration');
   const original=await js(bytes);
   check(isDeepStrictEqual(JSON.parse(original),[seedRaw,priorRaw,null]),'synthetic profile and backup loaded');
   await js('navigator.serviceWorker.register('+JSON.stringify(workerPath)+',{scope:"/",updateViaCache:"none"}).then(()=>true)');
   await until('(async()=>{const r=await navigator.serviceWorker.getRegistration();return r?.active?.state==="activated"})()');
   check(await ready(old,true),'baseline shell installed with verified local files');
   check(await js('!navigator.serviceWorker.controller'),'installation does not force claim');
   await controlled(old);
   check(await js(bytes)===original,'installation and reopen preserve exact save');
   stage='offline-bad-update';corrupt=true;
   await waitUpdate(modern,'redundant');corrupt=false;
   check(await ready(old)&&await cacheExists(old)&&!await cacheExists(modern),'corrupt update retains verified previous cache');
   check(await js(bytes)===original,'rejected update preserves save');
   stage='offline-good-update';
   await waitUpdate(modern,'installed');
   check(await ready(old)&&await cacheExists(old)&&await cacheExists(modern),'new cache waits while old app stays controlled');
   check(await js(bytes)===original,'waiting update preserves save');
   stage='offline-activate-candidate';
   await reopen(modern);
   check(!await cacheExists(old)&&await cacheExists(modern),'retired cache removed only after old page left');
   check(await js(bytes)===original,'activation preserves save');
   const before=await js(wallet);
   await claim(45);
   const paid=await js(wallet),paidRaw=await js(bytes);
   check(isDeepStrictEqual({...paid,coins:before.coins,last:before.last},before),'candidate reward preserves workout receipt and ledger');
   stage='offline-candidate-reload';online=false;
   await cdp('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
   await controlled(modern);
   check(await js('navigator.onLine===false')&&await js(bytes)===paidRaw,'offline reload retains exact paid profile and backup');
   check(offlineAssetRequests===0,'no application asset request reached offline server');
   stage='offline-rollback';online=true;
   await cdp('Network.emulateNetworkConditions',{offline:false,latency:0,downloadThroughput:-1,uploadThroughput:-1});
   await waitUpdate(old,'installed');
   check(await ready(modern)&&await cacheExists(modern)&&await cacheExists(old),'rollback waits for current controlled page');
   check(await js(bytes)===paidRaw,'waiting rollback preserves exact save');
   await reopen(old);
   check(!await cacheExists(modern)&&await cacheExists(old),'candidate cache retired after rollback activation');
   check(isDeepStrictEqual(await js(wallet),paid)&&await js(bytes)===paidRaw,'rollback preserves paid wallet and exact profile pair');
   await until('!!document.querySelector(".mobile-nav button:nth-child(3):not(:disabled)")');
   check(await js('(()=>{const b=document.querySelector(".mobile-nav button:nth-child(3)");if(!b||b.disabled)return false;b.click();return true})()'),'open baseline forge after rollback');
   await until('document.querySelector(".app-shell")?.dataset.screen==="forge"&&!!document.querySelector("#quests button")');
   check(await js('document.querySelector("#quests button")?.disabled===true'),'rollback does not allow same-day reward again');
   stage='offline-restore-candidate';
   await waitUpdate(modern,'installed');
   check(await ready(old)&&await js(bytes)===paidRaw,'restoration waits without rewriting save');
   await reopen(modern);
   check(!await cacheExists(old)&&await cacheExists(modern),'restored candidate owns only its verified cache');
   check(await js(bytes)===paidRaw,'restoration preserves exact save');
  }else if(baselineProbe&&mode==='legacy'){
   await navigate(modern,false);
   const before=await js(wallet);
   check(before.coins===35&&before.xp===120&&before.id===seed.profileId,'modern wallet visible');
   check(isDeepStrictEqual(before.workouts[0][3],workout.receipt),'historical reward receipt retained');
   await claim(45);
   const paid=await js(wallet),paidRaw=await js(bytes);
   check(isDeepStrictEqual({...paid,coins:before.coins,last:before.last},before),'new reward changes only expected wallet projection');
   const previous=JSON.parse(JSON.parse(paidRaw)[1]);
   check(previous.coins===35&&previous.profileId===before.id&&isDeepStrictEqual(previous.workouts[0].receipt,workout.receipt),'backup retains pre-reward evidence');
   await navigate(old,false);
   check(isDeepStrictEqual(await js(wallet),paid),'baseline sees new reward and full ledger');
   await until('!!document.querySelector(".mobile-nav button:nth-child(3):not(:disabled)")');
   check(await js('(()=>{const b=document.querySelector(".mobile-nav button:nth-child(3)");if(!b||b.disabled)return false;b.click();return true})()'),'open baseline forge');
   await until('document.querySelector(".app-shell")?.dataset.screen==="forge"&&!!document.querySelector("#quests button")');
   check(await js('document.querySelector("#quests button")?.disabled===true'),'same-day reward is unavailable in baseline');
   check(await js(bytes)===paidRaw,'baseline navigation preserves exact profile and backup');
   await navigate(modern,false);
   check(isDeepStrictEqual(await js(wallet),paid)&&await js(bytes)===paidRaw,'return to candidate preserves exact paid state');
  }else if(baselineProbe){
   const original=JSON.stringify([seedRaw,priorRaw,markerForMode(mode)]);
   for(const slot of [modern,old,modern]){
    await navigate(slot,true);
    check(await js(bytes)===original,'blocked client preserves original profile pair and marker');
   }
  }else if(mode==='legacy'){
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
  return {mode,checks,syntheticOnly:true,oldWriteObserved:!baselineProbe&&mode==='pending'};
 }catch(e){console.error('BF704_ROLLBACK_PROBE_INCOMPLETE',mode,stage);throw e}
 finally{for(const p of pending.values()){clearTimeout(p.timer);p.reject(Error('cleanup'))}pending.clear();ws?.close();if(chrome)await cleanupOwnedChrome(dir,prefix,chrome,identity)}
}
try{
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)});
 const origin='http://127.0.0.1:'+server.address().port;
 const results=[];
 const modes=trainingProbe?['training']:offlineProbe?['offline']:baselineProbe?['legacy','pending','malformed','retired']:['legacy','pending'];
 for(const mode of modes)results.push(await runCase(origin,mode));
 assert.deepEqual(results.map(r=>r.checks),trainingProbe?[28]:offlineProbe?[53]:baselineProbe?[19,10,10,10]:[16,15]);
 const receipt={schemaVersion:1,status:baselineProbe?'bounded-pass':'blocked',
  ...(trainingProbe?{scope:'actual-production-training-worker-preseeded-remote-assets',training:trainingReceipt}:{}),
  ...(offlineProbe?{scope:'actual-build-local-shell-workers',productionWorkersReproduced:2,oldShellVersion:old.shell.manifest.version,modernShellVersion:modern.shell.manifest.version,oldShellWorkerSha256:old.shell.digest,modernShellWorkerSha256:modern.shell.digest,offlineAssetRequests,trainingWorker:'not-run'}:{}),
  reason:trainingProbe?'production-training-cache-serves-verified-offline-inference':offlineProbe?'shell-update-and-rollback-preserve-tested-save':baselineProbe?'baseline-preserves-tested-wallet-and-recovery-fences':'historical-client-ignores-replacement-marker',rollbackEligible:false,
  ...(baselineProbe?{baselineCommit:'6dd8a5f347b47b27447e3a9a257e3e65528a57bb',baselineManifestSha256:'7f240fa6202857b492a5aa2e531c99c21c6504c1c3600b20b345c22d38a28b74'}:{}),
  oldIndexSha256:old.index,oldEntrySha256:old.entryHash,modernIndexSha256:modern.index,modernEntrySha256:modern.entryHash,
  results,ownedBrowsersCleaned:modes.length,syntheticOnly:true,liveDeployment:false};
 console.log((trainingProbe?'BF704_TRAINING_OFFLINE_BOUNDED_PASS':offlineProbe?'BF704_OFFLINE_COMPATIBILITY_BOUNDED_PASS':baselineProbe?'BF704_BASELINE_COMPATIBILITY_BOUNDED_PASS':'BF704_ROLLBACK_COMPATIBILITY_BLOCKED')+' '+JSON.stringify(receipt));
 // Default is a fail-closed eligibility check. Explicit --probe is diagnostic only.
 process.exitCode=probe?0:2;
}finally{await new Promise(resolve=>{server.close(resolve);server.closeAllConnections()})}
