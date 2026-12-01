import { useLayoutEffect, useRef, useState } from 'react';
import { inspectLegacyTransfer, restoreLegacyTransfer, MAX_LEGACY_TRANSFER_BYTES, type LegacyTransferPlan } from '../lib/profileLegacyTransfer';
import { projectTransactionalView } from '../lib/profileTransactionView';
import type { ExperimentalProfileStore } from '../lib/profileTransactionStore';
import type { PartitionedProfileStore } from '../lib/profilePartitionStore';

interface Props{
  source:ExperimentalProfileStore;
  revision:string|null;
  disabled:boolean;
  destination:()=>PartitionedProfileStore;
}
export default function LegacyTransferImportPanel({source,revision,disabled,destination}:Props){
  const [plan,setPlan]=useState<LegacyTransferPlan|null>(null);
  const [busy,setBusy]=useState(false);
  const [status,setStatus]=useState<'idle'|'planned'|'evidence-only'|'rejected'|'verified'|'unknown'>('idle');
  const [message,setMessage]=useState('');
  const task=useRef<AbortController|null>(null);
  const writing=useRef(false),mounted=useRef(false);
  useLayoutEffect(()=>{mounted.current=true;return()=>{mounted.current=false;task.current?.abort();task.current=null}},[]);
  useLayoutEffect(()=>{
    task.current?.abort();task.current=null;setPlan(null);
    if(!writing.current){setStatus('idle');setBusy(false);setMessage('')}
    return()=>{task.current?.abort();task.current=null};
  },[source,revision,disabled,destination]);
  async function inspect(file:File|null){
    if(disabled||writing.current)return;
    task.current?.abort();task.current=null;setPlan(null);setStatus('idle');setMessage('');
    if(!file){setBusy(false);return}
    if(!Number.isSafeInteger(file.size)||file.size<1||file.size>MAX_LEGACY_TRANSFER_BYTES){
      setBusy(false);setStatus('rejected');setMessage('Размер файла вне допустимых границ.');return;
    }
    const controller=new AbortController();task.current=controller;setBusy(true);
    try{
      const bytes=await file.arrayBuffer();
      if(bytes.byteLength!==file.size)throw Error('File length changed');
      if(controller.signal.aborted||task.current!==controller)return;
      const json=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes);
      const result=await inspectLegacyTransfer(json,controller.signal);
      if(controller.signal.aborted||task.current!==controller)return;
      if(result.status==='planned'){setPlan(result.plan);setStatus('planned');setMessage('Проверка пройдена. Запись ещё не выполнялась.')}
      else if(result.status==='evidence-only'){setStatus('evidence-only');setMessage('Исходные записи читаются, но их нельзя безопасно подключить: требуется дополнительное восстановление. Сохрани файл.')}
      else{setStatus('rejected');setMessage('Файл не прошёл проверку. Запись не выполнялась.')}
    }catch{if(task.current===controller){setStatus('rejected');setMessage('Не удалось прочитать файл. Запись не выполнялась.')}}
    finally{if(task.current===controller){task.current=null;setBusy(false)}}
  }
  function cancel(){
    if(writing.current)return;
    task.current?.abort();task.current=null;setPlan(null);setBusy(false);setStatus('idle');
    setMessage('Просмотр отменён. Запись не выполнялась.');
  }
  async function restore(){
    if(disabled||busy||writing.current||!plan)return;
    writing.current=true;setBusy(true);setMessage('Создаём отдельную копию…');
    try{
      const target=destination();
      if(target.databaseName===source.databaseName)throw Error('Current profile cannot be destination');
      const result=await restoreLegacyTransfer(target,plan,'copy');
      if(!mounted.current)return;
      if(result.status==='verified'){
        setPlan(null);setStatus('verified');setMessage('Отдельная копия проверена обратным чтением. Настройки сохранены в исходном виде, но не применены. Рабочий профиль не переключён.');
      }else{
        setStatus('unknown');setMessage('Создание копии не подтверждено. Существующая база не заменяется; автоматического повтора нет.');
      }
    }catch{if(mounted.current){setStatus('unknown');setMessage('Создание копии не подтверждено.')}}
    finally{writing.current=false;if(mounted.current)setBusy(false)}
  }
  const preview=plan?projectTransactionalView({revision:'file-preview',entries:plan.migration.entries}).state.profile:null;
  return <section aria-label="Перенос исходных записей" data-legacy-transfer-import={status}>
    <h4>Файл переноса из обычной версии</h4>
    <p>Только создание отдельной копии. Исходные настройки сохраняются как данные, но пока не применяются. Не используй одновременно два независимых профиля как одно сохранение.</p>
    <label htmlFor="candidate-legacy-transfer-file">Проверить файл переноса</label>
    <input id="candidate-legacy-transfer-file" data-action="inspect-legacy-transfer" type="file" accept=".json,application/json"
      disabled={disabled||busy} onChange={event=>{const file=event.currentTarget.files?.[0]??null;event.currentTarget.value='';void inspect(file)}}/>
    {plan&&preview&&<div role="group" aria-label="Подтверждение отдельной копии">
      <p>XP: {preview.xp.toLocaleString('ru-RU')}; монеты: {preview.coins.toLocaleString('ru-RU')}. Записей журнала: {plan.source.durable.length}. Исходных настроек: {Object.values(plan.source.auxiliary).filter(value=>value!==null).length}.</p>
      <button type="button" data-action="confirm-legacy-transfer" disabled={disabled||busy} onClick={()=>{void restore()}}>Подтверждаю создание отдельной копии</button>
      <button type="button" data-action="cancel-legacy-transfer" disabled={busy} onClick={cancel}>Отменить просмотр</button>
    </div>}
    <p role="status" aria-atomic="true">{message}</p>
  </section>;
}
