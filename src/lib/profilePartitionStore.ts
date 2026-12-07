import { createProfileDraft, isTransactionPrivateKey, normalizeRawSnapshot, sameRawSnapshot,
  type RawProfileSnapshot } from './profileTransactionSnapshot';
import { decodePartition, makePartitionState, partitionDelta, partitionRevision, samePartition,
  type PartitionState } from './profilePartitionLayout';
import { matchesLegacyTransactionPlan } from './profileTransactionMigration';
import { isIssuedCandidateCopy, type CandidateCopyPlan } from './profileTransactionCopy';
import type { ExperimentalProfileStore, TransactionRead, TransactionResult, DraftDecision } from './profileTransactionStore';
import type { WorkoutJournalPort } from './workoutJournal';
import { wrapPackedProfileStore, type PackedProfileStore } from './profilePackedAdapter';
import { CUTOVER_DATABASE, CUTOVER_KEY } from './profileCutoverMetadata';
import { FENCED_CUTOVER_VERSION } from './profileWriterVersionFence';
import { wrapProtectedCutoverStore, takeReservedBindingWritePlan, type ReservedBindingWritePlan, type ProtectedCutoverStore, recoveredMarkerMatches } from './profileRecoveryAnchorStore';
import type { RecoveryBinding } from './profileCutoverRecovery';

export const PARTITIONED_PROFILE_DB_PREFIX='bodyforge:experimental-profile:v2:';
export const PACKED_PROFILE_DB_PREFIX='bodyforge:experimental-profile:v3:';
const META='revision', ROWS='records', HEAD='head', WAIT_MS=5000;
type Failure=Extract<TransactionRead,{status:'unavailable'|'uninitialized'}>;
type Unavailable=Extract<Failure,{status:'unavailable'}>;
const unavailable=(reason:Unavailable['reason']='storage'):Unavailable=>({status:'unavailable',reason});
type OpenResult={status:'ready';db:IDBDatabase}|Failure;

/** Separate namespace, never upgrades or opens the v1 database. Empty layout
 * creation alone is not activation: a head and all rows must commit together. */
function openPartition(factory:IDBFactory,name:string,create:boolean,signal?:AbortSignal,version:1|2=1):Promise<OpenResult>{
  return new Promise(resolve=>{
    if(signal?.aborted){resolve(unavailable('cancelled-or-unknown'));return}
    let done=false,missing=false;
    const finish=(r:OpenResult)=>{
      if(done){if(r.status==='ready')r.db.close();return}
      done=true;clearTimeout(timer);signal?.removeEventListener('abort',cancel);resolve(r);
    };
    const cancel=()=>finish(unavailable('cancelled-or-unknown'));
    const timer=setTimeout(cancel,WAIT_MS);
    signal?.addEventListener('abort',cancel,{once:true});
    try{
      const req=factory.open(name,version);
      req.onblocked=()=>finish(unavailable());
      req.onerror=()=>finish(missing?{status:'uninitialized'}:unavailable());
      req.onupgradeneeded=event=>{
        if(done||signal?.aborted||version!==1||!create||event.oldVersion!==0||req.result.version!==version){
          missing=!done&&!signal?.aborted&&!create&&event.oldVersion===0;
          req.transaction?.abort();return;
        }
        try{req.result.createObjectStore(META);req.result.createObjectStore(ROWS,{keyPath:'key'})}
        catch{req.transaction?.abort()}
      };
      req.onsuccess=()=>{
        const db=req.result;db.onversionchange=()=>db.close();
        if(done||signal?.aborted||db.name!==name||db.version!==version||
          db.objectStoreNames.length!==2||!db.objectStoreNames.contains(META)||!db.objectStoreNames.contains(ROWS)){
          db.close();finish(unavailable());return;
        }
        finish({status:'ready',db});
      };
    }catch{finish(unavailable())}
  });
}

interface Plan<T>{result:T;next?:PartitionState}
/** Both object stores are in the same transaction scope. The complete logical
 * snapshot is still read/validated; only changed rows plus revision are written.
 * No external async work or digest calculation is performed inside a callback. */
