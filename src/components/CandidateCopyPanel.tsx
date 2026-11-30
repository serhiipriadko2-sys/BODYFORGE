import { useLayoutEffect, useRef, useState } from 'react';
import { exportCandidateCopy, inspectCandidateCopy, MAX_TRANSACTION_COPY_BYTES,
  type CandidateCopyPlan, type CopyExport } from '../lib/profileTransactionCopy';
import type { ExperimentalProfileStore } from '../lib/profileTransactionStore';
import type { PartitionedProfileStore } from '../lib/profilePartitionStore';
import { sameRawSnapshot } from '../lib/profileTransactionSnapshot';
import { requestLocalBackupDownload } from '../lib/progressBackup';

interface Props{
  source:ExperimentalProfileStore;
  revision:string|null;
  disabled:boolean;
  destination?:()=>PartitionedProfileStore;
}
type ReadyCopy=Extract<CopyExport,{status:'ready'}>;

/** File actions belong to the isolated candidate only. Inspection and
 * download preparation are read-only. No action selects the new authority. */
export default function CandidateCopyPanel({source,revision,disabled,destination}:Props){
  const [copy,setCopy]=useState<ReadyCopy|null>(null);
  const [plan,setPlan]=useState<CandidateCopyPlan|null>(null);
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState('');
  const [restoreStatus,setRestoreStatus]=useState<'idle'|'verified'|'unknown'>('idle');
  const generation=useRef(0),readTask=useRef<AbortController|null>(null);
  const inFlight=useRef(false);
  const mounted=useRef(false);
  useLayoutEffect(()=>{
    mounted.current=true;
    return ()=>{mounted.current=false;generation.current++;readTask.current?.abort()};
  },[]);
  useLayoutEffect(()=>{
    generation.current++;readTask.current?.abort();
    setCopy(null);setPlan(null);
    if(!inFlight.current){setMessage('');setBusy(false);setRestoreStatus('idle')}
    return ()=>{generation.current++;readTask.current?.abort()};
  },[source,revision,disabled]);
  function startRead(){
    const token=++generation.current;
    readTask.current?.abort();
    const controller=new AbortController();readTask.current=controller;
    setBusy(true);setRestoreStatus('idle');
    return {token,controller};
  }
  const current=(token:number,signal:AbortSignal)=>mounted.current&&generation.current===token&&!signal.aborted;

  async function prepare(){
    if(disabled||!revision||inFlight.current)return;
    const {token,controller}=startRead();
    setCopy(null);setPlan(null);setMessage('Проверяем снимок и историю…');
    try{
      const result=await exportCandidateCopy(source,revision,controller.signal);
      if(!current(token,controller.signal))return;
      if(result.status==='ready'){
        setCopy(result);setMessage('Копия подготовлена. Скачай файл и сохрани отдельно.');
      }else setMessage('Копию нельзя подготовить: данные изменились, история неполна или есть незавершённые записи. Экспорт исходных данных остаётся доступен.');
    }catch{if(current(token,controller.signal))setMessage('Подготовка копии не подтверждена.')}
    finally{if(current(token,controller.signal))setBusy(false)}
  }
  function download(){
    if(disabled||!copy||copy.sourceRevision!==revision||busy)return;
    try{
      requestLocalBackupDownload(new Blob([copy.json],{type:'application/json;charset=utf-8'}),'bodyforge-candidate-copy.json');
      setMessage('Запрос скачивания передан браузеру. Проверь файл в загрузках.');
    }catch{setMessage('Скачивание не подтверждено.')}
  }
  async function inspect(file:File|null){
    if(disabled||inFlight.current)return;
    const {token,controller}=startRead();
    setCopy(null);setPlan(null);setMessage('');
    if(!file){setBusy(false);return}
    if(file.size>MAX_TRANSACTION_COPY_BYTES){setBusy(false);setMessage('Файл превышает лимит проверяемой копии.');return}
    setMessage('Проверяем файл, контрольную сумму и оплаченные тренировки…');
    try{
      const raw=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(await file.arrayBuffer());
      if(!current(token,controller.signal))return;
      const result=await inspectCandidateCopy(raw,controller.signal);
      if(!current(token,controller.signal))return;
      if(result.status==='planned'){setPlan(result.plan);setMessage('Файл проверен. Текущий профиль не изменён.')}
      else setMessage('Файл не прошёл проверку или не поддерживается. Запись не выполнялась.');
    }catch{if(current(token,controller.signal))setMessage('Не удалось прочитать файл. Запись не выполнялась.')}
    finally{if(current(token,controller.signal))setBusy(false)}
  }
  function cancel(){
    if(inFlight.current)return;
    generation.current++;readTask.current?.abort();setPlan(null);setCopy(null);setBusy(false);
    setRestoreStatus('idle');setMessage('Просмотр отменён. Запись не выполнялась.');
  }
  async function restore(){
    if(disabled||busy||!plan||!destination||inFlight.current)return;
    // This is a separate confirmed write; never abort/retry on UI cleanup
    // because cancellation can race a commit. Retain the destination.
    inFlight.current=true;setBusy(true);setRestoreStatus('idle');
    let target:PartitionedProfileStore|undefined;
    try{
      target=destination();
      if(target.databaseName===source.databaseName)throw Error('Source cannot be destination');
      setMessage('Создаём отдельную копию. Не закрывай страницу.');
      const result=await target.initializeCopy(plan,'copy');
      const observed=await target.read();
      if(!mounted.current)return;
      if(result.status==='committed'&&observed.status==='ready'&&observed.snapshot.revision===result.revision&&
        observed.snapshot.revision!==plan.sourceRevision&&sameRawSnapshot(observed.snapshot.entries,plan.entries)){
        setRestoreStatus('verified');setPlan(null);
        setMessage('Отдельная копия создана и прочитана обратно. Текущий профиль не переключён.');
      }else{
        setRestoreStatus('unknown');setMessage('Создание отдельной копии не подтверждено. Существующая база не заменяется; автоматического повтора нет.');
      }
    }catch{if(mounted.current){setRestoreStatus('unknown');setMessage('Восстановление не подтверждено. Автоматического повтора нет.')}}
    finally{inFlight.current=false;if(mounted.current)setBusy(false)}
  }
  return <section aria-label="Копия тестового контура" data-candidate-copy-state={restoreStatus}>
    <h4>Проверяемая копия тестового контура</h4>
    <p>Только без открытых сессий и ожидающих результатов. Отложенные исходные записи входят в копию, но не считаются тренировками. Контрольная сумма выявляет повреждение файла, но не удостоверяет автора. Настройки, обычное хранилище и перенос на телефон не включены.</p>
    <button type="button" data-action="prepare-candidate-copy" disabled={disabled||busy||!revision}
      onClick={()=>{void prepare()}}>Подготовить копию</button>
    {copy&&<><p>Размер: {copy.byteLength.toLocaleString('ru-RU')} байт.</p>
      <button type="button" data-action="download-candidate-copy" disabled={disabled||busy}
        onClick={download}>Скачать проверяемую копию</button></>}
    <label htmlFor="candidate-copy-file">Проверить файл копии</label>
    <input id="candidate-copy-file" type="file" accept=".json,application/json" data-action="inspect-candidate-copy"
      disabled={disabled||busy} onChange={event=>{const file=event.currentTarget.files?.[0]??null;
        event.currentTarget.value='';void inspect(file)}}/>
    {plan&&<div role="group" aria-label="Проверенная копия">
      <p>Проверено записей: {plan.entries.length.toLocaleString('ru-RU')}. Источник не заменяется.</p>
      {destination&&<button type="button" data-action="confirm-candidate-copy" disabled={disabled||busy}
        onClick={()=>{void restore()}}>Подтверждаю создание отдельной копии</button>}
      <button type="button" data-action="cancel-candidate-copy" disabled={busy} onClick={cancel}>Отменить просмотр</button>
    </div>}
    <p role="status" aria-atomic="true">{message}</p>
  </section>;
}
