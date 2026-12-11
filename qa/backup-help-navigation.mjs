// Passive observation of the first disposable preview navigation. No CDP command,
// raw URL, identifier, response body or transport error is exported.
const prefix='BF_BACKUP_NAVIGATION v1 ';
const fields=['request','response','terminal','commit'];
const allowed=[['unseen','seen','ambiguous'],['unseen','ok','other'],['unseen','finished','failed'],['unseen','seen']];
export function formatBackupNavigationEvidence(value){
  if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).length!==fields.length||
    fields.some((key,i)=>!Object.hasOwn(value,key)||!allowed[i].includes(value[key])))return null;
  if(value.request!=='seen'&&fields.slice(1).some(key=>value[key]!=='unseen'))return null;
  return prefix+fields.map(key=>value[key]).join(' ');
}
export function parseBackupNavigationEvidence(line){
  if(typeof line!=='string'||line.length>100||!line.startsWith(prefix))return null;
  const tokens=line.slice(prefix.length).split(' ');
  if(tokens.length!==fields.length)return null;
  const value=Object.fromEntries(fields.map((key,i)=>[key,tokens[i]]));
  return formatBackupNavigationEvidence(value)===line?value:null;
}
export function observeInitialBackupNavigation(listeners,url){
  // The target has already passed requirePreviewOrigin. Refuse non-loopback
  // or non-root observations and do not replace any existing event handler.
  const match=typeof url==='string'?/^http:\/\/127\.0\.0\.1:([1-9]\d{0,4})\/$/.exec(url):null;
  if(!(listeners instanceof Map)||!match||Number(match[1])>65535)return null;
  const validId=value=>typeof value==='string'&&value.length>0&&value.length<=256;
  let active=true,identity;
  const state={request:'unseen',response:'unseen',terminal:'unseen',commit:'unseen'};
  function ambiguous(){
    identity=undefined;
    Object.assign(state,{request:'ambiguous',response:'unseen',terminal:'unseen',commit:'unseen'});
  }
  function observe(key,value){
    if(state[key]!=='unseen'&&state[key]!==value)ambiguous();
    else state[key]=value;
  }
  const handlers=new Map([
    ['Network.requestWillBeSent',event=>{
      if(!active||state.request==='ambiguous')return;
      const match=event?.type==='Document'&&event.request?.url===url&&event.request?.method==='GET';
      if(!match){if(identity&&event?.requestId===identity.requestId)ambiguous();return}
      if(event.redirectResponse||![event.requestId,event.loaderId,event.frameId].every(validId))return ambiguous();
      if(identity){
        if(!['requestId','loaderId','frameId'].every(key=>identity[key]===event[key]))ambiguous();
        return;
      }
      identity={requestId:event.requestId,loaderId:event.loaderId,frameId:event.frameId};
      state.request='seen';
    }],
    ['Network.responseReceived',event=>{
      if(!active||!identity||event?.requestId!==identity.requestId)return;
      if(event.type!=='Document'||event.loaderId!==identity.loaderId||
         (event.frameId!==undefined&&event.frameId!==identity.frameId)||event.response?.url!==url||
         !Number.isInteger(event.response?.status)||event.response.status<100||event.response.status>599)return ambiguous();
      observe('response',event.response.status>=200&&event.response.status<300?'ok':'other');
    }],
    ['Network.loadingFinished',event=>{
      if(active&&identity&&event?.requestId===identity.requestId)observe('terminal','finished');
    }],
    ['Network.loadingFailed',event=>{
      if(active&&identity&&event?.requestId===identity.requestId)observe('terminal','failed');
    }],
    ['Page.frameNavigated',event=>{
      const frame=event?.frame;
      if(!active||!identity||frame?.id!==identity.frameId||frame.loaderId!==identity.loaderId)return;
      if(frame.parentId!==undefined||frame.url!==url||frame.unreachableUrl)return;
      state.commit='seen';
    }],
  ]);
  if([...handlers.keys()].some(key=>listeners.has(key)))return null;
  for(const [key,handler] of handlers)listeners.set(key,handler);
  return {stop(){
    active=false;identity=undefined;
    for(const [key,handler] of handlers)if(listeners.get(key)===handler)listeners.delete(key);
    return Object.freeze({...state});
  }};
}
