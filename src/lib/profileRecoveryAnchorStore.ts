// Dedicated, strict-durability IndexedDB CAS for recovery anchor evidence.
// The anchor CAS is separate from the wallet; the protected coordinator
// below serializes both through the existing profile lock.
import {RECOVERY_ANCHOR_DATABASE,readRecoveryAnchor,allowedRecoveryAnchorTransition,
  takeRecoveryAnchorPlan,planRecoverySeal,planRecoveryRevocation,planRecoveryReservation,type RecoveryAnchor,type RecoveryAnchorPlan} from './profileRecoveryAnchor';
import {CUTOVER_DATABASE,CUTOVER_KEY,readCutoverMetadata,retirementFor} from './profileCutoverMetadata';
import {handoverOrigin,handoverRevision,PROFILE_AUTHORITY_KEY} from './profileAuthority';
import {withProfileWriteLock} from './profileLock';
import {inspectCutoverRecovery,type RecoveryBinding,type RecoveryInspection} from './profileCutoverRecovery';
import {isProtectedCutoverBacking,readFencedCutoverPartition,applyReservedBindingWritePlan} from './profilePartitionStore';
import {classifyReservedRecoveryBinding} from './profileReservedRecoveryBinding';
import {classifyReservedFinalization,legacyCoreMatches} from './profileReservedRecoveryFinalization';
import {browserCutoverPort} from './profileCutoverBrowser';
import {PROFILE_REPLACEMENT_MARKER_KEY} from './progression';
import {decodePartition,makePartitionState,samePartition,partitionRevision,type PartitionState} from './profilePartitionLayout';
import {packProfileRows,unpackProfileRows} from './profilePackedRows';
import {withTimeout} from './withTimeout';
import {createProfileDraft,sameRawSnapshot} from './profileTransactionSnapshot';
import {loadProfileState} from './progression';
import type {ProfileTransactionPort,TransactionRead,TransactionResult,TransactionSnapshot,DraftDecision} from './profileTransactionStore';
import type {WorkoutJournalPort} from './workoutJournal';
const STORE='evidence',KEY='anchor',WAIT_MS=5000;
type Unavailable={status:'unavailable';reason:'storage'|'invalid-record'|'cancelled-or-unknown'|'invalid-plan'|'readback'};
const unavailable=(reason:Unavailable['reason']='storage'):Unavailable=>({status:'unavailable',reason});
type Absent={status:'absent'};
type Ready={status:'ready';raw:string;anchor:RecoveryAnchor};
export type RecoveryAnchorRead=Ready|Absent|Unavailable;
export type RecoveryAnchorApply={status:'verified';raw:string;anchor:RecoveryAnchor}|{status:'conflict'}|Unavailable;
export interface RecoveryAnchorStore{
  readonly databaseName:typeof RECOVERY_ANCHOR_DATABASE;
  read(signal?:AbortSignal):Promise<RecoveryAnchorRead>;
  apply(plan:RecoveryAnchorPlan,signal?:AbortSignal):Promise<RecoveryAnchorApply>;
}
type AnchorVersion=1|2;
type Open={status:'open';db:IDBDatabase;created:boolean}|Absent|Unavailable;
function open(factory:IDBFactory,create:boolean,signal?:AbortSignal,version:AnchorVersion=1,initial?:string):Promise<Open>{
  return new Promise(resolve=>{
    if(signal?.aborted){resolve(unavailable('cancelled-or-unknown'));return}
    let done=false,missing=false,created=false,openingTx:IDBTransaction|undefined;
    const finish=(r:Open)=>{
      if(done){if(r.status==='open')r.db.close();return}
      done=true;clearTimeout(timer);signal?.removeEventListener('abort',cancel);resolve(r);
    };
    const cancel=()=>{try{openingTx?.abort()}catch{/* commit may already be uncertain */}finish(unavailable('cancelled-or-unknown'))};
    const timer=setTimeout(cancel,WAIT_MS);signal?.addEventListener('abort',cancel,{once:true});
    try{
      const req=factory.open(RECOVERY_ANCHOR_DATABASE,version);
      req.onblocked=()=>finish(unavailable());
      req.onerror=()=>finish(missing?{status:'absent'}:unavailable());
      req.onupgradeneeded=event=>{
        if(done||signal?.aborted||!create||event.oldVersion!==0||req.result.version!==version||(version===2&&initial===undefined)){
          missing=!done&&!signal?.aborted&&!create&&event.oldVersion===0;
          req.transaction?.abort();return;
        }
        try{
          openingTx=req.transaction??undefined;
          const store=req.result.createObjectStore(STORE);
          // Version two is born with its exact seal in the same upgrade.
          // An old version-one anchor is never upgraded implicitly.
          if(version===2){
            store.put(initial!,KEY);
            const verify=store.get(KEY);
            verify.onsuccess=()=>{
              if(done||signal?.aborted||verify.result!==initial)try{openingTx?.abort()}catch{/* unknown */}
            };
          }
          created=true;
        }catch{req.transaction?.abort()}
      };
      req.onsuccess=()=>{
        const db=req.result;db.onversionchange=()=>db.close();
        if(done||signal?.aborted||db.name!==RECOVERY_ANCHOR_DATABASE||db.version!==version||
          db.objectStoreNames.length!==1||!db.objectStoreNames.contains(STORE)){
          db.close();finish(unavailable('invalid-record'));return;
        }
        finish({status:'open',db,created});
      };
    }catch{finish(unavailable())}
  });
}
// Finalization is not an exported generic anchor transition or a v1 plan.
interface FinalizationPlan {readonly kind:'finalize';readonly before:string;readonly after:string}
const finalizationPlans=new WeakMap<FinalizationPlan,IDBFactory>();
type AnchorWritePlan=RecoveryAnchorPlan|FinalizationPlan;
function transitionAllowed(before:RecoveryAnchor|null,after:RecoveryAnchor,plan:AnchorWritePlan,version:AnchorVersion){
  if(plan.kind!=='finalize')return allowedRecoveryAnchorTransition(before,after);
  return version===2&&before?.state==='reserved'&&after.state==='finalized'&&after.reservation===plan.before;
}
async function run(factory:IDBFactory,plan:AnchorWritePlan|null,signal?:AbortSignal,version:AnchorVersion=1):Promise<RecoveryAnchorRead|RecoveryAnchorApply>{
  if(signal?.aborted)return unavailable('cancelled-or-unknown');
  if(plan){
    if(plan.kind==='finalize'){
      if(version!==2||finalizationPlans.get(plan)!==factory)return unavailable('invalid-plan');
      finalizationPlans.delete(plan);
    }else if(!takeRecoveryAnchorPlan(plan))return unavailable('invalid-plan');
    const before=plan.before===null?null:readRecoveryAnchor(plan.before),after=readRecoveryAnchor(plan.after);
    if((plan.before!==null&&!before)||!after||!transitionAllowed(before,after,plan,version))return unavailable('invalid-plan');
  }
  const opened=await open(factory,plan!==null&&plan.before===null,signal,version,plan?.after);
  if(opened.status!=='open')return plan&&opened.status==='absent'?{status:'conflict'}:opened;
  const {db}=opened;
  if(signal?.aborted){db.close();return unavailable('cancelled-or-unknown')}
  return new Promise(resolve=>{
    let tx:IDBTransaction|undefined,done=false,result:RecoveryAnchorRead|RecoveryAnchorApply|undefined;
    let issue=unavailable();
    const finish=(r:RecoveryAnchorRead|RecoveryAnchorApply)=>{
      if(done)return;
      done=true;clearTimeout(timer);signal?.removeEventListener('abort',cancel);db.close();resolve(r);
    };
    const stop=(reason:Unavailable['reason'])=>{
      issue=unavailable(reason);try{tx?.abort()}catch{/* commit may already be uncertain */}
      finish(issue);
    };
    const cancel=()=>stop('cancelled-or-unknown');
    const timer=setTimeout(cancel,WAIT_MS);signal?.addEventListener('abort',cancel,{once:true});
    try{
      const seeded=version===2&&opened.created;
      const write=!!plan&&!seeded;
      tx=write?db.transaction(STORE,'readwrite',{durability:'strict'}):db.transaction(STORE,'readonly');
      tx.oncomplete=()=>finish(signal?.aborted?unavailable('cancelled-or-unknown'):result??unavailable('readback'));
      tx.onabort=()=>finish(issue);tx.onerror=()=>{issue=unavailable()};
      const store=tx.objectStore(STORE);
      if(store.keyPath!==null||store.autoIncrement||store.indexNames.length){stop('invalid-record');return}
      if(write&&tx.durability!=='strict'){stop('storage');return}
      const count=store.count(),keys=store.getAllKeys(undefined,2),get=store.get(KEY);
      get.onsuccess=()=>{
        if(done||signal?.aborted){cancel();return}
        try{
          const raw:unknown=get.result;
          if(count.result>1||keys.result.length!==count.result||
            (count.result===1&&(keys.result[0]!==KEY||raw===undefined))){stop('invalid-record');return}
          const anchor=raw===undefined?null:readRecoveryAnchor(raw);
          if((raw!==undefined&&!anchor)||(version===2&&raw===undefined)||(version===1&&anchor?.state==='finalized')){stop('invalid-record');return}
          if(seeded){
            if(!plan||raw!==plan.after||!anchor){stop('readback');return}
            result={status:'verified',raw:plan.after,anchor};return;
          }
          if(!plan){result=anchor?{status:'ready',raw:raw as string,anchor}:{status:'absent'};return}
          if((raw===undefined?null:raw)!==plan.before){result={status:'conflict'};return}
          const next=readRecoveryAnchor(plan.after);
          if(!next||!transitionAllowed(anchor,next,plan,version)){stop('invalid-plan');return}
          store.put(plan.after,KEY);
          const verify=store.get(KEY);
          verify.onsuccess=()=>{
            if(done||signal?.aborted){cancel();return}
            if(verify.result!==plan.after){stop('readback');return}
            result={status:'verified',raw:plan.after,anchor:next};
          };
        }catch{stop('storage')}
      };
    }catch{stop('storage')}
  });
}
function anchorStore(factory:IDBFactory,version:AnchorVersion):RecoveryAnchorStore{
  return {databaseName:RECOVERY_ANCHOR_DATABASE,
    async read(signal){
      const r=await run(factory,null,signal,version);
      return r.status==='verified'||r.status==='conflict'?unavailable('readback'):r;
    },
    async apply(plan,signal){
      const r=await run(factory,plan,signal,version);
      return r.status==='ready'||r.status==='absent'?unavailable('readback'):r;
    }};
}


