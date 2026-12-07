// Isolated writer-version barrier. Not wired to gameplay or recovery activation.
// The only durable change is the IDB version. No wallet rows are rewritten.
import {CUTOVER_DATABASE} from './profileCutoverMetadata';
import {handoverOrigin} from './profileAuthority';
import {inspectCutoverRecovery,type RecoveryBinding} from './profileCutoverRecovery';
import {decodePartition,partitionRevision,samePartition,type PartitionState} from './profilePartitionLayout';
import {unpackProfileRows} from './profilePackedRows';
import {sameRawSnapshot} from './profileTransactionSnapshot';
import type {TransactionSnapshot} from './profileTransactionStore';

const META='revision',ROWS='records',HEAD='head',WAIT_MS=5000;
export const FENCED_CUTOVER_VERSION=2;
type Reason='cancelled'|'binding'|'invalid-plan'|'missing'|'version'|'blocked'|
  'storage'|'invalid-record'|'conflict'|'unknown';
type Blocked={status:'blocked';reason:Reason};
const blocked=(reason:Reason):Blocked=>({status:'blocked',reason});
type Observed={status:'observed';state:PartitionState};
type FenceObservation=Observed|Blocked;
export interface WriterFencePlan {readonly kind:'writer-version-fence';readonly revision:string;readonly origin:string}
interface Issued {factory:IDBFactory;binding:RecoveryBinding;physical:PartitionState;logical:TransactionSnapshot}
const issued=new WeakMap<WriterFencePlan,Issued>();
const currentOrigin=(origin:string)=>typeof location!=='undefined'&&location.origin===origin&&handoverOrigin(origin);

function layoutMatches(db:IDBDatabase){
  return db.name===CUTOVER_DATABASE&&db.objectStoreNames.length===2&&
    db.objectStoreNames.contains(META)&&db.objectStoreNames.contains(ROWS);
}

/** Read the complete bounded physical state while the transaction is active.
 * The upgrade callback cannot await a codec or any external asynchronous work. */
function observe(tx:IDBTransaction,accept:(result:FenceObservation)=>void){
  try{
    const meta=tx.objectStore(META),rows=tx.objectStore(ROWS);
    if(meta.keyPath!==null||meta.autoIncrement||meta.indexNames.length||
      rows.keyPath!=='key'||rows.autoIncrement||rows.indexNames.length){
      accept(blocked('invalid-record'));return;
    }
    const keys=meta.getAllKeys(undefined,2),head=meta.get(HEAD),count=rows.count();
    count.onsuccess=()=>{
      if(count.result>100000){accept(blocked('invalid-record'));return}
      try{
        const all=rows.getAll();
        all.onsuccess=()=>{
          try{
            if(keys.result.length!==1||keys.result[0]!==HEAD||head.result===undefined||
              all.result.length!==count.result){accept(blocked('invalid-record'));return}
            const decoded=decodePartition(head.result,all.result);
            accept(decoded.status==='ready'?{status:'observed',state:decoded.state}:blocked('invalid-record'));
          }catch{accept(blocked('invalid-record'))}
        };
      }catch{accept(blocked('storage'))}
    };
  }catch{accept(blocked('storage'))}
}

