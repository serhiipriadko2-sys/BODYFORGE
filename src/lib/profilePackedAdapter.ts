import { createProfileDraft, isTransactionPrivateKey, normalizeRawSnapshot, type RawProfileSnapshot } from './profileTransactionSnapshot';
import { partitionDelta } from './profilePartitionLayout';
import { packProfileRows, unpackProfileRows } from './profilePackedRows';
import { matchesLegacyTransactionPlan } from './profileTransactionMigration';
import { isIssuedCandidateCopy } from './profileTransactionCopy';
import { PROFILE_AUTHORITY_KEY, AUTHORITY_PILOT_DB, authorityAllowsGameplay, readProfileAuthority } from './profileAuthority';
import { isIssuedHandoverSeal, isIssuedHandoverReceive, isIssuedHandoverReservation, isIssuedHandoverActivation,
  type HandoverSealPlan, type HandoverReceivePlan, type HandoverReservationPlan, type HandoverActivationPlan } from './profileHandover';
import { sameRawSnapshot } from './profileTransactionSnapshot';
import { CUTOVER_KEY,CUTOVER_DATABASE,cutoverAllowsGameplay,readCutoverMetadata } from './profileCutoverMetadata';
import { isIssuedCutoverSeed,isIssuedCutoverActivation,type CutoverSeedPlan,type CutoverActivationPlan } from './profileCutover';
import type { PartitionedProfileStore } from './profilePartitionStore';
import type { ExperimentalProfileStore, DraftDecision, TransactionRead, TransactionResult } from './profileTransactionStore';
import type { WorkoutJournalPort } from './workoutJournal';

