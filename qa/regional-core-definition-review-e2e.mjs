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

const root=process.cwd(),prefix='bf-core-definition-v3-';
const artifactsRoot=path.join(root,'.bodyforge-qa');
fs.mkdirSync(artifactsRoot,{recursive:true});
const artifacts=fs.mkdtempSync(path.join(artifactsRoot,prefix));
const profile=fs.mkdtempSync(path.join(os.tmpdir(),prefix));
const screenshots=[],cases=[];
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
  await request('Page.navigate',{url:origin+'/qa/regional-core-definition-review.html'});
  const deadline=performance.now()+90000;
  let ready=false;
  while(performance.now()<deadline){
    const s=await js('({ready:document.body?.dataset.ready,error:document.querySelector("#status")?.hasAttribute("data-error"),message:document.querySelector("#status")?.textContent})');
    if(s?.error)throw Error('Review error: '+s.message);
    if(s?.ready==='true'){ready=true;break;}
    await sleep(200);
  }
  check(ready,'both pinned V39 figures rendered');
  async function view(settings,shot){
    await js('(()=>{const s='+JSON.stringify(settings)+';for(const [id,value] of Object.entries(s)){const e=document.getElementById(id);if(e.type==="checkbox")e.checked=value;else e.value=String(value);e.dispatchEvent(new Event("input",{bubbles:true}));}return true})()');
    let r;const end=performance.now()+30000;
    while(performance.now()<end){
      r=await js('JSON.parse(document.body.dataset.result||"null")');
      if(r&&Object.entries(settings).every(([k,v])=>r[k]===v))break;
      if(await js('document.querySelector("#status").hasAttribute("data-error")'))throw Error(await js('document.querySelector("#status").textContent'));
      await sleep(100);
    }
    check(!!r&&Object.entries(settings).every(([k,v])=>r[k]===v),'matched '+JSON.stringify(settings));
    const a=JSON.parse(r.proofs[0]),b=JSON.parse(r.proofs[1]);
    check(Object.keys(a).length===4&&Object.keys(b).length===4,'four mesh fingerprints');
    check(r.foregroundA>r.pixels*.01&&r.foregroundB>r.pixels*.01,'nonempty canvases');
    const changedP=Object.keys(a).filter(k=>a[k].position!==b[k].position),changedN=Object.keys(a).filter(k=>a[k].normal!==b[k].normal);
    check(r.proofs[0]===r.proofs[1],'exact matched geometry and normals');
    const active=['core','abs','obliques','all'].includes(r.zone)&&r.level>0&&r.variant!=='off'&&r.surface==='skin'&&!r.shirt&&r.angle!==180;
    // Preserve the visibility threshold as evidence, not a technical assertion.
    const expectedControl=r.level===0||!['core','abs','obliques','all'].includes(r.zone)||r.variant==='off'||r.surface==='clay';
    if(expectedControl)check(r.rawChanged===0,'exact raster parity in inactive control');
    else if(active)check(r.rawChanged>0,'nonzero rendered effect');
    else check(r.rawChanged<=r.pixels,'occluded or rear view recorded');
    const visualSignal=active?(r.changed>0?'ABOVE_THRESHOLD':'BELOW_THRESHOLD'):'NOT_APPLICABLE';
    cases.push({...settings,changed:r.changed,rawChanged:r.rawChanged,pixels:r.pixels,roiPixels:r.roiPixels,roiChanged:r.roiChanged,changedP,changedN,visualSignal});
    if(shot){
      const res=await request('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
      const data=Buffer.from(res.data,'base64'),file=path.join(artifacts,shot+'.png');
      assert(data.length>10000);fs.writeFileSync(file,data,{flag:'wx'});
      screenshots.push({file:path.basename(file),bytes:data.length,sha256:createHash('sha256').update(data).digest('hex')});
    }
  }
  const base={build:'solid',zone:'core',level:12,focus:'core',angle:0,shirt:false,surface:'skin',light:'studio',reference:'matched',variant:'detail'};
  for(const build of ['lean','solid','full'])for(const level of [0,1,6,12])await view({...base,build,level},level===12?'core-'+build:undefined);
  await view({...base,zone:'abs'},'abs');
  await view({...base,zone:'obliques',angle:35},'obliques');
  await view({...base,angle:35},'core-angle');
  await view({...base,angle:90},'core-side');
  await view({...base,angle:0,light:'side'},'side-light');
  await view({...base,angle:35,light:'side'},'oblique-light');
  await view({...base,variant:'detail-scan'},'detail-scan');
  await view({...base,variant:'scan-only'},'scan-only');
  for(const zone of ['abs','obliques']){
    await view({...base,zone,variant:'scan-only',angle:zone==='abs'?0:35},zone+'-scan');
    await view({...base,zone,variant:'detail-scan',angle:zone==='abs'?0:35},zone+'-detail-scan');
  }
  await view({...base,variant:'off'},'off');
  await view({...base,surface:'clay'},'clay');
  await view({...base,shirt:true,angle:35},'shirt');
  await view({...base,zone:'biceps'});
  await view({...base,zone:'chest'});
  await view({...base,zone:'lats',angle:180});
  await view({...base,zone:'all',focus:'full',level:12},'whole-body');

  check(await js('localStorage.length===0&&sessionStorage.length===0'),'no game storage');
    const allowed=await fetch(origin+'/_bodyforge/review/bf310-abs-relief-candidate.bin');
  check(allowed.status===200&&createHash('sha256').update(Buffer.from(await allowed.arrayBuffer())).digest('hex')==='b5845934b0ae05dde171e6e185dc2168ae52210596bbc8b2261dbb0fb7fc5582','candidate pin exact');
  const denied=await fetch(origin+'/.bodyforge-qa/bf310-abs-relief-run02/abs-relief-candidate.bin');
  check(denied.status===403,'direct QA directory blocked');
  const data=JSON.stringify({status:'PASS',visualThreshold:8,belowThreshold:cases.filter(x=>x.visualSignal==='BELOW_THRESHOLD'),checks,cases,screenshots,scope:'core surface shading A/B technical check, not artistic approval'},null,2);
  const file=path.join(artifacts,'receipt.json');fs.writeFileSync(file,data,{flag:'wx'});
  assert.equal(fs.readFileSync(file,'utf8'),data);
  console.log('CORE_DEFINITION_BROWSER_PASS',JSON.stringify({checks,cases:cases.length,file,bytes:Buffer.byteLength(data),sha256:createHash('sha256').update(data).digest('hex')}));

}finally{
  socket?.close();
  try{if(target&&browser)await closeOwnedPage(browser,target);}
  finally{try{if(chrome)await cleanupOwnedChrome(profile,prefix,chrome,browser);else fs.rmSync(profile,{recursive:true,force:true});}
    finally{await server?.close();}}
}
