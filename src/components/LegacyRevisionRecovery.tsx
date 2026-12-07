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

  return <main className="storage-recovery" data-entry-route="legacy-reconciliation">
    <section className="storage-panel" aria-labelledby="legacy-recovery-title" aria-busy={busy || snapshot === undefined}>
      <h1 id="legacy-recovery-title">Проверить последнее сохранение</h1>
      {snapshot === undefined ? <p role="status">Читаем сохранение…</p> : snapshot ? <>
        <p>Закрой остальные вкладки BODYFORGE и сверь данные перед возобновлением записи.</p>
        <dl>
          <dt>Боец</dt><dd>{snapshot.fighter || 'Без имени'}</dd>
          <dt>Опыт</dt><dd>{snapshot.xp.toLocaleString('ru-RU')} XP</dd>
          <dt>Монеты</dt><dd>{snapshot.coins.toLocaleString('ru-RU')}</dd>
          <dt>Тренировки в сохранении</dt><dd>{snapshot.workouts}</dd>
        </dl>
        <button type="button" className="forge-solid-button" data-action="confirm-legacy-revision"
          disabled={busy} onClick={() => void confirm()}>Использовать это сохранение</button>
      </> : <p role="alert">Текущее сохранение не удалось проверить. Данные не изменены.</p>}
      {failed && <p role="alert">Подтверждение не удалось. Данные могли измениться. Сверь значения ещё раз.</p>}
      <button type="button" data-action="cancel-legacy-revision" disabled={busy} onClick={leave}>Отмена</button>
    </section>
  </main>;
}
