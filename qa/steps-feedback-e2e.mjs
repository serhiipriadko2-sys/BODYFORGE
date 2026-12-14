// BF-405: honest manual-step feedback in the actual production UI.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { requirePreviewOrigin, waitForOwnedBrowser, newOwnedPage, cleanupOwnedChrome } from './owned-chrome.mjs';
import { connectPilotCdp } from './pilot-cdp.mjs';
import { stepsFeedbackFailureMarker } from './release-gate-diagnostics.mjs';

const origin=process.env.BODYFORGE_QA_ORIGIN;
const key='bodyforge:manual-steps:v1';
const prefix='bf-steps-feedback-';
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const feedbackSequence=[];
let profile,chrome,identity,ws,connection,completion,checks=0,exceptions=0,stage='preflight';
function check(ok,label){assert.ok(ok,label);checks++;console.log('PASS',label)}
function cdp(method,params={}){
  return connection.request(method,params);
}
async function js(expression){
  const result=await cdp('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
  if(result.exceptionDetails)throw Object.assign(Error('Browser evaluation failed'),{code:'QA_STEPS_EVALUATION'});
  return result.result.value;
}
async function until(expression,label){
  const deadline=performance.now()+30000;
  while(performance.now()<deadline){
    if(await js(expression)&&performance.now()<=deadline)return;
    await pause(Math.min(100,Math.max(0,deadline-performance.now())));
  }
  throw Object.assign(Error('Steps readiness timeout'),{code:'QA_STEPS_READINESS_TIMEOUT'});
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
  stage='browser-launch';
  profile=fs.mkdtempSync(path.join(os.tmpdir(),prefix));
  chrome=spawn(process.env.CHROME_PATH||'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',[
    '--headless=new','--disable-webgl','--no-first-run','--no-default-browser-check','--disable-background-networking',
    '--disable-component-update','--no-proxy-server','--remote-debugging-address=127.0.0.1','--remote-debugging-port=0',
    '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1','--user-data-dir='+profile,'about:blank'
  ],{stdio:'ignore',windowsHide:true});
  stage='browser-identity';identity=await waitForOwnedBrowser(profile,chrome);
  stage='browser-target';const tab=await newOwnedPage(identity);
  stage='connect';ws=new WebSocket(tab.webSocketDebuggerUrl);
  connection=await connectPilotCdp(ws,{openTimeoutMs:5000,commandTimeoutMs:12000});
  connection.listeners.set('Runtime.exceptionThrown',()=>{exceptions++});
  stage='configure';
  await cdp('Page.enable');await cdp('Runtime.enable');await cdp('Network.enable');
  await cdp('Network.setCacheDisabled',{cacheDisabled:true});
  await cdp('Network.setBypassServiceWorker',{bypass:true});
  await cdp('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
  await cdp('Emulation.setTimezoneOverride',{timezoneId:'UTC'});
  await cdp('Page.addScriptToEvaluateOnNewDocument',{source:'('+installFixture.toString()+')('+JSON.stringify(origin)+','+JSON.stringify(seed)+','+JSON.stringify(key)+')'});
  stage='entry';const navigation=await cdp('Page.navigate',{url:origin+'/'});
  if(navigation.errorText)throw Object.assign(Error('Steps navigation failed'),{code:'QA_STEPS_NAVIGATION'});
  await cdp('Page.bringToFront');
  await until('document.querySelector(".app-shell")?.dataset.fighterCreated==="true"&&document.visibilityState==="visible"','synthetic fighter ready');
  stage='verify-build';
  const hashExpression='async path=>{const r=await fetch(path,{cache:"no-store",redirect:"error"});if(!r.ok)return null;return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",await r.arrayBuffer())),b=>b.toString(16).padStart(2,"0")).join("")}';
  const entrySha256=await js('('+hashExpression+')('+JSON.stringify(build.entry)+')');
  const indexSha256=await js('('+hashExpression+')("/")');
  check(entrySha256===build.sha256&&indexSha256===expectedIndex,'exact compiled HTML and JS hashes');
  stage='open-editor';
  await js('document.querySelector(".mobile-nav button:nth-child(2)").click();true');
  await until('document.querySelector(".app-shell")?.dataset.screen==="challenge"&&document.querySelector("#step-log summary")?.getClientRects().length>0','steps visible');
  await js('document.querySelector("#step-log summary").click();true');
  await until('document.querySelector("#step-log details")?.open&&document.querySelector("#bf-steps-today")?.getClientRects().length>0','steps editor open');
  check(await js('(()=>{const node=document.querySelector("#bf-steps-feedback");window.__bfStatusNode=node;return node?.getAttribute("role")==="status"&&node?.getAttribute("aria-atomic")==="true"&&!node.textContent})()'),'empty live status already mounted');
  stage='initial-state';
  const gameBytes='JSON.stringify(["bodyforge:pilot:v1","bodyforge:pilot:v1:backup"].map(k=>localStorage.getItem(k)))';
  const raw='localStorage.getItem('+JSON.stringify(key)+')';
  const before=await js(gameBytes);
  check(await js(raw)===null,'no synthetic step record on entry');
  stage='first-save';
  await input('1000');await state('draftUnsaved');
  check(await js(raw)===null&&await js('window.__bfStepWrites')===0,'draft makes zero writes');
  await save();await state('saved');
  const saved=await js(raw);
  check(JSON.parse(saved).count===1000&&await js('window.__bfStepWrites')===1,'first explicit save persisted');
  await input('2000');await state('draftUnsaved');
  check(await js(raw)===saved&&await js('document.querySelector("[data-manual-steps]")?.dataset.manualSteps')==='1000','unsaved draft does not replace confirmed count');
  stage='invalid-count';
  await input('100001');await save();await state('invalidCount');
  check(await js('document.querySelector("#bf-steps-today")?.getAttribute("aria-invalid")==="true"&&document.querySelector("#bf-steps-today")?.getAttribute("aria-describedby")?.split(" ").includes("bf-steps-feedback")'),'invalid input is described accessibly');
  check(await js(raw)===saved&&await js('window.__bfStepWrites')===1,'invalid count makes zero writes');
  stage='write-failure';
  await input('2500');await state('draftUnsaved');
  check(await js('!document.querySelector("#bf-steps-today")?.hasAttribute("aria-invalid")'),'corrected input clears obsolete invalid status');
  await js('window.__bfDenyStepWrite=true');
  await save();await state('writeFailed');
  check(await js(raw)===saved,'denied write preserves acknowledged bytes');
  await js('window.__bfDenyStepWrite=false');
  await save();await state('saved');
  check(JSON.parse(await js(raw)).count===2500,'explicit retry persists corrected count');
  stage='peer-update';
  await input('2700');await state('draftUnsaved');
  // A separate, same-origin document causes a native storage event.
  await js('(async()=>{const f=document.createElement("iframe");f.hidden=true;f.srcdoc="<title>QA peer</title>";await new Promise(r=>{f.onload=r;document.body.appendChild(f)});f.contentWindow.localStorage.setItem('+JSON.stringify(key)+',JSON.stringify({version:1,day:"2026-12-08",count:3000,source:"manual"}));f.remove();return true})()');
  await state('otherTabDraft');
  check(await js('document.querySelector("#bf-steps-today")?.value==="2700"&&document.querySelector("[data-manual-steps]")?.dataset.manualSteps==="3000"'),'peer update preserves local draft and exposes new confirmed value');
  await input('2750');await state('otherTabDraft');
  await save();await state('saved');
  const finalRaw=await js(raw),writes=await js('window.__bfStepWrites');
  check(JSON.parse(finalRaw).count===2750,'explicit replacement is confirmed');
  stage='day-rollover';
  await js('window.__bfNextDay()');await state('none');
  await until('document.querySelector("[data-manual-step-state]")?.dataset.manualStepState==="missing"&&document.querySelector("#bf-steps-today")?.value===""','next local day is unrecorded');
  check(await js(raw)===finalRaw&&await js('window.__bfStepWrites')===writes,'day rollover clears stale success without writing');
  check(writes===4,'exactly four local write attempts including the denied attempt');
  stage='final';
  const playerBytesUnchanged=await js(gameBytes)===before;
  check(playerBytesUnchanged,'manual steps preserve exact game and backup bytes');
  const cameraCalls=await js('window.__bfCameraAttempts');
  check(cameraCalls===0&&exceptions===0,'no camera requests or uncaught exceptions');
  completion={checks,syntheticOnly:true,playerBytesUnchanged,indexSha256,entrySha256,
    cameraCalls,uncaughtExceptions:exceptions,stepWriteAttempts:writes,feedbackSequence};
}catch(error){console.error(stepsFeedbackFailureMarker(stage,error,checks)??'BF405_STEPS_FEEDBACK_FAIL');process.exitCode=1}
finally{
  ws?.close();
  if(chrome)try{await cleanupOwnedChrome(profile,prefix,chrome,identity)}catch{console.error('BF405_STEPS_FEEDBACK_CLEANUP_UNVERIFIED');process.exitCode=1}
}
if(!process.exitCode&&completion)console.log('BF405_STEPS_FEEDBACK_PASS '+JSON.stringify(completion));
