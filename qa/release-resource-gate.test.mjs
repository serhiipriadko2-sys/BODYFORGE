import test from 'node:test';
import * as resource from './release-resource-gate.mjs';
import assert from 'node:assert/strict';
import {RESOURCE_MINIMUM_MIB,assessReleaseMemory,parseReleaseMemory,readReleaseMemory} from './release-resource-gate.mjs';

const valid={physicalMiB:2048,virtualMiB:4096,totalPhysicalMiB:8192,totalVirtualMiB:16384};
test('exact minimum passes and policy is immutable',()=>{
  assert.deepEqual(RESOURCE_MINIMUM_MIB,{physicalMiB:2048,virtualMiB:4096});
  assert.equal(Object.isFrozen(RESOURCE_MINIMUM_MIB),true);
  assert.deepEqual(assessReleaseMemory(valid),{status:'pass',...valid});
});
test('physical and virtual thresholds independently fail closed',()=>{
  for(const sample of [{...valid,physicalMiB:2047},{...valid,virtualMiB:4095},{...valid,physicalMiB:0}]){
    assert.deepEqual(assessReleaseMemory(sample),{status:'blocked',reason:'insufficient-memory',...sample});
  }
});
test('missing, negative, fractional, excessive or nonnumeric readings cannot pass',()=>{
  for(const sample of [null,[],{}, {...valid,physicalMiB:null},{...valid,virtualMiB:Infinity},
    {...valid,physicalMiB:-1},{...valid,physicalMiB:2047.9},{...valid,physicalMiB:'2048'},
    {...valid,totalPhysicalMiB:0},{...valid,physicalMiB:8193},{...valid,virtualMiB:16385},
    {...valid,totalVirtualMiB:Number.MAX_SAFE_INTEGER+1},{...valid,unexpected:1}])
    assert.deepEqual(assessReleaseMemory(sample),{status:'blocked',reason:'invalid-memory-sample'});
});
test('parser accepts a complete measured sample, never malformed output or unknown fields',()=>{
  assert.deepEqual(parseReleaseMemory(JSON.stringify(valid)+'\r\n'),{status:'pass',...valid});
  for(const raw of [null,'','{}','WARNING: '+JSON.stringify(valid),'x'.repeat(2049),JSON.stringify({...valid,untrusted:'canary'})])
    assert.deepEqual(parseReleaseMemory(raw),{status:'blocked',reason:'invalid-memory-sample'});
});
test('read-only host probe produces a typed result without exposing machine paths or raw output',()=>{
  const result=readReleaseMemory();
  assert.ok(['pass','blocked'].includes(result.status));
  if(result.status==='pass')assert.equal(assessReleaseMemory(Object.fromEntries(Object.entries(result).filter(([k])=>k!=='status'))).status,'pass');
  else assert.ok(['unsupported-release-platform','memory-probe-unavailable','invalid-memory-sample','insufficient-memory'].includes(result.reason));
});

test('a transient transport failure requires a new complete measurement before passing',()=>{
  let attempts=0;
  const result=resource.readMeasuredReleaseMemory(()=>{
    if(++attempts===1)throw Error('private transport canary');
    return JSON.stringify(valid);
  });
  assert.equal(attempts,2);
  assert.deepEqual(result,{status:'pass',...valid});
});

test('persistent transport failures stop at the bounded probe limit without raw exception text',()=>{
  let attempts=0;
  const result=resource.readMeasuredReleaseMemory(()=>{attempts++;throw Error('private transport canary');});
  assert.equal(attempts,2);
  assert.deepEqual(result,{status:'blocked',reason:'memory-probe-unavailable'});
});

test('a measured low or invalid sample is final and never retried to obtain a pass',()=>{
  for(const [sample,reason] of [[JSON.stringify({...valid,physicalMiB:2047}),'insufficient-memory'],['{}','invalid-memory-sample']]){
    let attempts=0;
    const result=resource.readMeasuredReleaseMemory(()=>++attempts===1?sample:JSON.stringify(valid));
    assert.equal(attempts,1);
    assert.equal(result.status,'blocked');
    assert.equal(result.reason,reason);
  }
  let attempts=0;
  const low=resource.readMeasuredReleaseMemory(()=>{
    if(++attempts===1)throw Error('transient');
    return JSON.stringify({...valid,virtualMiB:4095});
  });
  assert.equal(attempts,2);
  assert.equal(low.reason,'insufficient-memory');
});

test('a valid first measurement is used immediately and never cached across calls',()=>{
  let attempts=0;
  const probe=()=>JSON.stringify(++attempts===1?valid:{...valid,virtualMiB:4095});
  assert.equal(resource.readMeasuredReleaseMemory(probe).status,'pass');
  assert.equal(attempts,1);
  assert.equal(resource.readMeasuredReleaseMemory(probe).reason,'insufficient-memory');
  assert.equal(attempts,2);
});
