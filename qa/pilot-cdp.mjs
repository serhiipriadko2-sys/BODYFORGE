// QA-only connection lifecycle. An uncertain command is never resent on this socket.
// Browser ownership and physical cleanup remain the responsibility of owned-chrome.
import { performance } from 'node:perf_hooks';

const validMethod=method=>typeof method==='string'&&method.length<=64&&/^[A-Z][A-Za-z0-9]*\.[A-Za-z][A-Za-z0-9]*$/.test(method);
function failure(code,method){
  const name=validMethod(method)?method:undefined;
  return Object.assign(Error(code+(name?' '+name:'')),{code,...(name?{method:name}:{})});
}

// Preserve only exact, method-specific protocol categories needed by read-only
// navigation probes and expired loopback interceptions. Never forward raw CDP data.
function protocolFailure(method,error){
  const result=failure('QA_CDP_PROTOCOL',method);
  if(method==='Runtime.evaluate'&&error?.code===-32000&&[
    'Inspected target navigated or closed','Execution context was destroyed',
    'Cannot find context with specified id',
  ].includes(error.message))result.protocolReason='navigation-context';
  if(method==='Fetch.continueRequest'&&error?.code===-32602&&
      error.message==='Invalid InterceptionId.')result.protocolReason='expired-interception';
  return result;
}

export async function connectPilotCdp(socket,{openTimeoutMs=5000,commandTimeoutMs=20000}={}){
  const pending=new Map(),listeners=new Map();
  let seq=0,terminal=null,openTimer,resolveOpen,rejectOpen,didOpen=false;
  const openDeadline=performance.now()+openTimeoutMs;
  const opening=new Promise((resolve,reject)=>{resolveOpen=resolve;rejectOpen=reject});
  function stop(error){
    if(terminal)return terminal;
    terminal=error;clearTimeout(openTimer);rejectOpen(error);
    for(const entry of pending.values()){clearTimeout(entry.timer);entry.reject(error)}
    pending.clear();
    listeners.clear();
    return terminal;
  }
  // Timers are scheduled callbacks, not a proof of elapsed-time ordering.
  // An overdue response/event must not win merely because the timer callback
  // has not yet run (e.g. after a blocked or suspended event loop).
  function expire(){
    if(terminal)return terminal;
    const now=performance.now();
    if(!didOpen&&now>=openDeadline)return stop(failure('QA_CDP_OPEN_TIMEOUT'));
    for(const entry of pending.values()){
      if(now>=entry.deadline)return stop(failure('QA_CDP_TIMEOUT',entry.method));
    }
    return null;
  }
  function opened(){
    if(!didOpen&&!expire()){didOpen=true;clearTimeout(openTimer);resolveOpen()}
  }
  socket.addEventListener('open',opened);
  socket.addEventListener('close',()=>stop(failure('QA_CDP_CLOSED')));
  socket.addEventListener('error',()=>stop(failure('QA_CDP_SOCKET_ERROR')));
  socket.addEventListener('message',event=>{
    if(expire())return;
    let message;
    try{message=JSON.parse(event.data.toString())}
    catch{return stop(failure('QA_CDP_INVALID_MESSAGE'))}
    if(!message||typeof message!=='object'||Array.isArray(message))
      return stop(failure('QA_CDP_INVALID_MESSAGE'));
    if('id' in message){
      if(!Number.isSafeInteger(message.id)||message.id<1)
        return stop(failure('QA_CDP_INVALID_MESSAGE'));
      const entry=pending.get(message.id);
      if(!entry)return;
      if(('result' in message)===('error' in message))
        return stop(failure('QA_CDP_INVALID_MESSAGE',entry.method));
      pending.delete(message.id);clearTimeout(entry.timer);
      if('error' in message)entry.reject(protocolFailure(entry.method,message.error));
      else entry.resolve(message.result);
      return;
    }
    const listener=listeners.get(message.method);
    if(listener){
      try{Promise.resolve(listener(message.params)).catch(()=>stop(failure('QA_CDP_EVENT',message.method)))}
      catch{stop(failure('QA_CDP_EVENT',message.method))}
    }
  });
  openTimer=setTimeout(()=>stop(failure('QA_CDP_OPEN_TIMEOUT')),openTimeoutMs);
  if(socket.readyState===1)opened();
  else if(socket.readyState!==0)stop(failure('QA_CDP_CLOSED'));
  await opening;
  function request(method,params={},timeoutMs=commandTimeoutMs){
    const overdue=expire();
    if(overdue)return Promise.reject(overdue);
    if(socket.readyState!==1)return Promise.reject(stop(failure('QA_CDP_CLOSED',method)));
    if(!validMethod(method))return Promise.reject(failure('QA_CDP_INVALID_METHOD'));
    if(!Number.isSafeInteger(timeoutMs)||timeoutMs<1||timeoutMs>2147483647)
      return Promise.reject(failure('QA_CDP_INVALID_TIMEOUT',method));
    return new Promise((resolve,reject)=>{
      const id=++seq,deadline=performance.now()+timeoutMs;
      const timer=setTimeout(()=>stop(failure('QA_CDP_TIMEOUT',method)),timeoutMs);
      pending.set(id,{method,timer,deadline,resolve,reject});
      try{socket.send(JSON.stringify({id,method,params}))}
      catch{stop(failure('QA_CDP_SEND',method))}
    });
  }
  return {request,listeners};
}
