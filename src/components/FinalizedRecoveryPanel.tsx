import {useLayoutEffect,useRef,useState} from 'react';
import {MAX_CUTOVER_RECOVERY_BYTES,CUTOVER_RECOVERY_FORMAT,type RecoveryBinding} from '../lib/profileCutoverRecovery';
import {prepareFinalizedRecoveryCheckpoint,inspectFinalizedRecoveryAdmission,activateFinalizedRecovery,
  type FinalizedRecoveryCheckpoint} from '../lib/profileRecoveryAnchorStore';
import {PROFILE_REPLACEMENT_MARKER_KEY} from '../lib/progression';
import {requestLocalBackupDownload} from '../lib/progressBackup';

type Prepared=Extract<FinalizedRecoveryCheckpoint,{status:'ready'}>;
type Pending={original:string;prepared:Prepared};
async function readFile(file:File){
  if(file.size>MAX_CUTOVER_RECOVERY_BYTES)throw Error('capacity');
  return new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(await file.arrayBuffer());
}
/** A selected original file and an exact re-opened current checkpoint are
 * prerequisites. Only the explicit activation button may write the anchor. */
export default function FinalizedRecoveryPanel({binding}:{binding:RecoveryBinding}){
  const [pending,setPending]=useState<Pending|null>(null),[checked,setChecked]=useState(false);
  const [confirmed,setConfirmed]=useState(false),[busy,setBusy]=useState(false);
  const [phase,setPhase]=useState('idle'),[message,setMessage]=useState('');
  const task=useRef<AbortController|null>(null),mounted=useRef(false);
  const live=()=>{try{return location.origin===binding.origin&&localStorage.getItem(PROFILE_REPLACEMENT_MARKER_KEY)===binding.retirement&&!navigator.serviceWorker.controller}catch{return false}};
  useLayoutEffect(()=>{
    mounted.current=true;
    const invalidate=()=>{
      task.current?.abort();task.current=null;setPending(null);setChecked(false);setConfirmed(false);setBusy(false);
      setPhase('blocked');setMessage('Проверка прервана. Если активация уже началась, её результат нужно проверить при новом открытии.');
    };
    const storage=(event:StorageEvent)=>{if(event.key===null||event.key===PROFILE_REPLACEMENT_MARKER_KEY)invalidate()};
    window.addEventListener('storage',storage);window.addEventListener('pagehide',invalidate);
    navigator.serviceWorker?.addEventListener('controllerchange',invalidate);
    return()=>{mounted.current=false;task.current?.abort();task.current=null;
      window.removeEventListener('storage',storage);window.removeEventListener('pagehide',invalidate);
      navigator.serviceWorker?.removeEventListener('controllerchange',invalidate)};
  },[binding.origin,binding.retirement]);
  const current=(a:AbortController)=>mounted.current&&task.current===a&&!a.signal.aborted;
  function start(){
    if(task.current||!mounted.current)return null;
    if(!live()){setPhase('blocked');setMessage('Привязка изменилась. Открой страницу заново.');return null}
    const a=new AbortController();task.current=a;setBusy(true);return a;
  }
  function finish(a:AbortController){if(current(a)){task.current=null;setBusy(false)}}
  function reject(reason:string,uncertain=false){
    setChecked(false);setConfirmed(false);setPhase('blocked');
    setMessage('Проверка не пройдена: '+reason+'. '+(uncertain?'Результат активации не подтверждён. Открой страницу заново для проверки.':'Ничего не записано.'));
  }
  async function prepare(file:File){
    const a=start();if(!a)return;
    setPending(null);setChecked(false);setConfirmed(false);setPhase('checking');setMessage('Сравниваем исходную копию с восстановленным кошельком…');
    try{
      const original=await readFile(file);if(!current(a))return;
      const prepared=await prepareFinalizedRecoveryCheckpoint(indexedDB,original,binding,a.signal);
      if(!current(a))return;
      if(!live())return reject('binding-changed');
      if(prepared.status!=='ready')return reject(prepared.reason);
      setPending({original,prepared});setPhase('prepared');
      setMessage('Копия нового поколения подготовлена. Скачай её, сохрани вне браузера и выбери этот же файл для проверки.');
    }catch{if(current(a))reject('file')}
    finally{finish(a)}
  }
  function download(){
    if(task.current||!pending||!live())return;
    try{
      requestLocalBackupDownload(new Blob([pending.prepared.file.json],{type:'application/json;charset=utf-8'}),
        CUTOVER_RECOVERY_FORMAT+'-recovered-'+pending.prepared.file.summary.exportedAt.replace(/[:.]/g,'-')+'.json');
      setMessage('Запрос скачивания передан браузеру. Проверь файл в загрузках и открой его ниже.');
    }catch{reject('download')}
  }
  async function verify(file:File){
    if(!pending)return;
    const a=start();if(!a)return;
    const selection=pending;setChecked(false);setConfirmed(false);setPhase('checking');setMessage('Проверяем повторно открытый файл и живое хранилище…');
    try{
      const raw=await readFile(file);if(!current(a))return;
      if(raw!==selection.prepared.file.json)return reject('different-file');
      const evidence=await inspectFinalizedRecoveryAdmission(indexedDB,selection.original,raw,binding,a.signal);
      if(!current(a))return;
      if(!live()||evidence.status!=='matched'||evidence.finalizedRaw!==selection.prepared.finalizedRaw||
        evidence.checkpointSha256!==selection.prepared.file.summary.sha256)return reject('admission');
      setChecked(true);setPhase('verified');
      setMessage('Обе копии и восстановленные записи совпадают. Активация ещё не выполнена.');
    }catch{if(current(a))reject('file')}
    finally{finish(a)}
  }
  async function activate(){
    if(!pending||!checked||!confirmed)return;
    const a=start();if(!a)return;
    const selection=pending;setChecked(false);setConfirmed(false);setPhase('activating');
    setMessage('Записываем и повторно проверяем разрешение на игровой режим…');
    try{
      const result=await activateFinalizedRecovery(indexedDB,selection.original,selection.prepared.file.json,
        selection.prepared.finalizedRaw,binding,'activate',a.signal);
      if(!current(a))return;
      if(!live()||result.status==='blocked'||result.checkpointSha256!==selection.prepared.file.summary.sha256)
        return reject(result.status==='blocked'?result.reason:'readback',true);
      setPending(null);setPhase('activated');
      setMessage('Активация подтверждена повторным чтением. Открой игру заново для проверки допуска.');
    }catch{if(current(a))reject('storage',true)}
    finally{finish(a)}
  }
  return <section aria-label="Активация восстановленного профиля" data-finalized-recovery-state={phase} aria-busy={busy}>
    <h2>Проверка восстановленного профиля</h2>
    <p>Для завершения восстановления нужна исходная контрольная копия, использованная при восстановлении. Файл проверяется локально.</p>
    {phase!=='activated'&&<>
      <label htmlFor="finalized-original">Исходная копия восстановления</label>
      <input id="finalized-original" type="file" accept=".json,application/json" disabled={busy}
        onChange={event=>{const f=event.currentTarget.files?.[0];event.currentTarget.value='';if(f)void prepare(f)}}/>
      {pending&&<><p>Монеты: {pending.prepared.file.summary.coins.toLocaleString('ru-RU')} · XP: {pending.prepared.file.summary.xp.toLocaleString('ru-RU')} · Тренировки: {pending.prepared.file.summary.workouts.toLocaleString('ru-RU')}</p>
        <p>Размер новой копии: {pending.prepared.file.byteLength.toLocaleString('ru-RU')} байт.</p>
        <button type="button" disabled={busy} data-action="download-finalized-checkpoint" onClick={download}>Скачать новую контрольную копию</button>
        <label htmlFor="finalized-current">Повторно открыть скачанную копию</label>
        <input id="finalized-current" type="file" accept=".json,application/json" disabled={busy}
          onChange={event=>{const f=event.currentTarget.files?.[0];event.currentTarget.value='';if(f)void verify(f)}}/>
        {checked&&<><label><input type="checkbox" checked={confirmed} disabled={busy}
          onChange={event=>setConfirmed(event.currentTarget.checked)}/> Сохранил обе копии и подтверждаю активацию восстановленного профиля.</label>
          <button type="button" data-action="activate-finalized-recovery" disabled={busy||!confirmed} onClick={()=>{void activate()}}>Активировать профиль</button></>}
      </>}
    </>}
    {phase==='activated'&&<button type="button" data-action="reopen-recovered-profile" onClick={()=>location.reload()}>Открыть игру заново</button>}
    <p role="status" aria-live="polite" aria-atomic="true">{message}</p>
  </section>;
}