/** An observation never creates or upgrades a database. */
function readPhysical(factory:IDBFactory,version:1|2,signal?:AbortSignal):Promise<FenceObservation>{
  return new Promise(resolve=>{
    if(signal?.aborted){resolve(blocked('cancelled'));return}
    let done=false,db:IDBDatabase|undefined,tx:IDBTransaction|undefined,missing=false,wrongVersion=false;
    const finish=(r:FenceObservation)=>{
      if(done)return;
      done=true;clearTimeout(timer);signal?.removeEventListener('abort',cancel);db?.close();resolve(r);
    };
    const cancel=()=>{try{tx?.abort()}catch{/* read-only */}finish(blocked('cancelled'))};
    const timer=setTimeout(()=>{try{tx?.abort()}catch{/* read-only */}finish(blocked('storage'))},WAIT_MS);
    signal?.addEventListener('abort',cancel,{once:true});
    try{
      const req=factory.open(CUTOVER_DATABASE,version);
      req.onblocked=()=>finish(blocked('blocked'));
      req.onupgradeneeded=e=>{
        missing=e.oldVersion===0;wrongVersion=!missing;req.transaction?.abort();
      };
      req.onerror=()=>finish(blocked(missing?'missing':wrongVersion||req.error?.name==='VersionError'?'version':'storage'));
      req.onsuccess=()=>{
        db=req.result;db.onversionchange=()=>db?.close();
        if(done||signal?.aborted){db.close();finish(blocked('cancelled'));return}
        if(db.version!==version||!layoutMatches(db)){finish(blocked('invalid-record'));return}
        try{
          tx=db.transaction([META,ROWS],'readonly');
          let result:FenceObservation=blocked('storage');
          tx.oncomplete=()=>finish(signal?.aborted?blocked('cancelled'):result);
          tx.onabort=()=>finish(blocked('storage'));
          observe(tx,r=>{result=r});
        }catch{finish(blocked('storage'))}
      };
    }catch{finish(blocked('storage'))}
  });
}

/** Issue only an in-memory plan for an exact, validated active checkpoint.
 * The caller still needs a reviewed coordinator; no UI or automatic call. */
export async function planWriterVersionFence(factory:IDBFactory,json:string,binding:RecoveryBinding,
  decision:'fence'|'cancel',signal?:AbortSignal):Promise<{status:'planned';plan:WriterFencePlan}|Blocked>{
  if(decision!=='fence'||signal?.aborted)return blocked('cancelled');
  try{
    const stableBinding=Object.freeze({origin:binding.origin,retirement:binding.retirement});
    if(!currentOrigin(stableBinding.origin))return blocked('binding');
    const checked=await inspectCutoverRecovery(json,stableBinding,signal);
    if(signal?.aborted)return blocked('cancelled');
    if(checked.status!=='inspected')return blocked('binding');
    const physical=await readPhysical(factory,1,signal);
    if(physical.status!=='observed')return physical;
    const entries=await unpackProfileRows(physical.state.entries,signal);
    if(signal?.aborted)return blocked('cancelled');
    if(partitionRevision(physical.state.head)!==checked.snapshot.revision||!sameRawSnapshot(entries,checked.snapshot.entries))
      return blocked('conflict');
    const plan=Object.freeze({kind:'writer-version-fence' as const,revision:checked.snapshot.revision,origin:stableBinding.origin});
    issued.set(plan,{factory,binding:stableBinding,physical:physical.state,logical:checked.snapshot});
    return {status:'planned',plan};
  }catch{return blocked(signal?.aborted?'cancelled':'invalid-record')}
}

/** Compare-and-fence inside the exclusive upgrade transaction. If an old
 * connection will not close, refuse; a later upgradeneeded must abort. */
