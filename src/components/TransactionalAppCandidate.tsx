import { createContext, useContext, useMemo } from 'react';
import { AppView } from '../App';
import { useTransactionalProfileStorage } from '../hooks/useTransactionalProfileStorage';
import { ProfileSurfaceContext, type ProfileSurface } from '../hooks/profileSurface';
import { prepareTransactionalEvidence, readTransactionalActivity } from '../lib/profileTransactionView';
import type { ExperimentalProfileStore } from '../lib/profileTransactionStore';
import type { Profile } from '../lib/progression';
import type { CompletedWorkoutResult } from '../lib/workoutJournal';
import RecoveryExportButton from './RecoveryExportButton';
import CandidateCopyPanel from './CandidateCopyPanel';
import CutoverRecoveryPanel from './CutoverRecoveryPanel';
import CandidatePreparationPanel from './CandidatePreparationPanel';
import LegacyTransferImportPanel from './LegacyTransferImportPanel';
import { HandoverPanel, type HandoverSurface } from './HandoverPanel';
import type { BoundWorkoutPreparation } from '../lib/profileTransactionSession';
import type { PartitionedProfileStore } from '../lib/profilePartitionStore';
import type {ProtectedCutoverStore} from '../lib/profileRecoveryAnchorStore';
import './progressBackup.css';

interface CopySurface {source:ExperimentalProfileStore;revision:string|null;destination?:()=>PartitionedProfileStore;handover?:HandoverSurface;cutover?:boolean;sealRecovery?:ProtectedCutoverStore['sealRecovery'];beginProtection?:()=>void;
  openPreparations:BoundWorkoutPreparation[];parkedCount:number;park:(sessionId:string,revision:string)=>Promise<boolean>}
const CopySurfaceContext=createContext<CopySurface|null>(null);

function CandidateBackupPanel({profile,pendingResult,disabled}:{
  profile:Profile;pendingResult:CompletedWorkoutResult|null;disabled:boolean;
}){
  const copy=useContext(CopySurfaceContext);
  return <section id="progress-backup" className="progress-backup-card" data-profile-surface="transaction-candidate">
    <h3>Данные транзакционного контура</h3>
    <p>{copy?.sealRecovery?'Защищённый кошелёк. Проверенный файл можно закрепить как контрольную точку текущего поколения.':'Экспериментальный контур. Экспорт сохраняет точные исходные записи для проверки. Это не готовая резервная копия для импорта в обычную игру.'}</p>
    <p>{copy?.sealRecovery?'Профиль использует защищённый V3. Старый источник сохранён отдельно.':copy?.cutover?'Тестовый маршрут использует V3. Старый источник сохранён отдельно.':'Рабочий профиль не переключается.'} Перенос на другое устройство пока не подключён. Не удаляй исходное хранилище.</p>
    {copy&&<CandidatePreparationPanel revision={copy.revision} preparations={copy.openPreparations} parkedCount={copy.parkedCount}
      disabled={disabled||pendingResult!==null} park={copy.park}/>}
    {copy?.handover&&<HandoverPanel surface={copy.handover} revision={copy.revision} disabled={disabled||pendingResult!==null||copy.openPreparations.length>0||copy.parkedCount>0}/>}
    {copy?.cutover&&<CutoverRecoveryPanel source={copy.source} revision={copy.revision} sealRecovery={copy.sealRecovery} disabled={disabled||pendingResult!==null||copy.openPreparations.length>0}/>}
    {copy?.beginProtection&&<button type="button" data-action="begin-profile-protection" disabled={disabled||pendingResult!==null||copy.openPreparations.length>0} onClick={copy.beginProtection}>Перейти на защищённое хранилище</button>}
    {copy&&!copy.cutover&&!copy.handover?.managed&&<CandidateCopyPanel source={copy.source} revision={copy.revision} disabled={disabled||pendingResult!==null}
      destination={copy.destination}/> }
    {copy?.destination&&<LegacyTransferImportPanel source={copy.source} revision={copy.revision} disabled={disabled||pendingResult!==null}
      destination={copy.destination}/>}
    <fieldset disabled={disabled}><RecoveryExportButton profile={profile} pendingResult={pendingResult}/></fieldset>
  </section>;
}

/** Explicit dependency injection for an isolated QA browser, not a production
 * route, automatic migration or a second writer to the legacy wallet. */
export function TransactionalAppCandidate({store,restoreDestination,handover,cutover,sealRecovery,beginProtection}:{store:ExperimentalProfileStore;restoreDestination?:()=>PartitionedProfileStore;handover?:HandoverSurface;cutover?:boolean;sealRecovery?:ProtectedCutoverStore['sealRecovery'];beginProtection?:()=>void}){
  const storage=useTransactionalProfileStorage(store);
  const surface=useMemo<ProfileSurface>(()=>({
    allowFreshRecovery:store.allowFreshRecovery,
    readActivity:(profile,signal)=>readTransactionalActivity(store,profile,signal),
    prepareEvidence:(profile,pending)=>prepareTransactionalEvidence(store,profile,pending),
    BackupPanel:CandidateBackupPanel,
  }),[store]);
  const copy=useMemo<CopySurface>(()=>({source:store,revision:storage.revision,destination:restoreDestination,handover,cutover,sealRecovery,beginProtection,
    openPreparations:storage.openPreparations,parkedCount:storage.parkedPreparationCount,park:storage.parkPreparation}),
    [store,storage.revision,restoreDestination,handover,cutover,sealRecovery,beginProtection,storage.openPreparations,storage.parkedPreparationCount,storage.parkPreparation]);
  return <ProfileSurfaceContext.Provider value={surface}>
    <CopySurfaceContext.Provider value={copy}><AppView storage={storage}/></CopySurfaceContext.Provider>
  </ProfileSurfaceContext.Provider>;
}
