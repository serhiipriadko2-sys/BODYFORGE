// Real browser test of connection and document-resource CSP on exact production HTML. No real camera.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {requirePreviewOrigin,waitForOwnedBrowser,newOwnedPage,cleanupOwnedChrome} from './owned-chrome.mjs';
import {recoveryFailureCode} from './release-gate-diagnostics.mjs';
import {verifyPoseConnectHtml} from './pose-egress-policy.mjs';

const origin=process.env.BODYFORGE_QA_ORIGIN;
const entrySha=process.env.BODYFORGE_QA_EXPECT_ENTRY_SHA256;
const indexSha=process.env.BODYFORGE_QA_EXPECT_INDEX_SHA256;
const prefix='bf-pose-egress-';
const walletKey='bodyforge:pilot:v1';
const wallet=JSON.stringify({profileId:'bf604-ocular-qa',xp:0,coins:0,workouts:[],creditedWorkoutIds:[],
  game:{created:true,nickname:'OCULAR QA',build:'solid',muscles:{arms:0,core:0,legs:0,back:0},
    outfit:'base',ownedOutfits:['base'],lastLoginDay:null,lastQuestClaimDay:null,highestClearedFloor:0,bestGhost:null}});
const pause=ms=>new Promise(r=>setTimeout(r,ms));
let server,chrome,profile,identity,ws,stage='preview',seq=0,cleanup=false,hits=0,result;
const pending=new Map(),pausedExternal=new Set();
function cdp(method,params={},timeout=15000){
  return new Promise((resolve,reject)=>{
    const id=++seq,timer=setTimeout(()=>{pending.delete(id);reject(Error('CDP timeout: '+method));},timeout);
    pending.set(id,{resolve,reject,timer});ws.send(JSON.stringify({id,method,params}));
  });
}
async function js(expression,awaitPromise=false){
  const r=await cdp('Runtime.evaluate',{expression,returnByValue:true,awaitPromise});
  if(r.exceptionDetails)throw Error('page evaluation failed');
  return r.result.value;
}
async function until(expression,label,awaitPromise=false){
  const end=Date.now()+30000;
  while(Date.now()<end){if(await js(expression,awaitPromise))return;await pause(150);}
  throw Error('timeout '+label);
}
try{
  await requirePreviewOrigin(origin,entrySha);
  assert.match(indexSha??'',/^[a-f0-9]{64}$/i,'exact index digest required');
  const response=await fetch(origin+'/',{redirect:'error',signal:AbortSignal.timeout(5000)});
  assert.equal(response.status,200);
  const bytes=Buffer.from(await response.arrayBuffer());
  assert.equal(createHash('sha256').update(bytes).digest('hex'),indexSha.toLowerCase(),'index digest');
  verifyPoseConnectHtml(bytes.toString('utf8'));
  stage='canary-server';
  server=http.createServer((req,res)=>{hits++;res.writeHead(200,{'Access-Control-Allow-Origin':'*','Cache-Control':'no-store','Content-Type':'text/plain'});res.end('synthetic canary');});
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
  const canary='http://127.0.0.1:'+server.address().port+'/synthetic';
  assert.equal(await (await fetch(canary,{signal:AbortSignal.timeout(3000)})).text(),'synthetic canary');
  assert.equal(hits,1);
  stage='browser';
  profile=fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()),prefix));
  chrome=spawn(process.env.CHROME_PATH||'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',[
    '--headless=new','--disable-background-networking','--disable-component-update','--no-first-run','--no-default-browser-check','--no-proxy-server',
    '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader',
    '--remote-debugging-address=127.0.0.1','--remote-debugging-port=0','--user-data-dir='+profile,'about:blank'
  ],{stdio:'ignore',windowsHide:true});
  identity=await waitForOwnedBrowser(profile,chrome);
  const target=await newOwnedPage(identity);ws=new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve,reject)=>{const t=setTimeout(()=>reject(Error('CDP open timeout')),5000);ws.addEventListener('open',()=>{clearTimeout(t);resolve();},{once:true});ws.addEventListener('error',()=>{clearTimeout(t);reject(Error('CDP open failed'));},{once:true});});
  let interceptError=false;
  ws.addEventListener('message',e=>{
    const m=JSON.parse(e.data),q=pending.get(m.id);
    if(q){pending.delete(m.id);clearTimeout(q.timer);m.error?q.reject(Error('CDP command failed')):q.resolve(m.result);return;}
    if(m.method==='Fetch.requestPaused'){
      const id=m.params.requestId,u=new URL(m.params.request.url);
      const allow=u.origin===origin||u.href===canary;
      if(!allow)pausedExternal.add(id);
      void cdp(allow?'Fetch.continueRequest':'Fetch.failRequest',allow?{requestId:id}:{requestId:id,errorReason:'BlockedByClient'}).catch(()=>{interceptError=true;});
    }
  });
  await cdp('Page.enable');await cdp('Runtime.enable');await cdp('Network.enable');
  await cdp('Page.bringToFront');
  await cdp('Network.setCacheDisabled',{cacheDisabled:true});
  await cdp('Network.setBypassServiceWorker',{bypass:true});
  await cdp('Page.addScriptToEvaluateOnNewDocument',{source:"window.__poseCsp=[];window.__poseCameraCalls=0;addEventListener('securitypolicyviolation',e=>{window.__poseCsp.push({directive:e.effectiveDirective,blocked:e.blockedURI,disposition:e.disposition})});if(navigator.mediaDevices)Object.defineProperty(navigator.mediaDevices,'getUserMedia',{configurable:true,value:()=>{window.__poseCameraCalls++;return Promise.reject(new DOMException('QA camera disabled','NotAllowedError'))}});"});
  await cdp('Page.addScriptToEvaluateOnNewDocument',{source: '('+String(function observeEyeDraws(){
    const seen=new WeakMap();
    const drawn=new WeakSet();
    window.__poseEyeDraws=drawn;
    for(const Context of [window.WebGLRenderingContext,window.WebGL2RenderingContext]){
      if(!Context)continue;
      for(const name of ['drawElements','drawArrays','drawElementsInstanced','drawArraysInstanced']){
        const original=Context.prototype[name];if(typeof original!=='function')continue;
        Context.prototype[name]=function(...args){
          const value=original.apply(this,args);
          const program=this.getParameter(this.CURRENT_PROGRAM);
          if(program&&!seen.has(program)){
            const shaders=(this.getAttachedShaders(program)||[]).map(shader=>this.getShaderSource(shader)||'').join('\n');
            const eye=this.getProgramParameter(program,this.LINK_STATUS)&&/^#define USE_CLEARCOATMAP\b/m.test(shaders)&&/^#define USE_CLEARCOAT_ROUGHNESSMAP\b/m.test(shaders);
            seen.set(program,eye);
          }
          if(program&&seen.get(program))drawn.add(this.canvas);
          return value;
        };
      }
    }
  })+')();'});
  await cdp('Fetch.enable',{patterns:[{urlPattern:'http://*',requestStage:'Request'},{urlPattern:'https://*',requestStage:'Request'}]});
  stage='application';
  const nav=await cdp('Page.navigate',{url:origin+'/'});assert.ok(!nav.errorText);
  await until('!!document.querySelector(".app-shell")&&!!document.querySelector("#onboarding")','onboarding');
  const before=await js('JSON.stringify(Object.entries(localStorage))');
  assert.ok(await js('(async()=>{const r=await fetch("/manifest.webmanifest",{cache:"no-store"});return r.ok&&(await r.json()).name.includes("BODYFORGE")})()',true),'same-origin fetch');
  stage='deny';
  const denied=await js('(async()=>{const u='+JSON.stringify(canary)+';const fetchDenied=await fetch(u,{cache:"no-store"}).then(()=>false,()=>true);const xhrDenied=await new Promise(resolve=>{const x=new XMLHttpRequest();x.onload=()=>resolve(false);x.onerror=()=>resolve(true);x.ontimeout=()=>resolve(false);x.timeout=3000;x.open("GET",u);try{x.send()}catch{resolve(true)}});const beaconRejected=!navigator.sendBeacon(u,"synthetic");return {fetchDenied,xhrDenied,beaconRejected}})()',true);
  assert.ok(denied.fetchDenied&&denied.xhrDenied,'Fetch and XHR denied');
  await until('window.__poseCsp.filter(x=>x.directive==="connect-src"&&x.disposition==="enforce"&&x.blocked.startsWith('+JSON.stringify(new URL(canary).origin)+')).length>=3','three enforced connect-src violations');
  stage='resource-deny';
  const resourceDirectives=['img-src','font-src','media-src','frame-src','object-src','form-action','base-uri'];
  const expectedDirectives=['connect-src',...resourceDirectives];
  const baseUnchanged=await js('('+String(function probeResources(u){
    const originalBase=document.baseURI,nodes=[];
    function add(tag,attrs,parent=document.body){
      const el=document.createElement(tag);for(const [k,v] of Object.entries(attrs))el.setAttribute(k,v);
      nodes.push(el);parent.append(el);return el;
    }
    const base=add('base',{href:u},document.head);
    const unchanged=document.baseURI===originalBase;base.remove();
    add('img',{src:u,width:'1',height:'1'});
    add('iframe',{src:u,width:'1',height:'1',title:'synthetic CSP probe'});
    add('object',{data:u,type:'text/html',width:'1',height:'1'});
    const audio=add('audio',{src:u,preload:'auto'});audio.load();
    const font=new FontFace('BodyforgeCspProbe','url("'+u+'")');
    void font.load().catch(()=>{});
    const form=add('form',{action:u,method:'get'});
    form.submit();
    window.__bfRemoveCspProbes=()=>{audio.removeAttribute('src');audio.load();for(const el of nodes)el.remove()};
    return unchanged;
  })+')('+JSON.stringify(canary)+')');
  assert.equal(baseUnchanged,true,'foreign base cannot change URL resolution');
  await until('('+JSON.stringify(resourceDirectives)+').every(d=>window.__poseCsp.some(x=>x.directive===d&&x.disposition==="enforce"&&x.blocked.startsWith('+JSON.stringify(new URL(canary).origin)+')))','all seven resource channels denied');
  await js('window.__bfRemoveCspProbes();true');
  const events=await js('window.__poseCsp');
  // Removing the denied synthetic base can trigger one extra base-uri event
  // with an empty blockedURI. Attribute only that exact event to this probe.
  const canaryOrigin=new URL(canary).origin;
  const emptyBaseEvents=events.filter(e=>e.directive==='base-uri'&&e.disposition==='enforce'&&e.blocked==='');
  assert.ok(emptyBaseEvents.length<=1,'only the synthetic base removal may emit an empty event');
  assert.ok(events.every(e=>expectedDirectives.includes(e.directive)&&e.disposition==='enforce'&&(e.blocked.startsWith(canaryOrigin)||(e.directive==='base-uri'&&e.blocked===''))),'unexpected CSP event during synthetic probes');
  assert.equal(hits,1,'no browser canary request reached reachable server');
  assert.equal(pausedExternal.size,0,'unexpected outbound attempts reached interception');
  assert.equal(interceptError,false);
  assert.equal(await js('window.__poseCameraCalls'),0);
  assert.equal(await js('JSON.stringify(Object.entries(localStorage))'),before,'no profile writes from probes');
  stage='ocular-build';
  const ocular='document.querySelector("#forge .studio-preview canvas")';
  async function click(selector){
    const query='document.querySelector('+JSON.stringify(selector)+')';
    await until('!!'+query+'&&!'+query+'.disabled','enabled '+selector);
    assert.ok(await js('(()=>{const e='+query+';if(!e||e.disabled)return false;e.click();return true})()'),'click '+selector);
  }
  await cdp('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
  // The ocular phase measures drawing and egress for an existing profile.
  // Initialize only the empty disposable origin and verify its raw bytes.
  const key=JSON.stringify(walletKey), seed=JSON.stringify(wallet), owned=JSON.stringify(origin);
  const fixture=await cdp('Page.addScriptToEvaluateOnNewDocument',{source:
    'if(location.origin==='+owned+'&&localStorage.getItem('+key+')===null)localStorage.setItem('+key+','+seed+');'});
  assert.ok(!(await cdp('Page.navigate',{url:'about:blank'})).errorText);
  assert.ok(!(await cdp('Page.navigate',{url:origin+'/'})).errorText);
  await until('document.querySelector(".app-shell")?.dataset.fighterCreated==="true"&&localStorage.getItem('+key+')==='+seed,
    'existing synthetic fighter opens with exact bytes');
  await cdp('Page.removeScriptToEvaluateOnNewDocument',{identifier:fixture.identifier});
  stage='ocular-nav';
  await click('.mobile-nav button:nth-child(3)');
  await until('document.querySelector(".app-shell")?.dataset.screen==="forge"','forge');
  stage='ocular-draw';
  await js('document.querySelector("#forge .studio-preview")?.scrollIntoView({block:"start",behavior:"instant"});true');
  await until(ocular+'?.dataset.ocularDetail==="fitted-pbr"&&window.__poseEyeDraws.has('+ocular+')','real linked ocular PBR draw');
  stage='ocular-atlas';
  assert.equal(await js('performance.getEntriesByType("resource").some(e=>e.name.endsWith("/athlete-eyes.jpg"))'),false,'no fallback atlas on fitted path');
  stage='ocular-policy';
  assert.equal(await js('window.__poseCsp.length'),0,'actual fitted hero triggers no CSP violation');
  assert.equal(await js('window.__poseCameraCalls'),0,'no camera access in fitted Forge');
  stage='ocular-save';
  const saved=await js('localStorage.getItem('+key+')');
  assert.equal(saved,wallet,'fitted hero retains the exact synthetic wallet');
  const artifactDir=process.env.BODYFORGE_QA_ARTIFACT_DIR;
  if(artifactDir){
    const shot=await cdp('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
    fs.writeFileSync(path.join(artifactDir,'bf604-ocular-fitted.png'),Buffer.from(shot.data,'base64'),{flag:'wx'});
  }
  stage='ocular-fallback';
  await cdp('Network.setBlockedURLs',{urls:['*bodyforge-ocular-detail.glb*']});
  await cdp('Page.reload',{ignoreCache:true});
  await until('document.querySelector(".app-shell")?.dataset.fighterCreated==="true"&&!!document.querySelector(".mobile-nav button:nth-child(3)")','reloaded fighter');
  await click('.mobile-nav button:nth-child(3)');
  await until('document.querySelector(".app-shell")?.dataset.screen==="forge"','reloaded forge');
  await js('document.querySelector("#forge .studio-preview")?.scrollIntoView({block:"start",behavior:"instant"});true');
  await until(ocular+'?.dataset.ocularDetail==="atlas"','recovered original eye atlas');
  assert.equal(await js('window.__poseCsp.length'),0,'fallback CSP remains clean');
  assert.equal(await js('localStorage.getItem("bodyforge:pilot:v1")'),saved,'eye fallback does not alter synthetic save');
  assert.equal(await js('window.__poseCameraCalls'),0,'no camera access');
  assert.equal(pausedExternal.size,0,'no new external request');
  assert.equal(interceptError,false);
  if(artifactDir){
    const shot=await cdp('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
    fs.writeFileSync(path.join(artifactDir,'bf604-ocular-fallback.png'),Buffer.from(shot.data,'base64'),{flag:'wx'});
  }
  await cdp('Network.setBlockedURLs',{urls:[]});
  stage='complete';result={canaryRequests:0,positiveControl:1,enforcedViolations:events.filter(e=>e.directive==='connect-src'&&e.disposition==='enforce').length,resourceDirectivesDenied:resourceDirectives,baseUnchanged:true,fetchDenied:true,xhrDenied:true,beaconReturnRejected:denied.beaconRejected,sameOriginFetch:true,cameraCalls:0,ocularFitted:true,ocularGpuDraw:true,ocularFallback:true,ocularUnexpectedCsp:0,ocularSaveUnchanged:true,indexSha256:indexSha,entrySha256:entrySha};
}catch(error){
  console.error('BF604_BROWSER_DIAGNOSTIC pose-egress',stage,recoveryFailureCode(error));
  console.error('BF604_EGRESS_FAIL',stage,String(error.message).slice(0,140));
  process.exitCode=16;
}
finally{
  ws?.close();for(const q of pending.values()){clearTimeout(q.timer);q.reject(Error('CDP closed'));}pending.clear();
  if(chrome&&profile){try{const r=await cleanupOwnedChrome(profile,prefix,chrome,identity);cleanup=r.profileRemoved&&r.portClosed&&r.remaining===0;}catch{console.error('BF604_EGRESS_CLEANUP_UNVERIFIED');process.exitCode=17;}}
  if(server){server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
}
if(stage==='complete'&&cleanup&&!process.exitCode)console.log('BF604_EGRESS_PASS',JSON.stringify({...result,cleanup:true,scope:'connection and selected document-resource CSP plus actual ocular PBR/fallback on exact production HTML; not a complete script, egress or SDK certificate'}));
else process.exitCode||=16;
