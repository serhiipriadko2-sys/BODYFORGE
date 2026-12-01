import { useLayoutEffect, useRef, useState } from 'react';
import { prepareCurrentLegacyTransfer } from '../lib/profileLegacyTransferCapture';
import type { LegacyTransferExport } from '../lib/profileLegacyTransfer';
import type { Profile } from '../lib/progression';
import { requestLocalBackupDownload } from '../lib/progressBackup';

type Ready=Extract<LegacyTransferExport,{status:'ready'}>;
/** Source-only tool. No read on mount, no new DB, no mutation or routing. */
export default function LegacyTransferExportPanel({profile,disabled}:{profile:Profile;disabled:boolean}){
  const [file,setFile]=useState<Ready|null>(null);
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState('');
  const task=useRef<AbortController|null>(null);
  function invalidate(){
    task.current?.abort();task.current=null;setFile(null);setBusy(false);setMessage('');
  }
  useLayoutEffect(()=>{
    invalidate();
    const changed=(e:StorageEvent)=>{if(e.key===null||e.key.startsWith('bodyforge:'))invalidate()};
    window.addEventListener('storage',changed);window.addEventListener('pagehide',invalidate);
    return ()=>{task.current?.abort();task.current=null;window.removeEventListener('storage',changed);window.removeEventListener('pagehide',invalidate)};
  },[profile,disabled]);
  async function prepare(){
    if(disabled||task.current)return;
    const controller=new AbortController();task.current=controller;
    setBusy(true);setFile(null);setMessage('Сверяем исходный профиль и журнал…');
    try{
      const result=await prepareCurrentLegacyTransfer(controller.signal);
      if(controller.signal.aborted||task.current!==controller)return;
      if(result.status==='ready'){
        setFile(result);setMessage('Снимок подготовлен. Скачай его отдельным действием.');
      }else setMessage('Согласованный снимок не подтверждён. Исходные данные не изменены.');
    }catch{if(task.current===controller)setMessage('Не удалось подготовить снимок.')}
    finally{if(task.current===controller){task.current=null;setBusy(false)}}
  }
  function download(){
    if(disabled||busy||!file)return;
    try{
      requestLocalBackupDownload(new Blob([file.json],{type:'application/json;charset=utf-8'}),'bodyforge-legacy-transfer.json');
      setMessage('Запрос скачивания передан браузеру. Проверь файл в загрузках.');
    }catch{setMessage('Скачивание не подтверждено.')}
  }
  return <details className="progress-backup-file-checker" data-legacy-transfer-export={file?'ready':busy?'checking':'idle'}>
    <summary>ФАЙЛ ДЛЯ ТЕСТОВОГО ПЕРЕНОСА</summary>
    <p>Сохраняет точные исходные записи профиля, журнал, поколение и настройки. Это снимок на момент проверки, не синхронизация и не подтверждение остановки старых вкладок. Файл остаётся на устройстве.</p>
    <button type="button" className="progress-import-cancel" data-action="prepare-legacy-transfer" disabled={disabled||busy}
      onClick={()=>{void prepare()}}>Подготовить файл переноса</button>
    {file&&<button type="button" className="progress-import-cancel" data-action="download-legacy-transfer" disabled={disabled||busy}
      onClick={download}>Скачать файл переноса ({file.byteLength.toLocaleString('ru-RU')} байт)</button>}
    <p role="status" aria-atomic="true">{message}</p>
    <small>Не очищай исходное сохранение. Рабочий профиль не переключается. Незавершённые или спорные записи могут требовать восстановления отдельно.</small>
  </details>;
}
