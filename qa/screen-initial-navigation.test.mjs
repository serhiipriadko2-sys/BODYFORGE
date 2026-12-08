import test from 'node:test';
import assert from 'node:assert/strict';
import { navigateInitialScreen } from './screen-initial-navigation.mjs';

const transport=(kind='timeout',method='Page.navigate')=>Object.assign(Error('synthetic CDP failure'),{screenCdp:{kind,method}});

test('lost initial navigation acknowledgement is resolved by strict fresh document proof, without sending it again',async()=>{
  let sends=0,probes=0;
  const result=await navigateInitialScreen(async()=>{sends++;throw transport()},async()=>{probes++;return true});
  assert.equal(result,'read-back');
  assert.equal(sends,1);assert.equal(probes,1);
});
test('acknowledged initial navigation also needs a fresh document proof',async()=>{
  let probes=0;
  assert.equal(await navigateInitialScreen(async()=>({frameId:'owned'}),async()=>{probes++;return true}),'acknowledged');
  assert.equal(probes,1);
});
test('a lost acknowledgement does not authorize stale, wrong, or unavailable document state',async()=>{
  for(const stale of [false,null,undefined,1,'true',{}]){
    const error=transport();let sends=0;
    await assert.rejects(navigateInitialScreen(async()=>{sends++;throw error},async()=>stale),e=>e===error);
    assert.equal(sends,1);
  }
  const error=transport();
  await assert.rejects(navigateInitialScreen(async()=>{throw error},async()=>{throw Error('freshness probe failed')}),e=>e===error);
});
test('explicit navigation failures and unrelated transport errors are never interpreted as an acknowledgement loss',async()=>{
  let probes=0;
  const proof=async()=>{probes++;return true};
  for(const error of [transport('protocol'),transport('send'),transport('timeout','Runtime.evaluate'),Error('CDP timeout: Page.navigate')]){
    await assert.rejects(navigateInitialScreen(async()=>{throw error},proof),e=>e===error);
  }
  for(const response of [null,undefined,{}, {errorText:'net::ERR_ABORTED'}, {frameId:'owned',isDownload:true}]){
    await assert.rejects(navigateInitialScreen(async()=>response,proof),/Initial screen navigation failed/);
  }
  assert.equal(probes,0);
});
test('false proof never confirms an acknowledged navigation',async()=>{
  for(const value of [false,1,'true',null]){
    await assert.rejects(navigateInitialScreen(async()=>({frameId:'owned'}),async()=>value),/freshness unconfirmed/);
  }
});
