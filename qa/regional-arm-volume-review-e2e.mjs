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

const root=process.cwd(),prefix='bf-arm-volume-review-';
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
  await request('Page.navigate',{url:origin+'/qa/regional-arm-volume-review.html'});
  const deadline=performance.now()+90000;
  let ready=false;
  while(performance.now()<deadline){
    const s=await js('({ready:document.body?.dataset.ready,error:document.querySelector("#status")?.hasAttribute("data-error"),message:document.querySelector("#status")?.textContent})');
    if(s?.error)throw Error('Review error: '+s.message);
    if(s?.ready==='true'){ready=true;break;}
    await sleep(200);
  }
  check(ready,'both V39 arm figures rendered');
  check(await js('document.querySelectorAll("#zone option").length===17'),'15 zones plus arms and all');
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
    if(r.reference==='matched'&&(r.level===0||!['arms','all','biceps','triceps','forearms'].includes(r.zone))){
      check(r.proofs[0]===r.proofs[1],'exact zero-level and unrelated zone parity');
    }else{
      check(changedP.length>0&&changedN.length>0,'changed arm geometry and normals');
      check(!changedP.includes('BF_Foundation_Shorts'),'shorts positions preserved');
    }
    cases.push({...settings,changed:r.changed,rawChanged:r.rawChanged,pixels:r.pixels,changedP,changedN});
    if(shot){
      const res=await request('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
      const data=Buffer.from(res.data,'base64'),file=path.join(artifacts,shot+'.png');
      assert(data.length>10000);fs.writeFileSync(file,data,{flag:'wx'});
      screenshots.push({file:path.basename(file),bytes:data.length,sha256:createHash('sha256').update(data).digest('hex')});
    }
  }
  const base={build:'solid',zone:'arms',level:1,focus:'arm',angle:0,shirt:false,surface:'skin',light:'studio',reference:'matched'};
  for(const build of ['lean','solid','full']){
    for(const level of [0,1,6,12])await view({...base,build,level},level===1?'arms-first-'+build:level===12&&build==='solid'?'arms-max':undefined);
  }
  for(const [zone,angle] of [['biceps',0],['triceps',180],['forearms',35]]){
    await view({...base,zone,angle},zone+'-first');
    await view({...base,zone,angle,level:6},zone+'-middle');
  }
  await view({...base,zone:'chest',focus:'torso',level:6});
  await view({...base,zone:'lats',focus:'torso',level:6});
  await view({...base,shirt:true,level:6,angle:145},'arms-shirt');
  await view({...base,level:6,angle:90,surface:'clay'},'arms-side-clay');
  await view({...base,level:12,reference:'zero'},'arms-zero-to-max');
  await view({...base,zone:'all',level:6,focus:'full'},'all-body');
  check(await js('localStorage.length===0&&sessionStorage.length===0'),'no game storage');
    await view({...base,level:12,angle:0},'elbow-max-front');
  await view({...base,level:12,angle:180},'elbow-max-back');
  await view({...base,level:12,angle:35,surface:'clay'},'elbow-max-clay');
  await view({...base,level:12,shirt:true,angle:145},'elbow-max-shirt');
  for(const build of ['lean','full'])await view({...base,build,level:12,angle:0},'elbow-max-'+build);
  const allow=await fetch(origin+'/_bodyforge/review/bf310-arm-volume-candidate.bin');
  check(allow.status===200&&createHash('sha256').update(Buffer.from(await allow.arrayBuffer())).digest('hex')==='88952d421546f080c5c4ad1714c2edfa87f1f88645ef59b183e3bdf1c506515e','candidate pin exact');
  const deny=await fetch(origin+'/.bodyforge-qa/bf310-arm-volume-run02/arm-volume-candidate.bin');
  check(deny.status===403,'direct QA directory blocked');
  const data=JSON.stringify({status:'PASS',checks,cases,screenshots,scope:'local distributed arm volume A/B technical check; no release or artistic approval'},null,2);
  const file=path.join(artifacts,'receipt.json');fs.writeFileSync(file,data,{flag:'wx'});
  assert.equal(fs.readFileSync(file,'utf8'),data);
  console.log('ARM_VOLUME_BROWSER_PASS',JSON.stringify({checks,cases:cases.length,file,bytes:Buffer.byteLength(data),sha256:createHash('sha256').update(data).digest('hex')}));

}finally{
  socket?.close();
  try{if(target&&browser)await closeOwnedPage(browser,target);}
  finally{try{if(chrome)await cleanupOwnedChrome(profile,prefix,chrome,browser);else fs.rmSync(profile,{recursive:true,force:true});}
    finally{await server?.close();}}
}
