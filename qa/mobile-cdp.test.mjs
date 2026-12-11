import test from 'node:test';
import assert from 'node:assert/strict';
import {connectMobileCdp,waitForMobileCondition} from './mobile-cdp.mjs';

class Socket {
  readyState=1;
  sent=[];
  handlers=new Map();
  addEventListener(name,fn){const list=this.handlers.get(name)||[];list.push(fn);this.handlers.set(name,list)}
  send(raw){this.sent.push(JSON.parse(raw))}
  emit(name,event={}){for(const fn of this.handlers.get(name)||[])fn(event)}
  response(result={}){this.emit('message',{data:JSON.stringify({id:this.sent.at(-1).id,result})})}
  protocol(message){this.emit('message',{data:JSON.stringify({id:this.sent.at(-1).id,error:{code:-32000,message}})})}
}
const opts={openTimeoutMs:25,commandTimeoutMs:30};
async function setup(){const socket=new Socket(),markers=[];
 const c=await connectMobileCdp(socket,{...opts,report:x=>markers.push(x)});return {socket,c,markers}}
test('a timed-out mobile mutation cannot send another command or accept a late response',async()=>{
 const {socket,c,markers}=await setup();
 let first;await assert.rejects(c.request('Runtime.evaluate',{expression:'synthetic click'}),e=>(first=e,e.code==='QA_CDP_TIMEOUT'));
 socket.response({result:{value:true}});
 await assert.rejects(c.request('Runtime.evaluate'),e=>e===first);
 assert.equal(c.usable(),false);assert.equal(socket.sent.length,1);
 assert.deepEqual(markers,['BF_PILOT_TRANSPORT QA_CDP_TIMEOUT Runtime.evaluate']);
});
test('protocol failure on an ordinary command permanently fences mobile transport',async()=>{
 const {socket,c,markers}=await setup();
 const p=c.request('Input.dispatchTouchEvent');socket.protocol('private synthetic details');
 let first;await assert.rejects(p,e=>(first=e,e.code==='QA_CDP_PROTOCOL'&&!e.message.includes('private')));
 await assert.rejects(c.request('Page.reload'),e=>e===first);
 assert.equal(socket.sent.length,1);assert.equal(c.usable(),false);
 assert.deepEqual(markers,['BF_PILOT_TRANSPORT QA_CDP_PROTOCOL Input.dispatchTouchEvent']);
});
test('only an explicitly designated freshness probe may recover from a known navigation-context response',async()=>{
 for(const [navigationProbe,method,reason,mayContinue] of [
  [true,'Runtime.evaluate','Execution context was destroyed',true],
  [false,'Runtime.evaluate','Execution context was destroyed',false],
  [true,'Runtime.evaluate','unexpected failure',false],
  [true,'Input.dispatchTouchEvent','Execution context was destroyed',false],
 ]){
  const {socket,c,markers}=await setup();
  const p=c.request(method,{}, {navigationProbe});socket.protocol(reason);
  await assert.rejects(p,e=>e.code==='QA_CDP_PROTOCOL');
  assert.equal(c.usable(),mayContinue);
  if(mayContinue){
   const next=c.request('Runtime.evaluate');socket.response({result:{value:true}});
   assert.deepEqual(await next,{result:{value:true}});assert.equal(markers.length,0);
  }else{
   await assert.rejects(c.request('Runtime.evaluate'),e=>e.code==='QA_CDP_PROTOCOL');
   assert.equal(socket.sent.length,1);assert.equal(markers.length,1);
  }
 }
});
test('opening timeout is bounded and retains typed failure',async()=>{
 const socket=new Socket();socket.readyState=0;const markers=[];
 await assert.rejects(connectMobileCdp(socket,{...opts,report:x=>markers.push(x)}),e=>e.code==='QA_CDP_OPEN_TIMEOUT');
 assert.deepEqual(markers,['BF_PILOT_TRANSPORT QA_CDP_OPEN_TIMEOUT']);
});
test('mobile readiness rejects a late positive observation without replay',async()=>{
 let time=0,calls=0;
 await assert.rejects(waitForMobileCondition(budget=>{calls++;assert.equal(budget,100);time=100;return true},'synthetic',{timeoutMs:100,now:()=>time}),/TIMEOUT synthetic/);
 assert.equal(calls,1);
});
test('mobile readiness caps every command and pause by remaining elapsed budget',async()=>{
 let time=0;const budgets=[],pauses=[];
 await assert.rejects(waitForMobileCondition(budget=>{budgets.push(budget);time+=10;return false},'synthetic',{
  timeoutMs:40,pollMs:25,now:()=>time,pause:async ms=>{pauses.push(ms);time+=ms}
 }),/TIMEOUT synthetic/);
 assert.deepEqual(budgets,[40,5]);assert.deepEqual(pauses,[25]);
 const result=await waitForMobileCondition(()=>true,'ready',{timeoutMs:100,now:()=>0});assert.equal(result,undefined);
});
