// Diagnostic only: a fresh synthetic origin and one owned browser per sample.
// No changes to application budgets, release qualification, or retry policy.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import {spawn,spawnSync} from 'node:child_process';
import {performance} from 'node:perf_hooks';
import {pathToFileURL} from 'node:url';
import {waitForOwnedBrowser,newOwnedPage,cleanupOwnedChrome,waitForExpectedNavigation} from './owned-chrome.mjs';
import {connectPilotCdp} from './pilot-cdp.mjs';

const prefix='bf-runner-storage-';
const marker='BF_RUNNER_STORAGE_SAMPLE ';
const budget=5000,inventoryBudget=4000;
const orders=Object.freeze({
  'default-first':['default','alternate','alternate','default'],
  'alternate-first':['alternate','default','default','alternate'],
});
function sampleOrder(order){assert(Object.hasOwn(orders,order),'Unknown sample order');return orders[order];}
const stages=new Set(['server','launch','identity','target','connect','navigation','inventory','indexeddb','done']);
const statuses=new Set(['ready','over-budget','failed']);
// Floor preserves the strict monotonic boundary for integral millisecond budgets.
const elapsed=ms=>Math.max(0,Math.floor(ms));
const inBudget=({inventoryMs,openMs,transactionMs})=>inventoryMs<inventoryBudget&&openMs<budget&&transactionMs<budget;
const canonicalDir=p=>{
  assert(path.isAbsolute(p),'Absolute directory required');
  const resolved=fs.realpathSync.native(p);
  assert(fs.lstatSync(p).isDirectory()&&!fs.lstatSync(p).isSymbolicLink(),'Directory required');
  return resolved;
};
const drive=p=>path.parse(p).root.slice(0,2).toUpperCase();
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
// Independent first inventory observation on a fresh synthetic origin.
const inventoryExpression=`(async()=>{
  const started=performance.now();
  const rows=await indexedDB.databases();
  return {empty:Array.isArray(rows)&&rows.length===0,elapsedMs:performance.now()-started};
})()`;
const idbExpression=`new Promise(resolve=>{
  const started=performance.now();
  const req=indexedDB.open('bodyforge-runner-storage-probe',1);
  req.onblocked=()=>resolve({status:'blocked'});
  req.onerror=()=>resolve({status:'open-error'});
  req.onupgradeneeded=()=>req.result.createObjectStore('probe');
  req.onsuccess=()=>{
    const db=req.result,openMs=performance.now()-started,begin=performance.now();
    try{
      const tx=db.transaction('probe','readwrite',{durability:'strict'}),store=tx.objectStore('probe');
      let observed;
      store.put(37,'synthetic');
      const read=store.get('synthetic');
      read.onsuccess=()=>{observed=read.result};
      tx.oncomplete=()=>{db.close();resolve({status:'committed',openMs,transactionMs:performance.now()-begin,verified:observed===37})};
      tx.onabort=()=>{db.close();resolve({status:'transaction-abort'})};
    }catch{db.close();resolve({status:'transaction-error'})}
  };
})`;

