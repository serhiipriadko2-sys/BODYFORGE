import { useEffect, useState } from 'react';
import type { StorageStatus, StorageWriteIssue } from '../hooks/useProfileStorage';
import { PROFILE_REPLACEMENT_MARKER_KEY, profileReplacementPending, type Profile } from '../lib/progression';
import ReplacementRecoveryPanel from './ReplacementRecoveryPanel';
import type { CompletedWorkoutResult, JournalEntry } from '../lib/workoutJournal';
import RecoveryExportButton from './RecoveryExportButton';
import { useProfileSurface } from '../hooks/profileSurface';
import { requestLegacyRevisionRecovery } from '../lib/legacyRevisionRecoveryNavigation';
import PendingLegacyRevisionReview from './PendingLegacyRevisionReview';

export function ResultQuarantineNotice({ profile, count, unavailable }: { profile: Profile; count: number; unavailable: boolean }) {
  if (!count && !unavailable) return null;
  return <aside className="result-quarantine-notice" data-quarantined-results={count} aria-label="Отложенные результаты">
    <p>{unavailable ? 'Не удалось полностью прочитать отложенные результаты.' : `Отложенных результатов: ${count}. Исходные данные сохранены отдельно, награды за них не начисляются.`}</p>
    <RecoveryExportButton profile={profile} pendingResult={null}/>
  </aside>;
}

interface Props {
  status: Exclude<StorageStatus, 'ready'>;
  backupAvailable: boolean;
  writeIssue: StorageWriteIssue | null;
  isSaving: boolean;
  profile: Profile;
  pendingResult: CompletedWorkoutResult | null;
  journalEntries: JournalEntry[];
  onOpenCurrent: () => void;
  onRetry: () => void;
  onReload: () => void;
  onRecover: (source: 'backup' | 'empty') => void;
  onQuarantine: (expected: readonly JournalEntry[]) => void;
}

