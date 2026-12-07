// An initial migration intent is deliberately NOT a recovery seal.
// Historical anchor readers must reject it; it cannot authorize wallet birth.
import {readRecoveryAnchor,type RecoveryAnchor} from './profileRecoveryAnchor';
import {readLegacyRetirement} from './profileCutoverMetadata';
import type {RecoveryBinding,RecoverySummary} from './profileCutoverRecovery';

export interface InitialProtectionIntent extends RecoveryBinding {
  readonly schemaVersion:1;
  readonly revision:string;
  readonly checkpointSha256:string;
  readonly state:'initial-protection-pending';
}
export type InitialProtectionPhase='begin'|'refresh'|'fence'|'seal';
export function readInitialProtectionIntent(raw:unknown):InitialProtectionIntent|null{
  try{
    if(typeof raw!=='string'||raw.length>8192)return null;
    const value=JSON.parse(raw);
    if(value?.state!=='initial-protection-pending')return null;
    const sealed=readRecoveryAnchor(JSON.stringify({...value,state:'sealed'}));
    if(!sealed||sealed.state!=='sealed'||sealed.activationSha256!==undefined||
      readLegacyRetirement(sealed.retirement)?.recoveryReservationId!==undefined)return null;
    const intent:InitialProtectionIntent={schemaVersion:1,origin:sealed.origin,retirement:sealed.retirement,
      revision:sealed.revision,checkpointSha256:sealed.checkpointSha256,state:'initial-protection-pending'};
    return JSON.stringify(intent)===raw?Object.freeze(intent):null;
  }catch{return null}
}
export function initialProtectionIntent(binding:RecoveryBinding,summary:Pick<RecoverySummary,'revision'|'sha256'>){
  return readInitialProtectionIntent(JSON.stringify({schemaVersion:1,origin:binding.origin,retirement:binding.retirement,
    revision:summary.revision,checkpointSha256:summary.sha256,state:'initial-protection-pending'}));
}
const sameLine=(a:InitialProtectionIntent,b:InitialProtectionIntent)=>a.origin===b.origin&&a.retirement===b.retirement;
const same=(a:InitialProtectionIntent,b:InitialProtectionIntent)=>sameLine(a,b)&&a.revision===b.revision&&a.checkpointSha256===b.checkpointSha256;
function newer(a:InitialProtectionIntent,b:InitialProtectionIntent){
  const [ag,as]=a.revision.split(':'),[bg,bs]=b.revision.split(':');
  return sameLine(a,b)&&ag===bg&&Number(as)>Number(bs);
}
/** Only an extant, exact version-one wallet may acquire a new intent.
 * Version two with absent evidence is never a first migration. */
export function initialProtectionPhase(version:1|2,raw:string|null,next:InitialProtectionIntent):InitialProtectionPhase|null{
  if(!readInitialProtectionIntent(JSON.stringify(next)))return null;
  if(raw===null)return version===1?'begin':null;
  const old=readInitialProtectionIntent(raw);
  if(!old||!sameLine(old,next))return null;
  if(same(old,next))return version===1?'fence':'seal';
  return version===1&&newer(next,old)?'refresh':null;
}
export function initialProtectionSeal(intent:InitialProtectionIntent):string{
  return JSON.stringify({schemaVersion:1,origin:intent.origin,retirement:intent.retirement,revision:intent.revision,
    checkpointSha256:intent.checkpointSha256,initialProtection:'v1-to-v2',state:'sealed'});
}
// The private anchor CAS uses this predicate independently of the preview.
export function allowedInitialProtectionTransition(before:RecoveryAnchor|InitialProtectionIntent|null,
  after:RecoveryAnchor|InitialProtectionIntent,kind:'initial-begin'|'initial-refresh'|'initial-seal'):boolean{
  if(kind==='initial-begin')return before===null&&after.state==='initial-protection-pending';
  if(before?.state!=='initial-protection-pending')return false;
  if(kind==='initial-refresh')return after.state==='initial-protection-pending'&&newer(after,before);
  return after.state==='sealed'&&JSON.stringify(after)===initialProtectionSeal(before);
}
