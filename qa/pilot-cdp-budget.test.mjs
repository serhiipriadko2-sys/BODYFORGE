import test from 'node:test';
import assert from 'node:assert/strict';
import {connectPilotCdp} from './pilot-cdp.mjs';

// A synchronous fake socket makes delayed timer delivery reproducible.
class Socket {
  readyState=1; sent=[]; handlers=new Map();
  addEventListener(name,fn){const list=this.handlers.get(name)||[];list.push(fn);this.handlers.set(name,list);}
  emit(name,event={}){for(const fn of this.handlers.get(name)||[])fn(event);}
  send(raw){this.sent.push(JSON.parse(raw));}
  response(id,result){this.emit('message',{data:JSON.stringify({id,result})});}
  close(){this.readyState=3;this.emit('close');}
}
const stall=()=>Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,35);
const observe=p=>p.then(value=>({state:'fulfilled',value}),error=>({state:'rejected',error}));

test('short per-command elapsed budget rejects a response before timer delivery',async()=>{
  const socket=new Socket(),{request}=await connectPilotCdp(socket,{openTimeoutMs:10000,commandTimeoutMs:10000});
  try {
    const result=observe(request('Runtime.evaluate',{},10));stall();socket.response(1,{ok:true});
    const outcome=await result;assert.equal(outcome.state,'rejected');
    assert.equal(outcome.error.code,'QA_CDP_TIMEOUT');assert.equal(outcome.error.method,'Runtime.evaluate');
    await assert.rejects(request('Page.enable'),e=>e===outcome.error);assert.equal(socket.sent.length,1);
  } finally {socket.close();}
});
test('long per-command budget is not replaced by the shorter default',async()=>{
  const socket=new Socket(),{request}=await connectPilotCdp(socket,{openTimeoutMs:10000,commandTimeoutMs:10});
  try {
    const result=observe(request('Runtime.evaluate',{},10000));stall();socket.response(1,{ok:true});
    assert.deepEqual(await result,{state:'fulfilled',value:{ok:true}});
  } finally {socket.close();}
});
test('expired shorter override fences other pending requests and event side effects',async()=>{
  const socket=new Socket(),{request,listeners}=await connectPilotCdp(socket,{openTimeoutMs:10000,commandTimeoutMs:10000});
  try {
    let events=0;listeners.set('Page.loadEventFired',()=>{events++;});
    const first=observe(request('Page.navigate',{},10000));
    const second=observe(request('Runtime.evaluate',{},10));stall();
    socket.emit('message',{data:JSON.stringify({method:'Page.loadEventFired',params:{}})});
    socket.response(1,{ok:true});socket.response(2,{ok:true});
    const outcomes=await Promise.all([first,second]);
    assert.deepEqual(outcomes.map(x=>x.state),['rejected','rejected']);
    assert.ok(outcomes.every(x=>x.error.code==='QA_CDP_TIMEOUT'&&x.error.method==='Runtime.evaluate'));
    assert.equal(events,0);assert.equal(socket.sent.length,2);
  } finally {socket.close();}
});
