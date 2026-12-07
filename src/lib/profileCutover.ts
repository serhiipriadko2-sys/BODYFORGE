import { CUTOVER_DATABASE,CUTOVER_KEY,readCutoverMetadata,readLegacyRetirement,retirementFor,
  type CutoverMetadata } from './profileCutoverMetadata';
import { PROFILE_AUTHORITY_KEY,handoverOrigin,handoverRevision,nextHandoverRevision } from './profileAuthority';
import { PROFILE_REPLACEMENT_MARKER_KEY,STORAGE_KEY } from './progression';
import { normalizeLegacyTransactionCapture,planLegacyProfileTransaction,type LegacyTransactionCapture } from './profileTransactionMigration';
import { normalizeRawSnapshot,sameRawSnapshot,type RawProfileSnapshot } from './profileTransactionSnapshot';
import { copyEligibility } from './profileTransactionCopy';
import type { PackedProfileStore } from './profilePackedAdapter';
import type { ExperimentalProfileStore,TransactionSnapshot,DraftDecision } from './profileTransactionStore';
import type { WorkoutJournalPort } from './workoutJournal';

type Failure={status:'blocked';reason:string};
const blocked=(reason:string):Failure=>({status:'blocked',reason});
const raw=(s:TransactionSnapshot)=>s.entries.find(r=>r.key===CUTOVER_KEY)?.raw??null;
export function cutoverData(entries:RawProfileSnapshot):RawProfileSnapshot{return entries.filter(r=>r.key!==CUTOVER_KEY)}
type Staged=Extract<CutoverMetadata,{phase:'staged'}>;
type Active=Extract<CutoverMetadata,{phase:'active'}>;
const missing={status:'unavailable' as const,reason:'invalid-record' as const};
const unavailable={status:'unavailable' as const,reason:'invalid-operation' as const};
export interface CutoverSeedPlan {
  readonly origin:string;
  readonly entries:RawProfileSnapshot;
}
export interface CutoverActivationPlan{
  readonly kind:'cutover';
  readonly origin:string;
  readonly before:TransactionSnapshot;
  readonly after:TransactionSnapshot;
  readonly retirement:string;
}
const seeds=new WeakSet<CutoverSeedPlan>(),activations=new WeakSet<CutoverActivationPlan>();
export const isIssuedCutoverSeed=(plan:CutoverSeedPlan)=>seeds.has(plan);
export const isIssuedCutoverActivation=(plan:CutoverActivationPlan)=>activations.has(plan);
async function hash(text:string,signal?:AbortSignal):Promise<string|null>{
  if(signal?.aborted)return null;
  try{
    const bytes=new TextEncoder().encode(text);
    if(bytes.byteLength>128*1024*1024)return null;
    const out=await crypto.subtle.digest('SHA-256',bytes);
    return signal?.aborted?null:Array.from(new Uint8Array(out),n=>n.toString(16).padStart(2,'0')).join('');
  }catch{return null}
}
function normalizeCapture(value:LegacyTransactionCapture){
  const c=normalizeLegacyTransactionCapture(value);
  return c&&!c.local.some(r=>r.key===PROFILE_REPLACEMENT_MARKER_KEY)&&c.local.some(r=>r.key===STORAGE_KEY)?c:null;
}
async function captureDigests(c:LegacyTransactionCapture,signal?:AbortSignal){
  const sourceSha256=await hash(JSON.stringify(c),signal);
  // Settings remain live at the same origin. Wallet, epoch and all journal
  // originals must remain unchanged after retirement; settings may evolve.
  const coreSha256=await hash(JSON.stringify({local:c.local,durable:c.durable}),signal);
  return sourceSha256&&coreSha256?{sourceSha256,coreSha256}:null;
}
async function expectedRows(c:LegacyTransactionCapture,sourceSha256:string,signal?:AbortSignal){
  const result=await planLegacyProfileTransaction(c,c,{retainAuxiliaryFromDigest:sourceSha256});
  if(signal?.aborted||result.status!=='planned')return null;
  return copyEligibility({revision:'cutover-preview',entries:result.plan.entries})?null:result.plan.entries;
}
export async function planCutoverSeed(first:LegacyTransactionCapture,second:LegacyTransactionCapture,origin:string,signal?:AbortSignal):
  Promise<{status:'planned';plan:CutoverSeedPlan}|Failure>{
  try{
    if(!handoverOrigin(origin)||signal?.aborted)return blocked('address');
    const a=normalizeCapture(first),b=normalizeCapture(second);
    if(!a||!b||JSON.stringify(a)!==JSON.stringify(b))return blocked('source-changed');
    const digests=await captureDigests(a,signal);
    if(!digests)return blocked('digest');
    const rows=await expectedRows(a,digests.sourceSha256,signal);
    if(!rows)return blocked('history');
    const meta:Staged={schemaVersion:1,id:crypto.randomUUID(),origin,...digests,phase:'staged'};
    const entries=normalizeRawSnapshot([...rows,{key:CUTOVER_KEY,raw:JSON.stringify(meta)}],'partitioned');
    if(!entries||signal?.aborted)return blocked('capacity');
    const plan=Object.freeze({origin,entries});seeds.add(plan);return {status:'planned',plan};
  }catch{return blocked('source')}
}
export interface CutoverPort{
  readonly origin:string;
  readMarker():string|null;
  // Must never remove/overwrite a marker or create an empty wallet.
  writeMarker(raw:string):boolean;
  inventory(signal?:AbortSignal):Promise<boolean|null>;
  capture(expectedMarker:string|null,signal?:AbortSignal):Promise<LegacyTransactionCapture|null>;
  exclusive<T>(operation:()=>Promise<T>,signal?:AbortSignal):Promise<T|null>;
}
/** Re-observe the authority inventory after asynchronous work, while keeping
 * the expected retirement marker stable. This is not a lease over unrelated
 * historical clients or a proof that a legacy renderer has fresh bytes. */