export function createRecoveryAnchorStore(factory:IDBFactory):RecoveryAnchorStore{
  return anchorStore(factory,1);
}

type Wallet=Pick<ProfileTransactionPort,'databaseName'|'read'|'transact'>;
type WalletFailure=Extract<TransactionRead,{status:'unavailable'}>;
type SealResult=Extract<RecoveryAnchorApply,{status:'verified'}>|{status:'blocked';reason:string};
const denied=(reason:WalletFailure['reason']='invalid-operation'):WalletFailure=>({status:'unavailable',reason});
const sealBlocked=(reason:string):SealResult=>({status:'blocked',reason});
export interface ProtectedCutoverStore extends Wallet{
  readonly allowFreshRecovery:false;
  sealRecovery(json:string,decision:'seal'|'cancel',signal?:AbortSignal):Promise<SealResult>;
}
// Preserve inspection/export when authority evidence is missing, but never
// feed that read into a gameplay controller. The issued gameplay port has
// no seal, seed or restoration capability.
const gameplayPorts=new WeakMap<ProfileTransactionPort,ProfileTransactionPort>();
export function profileGameplayPort(store:ProfileTransactionPort):ProfileTransactionPort{
  return gameplayPorts.get(store)??store;
}
function bindingMatches(snapshot:TransactionSnapshot,binding:RecoveryBinding):boolean{
  const row=snapshot.entries.find(r=>r.key===CUTOVER_KEY);
  const meta=row&&readCutoverMetadata(row.raw);
  return !!meta&&meta.phase==='active'&&meta.origin===binding.origin&&
    handoverRevision(snapshot.revision)&&!snapshot.revision.endsWith(':0')&&
    snapshot.revision.split(':')[0]===meta.stagedRevision.split(':')[0]&&
    JSON.stringify(retirementFor(meta,meta.stagedRevision))===binding.retirement&&
    !snapshot.entries.some(r=>r.key===PROFILE_AUTHORITY_KEY)&&
    walletStateExists(createProfileDraft(snapshot.entries,'partitioned'));
}
function walletStateExists(draft:WorkoutJournalPort):boolean{
  const state=loadProfileState(draft);
  return state.status==='ready'||state.status==='recovery-required';
}
function anchorMatches(anchor:RecoveryAnchor,binding:RecoveryBinding,revision:string):boolean{
  return anchor.origin===binding.origin&&anchor.retirement===binding.retirement&&
    anchor.revision.split(':')[0]===revision.split(':')[0]&&
    Number(anchor.revision.split(':')[1])<=Number(revision.split(':')[1]);
}

