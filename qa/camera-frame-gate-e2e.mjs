// BF-202: disposable browser, real frame gate, synthetic pose detector.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { requirePreviewOrigin, waitForOwnedBrowser, newOwnedPage, closeOwnedPage, cleanupOwnedChrome } from './owned-chrome.mjs';

const origin=process.env.BODYFORGE_QA_ORIGIN, expected=process.env.BODYFORGE_QA_EXPECT_ENTRY_SHA256;
let build;
try { build=await requirePreviewOrigin(origin,expected); }
catch(error){console.error('QA_INFRA_BLOCKED',String(error));process.exit(14)}
const key='bodyforge:pilot:v1';
const seed=JSON.stringify({profileId:'bf202-qa',xp:500,coins:900,workouts:[],creditedWorkoutIds:[],
  game:{created:true,nickname:'CAMERA QA',build:'lean',muscles:{arms:0,core:0,legs:0,back:0},
    outfit:'base',ownedOutfits:['base'],lastLoginDay:null,lastQuestClaimDay:null,highestClearedFloor:0,bestGhost:null}});
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'bf-frame-gate-'));
const chrome=spawn(process.env.CHROME_PATH||'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',[
  '--headless=new','--disable-webgl','--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream',
  '--disable-background-networking','--disable-component-update','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1','--no-first-run','--no-default-browser-check','--remote-allow-origins=*','--remote-debugging-address=127.0.0.1',
  '--remote-debugging-port=0','--user-data-dir='+dir,'about:blank'
],{stdio:'ignore'});
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
let browser,target,ws,seq=0,checks=0,before;
const pending=new Map(),resources=[];
function check(ok,label){if(!ok)throw Error('FAIL '+label);checks++;console.log('PASS',label)}
function cdp(method,params={}){
  return new Promise((resolve,reject)=>{
    const id=++seq,timer=setTimeout(()=>{pending.delete(id);reject(Error(method+' timeout'))},12000);
    pending.set(id,m=>{clearTimeout(timer);m.error?reject(Error(JSON.stringify(m.error))):resolve(m.result)});
    ws.send(JSON.stringify({id,method,params}));
  });
}
async function js(expression){
  const result=await cdp('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
  if(result.exceptionDetails)throw Error(result.exceptionDetails.exception?.description||result.exceptionDetails.text);
  return result.result.value;
}
async function until(expression,label,timeout=15000){
  const deadline=Date.now()+timeout;
  while(Date.now()<deadline){if(await js(expression))return;await sleep(80)}
  throw Error('TIMEOUT '+label);
}
async function click(selector){
  const s=JSON.stringify(selector);
  check(await js('(()=>{const b=document.querySelector('+s+');if(!b||b.disabled)return false;b.click();return true})()'),'click '+selector);
}
async function closePage(){
  if(target){await closeOwnedPage(browser,target);target=null}
  ws?.close();ws=null;
}
async function fresh(){
  await closePage();
  target=await newOwnedPage(browser);ws=new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve,reject)=>{const t=setTimeout(()=>reject(Error('CDP open timeout')),5000);
    ws.addEventListener('open',()=>{clearTimeout(t);resolve()},{once:true});
    ws.addEventListener('error',()=>{clearTimeout(t);reject(Error('CDP open error'))},{once:true});
  });
  ws.addEventListener('message',event=>{
    const m=JSON.parse(event.data);
    if(m.id&&pending.has(m.id)){pending.get(m.id)(m);pending.delete(m.id)}
    if(m.method==='Network.requestWillBeSent')resources.push(m.params.request.url);
  });
  await cdp('Runtime.enable');await cdp('Page.enable');await cdp('Network.enable');
  await cdp('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
  await cdp('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
  await cdp('Page.addScriptToEvaluateOnNewDocument',{source:'if(location.origin==='+JSON.stringify(origin)+'){if(localStorage.getItem('+JSON.stringify(key)+')===null)localStorage.setItem('+JSON.stringify(key)+','+JSON.stringify(seed)+');}'});
  await cdp('Page.navigate',{url:origin+'/'});await cdp('Page.bringToFront');
  await until("!!document.querySelector('.app-shell')&&!document.querySelector('#onboarding')&&document.querySelector('.mobile-nav button:nth-child(2)')?.disabled===false",'created fixture ready',30000);
  await click('.mobile-nav button:nth-child(2)');
  await until("document.querySelector('#challenge .primary-button')?.disabled===false",'camera start available');
  check(await js('location.origin==='+JSON.stringify(origin)),'owned browser origin');
  const digest=await js('(async()=>{const b=await(await fetch('+JSON.stringify(build.entry)+')).arrayBuffer();return [...new Uint8Array(await crypto.subtle.digest("SHA-256",b))].map(x=>x.toString(16).padStart(2,"0")).join("")})()');
  check(digest===build.sha256,'browser entry matches pinned SHA-256');
  before=await js('localStorage.getItem('+JSON.stringify(key)+')');
  check(JSON.parse(before).xp===500&&JSON.parse(before).coins===900&&JSON.parse(before).workouts.length===0,'unpaid synthetic workout fixture');
}
const install="(()=>{const media=navigator.mediaDevices,real=media.getUserMedia.bind(media);window.__tracks=[];window.__calls=0;media.getUserMedia=async c=>{window.__calls++;window.__captureRequest=c;const s=await real(c);window.__tracks.push(...s.getTracks());return s};return true})()";
async function clean(label){
  check(await js("!document.querySelector('.live-tag')&&!document.querySelector('.loading-overlay')&&[...document.querySelectorAll('video.camera-feed')].every(v=>v.srcObject===null)&&(window.__tracks||[]).every(t=>t.readyState==='ended')"),label+' releases all tracks and clears live UI');
  check(await js('localStorage.getItem('+JSON.stringify(key)+')==='+JSON.stringify(before)+'&&!Object.keys(localStorage).some(k=>k.startsWith('+JSON.stringify(key+':result:')+'))'),label+' preserves exact profile and no local pending result');
}
try{
  browser=await waitForOwnedBrowser(dir,chrome);
  await fresh();
  const entryText=await (await fetch(origin+build.entry,{redirect:'error'})).text();
  const modules=[...new Set([...entryText.matchAll(/import\(\s*["'\x60](\.\/vision_bundle-[\w-]+\.js)["'\x60]\s*\)/g)].map(m=>m[1]))];
  check(modules.length===1,'one lazy production pose module');
  const pose=new URL(modules[0],origin+build.entry).pathname;
  await js(install);
  await js("(async()=>{const mp=await import("+JSON.stringify(pose)+");window.__frameQa={calls:0,closed:0,lastMedia:null,stamps:[]};"+
    "mp.FilesetResolver.forVisionTasks=async()=>({});mp.PoseLandmarker.createFromOptions=async()=>({close(){window.__frameQa.closed++},detectForVideo(video,now){"+
    "const q=window.__frameQa;q.calls++;q.lastMedia=video.currentTime;q.stamps.push(now);const ratio=video.videoWidth/video.videoHeight;"+
    "const p=Array.from({length:33},()=>({x:.5,y:.5,visibility:0}));p[23]={x:.5,y:.3,visibility:.98};p[25]={x:.5,y:.5,visibility:.98};p[27]={x:.5+.18*Math.sin(10*Math.PI/180)/ratio,y:.5+.18*Math.cos(10*Math.PI/180),visibility:.98};"+
    "p[11]={x:.46,y:.15,visibility:.98};p[12]={x:.54,y:.15,visibility:.98};return {landmarks:[p]}}});return true})()");
  await click('#challenge .primary-button');
  await until("!!document.querySelector('.live-tag')&&window.__frameQa.calls>=3",'active synthetic camera');
  check(await js("window.__captureRequest.audio===false && window.__captureRequest.video.facingMode.ideal==='user' && window.__captureRequest.video.resizeMode.ideal==='none' && !('aspectRatio' in window.__captureRequest.video)"),'selfie requests native video without portrait sensor crop');
  // The full-frame control is a toggle, not two differently named actions.
  // Read its own accessibility node and the actual video/overlay CSS.
  async function frameToggleState() {
    const {root}=await cdp('DOM.getDocument',{depth:0});
    const {nodeId}=await cdp('DOM.querySelector',{nodeId:root.nodeId,selector:'.camera-frame-toggle'});
    const {nodes}=await cdp('Accessibility.getPartialAXTree',{nodeId,fetchRelatives:false});
    const node=nodes[0];
    const visual=await js("(()=>{const b=document.querySelector('.camera-frame-toggle');return {pressed:b.getAttribute('aria-pressed'),whole:document.querySelector('.training-visual').classList.contains('camera-fit-whole'),videoFit:getComputedStyle(document.querySelector('.camera-feed')).objectFit,overlayFit:getComputedStyle(document.querySelector('.pose-overlay')).objectFit}})()");
    return {...visual,name:node?.name?.value,role:node?.role?.value,ignored:node?.ignored,axPressed:String(node?.properties?.find(p=>p.name==='pressed')?.value?.value)};
  }
  await until("!!document.querySelector('.camera-frame-toggle:not([disabled])')",'whole-frame control available');
  const initialFrameToggle=await frameToggleState();
  check(initialFrameToggle.whole && initialFrameToggle.videoFit==='contain' && initialFrameToggle.overlayFit==='contain','first selfie preview shows entire stream and skeleton');
  check(!initialFrameToggle.ignored&&['button','toggleButton'].includes(initialFrameToggle.role)&&initialFrameToggle.name&&['true','false'].includes(initialFrameToggle.pressed)&&initialFrameToggle.axPressed===initialFrameToggle.pressed,'full-frame switch exposes name, role and state');
  await click('.camera-frame-toggle');
  const nextPressed=initialFrameToggle.pressed==='true'?'false':'true';
  await until("document.querySelector('.camera-frame-toggle')?.getAttribute('aria-pressed')==="+JSON.stringify(nextPressed),'full-frame switch updated');
  const changedFrameToggle=await frameToggleState();
  check(changedFrameToggle.name===initialFrameToggle.name,'full-frame accessible name is stable across toggle states');
  check(changedFrameToggle.axPressed===nextPressed&&changedFrameToggle.whole===(nextPressed==='true')&&changedFrameToggle.videoFit===(nextPressed==='true'?'contain':'cover')&&changedFrameToggle.overlayFit===changedFrameToggle.videoFit,'full-frame switch state matches actual video and overlay fit');
  await click('.camera-frame-toggle');
  await until("document.querySelector('.camera-frame-toggle')?.getAttribute('aria-pressed')==="+JSON.stringify(initialFrameToggle.pressed),'full-frame initial mode restored');
  const restoredFrameToggle=await frameToggleState();
  check(restoredFrameToggle.name===initialFrameToggle.name&&restoredFrameToggle.axPressed===initialFrameToggle.axPressed&&restoredFrameToggle.whole===initialFrameToggle.whole&&restoredFrameToggle.videoFit===initialFrameToggle.videoFit&&restoredFrameToggle.overlayFit===initialFrameToggle.overlayFit,'full-frame switch restores its initial state and rendering');
  await js("(()=>{const v=document.querySelector('video.camera-feed'),q=window.__frameQa;window.__frozenCalls=q.calls;const t=q.lastMedia;Object.defineProperty(v,'currentTime',{configurable:true,get:()=>t});return true})()");
  await sleep(350);
  check(await js('window.__frameQa.calls===window.__frozenCalls'),'frozen accepted frame is not decoded again');
  await js("document.querySelector('video.camera-feed').dispatchEvent(new Event('resize'));true");
  await sleep(450);
  check(await js('window.__frameQa.calls===window.__frozenCalls'),'resize cannot resurrect the same video frame');
  await js("(()=>{const t=window.__tracks[0];t.dispatchEvent(new Event('mute'));t.dispatchEvent(new Event('unmute'));return true})()");
  await sleep(450);
  check(await js('window.__frameQa.calls===window.__frozenCalls'),'mute and unmute cannot resurrect the same video frame');
  await js("delete document.querySelector('video.camera-feed').currentTime;true");
  await until('window.__frameQa.calls>window.__frozenCalls','fresh video time resumes inference');
  await js("(()=>{const v=document.querySelector('video.camera-feed');window.__beforeUnknown=window.__frameQa.calls;Object.defineProperty(v,'videoWidth',{configurable:true,get:()=>0});v.dispatchEvent(new Event('resize'));return true})()");
  await sleep(450);
  check(await js('window.__frameQa.calls===window.__beforeUnknown'),'unknown intrinsic geometry never reaches inference');
  await js("(()=>{const v=document.querySelector('video.camera-feed');delete v.videoWidth;v.dispatchEvent(new Event('resize'));return true})()");
  await until('window.__frameQa.calls>window.__beforeUnknown','valid geometry resumes inference');
  // Simulate intrinsic dimensions changing before any resize event is delivered.
  await js("(()=>{const v=document.querySelector('video.camera-feed'),q=window.__frameQa;window.__geometryBefore=q.calls;window.__geometryTime=q.lastMedia+.2;window.__geometryLabel=document.querySelector('.portrait-frame-label span').textContent;const wide=v.videoWidth>v.videoHeight;Object.defineProperty(v,'currentTime',{configurable:true,get:()=>window.__geometryTime});Object.defineProperty(v,'videoWidth',{configurable:true,get:()=>wide?720:1280});Object.defineProperty(v,'videoHeight',{configurable:true,get:()=>wide?1280:720});return true})()");
  await until("document.querySelector('.portrait-frame-label span')?.textContent!==window.__geometryLabel",'new geometry observed without resize event');
  await sleep(220);
  check(await js('window.__frameQa.calls===window.__geometryBefore'),'new geometry transition image is discarded even without resize');
  await js('window.__geometryTime+=.2;true');
  await until('window.__frameQa.calls>window.__geometryBefore','next frame with new geometry reaches inference');
  await sleep(220);
  check(await js('window.__frameQa.calls===window.__geometryBefore+1'),'new geometry resumes only on one fresh frame');
  await js("(()=>{const v=document.querySelector('video.camera-feed');delete v.currentTime;delete v.videoWidth;delete v.videoHeight;return true})()");
  await until("document.querySelector('.portrait-frame-label span')?.textContent===window.__geometryLabel&&window.__frameQa.calls>window.__geometryBefore+1",'native geometry and inference recover');
  check(await js("!!document.querySelector('.live-tag')&&document.querySelector('.portrait-frame-label span')?.textContent===window.__geometryLabel"),'geometry discontinuity preserves active workout');
  check(await js('window.__frameQa.stamps.every((n,i,a)=>Number.isFinite(n)&&(i===0||n>a[i-1]))'),'model timestamps strictly advance');
  await click('#challenge .secondary-button');
  await clean('cancel after frame interruptions');
  check(await js('window.__frameQa.closed===1'),'pose model closed exactly once');
  // BF-201: getSettings() may disagree with successful applyConstraints().
  // Keep the real application and camera lifecycle; substitute only fake
  // hardware metadata/constraints inside this disposable browser.
  await until("!!document.querySelector('.camera-control-deck')",'zoom controls ready');
  await click('.camera-lenses button:nth-child(2)');
  await js("(()=>{const p=MediaStreamTrack.prototype,c=p.getCapabilities,s=p.getSettings,a=p.applyConstraints;window.__zoomQa={current:1,next:1,calls:0,last:null};p.getCapabilities=function(){return {...c.call(this),zoom:{min:.5,max:5,step:.05}}};p.getSettings=function(){return {...s.call(this),facingMode:'environment',zoom:window.__zoomQa.current}};p.applyConstraints=function(v){const zoom=v?.advanced?.find(x=>typeof x.zoom==='number')?.zoom;if(typeof zoom!=='number')return a.call(this,v);const q=window.__zoomQa;q.calls++;q.last=zoom;q.current=q.next;return Promise.resolve()};return true})()");
  await js('window.__zoomStartCalls=window.__frameQa.calls;true');
  await click('#challenge .primary-button');
  await until("!!document.querySelector('.live-tag')&&window.__frameQa.calls>=window.__zoomStartCalls+3&&document.querySelector('.camera-zoom-control input')?.value==='1'",'known zoom and active capture');
  check(await js("!document.querySelector('.camera-lenses button:nth-child(3)').disabled"),'sub-1x zoom available from confirmed metadata');
  async function checkZoomCopy(value,text,spoken) {
    const actual=await js("(()=>{const z=document.querySelector('.camera-zoom-control');return {value:z.querySelector('input').value,text:z.querySelector('strong').textContent,spoken:z.querySelector('input').getAttribute('aria-valuetext')}})()");
    check(actual.value===value&&actual.text===text&&actual.spoken===spoken,'localized zoom text and accessible value agree with exact numeric slider '+JSON.stringify(actual));
  }
  await checkZoomCopy('1','1×','в 1 раз');
  check(await js("document.querySelector('.camera-zoom-control small')?.textContent.trim()==='0,5× 5×'&&document.querySelector('.camera-lenses button:nth-child(3) small')?.textContent==='От 0,5×'"),'zoom range and wide-lens copy use the same decimal convention');
  await js('window.__zoomQa.next=.5;true');
  await click('.camera-lenses button:nth-child(3)');
  await until("window.__zoomQa.calls===1&&!document.querySelector('.camera-lenses button:nth-child(3)').disabled",'wide zoom settled');
  check(await js("window.__zoomQa.last===.5&&document.querySelector('.camera-zoom-control input')?.value==='0.5'&&document.querySelector('.training-visual')?.classList.contains('camera-fit-whole')"),'confirmed wide zoom displays actual value and whole frame');
  await checkZoomCopy('0.5','0,5×','в 0,5 раза');
  await js('window.__zoomQa.next=1.35;true');
  await click('.camera-lenses button:nth-child(2)');
  await until("window.__zoomQa.calls===2&&!document.querySelector('.camera-lenses button:nth-child(2)').disabled",'different actual zoom settled');
  check(await js("window.__zoomQa.last===1&&document.querySelector('.camera-zoom-control input')?.value==='1.35'"),'different valid readback replaces the stale slider value');
  await checkZoomCopy('1.35','1,35×','в 1,35 раза');
  check(await js("document.querySelector('.camera-control-help')?.textContent.includes('\u043d\u0435 \u043f\u0440\u0438\u043c\u0435\u043d\u0438\u043b')"),'different valid readback is not claimed as requested zoom');
  await js('window.__zoomQa.next=NaN;window.__zoomBeforeInvalid=window.__frameQa.calls;true');
  await click('.camera-lenses button:nth-child(3)');
  await until("window.__zoomQa.calls===3&&!document.querySelector('.camera-lenses button:nth-child(2)').disabled&&window.__frameQa.calls>window.__zoomBeforeInvalid",'unavailable zoom readback settles and inference resumes');
  check(await js("!document.querySelector('.camera-zoom-control')&&!!document.querySelector('.live-tag')"),'nonfinite readback disables optional zoom but leaves workout running');
  check(await js("document.querySelector('.camera-control-help')?.textContent.includes('\u043d\u0435 \u043f\u043e\u0434\u0442\u0432\u0435\u0440\u0434\u0438\u043b')"),'unavailable readback reports uncertainty rather than success');
  await click('#challenge .secondary-button');
  await clean('cancel after zoom readback interruptions');
  check(await js('window.__frameQa.closed===2'),'second pose model closed exactly once');
  await click('.camera-lenses button:nth-child(1)');
  await js("(()=>{const p=MediaStreamTrack.prototype,s=p.getSettings;p.getSettings=function(){return {...s.call(this),facingMode:'user'}};Object.assign(window.__zoomQa,{calls:0,current:1,next:.5});window.__startSelfieCalls=window.__frameQa.calls;return true})()");
  await click('#challenge .primary-button');
  await until("window.__frameQa.calls>=window.__startSelfieCalls+3 && !!document.querySelector('.live-tag')",'front camera starts with exposed zoom range');
  check(await js("window.__zoomQa.calls===1 && window.__zoomQa.last===.5 && document.querySelector('.camera-zoom-control input').value==='0.5' && document.querySelector('.camera-lenses button:first-child').getAttribute('aria-pressed')==='true'"),'auto minimum is read back on the same front camera');
  await click('#challenge .secondary-button');
  await clean('automatic selfie zoom');
  check(resources.every(url=>!/^https?:/.test(url)||new URL(url).origin===origin),'page requests stay on isolated loopback origin');
  console.log('BODYFORGE_CAMERA_FRAME_GATE_PASS',JSON.stringify({checks,geometryTransitionGuard:true}));
}catch(error){
  console.error('BODYFORGE_CAMERA_FRAME_GATE_FAIL',error.stack||String(error));process.exitCode=16;
}finally{
  ws?.close();
  try{await cleanupOwnedChrome(dir,'bf-frame-gate-',chrome,browser)}catch(error){console.error('QA_OWNED_CLEANUP FAIL',String(error));process.exitCode||=17}
}