async function inventoryMatches(port:CutoverPort,present:boolean,marker:string|null,signal?:AbortSignal):Promise<boolean>{
  if(signal?.aborted)return false;
  try{return port.readMarker()===marker&&await port.inventory(signal)===present&&
    !signal?.aborted&&port.readMarker()===marker}
  catch{return false}
}
function binding(snapshot:TransactionSnapshot,origin:string):{meta:CutoverMetadata;retirement:string}|null{
  if(!handoverRevision(snapshot.revision))return null;
  const value=raw(snapshot),meta=value===null?null:readCutoverMetadata(value);
  if(!meta||meta.origin!==origin||!snapshot.entries.some(r=>r.key===STORAGE_KEY)||
    snapshot.entries.some(r=>r.key===PROFILE_AUTHORITY_KEY))return null;
  const first=meta.phase==='staged'?snapshot.revision:meta.stagedRevision;
  if(meta.phase==='active'&&(first.split(':')[0]!==snapshot.revision.split(':')[0]||snapshot.revision.endsWith(':0')))return null;
  const retirement=retirementFor(meta,first);
  return retirement?{meta,retirement:JSON.stringify(retirement)}:null;
}
export type CutoverObservation={status:'prepare'}|{status:'staged';revision:string;interrupted:boolean}|
  {status:'active';revision:string;retirement:string}|Failure;
