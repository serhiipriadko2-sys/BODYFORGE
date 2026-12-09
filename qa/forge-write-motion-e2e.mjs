// Real production UI, temporary loopback origin and disposable Chrome only.
// A held lock creates an observable saving interval without altering the app deadline.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {waitForOwnedBrowser,newOwnedPage,cleanupOwnedChrome,requirePreviewOrigin} from './owned-chrome.mjs';
import {connectPilotCdp} from './pilot-cdp.mjs';
import {inspectMobileWallet,inspectMobileWalletFailureContext} from './mobile-wallet-evidence.mjs';
const delay=ms=>new Promise(r=>setTimeout(r,ms));
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const origin=process.env.BODYFORGE_QA_ORIGIN;
const indexHash=process.env.BODYFORGE_QA_EXPECT_INDEX_SHA256;
const entryHash=process.env.BODYFORGE_QA_EXPECT_ENTRY_SHA256;
let chrome,identity,socket,profile,completion;
async function verifyBuild(){
 await requirePreviewOrigin(origin,entryHash);
 assert.match(indexHash??'',/^[a-f0-9]{64}$/);
 const response=await fetch(origin+'/',{redirect:'error',signal:AbortSignal.timeout(10000)});
 assert.equal(response.status,200);
 assert.equal(sha(Buffer.from(await response.arrayBuffer())),indexHash);
}
const prefix='bf-forge-write-motion-';
let checks=0;
function check(value,label){assert.ok(value,label);checks++;console.log('PASS '+label)}
try{
 await verifyBuild();
 console.log('PREVIEW_EXACT PASS '+entryHash);
 profile=mkdtempSync(join(tmpdir(),prefix));
 chrome=spawn(process.env.CHROME_PATH||'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',[
  '--headless=new','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader',
  '--no-first-run','--no-default-browser-check','--disable-background-networking','--disable-component-update',
  '--no-proxy-server','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',
  '--remote-allow-origins=*','--remote-debugging-address=127.0.0.1','--remote-debugging-port=0',
  '--user-data-dir='+profile,'about:blank'
 ],{stdio:'ignore',windowsHide:true});
 identity=await waitForOwnedBrowser(profile,chrome);
 const target=await newOwnedPage(identity);socket=new WebSocket(target.webSocketDebuggerUrl);
 const c=await connectPilotCdp(socket,{commandTimeoutMs:20000});
 const js=async expression=>{const r=await c.request('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw Error('QA evaluation failed');return r.result.value};
 async function until(expression,label,timeout=30000){
  const end=Date.now()+timeout;
  do{if(await js(expression))return;await delay(80)}while(Date.now()<end);
  throw Error('TIMEOUT '+label);
 }
 const fixture={profileId:'qa-forge-write-motion',xp:500,coins:245,workouts:[],creditedWorkoutIds:[],game:{created:true,nickname:'QA MOTION',build:'solid'}};
 const primary='bodyforge:pilot:v1';
 await c.request('Page.enable');
 await c.request('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
 await c.request('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'no-preference'}]});
 await c.request('Page.addScriptToEvaluateOnNewDocument',{source:'if(location.origin==='+JSON.stringify(origin)+'&&localStorage.getItem('+JSON.stringify(primary)+')===null){localStorage.setItem('+JSON.stringify(primary)+','+JSON.stringify(JSON.stringify(fixture))+')} '});
 await c.request('Page.navigate',{url:origin+'/'});
 await c.request('Page.bringToFront');
 await until('location.origin==='+JSON.stringify(origin)+'&&document.querySelector(".app-shell")?.dataset.fighterCreated==="true"&&!document.querySelector("[data-storage-status]")','fixture ready');
 await js('document.querySelector(".mobile-nav button:nth-child(3)").click();true');
 await until('document.querySelector(".app-shell")?.dataset.screen==="forge"&&!!document.querySelector("#forge [data-muscle-upgrade=arms]")','forge ready');
 await js('document.querySelector("#forge .studio-preview").scrollIntoView({block:"start",behavior:"instant"});true');
 const canvas='document.querySelector("#forge canvas")',button='document.querySelector("#forge [data-muscle-upgrade=arms]")';
 await until(canvas+'?.dataset.renderLoop==="idle-motion"&&'+canvas+'?.closest("[data-avatar-source]")?.dataset.avatarSource==="cc0"&&!'+button+'.disabled','animated CC0 avatar ready');
 check(await js('window.__qaCanvas='+canvas+';window.__qaCanvas.isConnected'),'animated avatar mounted');
 const bytes='JSON.stringify(['+JSON.stringify(primary)+','+JSON.stringify(primary+':backup')+','+JSON.stringify(primary+':epoch')+'].map(key=>localStorage.getItem(key)))';
 const before=await js(bytes);
 check(await js('new Promise(ready=>{window.__qaHold=navigator.locks.request('+JSON.stringify(primary+':write')+',async()=>{await new Promise(release=>{window.__qaHolding=true;window.__qaRelease=()=>{window.__qaHolding=false;release()};setTimeout(window.__qaRelease,8000);ready(true)})})})'),'synthetic holder acquired native lock');
 let observed;
 try{
  check(await js('(()=>{const e='+button+';if(!e||e.disabled)return false;e.click();return true})()'),'purchase dispatched exactly once');
  await until(button+'?.disabled===true','saving state while lock held',6000);
  // Allow the React effect to apply the selected animation policy.
  await delay(250);
  observed=await js('({loop:'+canvas+'?.dataset.renderLoop,same:'+canvas+'===window.__qaCanvas,holding:window.__qaHolding===true,unchanged:'+bytes+'==='+JSON.stringify(before)+',preferred:document.querySelector("[data-avatar-motion]")?.getAttribute("aria-pressed")})');
  console.log('FORGE_WRITE_MOTION '+JSON.stringify(observed));
  check(observed.holding&&observed.same&&observed.unchanged&&observed.preferred==='true','same avatar and exact old wallet while queued');
 }finally{
  await js('(async()=>{window.__qaRelease();await window.__qaHold;return true})()');
 }
 const expected={coins:220,arms:1,outfit:'base',loginClaimed:false,build:'solid',xp:500,workoutCount:0};
 const receipt='('+inspectMobileWallet.toString()+')('+JSON.stringify(expected)+')';
 try{await until(button+'?.disabled===false&&!document.querySelector("[data-storage-status]")','purchase UI settled');
  await until(receipt+'.then(value=>value==="settled")','exact settled purchase receipt');
 }catch(error){
  console.log('FORGE_WRITE_FAILURE_CONTEXT',JSON.stringify(await js('('+inspectMobileWalletFailureContext.toString()+')('+JSON.stringify(expected)+','+JSON.stringify({...expected,coins:245,arms:0})+')').catch(()=>null)));
  throw error;
 }
 check(await js(receipt)==='settled','one 25-coin debit and one level persisted');
 await until(canvas+'?.dataset.renderLoop==="idle-motion"&&!'+button+'.disabled','animation resumes after settlement');
 check(await js(canvas+'===window.__qaCanvas'),'same canvas after settlement');
 check(observed.loop==='on-demand','idle motion suspended during pending write');
 await verifyBuild();
 completion={checks,syntheticOnly:true,indexSha256:indexHash,entrySha256:entryHash,exactDebit:true,unchangedWhileHeld:observed.unchanged,sameCanvas:observed.same,motionSuspended:observed.loop==='on-demand',motionResumed:true};
}catch(error){console.error('BODYFORGE_FORGE_WRITE_MOTION_FAIL '+error.message);process.exitCode=1}
finally{
 socket?.close();
 if(chrome)try{await cleanupOwnedChrome(profile,prefix,chrome,identity)}catch{console.error('BODYFORGE_FORGE_WRITE_MOTION_CLEANUP_UNVERIFIED');process.exitCode=1}
}
if(!process.exitCode&&completion)console.log('BODYFORGE_FORGE_WRITE_MOTION_PASS '+JSON.stringify(completion));
