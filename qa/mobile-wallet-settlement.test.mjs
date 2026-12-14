import test from 'node:test';
import assert from 'node:assert/strict';
import {waitForMobileWallet,verifyMobileWalletRefusal,collectMobileWalletTrace,runWithMobileWalletTraceCleanup} from './mobile-wallet-settlement.mjs';

const before={wallet:'before',view:'ready',issue:'none'};
const after={wallet:'after',view:'ready',issue:'none'};
const failure={wallet:'before',view:'unavailable',issue:'failed'};
function harness(observations,receipts=[]){
  let clock=0,reads=0,probes=0;
  const calls=[];
  const opts={timeoutMs:1000,intervalMs:150,now:()=>clock,sleep:async ms=>{clock+=ms}};
  const observe=async()=>{calls.push('observe');return observations[Math.min(reads++,observations.length-1)]};
  const probe=async()=>{calls.push('probe');const r=receipts[Math.min(probes++,receipts.length-1)];return r};
  return {opts,observe,probe,calls,counts:()=>({reads,probes}),advance:ms=>{clock+=ms}};
}
test('wallet predecessor never invokes exclusive receipt probe before visible ready postimage',async()=>{
  const h=harness([before,before,{...after,view:'checking'},after],['settled']);
  assert.deepEqual(await waitForMobileWallet(h.observe,h.probe,h.opts),{settled:true,status:'settled',context:after});
  assert.deepEqual(h.calls,['observe','observe','observe','observe','probe']);
});
test('failed unchanged wallet retains the bounded semantic failure without any lock probe',async()=>{
  const h=harness([failure]);
  assert.deepEqual(await waitForMobileWallet(h.observe,h.probe,h.opts),{settled:false,status:'wallet-mismatch',context:failure});
  assert.deepEqual(h.counts(),{reads:7,probes:0});
});
test('a ready postimage alone cannot pass without the actual receipt',async()=>{
  const h=harness([after],['receipt-mismatch']);
  const r=await waitForMobileWallet(h.observe,h.probe,h.opts);
  assert.equal(r.settled,false);assert.equal(r.status,'receipt-mismatch');assert.ok(h.counts().probes>0);
});
test('a receipt arriving at or beyond the deadline cannot authorize PASS',async()=>{
  const h=harness([after]);
  const r=await waitForMobileWallet(h.observe,async()=>{h.advance(1000);return 'settled'},h.opts);
  assert.deepEqual(r,{settled:false,status:'probe-unavailable',context:after});
});
test('read-only observation after deadline does not start receipt probe',async()=>{
  const h=harness([after]);
  const r=await waitForMobileWallet(async()=>{h.advance(1000);return after},h.probe,h.opts);
  assert.equal(r.settled,false);assert.equal(h.counts().probes,0);
});
test('probe transport exceptions remain transport exceptions, not synthetic receipt success',async()=>{
  const h=harness([after]),error=Error('transport');
  await assert.rejects(()=>waitForMobileWallet(h.observe,async()=>{throw error},h.opts),e=>e===error);
});

test('unreviewed purchase requires review, exact unchanged bytes and mismatching receipt in order',async()=>{
  const calls=[];
  await verifyMobileWalletRefusal({
    review:async()=>{calls.push('review')},
    wallet:async()=>{calls.push('wallet')},
    receipt:async()=>{calls.push('receipt')},
    report:async()=>{throw Error('unexpected report')},
  });
  assert.deepEqual(calls,['review','wallet','receipt']);
});
for(const [phase,status,index] of [
  ['review','refusal-review-unconfirmed',0],
  ['wallet','refusal-wallet-unconfirmed',1],
  ['receipt','refusal-receipt-unconfirmed',2],
]){
  test('unreviewed purchase stops at '+phase+' without replay or later probes',async()=>{
    const calls=[],failure=Error('synthetic '+phase);
    const callbacks=Object.fromEntries(['review','wallet','receipt'].map(name=>[name,async()=>{
      calls.push(name);if(name===phase)throw failure;
    }]));
    await assert.rejects(()=>verifyMobileWalletRefusal({...callbacks,report:async reason=>{
      calls.push(reason);throw Error('diagnostic transport failure');
    }}),error=>error===failure);
    assert.deepEqual(calls,[...['review','wallet','receipt'].slice(0,index+1),status]);
  });
}

test('wallet observer collection restores hooks even when snapshot or queue observation throws',async()=>{
  for(const phase of ['none','snapshot','queue','restore']){
    const events=[],fault=Error('synthetic '+phase);
    const scope={__bfMobileWalletTrace:{
      snapshot(){events.push('snapshot');if(phase==='snapshot')throw fault;return {revision:{events:[]}}},
      async queue(){events.push('queue');if(phase==='queue')throw fault;return {raw:[],interval:null}},
      restore(){events.push('restore');if(phase==='restore')throw fault;return true},
    }};
    const collect=Function('return ('+collectMobileWalletTrace.toString()+')')();
    if(phase==='none')assert.deepEqual(await collect(scope),{revision:{events:[]},queue:{raw:[],interval:null},restored:true});
    else await assert.rejects(collect(scope),error=>error===fault);
    assert.deepEqual(events,phase==='snapshot'?['snapshot','restore']:['snapshot','queue','restore']);
    assert.equal('__bfMobileWalletTrace' in scope,false);
  }
  assert.equal(await collectMobileWalletTrace({}),null);
  const scope={__bfMobileWalletTrace:{snapshot:()=>({}),queue:async()=>null,restore:()=>false}};
  assert.equal((await collectMobileWalletTrace(scope)).restored,false);
  assert.equal('__bfMobileWalletTrace' in scope,false);
});
test('observer restoration never replaces a primary semantic error with a transport error',async()=>{
  const primary=Error('semantic failure'),cleanup=Object.assign(Error('cleanup transport'),{code:'MOBILE_CDP_TIMEOUT'});
  for(const operationFails of [false,true]){
    for(const cleanupFails of [false,true]){
      const events=[];
      const run=()=>runWithMobileWalletTraceCleanup(async()=>{
        events.push('operation');if(operationFails)throw primary;return 7;
      },async()=>{events.push('cleanup');if(cleanupFails)throw cleanup;},
      ()=>{events.push('report');throw Error('report failed')});
      if(operationFails||cleanupFails)await assert.rejects(run(),error=>error===(operationFails?primary:cleanup));
      else assert.equal(await run(),7);
      assert.deepEqual(events,['operation','cleanup',...(cleanupFails?['report']:[])]);
    }
  }
});
