import { useEffect, useRef, useState } from 'react';
import { inspectLegacyRevisionRecovery } from '../lib/legacyProfileRevision';
import { reconcileLegacyProfileRevision } from '../lib/legacyWriteFence';

type Snapshot = Awaited<ReturnType<typeof inspectLegacyRevisionRecovery>>;

/** A finished workout may still belong to this document. Do not navigate or
 * discard its in-memory identity to review an independently changed wallet. */
export default function PendingLegacyRevisionReview({ disabled, onConfirmed }: { disabled: boolean; onConfirmed: () => void }) {
  const [open, setOpen] = useState(false);
  const [snapshot, setSnapshot] = useState<Snapshot | undefined>();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const active = useRef(false), flight = useRef(false);
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);

  async function review() {
    if (disabled || flight.current) return;
    flight.current = true; setOpen(true); setBusy(true); setFailed(false); setSnapshot(undefined);
    try {
      const current = await inspectLegacyRevisionRecovery();
      if (active.current) setSnapshot(current);
    } finally { flight.current = false; if (active.current) setBusy(false); }
  }
  async function confirm() {
    if (disabled || flight.current || !snapshot || snapshot.status !== 'ready' || !snapshot.primary) return;
    flight.current = true; setBusy(true); setFailed(false);
    try {
      if (await reconcileLegacyProfileRevision(snapshot.digest)) {
        if (active.current) { setOpen(false); onConfirmed(); }
        return;
      }
      const current = await inspectLegacyRevisionRecovery();
      if (active.current) { setSnapshot(current); setFailed(true); }
    } finally { flight.current = false; if (active.current) setBusy(false); }
  }

  if (!open) return <button type="button" data-action="review-pending-legacy-revision"
    disabled={disabled || busy} onClick={() => void review()}>Проверить сохранение без перезагрузки</button>;
  return <section role="group" aria-label="Проверка сохранения с ожидающей тренировкой"
    aria-busy={busy} data-pending-revision-state={snapshot?.status}>
    <p>Не закрывай и не перезагружай эту вкладку. Результат тренировки остаётся в ней. Сверь актуальный профиль; подтверждение привязывает только контрольную запись, затем повторяет безопасную обработку результата.</p>
    {snapshot === undefined ? <p role="status">Читаем сохранение…</p> : snapshot?.status === 'ready' && snapshot.primary ? <>
      <dl>
        <dt>Боец</dt><dd>{snapshot.primary.fighter || 'Без имени'}</dd>
        <dt>Опыт</dt><dd data-pending-review-xp={snapshot.primary.xp}>{snapshot.primary.xp.toLocaleString('ru-RU')} XP</dd>
        <dt>Монеты</dt><dd data-pending-review-coins={snapshot.primary.coins}>{snapshot.primary.coins.toLocaleString('ru-RU')}</dd>
        <dt>Тренировки</dt><dd>{snapshot.primary.workouts}</dd>
      </dl>
      <button type="button" data-action="confirm-pending-legacy-revision" className="forge-solid-button"
        disabled={disabled || busy} onClick={() => void confirm()}>Подтвердить и повторить обработку</button>
    </> : <p role="alert">Не удалось подтвердить читаемый профиль. Экспортируй результат, не закрывая вкладку.</p>}
    {failed && <p role="alert" data-pending-review-refused>Сохранение могло измениться. Сверь данные ещё раз; награда не начислена этим подтверждением.</p>}
    <button type="button" data-action="cancel-pending-legacy-revision" disabled={busy}
      onClick={() => { setOpen(false); setSnapshot(undefined); setFailed(false); }}>Отмена</button>
  </section>;
}
