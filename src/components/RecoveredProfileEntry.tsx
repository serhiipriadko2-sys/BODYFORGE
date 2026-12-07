import {useEffect,useState,type ReactNode} from 'react';
import {browserEntryProbe} from '../lib/profileEntryGate';
import {selectRecoveredEntry} from '../lib/profileRecoveredEntry';
import {createProtectedCutoverStore} from '../lib/profilePartitionStore';
import {profileGameplayPort,inspectPendingRecovery,inspectInitialProtectionEntry,type ProtectedCutoverStore} from '../lib/profileRecoveryAnchorStore';
import type {ExperimentalProfileStore} from '../lib/profileTransactionStore';
import type {RecoveryBinding} from '../lib/profileCutoverRecovery';
import {PROFILE_REPLACEMENT_MARKER_KEY,STORAGE_KEY} from '../lib/progression';
import {TransactionalAppCandidate} from './TransactionalAppCandidate';
import FinalizedRecoveryPanel from './FinalizedRecoveryPanel';
import PendingRecoveryPanel from './PendingRecoveryPanel';
import InitialProtectionPanel from './InitialProtectionPanel';

type Context={binding:RecoveryBinding;ordinary:boolean;store:ExperimentalProfileStore;sealRecovery:ProtectedCutoverStore['sealRecovery']};
type State={status:'checking'|'blocked'}|{status:'initial';marker:string}|{status:'pending';marker:string}|{status:'finalized';binding:RecoveryBinding}|{status:'active';context:Context};
/** Does not bypass the historical route. The tagged V2 lineage receives
 * its own guarded entry; the preflight alone cannot grant gameplay. */
export default function RecoveredProfileEntry({fallback}:{fallback:ReactNode}){
  const [state,setState]=useState<State>({status:'checking'});
  useEffect(()=>{
    let mounted=true,stopped=false,task:AbortController|null=null,context:Context|null=null;
    const stop=()=>{stopped=true;task?.abort();if(mounted)setState({status:'blocked'})};
    async function boot(){
      const a=new AbortController();task=a;
      const probe=browserEntryProbe();
      if(!probe.eligible){stop();return}
      const pending=await inspectPendingRecovery(indexedDB,undefined,a.signal);
      if(!mounted||stopped||a.signal.aborted)return;
      if(pending.status==='select-file'){setState({status:'pending',marker:pending.marker});return}
      const initial=await inspectInitialProtectionEntry(indexedDB,a.signal);
      if(!mounted||stopped||a.signal.aborted)return;
      if(initial.status==='select-file'){setState({status:'initial',marker:initial.binding.retirement});return}
      const ordinary=initial.status==='active';
      const binding=initial.status==='active'?initial.binding:await selectRecoveredEntry(probe,a.signal);
      if(!mounted||stopped||a.signal.aborted)return;
      if(!binding){stop();return}
      const protectedStore=createProtectedCutoverStore(indexedDB,binding,true),gameplay=profileGameplayPort(protectedStore);
      const result=await gameplay.read(a.signal);
      if(!mounted||stopped||a.signal.aborted)return;
      if(result.status!=='ready'){if(ordinary)stop();else setState({status:'finalized',binding});return}
      // The shared component accepts the historical store interface. Never
      // expose seed/migration capability on this protected surface.
      const unavailable=async()=>({status:'unavailable' as const,reason:'invalid-operation' as const});
      const store:ExperimentalProfileStore=Object.freeze({...gameplay,initialize:unavailable,initializeMigration:unavailable});
      context={binding,ordinary,store,sealRecovery:protectedStore.sealRecovery};setState({status:'active',context});
    }
    const inspect=async()=>{
      if(!context||stopped||document.hidden)return;
      const prior=context;task?.abort();const a=new AbortController();task=a;
      try{
        const initial=prior.ordinary?await inspectInitialProtectionEntry(indexedDB,a.signal):null;
        const binding=prior.ordinary?(initial?.status==='active'?initial.binding:null):await selectRecoveredEntry(browserEntryProbe(),a.signal);
        const result=binding?.retirement===prior.binding.retirement?await prior.store.read(a.signal):null;
        if(!mounted||stopped||task!==a||a.signal.aborted)return;
        if(result?.status!=='ready')stop();
      }catch{if(mounted&&task===a&&!a.signal.aborted)stop()}
    };
    const changed=(event:StorageEvent)=>{
      if(event.key===null||event.key===PROFILE_REPLACEMENT_MARKER_KEY||event.key===STORAGE_KEY||
        event.key.startsWith(STORAGE_KEY+':'))stop();
    };
    navigator.serviceWorker?.addEventListener('controllerchange',stop);
    window.addEventListener('storage',changed);window.addEventListener('focus',inspect);
    window.addEventListener('pageshow',inspect);document.addEventListener('visibilitychange',inspect);
    void boot().catch(()=>{if(mounted)stop()});
    return()=>{mounted=false;task?.abort();navigator.serviceWorker?.removeEventListener('controllerchange',stop);
      window.removeEventListener('storage',changed);window.removeEventListener('focus',inspect);
      window.removeEventListener('pageshow',inspect);document.removeEventListener('visibilitychange',inspect)};
  },[]);
  if(state.status==='checking')return <main role="status" data-entry-route="checking">Проверяем восстановленный кошелёк…</main>;
  if(state.status==='blocked')return <>{fallback}</>;
  if(state.status==='initial')return <main className="storage-recovery" data-entry-route="blocked" data-entry-reason="initial-protection" data-storage-status="unavailable">
    <section className="storage-panel"><InitialProtectionPanel marker={state.marker}/></section>
  </main>;
  if(state.status==='pending')return <main className="storage-recovery" data-entry-route="blocked" data-entry-reason="recovery-anchor" data-storage-status="unavailable">
    <section className="storage-panel"><h1>Требуется восстановление профиля</h1>
      <p role="alert">Игровой режим закрыт. Не очищай данные браузера и не создавай новый профиль.</p>
      <PendingRecoveryPanel marker={state.marker}/>
      <button type="button" onClick={()=>location.reload()}>Проверить при повторном открытии</button>
    </section>
  </main>;
  if(state.status==='finalized')return <main className="storage-recovery" data-entry-route="blocked" data-entry-reason="recovery-anchor" data-storage-status="unavailable">
    <section className="storage-panel"><h1>Восстановление требует проверки</h1>
      <p role="alert">Игровой режим закрыт, пока не подтверждены сохранения. Не очищай данные браузера.</p>
      <FinalizedRecoveryPanel binding={state.binding}/>
      <button type="button" onClick={()=>location.reload()}>Проверить при повторном открытии</button>
    </section>
  </main>;
  if(state.status==='active')return <div data-entry-route="v3-protected"><TransactionalAppCandidate store={state.context.store} sealRecovery={state.context.sealRecovery} cutover/></div>;
  return <>{fallback}</>;
}
