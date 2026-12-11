import test from 'node:test';
import assert from 'node:assert/strict';
import {connectPilotCdp} from './pilot-cdp.mjs';

class Socket {
  readyState=0;
  sent=[];
  handlers=new Map();
  sendError=null;
  addEventListener(name,fn){const list=this.handlers.get(name)||[];list.push(fn);this.handlers.set(name,list)}
  removeEventListener(name,fn){this.handlers.set(name,(this.handlers.get(name)||[]).filter(f=>f!==fn))}
  emit(name,event={}){for(const fn of [...(this.handlers.get(name)||[])])fn(event)}
  open(){this.readyState=1;this.emit('open')}
  close(){this.readyState=3;this.emit('close')}
  send(raw){if(this.sendError)throw this.sendError;this.sent.push(JSON.parse(raw))}
  response(id,result){this.emit('message',{data:JSON.stringify({id,result})})}
  protocolError(id){this.emit('message',{data:JSON.stringify({id,error:{message:'PRIVATE_PAYLOAD'}})})}
}
const opts={openTimeoutMs:25,commandTimeoutMs:75};
async function bounded(promise){let timer;try{return await Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('test deadline')),400)})])}finally{clearTimeout(timer)}}
async function opened(socket=new Socket(),options=opts){const p=connectPilotCdp(socket,options);socket.open();return {socket,...await bounded(p)}}
const expectCode=(promise,code)=>assert.rejects(bounded(promise),e=>e.code===code&&!e.message.includes('PRIVATE_PAYLOAD'));

test('opening has a finite deadline even without error or close',async()=>{
  await expectCode(connectPilotCdp(new Socket(),opts),'QA_CDP_OPEN_TIMEOUT');
});
test('close before open rejects promptly rather than waiting indefinitely',async()=>{
  const socket=new Socket(),p=connectPilotCdp(socket,opts);socket.close();
  await expectCode(p,'QA_CDP_CLOSED');
});
test('responses correlate with their request ID even out of order',async()=>{
  const {socket,request}=await opened();
  const a=request('Page.enable'),b=request('Runtime.enable');
  socket.response(2,{b:2});socket.response(1,{a:1});
  assert.deepEqual(await a,{a:1});assert.deepEqual(await b,{b:2});
});
test('protocol error rejects only its request and does not expose response payload',async()=>{
  const {socket,request}=await opened();
  const a=request('Runtime.evaluate'),b=request('Page.enable');
  const error=expectCode(a,'QA_CDP_PROTOCOL');
  socket.protocolError(1);socket.response(2,{ok:true});
  await error;assert.deepEqual(await b,{ok:true});
});
test('socket close rejects every outstanding request and forbids later sends',async()=>{
  const {socket,request}=await opened();
  const a=expectCode(request('Page.enable'),'QA_CDP_CLOSED');
  const b=expectCode(request('Runtime.enable'),'QA_CDP_CLOSED');
  socket.close();await Promise.all([a,b]);
  await expectCode(request('Runtime.evaluate'),'QA_CDP_CLOSED');
  assert.equal(socket.sent.length,2);
});
test('socket error rejects pending commands without waiting for the request deadline',async()=>{
  const {socket,request}=await opened();
  const p=expectCode(request('Page.enable'),'QA_CDP_SOCKET_ERROR');
  socket.emit('error',{message:'PRIVATE_PAYLOAD'});
  await p;await expectCode(request('Runtime.enable'),'QA_CDP_SOCKET_ERROR');
  assert.equal(socket.sent.length,1);
});
test('synchronous send failure is sanitized and closes the logical connection',async()=>{
  const {socket,request}=await opened();
  socket.sendError=Error('PRIVATE_PAYLOAD');
  await expectCode(request('Page.enable'),'QA_CDP_SEND');
  socket.sendError=null;
  await expectCode(request('Runtime.enable'),'QA_CDP_SEND');
  assert.equal(socket.sent.length,0);
});
test('malformed transport message does not escape event dispatch',async()=>{
  const {socket,request}=await opened();
  const p=expectCode(request('Page.enable'),'QA_CDP_INVALID_MESSAGE');
  assert.doesNotThrow(()=>socket.emit('message',{data:'PRIVATE_PAYLOAD'}));
  await p;await expectCode(request('Runtime.enable'),'QA_CDP_INVALID_MESSAGE');
});
test('deadline is terminal: late response cannot authorize another command',async()=>{
  const {socket,request}=await opened();
  await expectCode(request('Runtime.evaluate',{awaitPromise:true}),'QA_CDP_TIMEOUT');
  socket.response(1,{ok:true});
  const next=expectCode(request('Page.enable'),'QA_CDP_TIMEOUT');
  // Give the original implementation a successful reply if it incorrectly sent.
  if(socket.sent.length===2)socket.response(2,{ok:true});
  await next;assert.equal(socket.sent.length,1);
});
test('asynchronous Fetch handler failure fails pending navigation without unhandled rejection',async()=>{
  const {socket,request,listeners}=await opened();
  listeners.set('Fetch.requestPaused',()=>request('Fetch.fulfillRequest'));
  const navigation=expectCode(request('Page.navigate'),'QA_CDP_EVENT');
  socket.emit('message',{data:JSON.stringify({method:'Fetch.requestPaused',params:{requestId:'synthetic'}})});
  socket.protocolError(2);
  await navigation;await expectCode(request('Runtime.evaluate'),'QA_CDP_EVENT');
  assert.equal(socket.sent.length,2);
});