/** Internal composition: the caller holds the private, version-two-only
 * backing. This wrapper never exposes a seed, restore or raw anchor writer.
 * All participating seals and writes share the profile lock. Old anchor
 * clients request version one and cannot reopen the version-two anchor. */
export function wrapProtectedCutoverStore(factory:IDBFactory,wallet:Wallet,binding:RecoveryBinding):ProtectedCutoverStore{
  const stable=Object.freeze({origin:binding.origin,retirement:binding.retirement});
  const anchors=anchorStore(factory,2);
  const eligible=()=>isProtectedCutoverBacking(wallet,factory)&&wallet.databaseName===CUTOVER_DATABASE&&typeof location!=='undefined'&&
    location.origin===stable.origin&&handoverOrigin(stable.origin);
  async function read(signal?:AbortSignal):Promise<TransactionRead>{
    if(signal?.aborted)return denied('cancelled-or-unknown');
    try{
      if(!eligible())return denied();
      const result=await wallet.read(signal);
      if(signal?.aborted)return denied('cancelled-or-unknown');
      return result.status==='ready'&&!bindingMatches(result.snapshot,stable)?denied('invalid-record'):result;
    }catch{return denied('storage')}
  }
  async function readGameplay(signal?:AbortSignal):Promise<TransactionRead>{
    if(signal?.aborted)return denied('cancelled-or-unknown');
    const lock=await withProfileWriteLock<TransactionRead>(async()=>{
      const current=await read(signal);
      if(current.status!=='ready')return current.status==='uninitialized'?denied('invalid-record'):current;
      const found=await anchors.read(signal);
      if(signal?.aborted)return denied('cancelled-or-unknown');
      if(found.status!=='ready'||(found.anchor.state==='reserved'||found.anchor.state==='finalized')||
        !anchorMatches(found.anchor,stable,current.snapshot.revision)||
        found.anchor.state==='sealed'&&found.anchor.revision!==current.snapshot.revision)
        return denied('invalid-record');
      return current;
    },{signal});
    return lock.status==='completed'?lock.value:denied(lock.status==='cancelled'?'cancelled-or-unknown':'storage');
  }
  async function sealRecovery(json:string,decision:'seal'|'cancel',signal?:AbortSignal):Promise<SealResult>{
    if(decision!=='seal'||signal?.aborted)return sealBlocked('cancelled');
    const lock=await withProfileWriteLock<SealResult>(async()=>{
      if(signal?.aborted||!eligible())return sealBlocked('binding');
      const current=await read(signal);
      if(current.status!=='ready')return sealBlocked('source');
      const old=await anchors.read(signal);
      if(old.status==='unavailable'||old.status==='ready'&&
        (!anchorMatches(old.anchor,stable,current.snapshot.revision)||(old.anchor.state==='reserved'||old.anchor.state==='finalized')))
        return sealBlocked('anchor');
      // A retry after a lost acknowledgement must observe the exact existing
      // protected seal, never replace it with a different file.
      if(old.status==='ready'&&old.anchor.state==='sealed'){
        const inspected=await inspectCutoverRecovery(json,stable,signal);
        if(inspected.status!=='inspected'||inspected.summary.sha256!==old.anchor.checkpointSha256||
          inspected.snapshot.revision!==old.anchor.revision||current.snapshot.revision!==old.anchor.revision||
          !sameRawSnapshot(inspected.snapshot.entries,current.snapshot.entries))
          return sealBlocked('stale-file');
        const latest=await read(signal),confirmed=await anchors.read(signal);
        if(signal?.aborted||latest.status!=='ready'||latest.snapshot.revision!==current.snapshot.revision||
          !sameRawSnapshot(latest.snapshot.entries,current.snapshot.entries)||
          confirmed.status!=='ready'||confirmed.raw!==old.raw)return sealBlocked('anchor-unconfirmed');
        return {status:'verified',raw:confirmed.raw,anchor:confirmed.anchor};
      }
      const prepared=await planRecoverySeal({databaseName:CUTOVER_DATABASE,read},json,stable,
        old.status==='ready'?old.raw:null,'seal',signal);
      if(prepared.status!=='planned')return sealBlocked(prepared.reason);
      if(signal?.aborted)return sealBlocked('cancelled');
      const applied=await anchors.apply(prepared.plan,signal);
      if(applied.status!=='verified'||applied.raw!==prepared.plan.after)return sealBlocked('anchor-unconfirmed');
      const verified=await anchors.read(signal);
      if(verified.status!=='ready'||verified.raw!==applied.raw||signal?.aborted)return sealBlocked('anchor-unconfirmed');
      return applied;
    },{signal});
    return lock.status==='completed'?lock.value:sealBlocked(lock.status==='cancelled'?'cancelled':'lock');
  }
  async function transact<T>(expectedRevision:string,operation:(draft:WorkoutJournalPort)=>DraftDecision<T>,signal?:AbortSignal):Promise<TransactionResult<T>>{
    if(signal?.aborted)return denied('cancelled-or-unknown');
    const lock=await withProfileWriteLock<TransactionResult<T>>(async()=>{
      const current=await read(signal);
      if(current.status!=='ready')return current;
      if(current.snapshot.revision!==expectedRevision)return {status:'conflict',revision:current.snapshot.revision};
      const found=await anchors.read(signal);
      if(found.status!=='ready'||!anchorMatches(found.anchor,stable,expectedRevision)||found.anchor.state==='reserved'||found.anchor.state==='finalized')
        return denied();
      let revokedRaw=found.raw;
      if(found.anchor.state==='sealed'){
        if(found.anchor.revision!==expectedRevision)return denied('invalid-record');
        const prepared=planRecoveryRevocation(found.raw,'revoke');
        if(prepared.status!=='planned')return denied();
        if(signal?.aborted)return denied('cancelled-or-unknown');
        const revoked=await anchors.apply(prepared.plan,signal);
        if(revoked.status!=='verified'||revoked.raw!==prepared.plan.after)return denied('readback');
        revokedRaw=revoked.raw;
      }
      // A refused, failed or no-op wallet operation never rolls a revocation
      // back to sealed. Independent readback precedes even the draft callback.
      const verified=await anchors.read(signal);
      if(verified.status!=='ready'||verified.raw!==revokedRaw||verified.anchor.state!=='revoked')
        return denied('readback');
      if(signal?.aborted)return denied('cancelled-or-unknown');
      type Attempt={kind:'drift'}|{kind:'operation';value:T};
      const result=await wallet.transact<Attempt>(expectedRevision,draft=>{
        if(signal?.aborted||draft.length!==current.snapshot.entries.length||
          current.snapshot.entries.some(r=>draft.getItem(r.key)!==r.raw))
          return {commit:false,value:{kind:'drift'}};
        const d=operation(draft);
        if(!d||typeof d.commit!=='boolean')throw Error('Synchronous decision required');
        if(d.commit&&!walletStateExists(draft))return {commit:false,value:{kind:'drift'}};
        return {commit:d.commit,value:{kind:'operation',value:d.value}};
      },signal);
      if(result.status!=='committed'&&result.status!=='rejected')return result;
      return result.value.kind==='drift'?denied('readback'):{...result,value:result.value.value};
    },{signal});
    return lock.status==='completed'?lock.value:denied(lock.status==='cancelled'?'cancelled-or-unknown':'storage');
  }
  const store=Object.freeze({databaseName:CUTOVER_DATABASE,allowFreshRecovery:false as const,read,sealRecovery,transact});
  const gameplay=Object.freeze({databaseName:CUTOVER_DATABASE,allowFreshRecovery:false as const,read:readGameplay,transact});
  gameplayPorts.set(store,gameplay);
  return store;
}



