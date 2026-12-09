/** Observe only the app's queued exclusive wallet lock in disposable QA.
 * The native request promise and callback result remain authoritative.
 * Never record client IDs, wallet data, arbitrary lock names or error text. */
export function installMobileLockTrace(deps=globalThis){
  const locks=deps.navigator?.locks;
  const unknown=()=>({lock:'unknown'});
  if(typeof locks?.request!=='function')return {snapshot:unknown,restore:()=>true};
  const key='request',descriptor=Object.getOwnPropertyDescriptor(locks,key),original=locks[key];
  let active=true,count=0,latest,restoreResult=false;
  function observe(record,state){
    if(!active)return;
    try{
      const elapsed=deps.performance.now()-record.start;
      if(!Number.isFinite(elapsed)||elapsed<0){record.state='unknown';return;}
      record.state=typeof state==='function'?state(elapsed):state;
      record.waitMs=Math.min(120000,Math.floor(elapsed));
      record.end=record.start+elapsed;
    }catch{record.state='unknown';}
  }
  function replacement(...args){
    const options=args[1],callback=args[2];
    // Exclude the read-only QA ifAvailable probes and unrelated native callers.
    if(!active||args[0]!=='bodyforge:pilot:v1:write'||args.length!==3||
      options?.mode!=='exclusive'||!options.signal||options.ifAvailable||typeof callback!=='function')
      return Reflect.apply(original,this,args);
    let start;
    try{start=deps.performance.now();}catch{return Reflect.apply(original,this,args);}
    const record={start,state:'pending'};latest=record;count=Math.min(2,count+1);
    args[2]=function(...values){
      observe(record,elapsed=>!values[0]?'unknown':options.signal.aborted?'grant-after-abort':
        elapsed>=10000?'grant-budget-reached':'granted');
      return Reflect.apply(callback,this,values);
    };
    let result;
    try{result=Reflect.apply(original,this,args);}
    catch(error){observe(record,'request-threw');throw error;}
    // Observers cannot substitute the original promise, replay a request,
    // change its rejection, or release a lock while its callback still runs.
    try{result.then(()=>{
      if(record.state==='pending')observe(record,'unknown');
    },()=>{
      if(record.state==='pending')observe(record,()=>options.signal.aborted?'aborted-before-grant':'rejected-before-grant');
    });}catch{/* No authority from missing observation. */}
    return result;
  }
  Object.defineProperty(locks,key,{value:replacement,writable:true,configurable:true,enumerable:descriptor?.enumerable??false});
  return {
    interval(){
      const origin=deps.performance.timeOrigin;
      return count===1&&Number.isFinite(origin)&&Number.isFinite(latest.end)&&latest.state!=='unknown'
        ?{start:origin+latest.start,end:origin+latest.end}:null;
    },
    snapshot(){
      if(count===0)return {lock:'not-started'};
      if(count>1)return {lock:'multiple'};
      return {lock:latest.state,...(Number.isInteger(latest.waitMs)&&latest.state!=='unknown'?{lockWaitMs:latest.waitMs}:{})};
    },
    restore(){
      if(!active)return restoreResult;
      active=false;
      if(locks[key]!==replacement)return false;
      if(descriptor)Object.defineProperty(locks,key,descriptor);else delete locks[key];
      restoreResult=locks[key]===original;return restoreResult;
    },
  };
}

const untimed=new Set(['unknown','not-started','multiple','pending']);
const timed=new Set(['granted','grant-after-abort','grant-budget-reached','aborted-before-grant','rejected-before-grant','request-threw']);
/** A numeric observation starts at native request(), not the app timer.
 * "multiple" deliberately refuses to assign an overlapping request to an action. */
export function validMobileLockBoundary(value){
  if(untimed.has(value?.lock))return value.lockWaitMs===undefined;
  return timed.has(value?.lock)&&Number.isInteger(value.lockWaitMs)&&value.lockWaitMs>=0&&value.lockWaitMs<=120000&&
    (value.lock!=='granted'||value.lockWaitMs<10000)&&(value.lock!=='grant-budget-reached'||value.lockWaitMs>=10000);
}
export function summarizeMobileLockTrace(value){
  if(!validMobileLockBoundary(value))return {lock:'unknown'};
  return {lock:value.lock,...(value.lockWaitMs===undefined?{}:{lockWaitMs:value.lockWaitMs})};
}
