import {useEffect,useMemo,useState} from 'react';
import {TransactionalAppCandidate} from './TransactionalAppCandidate';
import {browserCutoverPort} from '../lib/profileCutoverBrowser';
import {CUTOVER_NAMESPACE} from '../lib/profileCutoverMetadata';
import {createPackedProfileStore} from '../lib/profilePartitionStore';
import {cutoverGameplayStore,observeCutover} from '../lib/profileCutover';
import {STORAGE_KEY} from '../lib/progression';
import {EntryBlocked} from './ProfileEntryRoot';
import InitialProtectionPanel from './InitialProtectionPanel';

/** Main entry may OPEN an already verified active V3 wallet, never stage,
 * activate, initialize, delete, rebind or silently fall back. */
export default function ActiveCutoverEntry({retirement}:{retirement:string}){
  const context=useMemo(()=>{
    try{
      const browser=browserCutoverPort(),service=navigator.serviceWorker;
      if(!service)return null;
      const store=createPackedProfileStore(indexedDB,CUTOVER_NAMESPACE);
      const port={...browser,readMarker:()=>service.controller?null:browser.readMarker()};
      return {store,port,service,gameplay:cutoverGameplayStore(store,port,retirement)};
    }catch{return null}
  },[retirement]);
  const [migration,setMigration]=useState(false);
  const [state,setState]=useState<{status:'checking'|'active'|'blocked';reason:string}>({status:'checking',reason:''});
  useEffect(()=>{
    if(migration)return;
    if(!context){setState({status:'blocked',reason:'storage'});return}
    const {store,port,service}=context;
    let mounted=true,blocked=false,task:AbortController|null=null;
    function stop(reason:string){
      blocked=true;task?.abort();
      if(mounted)setState({status:'blocked',reason});
    }
    async function inspect(){
      if(blocked)return;
      task?.abort();const controller=new AbortController();task=controller;
      const result=await observeCutover(store,port,controller.signal);
      if(!mounted||blocked||task!==controller||controller.signal.aborted)return;
      if(result.status==='active'&&result.retirement===retirement)setState({status:'active',reason:''});
      else stop(result.status==='blocked'?result.reason:result.status==='staged'?'activation-incomplete':'missing-target');
    }
    const workerChanged=()=>stop('worker-changed');
    const changed=(event:StorageEvent)=>{
      if(event.key===null||event.key===STORAGE_KEY||event.key.startsWith(STORAGE_KEY+':'))stop('legacy-changed');
    };
    const visible=()=>{if(!document.hidden)void inspect()};
    service.addEventListener('controllerchange',workerChanged);
    window.addEventListener('storage',changed);window.addEventListener('focus',visible);
    window.addEventListener('pageshow',visible);document.addEventListener('visibilitychange',visible);
    void inspect();
    return()=>{mounted=false;task?.abort();service.removeEventListener('controllerchange',workerChanged);
      window.removeEventListener('storage',changed);window.removeEventListener('focus',visible);
      window.removeEventListener('pageshow',visible);document.removeEventListener('visibilitychange',visible)};
  },[context,retirement,migration]);
  if(migration)return <main className="storage-recovery" data-entry-route="blocked" data-entry-reason="initial-protection" data-storage-status="unavailable">
    <section className="storage-panel"><InitialProtectionPanel marker={retirement}/></section>
  </main>;
  if(state.status==='blocked')return <EntryBlocked reason={state.reason}/>;
  if(!context||state.status==='checking')return <main role="status" data-entry-route="checking">Проверяем транзакционный кошелёк…</main>;
  return <div data-entry-route="v3"><TransactionalAppCandidate store={context.gameplay} cutover beginProtection={()=>setMigration(true)}/></div>;
}
