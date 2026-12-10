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

const root=process.cwd(),prefix='bf-abs-relief-';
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
  await request('Page.navigate',{url:origin+'/qa/regional-abs-relief-review.html'});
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
    if(r.reference==='matched'&&(r.level===0||!['core','abs','all'].includes(r.zone)))check(r.proofs[0]===r.proofs[1],'zero-level and unrelated zone parity');
    else check(changedP.length>0&&changedN.length>0,'changed rectus relief geometry and normals');
    cases.push({...settings,changed:r.changed,rawChanged:r.rawChanged,pixels:r.pixels,changedP,changedN});
    if(shot){
      const res=await request('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
      const data=Buffer.from(res.data,'base64'),file=path.join(artifacts,shot+'.png');
      assert(data.length>10000);fs.writeFileSync(file,data,{flag:'wx'});
      screenshots.push({file:path.basename(file),bytes:data.length,sha256:createHash('sha256').update(data).digest('hex')});
    }
  }
  const base={build:'solid',zone:'core',level:12,focus:'torso',angle:0,shirt:false,surface:'skin',light:'studio',reference:'matched'};
  for(const build of ['lean','solid','full'])for(const level of [0,1,6,12])await view({...base,build,level},level===12?'core-'+build:undefined);
  await view({...base,zone:'abs'},'abs');
  await view({...base,zone:'obliques',angle:35},'obliques-control');
  await view({...base,angle:0,light:'side'},'abs-side-light');
  await view({...base,angle:35,light:'side'},'abs-oblique-light');
  await view({...base,surface:'clay',angle:35},'core-clay');
  await view({...base,angle:90},'core-side');
  await view({...base,shirt:true,angle:35},'core-shirt');
  await view({...base,zone:'biceps'},'arm-control');
  await view({...base,zone:'chest'});
  await view({...base,zone:'lats',angle:180});
  await view({...base,zone:'all',focus:'full',level:6},'whole-body');
  await view({...base,reference:'zero'},'growth-zero-to-max');
  check(await js('localStorage.length===0&&sessionStorage.length===0'),'no game storage');
    const allowed=await fetch(origin+'/_bodyforge/review/bf310-abs-relief-candidate.bin');
  check(allowed.status===200&&createHash('sha256').update(Buffer.from(await allowed.arrayBuffer())).digest('hex')==='b5845934b0ae05dde171e6e185dc2168ae52210596bbc8b2261dbb0fb7fc5582','candidate pin exact');
  const denied=await fetch(origin+'/.bodyforge-qa/bf310-abs-relief-run02/abs-relief-candidate.bin');
  check(denied.status===403,'direct QA directory blocked');
  const data=JSON.stringify({status:'PASS',checks,cases,screenshots,scope:'abs relief A/B technical check, not artistic approval'},null,2);
  const file=path.join(artifacts,'receipt.json');fs.writeFileSync(file,data,{flag:'wx'});
  assert.equal(fs.readFileSync(file,'utf8'),data);
  console.log('ABS_RELIEF_BROWSER_PASS',JSON.stringify({checks,cases:cases.length,file,bytes:Buffer.byteLength(data),sha256:createHash('sha256').update(data).digest('hex')}));

}finally{
  socket?.close();
  try{if(target&&browser)await closeOwnedPage(browser,target);}
  finally{try{if(chrome)await cleanupOwnedChrome(profile,prefix,chrome,browser);else fs.rmSync(profile,{recursive:true,force:true});}
    finally{await server?.close();}}
}
