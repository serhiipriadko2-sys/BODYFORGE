import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {connectTowerCdp,TowerInfrastructureError} from './tower-cdp.mjs';
import {waitForExpectedNavigation} from './owned-chrome.mjs';
import {createRecoveryDiagnostics,pilotTransportMarker} from './release-gate-diagnostics.mjs';

class Socket {
  readyState=1;
  sent=[];
  handlers=new Map();
  addEventListener(name,fn){const list=this.handlers.get(name)||[];list.push(fn);this.handlers.set(name,list)}
  emit(name,event={}){for(const fn of this.handlers.get(name)||[])fn(event)}
  send(raw){this.sent.push(JSON.parse(raw))}
  response(id,result){this.emit('message',{data:JSON.stringify({id,result})})}
  protocolError(id,error){this.emit('message',{data:JSON.stringify({id,error})})}
  close(){this.readyState=3;this.emit('close')}
}
const opts={openTimeoutMs:30,commandTimeoutMs:75};
const isInfra=(code,method)=>e=>e instanceof TowerInfrastructureError&&e.code===code&&e.method===method&&!e.message.includes('PRIVATE_PAYLOAD');

test('tower never sends a follow-up command after an uncertain evaluation timeout',async()=>{
  const socket=new Socket(),session=await connectTowerCdp(socket,opts);
  await assert.rejects(session.request('Runtime.evaluate',{expression:'PRIVATE_PAYLOAD'}),isInfra('QA_CDP_TIMEOUT','Runtime.evaluate'));
  socket.response(1,{result:{value:true}});
  await assert.rejects(session.request('Page.enable'),isInfra('QA_CDP_TIMEOUT','Runtime.evaluate'));
  assert.equal(socket.sent.length,1);
});
test('tower preserves only exact known navigation interruptions for read-only observation',async()=>{
  const socket=new Socket(),session=await connectTowerCdp(socket,opts);
  let probes=0,now=0;
  await waitForExpectedNavigation(async()=>{
    const result=session.request('Runtime.evaluate');
    if(++probes===1)socket.protocolError(1,{code:-32000,message:'Execution context was destroyed',data:'PRIVATE_PAYLOAD'});
    else socket.response(2,{result:{value:true}});
    return (await result).result.value;
  },'synthetic navigation',{now:()=>now,pause:async ms=>{now+=ms}});
  assert.equal(probes,2);
  const p=session.request('Runtime.evaluate');
  socket.protocolError(3,{code:-32000,message:'PRIVATE_PAYLOAD'});
  await assert.rejects(p,e=>isInfra('QA_CDP_PROTOCOL','Runtime.evaluate')(e)&&!Object.hasOwn(e,'protocolReason'));
});
test('tower opening and disconnect are typed and never forward raw payload',async()=>{
  const unopened=new Socket();unopened.readyState=0;
  await assert.rejects(connectTowerCdp(unopened,opts),isInfra('QA_CDP_OPEN_TIMEOUT',undefined));
  const socket=new Socket(),session=await connectTowerCdp(socket,opts);
  const p=assert.rejects(session.request('Page.reload'),isInfra('QA_CDP_CLOSED',undefined));
  socket.close();await p;
  await assert.rejects(session.request('Runtime.evaluate'),isInfra('QA_CDP_CLOSED',undefined));
  assert.equal(socket.sent.length,1);
});
test('tower events are delivered via the shared transport and failures are terminal',async()=>{
  const socket=new Socket(),session=await connectTowerCdp(socket,opts);
  let loads=0;session.listeners.set('Page.loadEventFired',()=>{loads++});
  socket.emit('message',{data:JSON.stringify({method:'Page.loadEventFired',params:{}})});
  assert.equal(loads,1);
  session.listeners.set('Runtime.exceptionThrown',()=>{throw Error('PRIVATE_PAYLOAD')});
  socket.emit('message',{data:JSON.stringify({method:'Runtime.exceptionThrown',params:{}})});
  await assert.rejects(session.request('Page.enable'),isInfra('QA_CDP_EVENT','Runtime.exceptionThrown'));
  assert.equal(socket.sent.length,0);
});
test('tower transport markers are allowlisted and are captured only in the enabled gate',()=>{
  const methods=['Page.reload','Page.bringToFront','Page.captureScreenshot','Page.removeScriptToEvaluateOnNewDocument'];
  for(const method of methods){
    const marker=pilotTransportMarker({code:'QA_CDP_TIMEOUT',method,params:{private:'PRIVATE_PAYLOAD'}});
    assert.equal(marker,'BF_PILOT_TRANSPORT QA_CDP_TIMEOUT '+method);
    const d=createRecoveryDiagnostics({capturePilotTransport:true});
    d.stream('stderr').push(marker+'\n');
    assert.deepEqual(d.snapshot().pilotTransportFailure,{code:'QA_CDP_TIMEOUT',method});
  }
  assert.equal(pilotTransportMarker({code:'QA_CDP_TIMEOUT',method:'Private.Operation'}),null);
  const d=createRecoveryDiagnostics();
  d.stream('stderr').push('BF_PILOT_TRANSPORT QA_CDP_TIMEOUT Page.reload\n');
  assert.equal(d.snapshot().pilotTransportFailure,undefined);
});
test('tower runner uses shared lifecycle and preserves the strict release gate',()=>{
  const tower=fs.readFileSync(new URL('./tower20-e2e.mjs',import.meta.url),'utf8');
  const gate=fs.readFileSync(new URL('./release-gates.mjs',import.meta.url),'utf8');
  assert.match(tower,/connectTowerCdp\(ws\)/);
  assert.match(tower,/return connection\.request\(method,params\)/);
  assert.doesNotMatch(tower,/ws\.send\(|const requests=new Map\(\)|const requests = new Map\(\)/);
  assert.match(tower,/pilotTransportMarker\(error\)/);
  assert.match(gate,/capturePilotTransport:[^\n]*label==='synthetic-tower'/);
  assert.ok(gate.includes("await gate('synthetic-tower', ['qa/tower20-e2e.mjs'], ['BODYFORGE_TOWER_20REPS_E2E_PASS', 'QA_OWNED_CLEANUP PASS', 'remaining=0'], browser);"));
});
