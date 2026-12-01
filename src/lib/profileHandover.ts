import { PROFILE_AUTHORITY_KEY, AUTHORITY_PILOT_DB, handoverOrigin, handoverRevision, handoverHash,
  nextHandoverRevision, readProfileAuthority, readOfferHeader, readReceiverBinding,
  type ProfileAuthority, type HandoverOfferHeader, type ReceiverBinding } from './profileAuthority';
import { normalizeRawSnapshot, sameRawSnapshot, TRANSACTION_PARKED_PREFIX, type RawProfileSnapshot } from './profileTransactionSnapshot';
import { copyEligibility, MAX_TRANSACTION_COPY_BYTES } from './profileTransactionCopy';
import type { PackedProfileStore } from './profilePackedAdapter';
import type { TransactionSnapshot } from './profileTransactionStore';

const FORMAT='bodyforge-sealed-handover';
const OFFER='bodyforge-handover-offer';
const RECEIPT='bodyforge-handover-reservation';
export const MAX_RESERVATION_RECEIPT_BYTES=8192;
type Failure={status:'blocked';reason:string};
const blocked=(reason:string):Failure=>({status:'blocked',reason});
const authorityRaw=(entries:RawProfileSnapshot)=>entries.find(row=>row.key===PROFILE_AUTHORITY_KEY)?.raw??null;
export function handoverData(entries:RawProfileSnapshot):RawProfileSnapshot{
  return entries.filter(row=>row.key!==PROFILE_AUTHORITY_KEY);
}
function quiet(snapshot:TransactionSnapshot):boolean{
  return !snapshot.entries.some(row=>row.key.startsWith(TRANSACTION_PARKED_PREFIX))&&!copyEligibility(snapshot);
}
async function digest(text:string,signal?:AbortSignal):Promise<string|null>{
  if(signal?.aborted||text.length>MAX_TRANSACTION_COPY_BYTES)return null;
  const bytes=new TextEncoder().encode(text);
  if(bytes.byteLength>MAX_TRANSACTION_COPY_BYTES)return null;
  const result=await crypto.subtle.digest('SHA-256',bytes);
  if(signal?.aborted)return null;
  return Array.from(new Uint8Array(result),b=>b.toString(16).padStart(2,'0')).join('');
}
function boundedJson(json:unknown,max=MAX_TRANSACTION_COPY_BYTES):json is string{
  return typeof json==='string'&&json.length>0&&json.length<=max&&new Blob([json]).size<=max;
}
type ReadyFile={status:'ready';json:string;sha256:string;byteLength:number};
async function encode(payload:object,signal?:AbortSignal,max=MAX_TRANSACTION_COPY_BYTES):Promise<ReadyFile|Failure>{
  const sha256=await digest(JSON.stringify(payload),signal);
  if(!sha256)return blocked('capacity-or-cancelled');
  const json=JSON.stringify({...payload,sha256}),byteLength=new Blob([json]).size;
  return byteLength<=max?{status:'ready',json,sha256,byteLength}:blocked('capacity');
}
function exactSnapshot(value:unknown):TransactionSnapshot|null{
  if(!value||typeof value!=='object')return null;
  const v=value as TransactionSnapshot;
  if(Object.keys(v).length!==2||!handoverRevision(v.revision))return null;
  const entries=normalizeRawSnapshot(v.entries,'partitioned');
  if(!entries||!sameRawSnapshot(entries,v.entries))return null;
  return Object.freeze({revision:v.revision,entries});
}
function withAuthority(data:RawProfileSnapshot,authority:ProfileAuthority):RawProfileSnapshot|null{
  const raw=JSON.stringify(authority);
  if(!readProfileAuthority(raw))return null;
  return normalizeRawSnapshot([...data,{key:PROFILE_AUTHORITY_KEY,raw}],'partitioned');
}
type Sealed=Extract<ProfileAuthority,{phase:'sealed'}>;
type Reserved=Extract<ProfileAuthority,{phase:'reserved'}>;
type Verified=ReadyFile&{authority:Sealed;snapshot:TransactionSnapshot};
function body(snapshot:TransactionSnapshot){
  return {exportFormat:FORMAT,schemaVersion:1,candidateOnly:true,snapshot};
}
function offerBody(offer:HandoverOfferHeader,snapshot:TransactionSnapshot){
  return {exportFormat:OFFER,schemaVersion:1,candidateOnly:true,offer,snapshot};
}
function receiptBody(offer:HandoverOfferHeader,binding:ReceiverBinding){
  return {exportFormat:RECEIPT,schemaVersion:1,candidateOnly:true,offer,binding};
}
/** Verify the whole source observation, not just displayed coins. */
async function validateOffer(offer:HandoverOfferHeader,snapshot:TransactionSnapshot,signal?:AbortSignal):Promise<boolean>{
  if(offer.sourceRevision!==snapshot.revision||!nextHandoverRevision(snapshot.revision))return false;
  const raw=authorityRaw(snapshot.entries),a=raw===null?null:readProfileAuthority(raw);
  if(raw!==null&&(!a||a.phase!=='active'||a.origin!==offer.from||a.lineageId!==offer.lineageId||a.incoming?.id===offer.id))return false;
  const data=handoverData(snapshot.entries);
  return quiet({revision:snapshot.revision,entries:data})&&
    await digest(JSON.stringify(data),signal)===offer.dataSha256;
}
async function encodeSealed(snapshot:TransactionSnapshot,origin:string,signal?:AbortSignal):Promise<Verified|Failure>{
  const exact=exactSnapshot(snapshot),raw=exact&&authorityRaw(exact.entries);
  const a=raw&&readProfileAuthority(raw);
  if(!exact||!a||a.phase!=='sealed'||a.origin!==origin||
    nextHandoverRevision(a.outgoing.priorRevision)!==exact.revision)return blocked('seal-record');
  const data=handoverData(exact.entries);
  if(!quiet({revision:exact.revision,entries:data}))return blocked('not-quiet');
  if(await digest(JSON.stringify(data),signal)!==a.outgoing.dataSha256)return blocked('data-digest');
  const result=await encode(body(exact),signal);
  return result.status==='ready'?{...result,authority:a,snapshot:exact}:result;
}
export interface HandoverSealPlan{
  readonly kind:'seal';
  readonly origin:string;
  readonly before:TransactionSnapshot;
  readonly after:TransactionSnapshot;
}
export interface HandoverReceivePlan{
  readonly destination:string;
  readonly sourceRevision:string;
  readonly sourceDigest:string;
  readonly authority:Sealed;
  readonly entries:RawProfileSnapshot;
}
export interface HandoverReservationPlan{
  readonly destination:string;
  readonly sourceRevision:string;
  readonly entries:RawProfileSnapshot;
}
export interface HandoverActivationPlan{
  readonly kind:'activation';
  readonly origin:string;
  readonly before:TransactionSnapshot;
  readonly after:TransactionSnapshot;
}
const seals=new WeakSet<HandoverSealPlan>(),receives=new WeakSet<HandoverReceivePlan>();
const reservations=new WeakSet<HandoverReservationPlan>(),activations=new WeakSet<HandoverActivationPlan>();
export const isIssuedHandoverSeal=(plan:HandoverSealPlan)=>seals.has(plan);
export const isIssuedHandoverReceive=(plan:HandoverReceivePlan)=>receives.has(plan);
export const isIssuedHandoverReservation=(plan:HandoverReservationPlan)=>reservations.has(plan);
export const isIssuedHandoverActivation=(plan:HandoverActivationPlan)=>activations.has(plan);

