import { STORAGE_KEY, PROFILE_BACKUP_KEY } from './progression';
import { scopedProfileKey, sameRawSnapshot } from './profileTransactionSnapshot';
import { PROFILE_AUTHORITY_KEY, AUTHORITY_PILOT_DB, authorityAllowsGameplay, readProfileAuthority, nextHandoverRevision } from './profileAuthority';
import { inspectSealedHandover, inspectHandoverOffer, planHandoverActivation,
  type HandoverReceivePlan, type HandoverReservationPlan } from './profileHandover';
import { inspectLegacyTransfer, restoreLegacyTransfer, MAX_LEGACY_TRANSFER_BYTES, type LegacyTransferPlan } from './profileLegacyTransfer';
import { inspectCandidateCopy, MAX_TRANSACTION_COPY_BYTES, type CandidateCopyPlan } from './profileTransactionCopy';
import type { PackedProfileStore } from './profilePackedAdapter';
import type { ExperimentalProfileStore, TransactionRead, DraftDecision } from './profileTransactionStore';
import type { WorkoutJournalPort } from './workoutJournal';

export const PILOT_DATABASE=AUTHORITY_PILOT_DB;
export const PILOT_NAMESPACE='compiled-pilot';
export const PILOT_PATH='/pilot';
export const MAX_PILOT_FILE_BYTES=MAX_TRANSACTION_COPY_BYTES;
type Isolation={status:'isolated';databasePresent:boolean}|{status:'blocked';reason:'address'|'worker'|'legacy'|'inventory'};
export interface PilotEnvironment {
  readonly compiled:boolean;
  readonly secure:boolean;
  readonly url:string;
  readonly storage:Pick<Storage,'length'|'key'>;
  databases():Promise<readonly {name?:string}[]>;
  workers():Promise<{controlled:boolean;registrations:number}>;
}
export function pilotAddressAllowed(compiled:boolean,secure:boolean,url:string):boolean{
  try{
    const u=new URL(url);
    return compiled&&secure&&u.protocol==='http:'&&u.hostname==='127.0.0.1'&&!!u.port&&
      u.pathname===PILOT_PATH&&!u.search&&!u.hash&&!u.username&&!u.password;
  }catch{return false}
}
async function bounded<T>(read:()=>Promise<T>,signal?:AbortSignal):Promise<T>{
  if(signal?.aborted)throw Error('Cancelled');
  let timer:ReturnType<typeof setTimeout>|undefined,abort:(()=>void)|undefined;
  try{
    return await Promise.race([Promise.resolve().then(read),new Promise<never>((_,reject)=>{
      abort=()=>reject(Error('Observation cancelled'));
      timer=setTimeout(()=>reject(Error('Observation timeout')),5000);
      signal?.addEventListener('abort',abort,{once:true});
    })]);
  }finally{clearTimeout(timer);if(abort)signal?.removeEventListener('abort',abort)}
}
/** Only inventory and key names are inspected. No source raw data is read
 * or written by this gate. A foreign worker or DB is never removed. */
export async function inspectPilotIsolation(env:PilotEnvironment,signal?:AbortSignal):Promise<Isolation>{
  if(!pilotAddressAllowed(env.compiled,env.secure,env.url))return {status:'blocked',reason:'address'};
  try{
    const worker=await bounded(()=>env.workers(),signal);
    if(worker.controlled||worker.registrations!==0)return {status:'blocked',reason:'worker'};
    const count=env.storage.length;
    if(!Number.isSafeInteger(count)||count<0||count>100000)return {status:'blocked',reason:'inventory'};
    for(let i=0;i<count;i++){
      const key=env.storage.key(i);
      if(key===null)return {status:'blocked',reason:'inventory'};
      if(scopedProfileKey(key))return {status:'blocked',reason:'legacy'};
    }
    if(env.storage.length!==count)return {status:'blocked',reason:'inventory'};
    const dbs=await bounded(()=>env.databases(),signal);
    if(signal?.aborted||!Array.isArray(dbs)||dbs.length>1||
      dbs.some(db=>!db||db.name!==PILOT_DATABASE))return {status:'blocked',reason:'inventory'};
    return {status:'isolated',databasePresent:dbs.length===1};
  }catch{return {status:'blocked',reason:'inventory'}}
}
export function browserPilotEnvironment(compiled:boolean):PilotEnvironment{
  return {compiled,secure:globalThis.isSecureContext===true,url:location.href,
    storage:{get length(){return localStorage.length},key:i=>localStorage.key(i)},
    databases:()=>indexedDB.databases(),
    async workers(){
      const service=navigator.serviceWorker;
      const registrations=await service.getRegistrations();
      return {controlled:service.controller!==null,registrations:registrations.length};
    }};
}
const walletKey=(key:string)=>key===STORAGE_KEY||key===PROFILE_BACKUP_KEY;
const hasWallet=(read:TransactionRead)=>read.status==='ready'&&read.snapshot.entries.some(row=>walletKey(row.key));
export type PilotObservation={status:'open';revision:string;managed?:true}|{status:'import'}|
  {status:'sealed';revision:string;destination:string}|
  {status:'reserved';revision:string;source:string}|
  {status:'blocked';reason:string};
