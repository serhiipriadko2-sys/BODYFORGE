import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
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
  const headingId = useId();
  const heading = useRef<HTMLHeadingElement>(null), trigger = useRef<HTMLButtonElement>(null);
  const requestedFocus = useRef<'heading' | 'trigger' | null>(null);
  // The initiating button disappears when the inline review opens. Restore
  // focus on explicit transitions, never on a background storage read.
  useLayoutEffect(() => {
    const target = requestedFocus.current === 'heading' ? heading.current :
      requestedFocus.current === 'trigger' ? trigger.current : null;
    if (target) { requestedFocus.current = null; target.focus(); }
  });
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);

  async function review() {
    if (disabled || flight.current) return;
    requestedFocus.current = 'heading';
    flight.current = true; setOpen(true); setBusy(true); setFailed(false); setSnapshot(undefined);
    try {
      const current = await inspectLegacyRevisionRecovery();
      if (active.current) setSnapshot(current);
    } finally { flight.current = false; if (active.current) setBusy(false); }
  }
  async function confirm() {
    if (disabled || flight.current || !snapshot || snapshot.status !== 'ready' || !snapshot.primary) return;
    requestedFocus.current = 'heading';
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

  if (!open) return <button ref={trigger} type="button" data-action="review-pending-legacy-revision"
    disabled={disabled || busy} onClick={() => void review()}>Проверить сохранение без перезагрузки</button>;
  return <section role="group" aria-labelledby={headingId} data-pending-revision-state={snapshot?.status}>
    <h2 id={headingId} ref={heading} tabIndex={-1} data-pending-review-heading>Проверка сохранения с ожидающей тренировкой</h2>
    <p role="status" aria-atomic="true">{busy ? snapshot === undefined ? 'Читаем сохранение…' : 'Проверяем подтверждение…' :
      snapshot?.status === 'ready' && snapshot.primary ? 'Снимок готов к сверке.' : 'Проверка снимка завершена.'}</p>
    <p>Не закрывай и не перезагружай эту вкладку. Результат тренировки остаётся в ней. Сверь актуальный профиль; подтверждение привязывает только контрольную запись, затем повторяет безопасную обработку результата.</p>
    {snapshot === undefined ? null : snapshot?.status === 'ready' && snapshot.primary ? <>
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
      onClick={() => { requestedFocus.current = 'trigger'; setOpen(false); setSnapshot(undefined); setFailed(false); }}>Отмена</button>
  </section>;
}
