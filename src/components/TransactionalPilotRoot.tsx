import { useEffect, useMemo, useRef, useState } from 'react';
import { TransactionalAppCandidate } from './TransactionalAppCandidate';
import { observePilot, inspectPilotFile, restorePilotFile, pilotGameplayStore,
  type PilotEnvironment, type PilotPlan, type PilotObservation } from '../lib/profilePilot';
import type { PackedProfileStore } from '../lib/profilePackedAdapter';
import { projectTransactionalView } from '../lib/profileTransactionView';
import { applyAppearance, loadAppearance } from '../lib/appearance';
import { SealedHandoverPanel, ReservationReceiptPanel } from './HandoverPanel';
import { planHandoverActivation } from '../lib/profileHandover';
import './transactionalPilot.css';

type Stage='checking'|'import'|'blocked'|'verified'|'open'|'sealed'|'reserved';
export function TransactionalPilotRoot({store,environment}:{store:PackedProfileStore;environment:()=>PilotEnvironment}){
  const [stage,setStage]=useState<Stage>('checking');
  const [plan,setPlan]=useState<PilotPlan|null>(null);
  const [rows,setRows]=useState(0);
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState('');
  const [revision,setRevision]=useState('');
  const [managed,setManaged]=useState(false),[destination,setDestination]=useState('');
  const origin=useMemo(()=>new URL(environment().url).origin,[environment]);
  const mounted=useRef(false),writing=useRef(false),task=useRef<AbortController|null>(null);
  const gameplay=useMemo(()=>pilotGameplayStore(store,origin),[store,origin]);

  function applyObservation(result:PilotObservation){
    setPlan(null);
    if(result.status==='open'){
      applyAppearance(loadAppearance().settings);
      setRevision(result.revision);setManaged(result.managed===true);setStage('open');setMessage('');
    }else if(result.status==='sealed'){
      setRevision(result.revision);setDestination(result.destination);setStage('sealed');setMessage('Источник закрыт для записи.');
    }else if(result.status==='reserved'){
      setRevision(result.revision);setDestination(result.source);setStage('reserved');setMessage('Получатель подготовлен. Игра закрыта.');
    }else if(result.status==='import'){setStage('import');setMessage('Выбери ранее сохранённый файл. Новый пустой профиль не создаётся.')}
    else{setStage('blocked');setMessage('Хранилище не подтверждено. Исходные данные не удалены. Код: '+result.reason)}
  }
  async function observe(){
    if(writing.current)return;
    task.current?.abort();const controller=new AbortController();task.current=controller;
    setBusy(true);setStage('checking');setPlan(null);setMessage('');
    try{
      const result=await observePilot(store,environment(),controller.signal);
      if(mounted.current&&task.current===controller&&!controller.signal.aborted)applyObservation(result);
    }catch{if(mounted.current&&task.current===controller){setStage('blocked');setMessage('Не удалось проверить хранилище.')}}
    finally{if(mounted.current&&task.current===controller){task.current=null;setBusy(false)}}
  }
  useEffect(()=>{
    mounted.current=true;void observe();
    return()=>{mounted.current=false;task.current?.abort();task.current=null};
  // This root is mounted once for its fixed build/origin. Never switch stores.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[]);
  async function inspect(file:File|null){
    if((stage!=='import'&&stage!=='reserved')||writing.current)return;
    task.current?.abort();task.current=null;setPlan(null);setRows(0);
    if(!file){setBusy(false);return}
    const controller=new AbortController();task.current=controller;setBusy(true);setMessage('Проверяем файл локально…');
    try{
      const result=await inspectPilotFile(file,controller.signal,origin);
      if(!mounted.current||task.current!==controller||controller.signal.aborted)return;
      if(result.status==='planned'){
        const candidate=result.plan,bound=candidate.kind==='handover'&&!!candidate.plan.authority.outgoing.reservation;
        let allowed=stage==='import'?!bound:bound;
        if(stage==='reserved'&&candidate.kind==='handover'&&allowed){
          const before=await store.read(controller.signal);
          allowed=before.status==='ready'&&before.snapshot.revision===revision&&
            planHandoverActivation(before.snapshot,candidate.plan,origin).status==='planned';
        }
        if(!mounted.current||task.current!==controller||controller.signal.aborted)return;
        if(allowed){setPlan(candidate);setRows(result.rows);setMessage('Файл проверен. Запись ещё не выполнялась.')}
        else setMessage('Файл не прошёл проверку для этого состояния получателя. Запись не выполнялась.');
      }
      else setMessage(result.status==='evidence-only'?'Файл содержит нерешённые записи. Сохрани его для восстановления.':'Файл не прошёл проверку. Запись не выполнялась.')
    }catch{if(mounted.current&&task.current===controller)setMessage('Не удалось прочитать файл.')}
    finally{if(mounted.current&&task.current===controller){task.current=null;setBusy(false)}}
  }
  function cancel(){
    if(writing.current)return;
    task.current?.abort();task.current=null;setPlan(null);setRows(0);setBusy(false);setMessage('Просмотр отменён. Запись не выполнялась.');
  }
  async function confirm(){
    if((stage!=='import'&&stage!=='reserved')||busy||writing.current||!plan)return;
    writing.current=true;setBusy(true);setMessage('Создаём отдельную копию и проверяем запись…');
    try{
      const result=await restorePilotFile(store,environment(),plan,'copy');
      if(!mounted.current)return;
      setPlan(null);
      if(result.status==='reserved'){
        const observed=await observePilot(store,environment());
        if(!mounted.current)return;
        if(observed.status==='reserved'&&observed.revision===result.revision)applyObservation(observed);
        else{setStage('blocked');setMessage('Резервирование не подтверждено повторным чтением.');}
      }else if(result.status==='verified'){setRevision(result.revision);setStage('verified');setMessage('Копия проверена обратным чтением.')}
      else{setStage('blocked');setMessage('Создание копии не подтверждено. Автоматического повтора нет. Проверь состояние.')}
    }catch{if(mounted.current){setPlan(null);setStage('blocked');setMessage('Запись не подтверждена. Проверь состояние.')}}
    finally{writing.current=false;if(mounted.current)setBusy(false)}
  }
  const preview=useMemo(()=>{
    if(!plan)return null;
    const entries=plan.kind==='legacy'?plan.plan.migration.entries:plan.plan.entries;
    return projectTransactionalView({revision:'file-preview',entries}).state.profile;
  },[plan]);
  return <div data-pilot-state={stage} data-pilot-revision={revision||undefined} className="bf-pilot-root">
    <aside className="bf-pilot-banner" aria-label="Изолированный контур">
      <strong>BODYFORGE · ТЕСТОВЫЙ КОНТУР V3</strong>
      <span>{stage==='sealed'?'Источник закрыт для записи.':stage==='reserved'?'Получатель подготовлен, игра закрыта.':managed?'Полученный кошелёк с локальной записью передачи.':'Отдельный адрес и копия сохранения.'} Обычная игра не переключена; прогресс между адресами не синхронизируется.</span>
    </aside>
    {stage==='open'?<TransactionalAppCandidate store={gameplay} handover={{store,origin,managed,onObserved:()=>{void observe()}}}/>:<main className="bf-pilot-start">
      <section className="progress-backup-card">
        <h1>{stage==='sealed'?'Передача сохранения':stage==='reserved'?'Подготовленный получатель':'Открытие сохранения'}</h1>
        {stage!=='sealed'&&stage!=='reserved'&&<p>Используй только проверяемый файл переноса из обычной версии, копию или предложение передачи V3. Исходные настройки сохраняются в файле, но не применяются автоматически.</p>}
        <p role="status" aria-live="polite">{stage==='checking'?'Проверяем отдельное хранилище…':message}</p>
        {stage==='sealed'&&<SealedHandoverPanel store={store} origin={origin} revision={revision} destination={destination}/>}
        {stage==='reserved'&&<ReservationReceiptPanel store={store} origin={origin} revision={revision} source={destination}/>}
        {(stage==='import'||stage==='reserved')&&<>
          <label htmlFor="pilot-profile-file">{stage==='reserved'?'Выбрать окончательный файл передачи':'Выбрать локальный JSON'}</label>
          <input id="pilot-profile-file" data-action="inspect-pilot-file" type="file" accept=".json,application/json"
            disabled={busy} onChange={event=>{const file=event.currentTarget.files?.[0]??null;event.currentTarget.value='';void inspect(file)}}/>
          {plan&&preview&&<div data-pilot-plan={plan.kind} role="group" aria-label="Предварительный просмотр">
            <p>XP: {preview.xp.toLocaleString('ru-RU')} · Монеты: {preview.coins.toLocaleString('ru-RU')} · Записей: {rows.toLocaleString('ru-RU')}</p>
            <button type="button" className="progress-import-cancel" data-action="confirm-pilot-file" disabled={busy}
              onClick={()=>{void confirm()}}>{plan.kind==='offer'?'Подтверждаю подготовку получателя без открытия игры':plan.kind==='handover'?'Подтверждаю принятие переданного кошелька':'Подтверждаю создание отдельной копии'}</button>
            <button type="button" className="progress-import-cancel" data-action="cancel-pilot-file" disabled={busy}
              onClick={cancel}>Отменить просмотр</button>
          </div>}
        </>}
        {stage==='verified'&&<button type="button" className="progress-import-cancel" data-action="open-pilot-copy" disabled={busy}
          onClick={()=>{void observe()}}>Открыть проверенную копию</button>}
        {stage==='blocked'&&<button type="button" className="progress-import-cancel" data-action="recheck-pilot" disabled={busy}
          onClick={()=>{void observe()}}>Проверить состояние</button>}
        <small>Никакой загрузки файла на сервер. Не удаляй старое сохранение и не используй две копии как один кошелёк.</small>
      </section>
    </main>}
  </div>;
}
