// Read-only evidence for admitting a finalized recovery generation.
// A match is not a seal, a CAS plan, or permission to write.
import {readRecoveryAnchor} from './profileRecoveryAnchor';
import {inspectCutoverRecovery,type RecoveryBinding} from './profileCutoverRecovery';
import {classifyReservedFinalization} from './profileReservedRecoveryFinalization';
import {normalizeRawSnapshot,sameRawSnapshot} from './profileTransactionSnapshot';
import type {TransactionSnapshot} from './profileTransactionStore';

export type FinalizedAdmissionEvidence=
  {readonly status:'matched';readonly finalizedRaw:string;readonly reservationId:string;
    readonly binding:RecoveryBinding;readonly snapshot:TransactionSnapshot;readonly checkpointSha256:string}|
  {readonly status:'blocked';readonly reason:string};
const blocked=(reason:string):FinalizedAdmissionEvidence=>({status:'blocked',reason});

/** Verify both the consumed file and an independently exported current file.
 * The current file must describe the exact prepared target in its NEW lineage.
 * Pin observations before digest work; reject a caller changing them while
 * awaiting. The caller must still re-observe live state under exclusive locks. */
export async function inspectFinalizedAdmission(originalJson:string,currentJson:string,
  finalizedRaw:string,binding:RecoveryBinding,target:TransactionSnapshot,
  signal?:AbortSignal):Promise<FinalizedAdmissionEvidence>{
  if(signal?.aborted)return blocked('cancelled');
  try{
    const stable=Object.freeze({origin:binding.origin,retirement:binding.retirement});
    const receipt=readRecoveryAnchor(finalizedRaw);
    if(!receipt||receipt.state!=='finalized'||receipt.origin!==stable.origin||receipt.retirement!==stable.retirement)
      return blocked('finalization');
    const reserved=readRecoveryAnchor(receipt.reservation);
    if(!reserved||reserved.state!=='reserved')return blocked('reservation');
    const revision=target.revision,entries=normalizeRawSnapshot(target.entries,'partitioned');
    if(revision!==receipt.revision||!entries||!sameRawSnapshot(entries,target.entries))return blocked('target');
    const snapshot=Object.freeze({revision,entries});
    const originalBinding=Object.freeze({origin:reserved.origin,retirement:reserved.retirement});
    const original=await inspectCutoverRecovery(originalJson,originalBinding,signal);
    if(signal?.aborted)return blocked('cancelled');
    if(original.status!=='inspected')return blocked('original-'+original.reason);
    const final=await classifyReservedFinalization(original,originalBinding,finalizedRaw,snapshot,signal);
    if(signal?.aborted)return blocked('cancelled');
    if(final.status!=='finalized'||final.afterRaw!==finalizedRaw||final.nextRetirement!==stable.retirement||
      final.revision!==revision||final.reservationId!==reserved.reservationId)
      return blocked('finalization-conflict');
    const current=await inspectCutoverRecovery(currentJson,stable,signal);
    if(signal?.aborted)return blocked('cancelled');
    if(current.status!=='inspected')return blocked('current-'+current.reason);
    if(current.snapshot.revision!==revision||!sameRawSnapshot(current.snapshot.entries,entries))
      return blocked('current-conflict');
    if(binding.origin!==stable.origin||binding.retirement!==stable.retirement||
      target.revision!==revision||!sameRawSnapshot(entries,target.entries))
      return blocked('observation-changed');
    return Object.freeze({status:'matched',finalizedRaw,reservationId:reserved.reservationId,
      binding:stable,snapshot,checkpointSha256:current.summary.sha256});
  }catch{return blocked(signal?.aborted?'cancelled':'evidence')}
}