type ReservedAnchor=Extract<RecoveryAnchor,{state:'reserved'}>;
export type RecoveryStageResult=
  {status:'staged'|'already-staged';revision:string;sourceRevision:string;reservationId:string;rows:number}|
  {status:'blocked';reason:string};
const stageDenied=(reason:string):RecoveryStageResult=>({status:'blocked',reason});
type TargetInventory='absent'|'present'|'unknown';
async function targetInventory(factory:IDBFactory,signal?:AbortSignal):Promise<TargetInventory>{
  if(signal?.aborted)return 'unknown';
  try{
    const list=await withTimeout(factory.databases(),WAIT_MS,'Recovery inventory');
    if(signal?.aborted||!Array.isArray(list)||list.some(x=>typeof x.name!=='string'||!x.name||
      typeof x.version!=='number'||!Number.isSafeInteger(x.version)||x.version<1)||
      new Set(list.map(x=>x.name)).size!==list.length||
      list.some(x=>x.name!.startsWith('bodyforge:experimental-profile:')&&x.name!==CUTOVER_DATABASE))
      return 'unknown';
    const evidence=list.find(x=>x.name===RECOVERY_ANCHOR_DATABASE);
    if(evidence?.version!==2)return 'unknown';
    const target=list.find(x=>x.name===CUTOVER_DATABASE);
    return target?'present':'absent';
  }catch{return 'unknown'}
}

