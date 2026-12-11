// QA-only observation. This never repairs a receipt, changes a request result,
// delays a callback deliberately, or emits profile bytes or storage values.
export function installCreationRevisionTrace(deps=globalThis,captureInventory=false) {
  const target='bodyforge:legacy-profile-revision:v1', events=[], undo=[];
  const connections=new WeakMap(), transactionNotes=new WeakMap(), getRequests=new WeakMap(), limit=40, deadline=5000;
  const factory=deps.indexedDB, nativeOpen=factory.open;
  let next=0, nextTransaction=0, dropped=0, enabled=true;
  const now=()=>deps.performance.now();
  // Observe only calls preceding the first app revision open. This is native
  // timing evidence, not proof of which authority branch accepted the result.
  let inventoryAvailable=false,inventoryCalls=0,inventoryFirst;
  function inventoryElapsed(start){
    try{const duration=now()-start;return Number.isFinite(duration)&&duration>=0?Math.min(120000,Math.floor(duration)):null;}
    catch{return null;}
  }
  function inventorySnapshot(){
    if(!inventoryAvailable)return {state:'unknown'};
    if(!inventoryCalls)return {state:'not-started'};
    if(inventoryCalls>1)return {state:'multiple'};
    if(!inventoryFirst||inventoryFirst.state==='unknown')return {state:'unknown'};
    const elapsedMs=inventoryFirst.state==='pending'?inventoryElapsed(inventoryFirst.start):inventoryFirst.elapsedMs;
    return elapsedMs===null?{state:'unknown'}:{state:inventoryFirst.state,elapsedMs};
  }
  function note(id,phase,start,extra={}) {
    if(!enabled)return;
    try{
      const elapsedMs=Math.min(120000,Math.max(0,Math.round(now()-start)));
      if(events.length===limit){dropped++;return;}
      const event={id,phase,elapsedMs,...extra};
      events.push(event);
      return event;
    }catch{/* Observations must not change the application's result. */}
  }
  const listen=(target,type,listener)=>{
    try{target?.addEventListener(type,listener,{once:true});}catch{/* No authority from a missing observation. */}
  };
  function wrap(object,key,make) {
    const descriptor=Object.getOwnPropertyDescriptor(object,key), original=object[key];
    if(typeof original!=='function')throw Error('Missing trace surface');
    const replacement=make(original);
    Object.defineProperty(object,key,{configurable:true,writable:true,value:replacement,
      enumerable:descriptor?.enumerable??false});
    undo.push(()=>{
      if(object[key]!==replacement)return false;
      if(descriptor)Object.defineProperty(object,key,descriptor);else delete object[key];
      return true;
    });
  }
  const knownStore=db=>{
    try{return db.objectStoreNames.contains('revision')===true?'present':'missing';}catch{return 'unknown';}
  };
  function restore(){
    enabled=false;
    let ok=true;
    for(const action of undo.splice(0).reverse())try{if(!action())ok=false;}catch{ok=false;}
    return ok;
  }
  try{
    if(captureInventory&&typeof factory.databases==='function'){
      wrap(factory,'databases',original=>function(...args){
        if(!enabled||next!==0)return Reflect.apply(original,this,args);
        inventoryCalls=Math.min(2,inventoryCalls+1);
        if(inventoryCalls!==1)return Reflect.apply(original,this,args);
        let start;
        try{start=now();}catch{/* Keep native invocation authoritative. */}
        inventoryFirst={start,state:Number.isFinite(start)?'pending':'unknown'};
        function finish(state){
          if(!enabled||inventoryFirst.state!=='pending')return;
          const elapsedMs=inventoryElapsed(start);
          inventoryFirst.state=elapsedMs===null?'unknown':state;
          inventoryFirst.elapsedMs=elapsedMs;
        }
        let result;
        try{result=Reflect.apply(original,this,args);}catch(error){finish('threw');throw error;}
        try{result.then(()=>finish('fulfilled'),()=>finish('rejected'));}
        catch{inventoryFirst.state='unknown';}
        return result;
      });
      inventoryAvailable=true;
    }
    wrap(deps.indexedDB,'open',original=>function(...args){
      if(!enabled||args[0]!==target)return Reflect.apply(original,this,args);
      const id=++next,start=now();
      note(id,'open-start',start);
      let req;
      try{req=Reflect.apply(original,this,args);}catch(error){note(id,'open-throw',start);throw error;}
      listen(req,'upgradeneeded',()=>{
        note(id,'upgrade',start);
        for(const [type,phase] of [['complete','upgrade-complete'],['abort','upgrade-abort'],['error','upgrade-error']])
          listen(req.transaction,type,()=>note(id,phase,start));
      });
      listen(req,'blocked',()=>note(id,'open-blocked',start));
      listen(req,'error',()=>note(id,'open-error',start));
      listen(req,'success',()=>{
        try{
          const db=req.result;
          connections.set(db,{id,start});
          note(id,'open-success',start,{store:knownStore(db),atOrBeyondBudget:now()-start>=deadline});
        }catch{note(id,'open-observation-failed',start);}
      });
      return req;
    });
    wrap(deps.IDBDatabase.prototype,'transaction',original=>function(...args){
      const ctx=connections.get(this);
      if(!enabled||!ctx)return Reflect.apply(original,this,args);
      const {id,start}=ctx, transactionId=++nextTransaction;
      const entry=note(id,'transaction-start',start,{transactionId,mode:args[1]==='readwrite'?'readwrite':args[1]==='readonly'||args[1]===undefined?'readonly':'other'});
      let tx;
      try{tx=Reflect.apply(original,this,args);}catch(error){note(id,'transaction-throw',start,{transactionId});throw error;}
      if(entry)transactionNotes.set(tx,entry);
      for(const [type,phase] of [['complete','transaction-complete'],['abort','transaction-abort'],['error','transaction-error']])
        listen(tx,type,()=>note(id,phase,start,{transactionId}));
      return tx;
    });
    // Native transaction mode is not the requested operation: the app can
    // deliberately use readwrite/strict even for a receipt get. Observe only
    // the attempted method and an explicit abort invocation, never arguments.
    // At the first abort, one unambiguous get can expose readyState/error only.
    for(const kind of ['get','put'])wrap(deps.IDBObjectStore.prototype,kind,original=>function(...args){
      let tx, observedGet;
      try{
        tx=this.transaction;
        const entry=enabled&&transactionNotes.get(tx);
        if(entry&&this.name==='revision'){
          entry.requestKind=entry.requestKind&&entry.requestKind!==kind?'mixed':kind;
          if(kind==='get'&&!getRequests.has(tx)&&!entry.abortCalled){
            observedGet={request:undefined};getRequests.set(tx,observedGet);
          }else{
            getRequests.set(tx,null);
            delete entry.getAtAbort;
          }
        }
      }catch{/* Observations cannot interfere with native calls. */}
      const request=Reflect.apply(original,this,args);
      try{
        if(observedGet&&getRequests.get(tx)===observedGet)observedGet.request=request;
      }catch{/* Preserve the native return value. */}
      return request;
    });
    wrap(deps.IDBTransaction.prototype,'abort',original=>function(...args){
      try{
        const entry=enabled&&transactionNotes.get(this);
        if(entry&&entry.abortCalled!==true){
          entry.abortCalled=true;
          const request=getRequests.get(this)?.request;
          // Observe before native abort can alter request state. No result or
          // exception content is retained; missing/ambiguous evidence stays absent.
          if(entry.requestKind==='get'&&request?.readyState==='pending')entry.getAtAbort='pending';
          else if(entry.requestKind==='get'&&request?.readyState==='done'){
            const error=request.error;
            if(error===null)entry.getAtAbort='ready';
            else if(typeof error==='object')entry.getAtAbort='error';
          }
        }
      }catch{/* The original abort must still run once. */}
      return Reflect.apply(original,this,args);
    });
    wrap(deps.IDBDatabase.prototype,'close',original=>function(...args){
      const ctx=connections.get(this);
      if(ctx)note(ctx.id,'close',ctx.start);
      return Reflect.apply(original,this,args);
    });
  }catch(error){restore();throw error;}
  // A separate QA receipt read must not become the app's latest observed open.
  // Bypass only this observer, only for the fixed receipt DB, and preserve the
  // native receiver. Never suspend the global trace across an asynchronous task.
  const openReceiptProbe=()=>{
    if(!enabled)throw Error('Inactive revision trace');
    return Reflect.apply(nativeOpen,factory,[target,1]);
  };
  return {snapshot:()=>({schemaVersion:1,events:events.map(e=>({...e})),dropped,...(captureInventory?{inventory:inventorySnapshot()}:{})}),restore,openReceiptProbe};
}
/** Compact, bounded view of the latest observed open. A reached budget is an
 * observation, not proof that the application's timer actually fired. */