export default function StorageRecovery({ status, backupAvailable, writeIssue, isSaving, profile, pendingResult, journalEntries,
  onOpenCurrent, onRetry, onReload, onRecover, onQuarantine }: Props) {
  const surface=useProfileSurface();
  const [confirmReset, setConfirmReset] = useState(false);
  const [reviewUnavailable, setReviewUnavailable] = useState(false);
  const [quarantineSnapshot, setQuarantineSnapshot] = useState<JournalEntry[] | null>(null);
  const [replacementSeen, setReplacementSeen] = useState(() => {
    if(surface)return false;
    try { return profileReplacementPending(); } catch { return false; }
  });
  useEffect(() => {
    if(surface)return;
    const inspect = () => {
      try { if (profileReplacementPending()) setReplacementSeen(true); } catch { /* Existing unavailable screen handles unreadable storage. */ }
    };
    const changed = (event: StorageEvent) => {
      if (event.key === PROFILE_REPLACEMENT_MARKER_KEY || event.key === null) inspect();
    };
    inspect();
    window.addEventListener('storage', changed);
    return () => window.removeEventListener('storage', changed);
  }, [surface]);
  if (!surface && replacementSeen) return <ReplacementRecoveryPanel
    disabled={isSaving || pendingResult !== null || journalEntries.length > 0}
    onResolved={onReload} exportSession={<RecoveryExportButton profile={profile} pendingResult={pendingResult}/>}/>;
  const rewardBlocked = status === 'unavailable' && writeIssue === 'reward-arithmetic';
  const title = rewardBlocked ? 'НАГРАДА ОЖИДАЕТ ВОССТАНОВЛЕНИЯ' : status === 'checking' ? 'ПРОВЕРЯЕМ СОХРАНЕНИЕ' : status === 'pending-result' ? 'ТРЕНИРОВКА ОЖИДАЕТ ВОССТАНОВЛЕНИЯ' : status === 'conflict' ? 'СОХРАНЕНИЕ ИЗМЕНИЛОСЬ'
    : status === 'recovery-required' ? 'ПРОГРЕСС НУЖНО ВОССТАНОВИТЬ' : 'НЕ УДАЛОСЬ СОХРАНИТЬ';
  const ambiguousRewards = status === 'recovery-required' && profile.creditedWorkoutIds === null;
  return <main className="storage-recovery" data-storage-status={status} data-write-issue={writeIssue??undefined}
    data-recovery-reason={ambiguousRewards ? 'reward-identities' : rewardBlocked ? 'reward-arithmetic' : undefined}>
    <section className="storage-panel" aria-labelledby="storage-title">
      <span className="section-index">BODYFORGE / ЗАЩИТА ПРОГРЕССА</span>
      <h1 id="storage-title">{title}</h1>
      <p role={status === 'checking' ? 'status' : 'alert'}>{status === 'checking'
        ? 'Проверяем локальный журнал и незавершённые результаты перед открытием прогресса.'
        : status === 'pending-result'
        ? 'Найден результат, который нельзя автоматически применить к текущему бойцу или этажу, либо журнал повреждён. Исходные данные сохранены. Экспортируй их для разбора: награда не переносится другому бойцу или на следующий этаж.'
        : status === 'conflict'
        ? writeIssue === 'stale-revision'
          ? 'Данные кошелька расходятся с последним подтверждением браузера. Запись приостановлена. Проверь сохранение при повторном открытии.'
          : 'Другая вкладка изменила прогресс. Текущая тренировка остановлена: старые данные не перезаписали новый результат.'
        : status === 'recovery-required'
          ? ambiguousRewards
            ? 'Баланс и профиль прочитаны, но список уже зачтённых тренировок повреждён. Начисления и изменения прогресса приостановлены, чтобы не выдать награду повторно. Исходные данные не удалены: экспортируй их перед восстановлением.'
            : 'В браузере уже есть сохранение, которое не удалось прочитать. Оно не удалено. Не создаём нового бойца поверх старого.'
          : rewardBlocked
            ? 'Награда не начислена: при текущем балансе нельзя безопасно добавить опыт или монеты за один из результатов. Не изменяй баланс вручную и не очищай данные браузера. Экспортируй данные для восстановления; повторная проверка не исправляет сам баланс.'
          : writeIssue === 'retired'
            ? 'Прежний маршрут сохранения закрыт. Эта вкладка не может записывать в старый кошелёк. Если есть несохранённый результат, экспортируй его перед повторным открытием игры. Не очищай данные браузера.'
          : writeIssue === 'authority-unknown'
            ? 'Не удалось подтвердить, что старое хранилище ещё доступно для записи. Запись остановлена. Экспортируй несохранённые данные и проверь состояние при повторном открытии игры.'
          : writeIssue === 'unsupported'
            ? 'Этот адрес или браузер не поддерживает безопасное сохранение между вкладками. Открой приложение по HTTPS в современном браузере; на компьютере можно использовать localhost. Изменения пока только в памяти страницы: сохрани их через экспорт.'
            : writeIssue === 'timeout'
              ? 'Сохранение занято. Когда текущая операция завершится, нажми «Повторить сохранение». Оставь страницу открытой. Данные для восстановления можно экспортировать.'
              : journalEntries.length
                ? 'Результат находится в локальном журнале, но обработка не завершена. Повтори сохранение или экспортируй данные. Не очищай данные браузера до завершения восстановления.'
                : pendingResult
                  ? 'Браузер не подтвердил запись журнала. Результат пока только в памяти этой страницы. Не закрывай её до повторного сохранения или экспорта.'
              : 'Браузер не подтвердил запись прогресса. Новые изменения пока находятся только в памяти этой страницы. Не закрывай её до повторного сохранения или экспорта.'}</p>
      {isSaving && <p role="status">Ожидаем безопасную запись. Не закрывай страницу.</p>}
      {ambiguousRewards && <p>Прочитанный баланс: <strong data-recovery-xp={profile.xp}>{profile.xp.toLocaleString('ru-RU')} XP</strong>
        {' · '}<strong data-recovery-coins={profile.coins}>{profile.coins.toLocaleString('ru-RU')} монет</strong>.</p>}
      {status === 'recovery-required' && <>
        <button type="button" className="forge-solid-button" data-action="restore-backup" disabled={!backupAvailable || isSaving}
          onClick={() => onRecover('backup')}>ВОССТАНОВИТЬ РЕЗЕРВНУЮ КОПИЮ</button>
        <p>{backupAvailable ? 'Копия проверена. Она может быть на одно действие старше последнего результата.' : 'Проверенной резервной копии пока нет.'}</p>
        {surface?.allowFreshRecovery!==false && (!confirmReset ? <button type="button" data-action="request-fresh" onClick={() => setConfirmReset(true)}>Начать заново…</button> :
          <div role="group" aria-label="Подтверждение нового профиля">
            <p>Текущий игровой прогресс будет заменён пустым. Неисправный исходник сохраняется отдельно в этом браузере для разбора.</p>
            <button type="button" data-action="confirm-fresh" onClick={() => { setConfirmReset(false); onRecover('empty'); }}>Подтверждаю новый профиль</button>
            <button type="button" onClick={() => setConfirmReset(false)}>Отмена</button>
          </div>)}
      </>}
      {status === 'conflict' && <>
        <button type="button" className="forge-solid-button" data-action="load-latest" onClick={onReload}>ОТКРЫТЬ АКТУАЛЬНОЕ СОХРАНЕНИЕ</button>
        <p>Несохранённые изменения этой вкладки не объединяются автоматически. Их можно экспортировать перед открытием актуального профиля.</p>
      </>}
      {!surface && writeIssue === 'stale-revision' && pendingResult &&
        <PendingLegacyRevisionReview key={pendingResult.sessionId} disabled={isSaving} onConfirmed={onReload}/>}
      {!surface && writeIssue === 'stale-revision' && !pendingResult &&
        <button type="button" data-action="review-legacy-revision" disabled={isSaving}
          onClick={() => { if (!requestLegacyRevisionRecovery()) setReviewUnavailable(true); }}>
          Проверить сохранение при повторном открытии
        </button>}
      {reviewUnavailable && <p role="alert">Повторное открытие недоступно. Сохрани данные через экспорт.</p>}
      {(status === 'unavailable' || status === 'pending-result') && <button type="button" className="forge-solid-button" data-action="retry-save" disabled={isSaving} onClick={onRetry}>{surface ? 'ПРОВЕРИТЬ И ПОВТОРИТЬ ОБРАБОТКУ' : 'ПОВТОРИТЬ СОХРАНЕНИЕ'}</button>}
      {!surface && status === 'pending-result' && <button type="button" data-action="open-current-profile" disabled={isSaving} onClick={onOpenCurrent}>Открыть текущий профиль без применения результата</button>}
      {status === 'pending-result' && journalEntries.length > 0 && (!quarantineSnapshot
        ? <button type="button" data-action="request-quarantine" disabled={isSaving} onClick={() => setQuarantineSnapshot(journalEntries.map((e) => ({ ...e })))}>Отложить эти результаты и продолжить…</button>
        : <div role="group" aria-label="Подтверждение отложенных результатов">
          <p>Отложить результатов: {quarantineSnapshot.length}. Они останутся в отдельном локальном карантине и экспорте. Награды за них не начислятся. Автоматический перенос в другого бойца или этаж не выполняется.</p>
          <button type="button" data-action="confirm-quarantine" disabled={isSaving} onClick={() => { onQuarantine(quarantineSnapshot); setQuarantineSnapshot(null); }}>Подтверждаю: сохранить отдельно и продолжить</button>
          <button type="button" disabled={isSaving} onClick={() => setQuarantineSnapshot(null)}>Отмена</button>
        </div>)}
      <RecoveryExportButton profile={profile} pendingResult={pendingResult}/>
      <small>Данные остаются у тебя. Ничего не отправляется на сервер. Экспорт — локальный JSON для сохранения и восстановления вручную.</small>
    </section>
  </main>;
}
