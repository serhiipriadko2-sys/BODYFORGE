// An independent authority check on every cooperating legacy mutation.
// The inventory is observed only AFTER obtaining the same lock as cutover.
import {withProfileWriteLock,type ProfileLockResult,type ProfileWriteIssue} from './profileLock';
import {browserEntryProbe,selectProfileEntry,type EntryProbe} from './profileEntryGate';
import {withLegacyProfileRevision} from './legacyProfileRevision';

type FenceIssue=Extract<ProfileWriteIssue,'retired'|'authority-unknown'>;
const unavailable=(reason:FenceIssue)=>({status:'unavailable' as const,reason});
const cancelled={status:'cancelled' as const};

/** Per-document latch. A tab that observed a cutover cannot regain its legacy
 * write privilege by losing the marker/database. A transient unreadable
 * inventory with no evidence may be explicitly retried. */
export function createLegacyWriteGuard(probe:()=>EntryProbe, verifyRevision?:typeof withLegacyProfileRevision){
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
      if(options.signal?.aborted)return cancelled;
      if(decision.route!=='legacy'){
        const known=decision.route==='candidate'||['retirement-missing','retirement-invalid','missing-target','recovery-anchor','address'].includes(decision.reason);
        const reason:FenceIssue=known?'retired':'authority-unknown';
        if(decision.route==='candidate'||!decision.retryable)fenced=reason;
        return unavailable(reason);
      }
      return verifyRevision ? verifyRevision(operation,options.signal) : {status:'completed',value:await operation()};
    },options);
    return held.status==='completed'?held.value:held;
  };
}

export const withLegacyProfileWriteLock=createLegacyWriteGuard(browserEntryProbe,withLegacyProfileRevision);
