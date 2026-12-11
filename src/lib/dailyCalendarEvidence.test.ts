import { describe, expect, it } from 'vitest';
import { completedSquatsToday } from './dailyPlan';
import { canClaimQuest, claimDailyQuest, freshGame, QUEST_COINS, QUEST_XP } from './game';
import { activityPulse } from './progressPulse';
import { addCompletedWorkout, parseProfile, type Profile, type Workout } from './progression';

const player = (): Profile => ({
  xp: 120, coins: 35, workouts: [], game: { ...freshGame(), created: true },
});
const workout = (id: string, finishedAt: string): Workout => ({
  id, finishedAt, durationMs: 65000, repetitions: 20, xp: 120,
});

describe('BF-103: shared calendar evidence for daily goal and quest', () => {
  it.each([
    ['2026-02-30T12:00:00Z', '2026-03-02T12:00:00Z'],
    ['2026-04-31T12:00:00+02:00', '2026-05-01T10:00:00Z'],
    ['2025-02-29T12:00:00Z', '2025-03-01T12:00:00Z'],
    ['1900-02-29T12:00:00Z', '1900-03-01T12:00:00Z'],
    ['2026-03-02T12:00:00', '2026-03-02T12:00:00Z'],
    ['2026-03-02', '2026-03-02T00:00:00Z'],
    ['03/02/2026 12:00:00', '2026-03-02T12:00:00Z'],
  ])('does not turn an unverifiable completion %s into a daily reward', (raw, reference) => {
    const now = new Date(reference);
    const p = { ...player(), workouts: [workout('uncertain', raw)] };
    const before = JSON.stringify(p);
    expect(completedSquatsToday(p.workouts, now)).toBe(0);
    expect(canClaimQuest(p, now)).toBe(false);
    expect(claimDailyQuest(p, now)).toBe(p);
    expect(activityPulse(p.workouts, now).sessions).toBe(0);
    expect(JSON.stringify(p)).toBe(before);
  });

  it.each(['2000-02-29', '2024-02-29'])('accepts a real leap day and pays exactly once: %s', day => {
    const now = new Date(day + 'T12:00:00Z');
    const p = { ...player(), workouts: [
      workout('same', day + 'T12:00:00.000Z'),
      workout('same', day + 'T15:00:00+03:00'),
    ] };
    expect(completedSquatsToday(p.workouts, now)).toBe(20);
    expect(canClaimQuest(p, now)).toBe(true);
    const paid = claimDailyQuest(p, now);
    expect([paid.xp - p.xp, paid.coins - p.coins]).toEqual([QUEST_XP, QUEST_COINS]);
    expect(paid.workouts).toBe(p.workouts);
    expect(claimDailyQuest(paid, now)).toBe(paid);
  });

  it('does not assign the same valid identity to conflicting days or exercises', () => {
    const now = new Date(2026, 2, 2, 12);
    const today = workout('same', now.toISOString());
    const yesterday = workout('same', new Date(2026, 2, 1, 12).toISOString());
    const pushup: Workout = { ...today, exerciseId: 'pushup' };
    for (const other of [yesterday, pushup]) {
      for (const rows of [[today, other], [other, today]]) {
        const p = { ...player(), workouts: rows };
        expect(completedSquatsToday(rows, now)).toBe(0);
        expect(canClaimQuest(p, now)).toBe(false);
        expect(claimDailyQuest(p, now)).toBe(p);
        expect(activityPulse(rows, now).sessions).toBe(0);
      }
    }
  });

  it('keeps an independent valid completion eligible despite a conflicting identity', () => {
    const now = new Date(2026, 2, 2, 12);
    const today = workout('same', now.toISOString());
    const other = workout('same', new Date(2026, 2, 1, 12).toISOString());
    const p = { ...player(), workouts: [today, other, workout('independent', now.toISOString())] };
    expect(completedSquatsToday(p.workouts, now)).toBe(20);
    expect(canClaimQuest(p, now)).toBe(true);
  });

  it('ignores a malformed duplicate without erasing a valid timestamp', () => {
    const now = new Date(2026, 2, 2, 12);
    const valid = workout('same', now.toISOString());
    const invalid = workout('same', '2026-02-30T12:00:00Z');
    for (const rows of [[invalid, valid], [valid, invalid]]) {
      const p = { ...player(), workouts: rows };
      expect(completedSquatsToday(rows, now)).toBe(20);
      expect(canClaimQuest(p, now)).toBe(true);
    }
  });

  it('keeps a readable legacy wallet and its original date, but does not pay from it', () => {
    const now = new Date('2026-03-02T12:00:00Z');
    const p = parseProfile({ ...player(), workouts: [workout('legacy', '2026-02-30T12:00:00Z')] });
    expect(p.workouts).toHaveLength(1);
    expect(p.workouts[0].finishedAt).toBe('2026-02-30T12:00:00Z');
    expect([p.xp, p.coins]).toEqual([120, 35]);
    expect(claimDailyQuest(p, now)).toBe(p);
    const trained = addCompletedWorkout(p, 65000, now, { sessionId: 'new-valid' });
    expect(completedSquatsToday(trained.workouts, now)).toBe(20);
    const paid = claimDailyQuest(trained, now);
    expect([paid.xp - trained.xp, paid.coins - trained.coins]).toEqual([QUEST_XP, QUEST_COINS]);
    expect(claimDailyQuest(paid, now)).toBe(paid);
  });
});
