import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { handoverOrigin } from '../lib/profileAuthority';
import { sealHandover, exportSealedHandover, prepareHandoverOffer, checkHandoverReceipt,
  exportHandoverReservation, MAX_RESERVATION_RECEIPT_BYTES } from '../lib/profileHandover';
import type { PackedProfileStore } from '../lib/profilePackedAdapter';
import { requestLocalBackupDownload } from '../lib/progressBackup';

export interface HandoverSurface {
  store:PackedProfileStore;
  origin:string;
  onObserved:()=>void;
  managed:boolean;
}
type ReadyOffer=Extract<Awaited<ReturnType<typeof prepareHandoverOffer>>,{status:'ready'}>;
interface Confirmation {revision:string;destination:string;origin:string;store:PackedProfileStore;receipt:string}
export function HandoverPanel({surface,revision,disabled}:{surface:HandoverSurface;revision:string|null;disabled:boolean}){
  const [destination,setDestination]=useState('');
  const [offer,setOffer]=useState<ReadyOffer|null>(null);
  const [confirm,setConfirm]=useState<Confirmation|null>(null);
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState('');
  const flight=useRef(false),mounted=useRef(false),read=useRef<AbortController|null>(null);
  useLayoutEffect(()=>{mounted.current=true;return()=>{mounted.current=false;read.current?.abort()}},[]);
  useLayoutEffect(()=>{
    read.current?.abort();read.current=null;setConfirm(null);setOffer(null);
    if(!flight.current){setBusy(false);setMessage('')}
  },[revision,disabled,surface.store,surface.origin,destination]);
  const valid=handoverOrigin(destination)&&destination!==surface.origin;
  const confirmed=!!confirm&&confirm.revision===revision&&confirm.destination===destination&&
    confirm.origin===surface.origin&&confirm.store===surface.store&&!disabled;
  const begin=()=>{
    read.current?.abort();
    const controller=new AbortController();read.current=controller;setBusy(true);setConfirm(null);
    return controller;
  };
  const current=(task:AbortController)=>mounted.current&&read.current===task&&!task.signal.aborted;
  function end(task:AbortController){if(current(task)){read.current=null;setBusy(false)}}
  async function prepare(){
    if(!revision||!valid||disabled||flight.current||read.current)return;
    const task=begin();setOffer(null);setMessage('Проверяем точную историю для подготовки получателя…');
    try{
      const result=await prepareHandoverOffer(surface.store,revision,surface.origin,destination,task.signal);
      if(!current(task))return;
      if(result.status==='ready'){setOffer(result);setMessage('Предложение готово. Источник пока не закрыт.')}
      else setMessage('Предложение не подготовлено. Код: '+result.reason);
    }catch{if(current(task))setMessage('Подготовка не подтверждена.')}
    finally{end(task)}
  }
  function downloadOffer(){
    if(!offer||disabled||busy||!valid)return;
    try{requestLocalBackupDownload(new Blob([offer.json],{type:'application/json;charset=utf-8'}),'bodyforge-handover-offer.json');
      setMessage('Запрошено скачивание предложения. Открой его на новом адресе.')}
    catch{setMessage('Скачивание не подтверждено.')}
  }
  async function inspectReceipt(file:File|null){
    if(!file||!revision||!valid||disabled||flight.current||read.current)return;
    const task=begin();setMessage('Проверяем квитанцию получателя и текущую версию источника…');
    try{
      if(file.size<1||file.size>MAX_RESERVATION_RECEIPT_BYTES){if(current(task))setMessage('Недопустимый размер квитанции.');return}
      const bytes=await file.arrayBuffer();
      if(bytes.byteLength!==file.size||!current(task))return;
      const receipt=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes);
      const result=await checkHandoverReceipt(surface.store,revision,surface.origin,destination,receipt,task.signal);
      if(!current(task))return;
      if(result.status==='planned'){
        setConfirm({revision,destination,origin:surface.origin,store:surface.store,receipt});
        setMessage('Квитанция соответствует текущему снимку. Источник ещё доступен для записи.');
      }else setMessage('Квитанция не прошла проверку. Код: '+result.reason);
    }catch{if(current(task))setMessage('Квитанция не прочитана.')}
    finally{end(task)}
  }
  async function seal(){
    if(!confirm||!confirmed||!valid||flight.current||read.current||busy)return;
    flight.current=true;setBusy(true);setConfirm(null);
    setMessage('Закрываем запись в исходный кошелёк…');
    try{
      const result=await sealHandover(confirm.store,confirm.revision,confirm.origin,confirm.destination,confirm.receipt);
      if(!mounted.current)return;
      if(result.status==='verified'){
        try{const c=new BroadcastChannel(surface.store.databaseName+':changes');c.postMessage({type:'profile-changed'});c.close()}catch{/* Durable seal is authoritative. */}
        surface.onObserved();
      }else if(result.status==='unconfirmed'){
        setMessage('Итог записи неизвестен. Перечитываем хранилище; автоматического повтора нет.');
        surface.onObserved();
      }else setMessage('Источник не закрыт. Проверь актуальность снимка и квитанции. Код: '+result.reason);
    }catch{if(mounted.current)surface.onObserved()}
    finally{flight.current=false;if(mounted.current)setBusy(false)}
  }
  return <section aria-label="Передача тестового контура" data-handover-panel>
    <h4>Подготовить получателя и передать кошелёк V3</h4>
    <p>Сначала сохрани предложение на новом адресе и получи квитанцию. Там игра будет закрыта до принятия окончательного файла. Если исходный кошелёк изменится, квитанция перестанет подходить.</p>
    <p>Передача действует только в тестовом контуре. Квитанция подтверждает подготовленный снимок, но не гарантирует, что браузер не удалит данные. Не удаляй ни один источник.</p>
    <label htmlFor="handover-destination">Адрес нового контура (без /pilot)</label>
    <input id="handover-destination" data-action="handover-destination" type="text" inputMode="url"
      placeholder="http://127.0.0.1:5189" value={destination} disabled={disabled||busy}
      onChange={event=>setDestination(event.target.value)}/>
    <button type="button" data-action="prepare-handover" disabled={!valid||!revision||disabled||busy}
      onClick={()=>{void prepare()}}>1. Подготовить предложение</button>
    {offer&&<button type="button" data-action="download-handover-offer" disabled={disabled||busy}
      onClick={downloadOffer}>Скачать предложение</button>}
    <label htmlFor="handover-receipt">2. Загрузить квитанцию получателя</label>
    <input id="handover-receipt" data-action="inspect-handover-receipt" type="file" accept=".json,application/json"
      disabled={!valid||!revision||disabled||busy} onChange={event=>{
        const file=event.currentTarget.files?.[0]??null;event.currentTarget.value='';void inspectReceipt(file)}}/>
    {confirmed&&<div role="group" aria-label="Подтверждение закрытия записи">
      <p>Получатель: {destination}. После подтверждения источник навсегда закроется для игры. Данные останутся для экспорта.</p>
      <button type="button" data-action="confirm-handover" disabled={disabled||busy} onClick={()=>{void seal()}}>
        3. Подтверждаю закрытие записи и передачу</button>
      <button type="button" data-action="cancel-handover" onClick={()=>setConfirm(null)}>Отмена</button>
    </div>}
    <p role="status" aria-live="polite">{message}</p>
  </section>;
}
type ReadyReceipt=Extract<Awaited<ReturnType<typeof exportHandoverReservation>>,{status:'ready'}>;
export function ReservationReceiptPanel({store,origin,revision,source}:{store:PackedProfileStore;origin:string;revision:string;source:string}){
  const [file,setFile]=useState<ReadyReceipt|null>(null),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
  const read=useRef<AbortController|null>(null);
  useLayoutEffect(()=>{setFile(null);setBusy(false);setMessage('');return()=>{read.current?.abort();read.current=null}},[store,origin,revision]);
  async function prepare(){
    if(read.current)return;
    const task=new AbortController();read.current=task;setFile(null);setBusy(true);
    try{
      const result=await exportHandoverReservation(store,revision,origin,task.signal);
      if(task.signal.aborted)return;
      if(result.status==='ready'){setFile(result);setMessage('Точная резервная запись подтверждена. Передай квитанцию источнику.')}
      else setMessage('Квитанция не подтверждена. Код: '+result.reason);
    }catch{if(!task.signal.aborted)setMessage('Квитанция не подтверждена.')}
    finally{if(read.current===task){read.current=null;setBusy(false)}}
  }
  function download(){
    if(!file||busy)return;
    try{requestLocalBackupDownload(new Blob([file.json],{type:'application/json;charset=utf-8'}),'bodyforge-handover-reservation.json');
      setMessage('Запрошено скачивание квитанции. Вернись к источнику.')}
    catch{setMessage('Скачивание не подтверждено.')}
  }
  return <section data-reserved-handover>
    <h2>Получатель подготовлен, игра закрыта</h2>
    <p>Точный снимок сохранён в этом хранилище. Источник: <strong data-handover-source>{source}</strong>.</p>
    <p>Передай квитанцию источнику, затем выбери ниже окончательный файл закрытия. Не используй предложение вместо окончательного файла. Если источник изменился, эта запись останется неактивной.</p>
    <button type="button" data-action="prepare-reservation-receipt" disabled={busy} onClick={()=>{void prepare()}}>Подготовить квитанцию</button>
    {file&&<button type="button" data-action="download-reservation-receipt" disabled={busy} onClick={download}>Скачать квитанцию</button>}
    <p role="status" aria-live="polite">{message}</p>
  </section>;
}