export function validateSample(value){
  const validNumber=x=>Number.isSafeInteger(x)&&x>=0;
  const exactKeys=(object,keys)=>assert.deepEqual(Object.keys(object).sort(),[...keys].sort(),'Unexpected receipt fields');
  assert(value&&stages.has(value.stage)&&statuses.has(value.status),'Invalid sample');
  exactKeys(value,['status','stage','startup','inventoryMs','openMs','transactionMs','verified','cleanup',...(Object.hasOwn(value,'label')?['label']:[])]);
  if(Object.hasOwn(value,'label'))assert(['default','alternate'].includes(value.label),'Invalid sample label');
  assert(typeof value.cleanup==='boolean'&&typeof value.verified==='boolean','Invalid sample flags');
  assert(value.inventoryMs===null||validNumber(value.inventoryMs),'Invalid inventory duration');
  assert(value.openMs===null||validNumber(value.openMs),'Invalid open duration');
  assert(value.transactionMs===null||validNumber(value.transactionMs),'Invalid transaction duration');
  if(value.status!=='failed'){
    assert(value.stage==='done'&&value.verified&&value.cleanup&&value.startup?.outcome==='ready','Unverified sample');
    assert(validNumber(value.inventoryMs)&&validNumber(value.openMs)&&validNumber(value.transactionMs),'Missing timing');
    assert.equal(value.status,inBudget(value)?'ready':'over-budget','Budget mismatch');
  }
  if(value.startup!==null){
    const t=value.startup;
    assert(t&&['ready','timeout','failed'].includes(t.outcome)&&['file','endpoint','readback','deadline'].includes(t.stage),'Invalid startup observation');
    const keys=['elapsedMs','polls','probes','endpointMs','maxProbeMs','maxPollLagMs'];
    exactKeys(t,['outcome','stage','identityMs',...keys]);
    for(const k of keys)assert(validNumber(t[k]),'Invalid startup timing');
    assert(t.identityMs===-1||validNumber(t.identityMs),'Invalid identity timing');
    if(t.outcome==='ready')assert(t.stage==='endpoint'&&t.identityMs>=0&&t.identityMs<=t.elapsedMs&&t.probes>0&&t.polls>0,'Missing startup proof');
  }
  return value;
}
export function summarize(samples,order='default-first'){
  assert(Array.isArray(samples)&&samples.length===4,'Incomplete experiment');
  assert.deepEqual(samples.map(s=>s.label),sampleOrder(order),'Unbalanced sample order');
  for(const sample of samples)validateSample(sample);
  return {samples:samples.length,pass:samples.every(s=>s.status==='ready'&&s.cleanup),cleanup:samples.every(s=>s.cleanup)};
}

async function child(){
  let stage='server',server,profile,chrome,identity,socket,startup=null;
  let inventoryMs=null,openMs=null,transactionMs=null,verified=false,cleanup=false,status='failed';
  try{
    server=http.createServer((req,res)=>{
      if(req.method!=='GET'||req.url!=='/'){res.writeHead(404);res.end();return}
      res.writeHead(200,{'Content-Type':'text/html','Cache-Control':'no-store','Content-Security-Policy':"default-src 'none'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'"});
      res.end('<!doctype html><title>BODYFORGE synthetic storage</title>');
    });
    await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)});
    const origin='http://127.0.0.1:'+server.address().port+'/';
    stage='launch';
    profile=fs.mkdtempSync(path.join(canonicalDir(os.tmpdir()),prefix));
    const executable=process.env.CHROME_PATH||'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
    chrome=spawn(executable,[
      '--headless=new','--disable-background-networking','--disable-component-update','--no-first-run','--no-default-browser-check','--no-proxy-server',
      '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1','--remote-debugging-address=127.0.0.1',
      '--remote-debugging-port=0','--user-data-dir='+profile,'about:blank'
    ],{stdio:'ignore',windowsHide:true});
    stage='identity';
    identity=await waitForOwnedBrowser(profile,chrome,{observeStartup:t=>{startup=t}});
    stage='target';
    const target=await newOwnedPage(identity);
    stage='connect';
    socket=new WebSocket(target.webSocketDebuggerUrl);
    const cdp=await connectPilotCdp(socket);
    const evaluate=async(expression,timeoutMs)=>{
      const r=await cdp.request('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true},timeoutMs);
      assert(!r.exceptionDetails,'Synthetic evaluation failed');
      return r.result.value;
    };
    stage='navigation';
    await cdp.request('Page.enable');
    const nav=await cdp.request('Page.navigate',{url:origin});
    assert(!nav.errorText,'Navigation failed');
    await waitForExpectedNavigation(()=>evaluate('location.href==='+JSON.stringify(origin)+'&&document.readyState==="complete"',3000),'synthetic origin');
    stage='inventory';
    const inventory=await evaluate(inventoryExpression,25000);
    assert(inventory?.empty===true&&Number.isFinite(inventory.elapsedMs)&&inventory.elapsedMs>=0,'Fresh inventory proof absent');
    inventoryMs=elapsed(inventory.elapsedMs);
    stage='indexeddb';
    const r=await evaluate(idbExpression,25000);
    assert(r?.status==='committed'&&r.verified===true&&Number.isFinite(r.openMs)&&r.openMs>=0&&Number.isFinite(r.transactionMs)&&r.transactionMs>=0,'Storage proof absent');
    openMs=elapsed(r.openMs);transactionMs=elapsed(r.transactionMs);verified=true;stage='done';
    status=inBudget({inventoryMs,openMs,transactionMs})?'ready':'over-budget';
  }catch{status='failed'}
  finally{
    try{socket?.close()}catch{}
    if(chrome&&profile){
      try{
        const r=await cleanupOwnedChrome(profile,prefix,chrome,identity);
        cleanup=r.profileRemoved&&r.portClosed&&r.remaining===0;
      }catch{cleanup=false}
    }else cleanup=!profile;
    if(server){
      server.closeAllConnections();
      if(server.listening)await new Promise(r=>server.close(r));
    }
  }
  if(!cleanup)status='failed';
  const value=validateSample({status,stage,startup,inventoryMs,openMs,transactionMs,verified,cleanup});
  console.log(marker+JSON.stringify(value));
  process.exitCode=status==='ready'?0:1;
}

