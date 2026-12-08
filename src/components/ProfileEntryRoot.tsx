import {lazy,Suspense,useEffect,useRef,useState,type ReactNode} from 'react';
import {browserEntryProbe,retirementIntent,selectProfileEntry,type EntryDecision} from '../lib/profileEntryGate';
import {PROFILE_REPLACEMENT_MARKER_KEY} from '../lib/progression';
import {legacyRevisionRecoveryRequested} from '../lib/legacyRevisionRecoveryNavigation';
const ActiveCutoverEntry=lazy(()=>import('./ActiveCutoverEntry'));
const CutoverRecoveryPanel=lazy(()=>import('./CutoverRecoveryPanel'));
const RecoveredProfileEntry=lazy(()=>import('./RecoveredProfileEntry'));
const LegacyRevisionRecovery=lazy(()=>import('./LegacyRevisionRecovery'));

export function EntryBlocked({reason,onRetry,retrying=false}:{reason:string;onRetry?:()=>void;retrying?:boolean}){
  return <main className="storage-recovery" data-storage-status="unavailable" data-entry-route="blocked" data-entry-reason={reason}><section className="storage-panel" aria-busy={retrying}>
    <h1>Хранилище требует проверки</h1>
    <p role="alert">Игра не открыта, чтобы не потерять прогресс. Не очищай данные браузера и не создавай новый профиль.</p>
    <p>Код проверки: {reason}</p>
    {reason==='missing-target'&&<Suspense fallback={<p role="status">Загружаем проверку копии…</p>}><CutoverRecoveryPanel/></Suspense>}
    {onRetry?<button type="button" data-action="retry-save" disabled={retrying} onClick={onRetry}>{retrying?'Проверяем…':'Проверить ещё раз'}</button>:
      <button type="button" onClick={()=>location.reload()}>Проверить при повторном открытии</button>}
  </section></main>;
}
export default function ProfileEntryRoot({legacy}:{legacy:ReactNode}){
  const [route,setRoute]=useState<EntryDecision|null>(null),[retrying,setRetrying]=useState(false);
  const retry=useRef<()=>void>(()=>{});
  const observed=useRef<EntryDecision|null>(null),task=useRef<AbortController|null>(null);
  // One boot may not silently change its selected authority. In particular,
  // losing the retirement marker must never remount legacy gameplay.
  const sticky=useRef(false);
  useEffect(()=>{
    let mounted=true;
    const publish=(next:EntryDecision)=>{
      observed.current=next;setRoute(next);setRetrying(false);
    };
    async function inspect(){
      if(sticky.current)return;
      task.current?.abort();const controller=new AbortController();task.current=controller;
      let next:EntryDecision;
      try{next=await selectProfileEntry(browserEntryProbe(),controller.signal)}
      catch{next={route:'blocked',reason:'storage',retryable:true}}
      if(!mounted||task.current!==controller||controller.signal.aborted||sticky.current)return;
      task.current=null;
      if(observed.current?.route==='legacy'&&next.route!=='legacy'||
         observed.current?.route==='candidate'&&(next.route!=='candidate'||next.retirement!==observed.current.retirement)){
        sticky.current=true;publish({route:'blocked',reason:'reopen-required'});return;
      }
      if(next.route==='blocked')sticky.current=true;
      publish(next);
    }
    retry.current=()=>{
      if(observed.current?.route!=='blocked'||!observed.current.retryable||!sticky.current)return;
      sticky.current=false;setRetrying(true);void inspect();
    };
    const markerChanged=(event:StorageEvent)=>{
      if(event.key===PROFILE_REPLACEMENT_MARKER_KEY||event.key===null){
        if(observed.current?.route==='candidate'||retirementIntent(event.oldValue)||retirementIntent(event.newValue)){
          sticky.current=true;task.current?.abort();publish({route:'blocked',reason:'reopen-required'});
        }else void inspect();
      }
    };
    const visible=()=>{if(!document.hidden)void inspect()};
    window.addEventListener('storage',markerChanged);
    window.addEventListener('focus',visible);window.addEventListener('pageshow',visible);
    document.addEventListener('visibilitychange',visible);
    void inspect();
    return()=>{mounted=false;task.current?.abort();task.current=null;retry.current=()=>{};
      window.removeEventListener('storage',markerChanged);
      window.removeEventListener('focus',visible);window.removeEventListener('pageshow',visible);
      document.removeEventListener('visibilitychange',visible)};
  },[]);
  if(route===null)return <main role="status" data-entry-route="checking">Проверяем хранилище…</main>;
  if(route.route==='blocked'){
    const fallback=<EntryBlocked reason={route.reason} retrying={retrying} onRetry={route.retryable?()=>retry.current():undefined}/>;
    return route.reason==='recovery-anchor'?<Suspense fallback={fallback}><RecoveredProfileEntry fallback={fallback}/></Suspense>:fallback;
  }
  if(route.route==='legacy')return legacyRevisionRecoveryRequested()
    ? <Suspense fallback={<main role="status" data-entry-route="checking">Проверяем сохранение…</main>}><LegacyRevisionRecovery/></Suspense>
    : <>{legacy}</>;
  return <Suspense fallback={<main role="status" data-entry-route="checking">Проверяем транзакционный кошелёк…</main>}>
    <ActiveCutoverEntry retirement={route.retirement}/>
  </Suspense>;
}
