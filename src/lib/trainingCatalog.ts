/**
 * Each exercise has a real 2-D landmark prototype in exerciseCounter.ts.
 * A working algorithm is NOT proof of accuracy on different humans or cameras.
 * Squats retain their separately validated adaptive counter; new modes are experimental.
 */
import { ECONOMY_V1 } from './economyRules';

export type ExerciseId =
  | 'squat' | 'lunge' | 'pushup' | 'jumping-jack'
  | 'high-knees' | 'crunch' | 'leg-raise' | 'plank';

export interface ExerciseGuide {
  id: ExerciseId;
  name: string;
  focus: string;
  camera: string;
  placement: readonly string[];
  coaching: string;
  recognition: 'camera-tested' | 'camera-experimental';
  target: number;
  unit: 'reps' | 'seconds';
}

export const EXERCISE_GUIDES: readonly ExerciseGuide[] = [
  {
    id: 'squat', name: 'Приседания', focus: 'Ноги и корпус',
    camera: 'Сбоку или под углом около 45° · вертикальный кадр',
    placement: [
      'Поставь телефон вертикально на устойчивую опору примерно на высоте колена.',
      'Встань боком или под углом 45°. Направь камеру на колено. Покажи таз, колено и стопу одной ноги.',
      'Начни стоя прямо. Оставь место для движения таза назад. Голова может быть за кадром.',
    ],
    coaching: 'Полный присед: калибровка стойки, заметное сгибание и полное выпрямление.',
    recognition: 'camera-tested', target: ECONOMY_V1.targets.repetitions, unit: 'reps',
  },
  {
    id: 'lunge', name: 'Выпады', focus: 'Ноги и баланс',
    camera: 'Сбоку или под углом · вертикальный кадр',
    placement: ['Телефон на устойчивой опоре немного сбоку.', 'Направь камеру на колени. В кадре нужны обе ноги от таза до лодыжек. Оставь место для шага.', 'Сначала выпрями обе ноги; после каждого выпада возвращайся в стойку.'],
    coaching: 'Экспериментальный подсчёт по коленям: сгибание одной ноги и возврат обеих ног в стойку. Требуется видимость обеих ног.',
    recognition: 'camera-experimental', target: ECONOMY_V1.targets.repetitions, unit: 'reps',
  },
  {
    id: 'pushup', name: 'Отжимания', focus: 'Руки и грудь',
    camera: 'Сбоку · телефон невысоко над полом, горизонтальный кадр',
    placement: ['Поверни телефон горизонтально и поставь сбоку у пола напротив таза.', 'Покажи плечо, локоть, кисть, таз и лодыжку с одной стороны. Голова может быть за краем.', 'Начни с прямых рук и ровного корпуса, затем сгибай локти.'],
    coaching: 'Экспериментальный подсчёт по локтю одной видимой стороны. После потери суставов снова выпрями руки для калибровки.',
    recognition: 'camera-experimental', target: ECONOMY_V1.targets.repetitions, unit: 'reps',
  },
  {
    id: 'jumping-jack', name: 'Прыжки с разведением', focus: 'Кардио',
    camera: 'Спереди · вертикальный кадр',
    placement: ['Поставь телефон вертикально перед собой.', 'Направь камеру на пояс. Проверь, что видны обе кисти вверху, плечи, таз и лодыжки при разведении ног.', 'Сначала ноги вместе и руки вниз; затем ноги в стороны и руки вверх.'],
    coaching: 'Экспериментальный подсчёт: ноги в стороны и обе руки вверх, затем ноги вместе и руки вниз. После потери суставов вернись в исходную стойку.',
    recognition: 'camera-experimental', target: ECONOMY_V1.targets.repetitions, unit: 'reps',
  },
  {
    id: 'high-knees', name: 'Высокие колени', focus: 'Кардио и координация',
    camera: 'Спереди или под углом 45° · вертикальный кадр',
    placement: ['Установи телефон вертикально и устойчиво.', 'Направь камеру на бёдра. В кадре нужны таз, оба колена и обе лодыжки. Голова может быть за кадром.', 'Чередуй ноги, поднимая колено к уровню таза и опуская обратно.'],
    coaching: 'Экспериментальный подсчёт: подними одно колено, опусти обе ноги и смени сторону. После потери суставов вернись в стойку; чередование сохраняется.',
    recognition: 'camera-experimental', target: ECONOMY_V1.targets.repetitions, unit: 'reps',
  },
  {
    id: 'crunch', name: 'Подъёмы корпуса', focus: 'Пресс',
    camera: 'Сбоку · горизонтальный кадр',
    placement: ['Положи телефон на устойчивую опору сбоку.', 'Направь камеру на таз. Покажи плечо, таз, колено и лодыжку одной стороны.', 'Ляг на спину, согни колени; приподними плечи и опусти обратно.'],
    coaching: 'Экспериментальный подсчёт подъёма и возврата корпуса при видимом плече, тазе, колене и стопе одной стороны. После потери суставов снова прими исходное положение; это не оценка безопасности техники.',
    recognition: 'camera-experimental', target: ECONOMY_V1.targets.repetitions, unit: 'reps',
  },
  {
    id: 'leg-raise', name: 'Подъёмы ног', focus: 'Пресс и таз',
    camera: 'Сбоку · горизонтальный кадр',
    placement: ['Телефон сбоку на низкой устойчивой опоре.', 'Поставь таз по центру кадра. Покажи плечо, таз, колено и лодыжку одной стороны. Оставь место сверху для ног.', 'Ляг, вытяни ноги; подними их и медленно опусти.'],
    coaching: 'Экспериментальный подсчёт: подними и опусти выпрямленные ноги, сохраняя корпус в исходном положении. В кадре плечо, таз, колено и стопа одной стороны. После потери суставов снова прими исходное положение.',
    recognition: 'camera-experimental', target: ECONOMY_V1.targets.repetitions, unit: 'reps',
  },
  {
    id: 'plank', name: 'Планка', focus: 'Корпус и выносливость',
    camera: 'Сбоку · горизонтальный кадр',
    placement: ['Поставь телефон сбоку на устойчивую опору.', 'Направь камеру на таз. Покажи плечо, опорный локоть, таз и лодыжку одной стороны.', 'Держи линию плечо — таз — стопы без сильного прогиба.'],
    coaching: 'Экспериментальное удержание 30 секунд. Краткая потеря суставов приостанавливает отсчёт без добавления времени. При длительной потере или нарушении позы начни удержание заново.',
    recognition: 'camera-experimental', target: ECONOMY_V1.targets.plankSeconds, unit: 'seconds',
  },
];