export async function observeCutover(store:PackedProfileStore,port:CutoverPort,signal?:AbortSignal):Promise<CutoverObservation>{
  if(store.databaseName!==CUTOVER_DATABASE||!handoverOrigin(port.origin))return blocked('address');
  try{
    const marker=port.readMarker(),present=await port.inventory(signal);
    if(marker!==null&&readLegacyRetirement(marker)?.recoveryReservationId!==undefined)return blocked('recovery-anchor');
    if(signal?.aborted||present===null)return blocked('inventory');
    const read=await store.read(signal);
    if(signal?.aborted||marker!==port.readMarker())return blocked('observation-changed');
    if(!await inventoryMatches(port,present,marker,signal))return blocked('inventory');
    if(read.status==='uninitialized')return !present&&marker===null?{status:'prepare'}:blocked('missing-target');
    if(read.status!=='ready'||!present)return blocked('storage');
    const b=binding(read.snapshot,port.origin);
    if(!b)return blocked('binding');
    if(b.meta.phase==='staged')return marker===null||marker===b.retirement
      ?{status:'staged',revision:read.snapshot.revision,interrupted:marker!==null}:blocked('foreign-marker');
    if(marker!==b.retirement)return blocked('retirement-missing');
    const captured=await port.capture(marker,signal),c=captured&&normalizeCapture(captured);
    const core=c&&await hash(JSON.stringify({local:c.local,durable:c.durable}),signal);
    if(core!==b.meta.coreSha256||marker!==port.readMarker()||signal?.aborted)return blocked('legacy-drift');
    if(!await inventoryMatches(port,true,marker,signal))return blocked('inventory');
    return {status:'active',revision:read.snapshot.revision,retirement:b.retirement};
  }catch{return blocked('storage')}
}
/** Phase 1: complete quiet snapshot first, no legacy writes. */
export async function stageCutover(store:PackedProfileStore,port:CutoverPort,decision:'stage'|'cancel',signal?:AbortSignal):
  Promise<{status:'verified';revision:string}|Failure>{
  if(decision!=='stage'||signal?.aborted)return blocked('cancelled');
  try{
    return await port.exclusive(async()=>{
      if((await observeCutover(store,port,signal)).status!=='prepare')return blocked('not-empty');
      const a=await port.capture(null,signal),b=await port.capture(null,signal);
      if(!a||!b)return blocked('capture');
      const p=await planCutoverSeed(a,b,port.origin,signal);
      if(p.status!=='planned')return p;
      // Exact final observation before seed; no write when cancelled.
      const last=await port.capture(null,signal);
      if(!last||JSON.stringify(normalizeCapture(last))!==JSON.stringify(normalizeCapture(a))||signal?.aborted||port.readMarker()!==null)
        return blocked('source-changed');
      if(!await inventoryMatches(port,false,null,signal))return blocked('inventory');
      const result=await store.initializeCutover(p.plan,signal);
      if(result.status!=='committed')return blocked('stage-unconfirmed');
      const read=await store.read();
      return read.status==='ready'&&read.snapshot.revision===result.revision&&result.revision.endsWith(':0')&&
        sameRawSnapshot(read.snapshot.entries,p.plan.entries)&&await inventoryMatches(port,true,null,signal)
        ?{status:'verified' as const,revision:result.revision}:blocked('stage-unconfirmed');
    },signal)??blocked('lock');
  }catch{return blocked('storage')}
}
async function verifyStaged(snapshot:TransactionSnapshot,port:CutoverPort,signal?:AbortSignal){
  const b=binding(snapshot,port.origin);
  if(!b||b.meta.phase!=='staged')return null;
  const marker=port.readMarker();
  if(marker!==null&&marker!==b.retirement)return null;
  const captured=await port.capture(marker,signal),c=captured&&normalizeCapture(captured);
  if(!c)return null;
  const d=await captureDigests(c,signal);
  if(!d||d.sourceSha256!==b.meta.sourceSha256||d.coreSha256!==b.meta.coreSha256)return null;
  const rows=await expectedRows(c,d.sourceSha256,signal);
  if(!rows||!sameRawSnapshot(rows,cutoverData(snapshot.entries))||signal?.aborted||port.readMarker()!==marker)return null;
  return {meta:b.meta,retirement:b.retirement,marker};
}
/** Phase 2: retire the legacy route, then CAS the already-staged receiver.
 * A crash between those steps is explicitly resumable against exact evidence.
 * The retirement marker is deliberately not a replacement transaction and
 * previous compatible clients must not interpret it as one. */