/** Only an absent target can be born here. Schema, generation, and all
 * physical rows commit in one versionchange transaction. No existing
 * database (even an empty version-two one) is initialized or overwritten. */
function birthReservedTarget(factory:IDBFactory,expected:PartitionState,signal?:AbortSignal):
  Promise<'created'|'existing'|'unknown'>{
  return new Promise(resolve=>{
    if(signal?.aborted){resolve('unknown');return}
    let done=false,tx:IDBTransaction|undefined,verified=false,creating=false;
    const finish=(result:'created'|'existing'|'unknown')=>{
      if(done)return;
      done=true;clearTimeout(timer);signal?.removeEventListener('abort',cancel);resolve(result);
    };
    const cancel=()=>{try{tx?.abort()}catch{/* commit may already be uncertain */}finish('unknown')};
    const timer=setTimeout(cancel,WAIT_MS);
    signal?.addEventListener('abort',cancel,{once:true});
    try{
      const req=factory.open(CUTOVER_DATABASE,2);
      req.onblocked=cancel;
      req.onerror=()=>finish('unknown');
      req.onupgradeneeded=e=>{
        tx=req.transaction??undefined;
        if(!tx||done||signal?.aborted||e.oldVersion!==0||req.result.version!==2||
          req.result.objectStoreNames.length!==0){cancel();return}
        creating=true;
        try{
          const head=req.result.createObjectStore('revision');
          const rows=req.result.createObjectStore('records',{keyPath:'key'});
          head.add(expected.head,'head');
          for(const row of expected.entries)rows.add(row);
          const h=head.get('head'),keys=head.getAllKeys(undefined,2),all=rows.getAll();
          all.onsuccess=()=>{
            if(done||signal?.aborted){cancel();return}
            try{
              const check=decodePartition(h.result,all.result);
              if(keys.result.length!==1||keys.result[0]!=='head'||
                check.status!=='ready'||!samePartition(expected,check.state)){cancel();return}
              verified=true;
            }catch{cancel()}
          };
        }catch{cancel()}
      };
      req.onsuccess=()=>{
        req.result.close();
        if(done)return;
        finish(signal?.aborted?'unknown':creating?(verified?'created':'unknown'):'existing');
      };
    }catch{cancel()}
  });
}

function matchesReserved(anchor:RecoveryAnchor,binding:RecoveryBinding,checked:Extract<RecoveryInspection,{status:'inspected'}>):anchor is ReservedAnchor{
  return anchor.state==='reserved'&&anchor.origin===binding.origin&&anchor.retirement===binding.retirement&&
    anchor.revision===checked.snapshot.revision&&anchor.checkpointSha256===checked.summary.sha256;
}

