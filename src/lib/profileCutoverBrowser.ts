import {PROFILE_REPLACEMENT_MARKER_KEY} from './progression';
import {CUTOVER_DATABASE} from './profileCutoverMetadata';
import {RECOVERY_ANCHOR_DATABASE} from './profileRecoveryAnchor';
import {handoverOrigin} from './profileAuthority';
import {captureLegacyTransactionSource} from './profileTransactionMigration';
import {readExistingDurableJournal} from './durableJournal';
import {withProfileWriteLock} from './profileLock';
import {withDurableJournalGate} from './durableJournalGate';
import type {CutoverPort} from './profileCutover';

export function cutoverAddressAllowed(compiled:boolean,secure:boolean,href:string):boolean{
  try{const u=new URL(href);return compiled&&secure&&handoverOrigin(u.origin)&&
    u.pathname==='/cutover'&&!u.search&&!u.hash&&!u.username&&!u.password}catch{return false}
}
async function bounded<T>(read:()=>Promise<T>,signal?:AbortSignal):Promise<T>{
  if(signal?.aborted)throw Error('Cancelled');
  let timer:ReturnType<typeof setTimeout>|undefined,abort:(()=>void)|undefined;
  try{
    return await Promise.race([Promise.resolve().then(read),new Promise<never>((_,reject)=>{
      abort=()=>reject(Error('Observation cancelled'));
      timer=setTimeout(()=>reject(Error('Observation timeout')),5000);
      signal?.addEventListener('abort',abort,{once:true});
    })]);
  }finally{clearTimeout(timer);if(abort)signal?.removeEventListener('abort',abort)}
}
export function browserCutoverPort():CutoverPort{
  const marker=()=>localStorage.getItem(PROFILE_REPLACEMENT_MARKER_KEY);
  return {origin:location.origin,readMarker:marker,
    async inventory(signal){
      // Do not register or remove a worker, upgrade any foreign DB, or
      // reinterpret a cached/offline route as the controlled preview.
      const workers=await bounded(()=>navigator.serviceWorker.getRegistrations(),signal);
      if(navigator.serviceWorker.controller||workers.length)return null;
      const dbs=await bounded(()=>indexedDB.databases(),signal);
      if(signal?.aborted||!Array.isArray(dbs)||dbs.some(d=>!d.name||d.name===RECOVERY_ANCHOR_DATABASE||
        d.name.startsWith('bodyforge:experimental-profile:')&&d.name!==CUTOVER_DATABASE))return null;
      return dbs.some(d=>d.name===CUTOVER_DATABASE);
    },
    async capture(expectedMarker,signal){
      if(signal?.aborted||marker()!==expectedMarker)return null;
      const journal=await readExistingDurableJournal(signal);
      if(signal?.aborted||marker()!==expectedMarker)return null;
      const count=localStorage.length,keys:string[]=[];
      for(let i=0;i<count;i++){
        const key=localStorage.key(i);
        if(key===null)return null;
        if(key!==PROFILE_REPLACEMENT_MARKER_KEY)keys.push(key);
      }
      if(localStorage.length!==count||new Set(keys).size!==keys.length)return null;
      const port={length:keys.length,key:(i:number)=>keys[i]??null,
        getItem:(key:string)=>key===PROFILE_REPLACEMENT_MARKER_KEY?null:localStorage.getItem(key)};
      const captured=captureLegacyTransactionSource(port,journal);
      return marker()===expectedMarker&&localStorage.length===count&&captured.status==='captured'?captured.capture:null;
    },
    writeMarker(raw){
      if(marker()!==null)return false;
      localStorage.setItem(PROFILE_REPLACEMENT_MARKER_KEY,raw);
      return marker()===raw;
    },
    async exclusive<T>(operation:()=>Promise<T>,signal?:AbortSignal){
      const lock=await withProfileWriteLock(async()=>{
        const journal=await withDurableJournalGate('exclusive',operation,{signal});
        return journal.status==='completed'?journal.value:null;
      },{signal});
      return lock.status==='completed'?lock.value:null;
    }
  };
}
