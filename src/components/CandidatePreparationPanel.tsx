import { useState } from 'react';
import { MAX_OPEN_PREPARATIONS, type BoundWorkoutPreparation } from '../lib/profileTransactionSession';

interface Props{
  revision:string|null;
  preparations:readonly BoundWorkoutPreparation[];
  parkedCount:number;
  disabled:boolean;
  park:(sessionId:string,revision:string)=>Promise<boolean>;
}
const exerciseLabels:Record<string,string>={squat:'Приседания',lunge:'Выпады',pushup:'Отжимания','jumping-jack':'Прыжки',
  'high-knees':'Высокие колени',crunch:'Скручивания','leg-raise':'Подъём ног',plank:'Планка'};
/** An explicit recovery action, never an age-based garbage collector. */
export default function CandidatePreparationPanel({revision,preparations,parkedCount,disabled,park}:Props){
  const [selected,setSelected]=useState<{id:string;revision:string}|null>(null);
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState('');
  const chosen=selected?.revision===revision?preparations.find(p=>p.session.sessionId===selected.id):undefined;
  async function confirm(){
    if(!chosen||!revision||disabled||busy)return;
    const id=chosen.session.sessionId;
    setBusy(true);setMessage('');setSelected(null);
    try{setMessage(await park(id,revision)?'Исходная запись сохранена в резерве. Награда не начислена.':
      'Перемещение не подтверждено. Проверь актуальное состояние перед повтором.')}
    catch{setMessage('Перемещение не подтверждено. Проверь актуальное состояние.')}
    finally{setBusy(false)}
  }
  return <section aria-label="Незавершённые сессии" data-open-preparations={preparations.length} data-parked-preparations={parkedCount}>
    <h4>Незавершённые сессии</h4>
    <p>Открыто: {preparations.length} из {MAX_OPEN_PREPARATIONS}. В резерве: {parkedCount}.</p>
    <p>Запись подготовки не подтверждает, что упражнение выполнено. Если сессия осталась после сбоя, её можно отложить без удаления исходных данных. Поздний точный результат ещё можно обработать. Не откладывай текущую тренировку в другой вкладке.</p>
    {preparations.length>=MAX_OPEN_PREPARATIONS&&<p role="alert">Лимит открытых сессий достигнут. Отложи ненужную запись или заверши соответствующую тренировку.</p>}
    {preparations.length>0&&<ul>{preparations.map(({session})=><li key={session.sessionId}>
      <span>{exerciseLabels[session.exerciseId??'squat']??session.exerciseId} · {session.mode==='tower'?'Башня':session.mode==='ghost'?'Призрак':'Тренировка'} · {session.sessionId.slice(-12)} </span>
      <button type="button" data-action="select-park-preparation" disabled={disabled||busy||!revision}
        onClick={()=>{if(revision){setSelected({id:session.sessionId,revision});setMessage('')}}}>Отложить запись</button>
    </li>)}</ul>}
    {chosen&&<div role="group" aria-label="Подтверждение перемещения">
      <p>Отложить выбранную запись? Это не завершит тренировку и не начислит награду.</p>
      <button type="button" data-action="confirm-park-preparation" disabled={disabled||busy} onClick={()=>{void confirm()}}>Подтвердить</button>
      <button type="button" data-action="cancel-park-preparation" disabled={busy} onClick={()=>setSelected(null)}>Отмена</button>
    </div>}
    <p role="status" aria-atomic="true">{message}</p>
  </section>;
}