async function runPartition<T>(factory:IDBFactory,name:string,create:boolean,write:boolean,
  plan:(state:PartitionState|null)=>Plan<T>,signal?:AbortSignal,version:1|2=1):Promise<T|Failure>{
  const opened=await openPartition(factory,name,create,signal,version);
  if(opened.status!=='ready')return opened;
  const {db}=opened;
  if(signal?.aborted){db.close();return unavailable('cancelled-or-unknown')}
  return new Promise(resolve=>{
    let tx:IDBTransaction|undefined,done=false,verified=false,planned:Plan<T>|undefined;
    let issue=unavailable();
    const finish=(r:T|Failure)=>{
      if(done)return;
      done=true;clearTimeout(timer);signal?.removeEventListener('abort',cancel);db.close();resolve(r);
    };
    const stop=(reason:Unavailable['reason'])=>{
      issue=unavailable(reason);try{tx?.abort()}catch{/* commit may already be in progress */}
      finish(issue);
    };
    const cancel=()=>stop('cancelled-or-unknown');
    const timer=setTimeout(cancel,WAIT_MS);
    signal?.addEventListener('abort',cancel,{once:true});
    try{
      tx=write?db.transaction([META,ROWS],'readwrite',{durability:'strict'}):db.transaction([META,ROWS],'readonly');
      tx.oncomplete=()=>finish(signal?.aborted?unavailable('cancelled-or-unknown'):
        planned&&verified?planned.result:unavailable('readback'));
      tx.onabort=()=>finish(issue);
      tx.onerror=()=>{issue=unavailable()};
      if(signal?.aborted||(write&&tx.durability!=='strict')){stop('storage');return}
      const meta=tx.objectStore(META),rows=tx.objectStore(ROWS);
      if(meta.keyPath!==null||meta.autoIncrement||meta.indexNames.length||
        rows.keyPath!=='key'||rows.autoIncrement||rows.indexNames.length){stop('invalid-record');return}
      const observe=(receive:(state:ReturnType<typeof decodePartition>)=>void)=>{
        // Count bounds precede cloning. Unknown extra head keys and orphaned
        // records without a head must never be treated as an empty database.
        const count=rows.count(),keys=meta.getAllKeys(undefined,2),head=meta.get(HEAD);
        count.onsuccess=()=>{
          if(done||signal?.aborted){cancel();return}
          if(count.result>100000){receive({status:'invalid'});return}
          const all=rows.getAll();
          all.onsuccess=()=>{
            if(done||signal?.aborted){cancel();return}
            try{
              const k=keys.result;
              if(k.length>1||(k.length===1&&k[0]!==HEAD)||
                (k.length===1&&head.result===undefined)||all.result.length!==count.result){
                receive({status:'invalid'});return;
              }
              receive(decodePartition(head.result,all.result));
            }catch{stop('invalid-operation')}
          };
        };
      };
      observe(observed=>{
        if(observed.status==='invalid'){stop('invalid-record');return}
        const before=observed.status==='ready'?observed.state:null;
        planned=plan(before);
        if(!planned.next){verified=true;return}
        if(!write||signal?.aborted){stop('invalid-operation');return}
        const next=planned.next,delta=partitionDelta(before?.entries??[],next.entries);
        for(const key of delta.removed)rows.delete(key);
        for(const row of delta.changed)rows.put(row);
        meta.put(next.head,HEAD);
        observe(check=>{
          if(check.status!=='ready'||!samePartition(next,check.state)){stop('readback');return}
          verified=true;
        });
      });
    }catch{stop('storage')}
  });
}

export interface PartitionedProfileStore extends ExperimentalProfileStore {
  readonly layout:'partitioned';
  initializeCopy(plan:CandidateCopyPlan,decision:'copy'|'cancel',signal?:AbortSignal):
    Promise<TransactionResult<null>|{status:'cancelled'|'invalid-plan'}>;
}
function partitionEngine(factory:IDBFactory,name:string,version:1|2=1){
  async function initializeEntries(entries:RawProfileSnapshot,allowPrivate:boolean,signal?:AbortSignal):Promise<TransactionResult<null>>{
    if(version!==1)return unavailable('invalid-operation');
    const seed=normalizeRawSnapshot(entries,'partitioned');
    if(!seed||(!allowPrivate&&seed.some(row=>isTransactionPrivateKey(row.key))))return unavailable('invalid-operation');
    if(signal?.aborted)return unavailable('cancelled-or-unknown');
    let generation:string;
    try{generation=crypto.randomUUID()}catch{return unavailable()}
    return runPartition<TransactionResult<null>>(factory,name,true,true,state=>{
      if(state)return {result:{status:'conflict',revision:partitionRevision(state.head)}};
      const next=makePartitionState(generation,0,seed);
      if(!next)return {result:unavailable('invalid-operation')};
      return {result:{status:'committed',revision:partitionRevision(next.head),changed:true,value:null},next};
    },signal,version);
  }
  const store:PartitionedProfileStore={
    databaseName:name,layout:'partitioned',
    read(signal){
      return runPartition<TransactionRead>(factory,name,false,false,state=>({
        result:state?{status:'ready',snapshot:{revision:partitionRevision(state.head),entries:state.entries}}:{status:'uninitialized'},
      }),signal,version);
    },
    initialize(entries,signal){return initializeEntries(entries,false,signal)},
    async initializeMigration(plan,current,decision,signal){
      if(decision!=='copy'||signal?.aborted)return {status:'cancelled'};
      if(!matchesLegacyTransactionPlan(plan,current))return {status:'stale-source'};
      return initializeEntries(plan.entries,true,signal);
    },
    async initializeCopy(plan,decision,signal){
      if(decision!=='copy'||signal?.aborted)return {status:'cancelled'};
      if(!isIssuedCandidateCopy(plan))return {status:'invalid-plan'};
      return initializeEntries(plan.entries,true,signal);
    },
    transact<T>(expectedRevision:string,operation:(draft:WorkoutJournalPort)=>DraftDecision<T>,signal?:AbortSignal){
      return runPartition<TransactionResult<T>>(factory,name,false,true,state=>{
        if(!state)return {result:{status:'uninitialized'}};
        const current=partitionRevision(state.head);
        if(current!==expectedRevision)return {result:{status:'conflict',revision:current}};
        const draft=createProfileDraft(state.entries,'partitioned'),decision=operation(draft);
        if(!decision||typeof decision.commit!=='boolean')throw Error('Synchronous decision required');
        if(!decision.commit)return {result:{status:'rejected',revision:current,value:decision.value}};
        const entries=draft.snapshot();
        if(sameRawSnapshot(entries,state.entries))return {result:{status:'committed',revision:current,changed:false,value:decision.value}};
        if(state.head.sequence>=Number.MAX_SAFE_INTEGER)throw Error('Revision exhausted');
        const next=makePartitionState(state.head.generation,state.head.sequence+1,entries);
        if(!next)throw Error('Invalid partition');
        return {result:{status:'committed',revision:partitionRevision(next.head),changed:true,value:decision.value},next};
      },signal,version);
    },
  };
  return {store,initializeEntries};
}
/** Internal recovery inspection only. Does not create, upgrade or expose
 * the version-two physical writer. Callers must check reserved generation. */