export function summarizeCreationRevisionTrace(trace) {
  if(trace?.schemaVersion!==1||trace.dropped!==0||!Array.isArray(trace.events)||trace.events.length>40)
    return {revision:'unknown'};
  const events=trace.events;
  const last=events.findLast(e=>e?.phase==='open-start');
  if(!last)return {revision:events.length===0?'not-started':'unknown'};
  if(!Number.isInteger(last.id)||last.id<1)return {revision:'unknown'};
  // All fields in this summary must describe the same request. A delayed
  // callback from an older connection cannot settle a newer open.
  const request=events.filter(e=>e?.id===last.id);
  let revision='open-started',txBoundary;
  const phases={'open-start':'open-started',upgrade:'open-upgrade','open-success':'open-ok',
    'open-blocked':'open-blocked','open-error':'open-error','open-throw':'open-threw',
    'open-observation-failed':'unknown'};
  for(const event of request){
    if(Object.hasOwn(phases,event?.phase))revision=phases[event.phase];
  }
  const transactions=request.filter(e=>e.phase==='transaction-start');
  const latest=transactions.at(-1);
  if(latest){
    const mode=latest.mode==='readwrite'?'write':latest.mode==='readonly'?'read':'unknown';
    const txPhases={'transaction-start':'started','transaction-complete':'ok','transaction-abort':'abort',
      'transaction-error':'error','transaction-throw':'threw'};
    if(!Number.isInteger(latest.transactionId)||latest.transactionId<1||
       transactions.filter(e=>e.transactionId===latest.transactionId).length!==1||mode==='unknown'){
      revision='unknown';
    }else{
      // The label describes the native transaction mode, not the business
      // operation or its receipt. Only this transaction's own callbacks count.
      revision=mode+'-started';
      let terminal;
      for(const event of request.slice(request.indexOf(latest)+1)){
        if(event.transactionId===latest.transactionId&&Object.hasOwn(txPhases,event.phase)){
          revision=mode+'-'+txPhases[event.phase];
          // A cancelable request error can bubble before commit or abort.
          // Only a terminal event (or synchronous transaction throw) ends the timing boundary.
          if(['transaction-complete','transaction-abort','transaction-throw'].includes(event.phase))terminal=event;
        }
      }
      const observedKind=['get','put','mixed'].includes(latest.requestKind);
      if(terminal&&(observedKind||latest.abortCalled===true)&&
        Number.isInteger(latest.elapsedMs)&&Number.isInteger(terminal.elapsedMs)&&
        latest.elapsedMs>=0&&terminal.elapsedMs>=latest.elapsedMs&&terminal.elapsedMs<=120000){
        txBoundary={txOp:observedKind?latest.requestKind:'unseen',
          txMs:terminal.elapsedMs-latest.elapsedMs,txAbort:latest.abortCalled===true?'called':'not-seen'};
        if(terminal.phase==='transaction-abort'&&latest.requestKind==='get'&&latest.abortCalled===true&&
          ['pending','ready','error'].includes(latest.getAtAbort))txBoundary.txGetAtAbort=latest.getAtAbort;
      }
    }
  }
  const success=request.find(e=>e.phase==='open-success');
  if(!success||!Number.isInteger(success.elapsedMs)||success.elapsedMs<0||success.elapsedMs>120000||
     !['present','missing','unknown'].includes(success.store)||typeof success.atOrBeyondBudget!=='boolean')return {revision};
  return {revision,openMs:success.elapsedMs,openBudget:success.atOrBeyondBudget?'reached':'within',
    openStore:success.store,openTransactions:transactions.length,
    openClosed:request.some(e=>e.phase==='close')?'yes':'no',...txBoundary};
}
