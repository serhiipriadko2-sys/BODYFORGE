import test from 'node:test';
import assert from 'node:assert/strict';
import {connectPilotCdp} from './pilot-cdp.mjs';
import {finishSaveTransportMarker,parseFinishSaveTransport,createFinishSaveTransportEvidence} from './finish-save-transport-evidence.mjs';
const line='BF_FINISH_SAVE_TRANSPORT race scenario QA_CDP_TIMEOUT Runtime.evaluate 4';
test('typed failure records only fixed phase, case, method and count',()=>{
 assert.equal(finishSaveTransportMarker({code:'QA_CDP_TIMEOUT',method:'Runtime.evaluate',message:'PRIVATE',params:{secret:'PRIVATE'}},'race','scenario',4),line);
 assert.deepEqual(parseFinishSaveTransport(line),{fixture:'race',phase:'scenario',code:'QA_CDP_TIMEOUT',method:'Runtime.evaluate',checks:4});
 assert.equal(finishSaveTransportMarker({code:'QA_CDP_TIMEOUT',method:'Runtime.evaluate PRIVATE'},'race','scenario',4),null);
 assert.equal(finishSaveTransportMarker({code:'QA_CDP_TIMEOUT'},'race','scenario',4),null);
 assert.equal(finishSaveTransportMarker({code:'QA_CDP_EVENT',method:'Runtime.exceptionThrown'},'quota','wait-finish',40),'BF_FINISH_SAVE_TRANSPORT quota wait-finish QA_CDP_EVENT Runtime.exceptionThrown 40');
 assert.equal(finishSaveTransportMarker({code:'QA_CDP_OPEN_TIMEOUT'},'race','connect',0),'BF_FINISH_SAVE_TRANSPORT race connect QA_CDP_OPEN_TIMEOUT - 0');
 for(const s of [line+' PRIVATE',line.replace('race','private'),line.replace('scenario','unknown'),line.replace(' 4',' 04'),line.replace(' 4',' 1000'),line.replace('Runtime.evaluate','Fetch.enable')])assert.equal(parseFinishSaveTransport(s),null);
});
function observed(text,channel='stderr'){
 const e=createFinishSaveTransportEvidence(),s=e.stream(channel);s.push(text);s.end();return e.snapshot();
}
test('failure marker survives fragmented CRLF and cannot be accepted from stdout',()=>{
 const e=createFinishSaveTransportEvidence(),s=e.stream('stderr');s.push(line.slice(0,27));s.push(line.slice(27)+'\r');s.push('\n');s.end();
 assert.deepEqual(e.snapshot(),{status:'transport-failure',...parseFinishSaveTransport(line)});
 assert.deepEqual(observed(line+'\n','stdout'),{status:'invalid-diagnostic'});
 assert.deepEqual(observed(line),{status:'invalid-diagnostic'});
 assert.deepEqual(observed(line+'\n'+line+'\n'),{status:'invalid-diagnostic'});
 assert.deepEqual(observed(line+' PRIVATE\n'),{status:'invalid-diagnostic'});
 assert.deepEqual(observed(line+'x'.repeat(300)+'\n'),{status:'invalid-diagnostic'});
 assert.equal(observed('ordinary synthetic log\n'),undefined);
});
test('timeout on real shared transport is terminal and forbids another uncertain write',async()=>{
 const handlers=new Map(),sent=[];
 const socket={readyState:1,addEventListener(k,f){handlers.set(k,[...(handlers.get(k)??[]),f])},send(raw){sent.push(JSON.parse(raw))}};
 const {request}=await connectPilotCdp(socket,{commandTimeoutMs:20});
 let failure;
 await assert.rejects(request('Runtime.evaluate',{expression:'synthetic first command',awaitPromise:true}),e=>{failure=e;return e.code==='QA_CDP_TIMEOUT'});
 const marker=finishSaveTransportMarker(failure,'race','scenario',4);
 assert.equal(marker,line);
 for(const fn of handlers.get('message'))fn({data:JSON.stringify({id:1,result:{value:true}})});
 await assert.rejects(request('Runtime.evaluate',{expression:'synthetic second command'}),e=>e===failure);
 assert.equal(sent.length,1);
});
test('all supported transport errors sanitize arbitrary payload and reject unknown phases',()=>{
 for(const error of [{code:'QA_CDP_SOCKET_ERROR'},{code:'QA_CDP_CLOSED',method:'Page.reload'},{code:'QA_CDP_SEND',method:'Runtime.evaluate'},{code:'QA_CDP_PROTOCOL',method:'Runtime.callFunctionOn'},{code:'QA_CDP_INVALID_MESSAGE'},{code:'QA_CDP_INVALID_METHOD'}]){
  const m=finishSaveTransportMarker({...error,message:'PRIVATE_PAYLOAD'},'quota','reload',45);
  assert.ok(m&&!m.includes('PRIVATE_PAYLOAD'));assert.ok(parseFinishSaveTransport(m));
 }
 assert.equal(finishSaveTransportMarker({code:'QA_CDP_TIMEOUT',method:'Runtime.evaluate'},'race','PRIVATE',1),null);
 assert.equal(finishSaveTransportMarker(Error('Runtime.evaluate timeout'),'race','scenario',1),null);
});
