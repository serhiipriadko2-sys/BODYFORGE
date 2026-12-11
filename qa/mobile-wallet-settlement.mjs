// QA-only settlement. An unlocked observation is a readiness hint, not a
// receipt. Do not contend for the exclusive wallet lock before the postimage
// is visible; still require the independent exact receipt before PASS.
export async function waitForMobileWallet(observe,probe,{
  timeoutMs=20000,intervalMs=150,now=()=>performance.now(),
  sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms)),
}={}){
  if(!Number.isFinite(timeoutMs)||timeoutMs<=0||!Number.isFinite(intervalMs)||intervalMs<=0)
    throw new TypeError('Invalid mobile wallet observation budget');
  const end=now()+timeoutMs;
  let status='probe-unavailable',context;
  while(now()<end){
    context=await observe();
    if(now()>=end)break;
    if(context?.wallet==='after'&&context.view==='ready'&&context.issue==='none'){
      const result=await probe();
      if(now()>=end){status=result==='settled'?'probe-unavailable':result;break;}
      if(result==='settled')return {settled:true,status:result,context};
      status=result;
    }else{
      status=context?.wallet==='unavailable'||context?.wallet==='after'||!context?'probe-unavailable':'wallet-mismatch';
    }
    const remaining=end-now();
    if(remaining>0)await sleep(Math.min(intervalMs,remaining));
  }
  return {settled:false,status,context};
}

// The refusal proof is sequential and never replays the attempted purchase.
// Its callbacks must throw on unverified evidence. Preserve the original
// error even if best-effort diagnostic collection itself fails.
export async function verifyMobileWalletRefusal({review,wallet,receipt,report}){
  let status='refusal-review-unconfirmed';
  try {
    await review();
    status='refusal-wallet-unconfirmed';
    await wallet();
    status='refusal-receipt-unconfirmed';
    await receipt();
  } catch(error) {
    try { await report(status); } finally { throw error; }
  }
}

/** Collect and restore only the disposable document's installed observer.
 * Serialized into the owned browser; keep this function self-contained. */
export async function collectMobileWalletTrace(scope=globalThis){
  const trace=scope.__bfMobileWalletTrace;
  if(!trace)return null;
  let result,queue=null,restored=false;
  try{
    result=trace.snapshot();
    queue=await trace.queue();
  }finally{
    try{restored=trace.restore();}
    finally{delete scope.__bfMobileWalletTrace;}
  }
  return {...result,queue,restored};
}

/** Cleanup uncertainty cannot turn a semantic failure into a transport retry. */
export async function runWithMobileWalletTraceCleanup(operation,cleanup,report){
  let failed=false;
  try{return await operation();}
  catch(error){failed=true;throw error;}
  finally{
    try{await cleanup();}
    catch(error){
      try{report();}catch{/* Preserve the original operation or cleanup error. */}
      if(!failed)throw error;
    }
  }
}
