import test from 'node:test';
import assert from 'node:assert/strict';
import {validateSample,summarize} from './runner-storage-probe.mjs';
const sample={status:'ready',stage:'done',startup:{outcome:'ready',stage:'endpoint',elapsedMs:450,identityMs:300,polls:4,probes:1,endpointMs:100,maxProbeMs:100,maxPollLagMs:10},inventoryMs:20,openMs:100,transactionMs:30,verified:true,cleanup:true};
test('diagnostic accepts only verified and in-budget successes',()=>{
  assert.equal(validateSample(sample),sample);
  assert.throws(()=>validateSample({...sample,cleanup:false}));
  assert.throws(()=>validateSample({...sample,startup:null}));
  assert.throws(()=>validateSample({...sample,startup:{...sample.startup,probes:0}}));
  assert.throws(()=>validateSample({...sample,unexpected:'private'}));
  assert.throws(()=>validateSample({...sample,startup:{...sample.startup,unexpected:'private'}}));
  assert.throws(()=>validateSample({...sample,verified:false}));
  assert.throws(()=>validateSample({...sample,transactionMs:null}));
  assert.throws(()=>validateSample({...sample,inventoryMs:null}));
});
test('application-style deadlines reject the exact boundary, not just later values',()=>{
  assert.equal(validateSample({...sample,inventoryMs:3999,openMs:4999,transactionMs:4999}).status,'ready');
  for(const [key,limit] of [['inventoryMs',4000],['openMs',5000],['transactionMs',5000]]){
    assert.throws(()=>validateSample({...sample,[key]:limit}));
    assert.equal(validateSample({...sample,status:'over-budget',[key]:limit}).status,'over-budget');
  }
  assert.throws(()=>validateSample({...sample,status:'over-budget'}));
  assert.throws(()=>validateSample({...sample,inventoryMs:1.5}));
});
test('both counterbalanced orders are exact; a mismatched order cannot pass',()=>{
  const a=['default','alternate','alternate','default'].map(label=>({...sample,label}));
  const b=['alternate','default','default','alternate'].map(label=>({...sample,label}));
  assert.deepEqual(summarize(a,'default-first'),{samples:4,pass:true,cleanup:true});
  assert.deepEqual(summarize(b,'alternate-first'),{samples:4,pass:true,cleanup:true});
  assert.throws(()=>summarize(a,'alternate-first'));
  assert.throws(()=>summarize(b,'default-first'));
  assert.throws(()=>summarize(a,'random'));
  assert.throws(()=>summarize(a.slice(0,3),'default-first'));
  a[1]={...a[1],status:'over-budget',inventoryMs:4000};
  assert.equal(summarize(a,'default-first').pass,false);
  a[1]={...a[1],status:'failed',cleanup:false};
  assert.deepEqual(summarize(a,'default-first'),{samples:4,pass:false,cleanup:false});
});
