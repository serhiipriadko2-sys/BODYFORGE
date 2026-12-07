// Separate read-only selection for the explicitly recovered v2 lineage.
// The historical entry selector remains fail-closed for every anchor.
import {CUTOVER_DATABASE,readLegacyRetirement} from './profileCutoverMetadata';
import {RECOVERY_ANCHOR_DATABASE} from './profileRecoveryAnchor';
import {handoverOrigin} from './profileAuthority';
import {withTimeout} from './withTimeout';
import type {RecoveryBinding} from './profileCutoverRecovery';

export interface RecoveredEntryProbe {
  readonly origin:string;readonly eligible:boolean;
  readMarker():string|null;
  listDatabases?:()=>Promise<readonly {name?:string;version?:number}[]>;
}
export async function selectRecoveredEntry(probe:RecoveredEntryProbe,signal?:AbortSignal):Promise<RecoveryBinding|null>{
  try{
    if(signal?.aborted||!probe.eligible||!handoverOrigin(probe.origin)||!probe.listDatabases)return null;
    const origin=probe.origin,marker=probe.readMarker(),retired=marker&&readLegacyRetirement(marker);
    if(!marker||!retired||retired.origin!==origin||!retired.recoveryReservationId)return null;
    const list=await withTimeout(probe.listDatabases(),4000,'Recovered inventory');
    if(signal?.aborted||!Array.isArray(list)||list.some(x=>typeof x.name!=='string'||!x.name||
      typeof x.version!=='number'||!Number.isSafeInteger(x.version)||x.version<1)||
      new Set(list.map(x=>x.name)).size!==list.length||
      list.some(x=>x.name!.startsWith('bodyforge:experimental-profile:')&&x.name!==CUTOVER_DATABASE))return null;
    if(list.filter(x=>x.name===CUTOVER_DATABASE&&x.version===2).length!==1||
      list.filter(x=>x.name===RECOVERY_ANCHOR_DATABASE&&x.version===2).length!==1||
      probe.readMarker()!==marker||probe.origin!==origin||!probe.eligible||signal?.aborted)return null;
    return Object.freeze({origin,retirement:marker});
  }catch{return null}
}