/** Explicit, local-only recovery staging. A durable version-two reservation
 * is required before target creation. Resume uses that same reservation;
 * it never issues another generation. All original logical rows, including
 * old authority metadata, remain exact. The new head is targetGeneration:0,
 * deliberately NOT an active wallet. No production route calls this API. */
export async function stageProtectedRecovery(factory:IDBFactory,json:string,binding:RecoveryBinding,
  decision:'stage'|'resume'|'cancel',signal?:AbortSignal):Promise<RecoveryStageResult>{
  if(decision==='cancel'||signal?.aborted)return stageDenied('cancelled');
  if(decision!=='stage'&&decision!=='resume')return stageDenied('decision');
  try{
    const stable=Object.freeze({origin:binding.origin,retirement:binding.retirement});
    if(typeof location==='undefined'||location.origin!==stable.origin||!handoverOrigin(stable.origin))
      return stageDenied('binding');
    // Validate and pack before acquiring the lock. Never let a malformed file
    // reserve a generation or allocate persistent storage.
    const checked=await inspectCutoverRecovery(json,stable,signal);
    if(checked.status!=='inspected')return stageDenied(checked.reason);
    const packed=await packProfileRows(checked.snapshot.entries,signal);
    if(signal?.aborted)return stageDenied('cancelled');
    const lock=await withProfileWriteLock<RecoveryStageResult>(async()=>{
      const anchors=anchorStore(factory,2);
      if(signal?.aborted)return stageDenied('cancelled');
      const observed=await anchors.read(signal);
      if(observed.status!=='ready')return stageDenied('anchor');
      let raw=observed.raw;
      if(decision==='stage'){
        if(observed.anchor.state!=='sealed'||observed.anchor.origin!==stable.origin||
          observed.anchor.retirement!==stable.retirement||observed.anchor.revision!==checked.snapshot.revision||
          observed.anchor.checkpointSha256!==checked.summary.sha256)return stageDenied('anchor');
        if(await targetInventory(factory,signal)!=='absent')return stageDenied('target-not-absent');
        const plan=await planRecoveryReservation(json,stable,raw,'reserve',signal);
        if(plan.status!=='planned')return stageDenied(plan.reason);
        if(signal?.aborted)return stageDenied('cancelled');
        if(await targetInventory(factory,signal)!=='absent')return stageDenied('target-not-absent');
        const applied=await anchors.apply(plan.plan,signal);
        if(applied.status!=='verified'||applied.raw!==plan.plan.after)return stageDenied('reservation-unconfirmed');
        raw=applied.raw;
      }
      const reserved=await anchors.read(signal);
      if(reserved.status!=='ready'||reserved.raw!==raw||!matchesReserved(reserved.anchor,stable,checked))
        return stageDenied('reservation-unconfirmed');
      const target=makePartitionState(reserved.anchor.targetGeneration,0,packed);
      if(!target)return stageDenied('capacity');
      const inventory=await targetInventory(factory,signal);
      if(inventory==='unknown'||signal?.aborted)return stageDenied('reserved-target-unconfirmed');
      // Observe the exact reserved record again before any possible creation.
      const admission=await anchors.read(signal);
      if(admission.status!=='ready'||admission.raw!==raw||signal?.aborted)
        return stageDenied('reservation-unconfirmed');
      const created=inventory==='absent'?await birthReservedTarget(factory,target,signal):'existing';
      if(created==='unknown'||signal?.aborted)return stageDenied('reserved-target-unconfirmed');
      const physical=await readFencedCutoverPartition(factory,signal);
      if(physical.status!=='ready'||physical.snapshot.revision!==partitionRevision(target.head))
        return stageDenied('reserved-target-conflict');
      const logical=await unpackProfileRows(physical.snapshot.entries,signal);
      if(!sameRawSnapshot(logical,checked.snapshot.entries))return stageDenied('reserved-target-conflict');
      const last=await anchors.read(signal);
      if(last.status!=='ready'||last.raw!==raw||signal?.aborted)return stageDenied('reservation-unconfirmed');
      return {status:created==='created'?'staged':'already-staged',revision:physical.snapshot.revision,
        sourceRevision:checked.snapshot.revision,reservationId:reserved.anchor.reservationId,rows:logical.length};
    },{signal});
    return lock.status==='completed'?lock.value:stageDenied(lock.status==='cancelled'?'cancelled':'lock');
  }catch{return stageDenied(signal?.aborted?'cancelled':'storage')}
}



// Private one-shot physical write permit issued only after observing the
// existing version-two anchor and target under the cooperating profile lock.
export interface ReservedBindingWritePlan {
  readonly kind:'reserved-binding';
  readonly revision:string;
}
const bindingWrites=new WeakMap<ReservedBindingWritePlan,{factory:IDBFactory;before:PartitionState;after:PartitionState}>();
export function takeReservedBindingWritePlan(factory:IDBFactory,plan:ReservedBindingWritePlan){
  const issued=bindingWrites.get(plan);
  if(!issued||issued.factory!==factory)return null;
  bindingWrites.delete(plan);
  return issued;
}
export type RecoveryBindingPreparation=
  {status:'prepared'|'already-prepared';revision:string;sourceRevision:string;reservationId:string;nextRetirement:string}|
  {status:'blocked';reason:string};
