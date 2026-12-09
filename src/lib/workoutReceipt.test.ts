import { describe, expect, it } from 'vitest';
import { freshGame } from './game';
import { addCompletedWorkout, parseProfile, type Profile, type Workout } from './progression';
import { formatWorkoutRewardAmount, formatWorkoutRewardCopy, readWorkoutReceipt, summarizeWorkoutReward } from './workoutReceipt';

const date = new Date('2026-11-24T12:00:00.000Z');
const splits = Array.from({ length: 20 }, (_, index) => (index + 1) * 2_000);
const initial: Profile = {
  profileId: 'fighter', xp: 400, coins: 91, workouts: [], creditedWorkoutIds: [],
  game: { ...freshGame(), created: true, build: 'solid', outfit: 'ember', ownedOutfits: ['base', 'ember'] },
};
const roundTrip = (value: unknown) => parseProfile(JSON.parse(JSON.stringify(value)));

describe('versioned training evidence', () => {
  it('formats the credited workout amounts without altering fractional legacy balances or exact deltas', () => {
    const legacy = { ...initial, xp: 8.01, coins: 29.04 };
    const saved = roundTrip(addCompletedWorkout(legacy, 40_000, date, { sessionId: 'legacy-fraction' }));
    const reward = summarizeWorkoutReward(saved.workouts[0]);
    expect(reward).toEqual({ xp: 119.99999999999999, coins: 34.99999999999999, towerFirstClear: false });
    expect(formatWorkoutRewardAmount(reward!.xp)).toBe('120');
    expect(formatWorkoutRewardAmount(reward!.coins)).toBe('35');
    expect([saved.xp, saved.coins]).toEqual([128.01, 64.03999999999999]);
    expect(summarizeWorkoutReward(saved.workouts[0])).toEqual(reward);
  });

  it('formats combined grant rounding noise but preserves genuine fractional amounts', () => {
    expect(formatWorkoutRewardAmount(185 - 9e-11)).toBe('185');
    expect(formatWorkoutRewardAmount(65 + 9e-11)).toBe('65');
    expect(formatWorkoutRewardAmount(119.75)).toBe('119.75');
    expect(formatWorkoutRewardAmount(0.00000000001)).toBe('1e-11');
    expect(formatWorkoutRewardAmount(0)).toBe('0');
  });

  it.each([
    [119.75, '119,75', '119.75'],
    [0.125, '0,125', '0.125'],
    [1.0000000002, '1,0000000002', '1.0000000002'],
    [1e-11, '1e-11', '1e-11'],
    [185 - 9e-11, '185', '185'],
    [0, '0', '0'],
  ] as const)('localizes a recorded reward %s without introducing another rounding step', (amount, ru, en) => {
    expect(formatWorkoutRewardAmount(amount, 'ru')).toBe(ru);
    expect(formatWorkoutRewardAmount(amount, 'en')).toBe(en);
    expect(formatWorkoutRewardAmount(amount)).toBe(en);
    expect(Number(ru.replace(',', '.'))).toBe(Number(en));
  });

  it.each([
    [0, '0', 'монет'],
    [1, '1', 'монета'],
    [2, '2', 'монеты'],
    [4, '4', 'монеты'],
    [5, '5', 'монет'],
    [11, '11', 'монет'],
    [12, '12', 'монет'],
    [14, '14', 'монет'],
    [21, '21', 'монета'],
    [22, '22', 'монеты'],
    [25, '25', 'монет'],
    [35, '35', 'монет'],
    [1.25, '1,25', 'монеты'],
    [1.0000000002, '1,0000000002', 'монеты'],
    [1e-11, '1e-11', 'монеты'],
    [1 - 9e-11, '1', 'монета'],
  ] as const)('uses the unit matching the displayed coin amount %s without mutating evidence', (coins, text, unit) => {
    const reward = Object.freeze({ xp: 119.75, coins, towerFirstClear: false });
    expect(formatWorkoutRewardCopy(reward)).toEqual({ xp: '119,75', coins: text, coinUnit: unit });
    expect(formatWorkoutRewardCopy(reward, 'en')).toEqual({
      xp: '119.75', coins: text.replace(',', '.'), coinUnit: text === '1' ? 'coin' : 'coins',
    });
    expect(reward.coins).toBe(coins);
    expect(reward.xp).toBe(119.75);
  });

  it('records the two exact observed awards with distinct identities on a first tower clear', () => {
    const result = addCompletedWorkout(initial, 65_000, date, { mode: 'tower', sessionId: 'clear' });
    const receipt = readWorkoutReceipt(result.workouts[0]);
    expect(receipt).toMatchObject({
      schemaVersion: 1, workoutId: 'clear', goal: { unit: 'repetitions', target: 20 },
      grants: [
        { schemaVersion: 1, policyVersion: 1, rewardId: 'workout-base:clear', sourceType: 'workout-base',
          sourceId: 'clear', xpDelta: 120, coinDelta: 35, grantedAt: date.toISOString() },
        { schemaVersion: 1, policyVersion: 1, rewardId: 'tower-first-clear:clear', sourceType: 'tower-first-clear',
          sourceId: 'clear', xpDelta: 65, coinDelta: 30, grantedAt: date.toISOString() },
      ],
    });
    expect(result.xp - initial.xp).toBe(185);
    expect(result.coins - initial.coins).toBe(65);
    const reloaded = roundTrip(result);
    expect(readWorkoutReceipt(reloaded.workouts[0])).toEqual(receipt);
    expect(summarizeWorkoutReward(reloaded.workouts[0])).toEqual({ xp: 185, coins: 65, towerFirstClear: true });
    expect(addCompletedWorkout(reloaded, 65_000, date, { mode: 'tower', sessionId: 'clear' })).toBe(reloaded);
  });

  it('records distinct goals without inventing a tower grant when no floor was earned', () => {
    const failed = addCompletedWorkout(initial, 115_000, date, { mode: 'tower', sessionId: 'slow' });
    expect(readWorkoutReceipt(failed.workouts[0])?.grants.map((g) => g.sourceType)).toEqual(['workout-base']);
    expect(failed.game.highestClearedFloor).toBe(0);
    expect(summarizeWorkoutReward(failed.workouts[0])).toEqual({ xp: 120, coins: 35, towerFirstClear: false });
    const plank = addCompletedWorkout(failed, 31_500, date,
      { exerciseId: 'plank', holdSeconds: 30, sessionId: 'plank' });
    expect(readWorkoutReceipt(roundTrip(plank).workouts[0])).toMatchObject({
      goal: { unit: 'seconds', target: 30 }, grants: [{ xpDelta: 120, coinDelta: 35 }],
    });
    expect(plank.workouts[0]).toMatchObject({ repetitions: 0, holdSeconds: 30 });
    expect(plank.totals).toMatchObject({ workouts: 2, repetitions: 20, holdSeconds: 30 });
  });

  it('keeps the old history, full dedup, wallet, ghost and ownership intact', () => {
    const history: Workout[] = Array.from({ length: 60 }, (_, index) => ({
      id: 'legacy-' + index, finishedAt: date.toISOString(), durationMs: 60_000, repetitions: 20, xp: 100,
    }));
    const legacy = {
      ...initial, workouts: history, creditedWorkoutIds: [...history.map((w) => w.id), 'paid-outside-window'],
      totals: { workouts: 65, repetitions: 1300, bestDurationMs: 45_000 },
      game: { ...initial.game, bestGhost: { durationMs: 45_000, splitsMs: splits }, highestClearedFloor: 3 },
    };
    const restored = roundTrip(legacy);
    expect(restored).toEqual(legacy);
    expect(restored.workouts.every((w) => readWorkoutReceipt(w) === null && !('receipt' in w))).toBe(true);
    expect(summarizeWorkoutReward(restored.workouts[0])).toBeNull();
    const newer = roundTrip(addCompletedWorkout(restored, 49_000, date, { sessionId: 'newer', splitsMs: splits }));
    expect(newer.workouts).toHaveLength(60);
    expect(newer.workouts[1]).toEqual(history[0]);
    expect(newer.totals).toEqual({ workouts: 66, repetitions: 1320, bestDurationMs: 45_000 });
    expect(newer.game).toEqual(legacy.game);
    expect(newer.creditedWorkoutIds).toEqual([...legacy.creditedWorkoutIds, 'newer']);
    expect(addCompletedWorkout(newer, 49_000, date, { sessionId: 'paid-outside-window' })).toBe(newer);
    expect(roundTrip(newer)).toEqual(newer);
  });

  it('preserves opaque future and malformed receipts without treating any of them as known evidence', () => {
    const result = addCompletedWorkout(initial, 53_000, date, { sessionId: 'known' });
    const row = result.workouts[0];
    const known = readWorkoutReceipt(row)!;
    const options: unknown[] = [
      null, false, [], {}, { ...known, schemaVersion: 2, untouched: [1, 'x'] },
      { ...known, workoutId: 'wrong' }, { ...known, goal: { unit: 'seconds', target: 30 } },
      { ...known, grants: [] }, { ...known, grants: [null] },
      { ...known, grants: [{ ...known.grants[0], rewardId: 'forged' }] },
      { ...known, grants: [{ ...known.grants[0], policyVersion: 2 }] },
      { ...known, grants: [{ ...known.grants[0], coinDelta: -2 }] },
      { ...known, grants: [known.grants[0], known.grants[0]] },
    ];
    for (const receipt of options) {
      const source = { ...result, workouts: [{ ...row, receipt }] };
      const restored = roundTrip(source);
      expect(readWorkoutReceipt(restored.workouts[0])).toBeNull();
      expect(summarizeWorkoutReward(restored.workouts[0])).toBeNull();
      expect(restored).toEqual(source);
      expect(roundTrip(restored)).toEqual(restored);
      expect(addCompletedWorkout(restored, 53_000, date, { sessionId: 'known' })).toBe(restored);
    }
  });

  it('round-trips deterministic varied inputs without changing the applied wallet delta or granting twice', () => {
    let seed = 917;
    const sample = (max: number) => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed % max;
    };
    for (let index = 0; index < 96; index++) {
      const prior = { ...initial, xp: sample(5000) / 100, coins: sample(5000) / 100 };
      const mode = (['training', 'tower', 'ghost'] as const)[index % 3];
      const duration = 40_000 + sample(100_000);
      const sessionId = 'seed:' + index;
      const credited = addCompletedWorkout(prior, duration, date, { mode, sessionId });
      const reloaded = roundTrip(credited);
      const evidence = readWorkoutReceipt(reloaded.workouts[0])!;
      expect(evidence.grants.reduce((total, grant) => total + grant.xpDelta, 0)).toBeCloseTo(credited.xp - prior.xp, 10);
      expect(evidence.grants.reduce((total, grant) => total + grant.coinDelta, 0)).toBeCloseTo(credited.coins - prior.coins, 10);
      expect(addCompletedWorkout(reloaded, duration, date, { mode, sessionId })).toBe(reloaded);
      expect(roundTrip(reloaded)).toEqual(reloaded);
    }
  });
});
