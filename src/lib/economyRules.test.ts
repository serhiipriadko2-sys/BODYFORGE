import { describe, expect, it } from 'vitest';
import * as rules from './economyRules';
import { LOGIN_COINS, QUEST_COINS, QUEST_XP, TOWER_COINS, TOWER_XP, OUTFITS, TOWER_FLOORS, MAX_MUSCLE_LEVEL, muscleCost } from './game';
import { TARGET_REPS, XP_REWARD, COIN_REWARD, getLevel, getLevelProgress } from './progression';
import { EXERCISE_GUIDES } from './trainingCatalog';

describe('BF-501 frozen legacy economics contract', () => {
  it('pins historical amounts independently of the current production exports', () => {
    const v = rules.ECONOMY_V1;
    expect(v.version).toBe(1);
    expect(v.xpPerLevel).toBe(250);
    expect(v.targets).toEqual({ repetitions: 20, plankSeconds: 30 });
    expect(v.rewards).toEqual({
      'workout-base': { xp: 120, coins: 35 },
      'daily-login': { xp: 0, coins: 10 },
      'daily-squat': { xp: 55, coins: 20 },
      'tower-first-clear': { xp: 65, coins: 30 },
    });
    expect(v.outfitPrices).toEqual({ base: 0, ember: 60, steel: 100 });
    expect(v.muscle).toEqual({ maxLevel: 5, baseCost: 25, stepCost: 25 });
    expect(v.towerTargetsMs).toEqual([110000, 100000, 90000, 80000, 70000]);
  });
  it('keeps production exports, goals, outfit prices and tower targets in agreement', () => {
    const v = rules.ECONOMY_V1;
    expect([XP_REWARD, COIN_REWARD]).toEqual([v.rewards['workout-base'].xp, v.rewards['workout-base'].coins]);
    expect(LOGIN_COINS).toBe(v.rewards['daily-login'].coins);
    expect([QUEST_XP, QUEST_COINS]).toEqual([v.rewards['daily-squat'].xp, v.rewards['daily-squat'].coins]);
    expect([TOWER_XP, TOWER_COINS]).toEqual([v.rewards['tower-first-clear'].xp, v.rewards['tower-first-clear'].coins]);
    expect(TARGET_REPS).toBe(v.targets.repetitions);
    expect(EXERCISE_GUIDES).toHaveLength(8);
    for (const guide of EXERCISE_GUIDES) {
      expect(guide.target).toBe(guide.id === 'plank' ? v.targets.plankSeconds : v.targets.repetitions);
      expect(guide.unit).toBe(guide.id === 'plank' ? 'seconds' : 'reps');
    }
    expect(Object.fromEntries(OUTFITS.map(x => [x.id, x.price]))).toEqual(v.outfitPrices);
    expect(TOWER_FLOORS.map(x => x.targetMs)).toEqual(v.towerTargetsMs);
    expect(MAX_MUSCLE_LEVEL).toBe(v.muscle.maxLevel);
    expect([0, 1, 2, 3, 4].map(muscleCost)).toEqual([25, 50, 75, 100, 125]);
    expect([0, 249, 250, 499, 500, -1].map(getLevel)).toEqual([1, 1, 2, 2, 3, 1]);
    expect(getLevelProgress(375)).toBe(.5);
  });
  it('declares immutable, unique objective and reward identities without activating a campaign', () => {
    const defs = rules.OBJECTIVES_V1;
    expect(defs.map(x => x.objectiveId)).toEqual(['workout-base', 'daily-login', 'daily-squat', 'tower-first-clear']);
    expect(new Set(defs.map(x => x.objectiveId)).size).toBe(defs.length);
    for (const d of defs) {
      expect(d.version).toBe(1);
      expect(d.optional).toBe(true);
      expect(Object.hasOwn(rules.ECONOMY_V1.rewards, d.rewardPolicyId)).toBe(true);
      expect(Object.isFrozen(d)).toBe(true);
      expect(Object.isFrozen(d.requirements)).toBe(true);
    }
    expect(Object.isFrozen(defs)).toBe(true);
    expect(Object.isFrozen(rules.ECONOMY_V1)).toBe(true);
    expect(Object.values(rules.ECONOMY_V1).filter(x => typeof x === 'object').every(Object.isFrozen)).toBe(true);
    expect(Object.values(rules.ECONOMY_V1.rewards).every(Object.isFrozen)).toBe(true);
    expect(defs.find(d => d.objectiveId === 'daily-squat')?.requirements).toEqual({ kind: 'daily-squat', exerciseId: 'squat', repetitions: 20 });
  });
});
