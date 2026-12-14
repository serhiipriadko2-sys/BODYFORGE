// Owned Chromium A/B of the exact full and reduced head index buffers.
// No real profile, no camera, no external traffic, no publication of scans.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {spawn} from 'node:child_process';
import assert from 'node:assert/strict';
import {createHeadReview} from './regional-head-lod-preview.mjs';
import {sha} from './regional-head-lod.mjs';
import {waitForOwnedBrowser,newOwnedPage,closeOwnedPage,cleanupOwnedChrome,requireDevOrigin} from './owned-chrome.mjs';

assert(process.argv.length===4&&process.argv[2]==='--source-root','Usage: node qa/regional-head-lod-e2e.mjs --source-root <local .bodyforge-qa>');
const prefix='bf-head-lod-',profile=fs.mkdtempSync(path.join(os.tmpdir(),prefix));
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
let review,chrome,identity,target,socket,seq=0,checks=0;
const pending=new Map(),errors=[],screens=[],pairs=[];
function check(v,label){assert(v,label);checks++;console.log('PASS',label);}
function cdp(method,params={}){
  return new Promise((resolve,reject)=>{
    const id=++seq,timer=setTimeout(()=>{pending.delete(id);reject(Error('CDP timeout: '+method))},30000);
    pending.set(id,m=>{clearTimeout(timer);m.error?reject(Error(JSON.stringify(m.error))):resolve(m.result);});
    socket.send(JSON.stringify({id,method,params}));
  });
}
async function js(expression){
  const r=await cdp('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
  if(r.exceptionDetails)throw Error('Browser evaluation failed: '+r.exceptionDetails.text);
  return r.result.value;
}
async function until(expression,label,timeout=90000){
  const deadline=performance.now()+timeout;
  do{
    const state=await js('({ready:document.documentElement?.dataset.ready,status:document.getElementById("status")?.textContent})');
    if(state?.ready==='error')throw Error('Preview initialization failed: '+state.status);
    if(await js(expression))return;
    await sleep(180);
  }while(performance.now()<deadline);
  throw Error('TIMEOUT '+label);
}
const q=s=>'document.querySelector('+JSON.stringify(s)+')';
async function click(id){
  check(await js('(()=>{const e='+q('#'+id)+';if(!e||e.disabled)return false;e.click();return true})()'),'click '+id);
}
async function range(id,value){
  check(await js('(()=>{const e='+q('#'+id)+';if(!e||e.disabled)return false;e.value='+JSON.stringify(String(value))+';e.dispatchEvent(new Event("input",{bubbles:true}));return true})()'),'range '+id+'='+value);
}
async function proof(){
  return js('({lod:JSON.parse(document.documentElement.dataset.headLod),bridge:JSON.parse(document.documentElement.dataset.bridge),eyes:JSON.parse(document.documentElement.dataset.eyes),status:document.getElementById("status").textContent})');
}
async function screen(name){
  const rect=await js('(()=>{const e=document.querySelector("#canvas canvas");e.scrollIntoView({block:"center",behavior:"instant"});const r=e.getBoundingClientRect();return {x:r.x+scrollX,y:r.y+scrollY,width:r.width,height:r.height}})()');
  assert(rect.width>100&&rect.height>100);
  await sleep(300);
  const shot=await cdp('Page.captureScreenshot',{format:'png',captureBeyondViewport:true,clip:{...rect,scale:1}});
  const b=Buffer.from(shot.data,'base64'),file=path.join(review.dir,name+'.png');assert(b.length>1000);
  fs.writeFileSync(file,b,{flag:'wx'});
  const rec={file,bytes:b.length,sha256:sha(b)};screens.push(rec);console.log('BF_HEAD_SCREEN',JSON.stringify(rec));
  return rec;
}
async function pair(name){
  const first=await proof();
  if(first.lod.enabled)await click('lod');
  const full=await proof();check(full.lod.headVisible&&!full.lod.enabled&&full.lod.headTriangles===108849,'full head active '+name);
  await screen(name+'-full');
  await click('lod');
  const reduced=await proof();
  check(reduced.lod.enabled&&reduced.lod.headTriangles===58461&&reduced.lod.vertices===56075,'actual reduced head index '+name);
  check(full.lod.sceneTriangles-reduced.lod.sceneTriangles===50388,'renderer triangle delta '+name);
  check(JSON.stringify(full.bridge)===JSON.stringify(reduced.bridge),'identical bridge state '+name);
  check(JSON.stringify(full.eyes)===JSON.stringify(reduced.eyes)&&reduced.eyes.visible===2,'identical eye caps '+name);
  await screen(name+'-reduced');
  pairs.push({name,full,reduced});
}
try{
  review=await createHeadReview(process.argv[3],{port:0});
  const origin=review.origin;await requireDevOrigin(origin);
  const asset=await fetch(origin+'/v44-lod.u16',{redirect:'error',signal:AbortSignal.timeout(6000)});
  check(asset.status===200&&sha(Buffer.from(await asset.arrayBuffer()))===review.receipt.indexSha256,'exact HTTP LOD bytes');
  for(const [suffix,headers] of [['/v44-lod.u16?x=1',{}],['/v44-lod.u16',{'sec-fetch-site':'cross-site'}],['/v40-head.glb',{'x-forwarded-host':'example.invalid'}],['/.bodyforge-qa/'+path.basename(review.dir)+'/head-lod.u16',{}]]){
    const r=await fetch(origin+suffix,{headers,redirect:'manual',signal:AbortSignal.timeout(6000)});check(r.status===403,'local boundary rejects '+suffix+' '+Object.keys(headers).join(','));
  }
  chrome=spawn(process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',[
    '--headless=new','--no-first-run','--no-default-browser-check','--disable-background-networking','--disable-component-update','--no-proxy-server',
    '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1','--remote-debugging-address=127.0.0.1','--remote-debugging-port=0','--user-data-dir='+profile,
    '--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader','about:blank'
  ],{stdio:'ignore',windowsHide:true});
  identity=await waitForOwnedBrowser(profile,chrome);target=await newOwnedPage(identity);
  socket=new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('Socket timeout')),5000);socket.addEventListener('open',()=>{clearTimeout(timer);resolve()},{once:true});socket.addEventListener('error',()=>{clearTimeout(timer);reject(Error('Socket error'))},{once:true});});
  socket.addEventListener('message',e=>{const m=JSON.parse(e.data.toString());if(pending.has(m.id)){pending.get(m.id)(m);pending.delete(m.id);}if(m.method==='Runtime.exceptionThrown')errors.push(m.params.exceptionDetails.text);});
  await cdp('Runtime.enable');await cdp('Page.enable');await cdp('Network.enable');
  await cdp('Emulation.setDeviceMetricsOverride',{width:1100,height:900,deviceScaleFactor:1,mobile:false});
  await cdp('Page.navigate',{url:origin+'/v44-review'});
  await until('document.documentElement.dataset.ready==="true"','V44 ready',120000);
  check(await js('localStorage.length===0&&sessionStorage.length===0'),'no profile/session writes');
  await click('face');
  await pair('01-front');
  await range('orbit',45);
  await pair('02-three-quarter');
  await range('headYaw',1);await range('headTilt',-.8);await range('gaze-left',.5);await range('gaze-right',.5);
  await click('max');
  await pair('03-max-growth-posed');
  await click('v39');
  const legacy=await proof();
  check(!legacy.lod.headVisible&&!legacy.lod.enabled,'original V39 retained');
  await screen('04-original-v39');
  await click('v43');
  check((await proof()).lod.enabled,'return to reduced scan');
  await cdp('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
  await sleep(500);
  await click('resetPose');await click('zero');await click('face');
  await pair('05-mobile-front');
  check(await js('localStorage.length===0&&sessionStorage.length===0'),'no save mutation after interactions');
  check(errors.length===0,'no uncaught exceptions');
  const receipt={status:'PASS',checks,pairs,screens,scope:'owned synthetic Chromium, local isolated prototype, software-rendered; no physical phone or artistic acceptance'};
  const data=JSON.stringify(receipt,null,2),file=path.join(review.dir,'browser-receipt.json');fs.writeFileSync(file,data,{flag:'wx'});
  assert.equal(fs.readFileSync(file,'utf8'),data);
  console.log('BF_HEAD_BROWSER_PASS',JSON.stringify({file,bytes:Buffer.byteLength(data),sha256:sha(Buffer.from(data)),checks,pairs:pairs.map(p=>({name:p.name,full:p.full.lod.sceneTriangles,reduced:p.reduced.lod.sceneTriangles,gapMm:p.reduced.bridge.maxBoundaryGapMm})),screens:screens.length}));
}catch(error){
  console.error('BF_HEAD_BROWSER_FAIL',error.stack??String(error));process.exitCode=1;
  if(socket?.readyState===WebSocket.OPEN)console.error('BF_HEAD_BROWSER_STATE',await js('({ready:document.documentElement?.dataset.ready,status:document.getElementById("status")?.textContent})').catch(()=>null));
}finally{
  socket?.close();
  try{if(target&&identity)await closeOwnedPage(identity,target);}
  catch(e){console.error('QA_OWNED_PAGE_CLOSE',e.message);process.exitCode||=1;}
  finally{try{if(chrome)await cleanupOwnedChrome(profile,prefix,chrome,identity);else fs.rmSync(profile,{recursive:true,force:true});}
    catch(e){console.error('QA_CLEANUP_ERROR',e.message);process.exitCode||=1;}
    finally{await review?.server.close();}}
}