export async function observePilot(store:PackedProfileStore,env:PilotEnvironment,signal?:AbortSignal):Promise<PilotObservation>{
  if(store.databaseName!==PILOT_DATABASE)return {status:'blocked',reason:'destination'};
  const isolation=await inspectPilotIsolation(env,signal);
  if(isolation.status==='blocked')return isolation;
  try{
    const read=await store.read(signal);
    if(signal?.aborted)return {status:'blocked',reason:'cancelled'};
    if(read.status==='ready'){
      if(!hasWallet(read))return {status:'blocked',reason:'missing-wallet'};
      const raw=read.snapshot.entries.find(row=>row.key===PROFILE_AUTHORITY_KEY)?.raw;
      if(raw===undefined)return {status:'open',revision:read.snapshot.revision};
      const authority=readProfileAuthority(raw);
      if(!authority||authority.origin!==new URL(env.url).origin)return {status:'blocked',reason:'authority'};
      if(authority.phase==='sealed')return nextHandoverRevision(authority.outgoing.priorRevision)===read.snapshot.revision
        ?{status:'sealed',revision:read.snapshot.revision,destination:authority.outgoing.to}:{status:'blocked',reason:'seal-revision'};
      if(authority.phase==='reserved')return read.snapshot.revision.endsWith(':0')
        ?{status:'reserved',revision:read.snapshot.revision,source:authority.reservation.offer.from}:{status:'blocked',reason:'reservation-revision'};
      return {status:'open',revision:read.snapshot.revision,managed:true};
    }
    if(read.status==='uninitialized'&&!isolation.databasePresent)return {status:'import'};
    return {status:'blocked',reason:read.status==='uninitialized'?'existing-empty':read.reason};
  }catch{return {status:'blocked',reason:'storage'}}
}
export type PilotPlan={kind:'legacy';plan:LegacyTransferPlan}|{kind:'candidate';plan:CandidateCopyPlan}|{kind:'handover';plan:HandoverReceivePlan}|{kind:'offer';plan:HandoverReservationPlan};
export type PilotInspection={status:'planned';plan:PilotPlan;rows:number}|
  {status:'blocked'|'evidence-only';reason:string};
const issued=new WeakSet<PilotPlan>();
export async function inspectPilotFile(file:Pick<File,'size'|'arrayBuffer'>,signal?:AbortSignal,destinationOrigin?:string):Promise<PilotInspection>{
  try{
    if(signal?.aborted)return {status:'blocked',reason:'cancelled'};
    if(!Number.isSafeInteger(file.size)||file.size<1||file.size>MAX_PILOT_FILE_BYTES)return {status:'blocked',reason:'capacity'};
    const bytes=await file.arrayBuffer();
    if(bytes.byteLength!==file.size||signal?.aborted)return {status:'blocked',reason:'read'};
    const json=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes);
    if(json.startsWith('{"exportFormat":"bodyforge-legacy-transfer",')){
      if(bytes.byteLength>MAX_LEGACY_TRANSFER_BYTES)return {status:'blocked',reason:'capacity'};
      const result=await inspectLegacyTransfer(json,signal);
      if(result.status!=='planned')return {status:result.status,reason:result.reason};
      const plan=Object.freeze({kind:'legacy' as const,plan:result.plan});
      issued.add(plan);
      return {status:'planned',plan,rows:result.plan.migration.entries.length};
    }
    if(json.startsWith('{"exportFormat":"bodyforge-handover-offer",')){
      const result=await inspectHandoverOffer(json,destinationOrigin??'',signal);
      if(result.status!=='planned')return result;
      const plan=Object.freeze({kind:'offer' as const,plan:result.plan});
      issued.add(plan);
      return {status:'planned',plan,rows:result.plan.entries.length};
    }
    if(json.startsWith('{"exportFormat":"bodyforge-sealed-handover",')){
      const result=await inspectSealedHandover(json,destinationOrigin??'',signal);
      if(result.status!=='planned')return result;
      const plan=Object.freeze({kind:'handover' as const,plan:result.plan});
      issued.add(plan);
      return {status:'planned',plan,rows:result.plan.entries.length};
    }
    if(json.startsWith('{"exportFormat":"bodyforge-transactional-copy",')){
      const result=await inspectCandidateCopy(json,signal);
      if(result.status!=='planned')return {status:'blocked',reason:result.reason};
      const plan=Object.freeze({kind:'candidate' as const,plan:result.plan});
      issued.add(plan);
      return {status:'planned',plan,rows:result.plan.entries.length};
    }
    return {status:'blocked',reason:'format'};
  }catch{return {status:'blocked',reason:'read'}}
}
export type PilotRestore={status:'verified'|'reserved';revision:string}|{status:'cancelled'|'invalid-plan'|'blocked'|'conflict'|'unconfirmed'};
/** No cancellation/retry after confirmed commit has started. Reobserve first.
 * Only an immutable issued file plan can seed this one isolated destination. */
