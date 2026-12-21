import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  Activity, ArrowRight, CameraOff, Check, ChevronDown, ChevronRight,
  CircleHelp, Clock3, Coins, Dumbbell, Flame, Info,
  Hammer, Medal, Play, RotateCcw, ShieldCheck, Smartphone, Target,
  Trophy, Volume2, VolumeX, WifiOff, X, Zap, UserRound,
} from 'lucide-react';
import type { PoseLandmarker } from '@mediapipe/tasks-vision';
import GameAvatar from './components/GameAvatar';
import FighterLevelProgress from './components/FighterLevelProgress';
import ForgeQuickDeck from './components/ForgeQuickDeck';
import SettingsFaqBoundary from './components/SettingsFaqBoundary';

const ProgressPulseBoard = lazy(() => import('./components/ProgressPulseBoard'));
const SettingsFaq = lazy(() => import('./components/SettingsFaq'));
const StepsBoard = lazy(() => import('./components/StepsBoard'));
import { useAvatarLook } from './hooks/useAvatarLook';
import AppearancePanel from './components/AppearancePanel';
import BrandMark from './components/BrandMark';
import Avatar from './components/Avatar';
import ForgeGlyph from './components/ForgeGlyph';

import { canStartCameraExercise, exerciseCameraLayout, exerciseGuide, exerciseTargetLabel, type ExerciseId } from './lib/trainingCatalog';
import { ExerciseMotionCounter, exerciseMetric } from './lib/exerciseCounter';
import './trainingExperience.css';
import { runtimeDiagnostics } from './lib/runtimeDiagnostics';
const StorageRecovery = lazy(() => import('./components/StorageRecovery'));
const ResultQuarantineNotice = lazy(() => import('./components/StorageRecovery').then(module => ({ default: module.ResultQuarantineNotice })));
import './recovery.css';
import { useProfileStorage } from './hooks/useProfileStorage';
import { withTimeout } from './lib/withTimeout';
import { createPinnedPoseModel } from './lib/poseModelIntegrity';
import { DailyBoard, FighterSetup, ForgeStudio, OnlineBoard, TowerBoard } from './components/ForgeWorld';
import {
  buyOrEquipOutfit, canClaimQuest, claimLogin, createFighter, ghostRepetitions, freezeGhostOpponent, ghostRaceOutcome,
  localDay, nextTowerFloor, TOWER_FLOORS, upgradeMuscle, upgradeMuscleZone,
  type BodyBuild, type GhostOpponent, type Muscle, type Outfit, type WorkoutMode,
} from './lib/game';
import { usesV31, zonePurchasesEnabled } from './lib/referenceV31';
import { investmentSummary, zoneLevelsForDisplay, zonesReviewEnabled, type MuscleZone } from './lib/muscleZones';
import {
  getProfileTotals, COIN_REWARD, formatTime, getLevel,
  getLevelProgress, getRank, loadProfileState, sameQuestProfile, TARGET_REPS, XP_REWARD, type Profile,
} from './lib/progression';
import { readActivityHistory, type ActivityHistoryIndex } from './lib/activityHistory';
import { readProfileEpoch } from './lib/profileEpoch';
import { claimQuestWithFreshHistory, isCurrentQuestClaimSurface } from './lib/questClaim';
import { useProfileSurface } from './hooks/profileSurface';
import type { CompletedWorkoutResult, WorkoutSession } from './lib/workoutJournal';
import { formatWorkoutRewardCopy, summarizeWorkoutReward } from './lib/workoutReceipt';
import { SquatCounter, StableKneeTracker, type CounterSnapshot, type PosePoint } from './lib/squatCounter';
import {
  cameraDeviceOptions, cameraOrientation, readCameraZoom, exerciseCameraConstraints,
  verifyCameraSelection, cameraSelectionFeedback,
  applyCameraZoom, widenSelfie, DEFAULT_CAMERA, VideoFrameGate, CameraFrameWatchdog,
  type CameraDeviceOption, type CameraOrientation, type CameraSource, type CameraZoom,
  type CameraSelectionVerification,
} from './lib/camera';
import { PoseGuidanceTracker, type PoseGuidance } from './lib/poseGuidance';
import { ExerciseFramingTracker } from './lib/exerciseFraming';
import { WorkoutWakeLock } from './lib/workoutWakeLock';
import { deriveWorkoutHud, deriveCompletionHud } from './lib/workoutHud';

// Train-only panels stay out of the first mobile download.
const CameraControls = lazy(() => import('./components/CameraControls'));
const ExerciseCatalog = lazy(() => import('./components/ExerciseCatalog').then(({ ExerciseCatalog }) => ({ default: ExerciseCatalog })));
const RuntimeDiagnosticsPanel = lazy(() => import('./components/RuntimeDiagnosticsPanel'));

type Mode = 'idle' | 'loading' | 'active' | 'complete' | 'error';
const SCREEN_LABELS = {
  dashboard: 'Горн',
  challenge: 'Камера',
  forge: 'Герой',
  tower: 'Башня',
  online: 'Онлайн',
  settings: 'Настройки и FAQ',
} as const;
type Screen = keyof typeof SCREEN_LABELS;

// The compact desktop rail hides visual labels with CSS. One text source
// preserves both the visible label and the browser-computed accessible name.
const DESKTOP_NAV_LABELS: Record<Screen, string> = {
  ...SCREEN_LABELS,
  challenge: 'Тренировка',
  forge: 'Персонаж',
  settings: 'Настройки / FAQ',
};

const WASM_URL = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.1.1/wasm';
const MODEL_URL = 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task';
const FIRST_SNAPSHOT: CounterSnapshot = {
  count: 0, phase: 'calibrate', feedback: 'stand', angle: null,
  counted: false, calibrated: false, calibrationRemainingMs: null, standingAngle: null, depthTarget: null,
  returnTarget: null, lowestAngle: null,
};

function getCameraPreflight() {
  if (!window.isSecureContext) return {
    title: 'КАМЕРА ТРЕБУЕТ HTTPS',
    detail: 'Открой приложение по защищённому HTTPS-адресу, чтобы запустить тренировку с камерой.',
  };
  if (typeof navigator.mediaDevices?.getUserMedia !== 'function') return {
    title: 'КАМЕРА НЕДОСТУПНА В ЭТОМ БРАУЗЕРЕ',
    detail: 'Открой BODYFORGE в другом браузере с поддержкой камеры. Остальные разделы доступны здесь.',
  };
  return null;
}

function cameraErrorMessage(error: unknown): string {
  const name = error instanceof DOMException ? error.name : '';
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') return 'Доступ к камере запрещён. Разреши камеру в настройках браузера и попробуй ещё раз.';
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') return 'Камера не найдена. Подключи камеру или открой страницу на телефоне.';
  if (name === 'TimeoutError') return 'Камера или модель слишком долго не отвечает. Проверь разрешение и соединение, затем повтори попытку.';
  if (name === 'NotReadableError') return 'Камеру сейчас использует другое приложение. Закрой его и попробуй снова.';
  if (name === 'DataError') return 'Проверка целостности модели распознавания не пройдена. Обнови приложение и повтори попытку.';
  if (name === 'NetworkError') return 'Модуль распознавания не загрузился. Проверь интернет и обнови приложение.';
  if (name === 'OverconstrainedError') return 'Выбранный объектив или его настройки не поддерживаются. Выбери другую камеру.';
  return error instanceof Error ? `Не удалось запустить распознавание: ${error.message}` : 'Не удалось запустить камеру. Проверь соединение и разрешения.';
}

function playRepCue(audio: AudioContext | null, finalRep: boolean): void {
  if (!audio || audio.state !== 'running') return;
  try {
    const frequencies = finalRep ? [784, 1047] : [880];
    frequencies.forEach((frequency, index) => {
      const begins = audio.currentTime + index * 0.14;
      const tone = audio.createOscillator();
      const volume = audio.createGain();
      tone.type = 'sine';
      tone.frequency.setValueAtTime(frequency, begins);
      volume.gain.setValueAtTime(0.0001, begins);
      volume.gain.exponentialRampToValueAtTime(0.08, begins + 0.015);
      volume.gain.exponentialRampToValueAtTime(0.0001, begins + 0.11);
      tone.connect(volume);
      volume.connect(audio.destination);
      tone.start(begins);
      tone.stop(begins + 0.12);
    });
  } catch {
    // Missing audio support must never interrupt pose counting or rewards.
  }
}

