// Local-only V39 admission smoke. Own Vite origin, owned disposable Chrome,
// synthetic fixture only; no owner browser, camera, or production assets.
import {createServer} from 'vite';
import {spawn} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {waitForOwnedBrowser,newOwnedPage,closeOwnedPage,cleanupOwnedChrome,requireDevOrigin} from './owned-chrome.mjs';
import {inspectMobileWallet} from './mobile-wallet-evidence.mjs';

const root=process.cwd(),prefix='bf-regional-entry-';
const artifactRoot=path.join(root,'.bodyforge-qa');
fs.mkdirSync(artifactRoot,{recursive:true});
const artifacts=fs.mkdtempSync(path.join(artifactRoot,prefix));
const profile=fs.mkdtempSync(path.join(os.tmpdir(),prefix));
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const q=s=>'document.querySelector('+JSON.stringify(s)+')';
const hero='#forge .studio-preview canvas';
const legacyHero='#forge .studio-preview [data-avatar-asset]';
const dashboard='.character-card canvas';
const key='bodyforge:pilot:v1';
let server,chrome,identity,target,socket,seq=0,checks=0;
const pending=new Map(),exceptions=[],screens=[];
function check(value,label){assert(value,label);checks++;console.log('PASS',label);}
function cdp(method,params={}){
  return new Promise((resolve,reject)=>{
    const id=++seq,timer=setTimeout(()=>{pending.delete(id);reject(Error('CDP timeout: '+method))},25000);
    pending.set(id,m=>{clearTimeout(timer);m.error?reject(Error(JSON.stringify(m.error))):resolve(m.result)});
    socket.send(JSON.stringify({id,method,params}));
  });
}
async function js(expression){
  const r=await cdp('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
  if(r.exceptionDetails)throw Error('Browser evaluation failed: '+r.exceptionDetails.text);
  return r.result.value;
}
async function until(expression,label,timeout=60000){
  const deadline=performance.now()+timeout;
  do{if(await js(expression))return;await sleep(180)}while(performance.now()<deadline);
  throw Error('TIMEOUT '+label);
}
async function click(selector){
  check(await js('(()=>{const e='+q(selector)+';if(!e||e.disabled||!e.getClientRects().length)return false;e.scrollIntoView({block:"center",behavior:"instant"});e.click();return true})()'),'click '+selector);
}
async function screen(name,selector){
  await js(q(selector)?.toString()+'?.scrollIntoView({block:"center",behavior:"instant"});true');
  await sleep(500);
  const shot=await cdp('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
  const data=Buffer.from(shot.data,'base64'),file=path.join(artifacts,name+'.png');
  assert(data.length>1000,'Empty screenshot');
  fs.writeFileSync(file,data,{flag:'wx'});
  const receipt={file,bytes:data.length,sha256:createHash('sha256').update(data).digest('hex')};screens.push(receipt);
  console.log('BF_SCREENSHOT',JSON.stringify(receipt));
}
async function navigate(url){
  const before=await js('performance.timeOrigin');
  await cdp('Page.navigate',{url});
  await until('location.href==='+JSON.stringify(url)+'&&performance.timeOrigin!=='+JSON.stringify(before)+'&&!!document.querySelector(".app-shell")','app shell on exact new document',90000);
}
const raw=()=>js('localStorage.getItem('+JSON.stringify(key)+')');
const wallet=async expected=>js('('+inspectMobileWallet.toString()+')('+JSON.stringify(expected)+')');
async function settled(expected){
  const deadline=performance.now()+45000;
  let status;
  do{status=await wallet(expected);if(status==='settled')return;await sleep(200)}while(performance.now()<deadline);
  throw Error('Wallet receipt not settled: '+status);
}
const state=()=>js('JSON.parse(localStorage.getItem('+JSON.stringify(key)+'))');
const geometry=()=>js('JSON.parse('+q(hero)+'.dataset.zoneGeometry)');
const weights=()=>js('JSON.parse('+q(hero)+'.dataset.foundationWeights)');
async function openHero(regional){
  await click('.mobile-nav button:nth-child(3)');
  await until('document.querySelector(".app-shell")?.dataset.screen==="forge"&&!!'+q('#forge .studio-muscle-panel'),'Hero screen');
  await js(q('#forge .studio-preview')+'?.scrollIntoView({block:"center",behavior:"instant"});true');
  if(regional)await until(q(hero)+'?.dataset.foundationReview==="BF_CC0_ZONES_V39"&&!!'+q(hero)+'?.dataset.zoneGeometry','V39 ready',90000);
  else await until(q(legacyHero)+'?.dataset.avatarSource==="cc0"&&'+q(legacyHero)+'?.dataset.avatarAsset!=="foundation"','legacy renderer ready',90000);
}
try{
  server=await createServer({root,mode:'regional',logLevel:'silent',server:{host:'127.0.0.1',port:0,strictPort:true,open:false,hmr:false}});
  await server.listen();
  const address=server.httpServer.address();
  assert(address&&typeof address!=='string'&&address.address==='127.0.0.1');
  const origin='http://127.0.0.1:'+address.port;
  await requireDevOrigin(origin);
  const available=await fetch(origin+'/_bodyforge/review/scan-pigment-v39.bin',{redirect:'error',signal:AbortSignal.timeout(10000)});
  check(available.status===200&&Number(available.headers.get('content-length'))===2591823,'pinned V39 local pigment route');
  const bytes=Buffer.from(await available.arrayBuffer());
  check(createHash('sha256').update(bytes).digest('hex')==='ff63eb8d7c576e87602d491ac7e3d7aa47500b0133ccb1c5c1d5701c723e7722','pigment HTTP bytes verified');
  chrome=spawn(process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',[
    '--headless=new','--no-first-run','--no-default-browser-check','--disable-background-networking','--disable-component-update','--no-proxy-server',
    '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1','--remote-debugging-address=127.0.0.1','--remote-debugging-port=0','--user-data-dir='+profile,
    '--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader','about:blank'
  ],{stdio:'ignore',windowsHide:true});
  identity=await waitForOwnedBrowser(profile,chrome);
  target=await newOwnedPage(identity);
  socket=new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve,reject)=>{const timeout=setTimeout(()=>reject(Error('Owned page open timeout')),5000);socket.addEventListener('open',()=>{clearTimeout(timeout);resolve()},{once:true});socket.addEventListener('error',()=>{clearTimeout(timeout);reject(Error('Owned page open failed'))},{once:true})});
  socket.addEventListener('message',e=>{const m=JSON.parse(e.data.toString());if(pending.has(m.id)){pending.get(m.id)(m);pending.delete(m.id)}if(m.method==='Runtime.exceptionThrown')exceptions.push(m.params.exceptionDetails.text)});
  await cdp('Runtime.enable');await cdp('Page.enable');await cdp('Network.enable');
  await cdp('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
  await cdp('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
  // Insert the complete legacy fixture only on first navigation in a fresh,
  // isolated Chrome profile. The application's own writer settles all purchases.
  await cdp('Page.addScriptToEvaluateOnNewDocument',{source:
    'if(location.origin==='+JSON.stringify(origin)+'&&!sessionStorage.getItem("bf-regional-fixture")){'+
    'if(localStorage.getItem('+JSON.stringify(key)+')!==null)throw Error("Nonempty test origin");'+
    'const d=new Date(),day=[d.getFullYear(),String(d.getMonth()+1).padStart(2,"0"),String(d.getDate()).padStart(2,"0")].join("-");'+
    'const p={profileId:"qa-regional-entry",creditedWorkoutIds:[],xp:500,coins:100,workouts:[],game:{created:true,nickname:"QA REGIONAL",build:"solid",muscles:{arms:1,core:0,legs:0,back:0},outfit:"base",ownedOutfits:["base"],lastLoginDay:day,lastQuestClaimDay:null,highestClearedFloor:0,bestGhost:null}};'+
    'localStorage.setItem('+JSON.stringify(key)+',JSON.stringify(p));sessionStorage.setItem("bf-regional-fixture","1");}'});
  await navigate(origin+'/?avatarFoundation=legacy');
  await openHero(false);
  check(await js('document.querySelectorAll("#forge .muscle-card").length===4&&!document.querySelector("[data-regional-muscles]")'),'explicit legacy route shows four original upgrades');
  const initial=await raw();
  await screen('01-legacy-hero','#forge .studio-preview');
  await navigate(origin+'/');
  await js(q('.character-card')+'?.scrollIntoView({block:"center",behavior:"instant"});true');
  await until(q(dashboard)+'?.dataset.foundationReview==="BF_CC0_ZONES_V39"','normal dashboard V39',90000);
  check(await js('location.search===""'),'no review query');
  await openHero(true);
  check(await js('document.querySelector("[data-regional-muscles]")!==null'),'regional panel in ordinary Hero');
  check(await raw()===initial,'switching routes and viewing model preserves legacy bytes');
  await screen('02-v39-full','#forge .studio-preview');
  const groups={arms:['shoulders','biceps','triceps','forearms'],core:['chest','abs','obliques'],legs:['quads','hamstrings','glutes','calves'],back:['traps','lats','midback','lowerback']};
  for(const [group,ids] of Object.entries(groups)){
    await click('[data-zone-group='+group+']');
    check(JSON.stringify(await js('Array.from(document.querySelectorAll("[data-zone]"),e=>e.dataset.zone)'))===JSON.stringify(ids),'exact zone cards '+group);
  }
  await click('[data-zone-group=arms]');
  await click('[data-zone-view=biceps]');
  await until(q(hero)+'?.dataset.foundationReview==="BF_CC0_ZONES_V39"&&'+q('[data-zone-upgrade=biceps]')+'?.disabled===false','paid readiness');
  const before=await state(),g0=await geometry(),w0=await weights();
  check(before.coins===100&&before.xp===500&&before.game.zoneProgress===undefined,'legacy preimage, no implicit migration');
  check(await js(q('[data-zone=biceps]')+'.dataset.zoneLevel')==='2','legacy 1/5 projected to 2/12');
  await screen('03-v39-before','#forge .studio-preview');
  await click('[data-zone-upgrade=biceps]');
  await until('JSON.parse(localStorage.getItem('+JSON.stringify(key)+'))?.game?.zoneProgress?.levels?.biceps===3','one saved regional point');
  await settled({coins:75,arms:1,outfit:'base',build:'solid',xp:500,workoutCount:0});
  await until(q('[data-zone=biceps]')+'?.dataset.zoneLevel==="3"&&JSON.parse('+q(hero)+'.dataset.foundationWeights).BICEPS_VOLUME===0.25','regional geometry updated');
  const after=await state(),g1=await geometry(),w1=await weights();
  const expected=Object.fromEntries(Object.entries(groups).flatMap(([group,ids])=>ids.map(id=>[id,group==='arms'?(id==='biceps'?3:2):0])));
  check(after.coins===75&&after.xp===before.xp&&JSON.stringify(after.workouts)===JSON.stringify(before.workouts),'exact debit and history preserved');
  check(Object.keys(expected).every(id=>after.game.zoneProgress.levels[id]===expected[id])&&Object.keys(after.game.zoneProgress.levels).length===15,'exact one-zone migration and upgrade');
  check(JSON.stringify(Object.keys(w1).filter(k=>w0[k]!==w1[k]))===JSON.stringify(['BICEPS_VOLUME','BICEPS_RELIEF']),'only selected geometry channels changed');
  check(g1.revision>g0.revision&&Object.entries(g1.meshes).some(([id,m])=>m.position!==g0.meshes[id]?.position),'real vertex buffer fingerprint changed');
  await screen('04-v39-after','#forge .studio-preview');
  const settledRaw=await raw();
  await navigate(origin+'/');
  await openHero(true);
  await until(q('[data-zone=biceps]')+'?.dataset.zoneLevel==="3"','reload level restored');
  await settled({coins:75,arms:1,outfit:'base',build:'solid',xp:500,workoutCount:0});
  check(await raw()===settledRaw,'reload preserves exact settled profile bytes');
  check(await js('JSON.parse('+q(hero)+'.dataset.foundationWeights).BICEPS_VOLUME===0.25'),'reload restores regional geometry');
  // Live native-clock V39 gaze: observe a held target at distinct breath
  // samples, then a different target; no fake clock or profile mutation.
  await cdp('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'no-preference'}]});
  await js(q('#forge .studio-preview')+'?.scrollIntoView({block:"center",behavior:"instant"});true');
  await until(q(hero)+'?.dataset.renderLoop==="idle-motion"','live regional idle',30000);
  const ocularDeadline=performance.now()+60000, seenGaze=new Map();
  while(performance.now()<ocularDeadline){
    const sample=await js('(()=>{const e='+q(hero)+';return {gaze:e?.dataset.idleGaze,breath:e?.dataset.idleBreath,loop:e?.dataset.renderLoop}})()');
    if(sample.loop!=='idle-motion')throw Error('Regional motion stopped before gaze evidence');
    if(sample.gaze==='0.500'||sample.gaze==='-0.340'){
      if(!seenGaze.has(sample.gaze))seenGaze.set(sample.gaze,new Set());
      seenGaze.get(sample.gaze).add(sample.breath);
      if(seenGaze.has('0.500')&&seenGaze.has('-0.340')&&[...seenGaze.values()].some(s=>s.size>=2))break;
    }
    await sleep(30);
  }
  const ocular={changed:seenGaze.has('0.500')&&seenGaze.has('-0.340'),held:[...seenGaze.values()].some(s=>s.size>=2)};
  check(ocular.changed&&ocular.held,'native V39 gaze holds targets and changes direction');
  await cdp('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
  await until(q(hero)+'?.dataset.renderLoop==="on-demand"&&'+q(hero)+'?.dataset.idleGaze==="0.000"','reduced motion resets gaze',15000);
  check(await raw()===settledRaw,'ocular animation and reset preserve wallet bytes');
  // A real native WebGL context loss after successful admission must
  // revoke the paid controls even though the React component stays mounted.
  await until(q('[data-zone-upgrade=biceps]')+'?.disabled===false','paid readiness before native loss');
  check(await js('(()=>{const canvas='+q(hero)+';const gl=canvas?.getContext("webgl2");const ext=gl?.getExtension("WEBGL_lose_context");if(!ext||gl.isContextLost())return false;ext.loseContext();return true})()'),'native WebGL loss injected into only the studio canvas');
  await until('!!'+q('#forge .studio-preview [data-3d-status=fallback]')+'&&!'+q(hero),'lost context shows fallback');
  check(await js('Array.from(document.querySelectorAll("[data-zone-upgrade]")).length>0&&Array.from(document.querySelectorAll("[data-zone-upgrade]")).every(e=>e.disabled)'),'lost context blocks paid regional controls');
  // A disabled button cannot dispatch a second purchase; never replay a
  // business action through synthetic or trusted events.
  check(await raw()===settledRaw,'context loss preserves the exact settled profile');
  await click('[data-zone-group=legs]');
  check(await js('Array.from(document.querySelectorAll("[data-zone-upgrade]")).every(e=>e.disabled)'),'other regional group remains blocked after loss');
  check(await raw()===settledRaw,'viewing another zone during fallback preserves wallet');
  await navigate(origin+'/');
  await openHero(true);
  await until(q('[data-zone-upgrade=biceps]')+'?.disabled===false','fresh valid renderer restores paid controls');
  check(await raw()===settledRaw,'fresh valid renderer restores exact saved levels');
  // Force a missing local resource on a new document; purchases must fail closed.
  await cdp('Network.setBlockedURLs',{urls:[origin+'/_bodyforge/review/scan-pigment-v39.bin']});
  await navigate(origin+'/');
  await click('.mobile-nav button:nth-child(3)');
  await until(q(hero)+'?.dataset.foundationReview==="unavailable"','missing V39 asset fallback',90000);
  check(await js('!!document.querySelector("[data-regional-muscles]")&&Array.from(document.querySelectorAll("[data-zone-upgrade]")).length>0&&Array.from(document.querySelectorAll("[data-zone-upgrade]")).every(e=>e.disabled)'),'failed asset blocks regional purchases');
  check(await raw()===settledRaw,'failed asset does not alter saved levels or wallet');
  check(exceptions.length===0,'no uncaught exceptions');
  const proof={checks,actualV39:true,plainUrl:true,legacyCompatible:true,independentPurchase:true,receiptSettled:true,reloaded:true,contextLossClosed:true,missingAssetClosed:true,gazeFixations:true,gazeReducedMotionReset:true,screens};
  fs.writeFileSync(path.join(artifacts,'receipt.json'),JSON.stringify(proof,null,2),{flag:'wx'});
  console.log('BF_REGIONAL_STUDIO_PASS',JSON.stringify(proof));
}catch(e){console.error('BF_REGIONAL_STUDIO_FAIL',e?.stack||String(e));if(socket?.readyState===WebSocket.OPEN){const status=await js('({screen:document.querySelector(".app-shell")?.dataset.screen,canvas:[...document.querySelectorAll("canvas")].map(e=>({review:e.dataset.foundationReview,geometry:!!e.dataset.zoneGeometry})),shell:[...document.querySelectorAll("[data-avatar-asset]")].map(e=>e.dataset.avatarAsset),regional:!!document.querySelector("[data-regional-muscles]"),assets:performance.getEntriesByType("resource").filter(e=>e.name.includes("/_bodyforge/review/")).map(e=>({name:e.name.split("/").at(-1),status:e.responseStatus}))})').catch(()=>null);console.error('BF_REGIONAL_STATUS',JSON.stringify(status));}process.exitCode=1}
finally{
  socket?.close();
  try{if(target&&identity)await closeOwnedPage(identity,target)}catch(e){console.error('QA_OWNED_PAGE_CLOSE',e.message);process.exitCode||=1}
  finally{try{if(chrome)await cleanupOwnedChrome(profile,prefix,chrome,identity);else fs.rmSync(profile,{recursive:true,force:true})}catch(e){console.error('QA_CLEANUP_ERROR',e.message);process.exitCode||=1}finally{await server?.close()}}
}
