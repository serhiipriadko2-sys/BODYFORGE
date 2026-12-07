import {useLayoutEffect,useRef,useState} from 'react';
import {CUTOVER_RECOVERY_FORMAT,MAX_CUTOVER_RECOVERY_BYTES,exportCutoverRecovery,inspectCutoverRecovery,
  type RecoveryBinding,type RecoveryExport,type RecoverySummary} from '../lib/profileCutoverRecovery';
import {readLegacyRetirement} from '../lib/profileCutoverMetadata';
import {PROFILE_REPLACEMENT_MARKER_KEY} from '../lib/progression';
import {requestLocalBackupDownload} from '../lib/progressBackup';
import type {ExperimentalProfileStore} from '../lib/profileTransactionStore';
import type {ProtectedCutoverStore} from '../lib/profileRecoveryAnchorStore';

function browserBinding():RecoveryBinding|null{
  try{
    const url=new URL(location.href);
    if(!import.meta.env.PROD||!globalThis.isSecureContext||url.search||url.hash||
      !['/','/index.html','/cutover'].includes(url.pathname))return null;
    const retirement=localStorage.getItem(PROFILE_REPLACEMENT_MARKER_KEY);
    const marker=retirement&&readLegacyRetirement(retirement);
    return marker&&marker.origin===url.origin?{origin:url.origin,retirement:retirement!}:null;
  }catch{return null}
}
const sameBinding=(a:RecoveryBinding,b:RecoveryBinding|null)=>!!b&&a.origin===b.origin&&a.retirement===b.retirement;
type Ready=Extract<RecoveryExport,{status:'ready'}>;
interface Props {source?:ExperimentalProfileStore;revision?:string|null;disabled?:boolean;sealRecovery?:ProtectedCutoverStore['sealRecovery']}
export default function CutoverRecoveryPanel({source,revision,disabled=false,sealRecovery}:Props){
  const [copy,setCopy]=useState<{file:Ready;binding:RecoveryBinding}|null>(null);
  const [summary,setSummary]=useState<RecoverySummary|null>(null);
  const [sealCandidate,setSealCandidate]=useState<{json:string;binding:RecoveryBinding;summary:RecoverySummary}|null>(null);
  const [sealConfirmed,setSealConfirmed]=useState(false);
  const [busy,setBusy]=useState(false),[message,setMessage]=useState(''),[status,setStatus]=useState('idle');
  const task=useRef<AbortController|null>(null),mounted=useRef(false);
  useLayoutEffect(()=>{
    mounted.current=true;
    const invalidate=(event:StorageEvent)=>{
      if(event.key!==null&&event.key!==PROFILE_REPLACEMENT_MARKER_KEY)return;
      task.current?.abort();task.current=null;setCopy(null);setSummary(null);setSealCandidate(null);setSealConfirmed(false);setBusy(false);
      setStatus('blocked');setMessage('Привязка хранилища изменилась. Проверка сброшена. Ничего не записано.');
    };
    window.addEventListener('storage',invalidate);
    return()=>{mounted.current=false;task.current?.abort();task.current=null;window.removeEventListener('storage',invalidate)};
  },[]);
  useLayoutEffect(()=>{
    task.current?.abort();task.current=null;setCopy(null);setSummary(null);setSealCandidate(null);setSealConfirmed(false);setBusy(false);setStatus('idle');setMessage('');
    return()=>{task.current?.abort();task.current=null};
  },[source,revision,disabled,sealRecovery]);
  const current=(a:AbortController)=>mounted.current&&task.current===a&&!a.signal.aborted;
  function start(){
    if(disabled||task.current)return null;
    const binding=browserBinding();
    if(!binding){setCopy(null);setSummary(null);setStatus('blocked');setMessage('Не подтверждена привязка файла к этому хранилищу. Записи нет.');return null}
    const controller=new AbortController();task.current=controller;setBusy(true);setStatus('checking');
    setCopy(null);setSummary(null);setSealCandidate(null);setSealConfirmed(false);return {controller,binding};
  }
  function finish(a:AbortController){
    if(current(a)){task.current=null;setBusy(false)}
  }
  function reject(reason:string){
    setStatus('blocked');setMessage('Проверка не пройдена: '+reason+'. Данные не изменены.');
  }
  async function prepare(){
    if(!source||!revision)return;
    const started=start();if(!started)return;
    const {controller,binding}=started;
    setMessage('Сравниваем точные записи, историю и контрольную сумму…');
    try{
      const result=await exportCutoverRecovery(source,revision,binding,controller.signal);
      if(!current(controller))return;
      if(!sameBinding(binding,browserBinding()))return reject('binding-changed');
      if(result.status!=='ready')return reject(result.reason);
      setCopy({file:result,binding});setStatus('prepared');
      setMessage('Снимок подготовлен. Скачай файл, сохрани вне данных браузера и проверь его повторным открытием.');
    }catch{if(current(controller))reject('storage')}
    finally{finish(controller)}
  }
  function download(){
    if(disabled||busy||!copy||copy.file.summary.revision!==revision)return;
    if(!sameBinding(copy.binding,browserBinding())){setCopy(null);reject('binding-changed');return}
    try{
      requestLocalBackupDownload(new Blob([copy.file.json],{type:'application/json;charset=utf-8'}),
        CUTOVER_RECOVERY_FORMAT+'-'+copy.file.summary.exportedAt.replace(/[:.]/g,'-')+'.json');
      setMessage('Запрос скачивания передан браузеру. Проверь файл в загрузках; это не подтверждение его сохранения.');
    }catch{reject('download')}
  }
  async function inspect(file:File|null){
    if(!file)return;
    const started=start();if(!started)return;
    const {controller,binding}=started;
    setMessage('Проверяем выбранный локальный файл…');
    try{
      if(file.size>MAX_CUTOVER_RECOVERY_BYTES)return reject('capacity');
      const raw=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(await file.arrayBuffer());
      if(!current(controller))return;
      const result=await inspectCutoverRecovery(raw,binding,controller.signal);
      if(!current(controller))return;
      if(!sameBinding(binding,browserBinding()))return reject('binding-changed');
      if(result.status!=='inspected')return reject(result.reason);
      setSummary(result.summary);setStatus('inspected');
      if(sealRecovery&&source&&revision===result.summary.revision)setSealCandidate({json:raw,binding,summary:result.summary});
      setMessage('Целостность файла и принадлежность к этой линии проверены. Неизвестно, является ли он последним сохранением. Игра не изменена.');
    }catch{if(current(controller))reject('file')}
    finally{finish(controller)}
  }
  async function seal(){
    if(!sealRecovery||!sealCandidate||!sealConfirmed||sealCandidate.summary.revision!==revision)return;
    const selected=sealCandidate,started=start();if(!started)return;
    const {controller,binding}=started;
    setMessage('Проверяем и закрепляем контрольную точку…');
    try{
      if(!sameBinding(selected.binding,binding))return reject('binding-changed');
      const result=await sealRecovery(selected.json,'seal',controller.signal);
      if(!current(controller))return;
      if(!sameBinding(binding,browserBinding())||result.status!=='verified'||result.anchor.state!=='sealed'||
        result.anchor.revision!==selected.summary.revision||result.anchor.checkpointSha256!==selected.summary.sha256){
        setStatus('blocked');setMessage('Результат закрепления не подтверждён. Проверь хранилище заново.');return;
      }
      setSummary(selected.summary);setStatus('sealed');
      setMessage('Контрольная точка закреплена и повторно прочитана. Храни выбранный файл вне браузера. Следующая запись прогресса отзовёт эту точку.');
    }catch{if(current(controller)){setStatus('blocked');setMessage('Результат закрепления не подтверждён. Проверь хранилище заново.')}}
    finally{finish(controller)}
  }
  return <section aria-label="Контрольная копия V3" data-cutover-recovery-state={status}>
    <h3>Контрольная копия V3</h3>
    <p>Файл содержит точные записи кошелька, резервной копии и подтверждённой истории на момент проверки. Скачивай только после завершения сохранения. Храни отдельно от браузера.</p>
    <p>Контрольная сумма выявляет повреждение файла, но не удостоверяет автора и не доказывает актуальность. Проверка не восстанавливает кошелёк и не открывает старую игру.</p>
    {source&&<button type="button" data-action="prepare-v3-recovery" disabled={disabled||busy||!revision} onClick={()=>{void prepare()}}>Подготовить контрольную копию</button>}
    {copy&&<><p>Размер: {copy.file.byteLength.toLocaleString('ru-RU')} байт.</p>
      <button type="button" data-action="download-v3-recovery" disabled={disabled||busy} onClick={download}>Скачать копию V3</button></>}
    <label htmlFor="v3-recovery-file">Проверить файл копии V3</label>
    <input id="v3-recovery-file" type="file" accept=".json,application/json" data-action="inspect-v3-recovery" disabled={disabled||busy}
      onChange={event=>{const file=event.currentTarget.files?.[0]??null;event.currentTarget.value='';void inspect(file)}}/>
    {summary&&<div data-recovery-revision={summary.revision} data-recovery-freshness={summary.freshness}
      data-recovery-coins={summary.coins} data-recovery-xp={summary.xp} data-recovery-workouts={summary.workouts} data-recovery-rows={summary.rows}>
      <p>Дата снимка: {summary.exportedAt}</p><p>Монеты: {summary.coins.toLocaleString('ru-RU')} · XP: {summary.xp.toLocaleString('ru-RU')} · Тренировки: {summary.workouts.toLocaleString('ru-RU')}</p>
      <p>Записей: {summary.rows.toLocaleString('ru-RU')}, отложенных подготовок: {summary.parked.toLocaleString('ru-RU')}.</p>
      <p>{status==='sealed'?'Совпадение контрольной точки подтверждено на момент закрепления.':'Актуальность не подтверждена. Восстановление не выполнялось.'}</p>
    </div>}
    {sealCandidate&&<><label><input type="checkbox" checked={sealConfirmed} disabled={disabled||busy} onChange={event=>setSealConfirmed(event.currentTarget.checked)}/> Сохранил проверенный файл вне браузера и подтверждаю закрепление контрольной точки.</label>
      <button type="button" data-action="seal-v3-recovery" disabled={disabled||busy||!sealConfirmed} onClick={()=>{void seal()}}>Закрепить контрольную точку</button></>}
    <p role="status" aria-live="polite">{message}</p>
  </section>;
}
