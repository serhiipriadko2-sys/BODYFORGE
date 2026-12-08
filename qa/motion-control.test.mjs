import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {clickMotionControl} from './motion-control.mjs';

function fixture({disabled=false,connected=true,hidden=false,recovery=false,missing=false,ariaDisabled=false}={}){
  const state={disabled,connected,hidden,recovery,missing,ariaDisabled,time:0,clicks:0,calls:0};
  const button={
    tagName:'BUTTON',get disabled(){return state.disabled},
    get isConnected(){return state.connected},
    matches:s=>s===':disabled'&&state.disabled,
    getAttribute:s=>s==='aria-disabled'&&state.ariaDisabled?'true':null,
    getClientRects:()=>state.hidden?[]:[{}],
    click(){if(!state.disabled&&state.connected)state.clicks++},
  };
  const doc={visibilityState:'visible',querySelector:s=>s==='[data-storage-status]'?
    (state.recovery?{}:null):(state.missing?null:button)};
  const evaluate=async expression=>{state.calls++;return vm.runInNewContext(expression,{document:doc})};
  const options={timeoutMs:500,now:()=>state.time,delay:async ms=>{state.time+=ms}};
  const run=()=>clickMotionControl(evaluate,'#start',options);
  return {state,options,run,evaluate,doc,button};
}
test('enabled button is clicked once',async()=>{
  const {state,run}=fixture();await run();assert.equal(state.clicks,1);assert.equal(state.calls,1);
});
test('disabled button waits until enabled and dispatches exactly once',async()=>{
  const {state,run,options}=fixture({disabled:true});
  options.delay=async ms=>{assert.equal(state.clicks,0);state.time+=ms;if(state.time>=200)state.disabled=false};
  await run();assert.equal(state.clicks,1);assert.ok(state.calls>1);
});
test('permanently disabled button cannot produce a successful click',async()=>{
  const {state,run}=fixture({disabled:true});
  await assert.rejects(run,{code:'QA_MOTION_CONTROL_TIMEOUT'});assert.equal(state.clicks,0);assert.equal(state.time,500);
});
test('a replaced missing control is clicked only after it becomes connected',async()=>{
  const {state,run,options}=fixture({missing:true,connected:false});
  options.delay=async ms=>{state.time+=ms;state.missing=false;if(state.time>=200)state.connected=true};
  await run();assert.equal(state.clicks,1);assert.ok(state.calls>1);
});
test('storage recovery is a terminal block and does not dispatch',async()=>{
  const {state,run}=fixture({recovery:true});
  await assert.rejects(run,{code:'QA_MOTION_STORAGE_BLOCKED'});assert.equal(state.calls,1);assert.equal(state.clicks,0);
});
test('hidden or aria-disabled controls never count as a dispatched click',async()=>{
  for(const flags of [{hidden:true},{ariaDisabled:true}]){
    const {state,run}=fixture(flags);
    await assert.rejects(run,{code:'QA_MOTION_CONTROL_TIMEOUT'});assert.equal(state.clicks,0);
  }
});
test('ambiguous transport failure after dispatch is not replayed',async()=>{
  const {state,evaluate,options}=fixture();
  const error=Error('lost response');
  await assert.rejects(()=>clickMotionControl(async expr=>{await evaluate(expr);throw error},'#start',options),e=>e===error);
  assert.equal(state.clicks,1);assert.equal(state.calls,1);
});
test('unknown response fails closed instead of retrying',async()=>{
  let calls=0;
  const {options}=fixture();
  await assert.rejects(()=>clickMotionControl(async()=>{calls++;return 'unexpected'},'#start',options),{code:'QA_MOTION_CONTROL_PROTOCOL'});
  assert.equal(calls,1);
});
