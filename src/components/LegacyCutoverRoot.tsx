import {useEffect,useMemo,useRef,useState} from 'react';
import {TransactionalAppCandidate} from './TransactionalAppCandidate';
import CutoverRecoveryPanel from './CutoverRecoveryPanel';
import {activateCutover,observeCutover,stageCutover,cutoverGameplayStore,type CutoverObservation,type CutoverPort} from '../lib/profileCutover';
import {STORAGE_KEY} from '../lib/progression';
import type {PackedProfileStore} from '../lib/profilePackedAdapter';
import {applyAppearance,loadAppearance} from '../lib/appearance';
import './transactionalPilot.css';

export function LegacyCutoverRoot({store,port}:{store:PackedProfileStore;port:CutoverPort}){
  const [observation,setObservation]=useState<CutoverObservation|null>(null);
  const [busy,setBusy]=useState(false),[message,setMessage]=useState('');
  const [confirm,setConfirm]=useState(false);
  const mounted=useRef(false),flight=useRef(false),read=useRef<AbortController|null>(null);
  const active=observation?.status==='active'?observation.retirement:null;
  const gameplay=useMemo(()=>active===null?null:cutoverGameplayStore(store,port,active),[store,port,active]);
  async function observe(){
    if(flight.current)return;
    read.current?.abort();const task=new AbortController();read.current=task;setBusy(true);setConfirm(false);
    try{
      const result=await observeCutover(store,port,task.signal);
      if(mounted.current&&read.current===task&&!task.signal.aborted){
        if(result.status==='active')applyAppearance(loadAppearance().settings);
        setObservation(result);
      }
    }catch{if(mounted.current&&read.current===task)setObservation({status:'blocked',reason:'observation'})}
    finally{if(mounted.current&&read.current===task){read.current=null;setBusy(false)}}
  }
  useEffect(()=>{
    mounted.current=true;void observe();
    const changed=(event:StorageEvent)=>{
      if(event.key===null||event.key===STORAGE_KEY||event.key.startsWith(STORAGE_KEY+':'))void observe()
    };
    const visible=()=>{if(!document.hidden)void observe()};
    window.addEventListener('storage',changed);window.addEventListener('pageshow',visible);
    window.addEventListener('focus',visible);document.addEventListener('visibilitychange',visible);
    return()=>{mounted.current=false;read.current?.abort();read.current=null;
      window.removeEventListener('storage',changed);window.removeEventListener('pageshow',visible);
      window.removeEventListener('focus',visible);document.removeEventListener('visibilitychange',visible)};
  // Fixed candidate origin/store for this compiled root.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[]);
  async function execute(kind:'stage'|'activate'){
    if(flight.current||busy||!confirm||
      (kind==='stage'?observation?.status!=='prepare':observation?.status!=='staged'))return;
    flight.current=true;setBusy(true);setConfirm(false);
    setMessage(kind==='stage'?'Сохраняем точный снимок…':'Проверяем снимок и закрываем старый маршрут…');
    try{
      const result=kind==='stage'?await stageCutover(store,port,'stage'):
        await activateCutover(store,port,(observation as Extract<CutoverObservation,{status:'staged'}>).revision,'activate');
      if(!mounted.current)return;
      setMessage(result.status==='verified'?'Запись подтверждена повторным чтением.':'Операция не подтверждена. Исходники не удалены. Код: '+result.reason);
    }catch{if(mounted.current)setMessage('Операция не подтверждена. Автоматического повтора нет.')}
    finally{flight.current=false;if(mounted.current){setBusy(false);void observe()}}
  }
  const state=observation?.status??'checking';
  return <div data-cutover-state={state} className="bf-pilot-root">
    <aside className="bf-pilot-banner"><strong>BODYFORGE · ПРОВЕРКА ПЕРЕКЛЮЧЕНИЯ V3</strong>
      <span>Локальная экспериментальная сборка. Старые данные не удаляются. Не используй реальные сохранения.</span></aside>
    {gameplay?<TransactionalAppCandidate store={gameplay} cutover/>:<main className="bf-pilot-start">
      <section className="progress-backup-card">
        <h1>Проверка переключения хранилища</h1>
        <p role="status" aria-live="polite">{busy?'Проверяем хранилище…':message}</p>
        {state==='prepare'&&<><p>Сначала подготовь точную копию существующего профиля. Старый кошелёк пока не меняется.</p>
          {!confirm?<button type="button" data-action="request-stage" disabled={busy} onClick={()=>setConfirm(true)}>Подготовить копию</button>:
          <button type="button" data-action="confirm-stage" disabled={busy} onClick={()=>{void execute('stage')}}>Подтверждаю подготовку копии</button>}</>}
        {observation?.status==='staged'&&<><p>Копия сохранена, но игра в ней пока закрыта.</p>
          {observation.interrupted&&<p data-cutover-interrupted>Старый маршрут уже закрыт. Продолжение возможно только после проверки неизменности данных.</p>}
          <p>Перед подтверждением закрой все другие старые вкладки и не запускай их снова. Старые клиенты не могут быть принудительно остановлены этим браузером.</p>
          {!confirm?<button type="button" data-action="request-activate" disabled={busy} onClick={()=>setConfirm(true)}>Проверить намерение переключения</button>:
          <button type="button" data-action="confirm-activate" disabled={busy} onClick={()=>{void execute('activate')}}>Подтверждаю закрытие старого маршрута</button>}</>}
        {confirm&&<button type="button" data-action="cancel-cutover" onClick={()=>setConfirm(false)}>Отмена</button>}
        {observation?.status==='blocked'&&<p role="alert" data-cutover-reason={observation.reason}>Переключение заблокировано: {observation.reason}. Не удаляй данные. Автоматического возврата к старому кошельку нет.</p>}
        {observation?.status==='blocked'&&observation.reason==='missing-target'&&<CutoverRecoveryPanel/>}
        {observation&&<button type="button" data-action="recheck-cutover" disabled={busy} onClick={()=>{void observe()}}>Проверить состояние</button>}
      </section>
    </main>}
  </div>;
}
