import {useLayoutEffect,useRef,useState} from 'react';
import {MAX_CUTOVER_RECOVERY_BYTES} from '../lib/profileCutoverRecovery';
import {inspectPendingRecovery,advancePendingRecovery,type PendingRecoveryPreview,type PendingRecoveryPhase} from '../lib/profileRecoveryAnchorStore';
import {PROFILE_REPLACEMENT_MARKER_KEY,STORAGE_KEY} from '../lib/progression';

const labels:Record<PendingRecoveryPhase,string>={
  stage:'Создать восстановленное хранилище',
  resume:'Продолжить прерванное восстановление',
  prepare:'Подготовить привязку нового поколения',
  finalize:'Завершить подготовку профиля',
};
const descriptions:Record<PendingRecoveryPhase,string>={
  stage:'Будет создано только отсутствующее хранилище по закреплённой копии. Старые данные не заменяются.',
  resume:'Будет использована та же сохранённая заявка на восстановление. Новая заявка не создаётся.',
  prepare:'Проверенные записи будут привязаны к новому поколению. Игровые данные не меняются.',
  finalize:'Будет подтверждена новая привязка. Для входа в игру затем потребуется отдельная проверка и активация.',
};

/** No automatic mutation on mount, file selection, download or retry.
 * Each confirmed step consumes a fresh in-memory preview. */
export default function PendingRecoveryPanel({marker}:{marker:string}){
  const [preview,setPreview]=useState<PendingRecoveryPreview|null>(null),[confirmed,setConfirmed]=useState(false);
  const [phase,setPhase]=useState('idle'),[message,setMessage]=useState(''),[busy,setBusy]=useState(false);
  const task=useRef<AbortController|null>(null),mounted=useRef(false),raw=useRef<string|null>(null),invalidated=useRef(false);
  const live=()=>{try{return !invalidated.current&&localStorage.getItem(PROFILE_REPLACEMENT_MARKER_KEY)===marker&&
    !!navigator.serviceWorker&&!navigator.serviceWorker.controller}catch{return false}};
  useLayoutEffect(()=>{
    mounted.current=true;invalidated.current=false;
    const invalidate=()=>{
      invalidated.current=true;task.current?.abort();task.current=null;raw.current=null;
      setPreview(null);setConfirmed(false);setBusy(false);setPhase('blocked');
      setMessage('Состояние хранилища изменилось. Открой страницу заново. Если запись уже началась, её результат нужно проверить.');
    };
    const storage=(event:StorageEvent)=>{
      if(event.key===null||event.key===PROFILE_REPLACEMENT_MARKER_KEY||event.key===STORAGE_KEY||
        event.key.startsWith(STORAGE_KEY+':'))invalidate();
    };
    window.addEventListener('storage',storage);window.addEventListener('pagehide',invalidate);
    navigator.serviceWorker?.addEventListener('controllerchange',invalidate);
    return()=>{mounted.current=false;task.current?.abort();task.current=null;raw.current=null;
      window.removeEventListener('storage',storage);window.removeEventListener('pagehide',invalidate);
      navigator.serviceWorker?.removeEventListener('controllerchange',invalidate)};
  },[marker]);
  const current=(a:AbortController)=>mounted.current&&task.current===a&&!a.signal.aborted;
  function start(){
    if(task.current||!mounted.current)return null;
    if(!live()){setPhase('blocked');setMessage('Привязка изменилась. Открой страницу заново.');return null}
    const a=new AbortController();task.current=a;setBusy(true);setPreview(null);setConfirmed(false);return a;
  }
  function finish(a:AbortController){if(current(a)){task.current=null;setBusy(false)}}
  function reject(reason:string,uncertain=false){
    raw.current=null;setPreview(null);setConfirmed(false);setPhase('blocked');
    setMessage('Проверка не пройдена: '+reason+'. '+(uncertain?'Результат операции не подтверждён. Открой страницу заново; ничего не удаляй.':'Запись не выполнялась. Выбери точную закреплённую копию.'));
    if(uncertain)invalidated.current=true;
  }
  async function inspect(json:string,a:AbortController){
    const checked=await inspectPendingRecovery(indexedDB,json,a.signal);
    if(!current(a))return;
    if(!live()||checked.status!=='ready'||checked.marker!==marker)
      return reject(checked.status==='blocked'?checked.reason:'binding-changed');
    raw.current=json;setPreview(checked);setPhase('ready');setMessage('Файл и состояние хранилища проверены. Выбери подтверждение, чтобы выполнить один следующий шаг.');
  }
  async function select(file:File){
    const a=start();if(!a)return;
    raw.current=null;setPhase('checking');setMessage('Проверяем закреплённый файл…');
    try{
      if(file.size>MAX_CUTOVER_RECOVERY_BYTES)return reject('capacity');
      const json=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(await file.arrayBuffer());
      if(current(a))await inspect(json,a);
    }catch{if(current(a))reject('file')}
    finally{finish(a)}
  }
  async function advance(){
    if(!preview||!confirmed||raw.current===null)return;
    const selected=preview,json=raw.current,a=start();if(!a)return;
    setPhase('writing');setMessage('Выполняем подтверждённый шаг и проверяем запись…');
    try{
      const result=await advancePendingRecovery(indexedDB,selected,selected.phase,a.signal);
      if(!current(a))return;
      if(result.status==='blocked')return reject(result.reason,true);
      if(result.status==='finalized'||result.status==='already-finalized'){
        raw.current=null;setPhase('finalized');setMessage('Подготовка подтверждена. Открой игру заново и проверь новую контрольную копию перед активацией.');return;
      }
      if(!live())return reject('binding-changed',true);
      setPhase('checking');await inspect(json,a);
    }catch{if(current(a))reject('storage',true)}
    finally{finish(a)}
  }
  return <section aria-label="Подготовка восстановления профиля" data-pending-recovery-state={phase}
    data-recovery-next-step={preview?.phase} aria-busy={busy}>
    <h2>Подготовка восстановления</h2>
    <p>Используй ранее закреплённую контрольную копию. Сохрани её вне браузера. Каждый шаг требует отдельного подтверждения.</p>
    {phase!=='finalized'&&<>
      <label htmlFor="pending-recovery-original">Закреплённая исходная копия</label>
      <input id="pending-recovery-original" type="file" accept=".json,application/json" disabled={busy||invalidated.current}
        onChange={event=>{const f=event.currentTarget.files?.[0];event.currentTarget.value='';if(f)void select(f)}}/>
      {preview&&<>
        <p>Монеты: {preview.summary.coins.toLocaleString('ru-RU')} · XP: {preview.summary.xp.toLocaleString('ru-RU')} · Тренировки: {preview.summary.workouts.toLocaleString('ru-RU')}</p>
        <p>{descriptions[preview.phase]}</p>
        <label><input type="checkbox" checked={confirmed} disabled={busy} onChange={event=>setConfirmed(event.currentTarget.checked)}/> Подтверждаю этот шаг восстановления.</label>
        <button type="button" data-action="advance-pending-recovery" disabled={busy||!confirmed} onClick={()=>{void advance()}}>{labels[preview.phase]}</button>
      </>}
    </>}
    <p role="status" aria-live="polite" aria-atomic="true">{message}</p>
    {phase==='finalized'&&<button type="button" data-action="reopen-finalized-recovery" onClick={()=>location.reload()}>Перейти к проверке новой копии</button>}
  </section>;
}
