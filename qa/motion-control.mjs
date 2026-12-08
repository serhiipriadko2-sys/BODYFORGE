// Browser-side action and host-side readiness wait for disposable motion QA.
// A disabled DOM button ignores click(); the call alone is not action evidence.
function dispatchMotionControl(selector){
  if(document.querySelector('[data-storage-status]'))return 'storage-blocked';
  const el=document.querySelector(selector);
  if(!el||!el.isConnected||document.visibilityState!=='visible')return 'not-ready';
  if(el.tagName!=='BUTTON'||typeof el.click!=='function')return 'invalid';
  if(el.disabled||el.matches(':disabled')||el.getAttribute('aria-disabled')==='true'||
      el.getClientRects().length===0)return 'not-ready';
  el.click();
  return 'clicked';
}
function fail(code,message){return Object.assign(Error(message),{code})}

// Poll only on a definite non-dispatch. Transport failures are ambiguous:
// never repeat a potentially delivered action, and never retry storage denial.
export async function clickMotionControl(evaluate,selector,{
  timeoutMs=5000,now=()=>performance.now(),delay=ms=>new Promise(resolve=>setTimeout(resolve,ms)),
}={}){
  const deadline=now()+timeoutMs;
  const expression='('+dispatchMotionControl.toString()+')('+JSON.stringify(selector)+')';
  while(now()<deadline){
    const status=await evaluate(expression);
    if(status==='clicked')return true;
    if(status==='storage-blocked')throw fail('QA_MOTION_STORAGE_BLOCKED','Motion control blocked by storage recovery');
    if(status!=='not-ready')throw fail('QA_MOTION_CONTROL_PROTOCOL','Unexpected motion control result');
    const remaining=deadline-now();
    if(remaining>0)await delay(Math.min(100,remaining));
  }
  throw fail('QA_MOTION_CONTROL_TIMEOUT','Motion control did not become ready');
}
