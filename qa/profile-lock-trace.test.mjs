import test from 'node:test';
import assert from 'node:assert/strict';
import {installProfileLockTrace} from './profile-lock-trace.mjs';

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
