// Local pilot metadata. Not a signature, global identity or lease.
import { validProfileEpoch } from './profileEpoch';
export const PROFILE_AUTHORITY_KEY='bodyforge:experimental-profile:authority:v1';
export const AUTHORITY_PILOT_DB='bodyforge:experimental-profile:v3:compiled-pilot';
export interface IncomingHandover {
  readonly id:string;
  readonly from:string;
  readonly revision:string;
  readonly sha256:string;
}
export interface HandoverOfferHeader {
  readonly id:string;
  readonly lineageId:string;
  readonly from:string;
  readonly to:string;
  readonly sourceRevision:string;
  readonly offeredAt:string;
  readonly dataSha256:string;
}
export interface ReceiverBinding {
  readonly offerSha256:string;
  readonly token:string;
  readonly receiverRevision:string;
}
export interface ReceiverReservation {
  readonly offer:HandoverOfferHeader;
  readonly offerSha256:string;
  readonly token:string;
}
export interface OutgoingHandover {
  readonly id:string;
  readonly to:string;
  readonly priorRevision:string;
  readonly dataSha256:string;
  readonly sealedAt:string;
  // Absent only for previously generated v1 sealed evidence.
  readonly reservation?:ReceiverBinding;
}
interface Base {
  readonly schemaVersion:1;
  readonly lineageId:string;
  readonly origin:string;
  readonly incoming:IncomingHandover|null;
}
export type ProfileAuthority=(Base&{readonly phase:'active';readonly outgoing:null})|
  (Base&{readonly phase:'sealed';readonly outgoing:OutgoingHandover})|
  (Base&{readonly phase:'reserved';readonly incoming:null;readonly outgoing:null;readonly reservation:ReceiverReservation});
const obj=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
export const handoverHash=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
export function handoverOrigin(value:unknown):value is string {
  try {
    if(typeof value!=='string')return false;
    const url=new URL(value);
    return url.origin===value&&url.protocol==='http:'&&url.hostname==='127.0.0.1'&&!!url.port&&Number(url.port)>0;
  }catch{return false}
}
export function handoverRevision(v:unknown):v is string {
  if(typeof v!=='string')return false;
  const [generation,sequence,...extra]=v.split(':');
  return extra.length===0&&validProfileEpoch(generation)&&/^(0|[1-9][0-9]*)$/.test(sequence??'')&&Number.isSafeInteger(Number(sequence));
}
export function nextHandoverRevision(v:string):string|null {
  if(!handoverRevision(v))return null;
  const [generation,sequence]=v.split(':');
  const next=Number(sequence)+1;
  return Number.isSafeInteger(next)?generation+':'+next:null;
}
export function handoverDate(v:unknown):v is string{
  try{return typeof v==='string'&&new Date(v).toISOString()===v}catch{return false}
}
export function readOfferHeader(v:unknown):HandoverOfferHeader|null{
  if(!obj(v)||!validProfileEpoch(v.id)||!validProfileEpoch(v.lineageId)||
    !handoverOrigin(v.from)||!handoverOrigin(v.to)||v.from===v.to||
    !handoverRevision(v.sourceRevision)||!handoverDate(v.offeredAt)||!handoverHash(v.dataSha256))return null;
  return Object.freeze({id:v.id,lineageId:v.lineageId,from:v.from,to:v.to,
    sourceRevision:v.sourceRevision,offeredAt:v.offeredAt,dataSha256:v.dataSha256});
}
export function readReceiverBinding(v:unknown):ReceiverBinding|null{
  if(!obj(v)||!handoverHash(v.offerSha256)||!validProfileEpoch(v.token)||
    !handoverRevision(v.receiverRevision)||!v.receiverRevision.endsWith(':0'))return null;
  return Object.freeze({offerSha256:v.offerSha256,token:v.token,receiverRevision:v.receiverRevision});
}
export function readProfileAuthority(raw:string):ProfileAuthority|null{
  try {
    if(typeof raw!=='string'||raw.length>8192)return null;
    const v:unknown=JSON.parse(raw);
    if(!obj(v)||v.schemaVersion!==1||!validProfileEpoch(v.lineageId)||!handoverOrigin(v.origin))return null;
    let incoming:IncomingHandover|null=null;
    if(v.incoming!==null){
      const i=v.incoming;
      if(!obj(i)||!validProfileEpoch(i.id)||!handoverOrigin(i.from)||i.from===v.origin||
        !handoverRevision(i.revision)||!handoverHash(i.sha256))return null;
      incoming=Object.freeze({id:i.id,from:i.from,revision:i.revision,sha256:i.sha256});
    }
    const base={schemaVersion:1 as const,lineageId:v.lineageId,origin:v.origin,incoming};
    let result:ProfileAuthority;
    if(v.phase==='active'&&v.outgoing===null&&incoming){
      result=Object.freeze({...base,phase:'active' as const,outgoing:null});
    }else if(v.phase==='sealed'){
      const o=v.outgoing;
      if(!obj(o)||!validProfileEpoch(o.id)||o.id===incoming?.id||!handoverOrigin(o.to)||o.to===v.origin||
        !handoverRevision(o.priorRevision)||!handoverHash(o.dataSha256)||!handoverDate(o.sealedAt))return null;
      const reservation=o.reservation===undefined?undefined:readReceiverBinding(o.reservation);
      if(reservation===null)return null;
      result=Object.freeze({...base,phase:'sealed' as const,outgoing:Object.freeze({
        id:o.id,to:o.to,priorRevision:o.priorRevision,dataSha256:o.dataSha256,sealedAt:o.sealedAt,
        ...(reservation?{reservation}:{})})});
    }else if(v.phase==='reserved'&&v.incoming===null&&v.outgoing===null){
      const r=v.reservation;
      if(!obj(r)||!handoverHash(r.offerSha256)||!validProfileEpoch(r.token))return null;
      const offer=readOfferHeader(r.offer);
      if(!offer||offer.to!==v.origin||offer.lineageId!==v.lineageId)return null;
      result=Object.freeze({...base,incoming:null,phase:'reserved' as const,outgoing:null,
        reservation:Object.freeze({offer,offerSha256:r.offerSha256,token:r.token})});
    }else return null;
    return JSON.stringify(result)===raw?result:null;
  }catch{return null}
}
export function authorityAllowsGameplay(raw:string|null,origin:string|undefined):boolean{
  if(raw===null)return true;
  const a=readProfileAuthority(raw);
  return !!a&&a.phase==='active'&&a.origin===origin;
}
