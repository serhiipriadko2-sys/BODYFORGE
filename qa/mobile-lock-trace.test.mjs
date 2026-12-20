import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';
import {installMobileLockTrace,summarizeMobileLockTrace} from './mobile-lock-trace.mjs';
import {mobileWalletFailureMarker,parseMobileWalletFailure} from './mobile-wallet-evidence.mjs';
import {createRecoveryDiagnostics} from './release-gate-diagnostics.mjs';
const key='bodyforge:pilot:v1:write';
function fixture(){
  let now=0,request;
  const locks={request(...args){
    assert.equal(this,locks);
    let resolve,reject;
    const promise=new Promise((a,b)=>{resolve=a;reject=b});
    request={args,promise,resolve,reject,grant(value={name:key}){try{resolve(args.at(-1)(value))}catch(e){reject(e)}}};
    return promise;
  }};
  const original=locks.request;
  const deps={navigator:{locks},performance:{now:()=>now}};
  const trace=vm.runInNewContext('('+installMobileLockTrace.toString()+')(deps)',{deps});
  return {locks,original,trace,at:n=>{now=n},request:()=>request};
}
const observe=trace=>summarizeMobileLockTrace(trace.snapshot());
const options=signal=>({mode:'exclusive',signal});
test('native request promise, callback result, receiver and restoration are preserved',async()=>{
  const f=fixture(),ctrl=new AbortController(),value={private:'canary'};
  assert.deepEqual(observe(f.trace),{lock:'not-started'});
  const p=f.locks.request(key,options(ctrl.signal),lock=>{assert.equal(lock.name,key);return value});
  assert.equal(p,f.request().promise);assert.deepEqual(observe(f.trace),{lock:'pending'});
  f.at(7);f.request().grant();assert.equal(await p,value);
  assert.deepEqual(observe(f.trace),{lock:'granted',lockWaitMs:7});
  assert.ok(!JSON.stringify(f.trace.snapshot()).includes('canary'));
  assert.equal(f.trace.restore(),true);assert.equal(f.locks.request,f.original);
});
test('queue abort is distinguished from late grant and failure after grant',async()=>{
  const cases=[
    ['aborted-before-grant',10001,(f,c)=>{c.abort();f.request().reject(c.signal.reason)}],
    ['rejected-before-grant',20,f=>f.request().reject(Error('private error'))],
    ['grant-after-abort',10002,(f,c)=>{c.abort();f.request().grant()}],
    ['grant-budget-reached',10000,f=>f.request().grant()],
    ['granted',25,f=>f.request().grant()],
  ];
  for(const [lock,ms,finish] of cases){
    const f=fixture(),c=new AbortController(),err=Error('private callback failure');
    const p=f.locks.request(key,options(c.signal),()=>{throw err});
    f.at(ms);finish(f,c);await assert.rejects(p);
    assert.deepEqual(observe(f.trace),{lock,lockWaitMs:ms});f.trace.restore();
  }
});
test('ignore unrelated and ifAvailable probes; ambiguity is not attributed to one action',async()=>{
  const f=fixture(),c=new AbortController(),opts=options(c.signal);
  let p=f.locks.request('private-unrelated',opts,()=>1);f.request().grant();await p;
  p=f.locks.request(key,{mode:'exclusive',ifAvailable:true},()=>2);f.request().grant();await p;
  assert.deepEqual(observe(f.trace),{lock:'not-started'});
  const a=f.locks.request(key,opts,()=>1),first=f.request();
  const b=f.locks.request(key,opts,()=>2);f.request().grant();first.grant();await Promise.all([a,b]);
  assert.deepEqual(observe(f.trace),{lock:'multiple'});
  const foreign=()=>{};f.locks.request=foreign;assert.equal(f.trace.restore(),false);assert.equal(f.locks.request,foreign);
});
test('bounded lock evidence is retained in semantic failure receipts, never treated as success',()=>{
  const context={wallet:'before',view:'unavailable',issue:'timeout'};
  const boundary={revision:'not-started',lock:'aborted-before-grant',lockWaitMs:10001};
  const marker=mobileWalletFailureMarker('unreviewed-purchase','refusal-review-unconfirmed',context,boundary);
  const expected={stage:'unreviewed-purchase',status:'refusal-review-unconfirmed',...context,...boundary};
  assert.deepEqual(parseMobileWalletFailure(marker),expected);
  const d=createRecoveryDiagnostics({captureMobileWallet:true});
  const stream=d.stream('stderr');for(let i=0;i<marker.length;i+=7)stream.push(marker.slice(i,i+7));stream.push('\r\n');stream.end();assert.deepEqual(d.snapshot().mobileWalletFailure,expected);
  for(const invalid of [marker.replace('10001','120001'),marker.replace('aborted-before-grant','private-canary'),marker.replace(' lockWaitMs=10001',''),marker.replace('aborted-before-grant','multiple')]){
    assert.equal(parseMobileWalletFailure(invalid),null);
  }
  assert.deepEqual(summarizeMobileLockTrace({lock:'private-canary',lockWaitMs:5}),{lock:'unknown'});
  assert.equal(mobileWalletFailureMarker('unreviewed-purchase','settled',context,boundary),null);
});
test('the diagnostic budget is synchronized with the production queue budget',()=>{
  const source=fs.readFileSync(new URL('../src/lib/profileLock.ts',import.meta.url),'utf8');
  assert.match(source,/export const PROFILE_WRITE_WAIT_MS = 10000;/);
  assert.match(installMobileLockTrace.toString(),/elapsed>=10000/);
});

// Web Locks is a browser API. Node has `navigator` but no `locks`, so this
// native case is skipped there instead of failing; the browser QA runs cover it.
const nativeLocks = typeof globalThis.navigator?.locks?.request === 'function'
  ? {} : { skip: 'navigator.locks unavailable in this runtime' };
test('actual native queued request aborts without executing the protected callback',nativeLocks,async()=>{
  let enter,release,ran=false;
  const entered=new Promise(resolve=>{enter=resolve});
  const hold=new Promise(resolve=>{release=resolve});
  const holder=navigator.locks.request(key,async()=>{enter();await hold});
  await entered;
  const trace=installMobileLockTrace(),controller=new AbortController();
  try{
    const pending=navigator.locks.request(key,options(controller.signal),()=>{ran=true});
    assert.deepEqual(observe(trace),{lock:'pending'});
    controller.abort();
    await assert.rejects(pending,{name:'AbortError'});
    const result=observe(trace);
    assert.equal(result.lock,'aborted-before-grant');
    assert.ok(Number.isInteger(result.lockWaitMs));
    assert.equal(ran,false);
  }finally{trace.restore();release();await holder;}
  const trace2=installMobileLockTrace();
  try{
    assert.equal(await navigator.locks.request(key,options(new AbortController().signal),()=>42),42);
    assert.equal(observe(trace2).lock,'granted');
  }finally{trace2.restore();}
});