export interface PackedProfileStore extends PartitionedProfileStore {
  readonly encoding:'packed-row-v1';
  applyHandoverSeal(plan:HandoverSealPlan):Promise<TransactionResult<null>>;
  initializeHandover(plan:HandoverReceivePlan):Promise<TransactionResult<null>>;
  initializeHandoverReservation(plan:HandoverReservationPlan):Promise<TransactionResult<null>>;
  applyHandoverActivation(plan:HandoverActivationPlan):Promise<TransactionResult<null>>;
  initializeCutover(plan:CutoverSeedPlan,signal?:AbortSignal):Promise<TransactionResult<null>>;
  applyCutoverActivation(plan:CutoverActivationPlan):Promise<TransactionResult<null>>;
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
export function wrapPackedProfileStore(backing:ExperimentalProfileStore,seedBacking:AuthorizedSeed,
  authorityOrigin:string|undefined=typeof location==='undefined'?undefined:location.origin,
  recoveredCommitFence?:()=>boolean):PackedProfileStore{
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
  async function transactInternal<T>(expectedRevision:string,operation:(draft:WorkoutJournalPort)=>DraftDecision<T>,
    signal?:AbortSignal,transition?:HandoverSealPlan|HandoverActivationPlan|CutoverActivationPlan):Promise<TransactionResult<T>>{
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
        const draft=createProfileDraft(entries,'partitioned');
        const priorAuthority=draft.getItem(PROFILE_AUTHORITY_KEY),priorCutover=draft.getItem(CUTOVER_KEY);
        if(transition?.kind==='cutover'){
          const m=priorCutover===null?null:readCutoverMetadata(priorCutover);
          if(backing.databaseName!==CUTOVER_DATABASE||!m||m.phase!=='staged'||m.origin!==authorityOrigin||priorAuthority!==null)
            return unavailable('invalid-operation');
        }else if(!cutoverAllowsGameplay(priorCutover,backing.databaseName,authorityOrigin,!!recoveredCommitFence))return unavailable('invalid-operation');
        if(transition?.kind==='activation'){
          const a=priorAuthority===null?null:readProfileAuthority(priorAuthority);
          if(!a||a.phase!=='reserved'||a.origin!==authorityOrigin)return unavailable('invalid-operation');
        }else if(!authorityAllowsGameplay(priorAuthority,authorityOrigin))return unavailable('invalid-operation');
        if(transition&&!sameRawSnapshot(entries,transition.before.entries))return unavailable('readback');
        const decision=operation(draft);
        if(!decision||typeof decision.commit!=='boolean')return unavailable('invalid-operation');
        const {commit,value}=decision;
        if(transition){
          if(!commit||!sameRawSnapshot(draft.snapshot(),transition.after.entries))return unavailable('invalid-operation');
        }else if(draft.getItem(PROFILE_AUTHORITY_KEY)!==priorAuthority||draft.getItem(CUTOVER_KEY)!==priorCutover)return unavailable('invalid-operation');
        const delta=commit?partitionDelta(entries,draft.snapshot()):{changed:[],removed:[]};
        const changed=await packProfileRows(delta.changed,signal);
        if(signal?.aborted)return failed(signal);
        type Fence={kind:'drift'}|{kind:'decision';value:T};
        const result=await backing.transact<Fence>(current,port=>{
          if(recoveredCommitFence&&!recoveredCommitFence())return {commit:false,value:{kind:'drift'}};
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
    initialize(entries,signal){return backing.databaseName===CUTOVER_DATABASE?Promise.resolve(unavailable('invalid-operation')):seed(entries,false,signal)},
    async initializeMigration(plan,current,decision,signal){
      if(decision!=='copy'||signal?.aborted)return {status:'cancelled'};
      if(backing.databaseName===CUTOVER_DATABASE)return unavailable('invalid-operation');
      if(!matchesLegacyTransactionPlan(plan,current))return {status:'stale-source'};
      return seed(plan.entries,true,signal);
    },
    async initializeCopy(plan,decision,signal){
      if(decision!=='copy'||signal?.aborted)return {status:'cancelled'};
      if(backing.databaseName===CUTOVER_DATABASE)return unavailable('invalid-operation');
      if(!isIssuedCandidateCopy(plan))return {status:'invalid-plan'};
      return seed(plan.entries,true,signal);
    },
    transact(expectedRevision,operation,signal){return transactInternal(expectedRevision,operation,signal)},
    async initializeCutover(plan,signal){
      if(backing.databaseName!==CUTOVER_DATABASE||!isIssuedCutoverSeed(plan)||authorityOrigin!==plan.origin)
        return unavailable('invalid-operation');
      return seed(plan.entries,true,signal);
    },
    async applyCutoverActivation(plan){
      if(backing.databaseName!==CUTOVER_DATABASE||!isIssuedCutoverActivation(plan)||authorityOrigin!==plan.origin)
        return unavailable('invalid-operation');
      const marker=plan.after.entries.find(row=>row.key===CUTOVER_KEY);
      if(!marker)return unavailable('invalid-operation');
      return transactInternal(plan.before.revision,draft=>{
        draft.setItem(marker.key,marker.raw);return {commit:true,value:null};
      },undefined,plan);
    },
    async applyHandoverSeal(plan){
      if(backing.databaseName!==AUTHORITY_PILOT_DB||!isIssuedHandoverSeal(plan)||authorityOrigin!==plan.origin)
        return unavailable('invalid-operation');
      const marker=plan.after.entries.find(row=>row.key===PROFILE_AUTHORITY_KEY);
      if(!marker)return unavailable('invalid-operation');
      return transactInternal(plan.before.revision,draft=>{
        draft.setItem(marker.key,marker.raw);return {commit:true,value:null};
      },undefined,plan);
    },
    async initializeHandover(plan){
      // Only pre-reservation v1 sealed evidence may seed an absent target.
      if(backing.databaseName!==AUTHORITY_PILOT_DB||!isIssuedHandoverReceive(plan)||authorityOrigin!==plan.destination||
        plan.authority.outgoing.reservation)return unavailable('invalid-operation');
      return seed(plan.entries,true);
    },
    async initializeHandoverReservation(plan){
      if(backing.databaseName!==AUTHORITY_PILOT_DB||!isIssuedHandoverReservation(plan)||authorityOrigin!==plan.destination)
        return unavailable('invalid-operation');
      return seed(plan.entries,true);
    },
    async applyHandoverActivation(plan){
      if(backing.databaseName!==AUTHORITY_PILOT_DB||!isIssuedHandoverActivation(plan)||authorityOrigin!==plan.origin)
        return unavailable('invalid-operation');
      const marker=plan.after.entries.find(row=>row.key===PROFILE_AUTHORITY_KEY);
      if(!marker)return unavailable('invalid-operation');
      return transactInternal(plan.before.revision,draft=>{
        draft.setItem(marker.key,marker.raw);return {commit:true,value:null};
      },undefined,plan);
    },
  };
}
