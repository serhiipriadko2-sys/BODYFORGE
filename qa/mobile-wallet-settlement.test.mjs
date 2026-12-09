import test from 'node:test';
import assert from 'node:assert/strict';
import {waitForMobileWallet} from './mobile-wallet-settlement.mjs';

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
