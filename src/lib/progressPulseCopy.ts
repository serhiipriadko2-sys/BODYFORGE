/** Numeric presentation only. Never derives, stores, or awards activity. */
export type PulseCopyLanguage = 'ru' | 'en';
export type PulseCountKind = 'sets' | 'fullSets' | 'completedSets' | 'reps' | 'plankSeconds' | 'activeDays';

type Forms = readonly [one: string, few: string, many: string];
type Unit = { label: string; forms: Forms };
const units: Record<PulseCopyLanguage, Record<PulseCountKind, Unit>> = {
  ru: {
    sets: { label: 'Подходы', forms: ['подход', 'подхода', 'подходов'] },
    fullSets: { label: 'Полные подходы', forms: ['полный подход', 'полных подхода', 'полных подходов'] },
    completedSets: { label: 'Завершённые подходы', forms: ['завершённый подход', 'завершённых подхода', 'завершённых подходов'] },
    reps: { label: 'Повторы', forms: ['повторение', 'повторения', 'повторений'] },
    plankSeconds: { label: 'Секунды планки', forms: ['секунда планки', 'секунды планки', 'секунд планки'] },
    activeDays: { label: 'Активные дни', forms: ['активный день', 'активных дня', 'активных дней'] },
  },
  en: {
    sets: { label: 'Sets', forms: ['set', 'sets', 'sets'] },
    fullSets: { label: 'Full sets', forms: ['full set', 'full sets', 'full sets'] },
    completedSets: { label: 'Completed sets', forms: ['completed set', 'completed sets', 'completed sets'] },
    reps: { label: 'Repetitions', forms: ['repetition', 'repetitions', 'repetitions'] },
    plankSeconds: { label: 'Plank seconds', forms: ['second of plank', 'seconds of plank', 'seconds of plank'] },
    activeDays: { label: 'Active days', forms: ['active day', 'active days', 'active days'] },
  },
};
const plurals = { ru: new Intl.PluralRules('ru-RU'), en: new Intl.PluralRules('en-US') };

export function pulseCount(
  count: number, kind: PulseCountKind, limited = false, language: PulseCopyLanguage = 'ru',
) {
  const valid = Number.isSafeInteger(count) && count >= 0;
  const known = valid && (!limited || count > 0);
  const { label, forms } = units[language][kind];
  const rule = known ? plurals[language].select(count) : 'many';
  const unit = forms[rule === 'one' ? 0 : rule === 'few' ? 1 : 2];
  // Retain compact ungrouped digits in the existing responsive counters.
  // Provide words, not only mathematical symbols, to assistive technology.
  const value = known ? (limited ? '≥' : '') + String(count) : '—';
  const text = value + ' ' + unit;
  const spoken = !known
    ? label + (language === 'ru' ? ': нет доступных данных' : ': no available data')
    : limited
      ? label + (language === 'ru' ? ': не менее ' : ': at least ') + count
      : text;
  return { value, unit, text, spoken, known };
}
