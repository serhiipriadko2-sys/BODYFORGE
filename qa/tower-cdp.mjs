// Tower QA reuses the bounded transport; ownership and physical cleanup
// remain in tower20-e2e / owned-chrome. Never forward raw CDP payloads.
import {connectPilotCdp} from './pilot-cdp.mjs';

export class TowerInfrastructureError extends Error {}

function infrastructure(error){
  const code=typeof error?.code==='string'&&/^QA_CDP_[A-Z_]{1,48}$/.test(error.code)
    ?error.code:'QA_CDP_OTHER';
  const method=typeof error?.method==='string'&&/^[A-Z][A-Za-z0-9]*\.[A-Za-z][A-Za-z0-9]*$/.test(error.method)
    &&error.method.length<=64?error.method:undefined;
  const protocolReason=code==='QA_CDP_PROTOCOL'&&method==='Runtime.evaluate'&&
    error?.protocolReason==='navigation-context'?'navigation-context':undefined;
  return Object.assign(new TowerInfrastructureError('Tower CDP '+code+(method?' '+method:'')),
    {code,...(method?{method}:{}),...(protocolReason?{protocolReason}:{})});
}

export async function connectTowerCdp(socket,options={openTimeoutMs:3000,commandTimeoutMs:20000}){
  let transport;
  try { transport=await connectPilotCdp(socket,options); }
  catch(error){throw infrastructure(error);}
  return {
    listeners:transport.listeners,
    async request(method,params={}){
      try{return await transport.request(method,params);}
      catch(error){throw infrastructure(error);}
    },
  };
}