/** The offer is read-only. It contains exact source rows but is never a
 * sealed file or an authority to open gameplay. */
export async function prepareHandoverOffer(store:PackedProfileStore,expectedRevision:string,origin:string,destination:string,
  signal?:AbortSignal,now=new Date()):Promise<ReadyFile|Failure>{
  try{
    if(store.databaseName!==AUTHORITY_PILOT_DB||!handoverOrigin(origin)||!handoverOrigin(destination)||origin===destination)
      return blocked('destination');
    const read=await store.read(signal);
    if(read.status!=='ready'||read.snapshot.revision!==expectedRevision)return blocked('revision');
    const snapshot=exactSnapshot(read.snapshot);
    if(!snapshot)return blocked('snapshot');
    const raw=authorityRaw(snapshot.entries),a=raw===null?null:readProfileAuthority(raw);
    if(raw!==null&&(!a||a.phase!=='active'||a.origin!==origin))return blocked('authority');
    const dataSha256=await digest(JSON.stringify(handoverData(snapshot.entries)),signal);
    if(!dataSha256)return blocked('capacity-or-cancelled');
    const offer=readOfferHeader({id:crypto.randomUUID(),lineageId:a?.lineageId??crypto.randomUUID(),
      from:origin,to:destination,sourceRevision:snapshot.revision,offeredAt:now.toISOString(),dataSha256});
    if(!offer||!await validateOffer(offer,snapshot,signal))return blocked('not-quiet');
    return await encode(offerBody(offer,snapshot),signal);
  }catch{return blocked('unavailable')}
}
export async function inspectHandoverOffer(json:string,destination:string,signal?:AbortSignal):Promise<{status:'planned';plan:HandoverReservationPlan}|Failure>{
  try{
    if(signal?.aborted||!handoverOrigin(destination)||!boundedJson(json))return blocked('capacity-or-destination');
    const v=JSON.parse(json),snapshot=exactSnapshot(v?.snapshot),offer=readOfferHeader(v?.offer);
    if(!snapshot||!offer||offer.to!==destination||v.exportFormat!==OFFER||
      !await validateOffer(offer,snapshot,signal))return blocked('offer');
    const encoded=await encode(offerBody(offer,snapshot),signal);
    if(encoded.status!=='ready'||encoded.json!==json)return blocked('digest-or-format');
    const authority:Reserved={schemaVersion:1,lineageId:offer.lineageId,origin:destination,
      incoming:null,phase:'reserved',outgoing:null,reservation:{offer,offerSha256:encoded.sha256,token:crypto.randomUUID()}};
    const entries=withAuthority(handoverData(snapshot.entries),authority);
    if(!entries)return blocked('capacity');
    const plan=Object.freeze({destination,sourceRevision:snapshot.revision,entries});
    reservations.add(plan);return {status:'planned',plan};
  }catch{return blocked('format')}
}
/** Re-export only after a complete durable readback of the frozen receiver.
 * No source lock, no lease, no claim of cross-profile authentication. */
