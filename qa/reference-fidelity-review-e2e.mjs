// Real V39 A/B comparison. Dedicated localhost origin and disposable browser.
// No game profile, economy, camera, or production assets are modified.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {spawn} from 'node:child_process';
import {createServer} from 'vite';
import {waitForOwnedBrowser,newOwnedPage,closeOwnedPage,cleanupOwnedChrome,requireDevOrigin} from './owned-chrome.mjs';
import {connectPilotCdp} from './pilot-cdp.mjs';

const root=process.cwd(),prefix='bf-reference-fidelity-v1-';
const artifactsRoot=path.join(root,'.bodyforge-qa');
fs.mkdirSync(artifactsRoot,{recursive:true});
const artifacts=fs.mkdtempSync(path.join(artifactsRoot,prefix));
const profile=fs.mkdtempSync(path.join(os.tmpdir(),prefix));
const screenshots=[],cases=[],comparisons=[],lightingCases=[];
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
let server,chrome,browser,target,socket,checks=0;
function check(condition,label){assert(condition,label);checks++;console.log('PASS',label);}
try{
  server=await createServer({root,mode:'regional',logLevel:'silent',server:{host:'127.0.0.1',port:0,strictPort:true,open:false,hmr:false}});
  await server.listen();
  const address=server.httpServer.address();
  assert(address&&typeof address!=='string'&&address.address==='127.0.0.1');
  const origin='http://127.0.0.1:'+address.port;
  await requireDevOrigin(origin);
  chrome=spawn(process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',[
    '--headless=new','--no-first-run','--no-default-browser-check','--disable-background-networking','--disable-component-update','--no-proxy-server',
    '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1','--remote-debugging-address=127.0.0.1','--remote-debugging-port=0','--user-data-dir='+profile,
    '--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader','about:blank'
  ],{stdio:'ignore',windowsHide:true});
  browser=await waitForOwnedBrowser(profile,chrome);
  target=await newOwnedPage(browser);
  socket=new WebSocket(target.webSocketDebuggerUrl);
  const {request}=await connectPilotCdp(socket);
  const js=async expression=>{
    const r=await request('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
    if(r.exceptionDetails)throw Error('Browser evaluation failed');
    return r.result.value;
  };
  await request('Runtime.enable');await request('Page.enable');
  await request('Emulation.setDeviceMetricsOverride',{width:1200,height:1200,deviceScaleFactor:1,mobile:false});
  await request('Page.navigate',{url:origin+'/qa/reference-fidelity-review.html'});
  const until=performance.now()+90000;let ready=false;
  while(performance.now()<until){
    const s=await js('({ready:document.body?.dataset.ready,error:document.querySelector("#status")?.hasAttribute("data-error"),message:document.querySelector("#status")?.textContent})');
    if(s?.error)throw Error(s.message);if(s?.ready==='true'){ready=true;break;}await sleep(200);
  }
  check(ready,'real complete-mesh GLB rendered');
  check(await js('document.querySelectorAll("#lighting option").length===3'),'three diagnostic light modes exist');
  check(await js('document.getElementById("reference").naturalWidth===1536&&document.getElementById("reference").naturalHeight===1024'),'owner reference decoded');
  check(await js('document.querySelectorAll("#zone option").length===16'),'15 zones and all');
  check(await js('document.getElementById("pair")!==null'),'direct before-after comparison control exists');
  const r0=await js('JSON.parse(document.body.dataset.result)');
  check(r0.visualAccepted===false&&r0.total===180,'draft not mislabelled accepted');
  const minimumByVariant=new Map([['fidelity',JSON.stringify(r0.proof.slice(0,3))]]);
  async function shot(name,scroll){
    await js('window.scrollTo(0,'+scroll+')');await sleep(100);
    const s=await request('Page.captureScreenshot',{format:'png'});const b=Buffer.from(s.data,'base64');
    check(b.length>10000,'nonempty '+name);fs.writeFileSync(path.join(artifacts,name+'.png'),b,{flag:'wx'});
    screenshots.push({file:name+'.png',bytes:b.length,sha256:createHash('sha256').update(b).digest('hex')});
  }
  await shot('owner-reference',0);await shot('draft-endpoints',900);
  async function view(zone,level,variant='fidelity'){
    await js(`(()=>{document.getElementById('zone').value=${JSON.stringify(zone)};document.getElementById('variant').value=${JSON.stringify(variant)};document.getElementById('level').value=${level};document.getElementById('level').dispatchEvent(new Event('input',{bubbles:true}));})()`);
    let r;const end=performance.now()+20000;
    while(performance.now()<end){r=await js('JSON.parse(document.body.dataset.result)');if(r.zone===zone&&r.level===level&&r.variant===variant)break;await sleep(100);}
    check(r.zone===zone&&r.level===level&&r.variant===variant,'current selection '+variant+' '+zone+' '+level);
    check(r.proof.length===6&&r.proof.every(v=>v.nonempty>1000),'six nonblank views');
    check(r.proof.every(v=>v.framed),'full body including hands and feet within all cameras');
    if(!minimumByVariant.has(variant))minimumByVariant.set(variant,JSON.stringify(r.proof.slice(0,3)));
    check(JSON.stringify(r.proof.slice(0,3))===minimumByVariant.get(variant),'minimum endpoint remains constant within selected version');
    check(r.total===(zone==='all'?15:1)*level&&r.visualAccepted===false,'level total and status');
    for(const v of r.proof.slice(3)){
      check(v.morphWeights.length===2&&v.morphWeights.every(w=>w.length===30),'actual body and trunks morph channels');
      const n=v.morphWeights[0].filter(w=>w!==0).length;
      check(n===(level===0?0:zone==='all'?30:2),'independent morph activity');
    }
    cases.push({variant,zone,level,total:r.total,viewCount:6});return r;
  }
  await view('all',0);await shot('zero-endpoints',900);
  await view('all',6);await shot('half-development',900);
  for(const z of ['shoulders','biceps','triceps','forearms','chest','abs','obliques','quads','hamstrings','glutes','calves','traps','lats','midback','lowerback'])await view(z,12);
  await view('all',12);await shot('fit-endpoints',900);
  const fitted=await js('JSON.parse(document.body.dataset.result)');
  await view('all',12,'portrait');await shot('original-endpoints',900);
  const previous=await js('JSON.parse(document.body.dataset.result)');
  check(fitted.source!==previous.source,'distinct pinned models');
  check(JSON.stringify(fitted.proof)!==JSON.stringify(previous.proof),'actual rendered geometry differs');
  await view('all',0,'portrait');
  await view('all',12,'fidelity');
  for(const focus of ['head','torso','legs','hands']){
    await js(`(()=>{const e=document.getElementById('focus');e.value=${JSON.stringify(focus)};e.dispatchEvent(new Event('input',{bubbles:true}));})()`);
    const r=await js('JSON.parse(document.body.dataset.result)');
    check(r.focus===focus&&r.proof.length===6&&r.proof.every(v=>v.nonempty>1000),'real detail camera '+focus);
    if(focus==='head')check(r.proof.every(v=>v.headEdgePixels===0),'head side and face clear of horizontal frame');
    await shot('detail-'+focus,900);
  }
  for(const amount of [0,12]){
    await js(`(()=>{document.getElementById('focus').value='head';document.getElementById('pair').value='versions';document.getElementById('level').value=${amount};document.getElementById('pair').dispatchEvent(new Event('input',{bubbles:true}));})()`);
    const r=await js('JSON.parse(document.body.dataset.result)');
    check(r.comparison==='versions'&&r.focus==='head'&&r.level===amount,'direct portrait comparison state');
    check(r.proof.slice(0,3).every(v=>v.source==='portrait')&&r.proof.slice(3).every(v=>v.source==='fidelity'),'actual old and new GLBs drawn side by side');
    check(r.proof.every(v=>v.total===15*amount),'same progression on both versions');
    check(r.proof.slice(0,3).every((v,i)=>JSON.stringify(v.morphWeights)===JSON.stringify(r.proof[i+3].morphWeights)),'matched muscle controls for both versions');
    check(r.proof[0].raster!==r.proof[3].raster,'actual portrait raster differs; not a likeness score');
    check(r.proof.every(v=>v.headEdgePixels===0),'paired heads not clipped');
    comparisons.push({level:amount,mode:r.comparison,proof:r.proof.map(v=>({source:v.source,total:v.total,view:v.view,raster:v.raster}))});
    await shot('portrait-before-after-'+amount,900);
  }
  for(const focus of ['torso','legs']){
    await js(`(()=>{document.getElementById('focus').value=${JSON.stringify(focus)};document.getElementById('pair').value='versions';document.getElementById('level').value=12;document.getElementById('pair').dispatchEvent(new Event('input',{bubbles:true}));})()`);
    const r=await js('JSON.parse(document.body.dataset.result)');
    check(r.comparison==='versions'&&r.focus===focus&&r.level===12,'full-growth direct '+focus+' comparison');
    check(r.proof.slice(0,3).every(v=>v.source==='portrait')&&r.proof.slice(3).every(v=>v.source==='fidelity'),'real model pair '+focus);
    check(r.proof.every(v=>v.total===180),'same 180/180 progression '+focus);
    check(r.proof[0].raster!==r.proof[3].raster,'actual front raster changed '+focus);
    check(r.proof.slice(0,3).every((v,i)=>JSON.stringify(v.morphWeights)===JSON.stringify(r.proof[i+3].morphWeights)),'matched growth controls '+focus);
    await shot('relief-before-after-'+focus,900);
  }
  await js("(()=>{document.getElementById('pair').value='growth';document.getElementById('variant').value='fidelity';document.getElementById('focus').value='full';document.getElementById('pair').dispatchEvent(new Event('input',{bubbles:true}));})()");
  await js("(()=>{const e=document.getElementById('focus');e.value='full';e.dispatchEvent(new Event('input',{bubbles:true}));})()");
  check(await js('JSON.parse(document.body.dataset.result).proof.every(v=>v.framed)'),'full camera restored');
  await js("(()=>{document.getElementById('pair').value='versions';document.getElementById('focus').value='torso';document.getElementById('lighting').value='studio';document.getElementById('pair').dispatchEvent(new Event('input',{bubbles:true}));})()");
  const baseLight=await js('JSON.parse(document.body.dataset.result)');
  const meshState=r=>JSON.stringify(r.proof.map(v=>({source:v.source,total:v.total,bounds:v.bounds,morphWeights:v.morphWeights})));
  for(const light of ['raking','reverse','studio']){
    await js(`(()=>{const e=document.getElementById('lighting');e.value=${JSON.stringify(light)};e.dispatchEvent(new Event('input',{bubbles:true}));})()`);
    const r=await js('JSON.parse(document.body.dataset.result)');
    check(r.lighting===light&&r.proof.every(v=>v.nonempty>1000),'light mode rendered '+light);
    check(meshState(r)===meshState(baseLight),'lighting cannot change geometry or growth '+light);
    check(r.proof.slice(0,3).every(v=>v.source==='portrait')&&r.proof.slice(3).every(v=>v.source==='fidelity'),'matched before-after lighting '+light);
    if(light==='studio')check(r.proof.every((v,i)=>v.raster===baseLight.proof[i].raster),'studio raster restores exactly');
    else check(r.proof[3].raster!==baseLight.proof[3].raster,'real shading changes '+light);
    lightingCases.push({light,rasters:r.proof.map(v=>v.raster)});await shot('lighting-'+light,900);
  }
  await js("(()=>{document.getElementById('pair').value='growth';document.getElementById('focus').value='full';document.getElementById('pair').dispatchEvent(new Event('input',{bubbles:true}));})()");
  check(await js('localStorage.length===0&&sessionStorage.length===0'),'no save/profile storage');
  for(const [route,sha] of [['owner-reference.png','915394f0be5cb046cc304fa0816b25460e3c13d47798b228db8ac76954d5a119'],['reference-body-projection.glb','e73bc8089d2962f1e68ecaaeea7fb2536d8f8883d1cddf8a3ac3f4dc1c421c77'],['reference-body-portrait.glb','110d096f64bf016bcccd4dee22c27bd59b7cf45729acdafcdcfd79fbded9fb1b']]){
    const r=await fetch(origin+'/_bodyforge/review/'+route);check(r.ok&&createHash('sha256').update(Buffer.from(await r.arrayBuffer())).digest('hex')===sha,'served exact '+route);
  }
  const deny=await fetch(origin+'/.bodyforge-qa/reference-canon/owner-reference.png');check(deny.status===403,'direct private path denied');
  const forward=await fetch(origin+'/_bodyforge/review/owner-reference.png',{headers:{'x-forwarded-for':'192.0.2.1'}});check(forward.status===403,'forwarded image request denied');
  const data=JSON.stringify({status:'TECHNICAL_PASS_VISUAL_NOT_MATCHED',visualAccepted:false,checks,cases,comparisons,lightingCases,screenshots,scope:'Resting gaze, regional relief and reference torso pigment in three matched lighting modes; visual acceptance pending'},null,2);
  const file=path.join(artifacts,'receipt.json');fs.writeFileSync(file,data,{flag:'wx'});assert.equal(fs.readFileSync(file,'utf8'),data);
  console.log('REFERENCE_FIDELITY_BROWSER_PASS',JSON.stringify({checks,cases:cases.length,file,bytes:Buffer.byteLength(data),sha256:createHash('sha256').update(data).digest('hex')}));
}finally{
  socket?.close();
  try{if(target&&browser)await closeOwnedPage(browser,target);}
  finally{try{if(chrome)await cleanupOwnedChrome(profile,prefix,chrome,browser);else fs.rmSync(profile,{recursive:true,force:true});}
    finally{await server?.close();}}
}
