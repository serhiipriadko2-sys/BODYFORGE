// QA-only. Two independent settled observations are mandatory.
// Once the first has succeeded, only an explicitly busy read lock is transient.
// A mismatch or unavailable probe is never retried into success.
export async function confirmCreatedReceipt(probe,{
  timeoutMs=30000,intervalMs=150,now=()=>performance.now(),
  sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms)),
}={}){
  if(!Number.isFinite(timeoutMs)||timeoutMs<=0||!Number.isFinite(intervalMs)||intervalMs<=0)
    throw new TypeError('Invalid receipt observation budget');
  const end=now()+timeoutMs;
  let confirmed=false;
  while(now()<end){
    const state=await probe();
    if(!['settled','write-busy','unsettled'].includes(state))
      throw new Error('Invalid receipt observation');
    if(now()>=end)break;
    if(state==='settled'){
      if(confirmed)return true;
      confirmed=true;
      continue;
    }
    if(confirmed&&state!=='write-busy')return false;
    await sleep(Math.min(intervalMs,Math.max(0,end-now())));
  }
  throw Object.assign(Error('TIMEOUT synthetic fighter receipt settled'),{code:'QA_READINESS_TIMEOUT'});
}
