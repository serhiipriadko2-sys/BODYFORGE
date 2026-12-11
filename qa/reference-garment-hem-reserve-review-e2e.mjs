// Real local-only A/B model verification, isolated Chrome profile.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {spawn} from 'node:child_process';
import {createServer} from 'vite';
import {waitForOwnedBrowser,newOwnedPage,closeOwnedPage,cleanupOwnedChrome,requireDevOrigin} from './owned-chrome.mjs';
import {connectPilotCdp} from './pilot-cdp.mjs';
const root=process.cwd(),prefix='bf-reference-hem-reserve-';
const artifacts=fs.mkdtempSync(path.join(root,'.bodyforge-qa',prefix));
const profile=fs.mkdtempSync(path.join(os.tmpdir(),prefix));
const screenshots=[],cases=[],comparisons=[],lightingCases=[];
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
let server,chrome,browser,target,socket,checks=0;
function check(condition,label){assert(condition,label);checks++;console.log('PASS',label);}
try{
 server=await createServer({root,mode:'regional',logLevel:'silent',server:{host:'127.0.0.1',port:0,strictPort:true,open:false,hmr:false}});
 await server.listen();
 const address=server.httpServer.address();assert(address&&typeof address!=='string'&&address.address==='127.0.0.1');
 const origin='http://127.0.0.1:'+address.port;await requireDevOrigin(origin);
 chrome=spawn(process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',[
 '--headless=new','--no-first-run','--no-default-browser-check','--disable-background-networking','--disable-component-update','--no-proxy-server',
 '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1','--remote-debugging-address=127.0.0.1','--remote-debugging-port=0','--user-data-dir='+profile,
 '--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader','about:blank'],{stdio:'ignore',windowsHide:true});
 browser=await waitForOwnedBrowser(profile,chrome);target=await newOwnedPage(browser);socket=new WebSocket(target.webSocketDebuggerUrl);
 const {request}=await connectPilotCdp(socket);
 const js=async expression=>{const r=await request('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw Error('Browser evaluation failed');return r.result.value;};
 await request('Runtime.enable');await request('Page.enable');await request('Emulation.setDeviceMetricsOverride',{width:1200,height:1200,deviceScaleFactor:1,mobile:false});
 await request('Page.navigate',{url:origin+'/qa/reference-garment-hem-reserve-review.html'});
 const until=performance.now()+90000;let ready=false;
 while(performance.now()<until){const s=await js('({ready:document.body?.dataset.ready,error:document.querySelector("#status")?.hasAttribute("data-error"),message:document.querySelector("#status")?.textContent})');if(s?.error)throw Error(s.message);if(s?.ready==='true'){ready=true;break;}await sleep(200);}
 check(ready,'real complete GLB models loaded');
 check(await js('document.getElementById("reference").naturalWidth===1536&&document.getElementById("reference").naturalHeight===1024'),'owner reference decoded');
 check(await js('document.querySelectorAll("#zone option").length===16'),'all 15 zones');
 const result=()=>js('JSON.parse(document.body.dataset.result)');
 async function set(values){
  await js('(()=>{for(const [id,value] of Object.entries('+JSON.stringify(values)+'))document.getElementById(id).value=value;document.getElementById("pair").dispatchEvent(new Event("input",{bubbles:true}));})()');
  check(await js('document.body.dataset.ready==="true"&&!document.getElementById("status").hasAttribute("data-error")'),'review update healthy');
  return result();
 }
 async function shot(name){
  await js('document.querySelector(".grid").scrollIntoView()');await sleep(80);
  const s=await request('Page.captureScreenshot',{format:'png'});const b=Buffer.from(s.data,'base64');check(b.length>10000,'nonempty screenshot '+name);
  fs.writeFileSync(path.join(artifacts,name+'.png'),b,{flag:'wx'});screenshots.push({name:name+'.png',bytes:b.length,sha256:createHash('sha256').update(b).digest('hex')});
 }
 const initial=await result();check(initial.comparison==='versions'&&initial.focus==='clothing'&&initial.visualAccepted===false,'default A/B garment comparison');
 await shot('initial-foot-comparison');
 const minimum=new Map();
 async function view(zone,level,variant='hemreserve'){
  const r=await set({pair:'growth',focus:'full',zone,level,variant});
  check(r.zone===zone&&r.level===level&&r.variant===variant,'selected '+variant+' '+zone+' '+level);
  check(r.proof.length===6&&r.proof.every(v=>v.nonempty>1000&&v.framed),'six full-body views framed');
  check(r.total===(zone==='all'?15:1)*level&&r.visualAccepted===false,'correct growth total and status');
  if(!minimum.has(variant))minimum.set(variant,JSON.stringify(r.proof.slice(0,3)));
  check(JSON.stringify(r.proof.slice(0,3))===minimum.get(variant),'stable minimum endpoint');
  for(const v of r.proof.slice(3)){
   check(v.morphWeights.length===2&&v.morphWeights.every(w=>w.length===30),'actual body and garment morph weights');
   const n=level===0?0:zone==='all'?30:2;check(v.morphWeights.every(w=>w.filter(x=>x!==0).length===n),'independent morph activity');
  }
  cases.push({variant,zone,level,total:r.total});return r;
 }
 for(const lv of [0,6,12]){await view('all',lv);await view('all',lv,'hemfinish');}
 for(const z of ['shoulders','biceps','triceps','forearms','chest','abs','obliques','quads','hamstrings','glutes','calves','traps','lats','midback','lowerback'])await view(z,12);
 await view('all',12);await shot('full-growth');
 for(const lv of [0,6,12]){
  const r=await set({pair:'versions',focus:'clothing',zone:'all',level:lv});
  check(r.comparison==='versions'&&r.focus==='clothing'&&r.level===lv,'matched garment view '+lv);
  check(r.proof.length===6&&r.proof.every(v=>v.nonempty>1000&&v.total===15*lv),'six populated matched views');
  check(r.proof.slice(0,3).every(v=>v.source==='hemfinish')&&r.proof.slice(3).every(v=>v.source==='hemreserve'),'distinct pinned prior and repaired GLBs');
  check(r.proof.slice(0,3).every((v,i)=>JSON.stringify(v.morphWeights)===JSON.stringify(r.proof[i+3].morphWeights)),'matched growth controls');
  check(r.proof.slice(0,3).some((v,i)=>v.raster!==r.proof[i+3].raster),'actual local render changes');
  comparisons.push({level:lv,proof:r.proof.map(v=>({source:v.source,total:v.total,view:v.view,raster:v.raster}))});await shot('hem-before-after-'+lv);
 }
 const nominal=await set({pair:'versions',focus:'clothing',zone:'all',level:12,pose:'nominal'});
 check(nominal.pose==='nominal'&&JSON.stringify(nominal.boneQuaternions[0])===JSON.stringify(nominal.boneQuaternions[1]),'matched nominal bone transforms');
 const poseCases=[];
 for(const pose of ['close','split','flex','wide','extended','diagonal','nominal']){
  const v=await set({pose});
  check(v.pose===pose&&v.proof.every(x=>x.nonempty>1000),'actual rendered pose '+pose);
  check(JSON.stringify(v.boneQuaternions[0])===JSON.stringify(v.boneQuaternions[1]),'same bone transforms for both versions '+pose);
  check(v.proof.slice(0,3).every((x,i)=>JSON.stringify(x.morphWeights)===JSON.stringify(v.proof[i+3].morphWeights)),'same growth in pose '+pose);
  if(pose==='nominal')check(v.proof.every((x,i)=>x.raster===nominal.proof[i].raster),'nominal raster restored');
  else check(JSON.stringify(v.boneQuaternions)!==JSON.stringify(nominal.boneQuaternions)&&v.proof.some((x,i)=>x.raster!==nominal.proof[i].raster),'actual bone and raster changes '+pose);
  poseCases.push({pose,angles:v.poseAngles,quaternions:v.boneQuaternions,rasters:v.proof.map(x=>x.raster)});
  await shot('pose-'+pose);
 }
 const closeup=await set({pair:'versions',focus:'hem',zone:'all',level:12,pose:'nominal'});
 check(closeup.focus==='hem'&&closeup.proof.every(v=>v.nonempty>1000),'inner hem closeup');
 check(closeup.proof.slice(0,3).some((v,i)=>v.raster!==closeup.proof[i+3].raster),'real local hem raster change');
 await shot('hem-closeup');
 const protectedView=await set({pair:'versions',focus:'head',zone:'all',level:12});
 check(protectedView.proof.every(v=>v.nonempty>1000&&v.headEdgePixels===0),'head views intact and framed');
 // A changed exporter split can produce numerical raster differences away from
 // feet; independently checked coordinate and texture parity is authoritative.
 await set({pair:'versions',focus:'clothing',zone:'all',level:12,lighting:'studio'});
 const baseLight=await result(),meshState=r=>JSON.stringify(r.proof.map(v=>({source:v.source,total:v.total,bounds:v.bounds,morphWeights:v.morphWeights})));
 for(const light of ['raking','reverse','studio']){
  const r=await set({lighting:light});
  check(r.lighting===light&&r.proof.every(v=>v.nonempty>1000),'diagnostic light '+light);
  check(meshState(r)===meshState(baseLight),'light does not change geometry');
  if(light==='studio')check(r.proof.every((v,i)=>v.raster===baseLight.proof[i].raster),'studio raster restored');
  else check(r.proof[3].raster!==baseLight.proof[3].raster,'actual light changes');
  lightingCases.push({light,rasters:r.proof.map(v=>v.raster)});
 }
 check(await js('localStorage.length===0&&sessionStorage.length===0'),'no save/profile storage');
 for(const [route,sha] of [['owner-reference.png','915394f0be5cb046cc304fa0816b25460e3c13d47798b228db8ac76954d5a119'],['reference-body-garment-hem-finish.glb','300ff3866324a219356e9efea3b28b3cf05fecf88363e25a76d355598633cd7b'],['reference-body-garment-hem-reserve.glb','821a054bf5d3cfbfb0013afcdb43b6abacb6f8b61bc318d1c9edd591dfc092b6']]){
  const r=await fetch(origin+'/_bodyforge/review/'+route);check(r.ok&&createHash('sha256').update(Buffer.from(await r.arrayBuffer())).digest('hex')===sha,'exact served '+route);
 }
 check((await fetch(origin+'/.bodyforge-qa/reference-canon/reference-garment-hem-reserve-run01/BODYFORGE_REFERENCE_GARMENT_HEM_RESERVE.blend')).status===403,'direct source scene denied');
 check((await fetch(origin+'/_bodyforge/review/reference-body-garment-hem-reserve.glb',{headers:{'x-forwarded-for':'192.0.2.1'}})).status===403,'forwarded model denied');
 const data=JSON.stringify({status:'TECHNICAL_PASS_VISUAL_PENDING',visualAccepted:false,checks,cases,comparisons,lightingCases,poseCases,screenshots,scope:'Local hem-reserve candidate; no game activation or physical mobile validation'},null,2);
 const file=path.join(artifacts,'receipt.json');fs.writeFileSync(file,data,{flag:'wx'});assert.equal(fs.readFileSync(file,'utf8'),data);
 console.log('REFERENCE_HEM_RESERVE_BROWSER_PASS',JSON.stringify({checks,cases:cases.length,comparisons:comparisons.length,file,bytes:Buffer.byteLength(data),sha256:createHash('sha256').update(data).digest('hex')}));
}finally{
 socket?.close();try{if(target&&browser)await closeOwnedPage(browser,target);}
 finally{try{if(chrome)await cleanupOwnedChrome(profile,prefix,chrome,browser);else fs.rmSync(profile,{recursive:true,force:true});}
 finally{await server?.close();}}
}
