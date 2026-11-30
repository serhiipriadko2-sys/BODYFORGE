import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { TransactionalProfileController } from '../lib/profileTransactionController';
import type { ExperimentalProfileStore } from '../lib/profileTransactionStore';

/** Injectable candidate adapter. The default application has not selected it.
 * BroadcastChannel is an invalidation hint only; no message authorizes writes. */
export function useTransactionalProfileStorage(store:ExperimentalProfileStore){
  const adapter=useMemo(()=>{
    let channel:BroadcastChannel|null=null;
    const controller=new TransactionalProfileController(store,()=>{
      try{channel?.postMessage({type:'profile-changed'})}catch{/* CAS is authoritative */}
    });
    return {controller,connect(){
      try{channel=new BroadcastChannel(store.databaseName+':changes');channel.onmessage=()=>{void controller.inspect()}}catch{channel=null}
      const visible=()=>{if(!document.hidden)void controller.inspect()};
      window.addEventListener('focus',visible);window.addEventListener('pageshow',visible);
      document.addEventListener('visibilitychange',visible);
      void controller.reload();
      return ()=>{
        channel?.close();channel=null;
        window.removeEventListener('focus',visible);window.removeEventListener('pageshow',visible);
        document.removeEventListener('visibilitychange',visible);
      };
    }};
  },[store]);
  const c=adapter.controller;
  const state=useSyncExternalStore(c.subscribe,c.getSnapshot,c.getSnapshot);
  useEffect(()=>adapter.connect(),[adapter]);
  return {...state,setProfile:c.setProfile,beginWorkout:c.beginWorkout,completeWorkout:c.completeWorkout,
    openCurrent:c.openCurrent,reload:c.reload,retry:c.retry,recover:c.recover,quarantine:c.quarantine,parkPreparation:c.parkPreparation};
}
