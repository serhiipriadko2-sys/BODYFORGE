import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import ProgressPulseBoard from '../components/ProgressPulseBoard';
import { EMPTY_PROFILE } from './progression';
import { emptyZoneLevels } from './muscleZones';
import { activityPulse, comparePulsePeriods, weeklyPulse, type PulseRange } from './progressPulse';
import type { Workout } from './progression';
const workout = (id: string, date: Date, repetitions = 20): Workout => ({
  id, finishedAt: date.toISOString(), durationMs: 35000, repetitions, xp: 120,
});
describe('pulse dashboard — derived from stored, verified sessions', () => {
  it.each([
    { legs: 0, max: 5 }, { legs: 3, max: 5 }, { legs: 5, max: 5 }, { legs: 7, max: 48 },
  ])('draws all four rings and uses the saved legs level $legs of $max', ({ legs, max }) => {
    const baseGame = { ...EMPTY_PROFILE.game, muscles: { core: 2, back: 1, arms: 4, legs: max === 5 ? legs : 0 } };
    const game = max === 5 ? baseGame : { ...baseGame, zoneProgress: {
      version: 1 as const, levels: { ...emptyZoneLevels(), quads: legs },
    } };
    const html = renderToStaticMarkup(createElement(ProgressPulseBoard, {
      profile: { ...EMPTY_PROFILE, game }, now: new Date(2026, 9, 26, 12),
      activityVisible: false, actionsDisabled: false, onTraining: () => {}, onAvatar: () => {},
    }));
    expect([...html.matchAll(/data-pulse-ring="([^"]+)"/g)].map(match => match[1])).toEqual(['core','back','arms','legs']);
    const ring = html.match(/<g data-pulse-ring="legs"[^>]*>(.*?)<\/g>/)?.[1] ?? '';
    expect(ring).toContain('data-pulse-ring-track');
    if (legs) {
      expect(ring).toContain('data-pulse-ring-arc');
      expect(ring).toContain('stroke="#bacadd"');
      expect(ring).toContain('stroke-dasharray="100"');
      expect(Number(ring.match(/stroke-dashoffset="([^"]+)"/)?.[1])).toBeCloseTo(100 * (1 - legs / max));
    } else {
      expect(ring).not.toContain('data-pulse-ring-arc');
    }
  });

  it('places active-day and exercise-repetition totals INSIDE the activity card', () => {
    const now = new Date(2026, 9, 26, 12);
    const profile = { ...EMPTY_PROFILE, workouts: [
      workout('today', new Date(2026, 9, 26, 10)),
      workout('earlier', new Date(2026, 9, 24, 10)),
    ] };
    const html = renderToStaticMarkup(createElement(ProgressPulseBoard, {
      profile, now, activityVisible: true, actionsDisabled: false, onTraining: () => {}, onAvatar: () => {},
    }));
    const activity = html.split('class="pulse-trend-card"')[1]?.split('</article>')[0] ?? '';
    expect(activity).toContain('АКТИВНОСТЬ ТРЕНИРОВОК');
    expect(activity).toContain('data-period-reps="40"');
    expect(activity).toContain('data-active-days="2"');
    expect(activity).toContain('/7');
  });

  it('keeps activity hidden outside Camera and disables actions when a workout is in progress', () => {
    const props = { profile: EMPTY_PROFILE, now: new Date(2026, 9, 26, 12), onTraining: () => {}, onAvatar: () => {} };
    const hidden = renderToStaticMarkup(createElement(ProgressPulseBoard, {
      ...props, activityVisible: false, actionsDisabled: false,
    }));
    expect(hidden).toMatch(/<article class="pulse-trend-card"[^>]* hidden=""/);
    const busy = renderToStaticMarkup(createElement(ProgressPulseBoard, {
      ...props, activityVisible: true, actionsDisabled: true,
    }));
    expect(busy).not.toMatch(/<article class="pulse-trend-card"[^>]* hidden=""/);
    expect(busy.match(/<button[^>]* disabled=""[^>]*>/g)).toHaveLength(2);
  });

  it('never counts more than 7 or 30 active calendar days in the selected period', () => {
    const now = new Date(2026, 9, 26, 12);
    const sessions = Array.from({length: 30}, (_, i) =>
      workout('daily-' + i, new Date(2026, 9, 26 - i, 11)));
    const invalid = workout('incomplete', now, 13);
    const values = [...sessions, sessions[0], invalid];
    expect(activityPulse(values, now, 7)).toMatchObject({
      activeDays: 7, reps: 140, sessions: 7,
    });
    expect(activityPulse(values, now, 30)).toMatchObject({
      activeDays: 30, reps: 600, sessions: 30,
    });
    expect(activityPulse([], now, 7)).toMatchObject({ activeDays: 0, reps: 0 });
    expect(activityPulse([], now, 30)).toMatchObject({ activeDays: 0, reps: 0 });
  });
  it('has 7 local calendar buckets, including empty days, with no imaginary values', () => {
    const now = new Date(2026, 9, 26, 16);
    const data = weeklyPulse([], now);
    expect(data.days).toHaveLength(7);
    expect(data.days[6].date).toBe('2026-10-26');
    expect(data.days[0].date).toBe('2026-10-20');
    expect(data).toMatchObject({ sessions: 0, reps: 0, activeDays: 0, peak: 0 });
  });
  it('deduplicates session IDs, excludes incomplete and out-of-range rows', () => {
    const now = new Date(2026, 9, 26, 12);
    const today = new Date(2026, 9, 26, 10);
    const earlier = new Date(2026, 9, 24, 10);
    const old = new Date(2026, 9, 19, 10);
    const workouts = [
      workout('a', today), workout('a', today), workout('b', today),
      workout('c', earlier), workout('old', old), workout('partial', today, 10),
      { ...workout('broken', today), finishedAt: 'NaN' },
    ];
    const result = weeklyPulse(workouts, now);
    expect(result).toMatchObject({ sessions: 3, reps: 60, activeDays: 2, peak: 2 });
    expect(result.days[6]).toMatchObject({ sessions: 2, reps: 40 });
    expect(result.days[4]).toMatchObject({ sessions: 1, reps: 20 });
  });
  it('uses calendar boundaries rather than 168 hours and accepts DST weeks', () => {
    const now = new Date(2026, 9, 26, 1);
    const first = new Date(2026, 9, 20, 23, 59);
    expect(weeklyPulse([workout('edge', first)], now).sessions).toBe(1);
    expect(weeklyPulse([], new Date(NaN)).days).toHaveLength(0);
  });
  it('counts exactly thirty local dates across the New Year without adding phantom sessions', () => {
    const now = new Date(2026, 0, 2, 12);
    const workouts = [
      workout('first', new Date(2025, 11, 4, 18)),
      workout('last', new Date(2026, 0, 2, 9)),
      workout('mid', new Date(2025, 11, 22, 8)),
      workout('too-old', new Date(2025, 11, 3, 23, 59)),
    ];
    const data = activityPulse(workouts, now, 30);
    expect(data.days).toHaveLength(30);
    expect(data.days[0].date).toBe('2025-12-04');
    expect(data.days[29].date).toBe('2026-01-02');
    expect(data).toMatchObject({ sessions: 3, reps: 60, activeDays: 3, peak: 1 });
  });
  it('compares two equal, non-overlapping calendar periods without percentages', () => {
    const now = new Date(2026, 9, 26, 12);
    const entries = [
      workout('current-a', new Date(2026, 9, 20, 8)),
      workout('current-b', new Date(2026, 9, 26, 10)),
      workout('previous', new Date(2026, 9, 19, 10)),
      workout('outside', new Date(2026, 9, 12, 10)),
    ];
    const initial = JSON.stringify(entries);
    const result = comparePulsePeriods(entries, now, 7);
    expect(result).toMatchObject({
      deltaSessions: 1, historyLimited: false,
      current: { sessions: 2, activeDays: 2 },
      previous: { sessions: 1, activeDays: 1 },
    });
    expect(result.current.days[0].date).toBe('2026-10-20');
    expect(result.previous.days[6].date).toBe('2026-10-19');
    expect(JSON.stringify(entries)).toBe(initial);
  });
  it('does not double count an ID when the first matching row is unusable', () => {
    const now = new Date(2026, 9, 26, 12);
    const valid = workout('valid', new Date(2026, 9, 26, 11));
    const items = [
      { ...valid, repetitions: 11 },
      valid,
      valid,
      { ...workout('bad', new Date(2026, 9, 26, 11)), finishedAt: 'broken' },
    ];
    expect(activityPulse(items, now, 7)).toMatchObject({ sessions: 1, reps: 20 });
    expect(activityPulse(items, new Date(NaN), 30).days).toHaveLength(0);
    expect(activityPulse(items, now, 31 as PulseRange).days).toHaveLength(0);
  });
  it('includes saved plank holds as sessions without inventing repetitions', () => {
    const now = new Date(2026, 9, 27, 12);
    const squat = workout('squat', now);
    const pushup = { ...workout('pushup', now), exerciseId: 'pushup' as const };
    const plank: Workout = { ...workout('plank', now, 0), exerciseId: 'plank', holdSeconds: 30 };
    const invalid: Workout = { ...plank, id: 'unverified', holdSeconds: 20 };
    const data = weeklyPulse([squat, pushup, plank, plank, invalid], now);
    expect(data).toMatchObject({ sessions: 3, reps: 40, holdSeconds: 30, activeDays: 1 });
    expect(data.days[6]).toMatchObject({ sessions: 3, reps: 40, holdSeconds: 30 });
    expect(comparePulsePeriods([plank], now, 7).current).toMatchObject({
      sessions: 1, reps: 0, holdSeconds: 30,
    });
  });
  it('marks comparisons as insufficient when detailed history reaches 60 saved rows', () => {
    const now = new Date(2026, 9, 26, 12);
    const recent = Array.from({ length: 60 }, (_, i) => workout('id-' + i, new Date(2026, 9, 26, 8)));
    expect(comparePulsePeriods(recent, now, 30)).toMatchObject({
      historyLimited: true, current: { sessions: 60 }, previous: { sessions: 0 },
    });
  });
  it('marks hidden history even below 60 visible rows when lifetime counts prove missing sessions', () => {
    const now = new Date(2026, 10, 25, 12);
    const one = [workout('latest', now)];
    for (const range of [7, 30] as const) {
      expect(comparePulsePeriods(one, now, range, 4)).toMatchObject({
        historyLimited: true, current: { sessions: 1, activeDays: 1 },
      });
      expect(comparePulsePeriods(one, now, range, 1).historyLimited).toBe(false);
    }
  });

  it('labels known partial days as lower bounds and leaves unknown days absent from the plot', () => {
    const now = new Date(2026, 10, 25, 12);
    const render = (date: Date) => renderToStaticMarkup(createElement(ProgressPulseBoard, {
      profile: { ...EMPTY_PROFILE, workouts: [workout('visible', date)],
        totals: { workouts: 3, repetitions: 60, bestDurationMs: 35000 } },
      now, activityVisible: true, actionsDisabled: false, onTraining: () => {}, onAvatar: () => {},
    }));
    const complete = render(now).split('class="pulse-trend-card"')[1];
    expect(complete).toContain('data-history-limited="true"');
    expect(complete).toContain('≥20');
    expect(complete).toContain('нет доступных данных');
    expect(complete).toContain('data-pulse-delta="unavailable"');
    expect(complete).not.toContain('data-prior-sessions=');
    expect(complete.match(/<circle\b/g)).toHaveLength(1);
    expect(complete).not.toMatch(/<path\b[^>]*fill="url\(#pulse-chart-fill\)"/);
    const missing = render(new Date(2026, 10, 15, 12)).split('class="pulse-trend-card"')[1];
    expect(missing).not.toMatch(/<circle\b/);
    expect(missing).toContain('Нет данных за день');
    expect(missing).not.toContain('график показывает ноль');
  });

});
