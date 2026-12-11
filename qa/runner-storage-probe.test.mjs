import test from 'node:test';
import assert from 'node:assert/strict';
import {validateSample,summarize} from './runner-storage-probe.mjs';
const sample={status:'ready',stage:'done',startup:{outcome:'ready',stage:'endpoint',elapsedMs:450,identityMs:300,polls:4,probes:1,endpointMs:100,maxProbeMs:100,maxPollLagMs:10},inventoryBeforeMs:48,inventoryAfterMs:78,openMs:100,transactionMs:30,verified:true,cleanup:true};
test('diagnostic accepts only verified and in-budget successes',()=>{
  assert.equal(validateSample(sample),sample);
  assert.throws(()=>validateSample({...sample,cleanup:false}));
  assert.throws(()=>validateSample({...sample,startup:null}));
  assert.throws(()=>validateSample({...sample,startup:{...sample.startup,probes:0}}));
  assert.throws(()=>validateSample({...sample,unexpected:'private'}));
  assert.throws(()=>validateSample({...sample,startup:{...sample.startup,unexpected:'private'}}));
  assert.throws(()=>validateSample({...sample,verified:false}));
  assert.throws(()=>validateSample({...sample,openMs:5001}));
  assert.equal(validateSample({...sample,status:'over-budget',openMs:5001}).status,'over-budget');
  assert.throws(()=>validateSample({...sample,transactionMs:null}));
});
test('comparison must be complete and balanced; failures never produce pass',()=>{
  const rows=['default','alternate','alternate','default'].map(label=>({...sample,label}));
  assert.deepEqual(summarize(rows),{samples:4,pass:true,cleanup:true});
  assert.throws(()=>summarize(rows.slice(0,3)));
  assert.throws(()=>summarize([...rows].reverse().map((r,i)=>({...r,label:i===1?'default':r.label}))));
  rows[1]={...rows[1],status:'over-budget',openMs:6000};
  assert.equal(summarize(rows).pass,false);
  rows[1]={...rows[1],status:'failed',cleanup:false};
  assert.deepEqual(summarize(rows),{samples:4,pass:false,cleanup:false});
});

test('counterbalanced alternate-first sequence is valid on a fresh runner',()=>{
  const rows=['alternate','default','default','alternate'].map(label=>({...sample,label}));
  assert.deepEqual(summarize(rows,'alternate'),{samples:4,pass:true,cleanup:true});
  assert.throws(()=>summarize(rows));
  assert.throws(()=>summarize(rows,'invalid'));
});
test('retains the two bounded native inventory measurements',()=>{
  const measured={...sample,inventoryBeforeMs:48,inventoryAfterMs:78};
  assert.equal(validateSample(measured),measured);
  assert.throws(()=>validateSample({...measured,inventoryAfterMs:4000}));
  assert.equal(validateSample({...measured,status:'over-budget',inventoryAfterMs:4000}).status,'over-budget');
  assert.equal(validateSample({...measured,inventoryBeforeMs:3999,inventoryAfterMs:3999}).status,'ready');
  assert.throws(()=>validateSample({...measured,inventoryBeforeMs:4000}));
  assert.throws(()=>validateSample({...measured,inventoryBeforeMs:null}));
  assert.throws(()=>validateSample({...measured,inventoryAfterMs:NaN}));
  assert.throws(()=>validateSample({...measured,inventoryAfterMs:-1}));
  assert.throws(()=>validateSample({...measured,inventoryNames:[]}));
  const rows=['default','alternate','alternate','default'].map(label=>({...measured,label}));
  rows[0]={...rows[0],status:'over-budget',inventoryBeforeMs:4000};
  assert.equal(summarize(rows).pass,false);
});