export function readFencedCutoverPartition(factory:IDBFactory,signal?:AbortSignal):Promise<TransactionRead>{
  return partitionEngine(factory,CUTOVER_DATABASE,FENCED_CUTOVER_VERSION).store.read(signal);
}

/** Internal one-shot CAS; does not initialize, expose a generic version-two
 * writer, or change any wallet/evidence row. Exact physical preimage and
 * the complete readback are compared in the strict transaction. */
export function applyReservedBindingWritePlan(factory:IDBFactory,plan:ReservedBindingWritePlan,signal?:AbortSignal):
  Promise<TransactionResult<null>>{
  const p=takeReservedBindingWritePlan(factory,plan);
  if(!p||signal?.aborted)return Promise.resolve(unavailable(signal?.aborted?'cancelled-or-unknown':'invalid-operation'));
  const delta=partitionDelta(p.before.entries,p.after.entries);
  if(p.before.head.sequence!==0||p.after.head.sequence!==1||p.before.head.generation!==p.after.head.generation||
    plan.revision!==partitionRevision(p.before.head)||delta.removed.length||delta.changed.length!==1||delta.changed[0].key!==CUTOVER_KEY)
    return Promise.resolve(unavailable('invalid-operation'));
  return runPartition<TransactionResult<null>>(factory,CUTOVER_DATABASE,false,true,state=>{
    if(!state)return {result:{status:'uninitialized'}};
    if(!samePartition(state,p.before))return {result:{status:'conflict',revision:partitionRevision(state.head)}};
    return {result:{status:'committed',revision:partitionRevision(p.after.head),changed:true,value:null},next:p.after};
  },signal,FENCED_CUTOVER_VERSION);
}

function validNamespace(namespace:string){
  if(!/^[a-z0-9][a-z0-9-]{0,63}$/.test(namespace))throw Error('Invalid partitioned namespace');
}
export function createPartitionedProfileStore(factory:IDBFactory,namespace:string):PartitionedProfileStore {
  validNamespace(namespace);
  return partitionEngine(factory,PARTITIONED_PROFILE_DB_PREFIX+namespace).store;
}
/** V3 has a distinct database name and tagged physical rows. Never opens,
 * upgrades, or automatically migrates a v1/v2 or legacy owner database. */
export function createPackedProfileStore(factory:IDBFactory,namespace:string):PackedProfileStore {
  validNamespace(namespace);
  const backing=partitionEngine(factory,PACKED_PROFILE_DB_PREFIX+namespace);
  return wrapPackedProfileStore(backing.store,backing.initializeEntries);
}

// Internal runtime brand: the recovery wrapper cannot be attached to a
// historical version-one store, or to a caller-supplied structural lookalike.
const protectedBackings=new WeakMap<object,IDBFactory>();
export function isProtectedCutoverBacking(value:object,factory:IDBFactory):boolean{
  return protectedBackings.get(value)===factory;
}

/** Opens only an already-fenced, existing cutover wallet. No seed/upgrade
 * operation is exposed, and every mutation passes the recovery coordinator. */
export function createProtectedCutoverStore(factory:IDBFactory,binding:RecoveryBinding,strictBrowser=false):ProtectedCutoverStore{
  const stable=Object.freeze({origin:binding.origin,retirement:binding.retirement});
  const backing=partitionEngine(factory,CUTOVER_DATABASE,FENCED_CUTOVER_VERSION);
  const packed=wrapPackedProfileStore(backing.store,backing.initializeEntries,stable.origin,
    ()=>recoveredMarkerMatches(factory,stable,strictBrowser));
  protectedBackings.set(packed,factory);
  return wrapProtectedCutoverStore(factory,packed,stable,strictBrowser);
}
