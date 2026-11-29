import type { PulseRange } from './progressPulse';
import { pulseCount, type PulseCopyLanguage, type PulseCountKind } from './progressPulseCopy';
import { calendarDateText } from './calendarDateCopy';

// A view-only language pilot. Neither translated labels nor locale are game IDs,
// evidence, or inputs to the progression algorithms.
const resources = {
  ru: {
    title: 'Активность тренировок', heading: 'АКТИВНОСТЬ ТРЕНИРОВОК',
    language: 'Язык статистики', range: 'Период активности',
    languageInvalid: 'Сохранённая настройка языка повреждена. Используется русский. Новый выбор заменит настройку.',
    languageUnavailable: 'Хранилище браузера недоступно. Язык может не сохраниться.',
    languageSessionOnly: 'Не удалось сохранить язык. Выбор действует до закрытия страницы или перезагрузки.',
    period: (n: PulseRange) => `За последние ${n} дней`,
    confirmed: (n: PulseRange) => `Подтверждённая активность за ${n} дней`,
    repsLabel: (n: PulseRange) => `ПОВТОРОВ ЗА ${n} ДНЕЙ`,
    repsPeriod: (n: PulseRange) => `Повторы упражнений за ${n} дней.`,
    daysPeriod: (n: PulseRange) => `Период: ${n} дней.`,
    activeDays: 'АКТИВНЫХ ДНЕЙ', next: 'СЛЕДУЮЩИЙ ШАГ',
    training: 'Тренировка', avatar: 'Герой', plankShort: 'сек. планки',
    comparePartial: 'Сравнение недоступно: видимая история ограничена',
    compareEmpty: 'Нет завершённых подходов в обоих периодах',
    compareEqual: 'Столько же подходов, сколько в прошлом периоде',
    compareDelta: (value: string) => value + ' к прошлому периоду',
    chartPartial: (n: PulseRange) => `Активность за ${n} дней по доступным записям. Пропуски показывают дни без данных.`,
    chartComplete: (n: PulseRange, value: string) => `Активность за ${n} дней. Всего ${value}. Выбери дату под графиком для подробностей.`,
    swipe: '← Листай даты →', dateStrip: 'Выбрать день графика: список прокручивается горизонтально',
    selected: 'ВЫБРАННЫЙ ДЕНЬ', noSelection: 'День не выбран',
    unknown: 'нет доступных данных', unknownDay: 'Нет данных за день',
    coveragePartial: (known: number, expected: number) => `Известны ${known} из как минимум ${expected} тренировок.`,
    coverageComplete: (known: number) => `Доступна история всех ${known} сохранённых тренировок.`,
    restored: (n: number) => ` Восстановлено из сохранённых записей: ${n}.`,
    partial: 'История неполная. Точки и числа показывают минимум по доступным записям.',
    empty: 'Записанных подходов пока нет — график показывает ноль.',
    complete: 'График строится только по завершённым и сохранённым подходам.',
  },
  en: {
    title: 'Workout activity', heading: 'WORKOUT ACTIVITY',
    language: 'Statistics language', range: 'Activity period',
    languageInvalid: 'The saved language preference is invalid. Russian is used until you make a new choice.',
    languageUnavailable: 'Browser storage is unavailable. Language may not be saved.',
    languageSessionOnly: 'Language could not be saved. Your choice applies until you close or reload this page.',
    period: (n: PulseRange) => `Last ${n} days`,
    confirmed: (n: PulseRange) => `Confirmed activity over ${n} days`,
    repsLabel: (n: PulseRange) => `REPS IN ${n} DAYS`,
    repsPeriod: (n: PulseRange) => `Exercise repetitions over ${n} days.`,
    daysPeriod: (n: PulseRange) => `Period: ${n} days.`,
    activeDays: 'ACTIVE DAYS', next: 'NEXT STEP',
    training: 'Workout', avatar: 'Hero', plankShort: 's plank',
    comparePartial: 'Comparison unavailable: visible history is limited',
    compareEmpty: 'No completed sets in either period',
    compareEqual: 'Same number of sets as the previous period',
    compareDelta: (value: string) => value + ' vs previous period',
    chartPartial: (n: PulseRange) => `Activity over ${n} days from available records. Gaps indicate days with no data.`,
    chartComplete: (n: PulseRange, value: string) => `Activity over ${n} days. Total: ${value}. Select a date below the chart for details.`,
    swipe: '← Scroll dates →', dateStrip: 'Select a chart day: scroll horizontally',
    selected: 'SELECTED DAY', noSelection: 'No day selected',
    unknown: 'no available data', unknownDay: 'No data for this day',
    coveragePartial: (known: number, expected: number) => `Available workouts: ${known} of at least ${expected}.`,
    coverageComplete: (known: number) => `Saved workouts available: ${known} (complete history).`,
    restored: (n: number) => ` Recovered from saved records: ${n}.`,
    partial: 'History is incomplete. Points and counts show the minimum confirmed by available records.',
    empty: 'No sets recorded yet — the chart shows zero.',
    complete: 'The chart uses only completed and saved sets.',
  },
} as const;

export function activityPanelCopy(language: PulseCopyLanguage) {
  return {
    ...resources[language],
    count: (n: number, kind: PulseCountKind, limited = false) => pulseCount(n, kind, limited, language),
    date: (day: string) => calendarDateText(day, language),
    numericDate: (day: string) => calendarDateText(day, language, 'numeric'),
    weekday: (day: string) => calendarDateText(day, language, 'weekday').replace(/\.$/, '').toUpperCase(),
    monthSuffix: (day: string) => language === 'ru' ? '.' + day.slice(5, 7)
      : ' ' + calendarDateText(day, language, 'monthShort'),
  };
}
