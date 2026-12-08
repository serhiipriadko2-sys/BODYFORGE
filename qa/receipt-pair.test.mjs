import test from 'node:test';
import assert from 'node:assert/strict';
import {confirmCreatedReceipt} from './receipt-pair.mjs';
function scenario(states,{step=1,timeoutMs=30,intervalMs=5}={}){
  let time=0,calls=0;
  const seen=[];
  const probe=async()=>{time+=step;const state=states[Math.min(calls++,states.length-1)];seen.push(state);return state};
  const run=()=>confirmCreatedReceipt(probe,{timeoutMs,intervalMs,now:()=>time,sleep:async ms=>{time+=ms}});
  return {run,seen,calls:()=>calls,time:()=>time};
}
test('two independent exact observations are required',async()=>{
  const f=scenario(['settled','settled']);assert.equal(await f.run(),true);assert.equal(f.calls(),2);
});
test('a busy lock between confirmations is not a storage mismatch',async()=>{
  const f=scenario(['unsettled','write-busy','settled','write-busy','write-busy','settled'],{timeoutMs:100});
  assert.equal(await f.run(),true);assert.equal(f.calls(),6);
});
test('unsettled evidence after initial success fails without retry',async()=>{
  const f=scenario(['settled','write-busy','unsettled','settled']);assert.equal(await f.run(),false);assert.equal(f.calls(),3);
});
test('never succeed on a single receipt followed by sustained contention',async()=>{
  const f=scenario(['settled','write-busy']);await assert.rejects(f.run(),{code:'QA_READINESS_TIMEOUT'});assert.equal(f.time(),30);
});
test('first observation never settles',async()=>{
  const f=scenario(['unsettled']);await assert.rejects(f.run(),{code:'QA_READINESS_TIMEOUT'});assert.equal(f.time(),30);
});
test('second observation returning after the shared deadline cannot pass',async()=>{
  const f=scenario(['settled','settled'],{step:16});await assert.rejects(f.run(),{code:'QA_READINESS_TIMEOUT'});assert.equal(f.calls(),2);
});
test('unexpected probe values and transport errors are not accepted',async()=>{
  const f=scenario(['settled',true]);await assert.rejects(f.run(),/Invalid receipt observation/);
  const g=async()=>{throw Error('transport failed')};await assert.rejects(confirmCreatedReceipt(g),/transport failed/);
});
test('invalid budgets rejected before probing',async()=>{
  let called=false;await assert.rejects(confirmCreatedReceipt(async()=>{called=true},{timeoutMs:0}),TypeError);assert.equal(called,false);
});
