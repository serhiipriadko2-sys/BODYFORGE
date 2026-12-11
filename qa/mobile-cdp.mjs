// Mobile QA only. One logical transport, no sends after an uncertain command.
import {connectPilotCdp} from './pilot-cdp.mjs';
import {pilotTransportMarker} from './release-gate-diagnostics.mjs';
import {performance} from 'node:perf_hooks';

export async function connectMobileCdp(socket,{report=()=>{},openTimeoutMs=5000,commandTimeoutMs=18000}={}){
  let firstFailure;
  const fail=error=>{
    if(!firstFailure){
      firstFailure=error;
      const marker=pilotTransportMarker(error);
      if(marker)try{report(marker)}catch{/* Preserve the first failure. */}
    }
    return firstFailure;
  };
  let transport;
  try{transport=await connectPilotCdp(socket,{openTimeoutMs,commandTimeoutMs});}
  catch(error){throw fail(error);}
  return {
    listeners:transport.listeners,
    usable:()=>!firstFailure&&socket.readyState===1,
    async request(method,params={},options={}){
      if(firstFailure)throw firstFailure;
      try{return await transport.request(method,params,options.timeoutMs??commandTimeoutMs);}
      catch(error){
        // Only the explicit read-only freshness probe after known navigation
        // may see a destroyed execution context and continue polling.
        if(options.navigationProbe===true&&method==='Runtime.evaluate'&&
           error.code==='QA_CDP_PROTOCOL'&&error.protocolReason==='navigation-context')throw error;
        throw fail(error);
      }
    },
  };
}

export async function waitForMobileCondition(probe,label,{
  timeoutMs=20000,pollMs=150,now=()=>performance.now(),
  pause=ms=>new Promise(resolve=>setTimeout(resolve,ms)),
}={}){
  if(!Number.isFinite(timeoutMs)||timeoutMs<=0||!Number.isFinite(pollMs)||pollMs<=0)
    throw Error('Invalid mobile readiness timing');
  const end=now()+timeoutMs;
  while(now()<end){
    const budget=Math.floor(end-now());
    if(budget<1)break;
    // Do not accept a late result, even if a delayed timer has not run.
    if(await probe(Math.min(18000,budget))&&now()<end)return;
    const remaining=end-now();
    if(remaining<=0)break;
    await pause(Math.min(pollMs,remaining));
  }
  throw Error('TIMEOUT '+label);
}
