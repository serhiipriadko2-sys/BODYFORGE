import test from 'node:test';
import assert from 'node:assert/strict';
import {runInNewContext} from 'node:vm';
import {navigateInitialPulse} from './pulse-initial-navigation.mjs';

const target='http://127.0.0.1:5299/',entry='/assets/index-test.js';
const seed=JSON.stringify({xp:720,coins:210,workouts:[]});
const timeout=()=>Object.assign(Error('CDP timeout'),{code:'QA_CDP_TIMEOUT',screenCdp:{kind:'timeout',method:'Page.navigate'}});
function fixture({initial='about:blank',response={frameId:'owned'},error=null,overrides={},proofResult}={}){
  const calls=[];
  const state={location:{href:target},document:{readyState:'complete',visibilityState:'visible',
    scripts:[{getAttribute:()=>entry}],querySelector:()=>({dataset:{fighterCreated:'true'}})},
    localStorage:{getItem:key=>key==='bodyforge:pilot:v1'?seed:null},...overrides};
  const ports={
    target,entry,seed,
    cdp:async(method,params)=>{calls.push(method);if(method==='Page.navigate'){assert.deepEqual(params,{url:target});if(error)throw error;return response}return{}},
    js:async expression=>{calls.push('blank-proof');return runInNewContext(expression,{location:{href:initial}})},
    until:async expression=>{calls.push('fresh-proof');return proofResult===undefined?runInNewContext(expression,state):proofResult},
  };
  return {ports,calls};
}
test('acknowledged initial navigation still requires exact fresh synthetic document proof',async()=>{
  const {ports,calls}=fixture();
  assert.equal(await navigateInitialPulse(ports),'acknowledged');
  assert.deepEqual(calls,['Page.bringToFront','blank-proof','Page.navigate','fresh-proof']);
});
test('lost Page.navigate acknowledgement is accepted only with fresh read-back; no second navigation',async()=>{
  const {ports,calls}=fixture({error:timeout()});
  assert.equal(await navigateInitialPulse(ports),'read-back');
  assert.equal(calls.filter(x=>x==='Page.navigate').length,1);
  assert.equal(calls.filter(x=>x==='fresh-proof').length,1);
});
test('wrong document, script, visibility, readiness, created flag or exact seed never resolves a lost acknowledgement',async()=>{
  const document={readyState:'complete',visibilityState:'visible',scripts:[{getAttribute:()=>entry}],querySelector:()=>({dataset:{fighterCreated:'true'}})};
  for(const overrides of [
    {location:{href:'about:blank'}},
    {location:{href:target+'unexpected'}},
    {document:{...document,readyState:'loading'}},
    {document:{...document,visibilityState:'hidden'}},
    {document:{...document,scripts:[{getAttribute:()=>'/assets/wrong.js'}]}},
    {document:{...document,querySelector:()=>null}},
    {document:{...document,querySelector:()=>({dataset:{fighterCreated:'false'}})}},
    {localStorage:{getItem:()=>seed+' '}},
  ]){
    const error=timeout();const {ports,calls}=fixture({error,overrides});
    await assert.rejects(navigateInitialPulse(ports),e=>e===error);
    assert.equal(calls.filter(x=>x==='Page.navigate').length,1);
  }
});
test('a nonblank initial target fails before navigation',async()=>{
  const {ports,calls}=fixture({initial:target});
  await assert.rejects(navigateInitialPulse(ports),/blank/);
  assert.equal(calls.includes('Page.navigate'),false);
});
test('explicit protocol failures, unrelated timeouts, missing frame and download responses fail closed',async()=>{
  for(const error of [Error('CDP timeout'),Object.assign(timeout(),{screenCdp:{kind:'timeout',method:'Runtime.evaluate'}}),
    Object.assign(timeout(),{screenCdp:{kind:'protocol',method:'Page.navigate'}})]){
    const {ports,calls}=fixture({error});
    await assert.rejects(navigateInitialPulse(ports),e=>e===error);
    assert.equal(calls.includes('fresh-proof'),false);
  }
  for(const response of [{},{frameId:'owned',errorText:'net::ERR_ABORTED'},{frameId:'owned',isDownload:true},null]){
    const {ports,calls}=fixture({response});
    await assert.rejects(navigateInitialPulse(ports));
    assert.equal(calls.includes('fresh-proof'),false);
  }
});
test('acknowledged but stale or nonboolean evidence does not pass',async()=>{
  for(const proofResult of [false,null,1,'true']){
    const {ports}=fixture({proofResult});
    await assert.rejects(navigateInitialPulse(ports),/freshness/);
  }
});