export async function exportHandoverReservation(store:PackedProfileStore,expectedRevision:string,origin:string,signal?:AbortSignal):Promise<ReadyFile|Failure>{
  try{
    if(store.databaseName!==AUTHORITY_PILOT_DB)return blocked('store');
    const read=await store.read(signal);
    if(read.status!=='ready'||read.snapshot.revision!==expectedRevision)return blocked('revision');
    const snapshot=exactSnapshot(read.snapshot);
    const raw=snapshot&&authorityRaw(snapshot.entries),a=raw&&readProfileAuthority(raw);
    if(!snapshot||!a||a.phase!=='reserved'||a.origin!==origin||!snapshot.revision.endsWith(':0'))return blocked('reservation');
    const data=handoverData(snapshot.entries),r=a.reservation;
    if(!quiet({revision:snapshot.revision,entries:data})||await digest(JSON.stringify(data),signal)!==r.offer.dataSha256)
      return blocked('data-digest');
    const binding=readReceiverBinding({offerSha256:r.offerSha256,token:r.token,receiverRevision:snapshot.revision});
    if(!binding||binding.receiverRevision===r.offer.sourceRevision)return blocked('reservation');
    return await encode(receiptBody(r.offer,binding),signal,MAX_RESERVATION_RECEIPT_BYTES);
  }catch{return blocked('unavailable')}
}
/** New seals MUST be bound to a verified receiver receipt and current source.
 * Reconstruct the exact offer from the source snapshot; no stale receipt rebase. */
