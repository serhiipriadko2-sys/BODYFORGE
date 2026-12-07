import { useEffect, useState } from 'react';
import { inspectLegacyRevisionRecovery } from '../lib/legacyProfileRevision';
import { reconcileLegacyProfileRevision } from '../lib/legacyWriteFence';
import { leaveLegacyRevisionRecovery } from '../lib/legacyRevisionRecoveryNavigation';

export default function LegacyRevisionRecovery() {
  const [snapshot, setSnapshot] = useState<Awaited<ReturnType<typeof inspectLegacyRevisionRecovery>>>();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    void inspectLegacyRevisionRecovery().then(current => { if (active) setSnapshot(current); });
    return () => { active = false; };
  }, []);

  const leave = () => {
    if (!leaveLegacyRevisionRecovery()) {
      setBusy(false);
      setFailed(true);
    }
  };
  async function confirm() {
    if (!snapshot || busy) return;
    setBusy(true);
    if (await reconcileLegacyProfileRevision(snapshot.digest)) { leave(); return; }
    setSnapshot(await inspectLegacyRevisionRecovery());
    setBusy(false);
    setFailed(true);
  }

  return <main className="storage-recovery" data-entry-route="legacy-reconciliation" data-revision-state={snapshot?.status}>
    <section className="storage-panel" aria-labelledby="legacy-recovery-title" aria-busy={busy || snapshot === undefined}>
      <h1 id="legacy-recovery-title">Проверить последнее сохранение</h1>
      {snapshot === undefined ? <p role="status">Читаем сохранение…</p> : snapshot ? <>
        <p>Закрой остальные вкладки BODYFORGE и сверь данные. Подтверждение меняет только контрольную запись браузера.</p>
        {snapshot.primary ? <dl data-revision-source="primary">
          <dt>Боец</dt><dd>{snapshot.primary.fighter || 'Без имени'}</dd>
          <dt>Опыт</dt><dd>{snapshot.primary.xp.toLocaleString('ru-RU')} XP</dd>
          <dt>Монеты</dt><dd>{snapshot.primary.coins.toLocaleString('ru-RU')}</dd>
          <dt>Тренировки в сохранении</dt><dd>{snapshot.primary.workouts}</dd>
        </dl> : snapshot.status === 'empty' ? <p>Основное сохранение и резервная копия отсутствуют. Подтверждение восстановит только контрольную запись пустого профиля.</p> : <>
          <p role="alert">Основное сохранение требует восстановления. Оно не будет заменено при подтверждении.</p>
          {snapshot.backup ? <dl data-revision-source="backup">
            <dt>Боец в проверенной копии</dt><dd>{snapshot.backup.fighter || 'Без имени'}</dd>
            <dt>Опыт копии</dt><dd>{snapshot.backup.xp.toLocaleString('ru-RU')} XP</dd>
            <dt>Монеты копии</dt><dd data-backup-coins={snapshot.backup.coins}>{snapshot.backup.coins.toLocaleString('ru-RU')}</dd>
            <dt>Тренировки в копии</dt><dd>{snapshot.backup.workouts}</dd>
          </dl> : <p>Проверенная резервная копия отсутствует.</p>}
          <p>После подтверждения вернись к обычному экрану восстановления. Выбор копии или нового профиля остаётся отдельным действием.</p>
        </>}
        <button type="button" className="forge-solid-button" data-action="confirm-legacy-revision"
          disabled={busy} onClick={() => void confirm()}>{snapshot.status === 'ready' ? 'Использовать это сохранение' : 'Подтвердить снимок для восстановления'}</button>
      </> : <p role="alert">Текущее сохранение не удалось проверить. Данные не изменены.</p>}
      {failed && <p role="alert">Подтверждение не удалось. Данные могли измениться. Сверь значения ещё раз.</p>}
      <button type="button" data-action="cancel-legacy-revision" disabled={busy} onClick={leave}>Отмена</button>
    </section>
  </main>;
}
