// QA-only, per-document trace. It never requests another lock or reads wallet bytes.
export function installProfileLockTrace(deps=globalThis) {
  const locks=deps.navigator.locks,key='bodyforge:pilot:v1:write';
  const descriptor=Object.getOwnPropertyDescriptor(locks,'request'),original=locks.request;
  if(typeof original!=='function')throw Error('Missing lock manager');
  const events=[],live=new Map(),limit=64;
  let sequence=0,dropped=0,liveOverflow=false,enabled=true;
  const now=()=>deps.performance.now();
  function elapsed(start){return Math.min(120000,Math.max(0,Math.round(now()-start)))}
  function note(id,phase,kind,start,sites){
    if(!enabled)return;
    try{
      if(events.length===limit){events.shift();dropped++;}
      events.push({id,phase,kind,elapsedMs:elapsed(start),...(sites?.length?{sites}:{})});
    }catch{/* Observations never change lock authority. */}
  }
  function caller(){
    // Only same-origin hashed production asset locations, never raw stacks,
    // query strings, client IDs, or arbitrary DOM text.
    const sites=[];
    try{
      const origin=deps.location.origin;
      for(const line of String(new Error().stack||'').split('\n')){
        const index=line.indexOf(origin+'/assets/');
        if(index<0)continue;
        const match=/^\/assets\/([\w-]{1,100}\.js):(\d{1,8}):(\d{1,8})(?:\)|$)/.exec(line.slice(index+origin.length));
        if(match)sites.push(match[1]+':'+match[2]+':'+match[3]);
        if(sites.length===3)break;
      }
    }catch{}
    return sites;
  }
  const replacement=function(...args){
    if(!enabled||args[0]!==key||typeof args.at(-1)!=='function')return Reflect.apply(original,this,args);
    const options=args.length===3?args[1]:null,cb=args.at(-1);
    const kind=options?.ifAvailable===true?'probe':options?.signal?'queued':'direct';
    const id=++sequence,start=now(),sites=caller();
    if(live.size<limit)live.set(id,{id,kind,start,sites,phase:'requested'});
    else liveOverflow=true;
    note(id,'requested',kind,start,sites);
    args[args.length-1]=function(lock){
      const phase=lock?'granted':'unavailable',row=live.get(id);
      if(row)row.phase=phase;
      note(id,phase,kind,start);
      return Reflect.apply(cb,this,arguments);
    };
    let result;
    try{result=Reflect.apply(original,this,args);}
    catch(error){live.delete(id);note(id,'threw',kind,start);throw error;}
    // Observe the native promise, return the original unchanged.
    Promise.resolve(result).then(
      ()=>{live.delete(id);note(id,'fulfilled',kind,start);},
      ()=>{live.delete(id);note(id,options?.signal?.aborted?'aborted':'rejected',kind,start);}
    );
    return result;
  };
  Object.defineProperty(locks,'request',{configurable:true,writable:true,value:replacement,
    enumerable:descriptor?.enumerable??false});
  return {
    snapshot:()=>({schemaVersion:1,dropped,liveOverflow,events:events.map(e=>({...e, ...(e.sites?{sites:[...e.sites]}:{})})),
      live:[...live.values()].map(({start,sites,...row})=>({...row,sites:[...sites],elapsedMs:elapsed(start)}))}),
    restore(){
      enabled=false;
      if(locks.request!==replacement)return false;
      if(descriptor)Object.defineProperty(locks,'request',descriptor);else delete locks.request;
      return true;
    }
  };
}