function childEnv(root){
  const env={...process.env};
  for(const k of Object.keys(env))if(/^(TEMP|TMP)$/i.test(k))delete env[k];
  env.TEMP=root;env.TMP=root;
  return env;
}
async function parent(mode,order='default-first'){
  assert(process.platform==='win32','Windows-only diagnostic');
  const sequence=sampleOrder(order);
  const original=canonicalDir(os.tmpdir());
  let candidate;
  if(mode==='--hosted'){
    assert(process.env.GITHUB_ACTIONS==='true'&&process.env.RUNNER_TEMP,'Hosted scope unavailable');
    candidate=canonicalDir(process.env.RUNNER_TEMP);
  }else{
    assert(mode==='--local','Unknown mode');
    const dir=path.resolve('.bodyforge-qa');
    if(!fs.existsSync(dir))fs.mkdirSync(dir);
    candidate=canonicalDir(dir);
    assert.equal(candidate,dir,'Noncanonical local QA root');
  }
  const alternate=fs.mkdtempSync(path.join(candidate,'bf-runner-storage-root-'));
  const rootIdentity=fs.statSync(alternate,{bigint:true});
  const distinctVolumes=fs.statSync(original,{bigint:true}).dev!==rootIdentity.dev;
  const roots={default:original,alternate};
  console.log('BF_RUNNER_STORAGE_SCOPE '+JSON.stringify({mode:mode.slice(2),order,defaultDrive:drive(original),alternateDrive:drive(alternate),distinctVolumes}));
  const samples=[];
  try{
    // Each job uses one fixed order. The workflow pairs both cold-start orders
    // across fresh runners so the volume is not always confounded with first use.
    for(const label of sequence){
      const r=spawnSync(process.execPath,[path.resolve(import.meta.filename),'--sample'],{
        env:childEnv(roots[label]),encoding:'utf8',maxBuffer:1024*1024,windowsHide:true
      });
      const lines=(r.stdout||'').split(/\r?\n/).filter(s=>s.startsWith(marker));
      assert(!r.error&&lines.length===1,'Sample receipt missing');
      const value=validateSample(JSON.parse(lines[0].slice(marker.length)));
      assert.equal(r.status,value.status==='ready'?0:1,'Sample exit mismatch');
      samples.push({...value,label});
      console.log(marker+JSON.stringify({...value,label}));
      if(!value.cleanup)throw Error('Cleanup unverified: stop independent samples');
      await sleep(250);
    }
    const result=summarize(samples,order);
    console.log('BF_RUNNER_STORAGE_SUMMARY '+JSON.stringify({...result,order,distinctVolumes,scope:'synthetic-diagnostic-only'}));
    process.exitCode=result.pass?0:1;
  }finally{
    // Remove only the directory this process created, never a caller's temp root.
    if(samples.length&&samples.every(s=>s.cleanup)&&fs.existsSync(alternate)){
      const now=fs.statSync(alternate,{bigint:true});
      if(!fs.lstatSync(alternate).isSymbolicLink()&&now.dev===rootIdentity.dev&&now.ino===rootIdentity.ino&&fs.readdirSync(alternate).length===0)fs.rmdirSync(alternate);
    }
  }
}
if(process.argv[1]&&pathToFileURL(path.resolve(process.argv[1])).href===import.meta.url){
  try{
    if(process.argv[2]==='--sample')await child();else await parent(process.argv[2],process.argv[3]);
  }catch{console.error('BF_RUNNER_STORAGE_HARNESS_FAIL');process.exitCode=2}
}
