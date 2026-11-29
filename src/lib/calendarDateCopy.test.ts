import { describe, expect, it } from 'vitest';
import { calendarDateText } from './calendarDateCopy';

describe('civil-day presentation, independent of host timezone', () => {
  it.each([
    ['2026-11-25', '25.11.2026', 'среда, 25 ноября 2026 г.', 'Wednesday, November 25, 2026'],
    ['2028-02-29', '29.02.2028', 'вторник, 29 февраля 2028 г.', 'Tuesday, February 29, 2028'],
    ['2026-03-29', '29.03.2026', 'воскресенье, 29 марта 2026 г.', 'Sunday, March 29, 2026'],
    ['2026-10-25', '25.10.2026', 'воскресенье, 25 октября 2026 г.', 'Sunday, October 25, 2026'],
    ['2027-01-01', '01.01.2027', 'пятница, 1 января 2027 г.', 'Friday, January 1, 2027'],
  ])('preserves calendar key %s in both languages', (day, numeric, ru, en) => {
    expect(calendarDateText(day, 'ru', 'numeric')).toBe(numeric);
    expect(calendarDateText(day)).toBe(ru);
    expect(calendarDateText(day, 'en')).toBe(en);
  });

  it('uses the requested language for long and compact dates', () => {
    expect(calendarDateText('2028-02-29', 'ru', 'long')).toBe('29 февраля 2028 г.');
    expect(calendarDateText('2028-02-29', 'en', 'long')).toBe('February 29, 2028');
    expect(calendarDateText('2028-02-29', 'en', 'numeric')).toBe('02/29/2028');
  });

  it.each(['', '2026-02-29', '2026-02-30', '2026-13-01', '2026-1-01',
    '2026-01-01T00:00:00Z', '0000-01-01', 'not-a-date'])('does not normalize invalid key %s', day => {
    expect(calendarDateText(day)).toBe('Дата недоступна');
    expect(calendarDateText(day, 'en')).toBe('Date unavailable');
    expect(calendarDateText(day, 'ru', 'numeric')).toBe('—');
  });
});