function upgrade(factory:IDBFactory,expected:PartitionState,signal?:AbortSignal,guard=()=>true):Promise<{status:'upgraded'}|Blocked>{
  return new Promise(resolve=>{
    if(signal?.aborted){resolve(blocked('cancelled'));return}
    let done=false,tx:IDBTransaction|undefined,matched=false,reason:Reason='storage';
    const finish=(r:{status:'upgraded'}|Blocked)=>{
      if(done)return;
      done=true;clearTimeout(timer);signal?.removeEventListener('abort',cancel);resolve(r);
    };
    const stop=(why:Reason)=>{
      reason=why;
      try{tx?.abort()}catch{/* version transition may already have committed */}
      finish(blocked(why));
    };
    const cancel=()=>stop(tx?'unknown':'cancelled');
    const timer=setTimeout(()=>stop(tx?'unknown':'blocked'),WAIT_MS);
    signal?.addEventListener('abort',cancel,{once:true});
    try{
      const req=factory.open(CUTOVER_DATABASE,FENCED_CUTOVER_VERSION);
      req.onblocked=()=>stop('blocked');
      req.onerror=()=>finish(blocked(reason));
      req.onupgradeneeded=e=>{
        tx=req.transaction??undefined;
        if(!tx)return stop('unknown');
        if(done||signal?.aborted||!guard()){if(!done)stop('binding');else try{tx.abort()}catch{/* unknown */}return}
        if(e.oldVersion!==1||req.result.version!==FENCED_CUTOVER_VERSION||!layoutMatches(req.result)){
          stop(e.oldVersion===0?'missing':'invalid-record');return;
        }
        observe(tx,r=>{
          if(done||signal?.aborted||!guard()){if(!done)stop('binding');else try{tx?.abort()}catch{/* unknown */}return}
          if(r.status!=='observed'){stop(r.reason);return}
          if(!samePartition(r.state,expected)){stop('conflict');return}
          matched=true; // No object-store write. Version change itself is atomic.
        });
      };
      req.onsuccess=()=>{
        const db=req.result;db.close();
        if(done)return;
        if(signal?.aborted||!guard()){finish(blocked('unknown'));return}
        finish(matched?{status:'upgraded'}:blocked('version'));
      };
    }catch{stop(tx?'unknown':'storage')}
  });
}

export type WriterFenceResult={status:'verified';version:2;revision:string}|Blocked;
/** Single attempt, bound to the exact factory and issuing runtime. Do not
 * retry an ambiguous outcome by replaying the old plan. */
export async function applyWriterVersionFence(factory:IDBFactory,plan:WriterFencePlan,
  decision:'fence'|'cancel',signal?:AbortSignal,stillAuthorized=()=>true):Promise<WriterFenceResult>{
  if(decision!=='fence'||signal?.aborted)return blocked('cancelled');
  try{
    const state=issued.get(plan);
    if(!state||state.factory!==factory||!currentOrigin(state.binding.origin))return blocked('invalid-plan');
    issued.delete(plan);
    const guard=()=>{try{return stillAuthorized()===true}catch{return false}};
    if(!guard())return blocked('binding');
    const changed=await upgrade(factory,state.physical,signal,guard);
    if(changed.status!=='upgraded')return changed;
    const read=await readPhysical(factory,FENCED_CUTOVER_VERSION,signal);
    if(read.status!=='observed'||!samePartition(read.state,state.physical))return blocked('unknown');
    const logical=await unpackProfileRows(read.state.entries,signal);
    if(signal?.aborted||!guard()||!sameRawSnapshot(logical,state.logical.entries))return blocked('unknown');
    return {status:'verified',version:FENCED_CUTOVER_VERSION,revision:state.logical.revision};
  }catch{return blocked('unknown')}
}

/** Read-only recovery evidence; does not initialize, migrate or grant writes. */
export async function inspectWriterVersionFence(factory:IDBFactory,json:string,binding:RecoveryBinding,
  signal?:AbortSignal):Promise<WriterFenceResult>{
  if(signal?.aborted)return blocked('cancelled');
  try{
    if(!currentOrigin(binding.origin))return blocked('binding');
    const checked=await inspectCutoverRecovery(json,binding,signal);
    if(signal?.aborted)return blocked('cancelled');
    if(checked.status!=='inspected')return blocked('binding');
    const read=await readPhysical(factory,FENCED_CUTOVER_VERSION,signal);
    if(read.status!=='observed')return read;
    const entries=await unpackProfileRows(read.state.entries,signal);
    if(signal?.aborted)return blocked('cancelled');
    if(partitionRevision(read.state.head)!==checked.snapshot.revision||!sameRawSnapshot(entries,checked.snapshot.entries))return blocked('conflict');
    return {status:'verified',version:FENCED_CUTOVER_VERSION,revision:checked.snapshot.revision};
  }catch{return blocked(signal?.aborted?'cancelled':'invalid-record')}
}
