// Same-origin cutover metadata. Not a cryptographic signature or global lease.
import {validProfileEpoch} from './profileEpoch';
import {handoverHash,handoverOrigin,handoverRevision} from './profileAuthority';
export const CUTOVER_NAMESPACE='legacy-cutover';
export const CUTOVER_DATABASE='bodyforge:experimental-profile:v3:'+CUTOVER_NAMESPACE;
export const CUTOVER_KEY='bodyforge:experimental-profile:legacy-cutover:v1';
interface Binding {
  readonly schemaVersion:1;
  readonly id:string;
  readonly origin:string;
  readonly sourceSha256:string;
  readonly coreSha256:string;
}
export type CutoverMetadata=(Binding&{readonly phase:'staged'})|
  (Binding&{readonly phase:'active';readonly stagedRevision:string;readonly recoveryReservationId?:string});
export type LegacyRetirement=Binding&{readonly format:'bodyforge-legacy-retired';readonly stagedRevision:string;readonly recoveryReservationId?:string};
const object=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==='object'&&!Array.isArray(value);
function binding(value:unknown):Binding|null{
  if(!object(value)||value.schemaVersion!==1||!validProfileEpoch(value.id)||!handoverOrigin(value.origin)||
    !handoverHash(value.sourceSha256)||!handoverHash(value.coreSha256))return null;
  return {schemaVersion:1,id:value.id,origin:value.origin,sourceSha256:value.sourceSha256,coreSha256:value.coreSha256};
}
const stagedRevision=(v:unknown):v is string=>handoverRevision(v)&&v.endsWith(':0');
export function readCutoverMetadata(raw:string):CutoverMetadata|null{
  try{
    if(typeof raw!=='string'||raw.length>2048)return null;
    const value=JSON.parse(raw),b=binding(value);
    if(!b)return null;
    const result:CutoverMetadata|null=value.phase==='staged'?{...b,phase:'staged'}:
      value.phase==='active'&&stagedRevision(value.stagedRevision)&&
      (value.recoveryReservationId===undefined||validProfileEpoch(value.recoveryReservationId))?
      {...b,phase:'active',stagedRevision:value.stagedRevision,...(value.recoveryReservationId===undefined?{}:{recoveryReservationId:value.recoveryReservationId})}:null;
    return result&&JSON.stringify(result)===raw?Object.freeze(result):null;
  }catch{return null}
}
export function retirementFor(metadata:CutoverMetadata,revision:string):LegacyRetirement|null{
  if(!stagedRevision(revision)||metadata.phase==='active'&&metadata.stagedRevision!==revision)return null;
  const {schemaVersion,id,origin,sourceSha256,coreSha256}=metadata;
  return Object.freeze({schemaVersion,id,origin,sourceSha256,coreSha256,format:'bodyforge-legacy-retired',stagedRevision:revision,
    ...(metadata.phase==='active'&&metadata.recoveryReservationId!==undefined?{recoveryReservationId:metadata.recoveryReservationId}:{})});
}
export function readLegacyRetirement(raw:string):LegacyRetirement|null{
  try{
    if(typeof raw!=='string'||raw.length>2048)return null;
    const v=JSON.parse(raw),b=binding(v);
    if(!b||v.format!=='bodyforge-legacy-retired'||!stagedRevision(v.stagedRevision)||
      v.recoveryReservationId!==undefined&&!validProfileEpoch(v.recoveryReservationId))return null;
    const result:LegacyRetirement={...b,format:'bodyforge-legacy-retired',stagedRevision:v.stagedRevision,
      ...(v.recoveryReservationId===undefined?{}:{recoveryReservationId:v.recoveryReservationId})};
    return JSON.stringify(result)===raw?Object.freeze(result):null;
  }catch{return null}
}
export function cutoverAllowsGameplay(raw:string|null,databaseName:string,origin?:string,allowRecovered=false):boolean{
  if(databaseName!==CUTOVER_DATABASE)return raw===null;
  const m=raw===null?null:readCutoverMetadata(raw);
  return !!m&&m.phase==='active'&&m.origin===origin&&(m.recoveryReservationId===undefined||allowRecovered);
}