test('protocol categories are exact and scoped to the requested method',async()=>{
  const {socket,request}=await opened();
  const cases=[
    ['Runtime.evaluate',{code:-32000,message:'Execution context was destroyed'},'navigation-context'],
    ['Runtime.evaluate',{code:-32000,message:'Cannot find context with specified id'},'navigation-context'],
    ['Runtime.evaluate',{code:-32000,message:'Inspected target navigated or closed'},'navigation-context'],
    ['Runtime.evaluate',{code:-32000,message:'Execution context was destroyed PRIVATE_PAYLOAD'},undefined],
    ['Page.reload',{code:-32000,message:'Execution context was destroyed'},undefined],
    ['Runtime.evaluate',{code:-32602,message:'Invalid InterceptionId.'},undefined],
    ['Fetch.continueRequest',{code:-32602,message:'Invalid InterceptionId.'},'expired-interception'],
    ['Fetch.failRequest',{code:-32602,message:'Invalid InterceptionId.'},undefined],
    ['Fetch.continueRequest',{code:-32000,message:'Invalid InterceptionId.'},undefined],
  ];
  for(const [method,error,reason] of cases){
    const p=request(method);
    const rejected=assert.rejects(p,e=>e.code==='QA_CDP_PROTOCOL'&&e.method===method&&
      e.protocolReason===reason&&!e.message.includes('PRIVATE_PAYLOAD')&&!JSON.stringify(e).includes('PRIVATE_PAYLOAD'));
    socket.emit('message',{data:JSON.stringify({id:socket.sent.at(-1).id,error:{...error,data:'PRIVATE_PAYLOAD'}})});
    await rejected;
  }
});
test('reload timeout fences concurrent interception, late events and failure-state probes',async()=>{
  const {socket,request,listeners}=await opened(new Socket(),{openTimeoutMs:1000,commandTimeoutMs:25});
  let events=0;
  listeners.set('Fetch.requestPaused',()=>{events++;return request('Fetch.continueRequest',{requestId:'synthetic'})});
  const reload=assert.rejects(request('Page.reload',{ignoreCache:true}),e=>e.code==='QA_CDP_TIMEOUT'&&e.method==='Page.reload');
  socket.emit('message',{data:JSON.stringify({method:'Fetch.requestPaused',params:{}})});
  await reload;
  socket.response(1,{});
  socket.response(2,{});
  socket.emit('message',{data:JSON.stringify({method:'Fetch.requestPaused',params:{}})});
  await assert.rejects(request('Runtime.evaluate'),e=>e.code==='QA_CDP_TIMEOUT'&&e.method==='Page.reload');
  assert.equal(events,1);
  assert.deepEqual(socket.sent.map(x=>x.method),['Page.reload','Fetch.continueRequest']);
});

// Hold the event loop so an expired timer cannot run before a synchronous event.
// This reproduces the ordering bug without relying on timer scheduling races.
const stall = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,ms);