export async function planHandoverSeal(snapshot:TransactionSnapshot,origin:string,destination:string,receiptJson:string,
  signal?:AbortSignal,now=new Date()):Promise<{status:'planned';plan:HandoverSealPlan}|Failure>{
  try{
    if(signal?.aborted||!handoverOrigin(origin)||!handoverOrigin(destination)||origin===destination)return blocked('destination');
    const before=exactSnapshot(snapshot);
    if(!before)return blocked('snapshot');
    if(!boundedJson(receiptJson,MAX_RESERVATION_RECEIPT_BYTES))return blocked('reservation-required');
    const v=JSON.parse(receiptJson),offer=readOfferHeader(v?.offer),binding=readReceiverBinding(v?.binding);
    if(!offer||!binding||offer.from!==origin||offer.to!==destination||v.exportFormat!==RECEIPT||
      binding.receiverRevision===before.revision||!await validateOffer(offer,before,signal))return blocked('reservation');
    const receipt=await encode(receiptBody(offer,binding),signal,MAX_RESERVATION_RECEIPT_BYTES);
    if(receipt.status!=='ready'||receipt.json!==receiptJson)return blocked('receipt-digest');
    const offered=await encode(offerBody(offer,before),signal);
    if(offered.status!=='ready'||offered.sha256!==binding.offerSha256)return blocked('offer-digest');
    const revision=nextHandoverRevision(before.revision);
    if(!revision)return blocked('revision');
    const raw=authorityRaw(before.entries),prior=raw===null?null:readProfileAuthority(raw);
    const authority:Sealed={schemaVersion:1,lineageId:offer.lineageId,origin,incoming:prior?.incoming??null,
      phase:'sealed',outgoing:{id:offer.id,to:destination,priorRevision:before.revision,
        dataSha256:offer.dataSha256,sealedAt:now.toISOString(),reservation:binding}};
    const entries=withAuthority(handoverData(before.entries),authority);
    if(!entries)return blocked('capacity');
    const after=Object.freeze({revision,entries});
    const test=await encodeSealed(after,origin,signal);
    if(test.status!=='ready'||signal?.aborted)return blocked(test.status==='blocked'?test.reason:'cancelled');
    const plan=Object.freeze({kind:'seal' as const,origin,before,after});seals.add(plan);
    return {status:'planned',plan};
  }catch{return blocked('reservation')}
}
export async function checkHandoverReceipt(store:PackedProfileStore,expectedRevision:string,origin:string,destination:string,
  receiptJson:string,signal?:AbortSignal):Promise<{status:'planned';plan:HandoverSealPlan}|Failure>{
  try{
    if(store.databaseName!==AUTHORITY_PILOT_DB)return blocked('store');
    const read=await store.read(signal);
    if(read.status!=='ready'||read.snapshot.revision!==expectedRevision)return blocked('revision');
    return await planHandoverSeal(read.snapshot,origin,destination,receiptJson,signal);
  }catch{return blocked('storage')}
}
export type SealOutcome={status:'verified';revision:string;destination:string}|
  {status:'blocked'|'conflict'|'unconfirmed';reason:string};