function drawSkeleton(canvas: HTMLCanvasElement | null, video: HTMLVideoElement, points: PosePoint[] | undefined, mirrored = true) {
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const width = video.videoWidth;
  const height = video.videoHeight;
  if (width === 0 || height === 0) return;
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
  ctx.clearRect(0, 0, width, height);
  if (!points) return;
  ctx.save();
  if (mirrored) { ctx.translate(width, 0); ctx.scale(-1, 1); }
  ctx.lineWidth = Math.max(3, width / 240);
  ctx.lineCap = 'round';
  const segments = [[11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24], [23, 24], [23, 25], [25, 27], [24, 26], [26, 28]];
  for (const [a, b] of segments) {
    const one = points[a];
    const two = points[b];
    if (!one || !two || (one.visibility ?? 1) < 0.4 || (two.visibility ?? 1) < 0.4) continue;
    ctx.strokeStyle = '#ff9854';
    ctx.beginPath();
    ctx.moveTo(one.x * width, one.y * height);
    ctx.lineTo(two.x * width, two.y * height);
    ctx.stroke();
  }
  for (const index of [11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28]) {
    const point = points[index];
    if (!point || (point.visibility ?? 1) < 0.4) continue;
    ctx.beginPath();
    ctx.fillStyle = '#ffe2c2';
    ctx.arc(point.x * width, point.y * height, Math.max(4, width / 180), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <div className="brand" aria-label="BODYFORGE">
      <div className="brand-symbol"><BrandMark size={34} /></div>
      {!compact && <div className="brand-copy"><strong>BODY<span>FORGE</span></strong><small>ДВИЖЕНИЕ СОЗДАЁТ ФОРМУ</small></div>}
    </div>
  );
}

function CounterCircle({ count, active, target, label }: { count: number; active: boolean; target: number; label: string }) {
  const progress = Math.min(1, count / target);
  const radius = 68;
  const circumference = 2 * Math.PI * radius;
  return (
    <div className={`counter-circle${active ? ' counter-circle-active' : ''}`}>
      <svg viewBox="0 0 180 180" aria-hidden="true">
        <circle cx="90" cy="90" r={radius} fill="none" stroke="#50392c" strokeWidth="7" />
        <circle cx="90" cy="90" r={radius} fill="none" stroke="#ff8641" strokeWidth="7" strokeLinecap="round"
          strokeDasharray={circumference} strokeDashoffset={circumference * (1 - progress)} transform="rotate(-90 90 90)" />
        <circle cx="90" cy="90" r="55" stroke="#ffad6b" strokeOpacity=".09" strokeWidth="1" strokeDasharray="3 7" fill="none" />
      </svg>
      <div className="counter-inner"><span className="counter-number">{count}</span><span className="counter-divider" /><span className="counter-target">/ {target}</span><small>{label}</small></div>
    </div>
  );
}

type ProfileStorageUi=Omit<ReturnType<typeof useProfileStorage>,'recover'|'retry'|'quarantine'|'reload'|'openCurrent'> & {
  /** Transactional surfaces expose their CAS revision; legacy storage does not. */
  revision?: string | null;
  recover:(source:'backup'|'empty')=>unknown;
  retry:()=>unknown;
  quarantine:(expected:Parameters<ReturnType<typeof useProfileStorage>['quarantine']>[0])=>unknown;
  reload:()=>unknown;
  openCurrent:()=>unknown;
};
function App() {
  const storage=useProfileStorage();
  return <AppView storage={storage}/>;
}
/** Shared screen composition. The normal entry still selects legacy storage. */
export function AppView({storage}:{storage:ProfileStorageUi}) {
  const { profile, setProfile, status: storageStatus, backupAvailable, writeIssue, isSaving: storageSaving, pendingResult, completionPhase, journalEntries, quarantined, quarantine,
    revision: storageRevision, beginWorkout, completeWorkout, openCurrent, retry: retryStorage, recover: recoverStorage, reload: reloadStorage } = storage;
  const surface = useProfileSurface();
  const [questClaimPending, setQuestClaimPending] = useState(false);
  const isSaving = storageSaving || questClaimPending;
  const profileRef = useRef(profile);
  profileRef.current = profile;
  const storageRevisionRef = useRef<string | null>(storageRevision ?? null);
  storageRevisionRef.current = storageRevision ?? null;
  const storageStatusRef = useRef(storageStatus);
  storageStatusRef.current = storageStatus;
  const storageSavingRef = useRef(storageSaving);
  storageSavingRef.current = storageSaving;
  const questClaimController = useRef<AbortController | null>(null);
  const questClaimGeneration = useRef(0);
  const { look: avatarLook, readStatus: avatarLookStatus, message: avatarLookMessage, update: updateAvatarLook } = useAvatarLook();
  const [mode, setMode] = useState<Mode>('idle');
  const keepScreenAwake = mode === 'loading' || mode === 'active';
  // Keep the phone awake during the camera workout when the browser permits it.
  // The optional lock never controls counting, permissions, or reward storage.
  useEffect(() => {
    const wake = new WorkoutWakeLock(() => {
      if (!window.isSecureContext || !navigator.wakeLock?.request) {
        return Promise.reject(new Error('Screen Wake Lock unavailable'));
      }
      return navigator.wakeLock.request('screen');
    });
    const refresh = () => wake.setEnabled(keepScreenAwake && !document.hidden);
    refresh();
    document.addEventListener('visibilitychange', refresh);
    return () => {
      document.removeEventListener('visibilitychange', refresh);
      wake.setEnabled(false);
    };
  }, [keepScreenAwake]);
  const [snapshot, setSnapshot] = useState<CounterSnapshot>(FIRST_SNAPSHOT);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [error, setError] = useState('');
  const [lastResultMs, setLastResultMs] = useState<number | null>(null);
  const [section, setSection] = useState<Screen>(() => usesV31() && location.hash === '#forge' ? 'forge' : 'dashboard');
  const mainContentRef = useRef<HTMLElement>(null);
  const previousScreenRef = useRef<Screen>(section);
  useLayoutEffect(() => {
    const changed = previousScreenRef.current !== section;
    previousScreenRef.current = section;
    // A real screen change moves keyboard/screen-reader context to the new
    // main landmark. Never steal focus at mount, during data updates, when
    // reselecting a tab, or from the separate storage recovery screen.
    if (changed && storageStatus === 'ready') {
      mainContentRef.current?.focus({ preventScroll: true });
    }
  }, [section, storageStatus]);
  const [recordsExpanded, setRecordsExpanded] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [videoOrientation, setVideoOrientation] = useState<CameraOrientation>('unknown');
  const [cameraSource, setCameraSource] = useState<CameraSource>(DEFAULT_CAMERA);
  const [cameraVerification, setCameraVerification] = useState<CameraSelectionVerification>('unverified');
  const [cameraDevices, setCameraDevices] = useState<CameraDeviceOption[]>([]);
  const [cameraZoom, setCameraZoom] = useState<CameraZoom | null>(null);
  const [cameraBusy, setCameraBusy] = useState(false);
  const [cameraMirrored, setCameraMirrored] = useState(true);
  const [frameStalled, setFrameStalled] = useState(false);
  const [cameraMessage, setCameraMessage] = useState('');
  const [cameraModuleUnavailable, setCameraModuleUnavailable] = useState(false);
  const [showFullFrame, setShowFullFrame] = useState(true);
  const [workoutMode, setWorkoutMode] = useState<WorkoutMode>('training');
  const [previewExercise, setPreviewExercise] = useState<ExerciseId>('squat');
  const [activeExercise, setActiveExercise] = useState<ExerciseId>('squat');
  const [ghostOpponent, setGhostOpponent] = useState<GhostOpponent | null>(null);
  const [today, setToday] = useState(() => new Date());
  const observedDay = useRef(localDay(today));
  // A daily reward must unlock after local midnight even if the app stays open.
  useEffect(() => {
    const refresh = () => {
      const now = new Date();
      const nextDay = localDay(now);
      // Keep the previously observed calendar key: reformatting the old Date
      // after a timezone change can hide a real change of the displayed day.
      if (observedDay.current !== nextDay) {
        observedDay.current = nextDay;
        setToday(now);
      }
    };
    const timer = window.setInterval(refresh, 30000);
    const visible = () => { if (!document.hidden) refresh(); };
    document.addEventListener('visibilitychange', visible);
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', visible); };
  }, []);

  // Quest rewards use the verified full-history projection, including settled
  // receipts outside the last-60 display rows. Pending or failed reads stay
  // ineligible rather than granting from a partial wallet snapshot.
  const [questHistory, setQuestHistory] = useState<{
    profile: Profile; value: ActivityHistoryIndex;
  } | null>(null);
  useEffect(() => {
    setQuestHistory(null);
    if (storageStatus !== 'ready' || isSaving) return;
    let controller: AbortController | undefined;
    const refresh = () => {
      controller?.abort();
      setQuestHistory(null);
      if (storageStatus !== 'ready' || isSaving) return;
      const request = new AbortController();
      controller = request;
      const read = surface ? surface.readActivity : readActivityHistory;
      void Promise.resolve().then(() => read(profile, request.signal)).then(value => {
        if (!request.signal.aborted) setQuestHistory({ profile, value });
      }, () => {
        // The null state is the fail-closed quest eligibility state.
      });
    };
    const visible = () => { if (!document.hidden) refresh(); };
    refresh();
    window.addEventListener('focus', visible);
    document.addEventListener('visibilitychange', visible);
    return () => {
      controller?.abort();
      window.removeEventListener('focus', visible);
      document.removeEventListener('visibilitychange', visible);
    };
  }, [profile, surface, storageStatus, storageRevision, isSaving, journalEntries]);

  // A claim owns a generation as well as an AbortController. Invalidating the
  // generation prevents an old read from clearing or paying a newer profile's
  // eligibility, even if a custom surface resolves after its signal is aborted.
  useLayoutEffect(() => {
    questClaimGeneration.current += 1;
    questClaimController.current?.abort();
  }, [profile, surface, journalEntries, storageStatus, storageRevision, storageSaving]);
  useEffect(() => () => questClaimController.current?.abort(), []);

  const [trackingSide, setTrackingSide] = useState<'left' | 'right' | null>(null);
  const [poseFound, setPoseFound] = useState(false);
  const [poseGuidance, setPoseGuidance] = useState<PoseGuidance>(() => new PoseGuidanceTracker().reset());

  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioRef = useRef<AudioContext | null>(null);
  const landmarkerRef = useRef<PoseLandmarker | null>(null);
  const modelDownloadRef = useRef<AbortController | null>(null);
  const frameRef = useRef<number | null>(null);
  const scanRef = useRef<((time: number) => void) | null>(null);
  const switchingRef = useRef(false);
  const zoomBusyRef = useRef(false);
  const counterRef = useRef(new SquatCounter());
  const motionRef = useRef<ExerciseMotionCounter | null>(null);
  const activeExerciseRef = useRef<ExerciseId>('squat');
  const splitsRef = useRef<number[]>([]);
  const kneeTrackerRef = useRef(new StableKneeTracker());
  const poseGuidanceRef = useRef(new PoseGuidanceTracker());
  const exerciseFramingRef = useRef(new ExerciseFramingTracker());
  const startedAtRef = useRef<number | null>(null);
  // Plank hold time restart with its own calibration. The other exercise
  // timers deliberately continue across camera recalibration.
  const plankStartedAtRef = useRef<number | null>(null);
  const aliveRef = useRef(false);
  const requestIdRef = useRef(0);
  const videoFramesRef = useRef(new VideoFrameGate());
  const captureRequestedRef = useRef(false);
  const frameWatchdogRef = useRef(new CameraFrameWatchdog());
  const stallReportedRef = useRef(false);
  const mirroredRef = useRef(true);
  const workoutSessionRef = useRef<WorkoutSession | null>(null);
  const streamCleanupRef = useRef<(() => void) | null>(null);



  const invalidateObservation = useCallback(() => {
    setFrameStalled(false);
    // Lens metadata, mute and resize do not constitute a new video image.
    const video = videoRef.current;
    videoFramesRef.current.discard(video?.currentTime ?? Number.NaN, video?.videoWidth, video?.videoHeight);
    const canvas = canvasRef.current;
    canvas?.getContext('2d')?.clearRect(0, 0, canvas.width, canvas.height);
    frameWatchdogRef.current.reset();
    stallReportedRef.current = false;
    kneeTrackerRef.current.reset();
    const resetPose = poseGuidanceRef.current.reset();
    setPoseGuidance(activeExerciseRef.current === 'squat'
      ? resetPose : exerciseFramingRef.current.reset(activeExerciseRef.current));
    setTrackingSide(null);
    setPoseFound(false);
    if (activeExerciseRef.current === 'plank') {
      plankStartedAtRef.current = null;
      setElapsedMs(0);
    }
    setSnapshot(activeExerciseRef.current === 'squat'
      ? counterRef.current.recalibrate()
      : motionRef.current?.recalibrate().snapshot ?? FIRST_SNAPSHOT);
  }, []);

  const stopCapture = useCallback(() => {
    captureRequestedRef.current = false;
    aliveRef.current = false;
    setFrameStalled(false);
    switchingRef.current = false;
    zoomBusyRef.current = false;
    setCameraBusy(false);
    frameWatchdogRef.current.reset();
    stallReportedRef.current = false;
    requestIdRef.current++;
    modelDownloadRef.current?.abort();
    modelDownloadRef.current = null;
    if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
    frameRef.current = null;
    scanRef.current = null;
    streamCleanupRef.current?.();
    streamCleanupRef.current = null;
    videoFramesRef.current.reset();
    for (const track of streamRef.current?.getTracks() ?? []) track.stop();
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    landmarkerRef.current?.close();
    landmarkerRef.current = null;
    const canvas = canvasRef.current;
    canvas?.getContext('2d')?.clearRect(0, 0, canvas.width, canvas.height);
  }, []);

  const interruptCapture = useCallback((message: string) => {
    stopCapture();
    setError(message);
    setMode('error');
  }, [stopCapture]);

  useEffect(() => {
    const leave = () => {
      if (!captureRequestedRef.current) return;
      interruptCapture('Приложение ушло в фон. Камера остановлена без награды. Начни испытание заново.');
    };
    const visibility = () => { if (document.hidden) leave(); };
    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('pagehide', leave);
    return () => {
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('pagehide', leave);
    };
  }, [interruptCapture]);

  useEffect(() => {
    if (storageStatus !== 'ready' && captureRequestedRef.current) {
      interruptCapture('Сохранение недоступно или изменилось. Камера остановлена, чтобы не потерять прогресс.');
    }
  }, [storageStatus, interruptCapture]);

  const refreshCameraDevices = useCallback(async () => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      setCameraDevices(cameraDeviceOptions(devices));
    } catch {
      // Some browsers expose only the current camera or hide device labels until permission.
    }
  }, []);

  useEffect(() => {
    void refreshCameraDevices();
    const media = navigator.mediaDevices;
    if (!media?.addEventListener) return;
    const changed = () => { void refreshCameraDevices(); };
    media.addEventListener('devicechange', changed);
    return () => media.removeEventListener('devicechange', changed);
  }, [refreshCameraDevices]);

  /** Single ownership point for camera tracks, shared by start and hot-switch.
   * Never trust deviceId to exist until the browser actually opens the stream. */
  const connectCamera = useCallback(async (source: CameraSource, requestId: number): Promise<MediaStream> => {
    const stream = await withTimeout(navigator.mediaDevices.getUserMedia(exerciseCameraConstraints(source)), 20000, 'Camera permission timeout',
      (lateStream) => lateStream.getTracks().forEach((track) => track.stop()));
    if (requestId !== requestIdRef.current) {
      stream.getTracks().forEach((track) => track.stop());
      throw new DOMException('Camera request cancelled', 'AbortError');
    }
    const video = videoRef.current;
    if (!video) {
      stream.getTracks().forEach((track) => track.stop());
      throw new Error('Не найден видеоплеер');
    }
    try {
      const track = stream.getVideoTracks()[0];
      if (!track) throw new DOMException('No video track', 'NotFoundError');
      if (track.readyState !== 'live') throw new DOMException('Video track ended', 'NotReadableError');
      streamRef.current = stream;
      // Own disconnect/revoke from acquisition, not only after video.play().
      // A pending playback promise must not keep an ended camera attached.
      const ownsStream = () => requestId === requestIdRef.current && streamRef.current === stream;
      const ended = () => {
        if (ownsStream()) interruptCapture('Камера отключилась во время испытания. Проверь её и начни заново.');
      };
      track.addEventListener('ended', ended);
      streamCleanupRef.current = () => track.removeEventListener('ended', ended);
      video.srcObject = stream;
      await withTimeout(video.play(), 12000, 'Video playback timeout');
      if (!ownsStream()) {
        throw new DOMException('Camera request cancelled', 'AbortError');
      }
      await widenSelfie(track, source);
      if (!ownsStream()) throw new DOMException('Camera request cancelled', 'AbortError');
      // stop() does not emit ended; also reject a silently ended track.
      if (track.readyState !== 'live') throw new DOMException('Video track ended', 'NotReadableError');
      setVideoOrientation(cameraOrientation(video.videoWidth, video.videoHeight));
      videoFramesRef.current.resetSource();
      {
        // Track settings are optional device metadata. A privacy-restricted
        // browser must not lose an otherwise working workout if this throws.
        let settings: MediaTrackSettings = {};
        try { settings = track.getSettings() ?? {}; } catch { /* Keep capture alive. */ }
        setCameraVerification(verifyCameraSelection(source, settings));
        const facing = settings.facingMode;
        const mirrored = facing === 'user' || (facing !== 'environment' && source.kind === 'facing' && source.value === 'user');
        mirroredRef.current = mirrored;
        setCameraMirrored(mirrored);
        frameWatchdogRef.current.reset();
        stallReportedRef.current = false;
        const muted = () => {
          if (!ownsStream()) return;
          invalidateObservation();
          setCameraMessage('Камера временно не передаёт кадры. Засчитанные повторы сохранены.');
        };
        const resumed = () => {
          if (!ownsStream()) return;
          invalidateObservation();
          setCameraMessage('Кадры снова поступают. Вернись в исходную позу для повторной калибровки.');
        };
        const resized = () => {
          if (!ownsStream()) return;
          setVideoOrientation(cameraOrientation(video.videoWidth, video.videoHeight));
          invalidateObservation();
        };
        track.addEventListener('mute', muted);
        track.addEventListener('unmute', resumed);
        video.addEventListener('resize', resized);
        streamCleanupRef.current = () => {
          track.removeEventListener('ended', ended);
          track.removeEventListener('mute', muted);
          track.removeEventListener('unmute', resumed);
          video.removeEventListener('resize', resized);
        };
        setCameraZoom(readCameraZoom(track));
      }
      void refreshCameraDevices();
      return stream;
    } catch (error) {
      stream.getTracks().forEach((track) => track.stop());
      if (streamRef.current === stream) {
        streamCleanupRef.current?.();
        streamCleanupRef.current = null;
        streamRef.current = null;
      }
      if (video.srcObject === stream) video.srcObject = null;
      throw error;
    }
  }, [refreshCameraDevices, invalidateObservation, interruptCapture]);

  useEffect(() => () => {
    stopCapture();
    const audio = audioRef.current;
    audioRef.current = null;
    if (audio && audio.state !== 'closed') void audio.close().catch(() => {});
  }, [stopCapture]);

  useEffect(() => {
    if (mode !== 'active') return;
    const id = window.setInterval(() => {
      const startedAt = activeExerciseRef.current === 'plank'
        ? plankStartedAtRef.current : startedAtRef.current;
      if (startedAt !== null) setElapsedMs(performance.now() - startedAt);
    }, 60);
    return () => clearInterval(id);
  }, [mode]);

  // Keep the live view visible once a mobile workout starts.
  // The start button lives below the frame; without scrolling, the live count
  // may be hidden by the fixed bottom navigation.
  useEffect(() => {
    if (mode !== 'active' || !window.matchMedia('(max-width: 740px), (max-height: 560px)').matches) return;
    const frame = requestAnimationFrame(() => {
      const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      const stage = document.querySelector('.training-visual');
      if (!stage) return;
      // The initial coach may make a short screen taller than the viewport.
      // Keep the entire upper edge visible when centering would clip it.
      const compact = videoOrientation === 'portrait' || stage.getBoundingClientRect().height + 80 > window.innerHeight;
      stage.scrollIntoView({
        block: compact ? 'start' : 'center',
        behavior: reduced ? 'instant' : 'smooth',
      });
    });
    return () => cancelAnimationFrame(frame);
  }, [mode, videoOrientation]);

  const cancel = useCallback(() => {
    stopCapture();
    counterRef.current.reset();
    motionRef.current?.reset();
    kneeTrackerRef.current.reset();
    const resetPose = poseGuidanceRef.current.reset();
    setPoseGuidance(activeExerciseRef.current === 'squat'
      ? resetPose : exerciseFramingRef.current.reset(activeExerciseRef.current));
    setTrackingSide(null);
    setPoseFound(false);
    startedAtRef.current = null;
    plankStartedAtRef.current = null;
    setElapsedMs(0);
    setSnapshot(FIRST_SNAPSHOT);
    setLastResultMs(null);
    setVideoOrientation('unknown');
    setCameraZoom(null);
    setCameraMessage('');
    setWorkoutMode('training');
    setGhostOpponent(null);
    splitsRef.current = [];
    setError('');
    setMode('idle');
  }, [stopCapture]);

  const start = useCallback(async (requestedMode: WorkoutMode = 'training', explicitExercise?: ExerciseId) => {
    if (storageStatus !== 'ready' || captureRequestedRef.current) return;
    workoutSessionRef.current = null;
    setGhostOpponent(null);
    if (isSaving) {
      setError('Дождись сохранения прогресса, затем начни испытание.');
      if (mode !== 'complete') setMode('error');
      return;
    }
    if (!profile.game.created) {
      // Keep the requested camera tab open; silently navigating home made
      // first-time phone users think the exercise screen had crashed.
      setError('Перед первым испытанием создай бойца на экране «Горн». Затем вернись во вкладку «Камера».');
      setMode('error');
      return;
    }
    const preflight = getCameraPreflight();
    if (preflight) {
      setError(preflight.detail);
      setMode('error');
      return;
    }
    // Pin exactly the shadow the player selected, even if a later profile
    // reconciliation exposes another personal record.
    const opponent = requestedMode === 'ghost' ? freezeGhostOpponent(profile.game.bestGhost) : null;
    if (requestedMode === 'ghost' && !opponent) {
      setError('Сначала сохрани тренировку из 20 приседаний, чтобы создать тень.');
      setMode('error');
      return;
    }
    setGhostOpponent(opponent);
    setWorkoutMode(requestedMode);
    const exerciseId: ExerciseId = requestedMode === 'training' ? (explicitExercise ?? previewExercise) : 'squat';
    activeExerciseRef.current = exerciseId;
    setActiveExercise(exerciseId);
    motionRef.current = exerciseId === 'squat' ? null : new ExerciseMotionCounter(exerciseId);
    splitsRef.current = [];
    stopCapture();
    counterRef.current.reset();
    motionRef.current?.reset();
    kneeTrackerRef.current.reset();
    const resetPose = poseGuidanceRef.current.reset();
    setPoseGuidance(activeExerciseRef.current === 'squat'
      ? resetPose : exerciseFramingRef.current.reset(activeExerciseRef.current));
    setTrackingSide(null);
    setPoseFound(false);
    startedAtRef.current = null;
    plankStartedAtRef.current = null;
    setSnapshot(FIRST_SNAPSHOT);
    setElapsedMs(0);
    setLastResultMs(null);
    setVideoOrientation('unknown');
    setCameraZoom(null);
    setCameraMessage('');
    setCameraModuleUnavailable(false);
    setError('');

    // Start audio during the button gesture; some mobile browsers block it later.
    if (soundEnabled && typeof window.AudioContext === 'function') {
      try {
        const audio = audioRef.current ?? new window.AudioContext();
        audioRef.current = audio;
        void audio.resume().catch(() => {});
      } catch {
        // Camera counting continues silently when audio is unavailable.
      }
    }

    if (document.hidden) {
      setError('Вернись в приложение, чтобы начать испытание с камерой.');
      setMode('error');
      return;
    }
    captureRequestedRef.current = true;
    runtimeDiagnostics.startCameraSession();
    setMode('loading');
    const requestId = requestIdRef.current;
    let stream: MediaStream | null = null;
    let landmarker: PoseLandmarker | null = null;
    try {
      const session = await beginWorkout(requestedMode, exerciseId);
      if (requestId !== requestIdRef.current) return;
      if (!session) {
        stopCapture();
        setError('Не удалось подготовить сохранение тренировки. Проверь прогресс и повтори.');
        setMode('error');
        return;
      }
      workoutSessionRef.current = session;
      stream = await connectCamera(cameraSource, requestId);
      if (requestId !== requestIdRef.current) return;

      // Pose decoding is used only by workouts, never by the home/forge screens.
      // A dynamic import keeps its JavaScript outside the initial application chunk.
      let poseModule: typeof import('@mediapipe/tasks-vision');
      try {
        poseModule = await withTimeout(import('@mediapipe/tasks-vision'), 20000, 'Pose library download timeout');
      } catch (failure) {
        if (requestId !== requestIdRef.current) return;
        // Some browsers cache a failed import until the page is reloaded.
        setCameraModuleUnavailable(true);
        if (failure instanceof DOMException && failure.name === 'TimeoutError') throw failure;
        throw new DOMException('Pose module import failed', 'NetworkError');
      }
      if (requestId !== requestIdRef.current) return;
      const { FilesetResolver, PoseLandmarker } = poseModule;
      const vision = await withTimeout(FilesetResolver.forVisionTasks(WASM_URL), 30000, 'Pose runtime download timeout');
      if (requestId !== requestIdRef.current) return;
      const modelDownload = new AbortController();
      modelDownloadRef.current = modelDownload;
      const verifiedModel = createPinnedPoseModel(MODEL_URL, modelDownload.signal);
      const sharedOptions = {
        runningMode: 'VIDEO' as const,
        numPoses: 1,
        minPoseDetectionConfidence: 0.55,
        minPosePresenceConfidence: 0.55,
        minTrackingConfidence: 0.55,
      };
      try {
        landmarker = await withTimeout(PoseLandmarker.createFromOptions(vision, {
          ...sharedOptions,
          baseOptions: { modelAssetBuffer: verifiedModel.reader(), delegate: 'GPU' },
        }), 45000, 'Pose model timeout', (lateModel) => lateModel.close());
      } catch (failure) {
        if (failure instanceof DOMException && ['TimeoutError', 'DataError', 'NetworkError', 'AbortError'].includes(failure.name)) throw failure;
        if (requestId !== requestIdRef.current) return;
        landmarker = await withTimeout(PoseLandmarker.createFromOptions(vision, {
          ...sharedOptions,
          baseOptions: { modelAssetBuffer: verifiedModel.reader(), delegate: 'CPU' },
        }), 45000, 'Pose CPU model timeout', (lateModel) => lateModel.close());
      }
      if (requestId !== requestIdRef.current) {
        landmarker.close();
        return;
      }
      if (modelDownloadRef.current === modelDownload) modelDownloadRef.current = null;
      landmarkerRef.current = landmarker;
      aliveRef.current = true;
      setMode('active');

      const scan = (time: number) => {
        if (requestId !== requestIdRef.current || !aliveRef.current || !landmarkerRef.current || !videoRef.current) return;
        if (document.hidden) {
          interruptCapture('Приложение ушло в фон. Камера остановлена без награды. Начни испытание заново.');
          return;
        }
        const liveVideo = videoRef.current;
        const liveTrack = streamRef.current?.getVideoTracks()[0];
        if (!liveTrack || liveTrack.readyState !== 'live') {
          interruptCapture('Камера отключилась во время испытания. Проверь её и начни заново.');
          return;
        }
        const width = liveVideo.videoWidth, height = liveVideo.videoHeight;
        const observation = !liveTrack.muted && liveVideo.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA
          ? videoFramesRef.current.inspectObservation(liveVideo.currentTime, time, width, height)
          : 'ignored';
        if (observation === 'geometry-changed') {
          setVideoOrientation(cameraOrientation(width, height));
          invalidateObservation();
          setCameraMessage('Размер кадра изменился. Вернись в исходную позу; завершённые повторы сохранены.');
        } else if (observation === 'accepted') {
          frameWatchdogRef.current.observe(true, time);
          if (stallReportedRef.current) {
            setFrameStalled(false);
            setCameraMessage('Кадры снова поступают. Вернись в исходную позу для повторной калибровки.');
          }
          stallReportedRef.current = false;
          try {
            const inferenceStarted = performance.now();
            const result = landmarkerRef.current.detectForVideo(liveVideo, time);
            runtimeDiagnostics.recordInference(performance.now() - inferenceStarted, time);
            const points = result.landmarks[0] as PosePoint[] | undefined;
            drawSkeleton(canvasRef.current, liveVideo, points, mirroredRef.current);
            const currentId = activeExerciseRef.current;
            const ratio = width / height;
            let next: CounterSnapshot;
            if (currentId === 'squat') {
              const measured = kneeTrackerRef.current.update(points ?? [], ratio);
              setPoseGuidance(poseGuidanceRef.current.update(points, measured.angle, time));
              setTrackingSide(measured.side);
              next = counterRef.current.update(measured.angle, time, measured.side);
            } else {
              const detector = motionRef.current;
              if (!detector) throw Error('Exercise detector unavailable');
              const reading = detector.update(points ?? [], time, ratio);
              next = reading.snapshot;
              setTrackingSide(reading.side);
              // Per-exercise, debounced camera hints do not affect counting.
              setPoseGuidance(exerciseFramingRef.current.update(currentId, points, time, ratio));
            }
            setPoseFound(Boolean(points?.length));
            setSnapshot(next);
            // The counter can also enter recalibration after a long tracking
            // loss. Reset only the plank hold clock in that case; dynamic
            // exercises keep their whole-session timing and earned splits.
            if (currentId === 'plank') {
              if (!next.calibrated && plankStartedAtRef.current !== null) {
                plankStartedAtRef.current = null;
                setElapsedMs(0);
              }
              if (next.calibrated && plankStartedAtRef.current === null) plankStartedAtRef.current = time;
            } else if (next.calibrated && startedAtRef.current === null) startedAtRef.current = time;
            const target = exerciseGuide(currentId).target;
            if (next.counted) {
              if (currentId !== 'plank' && startedAtRef.current !== null)
                splitsRef.current.push(Math.max(0, time - startedAtRef.current));
              if (soundEnabled && (currentId !== 'plank' || next.count % 5 === 0 || next.count >= target))
                playRepCue(audioRef.current, next.count >= target);
            }
            if (next.count >= target) {
              const timingStartedAt = currentId === 'plank' ? plankStartedAtRef.current : startedAtRef.current;
              const durationMs = Math.max(1, time - (timingStartedAt ?? time));
              setElapsedMs(durationMs);
              setLastResultMs(durationMs);
              const session = workoutSessionRef.current;
              if (!session) throw Error('Workout session unavailable');
              // Freeze completion once, outside React's updater (StrictMode may invoke twice).
              const finishedAt = new Date();
              const completed: CompletedWorkoutResult = {
                ...session, durationMs, finishedAt: finishedAt.toISOString(),
                repetitions: currentId === 'plank' ? 0 : 20,
                ...(currentId === 'plank' ? { holdSeconds: 30 as const } : { splitsMs: [...splitsRef.current] }),
              };
              setToday(new Date());
              stopCapture();
              setMode('complete');
              void completeWorkout(completed);
              return;
            }
          } catch (failure) {
            setError(cameraErrorMessage(failure));
            stopCapture();
            setMode('error');
            return;
          }
        } else if (frameWatchdogRef.current.observe(false, time) && !stallReportedRef.current) {
          // Do NOT reset VideoFrameGate here: that would accept the same frozen
          // image as fresh on the next tick and resurrect an obsolete pose.
          stallReportedRef.current = true;
          setFrameStalled(true);
          kneeTrackerRef.current.reset();
          if (activeExerciseRef.current === 'plank') {
            plankStartedAtRef.current = null;
            setElapsedMs(0);
          }
          setSnapshot(activeExerciseRef.current === 'squat'
      ? counterRef.current.recalibrate()
      : motionRef.current?.recalibrate().snapshot ?? FIRST_SNAPSHOT);
          const resetPose = poseGuidanceRef.current.reset();
    setPoseGuidance(activeExerciseRef.current === 'squat'
      ? resetPose : exerciseFramingRef.current.reset(activeExerciseRef.current));
          setTrackingSide(null);
          setPoseFound(false);
          drawSkeleton(canvasRef.current, liveVideo, undefined, mirroredRef.current);
          setCameraMessage('Кадр камеры завис. Счётчик ждёт новое изображение; выполненные повторы сохранены.');
        }
        frameRef.current = requestAnimationFrame(scan);
      };
      scanRef.current = scan;
      frameRef.current = requestAnimationFrame(scan);
    } catch (failure) {
      if (requestId !== requestIdRef.current) {
        landmarker?.close();
        stream?.getTracks().forEach((track) => track.stop());
        return;
      }
      setError(cameraErrorMessage(failure));
      stopCapture();
      setMode('error');
    }
  }, [stopCapture, soundEnabled, profile.game, connectCamera, cameraSource, interruptCapture, storageStatus, isSaving, mode, beginWorkout, completeWorkout, previewExercise, invalidateObservation]);

  /** Zoom uses the real capture track, never CSS stretching of the skeleton. */
  const changeCameraZoom = useCallback(async (requested: number) => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track || mode !== 'active' || !cameraZoom || switchingRef.current || zoomBusyRef.current) return;
    if (!Number.isFinite(requested)) return;
    const requestId = requestIdRef.current;
    const zoom = Math.min(cameraZoom.max, Math.max(cameraZoom.min, requested));
    aliveRef.current = false;
    if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
    frameRef.current = null;
    invalidateObservation();
    zoomBusyRef.current = true;
    setCameraBusy(true);
    try {
      await withTimeout(applyCameraZoom(track, zoom, cameraSource), 8000, 'Zoom timeout');
      if (requestId !== requestIdRef.current || streamRef.current?.getVideoTracks()[0] !== track) return;
      const observed = readCameraZoom(track);
      setCameraZoom(observed);
      if (!observed) {
        setCameraMessage('Браузер не подтвердил текущий масштаб. Проверь изображение.');
        return;
      }
      if (observed.current < .95) setShowFullFrame(true);
      if (Math.abs(observed.current - zoom) > Math.max(.11, observed.step * 1.6)) {
        setCameraMessage('Браузер не применил выбранный масштаб. Показано фактическое значение.');
        return;
      }
      invalidateObservation();
      setCameraMessage('Масштаб изменён. Вернись в исходную позу. Повторы сохраняются; удержание планки начинается заново.');
    } catch (failure) {
      if (requestId !== requestIdRef.current || streamRef.current?.getVideoTracks()[0] !== track) return;
      if (failure instanceof DOMException && failure.name === 'TimeoutError') {
        interruptCapture('Камера не завершила изменение масштаба. Попытка остановлена без награды.');
        return;
      }
      const observed = readCameraZoom(track);
      setCameraZoom(observed);
      if (observed && observed.current < .95) setShowFullFrame(true);
      setCameraMessage(observed ? 'Этот масштаб недоступен в браузере телефона.'
        : 'Браузер не подтвердил текущий масштаб. Проверь изображение.');
    } finally {
      if (requestId === requestIdRef.current && streamRef.current?.getVideoTracks()[0] === track) {
        zoomBusyRef.current = false;
        setCameraBusy(false);
        invalidateObservation();
        aliveRef.current = true;
        if (scanRef.current) frameRef.current = requestAnimationFrame(scanRef.current);
      }
    }
  }, [mode, cameraZoom, cameraSource, invalidateObservation, interruptCapture]);

  /** On mobile, switching lenses releases the previous track before opening a
   * new one. The elapsed timer continues. Already-counted reps are preserved. */
  const chooseCamera = useCallback(async (nextSource: CameraSource) => {
    if (mode === 'loading' || switchingRef.current || zoomBusyRef.current) return;
    const unchanged = cameraVerification !== 'mismatch' &&
      cameraSource.kind === nextSource.kind && cameraSource.value === nextSource.value;
    if (mode !== 'active') {
      setCameraSource(nextSource);
      if (nextSource.kind === 'facing' && nextSource.value === 'user') setShowFullFrame(true);
      setCameraVerification('unverified');
      if (nextSource.kind === 'device' &&
          cameraDevices.some((device) => device.deviceId === nextSource.value && device.ultraWide)) {
        setShowFullFrame(true);
      }
      setCameraMessage('Камера будет выбрана при следующем запуске.');
      return;
    }
    if (unchanged) {
      if (nextSource.kind === 'facing' && nextSource.value === 'user') {
        setShowFullFrame(true);
        if (cameraZoom && cameraZoom.current > cameraZoom.min) await changeCameraZoom(cameraZoom.min);
      } else if (cameraZoom && cameraZoom.current < .96 && cameraZoom.min <= 1 && cameraZoom.max >= 1) {
        await changeCameraZoom(1);
      }
      return;
    }
    if (!streamRef.current || !scanRef.current) return;

    switchingRef.current = true;
    setCameraBusy(true);
    setCameraVerification('unverified');
    setCameraMessage('Переключаем объектив…');
    const requestId = requestIdRef.current;
    aliveRef.current = false;
    if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
    frameRef.current = null;
    const previousStream = streamRef.current;
    streamCleanupRef.current?.();
    streamCleanupRef.current = null;
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    previousStream.getTracks().forEach((track) => track.stop());

    const resume = (source: CameraSource) => {
      if (requestId !== requestIdRef.current) return;
      setCameraSource(source);
      invalidateObservation();
      aliveRef.current = true;
      if (scanRef.current) frameRef.current = requestAnimationFrame(scanRef.current);
    };

    try {
      const openedStream = await connectCamera(nextSource, requestId);
      if (requestId !== requestIdRef.current) return;
      let verification: CameraSelectionVerification = 'unverified';
      try {
        verification = verifyCameraSelection(nextSource, openedStream.getVideoTracks()[0]?.getSettings());
      } catch {
        // Browser privacy APIs may hide track metadata. Never infer a real lens.
      }
      setCameraVerification(verification);
      if (nextSource.kind === 'facing' && nextSource.value === 'user') setShowFullFrame(true);
      resume(nextSource);
      if (nextSource.kind === 'device' &&
          cameraDevices.some((device) => device.deviceId === nextSource.value && device.ultraWide)) {
        setShowFullFrame(true);
      }
      setCameraMessage(cameraSelectionFeedback(nextSource, verification));
    } catch (failure) {
      if (requestId !== requestIdRef.current) return;
      try {
        await connectCamera(cameraSource, requestId);
        if (requestId !== requestIdRef.current) return;
        resume(cameraSource);
        setCameraMessage('Не удалось открыть выбранный объектив. Вернули предыдущую камеру.');
      } catch {
        if (requestId !== requestIdRef.current) return;
        stopCapture();
        setError(cameraErrorMessage(failure));
        setMode('error');
      }
    } finally {
      if (requestId === requestIdRef.current) { switchingRef.current = false; setCameraBusy(false); }
    }
  }, [mode, cameraSource, cameraVerification, cameraDevices, cameraZoom, connectCamera, changeCameraZoom, stopCapture, invalidateObservation]);

  const level = getLevel(profile.xp);
  const levelPercent = Math.round(getLevelProgress(profile.xp) * 100);
  const totals = useMemo(() => getProfileTotals(profile), [profile]);
  const best = totals.bestDurationMs;
  const repetitionsDone = totals.repetitions;
  const workoutCount = totals.workouts;
  const isCameraShown = mode === 'loading' || mode === 'active';
  const displayTime = mode === 'complete' ? (lastResultMs ?? 0) : elapsedMs;
  const questSnapshot = questHistory?.profile === profile ? questHistory : null;
  const questReady = canClaimQuest(profile, today, questSnapshot?.value ?? null);
  const selectedExercise = mode === 'idle' || mode === 'error' ? previewExercise : activeExercise;
  const exercise = exerciseGuide(selectedExercise);
  const diagnostic = exerciseMetric(selectedExercise);
  const hud = deriveWorkoutHud(selectedExercise, snapshot, poseGuidance, poseFound, frameStalled, trackingSide);
  const saveHud = deriveCompletionHud(completionPhase, selectedExercise);
  const session = workoutSessionRef.current;
  const completedWorkout = mode === 'complete' && saveHud.showReward && session && session.profileId === profile.profileId
    ? profile.workouts.find((workout) => workout.id === session.sessionId && workout.mode === session.mode)
    : undefined;
  const recordedReward = completedWorkout ? summarizeWorkoutReward(completedWorkout) : null;
  const recordedRewardCopy = recordedReward ? formatWorkoutRewardCopy(recordedReward) : null;
  const battleOutcome = workoutMode === 'tower' && recordedReward
    ? recordedReward.towerFirstClear ? 'win' : 'loss'
    : workoutMode === 'ghost' && completedWorkout && recordedReward
      ? ghostRaceOutcome(ghostOpponent, completedWorkout.durationMs) : null;

  function navigate(id: Screen | 'onboarding') {
    if ((mode === 'active' || mode === 'loading') && id !== 'challenge') return;
    const destination = id === 'onboarding' ? 'dashboard' : id;
    if (destination !== 'challenge' && mode === 'error') {
      // A stale camera error must not survive creating a fighter or switching tabs.
      setError('');
      setMode('idle');
    }
    setSection(destination);
    // The sidebar and bottom navigation select the same real screens at every width.
    window.scrollTo({ top: 0, behavior: 'instant' });
  }

  const localV31 = usesV31();
  const savedZoneLevels = useMemo(() => zoneLevelsForDisplay(profile.game, localV31), [profile.game, localV31]);
  const savedDevelopment = useMemo(() => investmentSummary(profile.game, localV31), [profile.game, localV31]);
  const canNavigate = mode !== 'active' && mode !== 'loading';
  const canStartTraining = canNavigate && !isSaving;

  function goTraining(requestedMode: WorkoutMode = 'training', explicitExercise?: ExerciseId) {
    if (!canStartTraining) return;
    // Quick-start buttons labelled «приседания» request a squat explicitly.
    // Do not rely on setState to propagate before start(), or a prior plank may run instead.
    const exerciseId = requestedMode === 'training' ? (explicitExercise ?? previewExercise) : 'squat';
    setPreviewExercise(exerciseId);
    navigate('challenge');
    void start(requestedMode, exerciseId);
  }

  const towerFinished = workoutMode === 'tower' && profile.game.highestClearedFloor >= TOWER_FLOORS.length;
  const restartWorkout = () => goTraining(towerFinished ? 'training' : workoutMode, towerFinished ? 'squat' : undefined);
  const frozenFloor = workoutSessionRef.current?.mode === 'tower' && mode !== 'idle' ? workoutSessionRef.current.floor : null;
  const selectedFloor = frozenFloor ? TOWER_FLOORS.find((floor) => floor.floor === frozenFloor) ?? nextTowerFloor(profile.game) : nextTowerFloor(profile.game);
  const opponentReps = mode === 'active' && workoutMode === 'tower'
    ? Math.min(TARGET_REPS, Math.floor(elapsedMs / (selectedFloor.targetMs / TARGET_REPS)))
    : mode === 'active' && workoutMode === 'ghost' && ghostOpponent
      ? ghostRepetitions(ghostOpponent.splitsMs, elapsedMs) : 0;
  const homeAvatarOnly = profile.game.created && section === 'dashboard';
  const showTrainingPanels = section === 'challenge' || mode === 'active' || mode === 'loading';
  const cameraPreflight = getCameraPreflight();
  // Training history and steps belong to the saved activity, not fighter creation.
  const showProgressPanels = profile.game.created || section === 'challenge';

  if (storageStatus !== 'ready') return <Suspense fallback={<main className="storage-recovery" role="status">Проверяем сохранение…</main>}>
    <StorageRecovery status={storageStatus} backupAvailable={backupAvailable}
    writeIssue={writeIssue} isSaving={isSaving} profile={profile} pendingResult={pendingResult} journalEntries={journalEntries}
    onOpenCurrent={openCurrent} onRetry={retryStorage} onRecover={recoverStorage} onReload={reloadStorage} onQuarantine={quarantine}/></Suspense>;

  return (
    <div className="app-shell" data-screen={section} data-fighter-created={profile.game.created ? 'true' : 'false'}>
      <a className="skip-to-content" href="#main-content">К основному содержимому</a>
      <aside className="sidebar">
        <Brand />
        <div className="sidebar-section-label">НАВИГАЦИЯ КУЗНИ</div>
        <nav className="nav-items" aria-label="Навигация">
          <button disabled={!canNavigate} className={`nav-item${section === 'dashboard' ? ' selected' : ''}`} aria-current={section === 'dashboard' ? 'page' : undefined} aria-label={DESKTOP_NAV_LABELS.dashboard} onClick={() => navigate('dashboard')}><ForgeGlyph name="home" size={19} /> <span>{DESKTOP_NAV_LABELS.dashboard}</span><span className="nav-selected-dot" /></button>
          <button className={`nav-item${section === 'challenge' ? ' selected' : ''}`} aria-current={section === 'challenge' ? 'page' : undefined} aria-label={DESKTOP_NAV_LABELS.challenge} onClick={() => navigate('challenge')}><ForgeGlyph name="scan" size={19} /> <span>{DESKTOP_NAV_LABELS.challenge}</span><span className="nav-selected-dot" /></button>
          <button disabled={!canNavigate} className={`nav-item${section === 'forge' ? ' selected' : ''}`} aria-current={section === 'forge' ? 'page' : undefined} aria-label={DESKTOP_NAV_LABELS.forge} onClick={() => navigate('forge')}><ForgeGlyph name="body" size={19} /> <span>{DESKTOP_NAV_LABELS.forge}</span><span className="nav-selected-dot" /></button>
          <button disabled={!canNavigate} className={`nav-item${section === 'tower' ? ' selected' : ''}`} aria-current={section === 'tower' ? 'page' : undefined} aria-label={DESKTOP_NAV_LABELS.tower} onClick={() => navigate('tower')}><ForgeGlyph name="tower" size={19} /> <span>{DESKTOP_NAV_LABELS.tower}</span><span className="nav-selected-dot" /></button>
          <button disabled={!canNavigate} className={`nav-item${section === 'online' ? ' selected' : ''}`} aria-current={section === 'online' ? 'page' : undefined} aria-label={DESKTOP_NAV_LABELS.online} onClick={() => navigate('online')}><ForgeGlyph name="orbit" size={19} /> <span>{DESKTOP_NAV_LABELS.online}</span><span className="nav-selected-dot" /></button>
          <button disabled={!canNavigate} className={`nav-item${section === 'settings' ? ' selected' : ''}`} aria-current={section === 'settings' ? 'page' : undefined} aria-label={DESKTOP_NAV_LABELS.settings} onClick={() => navigate('settings')}><CircleHelp size={19} /> <span>{DESKTOP_NAV_LABELS.settings}</span><span className="nav-selected-dot" /></button>
        </nav>
        <div className="sidebar-bottom">
          <div className="sidebar-quote"><div className="quote-mark"><Hammer size={30} /></div><p>ЖАР<br /><span>ПРЕВРАЩАЕТ</span><br />ЖЕЛЕЗО В СИЛУ.</p><div className="quote-line" /></div>
          <div className="sidebar-version"><span className="online-dot" /> BODYFORGE / MOBILE FIRST <span>v0.3</span></div>
        </div>
      </aside>

      <div className="main-area" id="dashboard">
        <header className="topbar">
          <div className="mobile-brand"><Brand compact /><strong>BODY<span>FORGE</span></strong></div>
          <div className="breadcrumbs"><span>КУЗНИЦА ТЕЛА</span><ChevronRight size={15} /><strong>{section === 'settings' ? 'НАСТРОЙКИ / FAQ' : section === 'challenge' ? 'КАМЕРА' : 'ГЛАВНЫЙ ГОРН'}</strong></div>
          <div className="topbar-right">
            <AppearancePanel disabled={isCameraShown}/>
            <div className="currency-pill"><Coins size={17} /><strong>{profile.coins}</strong><span className="desktop-word">МОНЕТ</span></div>
            <div className="topbar-level"><div className="level-hex"><Zap size={17} fill="currentColor" /></div><div><small>УРОВЕНЬ ГЕРОЯ</small><strong>{String(level).padStart(2, '0')}</strong></div></div>
          </div>
        </header>

        <main ref={mainContentRef} className="content" id="main-content" tabIndex={-1} aria-label={SCREEN_LABELS[section]}>
          {(quarantined.entries.length > 0 || quarantined.status === 'unavailable') && <Suspense fallback={null}>
            <ResultQuarantineNotice profile={profile} count={quarantined.entries.length} unavailable={quarantined.status === 'unavailable'}/>
          </Suspense>}
          {profile.game.created && (
            <section className="dashboard-player" aria-label="Прогресс бойца">
              <div className="dashboard-player-icon"><Avatar workouts={workoutCount} build={profile.game.build}
                muscles={profile.game.muscles} outfit={profile.game.outfit} look={avatarLook}/></div>
              <div className="dashboard-player-info">
                <span>ТВОЙ БОЕЦ · {getRank(workoutCount)}</span>
                <strong>{profile.game.nickname}</strong>
              </div>
              <div className="dashboard-player-stats"><span>{repetitionsDone} ПОВТОРОВ</span>
                <button type="button" className="profile-training-cta" disabled={!canStartTraining}
                  onClick={() => goTraining('training', 'squat')}
                  aria-label="Начать тренировку приседаний">
                  <Play size={13} fill="currentColor"/> СТАРТ
                </button>
              </div>
              <FighterLevelProgress xp={profile.xp}/>
            </section>
          )}
          {!profile.game.created && <FighterSetup legacyWorkouts={profile.workouts.length}
            onCreate={(build: BodyBuild, nickname: string) => {
              setProfile((previous) => createFighter(previous, build, nickname, zonesReviewEnabled()));
              setSection('dashboard');
            }} />}
          <section className="intro" aria-label="Приветствие">
            <div className="intro-copy">
              <div className="eyebrow"><span className="tiny-spark" /> BODYFORGE / КУЗНИЦА ТЕЛА</div>
              <h1>КУЙ <em>СВОЁ</em><br /><span>ТЕЛО.</span></h1>
              <p>Реальные тренировки. Опыт, экипировка и рост твоего 3D-бойца.</p>
              <div className="intro-mark"><Hammer size={16} /><span>КАЖДОЕ ПОВТОРЕНИЕ — УДАР МОЛОТА</span></div>
            </div>
            <div className="intro-badge"><div className="intro-badge-icon"><Flame size={26} /></div><div><strong>ГОРН РАЗОГРЕТ</strong><span>ПЕРВОЕ ИСПЫТАНИЕ ГОТОВО</span></div></div>
          </section>

          <section className="cards-grid" aria-label="Герой и испытание">
            <article className="character-card" data-avatar-only={homeAvatarOnly || undefined}>
              <div className="card-topline"><span className="section-index">01 / ТВОЯ СТАЛЬ</span><span className="tag outlined"><span className="online-dot" /> {getRank(workoutCount)}</span></div>
              <div className="character-header"><div><div className="character-subtitle">ДВИЖЕНИЕ СОЗДАЁТ ФОРМУ</div><h2>ТВОЯ <span>ЭВОЛЮЦИЯ.</span></h2></div><span className="character-level">LVL <strong>{String(level).padStart(2, '0')}</strong></span></div>
              <div className="avatar-stage">
                <div className="forge-furnace" aria-hidden="true" /><div className="arena-dashes" aria-hidden="true">BODY<span>FORGE</span></div>
                <div className="kinetic-orbit" aria-hidden="true"><i /><b /></div>
                {!homeAvatarOnly && <span className="kinetic-axis" aria-hidden="true">MOVE / BUILD / EVOLVE</span>}
                <div className="stage-cross left" aria-hidden="true">+</div><div className="stage-cross right" aria-hidden="true">+</div>
                <GameAvatar workouts={workoutCount} build={profile.game.build}
                  muscles={profile.game.muscles} outfit={profile.game.outfit} paused={isCameraShown} look={avatarLook} zoneLevels={savedZoneLevels ?? undefined}/>
                <div className="power-label"><span className="online-dot" /><strong>МЫШЦЫ</strong><span>{savedDevelopment.points}/{savedDevelopment.max}</span></div>
              </div>
              {!homeAvatarOnly && <>
                <div className="mobile-quickstart" aria-label="Быстрый старт тренировки">
                  <div className="quickstart-copy"><span>ТВОЙ СЛЕДУЮЩИЙ УРОВЕНЬ</span><strong>20 ПРИСЕДАНИЙ</strong>
                    <small><Zap size={13}/> +{XP_REWARD} XP <Coins size={13}/> +{COIN_REWARD}</small></div>
                  <button type="button" disabled={!profile.game.created || !canStartTraining}
                    onClick={() => goTraining('training', 'squat')}><Play size={21} fill="currentColor"/> ТРЕНИРОВАТЬСЯ</button>
                </div>
                <div className="character-footer">
                  <div className="character-detail-row"><span><Activity size={14} /> ТРЕНИРОВОК <strong>{workoutCount}</strong></span><span><Target size={14} /> ПОВТОРОВ <strong>{repetitionsDone}</strong></span></div>
                  <div className="xp-heading"><span><Hammer size={16} /> ПРОЧНОСТЬ / XP</span><strong>{profile.xp % 250} <small>/ 250 XP</small></strong></div>
                  <div className="xp-track"><div className="xp-progress" style={{ width: `${levelPercent}%` }} /></div>
                  <div className="xp-foot"><span>УРОВЕНЬ {level}</span><span>ДО НОВОЙ ЗАКАЛКИ: {250 - (profile.xp % 250)} XP</span></div>
                </div>
              </>}
            </article>

            <article className={`challenge-card${isCameraShown ? ' challenge-card-live' : ''}`} id="challenge">
              <div className="card-topline"><span className="section-index">02 / ИСПЫТАНИЕ ГОРНА</span><span className={`tag ${mode === 'active' ? 'live-tag' : 'lime-tag'}`}><span className="tag-dot" /> {mode === 'active' ? 'ИДЁТ ТРЕНИРОВКА' : mode === 'complete' ? 'ВЫПОЛНЕНО' : 'ДОСТУПНО'}</span></div>
              <div className="challenge-heading"><div><div className="challenge-type"><Hammer size={16} /> {workoutMode === 'tower' ? `БАШНЯ · ЭТАЖ ${selectedFloor.floor}` : workoutMode === 'ghost' ? 'БОЙ С ТЕНЬЮ' : exercise.focus.toUpperCase()}</div><h2>{exercise.target} <span>{exerciseTargetLabel(selectedExercise)}</span></h2><p>{exercise.coaching} Камера завершит подход после полной цели.</p></div></div>

              {showTrainingPanels && <Suspense fallback={<div role="status" className="catalog-loading">Загружаем упражнения…</div>}>
                <ExerciseCatalog selected={previewExercise} onSelect={setPreviewExercise}
                  busy={mode === 'active' || mode === 'loading'} />
              </Suspense>}

              {cameraPreflight && (
                <div className="camera-preflight" role="status">
                  <WifiOff size={19} aria-hidden="true" />
                  <div><strong>{cameraPreflight.title}</strong><span>{cameraPreflight.detail}</span></div>
                </div>
              )}

              {showTrainingPanels && !cameraPreflight && <Suspense fallback={<div role="status" className="catalog-loading">Загружаем управление камерой…</div>}>
                <CameraControls source={cameraSource} verification={cameraVerification}
                  devices={cameraDevices} zoom={cameraZoom}
                  active={mode === 'active'} busy={mode === 'loading' || cameraBusy}
                  message={cameraMessage} fullFrame={showFullFrame}
                  onToggleFullFrame={() => setShowFullFrame((value) => !value)}
                  onChoose={(source) => { void chooseCamera(source); }}
                  onRefresh={() => { void refreshCameraDevices(); }}
                  onZoom={(value) => { void changeCameraZoom(value); }}/>
              </Suspense>}
              {mode !== 'complete' && <div className="framing-primer"><Smartphone size={16}/><span>{exercise.placement[1]}</span></div>}

              <div className={`training-visual${isCameraShown ? ' training-visual-camera' : ''}${mode === 'complete' ? ' training-visual-done' : ''}${showFullFrame ? ' camera-fit-whole' : ''}`} data-camera-format={mode === 'active' && showFullFrame ? 'full' : '9:16'}>
                {mode !== 'complete' && <div className="portrait-frame-label"><span><Smartphone size={13} /> {videoOrientation === 'unknown' ? 'ОКНО ПРОСМОТРА · 9:16' : showFullFrame ? (videoOrientation === 'landscape' ? 'ВЕСЬ КАДР · ГОРИЗОНТАЛЬНЫЙ' : 'ВЕСЬ КАДР · ВЕРТИКАЛЬНЫЙ') : 'ЦЕНТР КАДРА · 9:16'}</span><span>{mode === 'active' ? formatTime(elapsedMs) : 'FORGE CAM · 01'}</span></div>}
                <div className="camera-image">
                  <video ref={videoRef} className={`camera-feed${isCameraShown ? ' camera-visible' : ''}`} style={{ transform: cameraMirrored ? 'scaleX(-1)' : 'none' }} playsInline muted autoPlay aria-label="Видео с камеры для отслеживания упражнения" />
                  <canvas ref={canvasRef} className={`pose-overlay${isCameraShown ? ' pose-visible' : ''}`} aria-hidden="true" />
                </div>
                {!isCameraShown && mode !== 'complete' && <div className="scan-backdrop" aria-hidden="true"><div className="scan-corners"><ForgeGlyph name="scan" size={74} /></div><div className="scan-circle" /><div className="scan-instruction">{exerciseCameraLayout(selectedExercise) === 'landscape' ? 'РАЗМЕСТИ ТЕЛО В ГОРИЗОНТАЛЬНОМ КАДРЕ' : 'РАЗМЕСТИ ТЕЛО В ВЕРТИКАЛЬНОМ КАДРЕ'}</div></div>}
                {mode === 'loading' && <div className="loading-overlay"><div className="spinner" /><strong>НАСТРАИВАЕМ КАМЕРУ</strong><span>Загружаем модуль и модель распознавания. Для первого запуска нужен интернет.</span></div>}
                {mode === 'active' && cameraBusy && <div className="camera-switch-overlay" role="status">
                  <div className="spinner"/><span>ПЕРЕКЛЮЧАЕМ ОБЪЕКТИВ</span>
                </div>}
                {mode === 'complete' ? (
                  <div className="completion-stage" data-result-persistence={completionPhase}>
                    <div className="completion-medal"><Trophy size={42} /></div>
                    <strong>{saveHud.title}</strong>
                    <span role="status">{saveHud.status}</span>
                    {saveHud.showReward && (recordedRewardCopy ? (
                      <div className="completion-rewards">
                        <div><Zap size={18} aria-hidden="true" /> +{recordedRewardCopy.xp} XP</div>
                        <div><Coins size={18} aria-hidden="true" /> +{recordedRewardCopy.coins}<span className="sr-only"> {recordedRewardCopy.coinUnit}</span></div>
                      </div>
                    ) : <span>Размер награды не указан в записи тренировки.</span>)}
                  </div>
                ) : (
                  <div className="counter-center"><CounterCircle count={snapshot.count} active={mode === 'active'} target={exercise.target} label={exercise.unit === 'seconds' ? 'СЕКУНД' : 'ПОВТОРЕНИЙ'} /></div>
                )}
                {mode === 'active' && (
                  <div className={'pose-hud' + (!hud.showMetric ? ' pose-hud-lost' : '')} data-workout-hud={hud.state} aria-label="Диагностика распознавания движения">
                    <span className="pose-hud-step">{hud.title}</span>
                    <div className="pose-hud-angle"><span>{diagnostic.name}</span><strong>{hud.showMetric ? String(snapshot.angle) + diagnostic.unit : '—'}</strong></div>
                    <div className="pose-hud-target">{hud.target}
                      {hud.calibrationRemainingMs !== null && <span className="pose-hud-countdown" data-calibration-remaining-ms={hud.calibrationRemainingMs}>{(Math.ceil(hud.calibrationRemainingMs / 100) / 10).toFixed(1).replace('.', ',')} с</span>}
                    </div>
                    <div className="pose-hud-side">{hud.focus}</div>
                  </div>
                )}
                {mode === 'active' && hud.coach && (
                  <div className="pose-camera-coach" role="status" aria-live="polite" data-guidance={hud.coach.kind}>
                    <strong>{hud.coach.title}</strong>
                    <span>{hud.coach.instruction}</span>
                  </div>
                )}
                {mode === 'active' && <div className="camera-corner-tag"><span className="record-dot" /> {frameStalled ? 'ПОТОК ПРИОСТАНОВЛЕН' : 'ЗАХВАТ ДВИЖЕНИЯ / LIVE'}</div>}
              </div>

              {mode === 'active' && (workoutMode === 'tower' || (workoutMode === 'ghost' && ghostOpponent)) && (
                <div className="opponent-race" role="status">
                  <span>{workoutMode === 'tower' ? `БОТ «${selectedFloor.bot}»` : 'ТВОЯ ПРОШЛАЯ ТЕНЬ'}</span>
                  <strong>{opponentReps}/20</strong>
                  <span>{workoutMode === 'tower' ? `ЭТАЛОН: ${formatTime(selectedFloor.targetMs)}` :
                    `ЦЕЛЬ: ${formatTime(ghostOpponent!.durationMs)}`}</span>
                </div>
              )}
              {mode === 'complete' && saveHud.showReward && battleOutcome !== null && (
                <div className={`battle-result ${battleOutcome === 'win' ? 'victory' : battleOutcome === 'draw' ? 'draw' : 'defeat'}`} data-battle-outcome={battleOutcome}>
                  <Trophy size={23} aria-hidden="true" />
                  <div><strong>{battleOutcome === 'win' ? 'ПОБЕДА!' : battleOutcome === 'draw' ? 'НИЧЬЯ' : 'ПОПРОБУЙ ЕЩЁ'}</strong>
                    <span>{workoutMode === 'tower'
                      ? battleOutcome === 'win' ? 'Этаж башни взят, награда начислена.' : 'Тренировка сохранена. Бонус за этаж не начислен.'
                      : battleOutcome === 'win' ? 'Ты обогнал выбранную тень!' : battleOutcome === 'draw' ? 'Время совпало со временем выбранной тени.' : 'Ты прошёл 20 повторений, но выбранная тень быстрее.'}</span>
                  </div>
                </div>
              )}
              {mode === 'complete' && saveHud.showReward && recordedReward && profile.game.created &&
                <div className="workout-hero-next">
                  <div className="workout-hero-balance">
                    <Coins size={20} aria-hidden="true"/>
                    <div><span>Монеты на счёте</span><strong data-workout-wallet>{profile.coins}</strong></div>
                  </div>
                  <button type="button" className="secondary-button" data-action="workout-to-hero"
                    disabled={isSaving || storageStatus !== 'ready'} onClick={() => navigate('forge')}>
                    К развитию бойца <ArrowRight size={17} aria-hidden="true"/>
                  </button>
                </div>
              }
              {mode === 'loading' && <button className="secondary-button workout-stop" data-workout-stop="true" onClick={cancel}><X size={18} /> ОТМЕНИТЬ ЗАПУСК</button>}
              {mode === 'active' && <button className="secondary-button workout-stop" data-workout-stop="true" onClick={cancel}><CameraOff size={18} /> ЗАВЕРШИТЬ БЕЗ НАГРАДЫ</button>}
              <div className="live-feedback" aria-live="polite">
                {mode === 'active' ? <><span className={!hud.showMetric ? 'feedback-dot warning' : 'feedback-dot'} /><span>{hud.instruction}</span><strong aria-hidden="true">{hud.showMetric ? String(snapshot.angle) + diagnostic.unit : '—'}</strong></>
                  : mode === 'loading' ? <><div className="feedback-dot warning" /><span>Разреши доступ к камере и дождись запуска.</span></>
                    : mode === 'complete' ? <>{saveHud.showReward ? <Check size={17} className="feedback-success" /> : <Clock3 size={17} />}<span>{saveHud.feedback}</span></>
                      : <><Smartphone size={17} /><span>{exercise.placement[1]}</span></>}
              </div>
              {mode === 'active' && videoOrientation !== 'unknown' &&
                (!showFullFrame || exerciseCameraLayout(selectedExercise) !== videoOrientation) &&
                <div className="portrait-notice" role="status"><Info size={16}/><span>{!showFullFrame
                  ? 'Виден центр изображения. Включи «Показать весь кадр», чтобы проверить края.'
                  : exerciseCameraLayout(selectedExercise) === 'landscape'
                    ? 'Поверни телефон горизонтально и поставь сбоку. ' + exercise.placement[1]
                    : 'Для большего запаса по высоте поставь телефон вертикально. ' + exercise.placement[1]}</span></div>}
              <div className="challenge-stats">
                <div><span>ВРЕМЯ</span><strong><Clock3 size={16} /> {formatTime(displayTime)}</strong></div>
                {mode !== 'complete' && <>
                  <span className="stats-separator" />
                  <div><span>БАЗОВЫЕ XP</span><strong className="reward-color"><Zap size={15} /> +{XP_REWARD} XP</strong></div>
                  <span className="stats-separator" />
                  <div><span>БАЗОВЫЕ МОНЕТЫ</span><strong className="reward-color"><Coins size={15} /> +{COIN_REWARD}</strong></div>
                </>}
              </div>

              <div className="training-settings">
                <button type="button" className="sound-toggle" aria-pressed={soundEnabled}
                  disabled={mode === 'active' || mode === 'loading'} onClick={() => setSoundEnabled((enabled) => !enabled)}>
                  {soundEnabled ? <Volume2 size={17} /> : <VolumeX size={17} />}
                  <span>ЗВУК ПОВТОРЕНИЙ</span>
                  <strong>{soundEnabled ? 'ВКЛ' : 'ВЫКЛ'}</strong>
                </button>
                <span>Короткий сигнал молота после каждого зачёта</span>
              </div>

              {mode === 'error' && !cameraPreflight && <div className="camera-error" role="alert"><WifiOff size={18} /><span>{error}</span></div>}
              {(mode === 'idle' || mode === 'error') && isSaving && <p className="challenge-footnote" role="status">
                Сохраняем прогресс. Тренировку можно начать после записи.
              </p>}
              {mode === 'idle' && !cameraPreflight && (canStartCameraExercise(previewExercise)
                ? <button className="primary-button" disabled={!canStartTraining} onClick={() => goTraining('training')}><Hammer size={20} /> НАЧАТЬ ЗАКАЛКУ <ArrowRight size={20} /></button>
                : <button className="primary-button" onClick={() => setPreviewExercise('squat')}><CameraOff size={20} /> ВЕРНУТЬСЯ К ПРИСЕДАНИЯМ <ArrowRight size={20} /></button>)}
              {mode === 'error' && !cameraPreflight && (profile.game.created
                ? cameraModuleUnavailable
                  ? <button className="primary-button" onClick={() => window.location.reload()}><RotateCcw size={19} /> ОБНОВИТЬ ПРИЛОЖЕНИЕ <ArrowRight size={19} /></button>
                  : <button className="primary-button" disabled={!canStartTraining} onClick={restartWorkout}><RotateCcw size={19} /> {towerFinished ? 'ОБЫЧНАЯ ТРЕНИРОВКА' : 'ПОВТОРИТЬ ПОПЫТКУ'} <ArrowRight size={19} /></button>
                : <button className="primary-button" onClick={() => { setMode('idle'); navigate('dashboard'); }}><UserRound size={19} /> СОЗДАТЬ БОЙЦА <ArrowRight size={19} /></button>
              )}
              {section === 'challenge' && canNavigate && (cameraPreflight || mode === 'error') && (
                <button type="button" className="secondary-button" data-action="continue-without-camera" onClick={() => navigate('dashboard')}>
                  <CameraOff size={18} aria-hidden="true" /> НА ГОРН БЕЗ КАМЕРЫ
                </button>
              )}
              {mode === 'complete' && !cameraPreflight && <button className="primary-button" data-action="restart-workout" disabled={isSaving} onClick={restartWorkout}><RotateCcw size={19} /> {towerFinished ? 'ОБЫЧНАЯ ТРЕНИРОВКА' : 'НОВАЯ ЗАКАЛКА'} <ArrowRight size={19} /></button>}
              <div className="challenge-footnote"><ShieldCheck size={14} /> ВИДЕО ОБРАБАТЫВАЕТСЯ НА ТВОЁМ УСТРОЙСТВЕ · НЕ ЗАПИСЫВАЕТСЯ</div>
              {showTrainingPanels && <Suspense fallback={<div role="status" className="catalog-loading">Загружаем диагностику…</div>}>
                <RuntimeDiagnosticsPanel />
              </Suspense>}
            </article>
          </section>

          <DailyBoard profile={profile} now={today} busy={isSaving} questReady={questReady}
            onLogin={() => {
              const now = new Date();
              setToday(now);
              setProfile((previous) => claimLogin(previous, now));
            }}
            onClaimQuest={() => {
              if (questClaimController.current || isSaving || storageStatus !== 'ready') return;
              const now = new Date();
              const expectedProfile = profile;
              const expectedStorage = surface ? null : loadProfileState();
              const expectedRevision = surface ? storageRevision ?? null : expectedStorage?.revision ?? null;
              if (expectedRevision === null || (!surface && expectedStorage?.status !== 'ready')) {
                setQuestHistory(null);
                return;
              }
              let expectedEpoch: string | null = null;
              if (!surface) {
                try { expectedEpoch = readProfileEpoch(); }
                catch { setQuestHistory(null); return; }
              }
              const generation = questClaimGeneration.current;
              const controller = new AbortController();
              questClaimController.current = controller;
              setQuestClaimPending(true);
              setToday(now);
              const read = surface
                ? (candidate: Profile, readSignal: AbortSignal) => surface.readActivity(candidate, readSignal)
                : (candidate: Profile, readSignal: AbortSignal) => readActivityHistory(candidate, readSignal);
              const isCurrent = (candidate: Profile) => {
                try {
                  if (surface) {
                    // A transaction can advance its revision without changing
                    // the profile object. Neither that revision nor a pending
                    // write may be treated as fresh authorization.
                    return isCurrentQuestClaimSurface(expectedProfile, candidate, expectedRevision, {
                      profile: profileRef.current, revision: storageRevisionRef.current,
                      ready: storageStatusRef.current === 'ready', saving: storageSavingRef.current,
                    });
                  }
                  if (profileRef.current !== candidate || storageSavingRef.current ||
                      !sameQuestProfile(candidate, expectedProfile)) return false;
                  if (storageStatusRef.current !== 'ready' || readProfileEpoch() !== expectedEpoch) return false;
                  const current = loadProfileState();
                  return current.status === 'ready' && current.revision === expectedRevision &&
                    sameQuestProfile(current.profile, candidate);
                } catch { return false; }
              };
              // Do not authorize from the render-time snapshot. The fresh read
              // checks identity/revision again before the functional update;
              // the existing storage CAS remains the final write fence.
              void claimQuestWithFreshHistory(expectedProfile, now, read, isCurrent, controller.signal, expectedRevision)
                .then(next => {
                  if (controller.signal.aborted || generation !== questClaimGeneration.current) return;
                  if (!next) { setQuestHistory(null); return; }
                  setProfile(previous => previous === expectedProfile && isCurrent(previous) ? next : previous);
                })
                .catch(() => {
                  if (!controller.signal.aborted && generation === questClaimGeneration.current) setQuestHistory(null);
                })
                .finally(() => {
                  if (questClaimController.current === controller) {
                    questClaimController.current = null;
                    setQuestClaimPending(false);
                  }
                });
            }}
            onTraining={() => goTraining('training', 'squat')}/>
          {showProgressPanels && <Suspense fallback={<div id="step-log" className="pulse-lazy-placeholder" role="status">Загружаем шаги за день…</div>}>
            <StepsBoard now={today} busy={!canNavigate || isSaving}/>
          </Suspense>}
          {showProgressPanels && <Suspense fallback={<div id="pulse-progress" className="pulse-lazy-placeholder" role="status">Загружаем сохранённую статистику…</div>}>
            <ProgressPulseBoard profile={profile} now={today} activityVisible={section === 'challenge'}
              actionsDisabled={!canNavigate || isSaving} onTraining={() => goTraining('training', 'squat')}
              onAvatar={() => navigate('forge')}/>
          </Suspense>}
          {/* Navigation is core UI: available even before fighter creation, without a lazy chunk. */}
          {section === 'dashboard' && <ForgeQuickDeck profile={profile} disabled={!canNavigate} saving={isSaving}
            onTraining={() => {
              if (profile.game.created) goTraining('training', 'squat');
              else {
                setPreviewExercise('squat');
                navigate('challenge');
              }
            }} onAvatar={() => navigate('forge')}
            onTower={() => navigate('tower')}
            onDaily={() => {
              navigate('dashboard');
              const missions = document.getElementById('quests');
              if (!missions) return;
              missions.focus({ preventScroll: true });
              missions.scrollIntoView({
                behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
                block: 'start',
              });
            }}/>}
          <ForgeStudio profile={profile} paused={isCameraShown} busy={isSaving} active={section === 'forge'}
            look={avatarLook} onLookChange={updateAvatarLook} lookStatus={avatarLookStatus} lookMessage={avatarLookMessage}
            onUpgrade={(part: Muscle) => setProfile((previous) => upgradeMuscle(previous, part))}
            onZoneUpgrade={(zone: MuscleZone) => {
              if (zonePurchasesEnabled(profile.game)) {
                setProfile(previous => zonePurchasesEnabled(previous.game) ? upgradeMuscleZone(previous, zone) : previous);
              }
            }}
            onOutfit={(outfit: Outfit) => setProfile((previous) => buyOrEquipOutfit(previous, outfit))}/>
          <TowerBoard profile={profile} busy={isSaving}
            onTower={() => goTraining('tower')}
            onGhost={() => goTraining('ghost')}/>
          <OnlineBoard/>

          <section className="lower-grid" id="progress" aria-label="Прогресс тренировок">
            <div className="records-card" data-expanded={recordsExpanded}>
              <div className="lower-card-header">
                <div><span className="section-index">03 / ЛЕТОПИСЬ КУЗНИ</span><h3>СЛЕДЫ <em>ТВОЕЙ СИЛЫ</em></h3></div>
                <button
                  type="button"
                  className="records-toggle"
                  aria-expanded={recordsExpanded}
                  aria-controls="forge-records-content"
                  aria-label={recordsExpanded ? 'Свернуть летопись кузни' : 'Развернуть летопись кузни'}
                  onClick={() => setRecordsExpanded((expanded) => !expanded)}
                >
                  <ChevronDown size={22} aria-hidden="true" />
                </button>
              </div>
              <div id="forge-records-content" className="records-content" hidden={!recordsExpanded}>
                <div className="record-list">
                  <div className="record-item"><div className="record-icon"><Dumbbell size={22} /></div><div><strong>{repetitionsDone}</strong><span>ВСЕГО ПОВТОРЕНИЙ</span></div></div>
                  <div className="record-item"><div className="record-icon"><Medal size={22} /></div><div><strong>{workoutCount}</strong><span>ИСПЫТАНИЙ ПРОЙДЕНО</span></div></div>
                  <div className="record-item"><div className="record-icon"><Clock3 size={22} /></div><div><strong className="time-record">{best === null ? '— : —' : formatTime(best)}</strong><span>ЛУЧШЕЕ ВРЕМЯ</span></div></div>
                </div>
                <div className="recent-history"><strong>ПОСЛЕДНИЕ ТРЕНИРОВКИ</strong>{profile.workouts.length === 0 ? <span>Пока пусто. Пройди первое испытание!</span> : <ul>{profile.workouts.slice(0, 3).map((workout) => <li key={workout.id}><Check size={14} /><span>{new Date(workout.finishedAt).toLocaleDateString('ru-RU', { day: '2-digit', month: 'short' })}</span><span>{workout.exerciseId === 'plank' ? '30 сек. планки' : `${workout.repetitions} · ${exerciseGuide(workout.exerciseId ?? 'squat').name.toLowerCase()}`}</span><strong>{formatTime(workout.durationMs)}</strong></li>)}</ul>}</div>
              </div>
            </div>
          </section>
          <section id="settings" className="forge-section bf-settings-screen" aria-label="Настройки и FAQ">
            {section === 'settings' && <Suspense fallback={<p role="status">Загружаем настройки и FAQ…</p>}>
              <SettingsFaqBoundary>
                <SettingsFaq profile={profile} pendingResult={pendingResult} disabled={isSaving || !canNavigate}/>
              </SettingsFaqBoundary>
            </Suspense>}
          </section>
          <footer className="footer"><span><span className="footer-mark"><BrandMark size={18} /></span> BODYFORGE · КУЗНИЦА ТЕЛА</span><span>ДВИЖЕНИЕ СОЗДАЁТ ФОРМУ.</span></footer>
        </main>
      </div>
      <nav className="mobile-nav" aria-label="Мобильная навигация">
        <button type="button" disabled={!canNavigate} aria-current={section === 'dashboard' ? 'page' : undefined} onClick={() => navigate('dashboard')} className={section === 'dashboard' ? 'active' : ''}><ForgeGlyph name="home" size={21}/><span>ГОРН</span></button>
        <button type="button" aria-current={section === 'challenge' ? 'page' : undefined} onClick={() => navigate('challenge')} className={section === 'challenge' ? 'active' : ''}><ForgeGlyph name="scan" size={21}/><span>КАМЕРА</span></button>
        <button type="button" disabled={!canNavigate} aria-current={section === 'forge' ? 'page' : undefined} onClick={() => navigate('forge')} className={section === 'forge' ? 'active' : ''}><ForgeGlyph name="body" size={21}/><span>ГЕРОЙ</span></button>
        <button type="button" disabled={!canNavigate} aria-current={section === 'tower' ? 'page' : undefined} onClick={() => navigate('tower')} className={section === 'tower' ? 'active' : ''}><ForgeGlyph name="tower" size={21}/><span>БАШНЯ</span></button>
        <button type="button" disabled={!canNavigate} aria-current={section === 'online' ? 'page' : undefined} onClick={() => navigate('online')} className={section === 'online' ? 'active' : ''}><ForgeGlyph name="orbit" size={21}/><span>ОНЛАЙН</span></button>
        <button type="button" disabled={!canNavigate} aria-current={section === 'settings' ? 'page' : undefined} aria-label="Настройки и FAQ" onClick={() => navigate('settings')} className={section === 'settings' ? 'active' : ''}><CircleHelp size={21}/><span>FAQ</span></button>
      </nav>
      <div className="screen-grain" aria-hidden="true" />
      <div className="sr-only" aria-live="polite">{mode === 'complete' ? isSaving
        ? 'Тренировка окончена. Результат ожидает сохранения.' : 'Тренировка окончена. Вы получили опыт и монеты.' : ''}</div>
    </div>
  );
}

export default App;
