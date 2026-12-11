// Read-only entry selection; a URL or query flag can never grant wallet authority.
import {PROFILE_REPLACEMENT_MARKER_KEY} from './progression';
import {CUTOVER_DATABASE,readLegacyRetirement} from './profileCutoverMetadata';
import {handoverOrigin} from './profileAuthority';
import {RECOVERY_ANCHOR_DATABASE} from './profileRecoveryAnchor';
import {withTimeout} from './withTimeout';

export type EntryDecision={route:'legacy'}|{route:'candidate';retirement:string}|
  {route:'blocked';reason:string;retryable?:true;retirementObserved?:true};
export interface EntryProbe{
  readonly origin:string;
  readonly eligible:boolean;
  readMarker():string|null;
  listDatabases?:()=>Promise<readonly {name?:string;version?:number}[]>;
}
const blocked=(reason:string):EntryDecision=>({route:'blocked',reason});
export function retirementIntent(raw:string|null):boolean{
  // Fail closed on damaged evidence of this protocol, but leave ordinary
  // replacement recovery to its existing implementation.
  return raw!==null&&raw.includes('bodyforge-legacy-retired');
}
// Only an inventory read is pending here, never a wallet callback or a write.
// Start the elapsed budget before invoking the browser. A cancelled read can
// release the profile lock: the native request may settle, but its result
// cannot authorize an operation or be reused by the next observation.
async function observeInventory(probe:EntryProbe,signal?:AbortSignal){
  const read=Promise.resolve().then(()=>{
    if(signal?.aborted)throw new DOMException('Storage inventory cancelled','AbortError');
    return probe.listDatabases!();
  });
  if(!signal)return withTimeout(read,4000,'Storage inventory');
  let cancel!:()=>void;
  const cancelled=new Promise<never>((_,reject)=>{
    cancel=()=>reject(new DOMException('Storage inventory cancelled','AbortError'));
    signal.addEventListener('abort',cancel,{once:true});
    if(signal.aborted)cancel();
  });
  try{return await withTimeout(Promise.race([read,cancelled]),4000,'Storage inventory')}
  finally{signal.removeEventListener('abort',cancel)}
}
export async function selectProfileEntry(probe:EntryProbe,signal?:AbortSignal):Promise<EntryDecision>{
  let evidence=false;
  // Cancellation cannot erase retirement evidence already observed by this read.
  const cancelled=():EntryDecision=>evidence?{route:'blocked',reason:'cancelled',retirementObserved:true}:blocked('cancelled');
  const transient=(reason:string):EntryDecision=>evidence?blocked(reason):{route:'blocked',reason,retryable:true};
  try{
    if(signal?.aborted)return cancelled();
    const before=probe.readMarker(),intent=retirementIntent(before);
    evidence=intent;
    let databases:readonly {name?:string;version?:number}[]|null=null;
    if(probe.listDatabases){
      try{databases=await observeInventory(probe,signal)}catch{
        return signal?.aborted?cancelled():transient('inventory');
      }
    }
    if(Array.isArray(databases)&&databases.some(d=>d?.name===CUTOVER_DATABASE||d?.name===RECOVERY_ANCHOR_DATABASE))evidence=true;
    if(signal?.aborted)return cancelled();
    const after=probe.readMarker();
    if(retirementIntent(after))evidence=true;
    if(before!==after)return transient('observation-changed');
    if(databases===null){
      // The cutover protocol cannot legitimately create a wallet on an
      // unsupported origin. Preserve legacy WebView compatibility there.
      return intent||handoverOrigin(probe.origin)?blocked('inventory'):{route:'legacy'};
    }
    if(!Array.isArray(databases)||databases.some(d=>typeof d?.name!=='string'||!d.name))return transient('inventory');
    // An independent recovery anchor is evidence of a separate authority
    // protocol, even if its record is missing or corrupt. The v1 routes do
    // not participate in that protocol and must not reopen either wallet.
    if(databases.some(d=>d.name===RECOVERY_ANCHOR_DATABASE))return blocked('recovery-anchor');
    const present=databases.some(d=>d.name===CUTOVER_DATABASE);
    if(!intent&&!present)return {route:'legacy'};
    if(!intent)return blocked('retirement-missing');
    const retirement=before===null?null:readLegacyRetirement(before);
    if(!retirement||retirement.origin!==probe.origin)return blocked('retirement-invalid');
    if(retirement.recoveryReservationId!==undefined||databases.some(d=>d.name===CUTOVER_DATABASE&&d.version!==undefined&&d.version!==1))
      return blocked('recovery-anchor');
    if(!present)return blocked('missing-target');
    if(!probe.eligible||!handoverOrigin(probe.origin))return blocked('address');
    return {route:'candidate',retirement:before!};
  }catch{return signal?.aborted?cancelled():transient('storage')}
}
export function browserEntryProbe():EntryProbe{
  const url=new URL(location.href);
  return {origin:url.origin,eligible:import.meta.env.PROD&&globalThis.isSecureContext===true&&
    handoverOrigin(url.origin)&&['/','/index.html'].includes(url.pathname)&&!url.search&&!url.hash,
    readMarker:()=>localStorage.getItem(PROFILE_REPLACEMENT_MARKER_KEY),
    listDatabases:typeof globalThis.indexedDB?.databases==='function'?()=>indexedDB.databases():undefined};
}