export async function sealHandover(store:PackedProfileStore,expectedRevision:string,origin:string,destination:string,receiptJson:string):Promise<SealOutcome>{
  if(store.databaseName!==AUTHORITY_PILOT_DB)return blocked('store');
  try{
    const read=await store.read();
    if(read.status!=='ready')return blocked('storage');
    if(read.snapshot.revision!==expectedRevision)return {status:'conflict',reason:'revision'};
    const prepared=await planHandoverSeal(read.snapshot,origin,destination,receiptJson);
    if(prepared.status!=='planned')return prepared;
    const result=await store.applyHandoverSeal(prepared.plan);
    if(result.status==='conflict')return {status:'conflict',reason:'revision'};
    if(result.status!=='committed')return {status:'unconfirmed',reason:'commit'};
    const check=await store.read();
    return check.status==='ready'&&check.snapshot.revision===prepared.plan.after.revision&&result.revision===check.snapshot.revision&&
      sameRawSnapshot(check.snapshot.entries,prepared.plan.after.entries)
      ?{status:'verified',revision:check.snapshot.revision,destination}:{status:'unconfirmed',reason:'readback'};
  }catch{return {status:'unconfirmed',reason:'storage'}}
}
export async function exportSealedHandover(store:PackedProfileStore,expectedRevision:string,origin:string,signal?:AbortSignal):Promise<Verified|Failure>{
  if(store.databaseName!==AUTHORITY_PILOT_DB)return blocked('store');
  try{
    const read=await store.read(signal);
    if(read.status!=='ready'||read.snapshot.revision!==expectedRevision)return blocked('revision');
    return await encodeSealed(read.snapshot,origin,signal);
  }catch{return blocked('unavailable')}
}
export async function inspectSealedHandover(json:string,destination:string,signal?:AbortSignal):Promise<{status:'planned';plan:HandoverReceivePlan}|Failure>{
  try{
    if(signal?.aborted||!handoverOrigin(destination)||!boundedJson(json))return blocked('capacity-or-destination');
    const v=JSON.parse(json),snapshot=exactSnapshot(v?.snapshot);
    if(!snapshot||v.exportFormat!==FORMAT||v.schemaVersion!==1||v.candidateOnly!==true||!handoverHash(v.sha256))return blocked('format');
    const raw=authorityRaw(snapshot.entries),a=raw&&readProfileAuthority(raw);
    if(!a||a.phase!=='sealed'||a.outgoing.to!==destination)return blocked('destination');
    const encoded=await encodeSealed(snapshot,a.origin,signal);
    if(encoded.status!=='ready')return encoded;
    if(encoded.json!==json||encoded.sha256!==v.sha256||signal?.aborted)return blocked('digest-or-format');
    const active:ProfileAuthority={schemaVersion:1,lineageId:a.lineageId,origin:destination,
      incoming:{id:a.outgoing.id,from:a.origin,revision:snapshot.revision,sha256:encoded.sha256},phase:'active',outgoing:null};
    const entries=withAuthority(handoverData(snapshot.entries),active);
    if(!entries)return blocked('capacity');
    const plan=Object.freeze({destination,sourceRevision:snapshot.revision,sourceDigest:encoded.sha256,authority:a,entries});
    receives.add(plan);return {status:'planned',plan};
  }catch{return blocked('format')}
}
/** New sealed files can activate only their exact, already staged receiver.
 * An absent database, foreign token, stale revision, or changed row fails. */
export function planHandoverActivation(snapshot:TransactionSnapshot,receive:HandoverReceivePlan,origin:string):
  {status:'planned';plan:HandoverActivationPlan}|Failure{
  if(!isIssuedHandoverReceive(receive)||receive.destination!==origin)return blocked('plan');
  const before=exactSnapshot(snapshot),raw=before&&authorityRaw(before.entries);
  const a=raw&&readProfileAuthority(raw),source=receive.authority,o=source.outgoing,b=o.reservation;
  if(!before||!a||a.phase!=='reserved'||a.origin!==origin||!b||before.revision!==b.receiverRevision||
    a.lineageId!==source.lineageId)return blocked('reservation');
  const r=a.reservation,h=r.offer;
  if(r.token!==b.token||r.offerSha256!==b.offerSha256||h.id!==o.id||h.from!==source.origin||h.to!==origin||
    h.sourceRevision!==o.priorRevision||h.dataSha256!==o.dataSha256||
    !sameRawSnapshot(handoverData(before.entries),handoverData(receive.entries)))return blocked('reservation-mismatch');
  const revision=nextHandoverRevision(before.revision);
  if(!revision)return blocked('revision');
  const after=Object.freeze({revision,entries:receive.entries});
  const plan=Object.freeze({kind:'activation' as const,origin,before,after});
  activations.add(plan);return {status:'planned',plan};
}
