import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import ProgressPulseBoard from '../components/ProgressPulseBoard';
import { parseProfile, type Workout } from './progression';
import { activityPulse, comparePulsePeriods } from './progressPulse';

const now = new Date(2026, 11, 8, 12);
const workout = (id: string, daysAgo: number): Workout => ({
  id, finishedAt: new Date(2026, 11, 8 - daysAgo, 10).toISOString(),
  durationMs: 35000, repetitions: 20, xp: 120,
});

describe('BF-107: activity projection uses a single identity across both periods', () => {
  it.each([7, 30] as const)('does not count contradictory dates for one ID in two %i-day periods', range => {
    const current = workout('conflicted', 0);
    const previous = workout('conflicted', range);
    const confirmed = workout('confirmed', 1);
    for (const records of [[current, previous, confirmed], [previous, confirmed, current]]) {
      const before = JSON.stringify(records);
      expect(comparePulsePeriods(records, now, range, 2, 'complete')).toMatchObject({
        current: { sessions: 1, reps: 20 }, previous: { sessions: 0 },
        historyLimited: true,
      });
      expect(JSON.stringify(records)).toBe(before);
    }
  });

  it('collapses equivalent duplicate observations without hiding conflicting exercise units', () => {
    const first = workout('same', 0);
    const equivalent = { ...first, exerciseId: 'squat' as const };
    const exact = comparePulsePeriods([first, equivalent], now, 7, 1, 'complete');
    expect(exact).toMatchObject({ current: { sessions: 1, reps: 20 }, historyLimited: false });
    expect(comparePulsePeriods([first, equivalent], now, 7, 2, 'complete').historyLimited).toBe(true);
    const conflict = { ...first, exerciseId: 'plank' as const, repetitions: 0, holdSeconds: 30 };
    expect(activityPulse([first, conflict], now, 7)).toMatchObject({ sessions: 0, reps: 0, holdSeconds: 0 });
    expect(comparePulsePeriods([first, conflict], now, 7, 1, 'complete').historyLimited).toBe(true);
  });

  it('marks a readable legacy profile with contradictory dates as incomplete in the actual activity card', () => {
    const profile = parseProfile({ xp: 240, coins: 70, workouts: [workout('same', 0), workout('same', 7)] });
    expect(profile.workouts).toHaveLength(2);
    const html = renderToStaticMarkup(createElement(ProgressPulseBoard, {
      profile, now, activityVisible: true, actionsDisabled: false,
      onTraining: () => {}, onAvatar: () => {},
    }));
    expect(html).toContain('data-history-limited="true"');
    expect(html).toContain('data-pulse-delta="unavailable"');
  });
});
