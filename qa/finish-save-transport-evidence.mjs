// Allowlisted, channel-bound diagnostics. A transport failure never permits replay.
const marker='BF_FINISH_SAVE_TRANSPORT';
const cases=new Set(['preflight','race','quota','conflict','arithmetic']);
const phases=new Set(['resolve-build','launch','connect','configure','navigate','ready','verify-build','scenario','start-tower','wait-finish','reload','verify-case','close-case']);
const commands=new Set(['Runtime.enable','Page.enable','Network.enable','Network.setCacheDisabled','Network.setBypassServiceWorker',
 'Emulation.setDeviceMetricsOverride','Emulation.setEmulatedMedia','Page.addScriptToEvaluateOnNewDocument','Page.removeScriptToEvaluateOnNewDocument',
 'Page.navigate','Page.reload','Runtime.evaluate','Runtime.callFunctionOn','Runtime.releaseObjectGroup']);
const events=new Set(['Page.loadEventFired','Runtime.exceptionThrown']);
const policies=new Map([
 ['QA_CDP_OPEN_TIMEOUT','none'],['QA_CDP_SOCKET_ERROR','none'],['QA_CDP_CLOSED','optional'],
 ['QA_CDP_TIMEOUT','command'],['QA_CDP_SEND','command'],['QA_CDP_PROTOCOL','command'],
 ['QA_CDP_EVENT','event'],['QA_CDP_INVALID_MESSAGE','optional'],['QA_CDP_INVALID_METHOD','none']
]);
function validMethod(code,method){
 switch(policies.get(code)){
  case 'none':return method===undefined;
  case 'optional':return method===undefined||commands.has(method);
  case 'command':return commands.has(method);
  case 'event':return events.has(method);
  default:return false;
 }
}
export function finishSaveTransportMarker(error,fixture,phase,checks){
 const {code,method}=error??{};
 if(!cases.has(fixture)||!phases.has(phase)||!Number.isSafeInteger(checks)||checks<0||checks>999||
    !validMethod(code,method))return null;
 return [marker,fixture,phase,code,method??'-',String(checks)].join(' ');
}
export function parseFinishSaveTransport(line){
 if(typeof line!=='string'||line.length>200)return null;
 const match=/^BF_FINISH_SAVE_TRANSPORT ([a-z-]+) ([a-z-]+) ([A-Z_]+) ([A-Za-z.]+|-) (0|[1-9]\d{0,2})$/.exec(line);
 if(!match)return null;
 const [,fixture,phase,code,rawMethod,n]=match,method=rawMethod==='-'?undefined:rawMethod,checks=Number(n);
 if(finishSaveTransportMarker({code,method},fixture,phase,checks)!==line)return null;
 return {fixture,phase,code,...(method?{method}:{}),checks};
}
export function createFinishSaveTransportEvidence(){
 let failure,invalid=false;
 const relevant=line=>line.startsWith(marker);
 function consume(line,channel){
  if(line.endsWith('\r'))line=line.slice(0,-1);
  if(!relevant(line))return;
  const parsed=parseFinishSaveTransport(line);
  if(channel!=='stderr'||!parsed||failure)invalid=true;
  else failure=parsed;
 }
 return {
  stream(channel){
   if(channel!=='stdout'&&channel!=='stderr')throw Error('Invalid diagnostic stream');
   let buffer='',discard=false,ended=false;
   return {
    push(chunk){
     if(ended)throw Error('Diagnostic stream ended');
     for(const c of String(chunk)){
      if(c==='\n'){if(!discard)consume(buffer,channel);buffer='';discard=false}
      else if(!discard){if(buffer.length<200)buffer+=c;else{if(relevant(buffer))invalid=true;buffer='';discard=true}}
     }
    },
    end(){if(ended)return;if(!discard&&relevant(buffer))invalid=true;ended=true;buffer='';discard=false}
   };
  },
  snapshot(){return invalid?{status:'invalid-diagnostic'}:failure?{status:'transport-failure',...failure}:undefined;}
 };
}
