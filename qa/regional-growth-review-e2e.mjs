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

const root=process.cwd(),prefix='bf-growth-review-';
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
  await request('Page.navigate',{url:origin+'/qa/regional-growth-review.html'});
  const readyDeadline=performance.now()+90000;
  let ready=false;
  while(performance.now()<readyDeadline){
    const state=await js('({ready:document.body?.dataset.growthReady,error:document.querySelector("#status")?.hasAttribute("data-error"),message:document.querySelector("#status")?.textContent})');
    if(state?.error)throw Error('Review error: '+state.message);
    if(state?.ready==='true'){ready=true;break;}
    await sleep(200);
  }
  check(ready,'real V39 review rendered');
  check(await js('document.querySelectorAll("#zone option").length===15'),'all 15 zones available');
  check(await js('localStorage.length===0&&sessionStorage.length===0'),'no game storage created');
  async function capture(name){
    const shot=await request('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
    const bytes=Buffer.from(shot.data,'base64'),file=path.join(artifacts,name+'.png');
    assert(bytes.length>10000,'Empty screenshot');
    fs.writeFileSync(file,bytes,{flag:'wx'});
    const receipt={file,bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')};
    screenshots.push(receipt);console.log('BF_SCREENSHOT',JSON.stringify(receipt));
  }
  async function view(settings,shot){
    await js('(()=>{const s='+JSON.stringify(settings)+';for(const [id,value] of Object.entries(s)){const e=document.getElementById(id);if(e.type==="checkbox")e.checked=value;else e.value=String(value);e.dispatchEvent(new Event("input",{bubbles:true}));}return true})()');
    let r;const end=performance.now()+30000;
    while(performance.now()<end){
      r=await js('JSON.parse(document.body.dataset.growthResult||"null")');
      if(r&&Object.entries(settings).every(([k,v])=>r[k]===v))break;
      await sleep(100);
    }
    check(!!r&&Object.entries(settings).every(([k,v])=>r[k]===v),'matched render '+JSON.stringify(settings));
    check(Number.isFinite(r.current.volume)&&Number.isFinite(r.candidate.volume)&&r.candidate.volume<=1,'bounded morph range');
    const before=JSON.parse(r.current.geometry),after=JSON.parse(r.candidate.geometry);
    check(Object.keys(before).length===4&&Object.keys(after).length===4,'four real geometry buffers');
    check(r.foregroundA>r.pixels*.01&&r.foregroundB>r.pixels*.01,'both canvases contain image content');
    if(r.level===0||r.level===12){
      check(r.current.geometry===r.candidate.geometry&&r.current.volume===r.candidate.volume,'exact endpoint geometry');
      check(r.changed===0,'matched endpoint pixels');
    }else{
      check(r.candidate.volume>r.current.volume&&r.current.geometry!==r.candidate.geometry,'candidate changes actual geometry');
      console.log(r.changed>0?'RASTER_RESPONSE':'RASTER_BELOW_THRESHOLD',JSON.stringify({build:r.build,zone:r.zone,level:r.level,surface:r.surface,light:r.light,changed:r.changed,rawChanged:r.rawChanged,maxDelta:r.maxDelta}));
    }
    const row={build:r.build,zone:r.zone,level:r.level,focus:r.focus,angle:r.angle,shirt:r.shirt,surface:r.surface,light:r.light,base:r.current.volume,early:r.candidate.volume,changed:r.changed,rawChanged:r.rawChanged,maxDelta:r.maxDelta,pixels:r.pixels};
    cases.push(row);
    if(shot)await capture(shot);
    return row;
  }
  if(process.argv.includes('--matrix')){
    const zones=['shoulders','biceps','triceps','forearms','chest','abs','obliques','quads','hamstrings','glutes','calves','traps','lats','midback','lowerback'];
    const back=new Set(['triceps','hamstrings','glutes','calves','traps','lats','midback','lowerback']);
    const failures=[];
    for(const build of ['lean','solid','full']){
      for(const zone of zones){
        const settings={build,zone,level:1,focus:'detail',angle:back.has(zone)?180:0,shirt:false,surface:'skin',light:'studio'};
        const row=await view(settings,build==='solid'&&['abs','lowerback','biceps','chest','quads'].includes(zone)?'skin-'+build+'-'+zone:undefined);
        if(row.changed===0)failures.push(settings);
      }
    }
    // Factorial diagnostic only: same pose and camera, first change surface,
    // then change light. Preserve failures of the original studio criterion.
    for(const settings of failures){
      const key=settings.build+'-'+settings.zone;
      await view({...settings,surface:'clay'},'clay-'+key);
      await view({...settings,light:'side'},'side-'+key);
      await view({...settings,surface:'clay',light:'side'},'clay-side-'+key);
    }
    for(const surface of ['skin','clay']){
      for(const level of [0,12])await view({build:'full',zone:'lowerback',level,focus:'detail',angle:180,shirt:false,surface,light:'side'},'endpoint-'+surface+'-'+level);
    }
  }else if(process.argv.includes('--detail')){
    for(const level of [0,1,6,12])await view({build:'lean',zone:'abs',level,focus:'detail',angle:0,shirt:false},'abs-detail-'+level);
    await view({build:'solid',zone:'shoulders',level:1,focus:'detail',angle:35,shirt:false},'shoulders-detail-1');
    await view({build:'full',zone:'lowerback',level:1,focus:'detail',angle:180,shirt:false},'lowerback-detail-1');
    await view({build:'solid',zone:'chest',level:6,focus:'detail',angle:35,shirt:true},'chest-detail-shirt-6');
    await view({build:'solid',zone:'quads',level:6,focus:'detail',angle:0,shirt:false},'quads-detail-6');
  }else{
  for(const level of [0,1,6,12])await view({build:'solid',zone:'shoulders',level,focus:'torso',angle:0,shirt:false},'shoulders-'+level);
  await view({build:'lean',zone:'abs',level:1,focus:'torso',angle:35,shirt:false},'abs-lean-1');
  await view({build:'full',zone:'lowerback',level:1,focus:'torso',angle:180,shirt:false},'lowerback-full-1');
  await view({build:'solid',zone:'chest',level:6,focus:'torso',angle:35,shirt:true},'chest-shirt-6');
  await view({build:'solid',zone:'quads',level:6,focus:'legs',angle:0,shirt:false},'quads-6');
  }
  check(await js('localStorage.length===0&&sessionStorage.length===0'),'comparison never writes storage');
  const belowThreshold=cases.filter(r=>r.level>0&&r.level<12&&r.changed===0);
  const primaryFailures=belowThreshold.filter(r=>r.surface==='skin'&&r.light==='studio');
  const qualification=primaryFailures.length?'FAIL':'PASS';
  const data=JSON.stringify({status:'COMPLETE',qualification,primaryFailures,belowThreshold,checks,cases,screenshots,scope:'matched local V39 raster review; unchanged 8/255 threshold, not anatomy or garment collision approval'},null,2);
  const file=path.join(artifacts,'receipt.json');fs.writeFileSync(file,data,{flag:'wx'});
  assert.equal(fs.readFileSync(file,'utf8'),data);
  console.log('BF_GROWTH_REVIEW_COMPLETE',JSON.stringify({checks,qualification,primaryFailures:primaryFailures.map(({build,zone,level,changed,rawChanged,maxDelta})=>({build,zone,level,changed,rawChanged,maxDelta})),caseCount:cases.length,belowThreshold:belowThreshold.length,file,bytes:Buffer.byteLength(data),sha256:createHash('sha256').update(data).digest('hex')}));
  if(qualification==='FAIL')process.exitCode=2;
}finally{
  socket?.close();
  try{if(target&&browser)await closeOwnedPage(browser,target);}
  finally{try{if(chrome)await cleanupOwnedChrome(profile,prefix,chrome,browser);else fs.rmSync(profile,{recursive:true,force:true});}
    finally{await server?.close();}}
}
