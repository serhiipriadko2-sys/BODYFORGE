import { describe, expect, it } from 'vitest';
import { activityPanelCopy } from './activityPanelCopy';

describe('activity panel translation resources', () => {
  const ru = activityPanelCopy('ru'), en = activityPanelCopy('en');
  it('covers the same keys in both languages', () => {
    expect(Object.keys(en)).toEqual(Object.keys(ru));
    expect(ru.title).toBe('Активность тренировок');
    expect(en.title).toBe('Workout activity');
  });
  it.each([7, 30] as const)('uses the same interval %i in both languages', range => {
    for (const copy of [ru, en]) {
      expect(copy.period(range)).toContain(String(range));
      expect(copy.confirmed(range)).toContain(String(range));
      expect(copy.chartPartial(range)).toContain(String(range));
      expect(copy.chartComplete(range, copy.count(2, 'completedSets').text)).toContain(copy.count(2, 'completedSets').text);
    }
  });
  it('distinguishes missing data, zero and lower bounds without translating IDs', () => {
    expect(en.count(0, 'sets').text).toBe('0 sets');
    expect(en.count(0, 'sets', true).spoken).toBe('Sets: no available data');
    expect(en.count(1, 'fullSets', true).spoken).toBe('Full sets: at least 1');
    expect(en.count(30, 'plankSeconds').spoken).toBe('30 seconds of plank');
    expect(ru.count(2, 'fullSets').spoken).toBe('2 полных подхода');
    expect(en.comparePartial).toContain('unavailable');
    expect(en.partial).toContain('incomplete');
  });
  it('localizes day labels without changing the saved date key', () => {
    const day = '2028-02-29';
    expect(ru.weekday(day)).toBe('ВТ');
    expect(en.weekday(day)).toBe('TUE');
    expect(en.monthSuffix(day)).toBe(' Feb');
    expect(ru.monthSuffix(day)).toBe('.02');
    expect(en.date(day)).toBe('Tuesday, February 29, 2028');
    expect(en.numericDate(day)).toBe('02/29/2028');
    expect(day).toBe('2028-02-29');
  });
});
