// BF-405: honest manual-step feedback in the actual production UI.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { requirePreviewOrigin, waitForOwnedBrowser, newOwnedPage, cleanupOwnedChrome } from './owned-chrome.mjs';

const origin=process.env.BODYFORGE_QA_ORIGIN;
const key='bodyforge:manual-steps:v1';
const prefix='bf-steps-feedback-';
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const pending=new Map();
const feedbackSequence=[];
let profile,chrome,identity,ws,completion,seq=0,checks=0,exceptions=0;
function check(ok,label){assert.ok(ok,label);checks++;console.log('PASS',label)}
function cdp(method,params={}){
  return new Promise((resolve,reject)=>{
    const id=++seq,timer=setTimeout(()=>{pending.delete(id);reject(Error('CDP timeout: '+method))},12000);
    pending.set(id,{resolve,reject,timer,method});
    try{ws.send(JSON.stringify({id,method,params}))}
    catch{clearTimeout(timer);pending.delete(id);reject(Error('CDP send: '+method))}
  });
}
async function js(expression){
  const result=await cdp('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
  if(result.exceptionDetails)throw Error('Browser evaluation failed');
  return result.result.value;
}
async function until(expression,label){
  const deadline=Date.now()+30000;
  while(Date.now()<deadline){if(await js(expression))return;await pause(100)}
  throw Error('TIMEOUT '+label);
}
const feedback=()=>js('document.querySelector("#bf-steps-feedback")?.dataset.stepFeedback');
async function input(value){
  await js('(()=>{const e=document.querySelector("#bf-steps-today");Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(e,'+JSON.stringify(value)+');e.dispatchEvent(new Event("input",{bubbles:true}));return true})()');
  await until('document.querySelector("#bf-steps-today")?.value==='+JSON.stringify(value),'controlled draft');
}
async function save(){
  await js('document.querySelector("#step-log button").click();true');
}
async function state(expected){
  await until('document.querySelector("#bf-steps-feedback")?.dataset.stepFeedback==='+JSON.stringify(expected),'feedback '+expected);
  const observed=await feedback();
  check(observed===expected,'feedback '+expected);
  feedbackSequence.push(observed);
  check(await js('window.__bfStatusNode===document.querySelector("#bf-steps-feedback")'),'same mounted status region');
}
function installFixture(allowedOrigin,seed,stepsKey){
  if(location.origin!==allowedOrigin)return;
  const RealDate=Date;let epoch=Date.parse('2026-12-08T12:00:00Z');
  globalThis.Date=new Proxy(RealDate,{
    construct(target,args){return Reflect.construct(target,args.length?args:[epoch])},
    apply(){return new RealDate(epoch).toString()},
    get(target,key,receiver){return key==='now'?()=>epoch:Reflect.get(target,key,receiver)},
  });
  window.__bfNextDay=()=>{epoch+=86400000;document.dispatchEvent(new Event('visibilitychange'));return true};
  Object.defineProperty(navigator,'language',{value:'ru-RU',configurable:true});
  if(localStorage.getItem('bodyforge:pilot:v1')===null)localStorage.setItem('bodyforge:pilot:v1',seed);
  const original=Storage.prototype.setItem;
  window.__bfStepWrites=0;window.__bfDenyStepWrite=false;
  Storage.prototype.setItem=function(k,v){
    if(this===localStorage&&k===stepsKey){
      window.__bfStepWrites++;
      if(window.__bfDenyStepWrite)throw new DOMException('Synthetic quota failure','QuotaExceededError');
    }
    return original.call(this,k,v);
  };
  window.__bfCameraAttempts=0;
  if(navigator.mediaDevices)Object.defineProperty(navigator.mediaDevices,'getUserMedia',{configurable:true,value:()=>{
    window.__bfCameraAttempts++;return Promise.reject(new DOMException('QA camera disabled','NotAllowedError'));
  }});
}
try{
  const build=await requirePreviewOrigin(origin,process.env.BODYFORGE_QA_EXPECT_ENTRY_SHA256);
  const expectedIndex=process.env.BODYFORGE_QA_EXPECT_INDEX_SHA256;
  assert.match(expectedIndex??'',/^[a-f0-9]{64}$/);
  const seed=JSON.stringify({xp:120,coins:35,workouts:[],game:{created:true,nickname:'STEPS QA',build:'lean',muscles:{arms:0,core:0,legs:0,back:0},outfit:'base',ownedOutfits:['base'],lastLoginDay:null,lastQuestClaimDay:null,highestClearedFloor:0,bestGhost:null}});
  profile=fs.mkdtempSync(path.join(os.tmpdir(),prefix));
  chrome=spawn(process.env.CHROME_PATH||'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',[
    '--headless=new','--disable-webgl','--no-first-run','--no-default-browser-check','--disable-background-networking',
    '--disable-component-update','--no-proxy-server','--remote-debugging-address=127.0.0.1','--remote-debugging-port=0',
    '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1','--user-data-dir='+profile,'about:blank'
  ],{stdio:'ignore',windowsHide:true});
  identity=await waitForOwnedBrowser(profile,chrome);
  const tab=await newOwnedPage(identity);
  ws=new WebSocket(tab.webSocketDebuggerUrl);
  await new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(Error('CDP open timeout')),5000);
    ws.addEventListener('open',()=>{clearTimeout(timer);resolve()},{once:true});
    ws.addEventListener('error',()=>{clearTimeout(timer);reject(Error('CDP open failed'))},{once:true});
  });
  ws.addEventListener('message',event=>{
    const m=JSON.parse(event.data),p=pending.get(m.id);
    if(p){pending.delete(m.id);clearTimeout(p.timer);m.error?p.reject(Error('CDP command failed: '+p.method)):p.resolve(m.result)}
    else if(m.method==='Runtime.exceptionThrown')exceptions++;
  });
  await cdp('Page.enable');await cdp('Runtime.enable');await cdp('Network.enable');
  await cdp('Network.setCacheDisabled',{cacheDisabled:true});
  await cdp('Network.setBypassServiceWorker',{bypass:true});
  await cdp('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
  await cdp('Emulation.setTimezoneOverride',{timezoneId:'UTC'});
  await cdp('Page.addScriptToEvaluateOnNewDocument',{source:'('+installFixture.toString()+')('+JSON.stringify(origin)+','+JSON.stringify(seed)+','+JSON.stringify(key)+')'});
  const navigation=await cdp('Page.navigate',{url:origin+'/'});
  assert.ok(!navigation.errorText);await cdp('Page.bringToFront');
  await until('document.querySelector(".app-shell")?.dataset.fighterCreated==="true"&&document.visibilityState==="visible"','synthetic fighter ready');
  const hashExpression='async path=>{const r=await fetch(path,{cache:"no-store",redirect:"error"});if(!r.ok)return null;return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",await r.arrayBuffer())),b=>b.toString(16).padStart(2,"0")).join("")}';
  const entrySha256=await js('('+hashExpression+')('+JSON.stringify(build.entry)+')');
  const indexSha256=await js('('+hashExpression+')("/")');
  check(entrySha256===build.sha256&&indexSha256===expectedIndex,'exact compiled HTML and JS hashes');
  await js('document.querySelector(".mobile-nav button:nth-child(2)").click();true');
  await until('document.querySelector(".app-shell")?.dataset.screen==="challenge"&&document.querySelector("#step-log summary")?.getClientRects().length>0','steps visible');
  await js('document.querySelector("#step-log summary").click();true');
  await until('document.querySelector("#step-log details")?.open&&document.querySelector("#bf-steps-today")?.getClientRects().length>0','steps editor open');
  check(await js('(()=>{const node=document.querySelector("#bf-steps-feedback");window.__bfStatusNode=node;return node?.getAttribute("role")==="status"&&node?.getAttribute("aria-atomic")==="true"&&!node.textContent})()'),'empty live status already mounted');
  const gameBytes='JSON.stringify(["bodyforge:pilot:v1","bodyforge:pilot:v1:backup"].map(k=>localStorage.getItem(k)))';
  const raw='localStorage.getItem('+JSON.stringify(key)+')';
  const before=await js(gameBytes);
  check(await js(raw)===null,'no synthetic step record on entry');
  await input('1000');await state('draftUnsaved');
  check(await js(raw)===null&&await js('window.__bfStepWrites')===0,'draft makes zero writes');
  await save();await state('saved');
  const saved=await js(raw);
  check(JSON.parse(saved).count===1000&&await js('window.__bfStepWrites')===1,'first explicit save persisted');
  await input('2000');await state('draftUnsaved');
  check(await js(raw)===saved&&await js('document.querySelector("[data-manual-steps]")?.dataset.manualSteps')==='1000','unsaved draft does not replace confirmed count');
  await input('100001');await save();await state('invalidCount');
  check(await js('document.querySelector("#bf-steps-today")?.getAttribute("aria-invalid")==="true"&&document.querySelector("#bf-steps-today")?.getAttribute("aria-describedby")?.split(" ").includes("bf-steps-feedback")'),'invalid input is described accessibly');
  check(await js(raw)===saved&&await js('window.__bfStepWrites')===1,'invalid count makes zero writes');
  await input('2500');await state('draftUnsaved');
  check(await js('!document.querySelector("#bf-steps-today")?.hasAttribute("aria-invalid")'),'corrected input clears obsolete invalid status');
  await js('window.__bfDenyStepWrite=true');
  await save();await state('writeFailed');
  check(await js(raw)===saved,'denied write preserves acknowledged bytes');
  await js('window.__bfDenyStepWrite=false');
  await save();await state('saved');
  check(JSON.parse(await js(raw)).count===2500,'explicit retry persists corrected count');
  await input('2700');await state('draftUnsaved');
  // A separate, same-origin document causes a native storage event.
  await js('(async()=>{const f=document.createElement("iframe");f.hidden=true;f.srcdoc="<title>QA peer</title>";await new Promise(r=>{f.onload=r;document.body.appendChild(f)});f.contentWindow.localStorage.setItem('+JSON.stringify(key)+',JSON.stringify({version:1,day:"2026-12-08",count:3000,source:"manual"}));f.remove();return true})()');
  await state('otherTabDraft');
  check(await js('document.querySelector("#bf-steps-today")?.value==="2700"&&document.querySelector("[data-manual-steps]")?.dataset.manualSteps==="3000"'),'peer update preserves local draft and exposes new confirmed value');
  await input('2750');await state('otherTabDraft');
  await save();await state('saved');
  const finalRaw=await js(raw),writes=await js('window.__bfStepWrites');
  check(JSON.parse(finalRaw).count===2750,'explicit replacement is confirmed');
  await js('window.__bfNextDay()');await state('none');
  await until('document.querySelector("[data-manual-step-state]")?.dataset.manualStepState==="missing"&&document.querySelector("#bf-steps-today")?.value===""','next local day is unrecorded');
  check(await js(raw)===finalRaw&&await js('window.__bfStepWrites')===writes,'day rollover clears stale success without writing');
  check(writes===4,'exactly four local write attempts including the denied attempt');
  const playerBytesUnchanged=await js(gameBytes)===before;
  check(playerBytesUnchanged,'manual steps preserve exact game and backup bytes');
  const cameraCalls=await js('window.__bfCameraAttempts');
  check(cameraCalls===0&&exceptions===0,'no camera requests or uncaught exceptions');
  completion={checks,syntheticOnly:true,playerBytesUnchanged,indexSha256,entrySha256,
    cameraCalls,uncaughtExceptions:exceptions,stepWriteAttempts:writes,feedbackSequence};
}catch(error){console.error('BF405_STEPS_FEEDBACK_FAIL',String(error.message).slice(0,200));process.exitCode=1}
finally{
  for(const p of pending.values()){clearTimeout(p.timer);p.reject(Error('QA cleanup'))}
  pending.clear();ws?.close();
  if(chrome)try{await cleanupOwnedChrome(profile,prefix,chrome,identity)}catch{console.error('BF405_STEPS_FEEDBACK_CLEANUP_UNVERIFIED');process.exitCode=1}
}
if(!process.exitCode&&completion)console.log('BF405_STEPS_FEEDBACK_PASS '+JSON.stringify(completion));