export function exerciseGuide(id: ExerciseId): ExerciseGuide {
  return EXERCISE_GUIDES.find((item) => item.id === id) ?? EXERCISE_GUIDES[0];
}

export function isExerciseId(value: unknown): value is ExerciseId {
  return typeof value === 'string' && EXERCISE_GUIDES.some((guide) => guide.id === value);
}

/** User-facing genitive form: «20 приседаний», not «20 приседания». */
export function exerciseTargetLabel(id: ExerciseId): string {
  const labels: Record<ExerciseId, string> = {
    squat: 'ПРИСЕДАНИЙ',
    lunge: 'ВЫПАДОВ',
    pushup: 'ОТЖИМАНИЙ',
    'jumping-jack': 'ПРЫЖКОВ С РАЗВЕДЕНИЕМ',
    'high-knees': 'ПОДЪЁМОВ КОЛЕНЕЙ',
    crunch: 'ПОДЪЁМОВ КОРПУСА',
    'leg-raise': 'ПОДЪЁМОВ НОГ',
    plank: 'СЕКУНД ПЛАНКИ',
  };
  return labels[id];
}

/** Stable camera layout contract; do not infer capability from translated guide text. */
const LANDSCAPE_EXERCISES: ReadonlySet<ExerciseId> = new Set([
  'pushup', 'crunch', 'leg-raise', 'plank',
]);
export function exerciseCameraLayout(id: ExerciseId): 'portrait' | 'landscape' {
  return LANDSCAPE_EXERCISES.has(id) ? 'landscape' : 'portrait';
}

export function canStartCameraExercise(id: unknown): boolean {
  return isExerciseId(id);
}
