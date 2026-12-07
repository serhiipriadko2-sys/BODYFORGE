import {useLayoutEffect,useRef,useState} from 'react';
import {MAX_CUTOVER_RECOVERY_BYTES,type RecoveryExport} from '../lib/profileCutoverRecovery';
import {inspectInitialProtection,advanceInitialProtection,exportInitialProtectionCopy,type InitialProtectionPreview} from '../lib/profileRecoveryAnchorStore';
import type {InitialProtectionPhase} from '../lib/profileInitialProtectionIntent';
import {PROFILE_REPLACEMENT_MARKER_KEY,STORAGE_KEY} from '../lib/progression';
import {requestLocalBackupDownload} from '../lib/progressBackup';

const labels:Record<InitialProtectionPhase,string>={
  begin:'Зафиксировать начало перехода',
  refresh:'Подтвердить обновлённую копию',
  fence:'Закрыть запись из старых версий',
  seal:'Закрепить первую контрольную точку',
};
const descriptions:Record<InitialProtectionPhase,string>={
  begin:'Будет записано намерение перехода. Игровые записи останутся неизменными. После этого старый режим будет закрыт.',
  refresh:'Профиль изменился до обновления базы. Будет подтверждена только более новая точная копия.',
  fence:'Версия хранилища будет обновлена. Все игровые записи должны сохраниться без изменений.',
  seal:'Будет закреплён точный файл нового защищённого хранилища. Для входа потребуется повторное открытие.',
};
export default function InitialProtectionPanel({marker}:{marker:string}){
  const [preview,setPreview]=useState<InitialProtectionPreview|null>(null),[confirmed,setConfirmed]=useState(false);
  const [copy,setCopy]=useState<Extract<RecoveryExport,{status:'ready'}>|null>(null);
  const [phase,setPhase]=useState('idle'),[message,setMessage]=useState(''),[busy,setBusy]=useState(false);
  const task=useRef<AbortController|null>(null),mounted=useRef(false),invalidated=useRef(false);
  const live=()=>{try{return !invalidated.current&&localStorage.getItem(PROFILE_REPLACEMENT_MARKER_KEY)===marker&&
    !!navigator.serviceWorker&&!navigator.serviceWorker.controller}catch{return false}};
  useLayoutEffect(()=>{
    mounted.current=true;invalidated.current=false;
    const invalidate=()=>{
      invalidated.current=true;task.current?.abort();task.current=null;
      setPreview(null);setCopy(null);setConfirmed(false);setBusy(false);setPhase('blocked');
      setMessage('Состояние изменилось. Открой страницу заново. Если запись началась, проверь её результат.');
    };
    const storage=(event:StorageEvent)=>{
      if(event.key===null||event.key===PROFILE_REPLACEMENT_MARKER_KEY||event.key===STORAGE_KEY||
        event.key.startsWith(STORAGE_KEY+':'))invalidate();
    };
    window.addEventListener('storage',storage);window.addEventListener('pagehide',invalidate);
    navigator.serviceWorker?.addEventListener('controllerchange',invalidate);
    return()=>{mounted.current=false;task.current?.abort();task.current=null;
      window.removeEventListener('storage',storage);window.removeEventListener('pagehide',invalidate);
      navigator.serviceWorker?.removeEventListener('controllerchange',invalidate)};
  },[marker]);
  const current=(a:AbortController)=>mounted.current&&task.current===a&&!a.signal.aborted;
  function start(){
    if(task.current||!mounted.current||invalidated.current)return null;
    if(!live()){setPhase('blocked');setMessage('Привязка изменилась. Открой страницу заново.');return null}
    const a=new AbortController();task.current=a;setBusy(true);setPreview(null);setConfirmed(false);setCopy(null);return a;
  }
  function finish(a:AbortController){if(current(a)){task.current=null;setBusy(false)}}
  function reject(reason:string,uncertain=false){
    setPreview(null);setCopy(null);setConfirmed(false);setPhase('blocked');
    if(uncertain)invalidated.current=true;
    setMessage(reason==='original-file-required'?'Нужна ранее подтверждённая точная копия, а не новый файл.':
      'Проверка не пройдена: '+reason+'. '+(uncertain?'Результат операции не подтверждён. Открой страницу заново; ничего не удаляй.':'Запись не выполнялась. Выбери точную копию.'));
  }
  async function prepare(){
    const a=start();if(!a)return;
    setPhase('checking');setMessage('Проверяем точные записи для локальной копии…');
    try{
      const result=await exportInitialProtectionCopy(indexedDB,a.signal);
      if(!current(a))return;
      if(!live()||result.status!=='ready')return reject(result.status==='blocked'?result.reason:'binding-changed');
      setCopy(result);setPhase('prepared');setMessage('Скачай копию, сохрани её вне браузера и выбери этот файл для проверки.');
    }catch{if(current(a))reject('storage')}
    finally{finish(a)}
  }
  function download(){
    if(!copy||busy||!live())return;
    try{
      requestLocalBackupDownload(new Blob([copy.json],{type:'application/json;charset=utf-8'}),
        'bodyforge-protection-'+copy.summary.exportedAt.replace(/[:.]/g,'-')+'.json');
      setMessage('Запрос скачивания передан браузеру. Проверь файл в загрузках.');
    }catch{reject('download')}
  }
  async function select(file:File){
    const a=start();if(!a)return;
    setPhase('checking');setMessage('Сравниваем выбранную копию с текущим профилем…');
    try{
      if(file.size>MAX_CUTOVER_RECOVERY_BYTES)return reject('capacity');
      const json=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(await file.arrayBuffer());
      if(!current(a))return;
      const checked=await inspectInitialProtection(indexedDB,json,a.signal);
      if(!current(a))return;
      if(!live()||checked.status!=='ready'||checked.binding.retirement!==marker)
        return reject(checked.status==='blocked'?checked.reason:'binding-changed');
      setPreview(checked);setPhase('ready');setMessage('Файл и состояние проверены. Подтверди только этот следующий шаг.');
    }catch{if(current(a))reject('file')}
    finally{finish(a)}
  }
  async function advance(){
    if(!preview||!confirmed)return;
    const selected=preview,a=start();if(!a)return;
    setPhase('writing');setMessage('Выполняем подтверждённый шаг и проверяем запись…');
    try{
      const result=await advanceInitialProtection(indexedDB,selected,selected.phase,a.signal);
      if(!current(a))return;
      if(result.status==='blocked'||!live()||result.revision!==selected.summary.revision||
        result.checkpointSha256!==selected.summary.sha256)return reject(result.status==='blocked'?result.reason:'readback',true);
      setPhase(result.status==='sealed'?'sealed':'completed');
      setMessage(result.status==='sealed'?'Первая контрольная точка закреплена. Открой игру заново.':
        'Шаг подтверждён. Открой страницу заново для следующей проверки. Не удаляй сохранённую копию.');
    }catch{if(current(a))reject('storage',true)}
    finally{finish(a)}
  }
  const done=phase==='completed'||phase==='sealed';
  return <section aria-label="Защита сохранений" data-initial-protection-state={phase}
    data-protection-next-step={preview?.phase} aria-busy={busy}>
    <h2>Защищённое хранилище</h2>
    <p>Переход выполняется по одному подтверждённому шагу. Сохрани точный файл отдельно от браузера. Игровой режим закрыт во время перехода.</p>
    {!done&&<>
      <button type="button" data-action="prepare-initial-protection" disabled={busy||invalidated.current}
        onClick={()=>{void prepare()}}>Подготовить копию до перехода</button>
      {copy&&<button type="button" data-action="download-initial-protection" disabled={busy} onClick={download}>Скачать копию</button>}
      <label htmlFor="initial-protection-file">Точная контрольная копия</label>
      <input id="initial-protection-file" type="file" accept=".json,application/json" disabled={busy||invalidated.current}
        onChange={event=>{const f=event.currentTarget.files?.[0];event.currentTarget.value='';if(f)void select(f)}}/>
      {preview&&<>
        <p>Монеты: {preview.summary.coins.toLocaleString('ru-RU')} · XP: {preview.summary.xp.toLocaleString('ru-RU')} · Тренировки: {preview.summary.workouts.toLocaleString('ru-RU')}</p>
        <p>{descriptions[preview.phase]}</p>
        <label><input type="checkbox" checked={confirmed} disabled={busy} onChange={event=>setConfirmed(event.currentTarget.checked)}/> Сохранил проверенный файл вне браузера и подтверждаю этот шаг.</label>
        <button type="button" data-action="advance-initial-protection" disabled={busy||!confirmed} onClick={()=>{void advance()}}>{labels[preview.phase]}</button>
      </>}
    </>}
    <p role="status" aria-live="polite" aria-atomic="true">{message}</p>
    <button type="button" data-action="reopen-initial-protection" disabled={busy} onClick={()=>location.reload()}>{phase==='sealed'?'Открыть защищённый профиль':'Проверить при повторном открытии'}</button>
  </section>;
}
