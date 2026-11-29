/** Format an existing civil-day key, not the instant when a workout happened. */
export type CalendarCopyLanguage = 'ru' | 'en';
export type CalendarCopyStyle = 'numeric' | 'long' | 'full' | 'weekday' | 'monthShort';

function formatters(locale: string): Record<CalendarCopyStyle, Intl.DateTimeFormat> {
  const base = { timeZone: 'UTC', calendar: 'gregory' };
  return {
    numeric: new Intl.DateTimeFormat(locale, { ...base, day: '2-digit', month: '2-digit', year: 'numeric' }),
    long: new Intl.DateTimeFormat(locale, { ...base, dateStyle: 'long' }),
    full: new Intl.DateTimeFormat(locale, { ...base, dateStyle: 'full' }),
    weekday: new Intl.DateTimeFormat(locale, { ...base, weekday: 'short' }),
    monthShort: new Intl.DateTimeFormat(locale, { ...base, month: 'short' }),
  };
}

const copy = { ru: formatters('ru-RU'), en: formatters('en-US') };

export function calendarDateText(
  day: string, language: CalendarCopyLanguage = 'ru', style: CalendarCopyStyle = 'full',
): string {
  // Reject invalid keys instead of silently normalizing e.g. February 30.
  // UTC is only a presentation anchor; local-day grouping remains unchanged.
  const value = /^\d{4}-\d{2}-\d{2}$/.test(day) && !day.startsWith('0000-')
    ? new Date(day + 'T12:00:00Z') : null;
  if (!value || !Number.isFinite(value.getTime()) || value.toISOString().slice(0, 10) !== day) {
    return style === 'numeric' ? '—' : language === 'ru' ? 'Дата недоступна' : 'Date unavailable';
  }
  return copy[language][style].format(value);
}