const preparationBlocked=(reason:string):RecoveryBindingPreparation=>({status:'blocked',reason});

/** Prepare only the new target's generation-specific metadata. The durable
 * reservation is deliberately left unchanged. This API never writes the live
 * retirement marker, consumes a reservation, or admits gameplay. */
export async function prepareReservedRecoveryBinding(factory:IDBFactory,json:string,binding:RecoveryBinding,
  decision:'prepare'|'resume'|'cancel',signal?:AbortSignal):Promise<RecoveryBindingPreparation>{
  if(decision==='cancel'||signal?.aborted)return preparationBlocked('cancelled');
  if(decision!=='prepare'&&decision!=='resume')return preparationBlocked('decision');
  try{
    const stable=Object.freeze({origin:binding.origin,retirement:binding.retirement});
    if(typeof location==='undefined'||location.origin!==stable.origin||!handoverOrigin(stable.origin))
      return preparationBlocked('binding');
    const checked=await inspectCutoverRecovery(json,stable,signal);
    if(checked.status!=='inspected')return preparationBlocked(checked.reason);
    if(signal?.aborted)return preparationBlocked('cancelled');
    const held=await withProfileWriteLock<RecoveryBindingPreparation>(async()=>{
      const anchors=anchorStore(factory,2);
      const reserved=await anchors.read(signal);
      if(reserved.status!=='ready'||!matchesReserved(reserved.anchor,stable,checked))
        return preparationBlocked('reservation');
      if(await targetInventory(factory,signal)!=='present')return preparationBlocked('inventory');
      const physical=await readFencedCutoverPartition(factory,signal);
      if(physical.status!=='ready')return preparationBlocked('reserved-target-conflict');
      const logical=await unpackProfileRows(physical.snapshot.entries,signal);
      const observation=classifyReservedRecoveryBinding(checked,stable,reserved.raw,
        {revision:physical.snapshot.revision,entries:logical});
      if(observation.status==='blocked')return preparationBlocked(observation.reason);
      const before=makePartitionState(reserved.anchor.targetGeneration,observation.status==='staged'?0:1,physical.snapshot.entries);
      if(!before||partitionRevision(before.head)!==physical.snapshot.revision)return preparationBlocked('reserved-target-conflict');
      let expected=before;
      if(observation.status==='staged'){
        const packed=await packProfileRows(observation.after.entries.filter(r=>r.key===CUTOVER_KEY),signal);
        if(packed.length!==1||signal?.aborted)return preparationBlocked('cancelled');
        const next=makePartitionState(reserved.anchor.targetGeneration,1,
          before.entries.map(r=>r.key===CUTOVER_KEY?packed[0]:r));
        if(!next)return preparationBlocked('capacity');
        if(await targetInventory(factory,signal)!=='present')return preparationBlocked('inventory');
        const admission=await anchors.read(signal);
        if(admission.status!=='ready'||admission.raw!==reserved.raw||signal?.aborted)
          return preparationBlocked('reservation-unconfirmed');
        const plan=Object.freeze({kind:'reserved-binding' as const,revision:partitionRevision(before.head)});
        bindingWrites.set(plan,{factory,before,after:next});
        const result=await applyReservedBindingWritePlan(factory,plan,signal);
        if(result.status!=='committed'||!result.changed||result.revision!==observation.after.revision)
          return preparationBlocked('binding-unconfirmed');
        expected=next;
      }
      const verified=await readFencedCutoverPartition(factory,signal);
      if(verified.status!=='ready'||verified.snapshot.revision!==observation.after.revision||
        !sameRawSnapshot(verified.snapshot.entries,expected.entries))
        return preparationBlocked('binding-unconfirmed');
      const finalLogical=await unpackProfileRows(verified.snapshot.entries,signal);
      if(!sameRawSnapshot(finalLogical,observation.after.entries))return preparationBlocked('binding-unconfirmed');
      if(await targetInventory(factory,signal)!=='present')return preparationBlocked('inventory');
      const last=await anchors.read(signal);
      if(last.status!=='ready'||last.raw!==reserved.raw||signal?.aborted)return preparationBlocked('reservation-unconfirmed');
      return {status:observation.status==='staged'?'prepared':'already-prepared',revision:observation.after.revision,
        sourceRevision:observation.sourceRevision,reservationId:observation.reservationId,nextRetirement:observation.nextRetirement};
    },{signal});
    return held.status==='completed'?held.value:preparationBlocked(held.status==='cancelled'?'cancelled':'lock');
  }catch{return preparationBlocked(signal?.aborted?'cancelled':'storage')}
}



export type RecoveryFinalization=
  {status:'finalized'|'already-finalized';revision:string;reservationId:string;nextRetirement:string}|{status:'blocked';reason:string};
const finalizationBlocked=(reason:string):RecoveryFinalization=>({status:'blocked',reason});

/** Finalize the prepared recovery against the live browser origin. Neither
 * this receipt nor the consumed reservation admits gameplay. The separate
 * production admission protocol must observe all authority evidence first. */