type Ready=Extract<Awaited<ReturnType<typeof exportSealedHandover>>,{status:'ready'}>;
export function SealedHandoverPanel({store,origin,revision,destination}:{store:PackedProfileStore;origin:string;revision:string;destination:string}){
  const [file,setFile]=useState<Ready|null>(null);
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState('');
  const task=useRef<AbortController|null>(null);
  useEffect(()=>()=>{task.current?.abort()},[]);
  async function prepare(){
    if(task.current)return;
    const controller=new AbortController();task.current=controller;setBusy(true);setFile(null);
    setMessage('Проверяем сохранённые записи и контрольную сумму…');
    try{
      const result=await exportSealedHandover(store,revision,origin,controller.signal);
      if(controller.signal.aborted)return;
      if(result.status==='ready'){setFile(result);setMessage('Файл подготовлен. Источник закрыт для записи.')}
      else setMessage('Файл не подтверждён. Исходная база сохранена. Код: '+result.reason);
    }catch{if(!controller.signal.aborted)setMessage('Экспорт не подтверждён.')}
    finally{if(!controller.signal.aborted)setBusy(false);if(task.current===controller)task.current=null}
  }
  function download(){
    if(!file||busy)return;
    try{
      requestLocalBackupDownload(new Blob([file.json],{type:'application/json;charset=utf-8'}),'bodyforge-sealed-handover.json');
      setMessage('Скачивание запрошено. Проверь файл и открой его только на указанном адресе.');
    }catch{setMessage('Скачивание не подтверждено. Повторно подготовить файл можно без записи.')}
  }
  return <section data-sealed-handover>
    <h2>Источник закрыт для записи</h2>
    <p>Игровые данные не удалены. Новые награды и покупки здесь заблокированы. Восстановить передачу можно тем же файлом после повторного открытия.</p>
    <p>Адрес получателя: <strong data-handover-target>{destination}</strong></p>
    <button type="button" data-action="prepare-sealed-file" disabled={busy} onClick={()=>{void prepare()}}>Подготовить файл передачи</button>
    {file&&<button type="button" data-action="download-sealed-file" disabled={busy} onClick={download}>Скачать файл передачи</button>}
    <p role="status" aria-live="polite">{message}</p>
    <small>Это локальный протокол. Контрольная сумма не удостоверяет автора. Не импортируй тот же файл в независимые профили браузера.</small>
  </section>;
}