export async function activateCutover(store:PackedProfileStore,port:CutoverPort,expectedRevision:string,
  decision:'activate'|'cancel',signal?:AbortSignal):Promise<{status:'verified';revision:string}|Failure>{
  if(decision!=='activate'||signal?.aborted)return blocked('cancelled');
  try{
    return await port.exclusive(async()=>{
      const observation=await observeCutover(store,port,signal);
      if(observation.status!=='staged'||observation.revision!==expectedRevision)return blocked('revision');
      const read=await store.read(signal);
      if(read.status!=='ready'||read.snapshot.revision!==expectedRevision)return blocked('revision');
      const checked=await verifyStaged(read.snapshot,port,signal);
      if(!checked||signal?.aborted)return blocked('source-changed');
      const {meta,retirement,marker}=checked;
      if(!await inventoryMatches(port,true,marker,signal))return blocked(marker===null?'inventory':'retired-needs-review');
      if(marker===null&&(!port.writeMarker(retirement)||port.readMarker()!==retirement))return blocked('retirement-unconfirmed');
      // After marker write, never remove it automatically, even on failure.
      if(port.readMarker()!==retirement)return blocked('retirement-unconfirmed');
      const confirmed=await verifyStaged(read.snapshot,port,signal);
      if(!confirmed||confirmed.marker!==retirement||!await inventoryMatches(port,true,retirement,signal))
        return blocked('retired-needs-review');
      const nextRevision=nextHandoverRevision(expectedRevision);
      if(!nextRevision)return blocked('revision');
      const active:Active={...meta,phase:'active',stagedRevision:expectedRevision};
      const entries=normalizeRawSnapshot([...cutoverData(read.snapshot.entries),{key:CUTOVER_KEY,raw:JSON.stringify(active)}],'partitioned');
      if(!entries||port.readMarker()!==retirement)return blocked('retired-needs-review');
      const plan=Object.freeze({kind:'cutover' as const,origin:port.origin,before:read.snapshot,
        after:Object.freeze({revision:nextRevision,entries}),retirement});
      activations.add(plan);
      const result=await store.applyCutoverActivation(plan);
      if(result.status!=='committed')return blocked('activation-unconfirmed');
      const after=await store.read();
      return after.status==='ready'&&after.snapshot.revision===nextRevision&&result.revision===nextRevision&&
        sameRawSnapshot(after.snapshot.entries,entries)&&await inventoryMatches(port,true,retirement,signal)
        ?{status:'verified' as const,revision:nextRevision}:blocked('activation-unconfirmed');
    },signal)??blocked('lock');
  }catch{return blocked('storage')}
}
/** The active route never initializes or falls back to localStorage.
 * Each operation requires current inventory and the exact retirement binding.
 * The synchronous draft check also fences a changed marker/controller.
 * Inventory is an observation, not an atomic lease over arbitrary workers. */
export function cutoverGameplayStore(store:PackedProfileStore,port:CutoverPort,retirement:string):ExperimentalProfileStore{
  const current=()=>{try{return port.readMarker()===retirement}catch{return false}};
  const inventoryReady=async(signal?:AbortSignal):Promise<boolean>=>{
    if(signal?.aborted||!current())return false;
    try{return await port.inventory(signal)===true&&!signal?.aborted&&current()}
    catch{return false}
  };
  const present=(draft:WorkoutJournalPort)=>draft.getItem(STORAGE_KEY)!==null;
  return {databaseName:store.databaseName,allowFreshRecovery:false,
    async read(signal){
      if(!await inventoryReady(signal))return missing;
      const read=await store.read(signal);
      if(read.status!=='ready')return read.status==='unavailable'?read:missing;
      const b=binding(read.snapshot,port.origin);
      return b?.meta.phase==='active'&&b.retirement===retirement&&await inventoryReady(signal)?read:missing;
    },
    async initialize(){return unavailable},async initializeMigration(){return unavailable},
    async transact<T>(revision:string,operation:(draft:WorkoutJournalPort)=>DraftDecision<T>,signal?:AbortSignal){
      if(!await inventoryReady(signal))return unavailable;
      return store.transact(revision,draft=>{
        const m=draft.getItem(CUTOVER_KEY),meta=m===null?null:readCutoverMetadata(m);
        if(signal?.aborted||!current()||!meta||meta.phase!=='active'||meta.origin!==port.origin||draft.getItem(PROFILE_AUTHORITY_KEY)!==null||
          JSON.stringify(retirementFor(meta,meta.stagedRevision))!==retirement||!present(draft))throw Error('Cutover route unavailable');
        const result=operation(draft);
        if(!present(draft))throw Error('Wallet removal forbidden');
        return result;
      },signal);
    }
  };
}
