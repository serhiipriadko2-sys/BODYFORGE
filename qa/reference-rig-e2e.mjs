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
const root=process.cwd(),prefix='bf-reference-rig-';
const artifacts=fs.mkdtempSync(path.join(root,'.bodyforge-qa',prefix));
const profile=fs.mkdtempSync(path.join(os.tmpdir(),prefix));
const screenshots=[],cases=[];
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
 await request('Runtime.enable');await request('Page.enable');await request('Emulation.setDeviceMetricsOverride',{width:1200,height:840,deviceScaleFactor:1,mobile:false});
 await request('Page.navigate',{url:origin+'/qa/reference-rig.html?measure'});
 const until=performance.now()+90000;let ready=false;
 while(performance.now()<until){const s=await js('({ready:document.body?.dataset.ready,error:document.querySelector("#status")?.hasAttribute("data-error"),message:document.querySelector("#status")?.textContent})');if(s?.error)throw Error(s.message);if(s?.ready==='true'){ready=true;break;}await sleep(200);}
 check(ready,'real complete GLB models loaded');
 const read=()=>js("JSON.parse(document.body.dataset.result||'null')");
 const stable=async(version,total)=>{
  const end=performance.now()+45000;
  while(performance.now()<end){
   await sleep(150);
   const r=await read();
   if(r?.version===version && r.total===total && !r.pending){
    check(r.calls>0&&r.triangles>84000&&r.weights.length===2&&r.weights.every(w=>w.length===30&&w.every(v=>Number.isFinite(v)&&v>=0&&v<=1)),'complete live '+version+' '+total);
    cases.push(r);return r;
   }
  }
  throw Error('settlement failed '+version+' '+total);
 };
 const click=id=>js('document.getElementById('+JSON.stringify(id)+').click()');
 const input=(id,v,event='input')=>js('(()=>{const e=document.getElementById('+JSON.stringify(id)+');e.value='+JSON.stringify(v)+';e.dispatchEvent(new Event('+JSON.stringify(event)+',{bubbles:true}))})()');
 async function shot(name){
  await sleep(250);
  const s=await request('Page.captureScreenshot',{format:'png'}),b=Buffer.from(s.data,'base64');
  check(b.length>30000,'screenshot '+name);
  fs.writeFileSync(path.join(artifacts,name+'.png'),b,{flag:'wx'});
  screenshots.push({name,sha256:createHash('sha256').update(b).digest('hex')});
 }
 const lightSamples=[];
 // Read the same upper-chest crop at the fixed 1200x840 viewport. Display values only.
 const sampleChest=()=>js(`(async()=>{
   await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
   const canvas=document.querySelector('#viewport canvas'), region=document.createElement('canvas');
   region.width=380;region.height=150;
   const ctx=region.getContext('2d');
   ctx.drawImage(canvas,canvas.width*.32,canvas.height*.31,canvas.width*.44,canvas.height*.179,0,0,380,150);
   const pixels=ctx.getImageData(0,0,380,150).data;
   let bright=0,peak=0;
   for(let i=0;i<pixels.length;i+=4){
     const y=.2126*pixels[i]+.7152*pixels[i+1]+.0722*pixels[i+2];
     if(y>=220)bright++;
     peak=Math.max(peak,y);
   }
   const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',pixels)),b=>b.toString(16).padStart(2,'0')).join('');
   return {bright,peak,digest};
 })()`);
 const base=await stable('v31',0);
 check(await js('document.querySelector("#reference").naturalWidth===1536'),'local reference loaded');
 check(await js('document.querySelectorAll("#zones input").length===15'),'15 controls');
 const grow=v=>js('document.querySelector("[data-grow=\\"'+v+'\\"]").click()');
 for(let level=0;level<=12;level++){
  if(level%3===0)await grow(level);
  else await input('all',level);
  const r=await stable('v31',level*15),t=level/12;
  for(const w of r.weights)check(w.filter(x=>x===t).length>=15&&w.filter(x=>x===.35*t+.65*t*t).length>=15,'volume and relief');
  await shot('growth-'+level);
  if(level%6===0)await click('abdomen');
  await input('cover',100);
  const soft=await stable('v31',level*15);
  assert.equal(soft.cover,100);
  const changed=soft.weights.flat().filter((v,i)=>v!==r.weights.flat()[i]);
  assert.equal(changed.length,level===0?0:3);
  assert.ok(changed.every(x=>Math.abs(x-.7*(.35*t+.65*t*t))<1e-8));
  if(level%6===0)await shot('soft-'+level);
  await input('cover',0);
  const resetCover=await stable('v31',level*15);
  assert.deepEqual(resetCover.weights,r.weights);
  check(resetCover.cover===0,'reversible relief at fixed volume '+level);
  assert.equal(r.light,'studio');
  const close=level%6===0;
  if(close)await click('thorax');
  const studio=close?await sampleChest():null;
  await input('lighting','avatar','change');
  const lit=await stable('v31',level*15);
  assert.equal(lit.light,'avatar');
  assert.deepEqual(lit.weights,r.weights);
  assert.deepEqual(lit.head,r.head);
  const avatar=close?await sampleChest():null;
  if(close)await shot('avatar-thorax-'+level);
  await input('lighting','studio','change');
  const restored=await stable('v31',level*15);
  assert.equal(restored.light,'studio');
  assert.deepEqual(restored.weights,r.weights);
  if(close){
   assert.notEqual(studio.digest,avatar.digest);
   assert.deepEqual(await sampleChest(),studio);
   lightSamples.push({level,studio,avatar});
  }
  check(lit.triangles===restored.triangles,'same geometry under both lights '+level);
  if(level%6===0){
   for(const id of ['thorax','abdomen','dorsal','flank']){await click(id);await shot(id+'-'+level);}
   await click('body');
  }
 }
 for(const id of ['hand','knees','skin','eyes','hairline','portrait','temple','lips','jaw']){await click(id);await shot(id);}
 await click('body');
 await click('compare');
 for(const level of [0,12]){
  await input('all',level);await stable('v31',level*15);
  for(const id of ['front','side','back']){
   await click(id);await shot('compare-'+level+'-'+id);
   check(await js('document.querySelector("#target b").textContent.includes("· '+level*15+' / 180")'),'reference '+level+' '+id);
  }
 }
 await click('front');await click('compare');
 await grow(0);await stable('v31',0);
 for(const id of await js('Array.from(document.querySelectorAll("#zones input"),e=>e.id)')){
  await input(id,8);
  const r=await stable('v31',8);
  check(r.weights.every(w=>w.filter(x=>x!==0).length===2),'isolated '+id);
  await input(id,0);
 }
 await stable('v31',0);await click('face');
 for(const [id,v] of [['yaw',-20],['pitch',15],['roll',-10]]){
  await input(id,v);const r=await stable('v31',0);
  check(JSON.stringify(base.head)!==JSON.stringify(r.head)&&r.values.includes(v),'head '+id);
  await click('reset');await stable('v31',0);
 }
 await click('move');await sleep(300);const start=await read();await sleep(350);const stop=await read();
 check(start.moving&&stop.moving&&JSON.stringify(start.head)!==JSON.stringify(stop.head),'actual head motion');
 await click('reset');const neutral=await stable('v31',0);assert.deepEqual(neutral.head,base.head);
 for(const variant of ['v5','v6','v7','v8','v9','v11','v12','v13','v14','v15','v16','v17','v18','v19','v20','v21','v28','v29','v30','v31']){
  await input('version',variant,'change');await stable(variant,0);
  if(variant==='v30'){
   await click('reset');await click('front');await click('thorax');
   for(const level of [0,6,12]){
    await input('all',level);await stable(variant,level*15);await shot('v30-thorax-'+level);
   }
   await input('all',0);await stable(variant,0);await click('face');
  }
  if (['v18','v19'].includes(variant)) {
   await click('reset');await stable(variant,0);await click('front');await click('face');await shot(variant+'-neutral');
  }
  await input('pitch',15);await stable(variant,0);await shot(variant+'-pitch');
 }
 await click('reset');await click('body');await click('side');await shot('side');await click('back');await shot('back');
 check(await js('localStorage.length===0&&sessionStorage.length===0'),'no saves');
 // Thigh-only edits need not affect a face close-up.
 // At level zero all relief weights vanish. These two frames must match exactly.
 const hashFor=name=>screenshots.find(s=>s.name===name).sha256;
 check(hashFor('soft-0')===hashFor('abdomen-0'),'zero relief is invariant');
 for(const level of [6,12]){
  check(hashFor('soft-'+level)!==hashFor('abdomen-'+level),'visible relief change '+level);
 }
 const distinct=screenshots.filter(s=>s.name!=='soft-0' &&
   (!s.name.endsWith('-pitch')||['v5-pitch','v6-pitch'].includes(s.name)));
 check(new Set(distinct.map(s=>s.sha256)).size===distinct.length,'distinct growth, face repair and camera views');
 const measurements=JSON.parse(fs.readFileSync(path.join(root,'.bodyforge-qa/reference-canon/bf-v31-c71d/candidate/anchors.json'),'utf8'));
 assert.equal(measurements.base.length,112);
 const errors=[];
 for(const {level,angles,positions} of measurements.rows){
  await input('all',level);
  for(const [i,id] of ['yaw','pitch','roll'].entries())await input(id,angles[i]);
  const settled=await stable('v31',level*15);
  assert.deepEqual(settled.values,angles);
  assert.equal(positions.length,measurements.base.length);
  const samples=[];
  for(let offset=0;offset<positions.length;offset+=32){
   const points=measurements.base.slice(offset,offset+32);
   const values=await js('window.sampleRig('+JSON.stringify(points)+')');
   assert.equal(values.length,points.length);
   samples.push(...values);
  }
  const error=Math.max(...samples.map((p,i)=>Math.hypot(...p.map((v,j)=>v-positions[i][j]))));
  errors.push(error);
  check(error<.00005,'Blender/Three.js deviation '+error);
 }
 assert.equal(errors.length,13);
 await click('front');await click('compare');
 await request('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
 await sleep(400);await shot('mobile');
 check(await js('document.documentElement.scrollWidth <= 390 && document.querySelector("canvas").clientWidth > 130 && document.querySelector("#target img").naturalWidth === 1536'),'narrow viewport comparison');
 const receipt={checks,lightSamples,cases,screenshots,errors,visualAccepted:false};
 const file=path.join(artifacts,'receipt.json');
 fs.writeFileSync(file,JSON.stringify(receipt,null,2),{flag:'wx'});
 assert.deepEqual(JSON.parse(fs.readFileSync(file,'utf8')),receipt);
 console.log('RIG_STUDIO_PASS',file,checks);
}finally{
 socket?.close();try{if(target&&browser)await closeOwnedPage(browser,target);}
 finally{try{if(chrome)await cleanupOwnedChrome(profile,prefix,chrome,browser);else fs.rmdirSync(profile);}
 finally{await server?.close();}}
}
