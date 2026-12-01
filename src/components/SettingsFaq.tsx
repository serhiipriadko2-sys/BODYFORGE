import { lazy, Suspense, useState } from 'react';
import { ChevronDown, CircleHelp, Info } from 'lucide-react';
import type { Profile } from '../lib/progression';
import { EXERCISE_GUIDES, exerciseCameraLayout, exerciseGuide, exerciseTargetLabel, isExerciseId, type ExerciseId } from '../lib/trainingCatalog';
import type { CompletedWorkoutResult } from '../lib/workoutJournal';
import ThirdPartyNoticesPanel from './ThirdPartyNoticesPanel';
import { useProfileSurface } from '../hooks/profileSurface';

// Load the file inspector and backup exporter only when Settings is opened.
const ProgressBackupPanel = lazy(() => import('./ProgressBackupPanel'));
const OfflineReadinessPanel = lazy(() => import('./OfflineReadinessPanel'));

interface Props {
  profile: Profile;
  pendingResult: CompletedWorkoutResult | null;
  disabled: boolean;
}

/** Read-only presentation of the same guide used by the exercise catalog. */
export function CameraGuideDetails({ id }: { id: ExerciseId }) {
  const guide = exerciseGuide(id);
  const headings = ['Размещение телефона', 'Видимость в кадре', 'Исходное положение'];
  return (
    <div id="bf-help-exercise-details" data-help-exercise={guide.id}
      data-help-layout={exerciseCameraLayout(guide.id)} data-help-recognition={guide.recognition}
      data-help-target={guide.target} data-help-unit={guide.unit}>
      <div className="bf-camera-guide-status" role="status">
        <strong>{guide.name} — {guide.target} {exerciseTargetLabel(guide.id).toLocaleLowerCase('ru-RU')}</strong>
        <span>{guide.camera}</span>
        <span>{guide.recognition === 'camera-experimental'
          ? 'Экспериментальный счётчик'
          : 'Базовый счётчик приседаний'}. Независимая полевая проверка точности ещё не завершена.</span>
      </div>
      {guide.placement.map((text, index) => (
        <div className="tip-row" key={index}>
          <div className="tip-number" aria-hidden="true">{String(index + 1).padStart(2, '0')}</div>
          <div><strong>{headings[index] ?? 'Подготовка'}</strong><span>{text}</span></div>
        </div>
      ))}
      <p className="bf-camera-guide-coaching">{guide.coaching}</p>
    </div>
  );
}

