// Deterministic reserved-target rebinding. A classification is not a write
// permit, an anchor transition, or proof that the live retirement marker moved.
import {readRecoveryAnchor} from './profileRecoveryAnchor';
import {CUTOVER_KEY,readCutoverMetadata,retirementFor} from './profileCutoverMetadata';
import {normalizeRawSnapshot,sameRawSnapshot} from './profileTransactionSnapshot';
import type {RecoveryBinding,RecoveryInspection} from './profileCutoverRecovery';
import type {TransactionSnapshot} from './profileTransactionStore';

type Inspection=Extract<RecoveryInspection,{status:'inspected'}>;
export type ReservedBindingObservation=
  {readonly status:'staged'|'prepared';readonly before:TransactionSnapshot;readonly after:TransactionSnapshot;
    readonly reservationId:string;readonly sourceRevision:string;readonly nextRetirement:string}|
  {readonly status:'blocked';readonly reason:string};
const blocked=(reason:string):ReservedBindingObservation=>({status:'blocked',reason});

export function classifyReservedRecoveryBinding(checked:Inspection,binding:RecoveryBinding,
  anchorRaw:string,target:TransactionSnapshot):ReservedBindingObservation{
  const anchor=readRecoveryAnchor(anchorRaw);
  if(!anchor||anchor.state!=='reserved'||anchor.origin!==binding.origin||
    anchor.retirement!==binding.retirement||anchor.revision!==checked.snapshot.revision||
    anchor.checkpointSha256!==checked.summary.sha256||checked.summary.revision!==checked.snapshot.revision)
    return blocked('reservation');
  const source=normalizeRawSnapshot(checked.snapshot.entries,'partitioned');
  const observed=normalizeRawSnapshot(target.entries,'partitioned');
  if(!source||!observed||!sameRawSnapshot(source,checked.snapshot.entries)||
    !sameRawSnapshot(observed,target.entries))return blocked('snapshot');
  const row=source.find(x=>x.key===CUTOVER_KEY),meta=row&&readCutoverMetadata(row.raw);
  if(!meta||meta.phase!=='active'||meta.origin!==binding.origin||
    meta.stagedRevision.split(':')[0]!==anchor.revision.split(':')[0]||
    JSON.stringify(retirementFor(meta,meta.stagedRevision))!==binding.retirement)
    return blocked('binding');
  const stagedRevision=anchor.targetGeneration+':0';
  const nextMeta={...meta,stagedRevision,recoveryReservationId:anchor.reservationId};
  const marker=retirementFor(nextMeta,stagedRevision);
  const next=normalizeRawSnapshot(source.map(x=>x.key===CUTOVER_KEY?{key:x.key,raw:JSON.stringify(nextMeta)}:x),'partitioned');
  if(!marker||!next)return blocked('capacity');
  const before=Object.freeze({revision:stagedRevision,entries:source});
  const after=Object.freeze({revision:anchor.targetGeneration+':1',entries:next});
  const status=target.revision===before.revision&&sameRawSnapshot(observed,before.entries)?'staged':
    target.revision===after.revision&&sameRawSnapshot(observed,after.entries)?'prepared':null;
  if(!status)return blocked('reserved-target-conflict');
  return Object.freeze({status,before,after,reservationId:anchor.reservationId,sourceRevision:anchor.revision,
    nextRetirement:JSON.stringify(marker)});
}