export async function restorePilotFile(store:PackedProfileStore,env:PilotEnvironment,plan:PilotPlan,
  decision:'copy'|'cancel'):Promise<PilotRestore>{
  if(decision!=='copy')return {status:'cancelled'};
  if(!issued.has(plan)||store.databaseName!==PILOT_DATABASE)return {status:'invalid-plan'};
  const observation=await observePilot(store,env);
  try{
    const origin=new URL(env.url).origin;
    if(plan.kind==='handover'&&plan.plan.authority.outgoing.reservation){
      if(observation.status!=='reserved'||plan.plan.destination!==origin)return {status:'blocked'};
      const before=await store.read();
      if(before.status!=='ready'||before.snapshot.revision!==observation.revision)return {status:'conflict'};
      const prepared=planHandoverActivation(before.snapshot,plan.plan,origin);
      if(prepared.status!=='planned')return {status:'blocked'};
      const result=await store.applyHandoverActivation(prepared.plan);
      if(result.status==='conflict')return {status:'conflict'};
      if(result.status!=='committed')return {status:'unconfirmed'};
      const after=await store.read();
      return after.status==='ready'&&after.snapshot.revision===prepared.plan.after.revision&&
        after.snapshot.revision===result.revision&&sameRawSnapshot(after.snapshot.entries,prepared.plan.after.entries)
        ?{status:'verified',revision:result.revision}:{status:'unconfirmed'};
    }
    if(observation.status!=='import')return {status:'blocked'};
    if(plan.kind==='legacy'){
      const result=await restoreLegacyTransfer(store,plan.plan,'copy');
      if(result.status==='verified')return {status:'verified',revision:result.revision};
      if(result.status==='conflict')return {status:'conflict'};
      return {status:'unconfirmed'};
    }
    if((plan.kind==='handover'||plan.kind==='offer')&&plan.plan.destination!==origin)return {status:'blocked'};
    const result=plan.kind==='offer'?await store.initializeHandoverReservation(plan.plan):
      plan.kind==='handover'?await store.initializeHandover(plan.plan):await store.initializeCopy(plan.plan,'copy');
    if(result.status==='conflict')return {status:'conflict'};
    if(result.status!=='committed')return {status:'unconfirmed'};
    const read=await store.read();
    return read.status==='ready'&&hasWallet(read)&&read.snapshot.revision===result.revision&&
      read.snapshot.revision!==plan.plan.sourceRevision&&sameRawSnapshot(read.snapshot.entries,plan.plan.entries)
      ?{status:plan.kind==='offer'?'reserved':'verified',revision:result.revision}:{status:'unconfirmed'};
  }catch{return {status:'unconfirmed'}}
}
/** Runtime guard: no new profile bootstrap, no fallback after missing wallet.
 * The underlying CAS and exact physical readback remain authoritative. */
export function pilotGameplayStore(store:PackedProfileStore,origin?:string):ExperimentalProfileStore{
  const blocked={status:'unavailable' as const,reason:'invalid-operation' as const};
  const missing={status:'unavailable' as const,reason:'invalid-record' as const};
  const present=(draft:WorkoutJournalPort)=>draft.getItem(STORAGE_KEY)!==null||draft.getItem(PROFILE_BACKUP_KEY)!==null;
  return {databaseName:store.databaseName,allowFreshRecovery:false,
    async read(signal){const read=await store.read(signal);return read.status==='ready'&&hasWallet(read)&&
      authorityAllowsGameplay(read.snapshot.entries.find(row=>row.key===PROFILE_AUTHORITY_KEY)?.raw??null,origin)
      ?read:read.status==='unavailable'?read:missing},
    async initialize(){return blocked},async initializeMigration(){return blocked},
    transact<T>(revision:string,operation:(draft:WorkoutJournalPort)=>DraftDecision<T>,signal?:AbortSignal){
      return store.transact(revision,draft=>{
        if(!present(draft)||!authorityAllowsGameplay(draft.getItem(PROFILE_AUTHORITY_KEY),origin))throw Error('Pilot authority unavailable');
        const result=operation(draft);
        if(!present(draft))throw Error('Pilot wallet removal forbidden');
        return result;
      },signal);
    }
  };
}
