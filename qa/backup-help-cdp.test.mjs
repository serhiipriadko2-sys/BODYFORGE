import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {connectBackupHelpCdp} from './backup-help-cdp.mjs';
import {createRecoveryDiagnostics,pilotTransportMarker,recoveryFailureCode} from './release-gate-diagnostics.mjs';

class Socket {
  readyState=1;
  sent=[];
  handlers=new Map();
  addEventListener(name,fn){const list=this.handlers.get(name)||[];list.push(fn);this.handlers.set(name,list)}
  emit(name,event={}){for(const fn of this.handlers.get(name)||[])fn(event)}
  send(raw){this.sent.push(JSON.parse(raw))}
  response(id,result){this.emit('message',{data:JSON.stringify({id,result})})}
  protocolError(id){this.emit('message',{data:JSON.stringify({id,error:{code:-32000,message:'PRIVATE_PAYLOAD'}})})}
  close(){this.readyState=3;this.emit('close')}
}
const opts={openTimeoutMs:30,commandTimeoutMs:75};

test('backup help fences subsequent commands after an uncertain evaluation timeout',async()=>{
  const socket=new Socket(),session=await connectBackupHelpCdp(socket,opts);
  let first;
  await assert.rejects(session.request('Runtime.evaluate',{expression:'PRIVATE_PAYLOAD'}),
    e=>{first=e;return e.code==='QA_CDP_TIMEOUT'&&e.method==='Runtime.evaluate'&&!e.message.includes('PRIVATE_PAYLOAD')});
  socket.response(1,{result:{value:true}});
  await assert.rejects(session.request('Page.bringToFront'),e=>e===first);
  assert.equal(socket.sent.length,1);
});
test('backup help does not retry an uncertain input after protocol rejection',async()=>{
  const socket=new Socket(),session=await connectBackupHelpCdp(socket,opts);
  const p=session.request('Input.dispatchKeyEvent',{type:'keyDown'});
  socket.protocolError(1);
  let first;
  await assert.rejects(p,e=>{first=e;return e.code==='QA_CDP_PROTOCOL'&&e.method==='Input.dispatchKeyEvent'&&!e.message.includes('PRIVATE_PAYLOAD')});
  await assert.rejects(session.request('Runtime.evaluate'),e=>e===first);
  assert.equal(socket.sent.length,1);
});
test('opening timeout, disconnect and late events remain bounded',async()=>{
  const unopened=new Socket();unopened.readyState=0;
  await assert.rejects(connectBackupHelpCdp(unopened,opts),{code:'QA_CDP_OPEN_TIMEOUT'});
  const socket=new Socket(),session=await connectBackupHelpCdp(socket,opts);
  let events=0;
  session.listeners.set('Runtime.exceptionThrown',()=>{events++});
  socket.emit('message',{data:JSON.stringify({method:'Runtime.exceptionThrown',params:{}})});
  const pending=assert.rejects(session.request('Page.navigate'),{code:'QA_CDP_CLOSED'});
  socket.close();await pending;
  socket.emit('message',{data:JSON.stringify({method:'Runtime.exceptionThrown',params:{}})});
  await assert.rejects(session.request('Runtime.evaluate'),{code:'QA_CDP_CLOSED'});
  assert.equal(events,1);assert.equal(socket.sent.length,1);
});
test('backup help preserves exact method and independent native cleanup evidence',()=>{
  for(const method of ['Page.bringToFront','Page.captureScreenshot','Network.enable','Network.setCacheDisabled','Network.setBypassServiceWorker','Input.dispatchKeyEvent']){
    const error={code:'QA_CDP_TIMEOUT',method,message:'QA_CDP_TIMEOUT '+method};
    const marker=pilotTransportMarker(error);
    assert.equal(marker,'BF_PILOT_TRANSPORT QA_CDP_TIMEOUT '+method);
    assert.equal(recoveryFailureCode(error),'cdp-transport');
    const d=createRecoveryDiagnostics({capturePilotTransport:true});
    const stream=d.stream('stderr');
    stream.push('BF_BACKUP_HELP_DIAGNOSTIC fresh cdp-transport 0\n'+marker+'\n');
    assert.deepEqual(d.snapshot().backupHelpFailure,{stage:'fresh',code:'cdp-transport',checks:0});
    assert.deepEqual(d.snapshot().pilotTransportFailure,{code:error.code,method});
  }
  assert.equal(pilotTransportMarker({code:'QA_CDP_TIMEOUT',method:'Private.Operation'}),null);
  const disabled=createRecoveryDiagnostics();
  disabled.stream('stderr').push('BF_PILOT_TRANSPORT QA_CDP_TIMEOUT Page.bringToFront\n');
  assert.equal(disabled.snapshot().pilotTransportFailure,undefined);
});
test('runner uses fenced session, skips optional probes after transport failure and retains mandatory gate',()=>{
  const source=fs.readFileSync(new URL('./backup-help-e2e.mjs',import.meta.url),'utf8');
  const gate=fs.readFileSync(new URL('./release-gates.mjs',import.meta.url),'utf8');
  assert.match(source,/connectBackupHelpCdp\(ws\)/);
  assert.match(source,/return connection\.request\(method,params,timeoutMs\)/);
  assert.doesNotMatch(source,/ws\.send\(|const pending=new Map\(\)/);
  assert.match(source,/code!=='cdp-transport'&&\['create-persist','create-receipt'\]/);
  assert.match(source,/pilotTransportMarker\(error\)/);
  assert.match(source,/await cleanupOwnedChrome\(profile,prefix,chrome,identity\)/);
  assert.match(gate,/capturePilotTransport:[^\n]*extra\.browserEvidence==='backup-help'/);
  assert.match(gate,/await gate\('synthetic-backup-help', \['qa\/backup-help-e2e\.mjs'\],\s*\[\], \{ \.\.\.screenBrowser, browserEvidence:'backup-help' \}\)/);
});

test('a shorter readiness command deadline is honored and fences the socket',async()=>{
  const socket=new Socket(),session=await connectBackupHelpCdp(socket,opts);
  const pending=session.request('Runtime.evaluate',{expression:'true'},1);
  const rejected=assert.rejects(pending,{code:'QA_CDP_TIMEOUT',method:'Runtime.evaluate'});
  await new Promise(resolve=>setTimeout(resolve,10));
  socket.response(1,{result:{value:true}});
  await rejected;
  await assert.rejects(session.request('Page.bringToFront'),{code:'QA_CDP_TIMEOUT',method:'Runtime.evaluate'});
  assert.equal(socket.sent.length,1);
});
