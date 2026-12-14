// Exercise the real read-only readiness loop; fake only browser replies and time.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source=fs.readFileSync(new URL('./offline-worker-shell-e2e.mjs',import.meta.url),'utf8').replace(/\r\n/g,'\n');
const start=source.indexOf('async function until('),end=source.indexOf('\nasync function status(',start);
assert.ok(start>=0&&end>start,'actual readiness function available');
const body=source.slice(start,end);
const origin='http://127.0.0.1:49152';
function fixture({probe,onPause,page={location:{origin},document:{body:{dataset:{ready:'yes'}}}}}={}){
  let now=0;
  const calls=[],pauses=[],socket={};
  const control={calls,pauses,socket,page,advance:ms=>{now+=ms},setTime:value=>{now=value}};
  const js=async(expression,budget,target)=>{
    calls.push({expression,budget,target});
    if(probe)return probe(control,expression,budget,target);
    try{return await vm.runInNewContext(expression,page)}
    catch{throw Object.assign(Error('page evaluation failed'),{code:'BF_WORKER_PAGE_EVALUATION'})}
  };
  const pause=async ms=>{pauses.push(ms);now+=ms;await onPause?.(control)};
  const until=vm.runInNewContext('('+body+')',{performance:{now:()=>now},pause,js,ws:socket,origin});
  return {...control,run:(expression='document.body?.dataset.ready==="yes"',ms=30000)=>until(expression,'synthetic shell',ms,socket)};
}
function fault(code,method,protocolReason){return Object.assign(Error('original failure'),{code,method,protocolReason})}

for(const [name,error] of [
  ['unrelated evaluation protocol error',fault('QA_CDP_PROTOCOL','Runtime.evaluate',undefined)],
  ['navigation reason attached to another command',fault('QA_CDP_PROTOCOL','Page.enable','navigation-context')],
  ['page JavaScript failure',fault('BF_WORKER_PAGE_EVALUATION')],
  ['terminal transport timeout',fault('QA_CDP_TIMEOUT','Runtime.evaluate')],
]){
  test(name+' stops immediately without another observation',async()=>{
    const f=fixture({probe:c=>{if(c.calls.length===1)throw error;return true}});
    await assert.rejects(f.run(),e=>e===error);
    assert.equal(f.calls.length,1);
    assert.equal(f.pauses.length,0);
  });
}

test('exact Runtime.evaluate navigation interruption permits a new read-only observation',async()=>{
  const error=fault('QA_CDP_PROTOCOL','Runtime.evaluate','navigation-context');
  const f=fixture({probe:c=>{if(c.calls.length===1)throw error;return true}});
  await f.run();
  assert.equal(f.calls.length,2);
  assert.deepEqual(f.pauses,[150]);
  assert.ok(f.calls.every(c=>c.target===f.socket));
});

test('a ready-looking old document cannot satisfy the intended origin readiness',async()=>{
  const page={location:{origin:'null'},document:{body:{dataset:{ready:'yes'}}}};
  const f=fixture({page,onPause:()=>{page.location.origin=origin}});
  await f.run();
  assert.equal(f.calls.length,2);
  assert.equal(f.pauses.length,1);
});

test('blank document is not evaluated as an application page during navigation',async()=>{
  let wrongOriginReads=0;
  const page={location:{origin:'null'},navigator:{get serviceWorker(){
    if(page.location.origin!==origin){wrongOriginReads++;throw Error('No worker API on blank')}
    return {controller:{}};
  }}};
  const f=fixture({page,onPause:()=>{page.location.origin=origin}});
  await f.run('!!navigator.serviceWorker.controller');
  assert.equal(f.calls.length,2);
  assert.equal(wrongOriginReads,0);
});

test('reply arriving exactly at the deadline cannot approve readiness',async()=>{
  const f=fixture({probe:c=>{c.setTime(300);return true}});
  await assert.rejects(f.run(undefined,300),{code:'BF_WORKER_READINESS_TIMEOUT'});
  assert.equal(f.calls.length,1);
});

test('each command is bounded by the remaining overall deadline',async()=>{
  const f=fixture({probe:c=>{if(c.calls.length===1){c.advance(100);return false}return true}});
  await f.run(undefined,1000);
  assert.deepEqual(f.calls.map(c=>c.budget),[1000,750]);
});

test('exhausted readiness never extends its budget or sends a late command',async()=>{
  const f=fixture({probe:c=>{c.advance(190);return false}});
  await assert.rejects(f.run(undefined,200),{code:'BF_WORKER_READINESS_TIMEOUT'});
  assert.equal(f.calls.length,1);
  assert.deepEqual(f.pauses,[10]);
});
