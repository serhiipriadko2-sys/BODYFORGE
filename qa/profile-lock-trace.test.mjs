import test from 'node:test';
import assert from 'node:assert/strict';
import {installProfileLockTrace} from './profile-lock-trace.mjs';
import * as traceModule from './profile-lock-trace.mjs';
import {installMobileLockTrace,summarizeMobileLockTrace} from './mobile-lock-trace.mjs';

const key='bodyforge:pilot:v1:write';
function fixture(){
  let time=0;
  const queue=[];
  const locks={request(...args){
    let grant,reject;
    const promise=new Promise((res,rej)=>{grant=value=>{try{res(args.at(-1)(value))}catch(e){rej(e)}};reject=rej;});
    queue.push({args,grant,reject,promise});
    return promise;
  }};
  const original=locks.request;
  const trace=installProfileLockTrace({navigator:{locks},performance:{now:()=>time},location:{origin:'http://127.0.0.1:1234'}});
  return {locks,original,trace,queue,advance:ms=>{time+=ms}};
}

test('retains the original promise, callback result, and pending/granted lifecycle',async()=>{
  const f=fixture();
  let release;
  const held=new Promise(res=>{release=res});
  const first=f.locks.request(key,()=>held);
  assert.equal(first,f.queue[0].promise);
  f.queue[0].grant({});
  const controller=new AbortController();
  const second=f.locks.request(key,{signal:controller.signal},()=>42);
  f.advance(10000);
  assert.deepEqual(f.trace.snapshot().live.map(({kind,phase,elapsedMs})=>({kind,phase,elapsedMs})),[
    {kind:'direct',phase:'granted',elapsedMs:10000},{kind:'queued',phase:'requested',elapsedMs:10000}
  ]);
  controller.abort();
  f.queue[1].reject(new Error('private data'));
  await assert.rejects(second);
  release(7);
  assert.equal(await first,7);
  const state=f.trace.snapshot();
  assert.equal(state.live.length,0);
  assert.deepEqual(state.events.map(e=>e.phase),['requested','granted','requested','aborted','fulfilled']);
  assert.equal(JSON.stringify(state).includes('private data'),false);
  assert.equal(f.trace.restore(),true);
  assert.equal(f.locks.request,f.original);
});

test('ignores unrelated locks; records unavailable probe without treating it as a grant',async()=>{
  const f=fixture();
  const other=f.locks.request('other',()=>1);
  f.queue[0].grant({});
  assert.equal(await other,1);
  const probe=f.locks.request(key,{ifAvailable:true},lock=>lock===null?'busy':'bad');
  f.queue[1].grant(null);
  assert.equal(await probe,'busy');
  assert.deepEqual(f.trace.snapshot().events.map(e=>e.phase),['requested','unavailable','fulfilled']);
  assert.equal(f.trace.restore(),true);
});

test('bounded rolling observations; never overwrites a foreign replacement',async()=>{
  const f=fixture();
  for(let i=0;i<30;i++){
    const p=f.locks.request(key,()=>i);
    f.queue[i].grant({});
    assert.equal(await p,i);
  }
  assert.equal(f.trace.snapshot().events.length,64);
  assert.equal(f.trace.snapshot().dropped,26);
  const external=()=>0;
  f.locks.request=external;
  assert.equal(f.trace.restore(),false);
  assert.equal(f.locks.request,external);
});

test('bounded active request tracking marks incomplete evidence',()=>{
  const f=fixture();
  for(let i=0;i<65;i++)f.locks.request(key,()=>i);
  assert.equal(f.trace.snapshot().live.length,64);
  assert.equal(f.trace.snapshot().liveOverflow,true);
  assert.equal(f.trace.restore(),true);
});

test('document-wide profile lock diagnostics require explicit opt-in',()=>{
  assert.equal(typeof traceModule.profileLockTraceRequested,'function');
  for(const env of [{},{BODYFORGE_QA_PROFILE_LOCK_TRACE:'0'},{BODYFORGE_QA_PROFILE_LOCK_TRACE:'true'},{BODYFORGE_QA_PROFILE_LOCK_TRACE:' 1 '}])
    assert.equal(traceModule.profileLockTraceRequested(env),false);
  assert.equal(traceModule.profileLockTraceRequested({BODYFORGE_QA_PROFILE_LOCK_TRACE:'1'}),true);
});
test('a failed or invalid observation clock cannot prevent native lock admission',async()=>{
  for(const now of [()=>{throw Error('private-clock-error')},()=>NaN,()=>Infinity]){
    const native=Promise.resolve(42);let calls=0;
    const locks={request(){calls++;return native}};
    const t=installProfileLockTrace({navigator:{locks},performance:{now}});
    try{const p=locks.request(key,()=>42);assert.equal(p,native);assert.equal(await p,42);
      assert.equal(calls,1);assert.deepEqual(t.snapshot().events,[]);
      assert.ok(!JSON.stringify(t.snapshot()).includes('private-clock-error'));
    }finally{assert.equal(t.restore(),true)}
  }
});
test('restoring an installed observer is idempotent and never replaces an unrelated wrapper',()=>{
  const f=fixture();assert.equal(f.trace.restore(),true);assert.equal(f.trace.restore(),true);
  const g=fixture(),foreign=()=>0;g.locks.request=foreign;
  assert.equal(g.trace.restore(),false);assert.equal(g.trace.restore(),false);assert.equal(g.locks.request,foreign);
});

test('document and per-action observers compose without changing native authority and restore in reverse order',async()=>{
  const f=fixture(),outer=f.locks.request;let time=0,calls=0;
  const inner=installMobileLockTrace({navigator:{locks:f.locks},performance:{now:()=>time,timeOrigin:1000}});
  const controller=new AbortController(),value={private:'canary'};
  const p=f.locks.request(key,{mode:'exclusive',signal:controller.signal},()=>{calls++;return value});
  assert.equal(p,f.queue[0].promise);assert.equal(calls,0);
  time=7;f.advance(7);f.queue[0].grant({});assert.equal(await p,value);assert.equal(calls,1);
  assert.deepEqual(summarizeMobileLockTrace(inner.snapshot()),{lock:'granted',lockWaitMs:7});
  assert.deepEqual(f.trace.snapshot().events.map(e=>e.phase),['requested','granted','fulfilled']);
  assert.ok(!JSON.stringify(f.trace.snapshot()).includes('canary'));
  assert.equal(inner.restore(),true);assert.equal(f.locks.request,outer);
  assert.equal(f.trace.restore(),true);assert.equal(f.locks.request,f.original);
});
test('restoring the outer observer before the inner one fails without overwriting it',()=>{
  const f=fixture();const inner=installMobileLockTrace({navigator:{locks:f.locks},performance:{now:()=>0}});
  const current=f.locks.request;assert.equal(f.trace.restore(),false);assert.equal(f.locks.request,current);
  assert.equal(inner.restore(),true);assert.notEqual(f.locks.request,f.original);
  assert.equal(f.trace.restore(),false);
});
