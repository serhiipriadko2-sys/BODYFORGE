import { describe, expect, it, vi } from 'vitest';
import { BASELINE_BALANCE, SCENARIOS, candidateBalance, runEconomyStudy, scenarioEvents, simulateEconomy,
  type ProgressionKind, type SyntheticEvent } from './economySimulation';
import { buyOrEquipOutfit, claimDailyQuest, claimLogin, createFighter, freshGame, upgradeMuscle, upgradeMuscleZone } from './game';
import { addCompletedWorkout, EMPTY_PROFILE, parseProfile, type Profile } from './progression';

function domainTrace(events: readonly SyntheticEvent[], kind: ProgressionKind) {
  let profile: Profile = createFighter({ ...EMPTY_PROFILE, game: freshGame(), workouts: [] },
    'lean', 'QA', kind === 'regional');
  return events.map(event => {
    const at = new Date(2026, 0, 1 + event.day, 12);
    switch (event.kind) {
      case 'workout':
        profile = addCompletedWorkout(profile, event.durationMs, at, {
          sessionId: event.id, mode: event.mode, exerciseId: event.exerciseId,
          ...(event.exerciseId === 'plank' ? { holdSeconds: 30 } : {}),
        }); break;
      case 'login': profile = claimLogin(profile, at); break;
      case 'quest': profile = claimDailyQuest(profile, at); break;
      case 'outfit': profile = buyOrEquipOutfit(profile, event.outfit); break;
      case 'muscle': profile = upgradeMuscle(profile, event.muscle); break;
      case 'zone': profile = upgradeMuscleZone(profile, event.zone); break;
    }
    // Real serialization boundary after every synthetic event.
    profile = parseProfile(JSON.parse(JSON.stringify(profile)));
    return { xp: profile.xp, coins: profile.coins, highestFloor: profile.game.highestClearedFloor,
      paidWorkouts: profile.creditedWorkoutIds?.length ?? 0,
      loginClaims: profile.game.claimedLoginDays?.length ?? 0, questClaims: profile.game.claimedQuestDays?.length ?? 0,
      ownedOutfits: profile.game.ownedOutfits, outfit: profile.game.outfit,
      points: kind === 'legacy' ? profile.game.muscles : profile.game.zoneProgress?.levels };
  });
}
describe('BF-501 synthetic economy, independent model vs production domain', () => {
  for (const kind of ['legacy', 'regional'] as const) {
    const cases = SCENARIOS.flatMap(scenario => [0, 1, 123456789, 0xffffffff].map(seed => ({ scenario, seed })));
    // One deterministic case per seed. Avoid coupling independent oracle traces
    // to the same wall-clock deadline; keep every original assertion.
    it.each(cases)('matches actual transitions and serialized wallets in ' + kind + ' / $scenario / seed=$seed', ({ scenario, seed }) => {
      const events = scenarioEvents(scenario, seed, 80, kind);
      const model = simulateEconomy(events, BASELINE_BALANCE, kind);
      expect(model.trace).toEqual(domainTrace(events, kind));
      expect(model.final.coins).toBe(model.incomeCoins - model.spentCoins);
      expect(model.negativeWallet).toBe(false);
      expect(model.duplicatePayouts).toBe(0);
      expect(new Set(model.grants.map(g => g.policy + ':' + g.source)).size).toBe(model.grants.length);
    });
  }
  it('pins repeat, wrong exercise, exact price, first-clear and replay boundaries', () => {
    const first = { kind: 'workout', day: 0, id: 'first', exerciseId: 'squat', mode: 'tower', durationMs: 110000 } as const;
    const events: SyntheticEvent[] = [{ kind: 'quest', day: 0 }, first, first,
      { kind: 'login', day: 0 }, { kind: 'login', day: 0 }, { kind: 'quest', day: 0 }, { kind: 'quest', day: 0 },
      { kind: 'outfit', day: 0, outfit: 'ember' }, { kind: 'outfit', day: 0, outfit: 'base' }, { kind: 'outfit', day: 0, outfit: 'ember' },
      { kind: 'workout', day: 1, id: 'plank', exerciseId: 'plank', mode: 'training', durationMs: 30000 },
      { kind: 'quest', day: 1 }, { kind: 'login', day: 0 }];
    const model = simulateEconomy(events);
    expect(model.trace).toEqual(domainTrace(events, 'legacy'));
    expect(model.final).toMatchObject({ xp: 360, coins: 70, highestFloor: 1, paidWorkouts: 2, loginClaims: 1, questClaims: 1, ownedOutfits: ['base', 'ember'] });
    expect(model.incomeCoins).toBe(130);
    expect(model.spentCoins).toBe(60);
    expect(model.firstPurchaseDay).toBe(0);
    const tower = simulateEconomy(scenarioEvents('tower-replay', 0, 80));
    expect(tower.final.highestFloor).toBe(5);
    expect(tower.grants.filter(g => g.policy === 'tower-first-clear')).toHaveLength(5);
    expect(tower.grants.filter(g => g.policy === 'workout-base')).toHaveLength(80);
  });
  it('preserves the last-60 quest eligibility boundary and an old paid session identity', () => {
    const squat = { kind: 'workout', day: 0, id: 'old', exerciseId: 'squat', mode: 'training', durationMs: 80000 } as const;
    const events: SyntheticEvent[] = [squat, ...Array.from({ length: 60 }, (_, i): SyntheticEvent => ({
      kind: 'workout', day: i + 1, id: 'other-' + i, exerciseId: 'pushup', mode: 'training', durationMs: 80000,
    })), squat, { kind: 'quest', day: 0 }];
    const model = simulateEconomy(events);
    expect(model.trace).toEqual(domainTrace(events, 'legacy'));
    expect(model.final.paidWorkouts).toBe(61);
    expect(model.final.questClaims).toBe(0);
  });
  it('blocks out-of-order daily rewards in both the model and the domain', () => {
    const events: SyntheticEvent[] = [
      { kind:'login', day:2 },
      { kind:'workout', day:1, id:'early', exerciseId:'squat', mode:'training', durationMs:80000 },
      { kind:'workout', day:2, id:'late', exerciseId:'squat', mode:'training', durationMs:80000 },
      { kind:'quest', day:2 }, { kind:'login', day:1 }, { kind:'quest', day:1 },
    ];
    const model = simulateEconomy(events);
    expect(model.trace).toEqual(domainTrace(events, 'legacy'));
    expect(model.final.loginClaims).toBe(1);
    expect(model.final.questClaims).toBe(1);
  });
  it('generates identical events and aggregate output for a fixed seed without storage or ambient randomness', () => {
    const random = vi.spyOn(Math, 'random').mockImplementation(() => { throw Error('ambient random forbidden'); });
    const read = vi.fn(() => { throw Error('storage forbidden'); });
    vi.stubGlobal('localStorage', { getItem: read, setItem: read, removeItem: read });
    try {
      const first = runEconomyStudy(501, 4, 60), second = runEconomyStudy(501, 4, 60);
      expect(first).toEqual(second);
      expect(first.profiles).toBe(48);
      expect(first.strata).toHaveLength(12);
    for (const scenario of SCENARIOS) {
      const pair = first.strata.filter(s => s.scenario === scenario);
      expect(pair).toHaveLength(2);
      expect(pair[0].incomeCoins).toBe(pair[1].incomeCoins);
    }
      expect(first.strata.every(s => s.finalCoins === s.incomeCoins - s.spentCoins && !s.negativeWalletProfiles && !s.duplicatePayouts)).toBe(true);
      expect(first.strata.every(s => s.firstPurchase.days.length + s.firstPurchase.noPurchase === s.profiles)).toBe(true);
      expect(read).not.toHaveBeenCalled();
      expect(random).not.toHaveBeenCalled();
    } finally { random.mockRestore(); vi.unstubAllGlobals(); }
  });
  it('keeps the candidate separate and compares exactly the same synthetic population', () => {
    const baseline = runEconomyStudy(501, 4, 60);
    const candidate = candidateBalance('test-only', { workoutCoins: 0, emberPrice: 1000000 });
    const changed = runEconomyStudy(501, 4, 60, candidate);
    expect(changed.balanceId).toBe('candidate:test-only');
    expect(changed.strata.map(s => [s.kind, s.scenario, s.profiles])).toEqual(baseline.strata.map(s => [s.kind, s.scenario, s.profiles]));
    expect(changed.strata.map(s => s.incomeCoins)).not.toEqual(baseline.strata.map(s => s.incomeCoins));
    expect(runEconomyStudy(501, 4, 60)).toEqual(baseline);
    expect(BASELINE_BALANCE.workoutCoins).toBe(35);
    expect(Object.isFrozen(candidate)).toBe(true);
    expect(() => simulateEconomy([], { ...BASELINE_BALANCE, workoutCoins: 36 })).toThrow(/Baseline/);
  });
  it.each([-1, NaN, Infinity, 1.5, 1000001])('rejects invalid candidate amount %s', amount => {
    expect(() => candidateBalance('bad', { workoutCoins: amount })).toThrow(/Invalid/);
  });
  it('rejects unknown balance keys, event types, impossible completions and unbounded studies', () => {
    expect(() => candidateBalance('bad', { foo: 1 } as never)).toThrow(/Unknown/);
    expect(() => candidateBalance('BAD', {})).toThrow(/Invalid/);
    expect(() => simulateEconomy([{ kind: 'unknown', day: 0 } as never])).toThrow(/Unknown/);
    expect(() => simulateEconomy([{ kind: 'login', day: -1 }])).toThrow(/Invalid/);
    expect(() => simulateEconomy([{ kind: 'workout', day: 0, id: 'bad', exerciseId: 'plank', mode: 'training', durationMs: 29999 }])).toThrow(/Invalid/);
    expect(() => runEconomyStudy(0, 129)).toThrow(/Invalid/);
    expect(() => scenarioEvents('regular', -1)).toThrow(/Invalid/);
    expect(() => runEconomyStudy(0, 1, 366)).toThrow(/Invalid/);
  });
  it('keeps the no-mission and absence scenarios voluntary, with no negative transfers', () => {
    const no = scenarioEvents('no-missions', 5);
    expect(no.some(e => e.kind === 'login' || e.kind === 'quest')).toBe(false);
    const back = scenarioEvents('return-after-30', 5, 60);
    expect(back.some(e => e.day >= 8 && e.day < 38)).toBe(false);
    for (const kind of ['legacy', 'regional'] as const) {
      for (const scenario of SCENARIOS) {
        const events = scenarioEvents(scenario, 5, 80, kind);
        const visitDays = new Set(events.filter(e => e.kind === 'workout').map(e => e.day));
        expect(events.filter(e => e.kind === 'login').every(e => visitDays.has(e.day))).toBe(true);
      }
    }
    expect(back.some(e => e.kind === 'workout' && e.day >= 38)).toBe(true);
  });
});