export async function finalizeReservedRecovery(factory:IDBFactory,json:string,binding:RecoveryBinding,
  decision:'finalize'|'resume'|'cancel',signal?:AbortSignal):Promise<RecoveryFinalization>{
  if(decision==='cancel'||signal?.aborted)return finalizationBlocked('cancelled');
  if(decision!=='finalize'&&decision!=='resume')return finalizationBlocked('decision');
  try{
    const stable=Object.freeze({origin:binding.origin,retirement:binding.retirement});
    if(typeof indexedDB==='undefined'||factory!==indexedDB||typeof location==='undefined'||
      location.origin!==stable.origin||!handoverOrigin(stable.origin))return finalizationBlocked('binding');
    const checked=await inspectCutoverRecovery(json,stable,signal);
    if(checked.status!=='inspected')return finalizationBlocked(checked.reason);
    if(signal?.aborted)return finalizationBlocked('cancelled');
    const port=browserCutoverPort(),anchors=anchorStore(factory,2);
    // Keep the existing profile -> durable journal lock order. These checks
    // are observations, not an atomic transaction spanning three stores.
    async function inventory(marker:string){
      if(signal?.aborted||port.readMarker()!==marker||navigator.serviceWorker.controller)return false;
      const workers=await withTimeout(navigator.serviceWorker.getRegistrations(),WAIT_MS,'Recovery workers');
      if(!Array.isArray(workers)||workers.length||await targetInventory(factory,signal)!=='present')return false;
      return !signal?.aborted&&!navigator.serviceWorker.controller&&port.readMarker()===marker;
    }
    async function live(marker:string){
      if(!await inventory(marker))return false;
      const first=await port.capture(marker,signal);
      if(!await legacyCoreMatches(first,stable.retirement,signal))return false;
      const second=await port.capture(marker,signal);
      return await legacyCoreMatches(second,stable.retirement,signal)&&await inventory(marker);
    }
    const result=await port.exclusive<RecoveryFinalization>(async()=>{
      const anchor=await anchors.read(signal);
      if(anchor.status!=='ready')return finalizationBlocked('reservation');
      const physical=await readFencedCutoverPartition(factory,signal);
      if(physical.status!=='ready')return finalizationBlocked('target');
      const observedSnapshot=physical.snapshot;
      const entries=await unpackProfileRows(observedSnapshot.entries,signal);
      const observation=await classifyReservedFinalization(checked,stable,anchor.raw,
        {revision:physical.snapshot.revision,entries},signal);
      if(observation.status==='blocked')return observation;
      const marker=port.readMarker();
      if(marker!==stable.retirement&&marker!==observation.nextRetirement||
        observation.status==='finalized'&&marker!==observation.nextRetirement)
        return finalizationBlocked('retirement');
      async function exact(expectedAnchor:string){
        const current=await readFencedCutoverPartition(factory,signal);
        if(current.status!=='ready'||current.snapshot.revision!==observedSnapshot.revision||
          !sameRawSnapshot(current.snapshot.entries,observedSnapshot.entries))return false;
        const evidence=await anchors.read(signal);
        return !signal?.aborted&&evidence.status==='ready'&&evidence.raw===expectedAnchor;
      }
      if(!await live(marker)||!await exact(anchor.raw)||!await inventory(marker))
        return finalizationBlocked('authority');
      if(marker!==observation.nextRetirement){
        // This is the ONLY marker write. Never clear or roll back a marker.
        if(signal?.aborted||port.readMarker()!==stable.retirement)return finalizationBlocked('retirement');
        localStorage.setItem(PROFILE_REPLACEMENT_MARKER_KEY,observation.nextRetirement);
        if(port.readMarker()!==observation.nextRetirement)return finalizationBlocked('retirement-unconfirmed');
      }
      // A failure here leaves the original reservation in place with a new
      // marker; explicit resume recognizes only that exact pair.
      if(!await live(observation.nextRetirement)||!await exact(anchor.raw)||!await inventory(observation.nextRetirement))
        return finalizationBlocked('retirement-needs-review');
      if(observation.status==='prepared'){
        const plan:FinalizationPlan=Object.freeze({kind:'finalize',before:observation.beforeRaw,after:observation.afterRaw});
        finalizationPlans.set(plan,factory);
        const applied=await run(factory,plan,signal,2);
        if(applied.status!=='verified'||applied.raw!==observation.afterRaw)return finalizationBlocked('finalization-unconfirmed');
      }
      if(!await exact(observation.afterRaw)||!await live(observation.nextRetirement)||!await exact(observation.afterRaw)||
        !await inventory(observation.nextRetirement))return finalizationBlocked('finalization-unconfirmed');
      return {status:observation.status==='prepared'?'finalized':'already-finalized',revision:observation.revision,
        reservationId:observation.reservationId,nextRetirement:observation.nextRetirement};
    },signal);
    return result??finalizationBlocked('lock');
  }catch{return finalizationBlocked(signal?.aborted?'cancelled':'storage')}
}

