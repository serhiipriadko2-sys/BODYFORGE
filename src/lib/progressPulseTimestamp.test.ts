import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import ProgressPulseBoard from '../components/ProgressPulseBoard';
import { parseProfile, type Workout } from './progression';
import { activityPulse, comparePulsePeriods } from './progressPulse';

const workout = (id: string, finishedAt: string): Workout => ({
  id, finishedAt, durationMs: 35000, repetitions: 20, xp: 120,
});

describe('BF-107: calendar dates are evidence, not Date.parse rollover', () => {
  it.each([
    ['2026-02-30T12:00:00Z', '2026-03-03T12:00:00Z'],
    ['2026-04-31T12:00:00+02:00', '2026-05-02T12:00:00Z'],
    ['2025-02-29T12:00:00Z', '2025-03-02T12:00:00Z'],
    ['1900-02-29T12:00:00Z', '1900-03-02T12:00:00Z'],
    ['2026-03-02T12:00:00', '2026-03-03T12:00:00Z'],
    ['2026-03-02', '2026-03-03T12:00:00Z'],
    ['03/02/2026 12:00:00', '2026-03-03T12:00:00Z'],
  ])('does not assign unverifiable timestamp %s to a calendar day', (raw, reference) => {
    const rows = [workout('uncertain', raw)];
    const before = JSON.stringify(rows);
    for (const range of [7, 30] as const) {
      expect(activityPulse(rows, new Date(reference), range)).toMatchObject({ sessions: 0, reps: 0 });
      expect(comparePulsePeriods(rows, new Date(reference), range, 1, 'complete')).toMatchObject({
        historyLimited: true, current: { sessions: 0 }, previous: { sessions: 0 },
      });
    }
    expect(JSON.stringify(rows)).toBe(before);
  });

  it.each(['2000-02-29', '2024-02-29'])('accepts a real leap day and equivalent offset timestamp: %s', day => {
    const rows = [workout('same', day + 'T09:00:00.000Z'), workout('same', day + 'T12:00:00+03:00')];
    const now = new Date(day + 'T12:00:00Z');
    expect(comparePulsePeriods(rows, now, 7, 1, 'complete')).toMatchObject({
      historyLimited: false, current: { sessions: 1, reps: 20 },
    });
  });

  it('does not let an impossible timestamp override a real observation of the same identity', () => {
    const invalid = workout('same', '2026-02-30T12:00:00Z');
    const valid = workout('same', '2026-03-01T12:00:00.000Z');
    const now = new Date('2026-03-03T12:00:00Z');
    for (const rows of [[invalid, valid], [valid, invalid]]) {
      expect(comparePulsePeriods(rows, now, 7, 1, 'complete')).toMatchObject({
        historyLimited: false, current: { sessions: 1, reps: 20 },
      });
    }
  });

  it('does not claim complete coverage for an unresolved identity even when a supplied count is too small', () => {
    const rows = [workout('real', '2026-03-01T12:00:00Z'), workout('missing-date', 'broken')];
    expect(comparePulsePeriods(rows, new Date('2026-03-03T12:00:00Z'), 7, 1, 'complete')).toMatchObject({
      historyLimited: true, current: { sessions: 1 },
    });
  });

  it('keeps the original profile readable but renders the activity comparison as unavailable', () => {
    const profile = parseProfile({ xp: 240, coins: 70, workouts: [
      workout('real', '2026-03-01T12:00:00.000Z'), workout('impossible', '2026-02-30T12:00:00Z'),
    ] });
    expect(profile.workouts).toHaveLength(2);
    const before = JSON.stringify(profile);
    const html = renderToStaticMarkup(createElement(ProgressPulseBoard, {
      profile, now: new Date('2026-03-03T12:00:00Z'), activityVisible: true, actionsDisabled: false,
      onTraining: () => {}, onAvatar: () => {},
    }));
    expect(html).toContain('data-history-limited="true"');
    expect(html).toContain('data-pulse-delta="unavailable"');
    expect(JSON.stringify(profile)).toBe(before);
  });
});