/** Help and local data protection; never initiates a download without a click. */
export default function SettingsFaq({ profile, pendingResult, disabled }: Props) {
  const surface=useProfileSurface();
  const [openInspectorRequest, setOpenInspectorRequest] = useState(0);
  const [helpExercise, setHelpExercise] = useState<ExerciseId>('squat');
  return (
    <>
      <div className="forge-heading">
        <span>НАСТРОЙКИ / FAQ</span>
        <h2>ТВОИ <em>НАСТРОЙКИ</em></h2>
        <p>Ответы на частые вопросы и безопасная копия прогресса на этом устройстве.</p>
      </div>
      <div className="bf-faq-list" aria-label="Частые вопросы">
        <details className="bf-faq-item">
          <summary>Записывает ли BODYFORGE видео?</summary>
          <p>Нет. Камера используется для определения движений на устройстве. Видео не сохраняется приложением и не отправляется на сервер.</p>
        </details>
        <details className="bf-faq-item">
          <summary>Почему упражнение не засчитывается?</summary>
          <p>Проверь освещение, ракурс и видимость суставов в кадре. Новые счётчики пока экспериментальные. Выбери упражнение в справочнике ниже или на вкладке «Камера».</p>
        </details>
        <details className="bf-faq-item">
          <summary>Когда начисляются XP и монеты?</summary>
          <p>После выполнения цели и подтверждённого сохранения результата. Отмена подхода не даёт наград, повторное сохранение не должно начислять их второй раз.</p>
        </details>
        <details className="bf-faq-item" data-help-topic="backup-recovery">
          <summary>Как восстановить прогресс из копии?</summary>
          {surface ? <p>В экспериментальном контуре можно проверить файл копии; создание отдельной копии доступно только в специально подключённом тестовом хранилище. Рабочий профиль не заменяется.</p> : <>
          <p>В разделе «Сохрани своего бойца» подготовь резервную копию, скачай JSON или GZIP и проверь файл на устройстве.</p>
          <p>Просмотр файла не изменяет прогресс. Если копия совместима с текущим бойцом и журналом, появится возможность перейти к замене. Нажми «Подтвердить замену» только после сравнения данных. На экране восстановления можно оставить новую копию или вернуть прежние сохранения.</p>
          {profile.game.created && <p className="bf-goal-actions">
            <button type="button" className="bf-small-action" data-action="open-backup-inspector"
              aria-controls="progress-backup-file-checker" disabled={disabled}
              onClick={() => setOpenInspectorRequest((request) => request + 1)}>Открыть проверку копии</button>
          </p>}</>}
        </details>
        <details className="bf-faq-item" data-help-topic="device-transfer">
          <summary>Как перенести прогресс на другой телефон?</summary>
          {surface ? <p>Перенос транзакционного контура ещё не поддерживается. Не удаляй исходные данные.</p> : <>
          <p>Скачай полную резервную копию и храни её отдельно. Перенос на чистый телефон пока не поддерживается: проверка файла доступна после создания бойца, но замена требует совместимого профиля и журнала. Облачной синхронизации нет.</p>
          <p>Не удаляй данные исходного браузера, пока не проверишь полную копию и доступный способ восстановления.</p></>}
        </details>
        {surface ? <details className="bf-faq-item" data-help-topic="offline-readiness">
          <summary>Автономная игра / без интернета</summary>
          <p>Автономный режим пока недоступен для транзакционного кошелька. Сохраняй исходные данные.</p>
        </details> : <Suspense fallback={<p role="status">Загружаем автономный режим…</p>}>
          <OfflineReadinessPanel disabled={disabled || pendingResult !== null}/>
        </Suspense>}
        <ThirdPartyNoticesPanel/>
      </div>
      <section className="tips-card" aria-label="Подготовка кадра для упражнений">
        <div className="lower-card-header"><div><span className="section-index">ПЕРЕД УДАРОМ</span><h3>ПОДГОТОВЬ <em>КАДР</em></h3></div><CircleHelp size={22} aria-hidden="true"/></div>
        <label className="bf-camera-guide-label" htmlFor="bf-help-exercise">Упражнение для справки</label>
        <div className="pulse-range-control bf-camera-guide-choice">
          <select id="bf-help-exercise" value={helpExercise} aria-controls="bf-help-exercise-details"
            onChange={event => {
              if (isExerciseId(event.target.value)) setHelpExercise(event.target.value);
            }}>
            {EXERCISE_GUIDES.map(guide => <option key={guide.id} value={guide.id}>{guide.name}</option>)}
          </select>
          <ChevronDown size={16} aria-hidden="true"/>
        </div>
        <CameraGuideDetails id={helpExercise}/>
        <div className="tips-note"><Info size={16} aria-hidden="true"/><span>Это справка: выбор не запускает камеру или тренировку. Подсчёт — экспериментальная функция, он не заменяет тренера и не гарантирует оценку техники.</span></div>
      </section>
      {profile.game.created
        ? <Suspense fallback={<p role="status">Загружаем защиту прогресса…</p>}>
            {surface ? <surface.BackupPanel profile={profile} pendingResult={pendingResult} disabled={disabled}/> :
              <ProgressBackupPanel profile={profile} pendingResult={pendingResult} disabled={disabled}
                openInspectorRequest={openInspectorRequest}/>}
          </Suspense>
        : <p className="bf-settings-hint">Создай бойца на экране «Горн», чтобы сохранить его прогресс.</p>}
    </>
  );
}
