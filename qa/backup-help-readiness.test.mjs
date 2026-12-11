import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

// Execute the actual readiness, evaluation and CDP forwarding functions.
// Only the remote browser response and monotonic clock are controlled.
const source=fs.readFileSync(new URL('./backup-help-e2e.mjs',import.meta.url),'utf8').replace(/\r\n/g,'\n');
const start=source.indexOf('function cdp('),end=source.indexOf('\nconst shortcut=',start);
assert.ok(start>=0&&end>start);
const origin='http://127.0.0.1:49152';
function run(answers,timeoutMs=100,awaitPromise=false){
  let time=0,probes=0;const calls=[],pauses=[];
  const connection={async request(method,params,budget){
    const fixture=answers[calls.length]??{value:false};
    calls.push({method,budget,awaitPromise:params.awaitPromise});
    time+=fixture.delay??0;
    if(fixture.error)throw fixture.error;
    const value=await vm.runInNewContext(params.expression,{
      location:{origin:fixture.origin??origin},
      probe(){probes++;return fixture.value;},
    });
    return {result:{value}};
  }};
  const promise=vm.runInNewContext('(async()=>{'+source.slice(start,end)+';await until("probe()","fixture",{timeoutMs,awaitPromise})})()',{
    connection,origin,timeoutMs,awaitPromise,performance:{now:()=>time},Date:{now:()=>time},
    pause:async ms=>{pauses.push(ms);time+=ms},
  });
  return {promise,calls,pauses,observed:()=>({time,probes})};
}
test('a late successful readiness reply cannot pass at or beyond the deadline',async()=>{
  for(const delay of [100,101]){
    const r=run([{value:true,delay}]);
    await assert.rejects(r.promise,{code:'QA_READINESS_TIMEOUT'});
    assert.equal(r.calls.length,1);
  }
});
test('a stale document cannot satisfy or execute the application predicate',async()=>{
  const r=run([{origin:'null',value:true},{value:true}],500);
  await r.promise;
  assert.equal(r.calls.length,2);
  assert.equal(r.observed().probes,1);
});
test('read-only readiness commands are bounded by the remaining overall budget',async()=>{
  const r=run([{value:false,delay:4800},{value:true,delay:25}],5000,true);
  await r.promise;
  assert.deepEqual(r.calls,[{method:'Runtime.evaluate',budget:5000,awaitPromise:true},
    {method:'Runtime.evaluate',budget:50,awaitPromise:true}]);
  assert.deepEqual(r.pauses,[150]);
  assert.equal(r.observed().time,4975);
});
test('readiness accepts only explicit boolean true',async()=>{
  const r=run([{value:'stale'}]);
  await assert.rejects(r.promise,{code:'QA_READINESS_TIMEOUT'});
  assert.equal(r.observed().time,100);
});
test('the first transport error stops the observation without a retry',async()=>{
  const error=Object.assign(Error('fixture transport'),{code:'QA_CDP_TIMEOUT'});
  const r=run([{error},{value:true}],500);
  await assert.rejects(r.promise,e=>e===error);
  assert.equal(r.calls.length,1);
});
test('no probe is issued after the remaining budget expires',async()=>{
  const r=run([{value:false,delay:90}]);
  await assert.rejects(r.promise,{code:'QA_READINESS_TIMEOUT'});
  assert.deepEqual(r.pauses,[10]);
  assert.equal(r.calls.length,1);
});
