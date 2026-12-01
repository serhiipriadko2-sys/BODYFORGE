import { withProfileWriteLock } from './profileLock';
import { withDurableJournalGate } from './durableJournalGate';
import { readExistingDurableJournal } from './durableJournal';
import { captureLegacyTransactionSource } from './profileTransactionMigration';
import { exportLegacyTransfer, type LegacyTransferExport } from './profileLegacyTransfer';

/** Explicit export from the legacy app only. Ordered cooperative locks keep
 * current writers out while two captures are read. They cannot exclude an
 * already installed older client that does not honor these locks. */
export async function prepareCurrentLegacyTransfer(signal?:AbortSignal):Promise<LegacyTransferExport>{
  const unavailable={status:'blocked' as const,reason:'unavailable' as const};
  const cancelled={status:'blocked' as const,reason:'cancelled' as const};
  if(signal?.aborted)return cancelled;
  try{
    const profile=await withProfileWriteLock(async()=>{
      const journal=await withDurableJournalGate('exclusive',async()=>{
        if(signal?.aborted)return cancelled;
        const first=await readExistingDurableJournal(signal);
        if(signal?.aborted)return cancelled;
        const a=captureLegacyTransactionSource(localStorage,first);
        if(a.status!=='captured')return unavailable;
        const second=await readExistingDurableJournal(signal);
        if(signal?.aborted)return cancelled;
        const b=captureLegacyTransactionSource(localStorage,second);
        if(b.status!=='captured')return unavailable;
        return exportLegacyTransfer(a.capture,b.capture,signal);
      },{signal});
      return journal.status==='completed'?journal.value:signal?.aborted?cancelled:unavailable;
    },{signal});
    return profile.status==='completed'?profile.value:signal?.aborted?cancelled:unavailable;
  }catch{return signal?.aborted?cancelled:unavailable}
}
