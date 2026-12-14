// An independent authority check on every cooperating legacy mutation.
// The inventory is observed only AFTER obtaining the same lock as cutover.
import {withProfileWriteLock,type ProfileLockResult,type ProfileWriteIssue} from './profileLock';
import {browserEntryProbe,selectProfileEntry,type EntryProbe} from './profileEntryGate';
import {reconcileLegacyRevision,withLegacyProfileRevision,type LegacyWalletMode} from './legacyProfileRevision';

type FenceIssue=Extract<ProfileWriteIssue,'retired'|'authority-unknown'>;
const unavailable=(reason:FenceIssue)=>({status:'unavailable' as const,reason});
const cancelled={status:'cancelled' as const};

/** Per-document latch. A tab that observed a cutover cannot regain its legacy
 * write privilege by losing the marker/database. A transient unreadable
 * inventory with no evidence may be explicitly retried. */
export function createLegacyWriteGuard(probe:()=>EntryProbe){
  let fenced:FenceIssue|null=null;
  return async function guarded<T>(operation:()=>T|Promise<T>,options:{signal?:AbortSignal}={}):Promise<ProfileLockResult<T>>{
    if(options.signal?.aborted)return cancelled;
    if(fenced)return unavailable(fenced);
    const held=await withProfileWriteLock(async():Promise<ProfileLockResult<T>>=>{
      if(options.signal?.aborted)return cancelled;
      if(fenced)return unavailable(fenced);
      let decision:Awaited<ReturnType<typeof selectProfileEntry>>;
      try{decision=await selectProfileEntry(probe(),options.signal)}
      catch{return unavailable('authority-unknown')}
      if(decision.route!=='legacy'){
        // Latch evidence before acknowledging cancellation. A cancellation
        // without observed retirement still permits a fresh authority read.
        if(decision.route==='blocked'&&decision.reason==='cancelled'){
          if(decision.retirementObserved)fenced='authority-unknown';
          return cancelled;
        }
        const known=decision.route==='candidate'||['retirement-missing','retirement-invalid','missing-target','recovery-anchor','address'].includes(decision.reason);
        const reason:FenceIssue=known?'retired':'authority-unknown';
        if(decision.route==='candidate'||!decision.retryable)fenced=reason;
        return options.signal?.aborted?cancelled:unavailable(reason);
      }
      if(options.signal?.aborted)return cancelled;
      return {status:'completed',value:await operation()};
    },options);
    return held.status==='completed'?held.value:held;
  };
}

const withLegacyAuthorityLock = createLegacyWriteGuard(browserEntryProbe);

export async function withLegacyProfileWriteLock<T>(operation: () => T | Promise<T>, options: { signal?: AbortSignal; walletMode?: LegacyWalletMode } = {}) {
  const held = await withLegacyAuthorityLock(() => withLegacyProfileRevision(operation, options.signal, options.walletMode), options);
  return held.status === 'completed' ? held.value : held;
}

// Only the interrupted-import adapter calls this entry. The ordinary write
// path never receives a recovery marker or a stale-receipt exception.
export async function withLegacyReplacementRecoveryLock<T>(operation: () => T | Promise<T>,
  marker: string, decision: 'rollback' | 'keep', signal?: AbortSignal) {
  const held = await withLegacyAuthorityLock(() => withLegacyProfileRevision(operation, signal, 'may-write', { marker, decision }), { signal });
  return held.status === 'completed' ? held.value : held;
}

export async function reconcileLegacyProfileRevision(digest: string) {
  const held = await withLegacyAuthorityLock(() => reconcileLegacyRevision(digest));
  return held.status === 'completed' && held.value;
}
