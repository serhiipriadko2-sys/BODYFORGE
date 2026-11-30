import { createProfileDraft, isTransactionPrivateKey, normalizeRawSnapshot, type RawProfileSnapshot } from './profileTransactionSnapshot';
import { partitionDelta } from './profilePartitionLayout';
import { packProfileRows, unpackProfileRows } from './profilePackedRows';
import { matchesLegacyTransactionPlan } from './profileTransactionMigration';
import { isIssuedCandidateCopy } from './profileTransactionCopy';
import type { PartitionedProfileStore } from './profilePartitionStore';
import type { ExperimentalProfileStore, DraftDecision, TransactionRead, TransactionResult } from './profileTransactionStore';
import type { WorkoutJournalPort } from './workoutJournal';

export interface PackedProfileStore extends PartitionedProfileStore {
  readonly encoding:'packed-row-v1';
}
type Unavailable=Extract<TransactionRead,{status:'unavailable'}>;
const unavailable=(reason:Unavailable['reason']='storage'):Unavailable=>({status:'unavailable',reason});
const failed=(signal?:AbortSignal,reason:Unavailable['reason']='invalid-operation')=>
  unavailable(signal?.aborted?'cancelled-or-unknown':reason);
type AuthorizedSeed=(entries:RawProfileSnapshot,allowPrivate:boolean,signal?:AbortSignal)=>Promise<TransactionResult<null>>;

/** Internal composition: the physical backing owns all IndexedDB writes.
 * Native streaming codecs run outside transactions. Every speculative draft
 * is fenced by both the revision and the exact physical observation inside
 * a strict transaction; no asynchronous task extends a live IDB callback. */
export function wrapPackedProfileStore(backing:ExperimentalProfileStore,seedBacking:AuthorizedSeed):PackedProfileStore{
  async function seed(entries:RawProfileSnapshot,allowPrivate:boolean,signal?:AbortSignal):Promise<TransactionResult<null>>{
    try{
      if(signal?.aborted)return failed(signal);
      const logical=normalizeRawSnapshot(entries,'partitioned');
      if(!logical||(!allowPrivate&&logical.some(row=>isTransactionPrivateKey(row.key))))return unavailable('invalid-operation');
      const physical=await packProfileRows(logical,signal);
      if(signal?.aborted)return failed(signal);
      return await seedBacking(physical,allowPrivate,signal);
    }catch{return failed(signal)}
  }
  return {
    databaseName:backing.databaseName,layout:'partitioned',encoding:'packed-row-v1',
    async read(signal){
      try{
        const read=await backing.read(signal);
        if(read.status!=='ready')return read;
        const entries=await unpackProfileRows(read.snapshot.entries,signal);
        if(signal?.aborted)return failed(signal);
        return {status:'ready',snapshot:{revision:read.snapshot.revision,entries}};
      }catch{return failed(signal,'invalid-record')}
    },
    initialize(entries,signal){return seed(entries,false,signal)},
    async initializeMigration(plan,current,decision,signal){
      if(decision!=='copy'||signal?.aborted)return {status:'cancelled'};
      if(!matchesLegacyTransactionPlan(plan,current))return {status:'stale-source'};
      return seed(plan.entries,true,signal);
    },
    async initializeCopy(plan,decision,signal){
      if(decision!=='copy'||signal?.aborted)return {status:'cancelled'};
      if(!isIssuedCandidateCopy(plan))return {status:'invalid-plan'};
      return seed(plan.entries,true,signal);
    },
    async transact<T>(expectedRevision:string,operation:(draft:WorkoutJournalPort)=>DraftDecision<T>,signal?:AbortSignal):Promise<TransactionResult<T>>{
      try{
        if(signal?.aborted)return failed(signal);
        const physical=await backing.read(signal);
        if(physical.status!=='ready')return physical;
        let entries:RawProfileSnapshot;
        try{entries=await unpackProfileRows(physical.snapshot.entries,signal)}
        catch{return failed(signal,'invalid-record')}
        if(signal?.aborted)return failed(signal);
        const current=physical.snapshot.revision;
        if(current!==expectedRevision)return {status:'conflict',revision:current};
        const draft=createProfileDraft(entries,'partitioned'),decision=operation(draft);
        if(!decision||typeof decision.commit!=='boolean')return unavailable('invalid-operation');
        const {commit,value}=decision;
        const delta=commit?partitionDelta(entries,draft.snapshot()):{changed:[],removed:[]};
        const changed=await packProfileRows(delta.changed,signal);
        if(signal?.aborted)return failed(signal);
        type Fence={kind:'drift'}|{kind:'decision';value:T};
        const result=await backing.transact<Fence>(current,port=>{
          if(port.length!==physical.snapshot.entries.length||
            physical.snapshot.entries.some(row=>port.getItem(row.key)!==row.raw))
            return {commit:false,value:{kind:'drift'}};
          if(commit){
            for(const key of delta.removed)port.removeItem(key);
            for(const row of changed)port.setItem(row.key,row.raw);
          }
          return {commit,value:{kind:'decision',value}};
        },signal);
        if(result.status!=='committed'&&result.status!=='rejected')return result;
        if(result.value.kind==='drift')return unavailable('readback');
        return {...result,value:result.value.value};
      }catch{return failed(signal)}
    },
  };
}