test('rejects late socket opening even before the deadline callback runs',async()=>{
  const socket=new Socket(),p=connectPilotCdp(socket,{openTimeoutMs:10});
  const rejected=expectCode(p,'QA_CDP_OPEN_TIMEOUT');
  stall(35);socket.open();
  await rejected;assert.equal(socket.sent.length,0);
});
test('rejects a late response before the deadline callback runs and keeps the original method',async()=>{
  const {socket,request}=await opened(new Socket(),{openTimeoutMs:1000,commandTimeoutMs:10});
  const p=request('Runtime.evaluate');
  const rejected=assert.rejects(p,e=>e.code==='QA_CDP_TIMEOUT'&&e.method==='Runtime.evaluate');
  stall(35);socket.response(1,{ok:true});
  await rejected;
  await expectCode(request('Page.enable'),'QA_CDP_TIMEOUT');
  assert.equal(socket.sent.length,1);
});
test('expired outstanding command prevents new commands before timer delivery',async()=>{
  const {socket,request}=await opened(new Socket(),{openTimeoutMs:1000,commandTimeoutMs:10});
  const p=expectCode(request('Page.navigate'),'QA_CDP_TIMEOUT');
  stall(35);
  const next=expectCode(request('Runtime.enable'),'QA_CDP_TIMEOUT');
  await Promise.all([p,next]);assert.equal(socket.sent.length,1);
});
test('expired outstanding command prevents event side effects and rejects all pending commands',async()=>{
  const {socket,request,listeners}=await opened(new Socket(),{openTimeoutMs:1000,commandTimeoutMs:10});
  let invoked=0;listeners.set('Page.loadEventFired',()=>{invoked++});
  const a=expectCode(request('Page.navigate'),'QA_CDP_TIMEOUT');
  const b=expectCode(request('Runtime.evaluate'),'QA_CDP_TIMEOUT');
  stall(35);socket.emit('message',{data:JSON.stringify({method:'Page.loadEventFired',params:{}})});
  socket.response(2,{ok:true});
  await Promise.all([a,b]);assert.equal(invoked,0);assert.equal(socket.sent.length,2);
});

test('per-command deadline is enforced and makes the socket terminal',async()=>{
  const {socket,request}=await opened(new Socket(),{openTimeoutMs:25,commandTimeoutMs:1000});
  await expectCode(request('Runtime.evaluate',{},25),'QA_CDP_TIMEOUT');
  socket.response(1,{ok:true});
  await expectCode(request('Page.enable'),'QA_CDP_TIMEOUT');
  assert.equal(socket.sent.length,1);
});
test('an invalid per-command deadline does not send anything',async()=>{
  const {socket,request}=await opened();
  for(const ms of [0,-1,Infinity,NaN,2147483648,1.5])
    await expectCode(request('Runtime.evaluate',{},ms),'QA_CDP_INVALID_TIMEOUT');
  assert.equal(socket.sent.length,0);
  const p=request('Page.enable');socket.response(1,{ok:true});
  assert.deepEqual(await p,{ok:true});
});
test('two target connections isolate identical request IDs and close events',async()=>{
  const a=await opened(),b=await opened();
  const pa=expectCode(a.request('Page.enable'),'QA_CDP_CLOSED');
  const pb=b.request('Page.enable');
  a.socket.close();b.socket.response(1,{ok:true});
  await pa;assert.deepEqual(await pb,{ok:true});
});

test('individual elapsed budget fences late response before its timer runs',async()=>{
  const {socket,request}=await opened(new Socket(),{openTimeoutMs:1000,commandTimeoutMs:1000});
  const p=request('Runtime.evaluate',{},10);
  const rejected=assert.rejects(p,e=>e.code==='QA_CDP_TIMEOUT'&&e.method==='Runtime.evaluate');
  stall(35);socket.response(1,{ok:true});await rejected;
  await expectCode(request('Page.enable'),'QA_CDP_TIMEOUT');assert.equal(socket.sent.length,1);
});
test('a shorter concurrent budget fences events and longer outstanding commands',async()=>{
  const {socket,request,listeners}=await opened(new Socket(),{openTimeoutMs:1000,commandTimeoutMs:1000});
  let events=0;listeners.set('Page.loadEventFired',()=>{events++});
  const a=assert.rejects(request('Page.navigate'),e=>e.code==='QA_CDP_TIMEOUT'&&e.method==='Runtime.evaluate');
  const b=assert.rejects(request('Runtime.evaluate',{},10),e=>e.code==='QA_CDP_TIMEOUT'&&e.method==='Runtime.evaluate');
  stall(35);socket.emit('message',{data:JSON.stringify({method:'Page.loadEventFired',params:{}})});
  await Promise.all([a,b]);assert.equal(events,0);assert.equal(socket.sent.length,2);
});

test('explicit longer CDP budget is not truncated to the connection default',async()=>{
  const {socket,request}=await opened(new Socket(),{openTimeoutMs:10000,commandTimeoutMs:10});
  try {
    const result=request('Runtime.evaluate',{},10000).then(value=>({state:'fulfilled',value}),error=>({state:'rejected',error}));
    stall(35);socket.response(1,{ok:true});
    assert.deepEqual(await result,{state:'fulfilled',value:{ok:true}});
  } finally {socket.close();}
});
