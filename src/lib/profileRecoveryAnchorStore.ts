// Dedicated, strict-durability IndexedDB CAS for recovery anchor evidence.
// The anchor CAS is separate from the wallet; the protected coordinator
// below serializes both through the existing profile lock.
import {RECOVERY_ANCHOR_DATABASE,readRecoveryAnchor,allowedRecoveryAnchorTransition,
  takeRecoveryAnchorPlan,planRecoverySeal,planRecoveryRevocation,planRecoveryReservation,type RecoveryAnchor,type RecoveryAnchorPlan} from './profileRecoveryAnchor';
import {CUTOVER_DATABASE,CUTOVER_NAMESPACE,CUTOVER_KEY,readCutoverMetadata,readLegacyRetirement,retirementFor} from './profileCutoverMetadata';
import {handoverOrigin,handoverRevision,PROFILE_AUTHORITY_KEY} from './profileAuthority';
import {withProfileWriteLock} from './profileLock';
import {withDurableJournalGate} from './durableJournalGate';
import {exportCutoverRecovery,inspectCutoverRecovery,type RecoveryBinding,type RecoveryInspection,type RecoveryExport,type RecoverySummary} from './profileCutoverRecovery';
import {createPackedProfileStore,isProtectedCutoverBacking,readFencedCutoverPartition,applyReservedBindingWritePlan} from './profilePartitionStore';
import {classifyReservedRecoveryBinding} from './profileReservedRecoveryBinding';
import {classifyReservedFinalization,legacyCoreMatches} from './profileReservedRecoveryFinalization';
import {inspectFinalizedAdmission} from './profileFinalizedRecoveryAdmission';
import {browserCutoverPort} from './profileCutoverBrowser';
import {readInitialProtectionIntent,initialProtectionIntent,initialProtectionPhase,initialProtectionSeal,allowedInitialProtectionTransition,type InitialProtectionIntent,type InitialProtectionPhase} from './profileInitialProtectionIntent';
import {planWriterVersionFence,applyWriterVersionFence,inspectWriterVersionFence} from './profileWriterVersionFence';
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
function open(factory:IDBFactory,create:boolean,signal?:AbortSignal,version:AnchorVersion=1,initial?:string,guard=()=>true):Promise<Open>{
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
        if(done||signal?.aborted||!guard()||!create||event.oldVersion!==0||req.result.version!==version||(version===2&&initial===undefined)){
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
              if(done||signal?.aborted||!guard()||verify.result!==initial)try{openingTx?.abort()}catch{/* unknown */}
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
interface CoordinatorPlan {readonly kind:'finalize'|'admit'|'initial-begin'|'initial-refresh'|'initial-seal';readonly before:string|null;readonly after:string}
const coordinatorPlans=new WeakMap<CoordinatorPlan,IDBFactory>();
type AnchorWritePlan=RecoveryAnchorPlan|CoordinatorPlan;
type StoredAnchor=RecoveryAnchor|InitialProtectionIntent;
type PendingAnchor={status:'initial-pending';raw:string;intent:InitialProtectionIntent};
type InternalAnchorResult=RecoveryAnchorRead|RecoveryAnchorApply|PendingAnchor;
const readStoredAnchor=(raw:unknown):StoredAnchor|null=>readRecoveryAnchor(raw)??readInitialProtectionIntent(raw);
function anchorResult(raw:string,anchor:StoredAnchor,written:boolean):Ready|Extract<RecoveryAnchorApply,{status:'verified'}>|PendingAnchor{
  if(anchor.state==='initial-protection-pending')return {status:'initial-pending',raw,intent:anchor};
  return written?{status:'verified',raw,anchor}:{status:'ready',raw,anchor};
}
function transitionAllowed(before:StoredAnchor|null,after:StoredAnchor,plan:AnchorWritePlan,version:AnchorVersion){
  if(plan.kind==='initial-begin'||plan.kind==='initial-refresh'||plan.kind==='initial-seal')
    return version===2&&allowedInitialProtectionTransition(before,after,plan.kind);
  if(before?.state==='initial-protection-pending'||after.state==='initial-protection-pending')return false;
  if(plan.kind==='admit')return version===2&&before?.state==='finalized'&&after.state==='sealed'&&
    after.origin===before.origin&&after.retirement===before.retirement&&after.revision===before.revision&&
    after.activationSha256!==undefined;
  if(plan.kind!=='finalize')return allowedRecoveryAnchorTransition(before,after);
  return version===2&&before?.state==='reserved'&&after.state==='finalized'&&after.reservation===plan.before;
}
async function run(factory:IDBFactory,plan:AnchorWritePlan|null,signal?:AbortSignal,version:AnchorVersion=1,guard=()=>true):Promise<InternalAnchorResult>{
  if(signal?.aborted||!guard())return unavailable('cancelled-or-unknown');
  if(plan){
    if(plan.kind==='finalize'||plan.kind==='admit'||plan.kind==='initial-begin'||plan.kind==='initial-refresh'||plan.kind==='initial-seal'){
      if(version!==2||coordinatorPlans.get(plan)!==factory)return unavailable('invalid-plan');
      coordinatorPlans.delete(plan);
    }else if(!takeRecoveryAnchorPlan(plan as RecoveryAnchorPlan))return unavailable('invalid-plan');
    const before=plan.before===null?null:readStoredAnchor(plan.before),after=readStoredAnchor(plan.after);
    if((plan.before!==null&&!before)||!after||!transitionAllowed(before,after,plan,version))return unavailable('invalid-plan');
  }
  const opened=await open(factory,plan!==null&&plan.before===null,signal,version,plan?.after,guard);
  if(opened.status!=='open')return plan&&opened.status==='absent'?{status:'conflict'}:opened;
  const {db}=opened;
  if(signal?.aborted||!guard()){db.close();return unavailable('cancelled-or-unknown')}
  return new Promise(resolve=>{
    let tx:IDBTransaction|undefined,done=false,result:InternalAnchorResult|undefined;
    let issue=unavailable();
    const finish=(r:InternalAnchorResult)=>{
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
      tx.oncomplete=()=>finish(signal?.aborted||!guard()?unavailable('cancelled-or-unknown'):result??unavailable('readback'));
      tx.onabort=()=>finish(issue);tx.onerror=()=>{issue=unavailable()};
      const store=tx.objectStore(STORE);
      if(store.keyPath!==null||store.autoIncrement||store.indexNames.length){stop('invalid-record');return}
      if(write&&tx.durability!=='strict'){stop('storage');return}
      const count=store.count(),keys=store.getAllKeys(undefined,2),get=store.get(KEY);
      get.onsuccess=()=>{
        if(done||signal?.aborted||!guard()){cancel();return}
        try{
          const raw:unknown=get.result;
          if(count.result>1||keys.result.length!==count.result||
            (count.result===1&&(keys.result[0]!==KEY||raw===undefined))){stop('invalid-record');return}
          const anchor=raw===undefined?null:readStoredAnchor(raw);
          if((raw!==undefined&&!anchor)||(version===2&&raw===undefined)||(version===1&&anchor&&(anchor.state==='initial-protection-pending'||anchor.state==='finalized'||anchor.activationSha256!==undefined||anchor.initialProtection!==undefined))){stop('invalid-record');return}
          if(seeded){
            if(!plan||raw!==plan.after||!anchor){stop('readback');return}
            result=anchorResult(plan.after,anchor,true);return;
          }
          if(!plan){result=anchor?anchorResult(raw as string,anchor,false):{status:'absent'};return}
          if((raw===undefined?null:raw)!==plan.before){result={status:'conflict'};return}
          const next=readStoredAnchor(plan.after);
          if(!next||!transitionAllowed(anchor,next,plan,version)){stop('invalid-plan');return}
          store.put(plan.after,KEY);
          const verify=store.get(KEY);
          verify.onsuccess=()=>{
            if(done||signal?.aborted||!guard()){cancel();return}
            if(verify.result!==plan.after){stop('readback');return}
            result=anchorResult(plan.after,next,true);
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
      return r.status==='initial-pending'?unavailable('invalid-record'):r.status==='verified'||r.status==='conflict'?unavailable('readback'):r;
    },
    async apply(plan,signal){
      const r=await run(factory,plan,signal,version);
      return r.status==='initial-pending'?unavailable('invalid-record'):r.status==='ready'||r.status==='absent'?unavailable('readback'):r;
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


/** A recovered lineage is marked in the wallet metadata and retirement
 * marker, independently of the anchor. Losing the anchor cannot silently
 * turn it into an ordinary wallet awaiting its first seal. */
function recoveredBinding(binding:RecoveryBinding):boolean{
  return readLegacyRetirement(binding.retirement)?.recoveryReservationId!==undefined;
}
function browserRecoveryMarkerMatches(factory:IDBFactory,binding:RecoveryBinding):boolean{
  try{return readLegacyRetirement(binding.retirement)?.origin===binding.origin&&typeof indexedDB!=='undefined'&&factory===indexedDB&&location.origin===binding.origin&&globalThis.isSecureContext===true&&
    handoverOrigin(binding.origin)&&localStorage.getItem(PROFILE_REPLACEMENT_MARKER_KEY)===binding.retirement&&
    !!navigator.serviceWorker&&!navigator.serviceWorker.controller}catch{return false}
}
export function recoveredMarkerMatches(factory:IDBFactory,binding:RecoveryBinding,strictBrowser=false):boolean{
  return !strictBrowser&&!recoveredBinding(binding)||browserRecoveryMarkerMatches(factory,binding);
}
type RequiredTarget='present'|'absent'|'either';
async function liveBoundRecoveryAuthority(factory:IDBFactory,binding:RecoveryBinding,required:RequiredTarget,signal?:AbortSignal):Promise<boolean>{
  if(signal?.aborted||!browserRecoveryMarkerMatches(factory,binding))return false;
  try{
    const port=browserCutoverPort();
    async function inventory(){
      if(signal?.aborted||!browserRecoveryMarkerMatches(factory,binding))return false;
      const workers=await withTimeout(navigator.serviceWorker.getRegistrations(),WAIT_MS,'Recovered authority workers');
      if(!Array.isArray(workers)||workers.length)return false;
      const target=await targetInventory(factory,signal,true);
      return !signal?.aborted&&target!=='unknown'&&(required==='either'||target===required)&&browserRecoveryMarkerMatches(factory,binding);
    }
    if(!await inventory())return false;
    const first=await port.capture(binding.retirement,signal);
    if(!await legacyCoreMatches(first,binding.retirement,signal))return false;
    const second=await port.capture(binding.retirement,signal);
    return await legacyCoreMatches(second,binding.retirement,signal)&&await inventory();
  }catch{return false}
}
async function liveRecoveredAuthority(factory:IDBFactory,binding:RecoveryBinding,required:RequiredTarget,signal?:AbortSignal){
  return recoveredBinding(binding)&&await liveBoundRecoveryAuthority(factory,binding,required,signal);
}
// Called only while owning the profile lock. The journal lock is acquired
// second. Untagged experimental v2 fixtures retain their earlier contract;
// recovered lineages never use that weaker path.
async function withRecoveredAuthority<T>(factory:IDBFactory,binding:RecoveryBinding,failure:T,
  work:(verify:()=>Promise<boolean>)=>Promise<T>,signal?:AbortSignal,required:RequiredTarget='present',strictBrowser=false):Promise<T>{
  if(!strictBrowser&&!recoveredBinding(binding))return work(async()=>!signal?.aborted);
  const gate=await withDurableJournalGate<T>('exclusive',async()=>{
    const verify=()=>liveBoundRecoveryAuthority(factory,binding,required,signal);
    return await verify()?work(verify):failure;
  },{signal});
  return gate.status==='completed'?gate.value:failure;
}

/** Internal composition: the caller holds the private, version-two-only
 * backing. This wrapper never exposes a seed, restore or raw anchor writer.
 * All participating seals and writes share the profile lock. Old anchor
 * clients request version one and cannot reopen the version-two anchor. */
export function wrapProtectedCutoverStore(factory:IDBFactory,wallet:Wallet,binding:RecoveryBinding,strictBrowser=false):ProtectedCutoverStore{
  const stable=Object.freeze({origin:binding.origin,retirement:binding.retirement});
  const anchors=anchorStore(factory,2),requiresLive=strictBrowser||recoveredBinding(stable);
  const admitted=(anchor:RecoveryAnchor)=>!strictBrowser||recoveredBinding(stable)||
    anchor.state!=='finalized'&&anchor.initialProtection==='v1-to-v2';
  const eligible=()=>isProtectedCutoverBacking(wallet,factory)&&wallet.databaseName===CUTOVER_DATABASE&&typeof location!=='undefined'&&
    location.origin===stable.origin&&handoverOrigin(stable.origin)&&(!strictBrowser||browserRecoveryMarkerMatches(factory,stable));
  async function read(signal?:AbortSignal):Promise<TransactionRead>{
    if(signal?.aborted)return denied('cancelled-or-unknown');
    try{
      if(!eligible())return denied();
      const result=await wallet.read(signal);
      if(signal?.aborted)return denied('cancelled-or-unknown');
      return result.status==='ready'&&!bindingMatches(result.snapshot,stable)?denied('invalid-record'):result;
    }catch{return denied('storage')}
  }
  // Recheck the exact preflight observation after acquiring the second lock.
  // Never touch legacy storage for a reserved, finalized, missing or corrupt anchor.
  async function unchanged(current:TransactionSnapshot,old:RecoveryAnchorRead,signal?:AbortSignal){
    if(!requiresLive)return !signal?.aborted;
    const latest=await read(signal),anchor=await anchors.read(signal);
    return !signal?.aborted&&latest.status==='ready'&&latest.snapshot.revision===current.revision&&
      sameRawSnapshot(latest.snapshot.entries,current.entries)&&
      (old.status==='ready'?anchor.status==='ready'&&anchor.raw===old.raw:
        old.status==='absent'&&anchor.status==='absent');
  }
  async function readGameplay(signal?:AbortSignal):Promise<TransactionRead>{
    if(signal?.aborted)return denied('cancelled-or-unknown');
    const lock=await withProfileWriteLock<TransactionRead>(async()=>{
      const current=await read(signal);
      if(current.status!=='ready')return current.status==='uninitialized'?denied('invalid-record'):current;
      const found=await anchors.read(signal);
      if(signal?.aborted)return denied('cancelled-or-unknown');
      if(found.status!=='ready'||!admitted(found.anchor)||(found.anchor.state==='reserved'||found.anchor.state==='finalized')||
        !anchorMatches(found.anchor,stable,current.snapshot.revision)||
        found.anchor.state==='sealed'&&found.anchor.revision!==current.snapshot.revision)
        return denied('invalid-record');
      return withRecoveredAuthority<TransactionRead>(factory,stable,denied('invalid-record'),async verify=>
        await unchanged(current.snapshot,found,signal)&&await verify()?current:denied('invalid-record'),signal,'present',strictBrowser);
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
      if(requiresLive&&old.status==='absent')return sealBlocked('anchor');
      if(old.status==='unavailable'||old.status==='ready'&&
        (!admitted(old.anchor)||!anchorMatches(old.anchor,stable,current.snapshot.revision)||(old.anchor.state==='reserved'||old.anchor.state==='finalized')))
        return sealBlocked('anchor');
      return withRecoveredAuthority<SealResult>(factory,stable,sealBlocked('authority'),async verify=>{
      if(!await unchanged(current.snapshot,old,signal))return sealBlocked('anchor-unconfirmed');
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
          confirmed.status!=='ready'||confirmed.raw!==old.raw||!await verify())return sealBlocked('anchor-unconfirmed');
        return {status:'verified',raw:confirmed.raw,anchor:confirmed.anchor};
      }
      const prepared=await planRecoverySeal({databaseName:CUTOVER_DATABASE,read},json,stable,
        old.status==='ready'?old.raw:null,'seal',signal);
      if(prepared.status!=='planned')return sealBlocked(prepared.reason);
      if(signal?.aborted)return sealBlocked('cancelled');
      if(!await verify()||!recoveredMarkerMatches(factory,stable,strictBrowser))return sealBlocked('authority');
      const applied=await anchors.apply(prepared.plan,signal);
      if(applied.status!=='verified'||applied.raw!==prepared.plan.after)return sealBlocked('anchor-unconfirmed');
      const verified=await anchors.read(signal);
      if(verified.status!=='ready'||verified.raw!==applied.raw||signal?.aborted||!await verify())return sealBlocked('anchor-unconfirmed');
      return applied;
      },signal,'present',strictBrowser);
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
      if(found.status!=='ready'||!admitted(found.anchor)||!anchorMatches(found.anchor,stable,expectedRevision)||found.anchor.state==='reserved'||found.anchor.state==='finalized')
        return denied();
      return withRecoveredAuthority<TransactionResult<T>>(factory,stable,denied(),async verify=>{
      if(!await unchanged(current.snapshot,found,signal)||!await verify())return denied();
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
      if(!await verify())return denied('readback');
      type Attempt={kind:'drift'}|{kind:'operation';value:T};
      const result=await wallet.transact<Attempt>(expectedRevision,draft=>{
        if(signal?.aborted||!recoveredMarkerMatches(factory,stable,strictBrowser)||draft.length!==current.snapshot.entries.length||
          current.snapshot.entries.some(r=>draft.getItem(r.key)!==r.raw))
          return {commit:false,value:{kind:'drift'}};
        const d=operation(draft);
        if(!d||typeof d.commit!=='boolean')throw Error('Synchronous decision required');
        if(d.commit&&!walletStateExists(draft))return {commit:false,value:{kind:'drift'}};
        return {commit:d.commit,value:{kind:'operation',value:d.value}};
      },signal);
      if(result.status!=='committed'&&result.status!=='rejected')return result;
      if(!await verify())return denied('readback');
      return result.value.kind==='drift'?denied('readback'):{...result,value:result.value.value};
      },signal,'present',strictBrowser);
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
async function targetInventory(factory:IDBFactory,signal?:AbortSignal,fencedOnly=false):Promise<TargetInventory>{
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
    if(fencedOnly&&target&&target.version!==2)return 'unknown';
    return target?'present':'absent';
  }catch{return 'unknown'}
}

/** Only an absent target can be born here. Schema, generation, and all
 * physical rows commit in one versionchange transaction. No existing
 * database (even an empty version-two one) is initialized or overwritten. */
function birthReservedTarget(factory:IDBFactory,expected:PartitionState,signal?:AbortSignal,stillAuthorized=()=>true):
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
        if(!tx||done||signal?.aborted||!stillAuthorized()||e.oldVersion!==0||req.result.version!==2||
          req.result.objectStoreNames.length!==0){cancel();return}
        creating=true;
        try{
          const head=req.result.createObjectStore('revision');
          const rows=req.result.createObjectStore('records',{keyPath:'key'});
          head.add(expected.head,'head');
          for(const row of expected.entries)rows.add(row);
          const h=head.get('head'),keys=head.getAllKeys(undefined,2),all=rows.getAll();
          all.onsuccess=()=>{
            if(done||signal?.aborted||!stillAuthorized()){cancel();return}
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
  decision:'stage'|'resume'|'cancel',signal?:AbortSignal,expect?:BrowserRecoveryExpectation):Promise<RecoveryStageResult>{
  if(decision==='cancel'||signal?.aborted)return stageDenied('cancelled');
  if(decision!=='stage'&&decision!=='resume')return stageDenied('decision');
  try{
    const stable=Object.freeze({origin:binding.origin,retirement:binding.retirement});
    const markerMatches=()=>expect?expect.marker===stable.retirement&&browserRecoveryMarkerMatches(factory,stable):recoveredMarkerMatches(factory,stable);
    if(typeof location==='undefined'||location.origin!==stable.origin||!handoverOrigin(stable.origin)||expect&&!markerMatches())
      return stageDenied('binding');
    // Validate and pack before acquiring the lock. Never let a malformed file
    // reserve a generation or allocate persistent storage.
    const checked=await inspectCutoverRecovery(json,stable,signal);
    if(checked.status!=='inspected')return stageDenied(checked.reason);
    const packed=await packProfileRows(checked.snapshot.entries,signal);
    if(signal?.aborted)return stageDenied('cancelled');
    const lock=await withProfileWriteLock<RecoveryStageResult>(()=>withRecoveredAuthority<RecoveryStageResult>(factory,stable,stageDenied('authority'),async verify=>{
      const anchors=anchorStore(factory,2);
      if(signal?.aborted)return stageDenied('cancelled');
      const observed=await anchors.read(signal);
      if(observed.status!=='ready'||expect&&observed.raw!==expect.anchorRaw)return stageDenied('anchor');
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
        if(!await verify()||!markerMatches())return stageDenied('authority');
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
      if(!await verify()||!markerMatches())return stageDenied('authority');
      const created=inventory==='absent'?await birthReservedTarget(factory,target,signal,markerMatches):'existing';
      if(created==='unknown'||signal?.aborted)return stageDenied('reserved-target-unconfirmed');
      const physical=await readFencedCutoverPartition(factory,signal);
      if(physical.status!=='ready'||physical.snapshot.revision!==partitionRevision(target.head))
        return stageDenied('reserved-target-conflict');
      const logical=await unpackProfileRows(physical.snapshot.entries,signal);
      if(!sameRawSnapshot(logical,checked.snapshot.entries))return stageDenied('reserved-target-conflict');
      const last=await anchors.read(signal);
      if(last.status!=='ready'||last.raw!==raw||signal?.aborted||!await verify())return stageDenied('reservation-unconfirmed');
      return {status:created==='created'?'staged':'already-staged',revision:physical.snapshot.revision,
        sourceRevision:checked.snapshot.revision,reservationId:reserved.anchor.reservationId,rows:logical.length};
    },signal,'either',!!expect),{signal});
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
  decision:'prepare'|'resume'|'cancel',signal?:AbortSignal,expect?:BrowserRecoveryExpectation):Promise<RecoveryBindingPreparation>{
  if(decision==='cancel'||signal?.aborted)return preparationBlocked('cancelled');
  if(decision!=='prepare'&&decision!=='resume')return preparationBlocked('decision');
  try{
    const stable=Object.freeze({origin:binding.origin,retirement:binding.retirement});
    const markerMatches=()=>expect?expect.marker===stable.retirement&&browserRecoveryMarkerMatches(factory,stable):recoveredMarkerMatches(factory,stable);
    if(typeof location==='undefined'||location.origin!==stable.origin||!handoverOrigin(stable.origin)||expect&&!markerMatches())
      return preparationBlocked('binding');
    const checked=await inspectCutoverRecovery(json,stable,signal);
    if(checked.status!=='inspected')return preparationBlocked(checked.reason);
    if(signal?.aborted)return preparationBlocked('cancelled');
    const held=await withProfileWriteLock<RecoveryBindingPreparation>(()=>withRecoveredAuthority<RecoveryBindingPreparation>(factory,stable,preparationBlocked('authority'),async verify=>{
      const anchors=anchorStore(factory,2);
      const reserved=await anchors.read(signal);
      if(reserved.status!=='ready'||expect&&reserved.raw!==expect.anchorRaw||!matchesReserved(reserved.anchor,stable,checked))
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
        if(!await verify()||!markerMatches())return preparationBlocked('authority');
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
      if(last.status!=='ready'||last.raw!==reserved.raw||signal?.aborted||!await verify())return preparationBlocked('reservation-unconfirmed');
      return {status:observation.status==='staged'?'prepared':'already-prepared',revision:observation.after.revision,
        sourceRevision:observation.sourceRevision,reservationId:observation.reservationId,nextRetirement:observation.nextRetirement};
    },signal,'present',!!expect),{signal});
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
  decision:'finalize'|'resume'|'cancel',signal?:AbortSignal,expect?:BrowserRecoveryExpectation):Promise<RecoveryFinalization>{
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
      if(anchor.status!=='ready'||expect&&anchor.raw!==expect.anchorRaw)return finalizationBlocked('reservation');
      const physical=await readFencedCutoverPartition(factory,signal);
      if(physical.status!=='ready')return finalizationBlocked('target');
      const observedSnapshot=physical.snapshot;
      const entries=await unpackProfileRows(observedSnapshot.entries,signal);
      const observation=await classifyReservedFinalization(checked,stable,anchor.raw,
        {revision:physical.snapshot.revision,entries},signal);
      if(observation.status==='blocked')return observation;
      const marker=port.readMarker();
      if(expect&&marker!==expect.marker)return finalizationBlocked('retirement');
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
        const plan:CoordinatorPlan=Object.freeze({kind:'finalize',before:observation.beforeRaw,after:observation.afterRaw});
        coordinatorPlans.set(plan,factory);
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




export type LiveFinalizedAdmission=
  {readonly status:'matched';readonly revision:string;readonly reservationId:string;
    readonly binding:RecoveryBinding;readonly finalizedRaw:string;readonly checkpointSha256:string}|
  {readonly status:'blocked';readonly reason:string};
const admissionBlocked=(reason:string):LiveFinalizedAdmission=>({status:'blocked',reason});

/** Read-only admission evidence for the exact recovered generation.
 * This deliberately cannot create a seal or enable gameplay. A future
 * activation CAS and every live gameplay operation must enforce authority
 * again; an observation alone must never become a write capability. */
export async function inspectFinalizedRecoveryAdmission(factory:IDBFactory,originalJson:string,
  currentJson:string,binding:RecoveryBinding,signal?:AbortSignal):Promise<LiveFinalizedAdmission>{
  if(signal?.aborted)return admissionBlocked('cancelled');
  try{
    const stable=Object.freeze({origin:binding.origin,retirement:binding.retirement});
    if(typeof indexedDB==='undefined'||factory!==indexedDB||typeof location==='undefined'||
      location.origin!==stable.origin||!handoverOrigin(stable.origin))return admissionBlocked('binding');
    const port=browserCutoverPort(),anchors=anchorStore(factory,2);
    async function inventory(){
      if(signal?.aborted||port.readMarker()!==stable.retirement||navigator.serviceWorker.controller)return false;
      const workers=await withTimeout(navigator.serviceWorker.getRegistrations(),WAIT_MS,'Admission workers');
      if(!Array.isArray(workers)||workers.length||await targetInventory(factory,signal)!=='present')return false;
      return !signal?.aborted&&!navigator.serviceWorker.controller&&port.readMarker()===stable.retirement;
    }
    const result=await port.exclusive<LiveFinalizedAdmission>(async()=>{
      if(!await inventory())return admissionBlocked(signal?.aborted?'cancelled':'authority');
      const anchor=await anchors.read(signal);
      if(anchor.status!=='ready'||anchor.anchor.state!=='finalized')return admissionBlocked('finalization');
      const target=await readFencedCutoverPartition(factory,signal);
      if(target.status!=='ready')return admissionBlocked('target');
      const physical=target.snapshot;
      const entries=await unpackProfileRows(physical.entries,signal);
      const evidence=await inspectFinalizedAdmission(originalJson,currentJson,anchor.raw,stable,
        {revision:physical.revision,entries},signal);
      if(evidence.status==='blocked')return evidence;
      const first=await port.capture(stable.retirement,signal);
      if(!await legacyCoreMatches(first,stable.retirement,signal))return admissionBlocked('authority');
      const second=await port.capture(stable.retirement,signal);
      if(!await legacyCoreMatches(second,stable.retirement,signal)||!await inventory())
        return admissionBlocked(signal?.aborted?'cancelled':'authority');
      const last=await readFencedCutoverPartition(factory,signal);
      if(last.status!=='ready'||last.snapshot.revision!==physical.revision||
        !sameRawSnapshot(last.snapshot.entries,physical.entries))return admissionBlocked('target-changed');
      const confirmed=await anchors.read(signal);
      if(confirmed.status!=='ready'||confirmed.raw!==anchor.raw)return admissionBlocked('finalization-changed');
      if(!await inventory())return admissionBlocked(signal?.aborted?'cancelled':'authority');
      if(binding.origin!==stable.origin||binding.retirement!==stable.retirement)
        return admissionBlocked('observation-changed');
      return Object.freeze({status:'matched',revision:evidence.snapshot.revision,
        reservationId:evidence.reservationId,binding:evidence.binding,finalizedRaw:evidence.finalizedRaw,
        checkpointSha256:evidence.checkpointSha256});
    },signal);
    return result??admissionBlocked(signal?.aborted?'cancelled':'lock');
  }catch{return admissionBlocked(signal?.aborted?'cancelled':'storage')}
}




export type RecoveryActivation=
  {readonly status:'activated'|'already-activated';readonly revision:string;readonly reservationId:string;
    readonly checkpointSha256:string;readonly activationSha256:string}|
  {readonly status:'blocked';readonly reason:string};
const activationBlocked=(reason:string):RecoveryActivation=>({status:'blocked',reason});

/** Explicit activation of a recovered v2 generation. The original and
 * current portable files plus the exact finalized receipt are revalidated
 * against live storage; the caller's prior inspection is NOT a permit.
 * The only write is the private strict anchor CAS. Neither wallet nor
 * retirement marker is created, replaced or mutated here. */
export async function activateFinalizedRecovery(factory:IDBFactory,originalJson:string,currentJson:string,
  finalizedRaw:string,binding:RecoveryBinding,decision:'activate'|'resume'|'cancel',
  signal?:AbortSignal):Promise<RecoveryActivation>{
  if(decision==='cancel'||signal?.aborted)return activationBlocked('cancelled');
  if(decision!=='activate'&&decision!=='resume')return activationBlocked('decision');
  try{
    const stable=Object.freeze({origin:binding.origin,retirement:binding.retirement});
    const marker=readLegacyRetirement(stable.retirement),receipt=readRecoveryAnchor(finalizedRaw);
    if(typeof indexedDB==='undefined'||factory!==indexedDB||typeof location==='undefined'||
      location.origin!==stable.origin||!handoverOrigin(stable.origin)||!marker?.recoveryReservationId||
      !receipt||receipt.state!=='finalized'||receipt.origin!==stable.origin||receipt.retirement!==stable.retirement)
      return activationBlocked('binding');
    const original=readRecoveryAnchor(receipt.reservation);
    if(!original||original.state!=='reserved'||original.reservationId!==marker.recoveryReservationId)
      return activationBlocked('reservation');
    const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(finalizedRaw));
    const activationSha256=Array.from(new Uint8Array(bytes),n=>n.toString(16).padStart(2,'0')).join('');
    if(signal?.aborted)return activationBlocked('cancelled');
    const port=browserCutoverPort(),anchors=anchorStore(factory,2);
    const result=await port.exclusive<RecoveryActivation>(async()=>{
      const verify=()=>liveRecoveredAuthority(factory,stable,'present',signal);
      if(!await verify())return activationBlocked(signal?.aborted?'cancelled':'authority');
      const observed=await anchors.read(signal);
      if(observed.status!=='ready')return activationBlocked('anchor');
      if(observed.raw!==finalizedRaw&&(observed.anchor.state!=='sealed'||observed.anchor.activationSha256!==activationSha256))
        return activationBlocked('anchor');
      const target=await readFencedCutoverPartition(factory,signal);
      if(target.status!=='ready')return activationBlocked('target');
      const physical=target.snapshot,entries=await unpackProfileRows(physical.entries,signal);
      const evidence=await inspectFinalizedAdmission(originalJson,currentJson,finalizedRaw,stable,
        {revision:physical.revision,entries},signal);
      if(evidence.status==='blocked')return evidence;
      const after=JSON.stringify({schemaVersion:1,origin:stable.origin,retirement:stable.retirement,
        revision:evidence.snapshot.revision,checkpointSha256:evidence.checkpointSha256,activationSha256,state:'sealed'});
      const next=readRecoveryAnchor(after);
      if(!next||next.state!=='sealed')return activationBlocked('anchor');
      const pending=observed.raw===finalizedRaw;
      if(!pending&&observed.raw!==after)return activationBlocked('activation-conflict');
      async function exact(expected:string){
        const current=await readFencedCutoverPartition(factory,signal);
        if(current.status!=='ready'||current.snapshot.revision!==physical.revision||
          !sameRawSnapshot(current.snapshot.entries,physical.entries))return false;
        const found=await anchors.read(signal);
        return !signal?.aborted&&found.status==='ready'&&found.raw===expected;
      }
      if(!await verify()||!await exact(observed.raw)||!recoveredMarkerMatches(factory,stable))
        return activationBlocked('authority');
      if(pending){
        const plan:CoordinatorPlan=Object.freeze({kind:'admit',before:finalizedRaw,after});
        coordinatorPlans.set(plan,factory);
        const applied=await run(factory,plan,signal,2);
        if(applied.status!=='verified'||applied.raw!==after)return activationBlocked('activation-unconfirmed');
      }
      if(!await exact(after)||!await verify()||!await exact(after)||!recoveredMarkerMatches(factory,stable))
        return activationBlocked('activation-unconfirmed');
      return Object.freeze({status:pending?'activated':'already-activated',revision:evidence.snapshot.revision,
        reservationId:evidence.reservationId,checkpointSha256:evidence.checkpointSha256,activationSha256});
    },signal);
    return result??activationBlocked(signal?.aborted?'cancelled':'lock');
  }catch{return activationBlocked(signal?.aborted?'cancelled':'storage')}
}




export type FinalizedRecoveryCheckpoint=
  {readonly status:'ready';readonly file:Extract<RecoveryExport,{status:'ready'}>;readonly finalizedRaw:string;
    readonly reservationId:string}|{readonly status:'blocked';readonly reason:string};

/** Prepare a portable checkpoint for the finalized target, without sealing,
 * activating or writing any profile data. The old file is checked against the
 * consumed reservation, not the current marker. Both files are checked against
 * an exact observed target while holding the existing profile/journal locks. */
export async function prepareFinalizedRecoveryCheckpoint(factory:IDBFactory,originalJson:string,
  binding:RecoveryBinding,signal?:AbortSignal):Promise<FinalizedRecoveryCheckpoint>{
  const blocked=(reason:string):FinalizedRecoveryCheckpoint=>({status:'blocked',reason});
  if(signal?.aborted)return blocked('cancelled');
  try{
    const stable=Object.freeze({origin:binding.origin,retirement:binding.retirement});
    if(typeof indexedDB==='undefined'||factory!==indexedDB||typeof location==='undefined'||
      location.origin!==stable.origin||!handoverOrigin(stable.origin)||!recoveredBinding(stable)||
      !recoveredMarkerMatches(factory,stable))return blocked('binding');
    const port=browserCutoverPort(),anchors=anchorStore(factory,2);
    const result=await port.exclusive<FinalizedRecoveryCheckpoint>(async()=>{
      if(await targetInventory(factory,signal)!=='present')return blocked('target');
      const observed=await anchors.read(signal);
      if(observed.status!=='ready'||observed.anchor.state!=='finalized'||
        observed.anchor.origin!==stable.origin||observed.anchor.retirement!==stable.retirement)return blocked('finalization');
      const target=await readFencedCutoverPartition(factory,signal);
      if(target.status!=='ready')return blocked('target');
      const physical=target.snapshot,entries=await unpackProfileRows(physical.entries,signal);
      const logical=Object.freeze({revision:physical.revision,entries});
      const prior=readRecoveryAnchor(observed.anchor.reservation);
      if(!prior||prior.state!=='reserved')return blocked('reservation');
      const originalBinding={origin:prior.origin,retirement:prior.retirement};
      const old=await inspectCutoverRecovery(originalJson,originalBinding,signal);
      if(old.status!=='inspected')return blocked('original-'+old.reason);
      const final=await classifyReservedFinalization(old,originalBinding,observed.raw,logical,signal);
      if(final.status!=='finalized'||final.afterRaw!==observed.raw||final.nextRetirement!==stable.retirement)
        return blocked('finalization-conflict');
      if(!await liveRecoveredAuthority(factory,stable,'present',signal))return blocked('authority');
      const observedRaw=observed.raw;
      async function exact():Promise<TransactionRead>{
        const latest=await readFencedCutoverPartition(factory,signal),anchor=await anchors.read(signal);
        if(signal?.aborted||latest.status!=='ready'||latest.snapshot.revision!==physical.revision||
          !sameRawSnapshot(latest.snapshot.entries,physical.entries)||anchor.status!=='ready'||
          anchor.raw!==observedRaw)return denied('readback');
        return {status:'ready',snapshot:logical};
      }
      const file=await exportCutoverRecovery({databaseName:CUTOVER_DATABASE,read:exact},logical.revision,stable,signal);
      if(file.status!=='ready')return file;
      const evidence=await inspectFinalizedAdmission(originalJson,file.json,observed.raw,stable,logical,signal);
      if(evidence.status!=='matched')return evidence;
      if(!await liveRecoveredAuthority(factory,stable,'present',signal)||(await exact()).status!=='ready'||
        !recoveredMarkerMatches(factory,stable)||signal?.aborted||
        binding.origin!==stable.origin||binding.retirement!==stable.retirement)return blocked('observation-changed');
      return Object.freeze({status:'ready',file,finalizedRaw:observed.raw,reservationId:evidence.reservationId});
    },signal);
    return result??blocked(signal?.aborted?'cancelled':'lock');
  }catch{return blocked(signal?.aborted?'cancelled':'storage')}
}


// The browser workflow is deliberately separate from the historical source
// fixture APIs. A preview is an in-memory, one-use observation, not a durable
// write permission. Every mutation rechecks its exact anchor under the locks.
type BrowserRecoveryExpectation={readonly anchorRaw:string;readonly marker:string};
export type PendingRecoveryPhase='stage'|'resume'|'prepare'|'finalize';
export interface PendingRecoveryPreview {
  readonly status:'ready';readonly phase:PendingRecoveryPhase;readonly binding:RecoveryBinding;
  readonly marker:string;readonly reservationId:string|null;readonly summary:RecoverySummary;
}
export type PendingRecoveryInspection=PendingRecoveryPreview|
  {readonly status:'select-file';readonly marker:string}|
  {readonly status:'blocked';readonly reason:string};
const pendingBlocked=(reason:string)=>({status:'blocked' as const,reason});
const pendingPreviews=new WeakMap<PendingRecoveryPreview,{factory:IDBFactory;json:string;expect:BrowserRecoveryExpectation}>();
function reservedNextMarker(anchor:ReservedAnchor):string|null{
  const old=readLegacyRetirement(anchor.retirement);
  if(!old)return null;
  const {schemaVersion,id,origin,sourceSha256,coreSha256}=old;
  const stagedRevision=anchor.targetGeneration+':0';
  const next=retirementFor({schemaVersion,id,origin,sourceSha256,coreSha256,phase:'active',
    stagedRevision,recoveryReservationId:anchor.reservationId},stagedRevision);
  return next?JSON.stringify(next):null;
}

/** Read-only selection of one possible next step. Do not initialize a missing
 * anchor, resurrect a finalized/revoked reservation, or guess from a filename.
 * The original file is bound to the anchor's old lineage even after a partial
 * finalization has advanced the live marker. */
export async function inspectPendingRecovery(factory:IDBFactory,json?:string,
  signal?:AbortSignal):Promise<PendingRecoveryInspection>{
  if(signal?.aborted)return pendingBlocked('cancelled');
  try{
    if(typeof indexedDB==='undefined'||factory!==indexedDB||typeof location==='undefined'||!handoverOrigin(location.origin))
      return pendingBlocked('binding');
    const port=browserCutoverPort(),origin=port.origin,marker=port.readMarker();
    if(!marker||!browserRecoveryMarkerMatches(factory,{origin,retirement:marker}))return pendingBlocked('binding');
    const liveBinding=Object.freeze({origin,retirement:marker}),anchors=anchorStore(factory,2);
    const result=await port.exclusive<PendingRecoveryInspection>(async()=>{
      const inventory=await targetInventory(factory,signal,true);
      if(inventory==='unknown')return pendingBlocked('inventory');
      const observed=await anchors.read(signal);
      if(observed.status!=='ready')return pendingBlocked('anchor');
      const observedRaw=observed.raw,anchor=observed.anchor;
      if(anchor.origin!==origin||anchor.state!=='sealed'&&anchor.state!=='reserved')return pendingBlocked('anchor');
      const old=anchor.retirement===marker;
      const moved=anchor.state==='reserved'&&reservedNextMarker(anchor)===marker;
      if(anchor.state==='sealed'&&(!old||inventory!=='absent')||
        anchor.state==='reserved'&&(!old&&!moved||moved&&inventory!=='present'))return pendingBlocked('binding');
      if(!await liveBoundRecoveryAuthority(factory,liveBinding,inventory,signal))return pendingBlocked('authority');
      async function stable(){
        const again=await anchors.read(signal);
        return !signal?.aborted&&again.status==='ready'&&again.raw===observedRaw&&
          await targetInventory(factory,signal,true)===inventory&&browserRecoveryMarkerMatches(factory,liveBinding);
      }
      if(json===undefined)return await stable()?{status:'select-file',marker}:pendingBlocked('observation-changed');
      const binding=Object.freeze({origin,retirement:anchor.retirement});
      const checked=await inspectCutoverRecovery(json,binding,signal);
      if(checked.status!=='inspected')return checked;
      if(checked.snapshot.revision!==anchor.revision||checked.summary.sha256!==anchor.checkpointSha256)
        return pendingBlocked('checkpoint-mismatch');
      let phase:PendingRecoveryPhase,reservationId:string|null=null;
      let physical:TransactionSnapshot|undefined;
      if(anchor.state==='sealed')phase='stage';
      else if(anchor.state==='reserved'){
        reservationId=anchor.reservationId;
        if(inventory==='absent')phase='resume';
        else{
          const target=await readFencedCutoverPartition(factory,signal);
          if(target.status!=='ready')return pendingBlocked('target');
          physical=target.snapshot;
          const entries=await unpackProfileRows(physical.entries,signal);
          const classified=classifyReservedRecoveryBinding(checked,binding,observedRaw,{revision:physical.revision,entries});
          if(classified.status==='blocked')return classified;
          if(moved&&classified.status!=='prepared')return pendingBlocked('retirement');
          phase=classified.status==='staged'?'prepare':'finalize';
        }
      }else return pendingBlocked('anchor');
      if(!await liveBoundRecoveryAuthority(factory,liveBinding,inventory,signal))return pendingBlocked('authority');
      if(physical){
        const current=await readFencedCutoverPartition(factory,signal);
        if(current.status!=='ready'||current.snapshot.revision!==physical.revision||
          !sameRawSnapshot(current.snapshot.entries,physical.entries))return pendingBlocked('target-changed');
      }
      if(!await stable())return pendingBlocked('observation-changed');
      const preview:PendingRecoveryPreview=Object.freeze({status:'ready',phase,binding,marker,reservationId,summary:checked.summary});
      pendingPreviews.set(preview,{factory,json,expect:Object.freeze({anchorRaw:observedRaw,marker})});
      return preview;
    },signal);
    return result??pendingBlocked(signal?.aborted?'cancelled':'lock');
  }catch{return pendingBlocked(signal?.aborted?'cancelled':'storage')}
}

export type PendingRecoveryResult=RecoveryStageResult|RecoveryBindingPreparation|RecoveryFinalization;
/** One user-confirmed step only. On unknown outcome, discard the preview and
 * observe the exact surviving evidence; never retry a write automatically. */
export async function advancePendingRecovery(factory:IDBFactory,preview:PendingRecoveryPreview,
  decision:PendingRecoveryPhase|'cancel',signal?:AbortSignal):Promise<PendingRecoveryResult>{
  const issued=pendingPreviews.get(preview);
  if(!issued||issued.factory!==factory)return pendingBlocked('preview');
  pendingPreviews.delete(preview);
  if(decision==='cancel'||signal?.aborted)return pendingBlocked('cancelled');
  if(decision!==preview.phase)return pendingBlocked('decision');
  const {json,expect}=issued;
  switch(decision){
    case 'stage':case 'resume':
      return stageProtectedRecovery(factory,json,preview.binding,decision,signal,expect);
    case 'prepare':
      return prepareReservedRecoveryBinding(factory,json,preview.binding,'prepare',signal,expect);
    case 'finalize':
      return finalizeReservedRecovery(factory,json,preview.binding,'finalize',signal,expect);
  }
}


// Initial ordinary V3 protection. The independent pending record is written
// BEFORE the irreversible version fence; it is not a seal, so a lost target
// cannot be recreated from it. No UI, implicit migration or gameplay admission.
type InitialInventory={version:1|2;anchor:boolean};
async function initialInventory(factory:IDBFactory,signal?:AbortSignal):Promise<InitialInventory|null>{
  try{
    if(signal?.aborted)return null;
    const list=await withTimeout(factory.databases(),WAIT_MS,'Initial protection inventory');
    if(signal?.aborted||!Array.isArray(list)||list.some(x=>typeof x.name!=='string'||!x.name||
      typeof x.version!=='number'||!Number.isSafeInteger(x.version)||x.version<1)||
      new Set(list.map(x=>x.name)).size!==list.length||
      list.some(x=>x.name!.startsWith('bodyforge:experimental-profile:')&&x.name!==CUTOVER_DATABASE))return null;
    const target=list.find(x=>x.name===CUTOVER_DATABASE),anchor=list.find(x=>x.name===RECOVERY_ANCHOR_DATABASE);
    if(!target||target.version!==1&&target.version!==2||anchor&&anchor.version!==2)return null;
    return {version:target.version,anchor:!!anchor};
  }catch{return null}
}
const sameInitialInventory=(a:InitialInventory|null,b:InitialInventory)=>!!a&&a.version===b.version&&a.anchor===b.anchor;
const initialBlocked=(reason:string)=>({status:'blocked' as const,reason});
const ordinaryBrowserBinding=(factory:IDBFactory,binding:RecoveryBinding,signal?:AbortSignal)=>
  !signal?.aborted&&!recoveredBinding(binding)&&browserRecoveryMarkerMatches(factory,binding);
async function verifyInitialAuthority(factory:IDBFactory,binding:RecoveryBinding,inventory:InitialInventory,signal?:AbortSignal){
  try{
    if(!ordinaryBrowserBinding(factory,binding,signal))return false;
    const port=browserCutoverPort();
    async function stable(){
      const workers=await withTimeout(navigator.serviceWorker.getRegistrations(),WAIT_MS,'Initial protection workers');
      return Array.isArray(workers)&&workers.length===0&&
        sameInitialInventory(await initialInventory(factory,signal),inventory)&&ordinaryBrowserBinding(factory,binding,signal);
    }
    if(!await stable())return false;
    const a=await port.capture(binding.retirement,signal);
    if(!await legacyCoreMatches(a,binding.retirement,signal))return false;
    const b=await port.capture(binding.retirement,signal);
    return await legacyCoreMatches(b,binding.retirement,signal)&&await stable();
  }catch{return false}
}
async function initialSnapshot(factory:IDBFactory,version:1|2,signal?:AbortSignal):Promise<TransactionSnapshot|null>{
  try{
    const observed=version===1?await createPackedProfileStore(factory,CUTOVER_NAMESPACE).read(signal):
      await readFencedCutoverPartition(factory,signal);
    if(observed.status!=='ready'||signal?.aborted)return null;
    const entries=version===1?observed.snapshot.entries:await unpackProfileRows(observed.snapshot.entries,signal);
    return signal?.aborted?null:{revision:observed.snapshot.revision,entries};
  }catch{return null}
}
const sameInitialSnapshot=(a:TransactionSnapshot|null,b:TransactionSnapshot)=>!!a&&a.revision===b.revision&&sameRawSnapshot(a.entries,b.entries);
type InitialObservation={status:'ready';phase:InitialProtectionPhase;inventory:InitialInventory;anchorRaw:string|null;
  intent:InitialProtectionIntent;summary:RecoverySummary;snapshot:TransactionSnapshot}|ReturnType<typeof initialBlocked>;
async function observeInitial(factory:IDBFactory,json:string,binding:RecoveryBinding,signal?:AbortSignal):Promise<InitialObservation>{
  const inventory=await initialInventory(factory,signal);
  if(!inventory||!await verifyInitialAuthority(factory,binding,inventory,signal))return initialBlocked('authority');
  const found=inventory.anchor?await run(factory,null,signal,2):{status:'absent' as const};
  if(found.status!=='absent'&&found.status!=='initial-pending'||inventory.anchor!==(found.status==='initial-pending'))
    return initialBlocked('anchor');
  const anchorRaw=found.status==='initial-pending'?found.raw:null;
  const checked=await inspectCutoverRecovery(json,binding,signal);
  if(checked.status!=='inspected')return checked;
  const intent=initialProtectionIntent(binding,checked.summary);
  if(!intent)return initialBlocked('binding');
  const phase=initialProtectionPhase(inventory.version,anchorRaw,intent);
  if(!phase)return initialBlocked('transition');
  if(!sameInitialSnapshot(await initialSnapshot(factory,inventory.version,signal),checked.snapshot))
    return initialBlocked('stale-file');
  if(!await verifyInitialAuthority(factory,binding,inventory,signal))return initialBlocked('authority');
  const current=inventory.anchor?await run(factory,null,signal,2):{status:'absent' as const};
  if(anchorRaw===null?current.status!=='absent':current.status!=='initial-pending'||current.raw!==anchorRaw)
    return initialBlocked('anchor-changed');
  if(!sameInitialSnapshot(await initialSnapshot(factory,inventory.version,signal),checked.snapshot)||
    !ordinaryBrowserBinding(factory,binding,signal))return initialBlocked('stale-file');
  return {status:'ready',phase,inventory,anchorRaw,intent,summary:checked.summary,snapshot:checked.snapshot};
}
export interface InitialProtectionPreview {
  readonly status:'ready';readonly phase:InitialProtectionPhase;readonly binding:RecoveryBinding;readonly summary:RecoverySummary;
}
const initialPreviews=new WeakMap<InitialProtectionPreview,{factory:IDBFactory;json:string;observation:InitialObservation&{status:'ready'}}>();
/** Read-only. The actual existing browser factory, untagged marker and live
 * retired legacy bytes must agree. A file alone never grants authority. */
export async function inspectInitialProtection(factory:IDBFactory,json:string,signal?:AbortSignal):
  Promise<InitialProtectionPreview|ReturnType<typeof initialBlocked>>{
  try{
    if(signal?.aborted)return initialBlocked('cancelled');
    const port=browserCutoverPort(),retirement=port.readMarker();
    if(!retirement)return initialBlocked('binding');
    const binding=Object.freeze({origin:port.origin,retirement});
    if(!ordinaryBrowserBinding(factory,binding,signal))return initialBlocked('binding');
    const result=await port.exclusive<InitialObservation>(()=>observeInitial(factory,json,binding,signal),signal);
    if(!result)return initialBlocked('lock');
    if(result.status!=='ready')return result;
    const preview:InitialProtectionPreview=Object.freeze({status:'ready',phase:result.phase,binding,summary:result.summary});
    initialPreviews.set(preview,{factory,json,observation:result});return preview;
  }catch{return initialBlocked(signal?.aborted?'cancelled':'storage')}
}
export type InitialProtectionResult={status:'intent-recorded'|'fenced'|'sealed';revision:string;checkpointSha256:string}|ReturnType<typeof initialBlocked>;
/** A single explicit step consumes its preview. Every attempt re-observes
 * the complete file, source, marker, inventory and exact pending evidence
 * while holding both existing write gates. Unknown outcomes never retry. */
export async function advanceInitialProtection(factory:IDBFactory,preview:InitialProtectionPreview,
  decision:InitialProtectionPhase|'cancel',signal?:AbortSignal):Promise<InitialProtectionResult>{
  const issued=initialPreviews.get(preview);
  if(!issued||issued.factory!==factory)return initialBlocked('preview');
  initialPreviews.delete(preview);
  if(signal?.aborted||decision==='cancel')return initialBlocked('cancelled');
  if(decision!==preview.phase)return initialBlocked('decision');
  try{
    const {json,observation:old}=issued,binding=preview.binding,port=browserCutoverPort();
    const result=await port.exclusive<InitialProtectionResult>(async()=>{
      const current=await observeInitial(factory,json,binding,signal);
      if(current.status!=='ready')return current;
      if(current.phase!==old.phase||current.anchorRaw!==old.anchorRaw||
        !sameInitialInventory(current.inventory,old.inventory)||!sameInitialSnapshot(current.snapshot,old.snapshot))
        return initialBlocked('observation-changed');
      const guard=()=>ordinaryBrowserBinding(factory,binding,signal);
      const exact=()=>verifyInitialAuthority(factory,binding,current.inventory,signal);
      const receipt=(status:'intent-recorded'|'fenced'|'sealed')=>({status,revision:current.intent.revision,checkpointSha256:current.intent.checkpointSha256});
      if(decision==='fence'){
        const planned=await planWriterVersionFence(factory,json,binding,'fence',signal);
        if(planned.status!=='planned')return planned;
        if(!await exact())return initialBlocked('authority');
        const anchor=await run(factory,null,signal,2);
        if(anchor.status!=='initial-pending'||anchor.raw!==current.anchorRaw||!guard())return initialBlocked('anchor-changed');
        const applied=await applyWriterVersionFence(factory,planned.plan,'fence',signal,guard);
        if(applied.status!=='verified')return initialBlocked('fence-unconfirmed');
        const next=await observeInitial(factory,json,binding,signal);
        return next.status==='ready'&&next.phase==='seal'&&next.anchorRaw===current.anchorRaw?receipt('fenced'):initialBlocked('fence-unconfirmed');
      }
      if(decision==='seal'){
        const verified=await inspectWriterVersionFence(factory,json,binding,signal);
        if(verified.status!=='verified')return initialBlocked('fence-unconfirmed');
      }
      const after=decision==='seal'?initialProtectionSeal(current.intent):JSON.stringify(current.intent);
      const kind=decision==='seal'?'initial-seal':decision==='begin'?'initial-begin':'initial-refresh';
      if(!await exact()||!sameInitialSnapshot(await initialSnapshot(factory,current.inventory.version,signal),current.snapshot)||!guard())
        return initialBlocked('observation-changed');
      const plan:CoordinatorPlan=Object.freeze({kind,before:current.anchorRaw,after});
      coordinatorPlans.set(plan,factory);
      const applied=await run(factory,plan,signal,2,guard);
      if(decision==='seal'){
        if(applied.status!=='verified'||applied.raw!==after)return initialBlocked('seal-unconfirmed');
        const readback=await run(factory,null,signal,2);
        if(readback.status!=='ready'||readback.raw!==after||!await exact()||
          !sameInitialSnapshot(await initialSnapshot(factory,2,signal),current.snapshot)||!guard())
          return initialBlocked('seal-unconfirmed');
        return receipt('sealed');
      }
      if(applied.status!=='initial-pending'||applied.raw!==after)return initialBlocked('intent-unconfirmed');
      const next=await observeInitial(factory,json,binding,signal);
      return next.status==='ready'&&next.phase==='fence'&&next.anchorRaw===after?receipt('intent-recorded'):initialBlocked('intent-unconfirmed');
    },signal);
    return result??initialBlocked(signal?.aborted?'cancelled':'lock');
  }catch{return initialBlocked(signal?.aborted?'cancelled':'storage')}
}


export type InitialProtectionEntry={status:'select-file'|'active';binding:RecoveryBinding}|ReturnType<typeof initialBlocked>;
/** Read-only boot classification. A legacy experimental seal without the
 * explicit migration receipt is never sufficient for ordinary admission. */
export async function inspectInitialProtectionEntry(factory:IDBFactory,signal?:AbortSignal):Promise<InitialProtectionEntry>{
  try{
    const port=browserCutoverPort(),retirement=port.readMarker();
    if(!retirement)return initialBlocked('binding');
    const binding=Object.freeze({origin:port.origin,retirement});
    if(!ordinaryBrowserBinding(factory,binding,signal))return initialBlocked('binding');
    const result=await port.exclusive<InitialProtectionEntry>(async()=>{
      const inventory=await initialInventory(factory,signal);
      if(!inventory?.anchor||!await verifyInitialAuthority(factory,binding,inventory,signal))return initialBlocked('authority');
      const observed=await run(factory,null,signal,2);
      const snapshot=await initialSnapshot(factory,inventory.version,signal);
      if(!snapshot||!bindingMatches(snapshot,binding))return initialBlocked('source');
      let status:'select-file'|'active';
      if(observed.status==='initial-pending'){
        const intent=observed.intent;
        const [ig,is]=intent.revision.split(':'),[sg,ss]=snapshot.revision.split(':');
        if(intent.origin!==binding.origin||intent.retirement!==binding.retirement||ig!==sg||
          (inventory.version===2?is!==ss:Number(is)>Number(ss)))return initialBlocked('transition');
        status='select-file';
      }else if(observed.status==='ready'&&inventory.version===2&&
        (observed.anchor.state==='sealed'||observed.anchor.state==='revoked')&&
        observed.anchor.initialProtection==='v1-to-v2'&&anchorMatches(observed.anchor,binding,snapshot.revision)&&
        (observed.anchor.state!=='sealed'||observed.anchor.revision===snapshot.revision))status='active';
      else return initialBlocked('anchor');
      if(!await verifyInitialAuthority(factory,binding,inventory,signal)||
        !sameInitialSnapshot(await initialSnapshot(factory,inventory.version,signal),snapshot))return initialBlocked('observation-changed');
      const again=await run(factory,null,signal,2);
      if((again.status!=='ready'&&again.status!=='initial-pending')||again.status!==observed.status||
        again.raw!==observed.raw||!ordinaryBrowserBinding(factory,binding,signal))return initialBlocked('anchor-changed');
      return {status,binding};
    },signal);
    return result??initialBlocked('lock');
  }catch{return initialBlocked(signal?.aborted?'cancelled':'storage')}
}

/** Export a fresh candidate only BEFORE the writer-version fence. A pending
 * intent at the same revision requires the original exact file, not a new
 * timestamp/digest. No new export can replace the fenced checkpoint. */
export async function exportInitialProtectionCopy(factory:IDBFactory,signal?:AbortSignal):Promise<RecoveryExport>{
  try{
    const port=browserCutoverPort(),retirement=port.readMarker();
    if(!retirement)return initialBlocked('binding');
    const binding=Object.freeze({origin:port.origin,retirement});
    if(!ordinaryBrowserBinding(factory,binding,signal))return initialBlocked('binding');
    const result=await port.exclusive<RecoveryExport>(async()=>{
      const inventory=await initialInventory(factory,signal);
      if(!inventory||inventory.version!==1||!await verifyInitialAuthority(factory,binding,inventory,signal))
        return initialBlocked('authority');
      const snapshot=await initialSnapshot(factory,1,signal);
      if(!snapshot)return initialBlocked('source');
      const found=inventory.anchor?await run(factory,null,signal,2):{status:'absent' as const};
      if(found.status!=='absent'&&found.status!=='initial-pending')return initialBlocked('anchor');
      if(found.status==='initial-pending'&&found.intent.revision===snapshot.revision)return initialBlocked('original-file-required');
      const file=await exportCutoverRecovery(createPackedProfileStore(factory,CUTOVER_NAMESPACE),snapshot.revision,binding,signal);
      if(file.status!=='ready')return file;
      const observed=await observeInitial(factory,file.json,binding,signal);
      return observed.status==='ready'&&(observed.phase==='begin'||observed.phase==='refresh')?file:initialBlocked('transition');
    },signal);
    return result??initialBlocked('lock');
  }catch{return initialBlocked(signal?.aborted?'cancelled':'storage')}
}
