// BF-501: deterministic, synthetic-only economic model, not an award engine.
// Never import this module into the app. No persistence or camera access.
import { ECONOMY_V1, type RewardPolicyId } from './economyRules.ts';
import { ZONE_IDS, ZONE_POINT_COST, ZONE_POINT_MAX, type MuscleZone } from './muscleZones.ts';
import type { Muscle, Outfit, WorkoutMode } from './game.ts';
import type { ExerciseId } from './trainingCatalog.ts';

const MUSCLE_IDS = ['arms', 'core', 'legs', 'back'] as const;
const OUTFIT_IDS = ['ember', 'steel'] as const;
const EXERCISES = ['squat','lunge','pushup','jumping-jack','high-knees','crunch','leg-raise','plank'] as const;
export type ProgressionKind = 'legacy' | 'regional';
export type SyntheticEvent =
  | { kind: 'workout'; day: number; id: string; exerciseId: ExerciseId; mode: WorkoutMode; durationMs: number }
  | { kind: 'login' | 'quest'; day: number }
  | { kind: 'outfit'; day: number; outfit: Outfit }
  | { kind: 'muscle'; day: number; muscle: Muscle }
  | { kind: 'zone'; day: number; zone: MuscleZone };

const BASE_AMOUNTS = Object.freeze({
  workoutXp: ECONOMY_V1.rewards['workout-base'].xp,
  workoutCoins: ECONOMY_V1.rewards['workout-base'].coins,
  loginCoins: ECONOMY_V1.rewards['daily-login'].coins,
  questXp: ECONOMY_V1.rewards['daily-squat'].xp,
  questCoins: ECONOMY_V1.rewards['daily-squat'].coins,
  towerXp: ECONOMY_V1.rewards['tower-first-clear'].xp,
  towerCoins: ECONOMY_V1.rewards['tower-first-clear'].coins,
  emberPrice: ECONOMY_V1.outfitPrices.ember,
  steelPrice: ECONOMY_V1.outfitPrices.steel,
  muscleBaseCost: ECONOMY_V1.muscle.baseCost,
  muscleStepCost: ECONOMY_V1.muscle.stepCost,
  zonePointCost: ZONE_POINT_COST,
});
type Amounts = { readonly [K in keyof typeof BASE_AMOUNTS]: number };
export type SimulationBalance = Amounts & { readonly id: string };
export const BASELINE_BALANCE: SimulationBalance = Object.freeze({ id: 'legacy-v1', ...BASE_AMOUNTS });
const amountKeys = Object.keys(BASE_AMOUNTS) as (keyof Amounts)[];
function validateBalance(balance: SimulationBalance): void {
  if (!balance || !/^(?:legacy-v1|candidate:[a-z0-9][a-z0-9-]{0,47})$/.test(balance.id) ||
      Object.keys(balance).length !== amountKeys.length + 1 ||
      amountKeys.some(key => !Object.hasOwn(balance, key) || !Number.isSafeInteger(balance[key]) ||
        balance[key] < 0 || balance[key] > 1_000_000)) throw Error('Invalid simulation balance');
  if (balance.id === BASELINE_BALANCE.id && amountKeys.some(k => balance[k] !== BASELINE_BALANCE[k])) {
    throw Error('Baseline balance cannot be overridden');
  }
}
// Candidate settings are explicit and isolated. There is deliberately no
// activation function, production import, localStorage key or policy migration.
export function candidateBalance(name: string, changes: Partial<Amounts>): SimulationBalance {
  if (Object.keys(changes).some(key => !Object.hasOwn(BASE_AMOUNTS, key))) throw Error('Unknown balance setting');
  const balance = Object.freeze({ ...BASE_AMOUNTS, ...changes, id: 'candidate:' + name });
  validateBalance(balance);
  return balance;
}
type Entry = { readonly policy: RewardPolicyId; readonly source: string; readonly xp: number; readonly coins: number };
export interface SimulationSnapshot {
  readonly xp: number; readonly coins: number; readonly highestFloor: number;
  readonly paidWorkouts: number; readonly loginClaims: number; readonly questClaims: number;
  readonly ownedOutfits: readonly Outfit[]; readonly outfit: Outfit;
  readonly points: Readonly<Record<string, number>>;
}
export interface SimulationResult {
  readonly final: SimulationSnapshot; readonly trace: readonly SimulationSnapshot[];
  readonly grants: readonly Entry[];
  readonly incomeCoins: number; readonly spentCoins: number; readonly firstPurchaseDay: number | null;
  readonly unavailableOutfits: number; readonly negativeWallet: boolean; readonly duplicatePayouts: number;
}
function assertEvent(event: SyntheticEvent): void {
  if (!event || !Number.isSafeInteger(event.day) || event.day < 0 || event.day > 3650) throw Error('Invalid synthetic day');
  switch (event.kind) {
    case 'workout':
      if (typeof event.id !== 'string' || !/^[a-zA-Z0-9-]{1,128}$/.test(event.id) ||
          !(EXERCISES as readonly string[]).includes(event.exerciseId) ||
          !['training', 'tower', 'ghost'].includes(event.mode) ||
          (event.exerciseId !== 'squat' && event.mode !== 'training') ||
          !Number.isSafeInteger(event.durationMs) || event.durationMs <= 0 ||
          (event.exerciseId === 'plank' && event.durationMs < ECONOMY_V1.targets.plankSeconds * 1000)) {
        throw Error('Invalid synthetic completion');
      }
      break;
    case 'outfit':
      if (event.outfit !== 'base' && !(OUTFIT_IDS as readonly string[]).includes(event.outfit)) throw Error('Unknown outfit');
      break;
    case 'muscle':
      if (!(MUSCLE_IDS as readonly string[]).includes(event.muscle)) throw Error('Unknown muscle');
      break;
    case 'zone':
      if (!ZONE_IDS.includes(event.zone)) throw Error('Unknown zone');
      break;
    case 'login': case 'quest': break;
    default: throw Error('Unknown synthetic event');
  }
}
function hasClaimAtOrAfter(claims: ReadonlySet<number>, day: number): boolean {
  for (const claimed of claims) if (claimed >= day) return true;
  return false;
}
export function simulateEconomy(
  events: readonly SyntheticEvent[], balance = BASELINE_BALANCE, kind: ProgressionKind = 'legacy',
): SimulationResult {
  validateBalance(balance);
  if (!Array.isArray(events) || events.length > 10_000 || (kind !== 'legacy' && kind !== 'regional')) throw Error('Invalid simulation scope');
  let xp = 0, coins = 0, highestFloor = 0, spentCoins = 0, incomeCoins = 0, negativeWallet = false;
  let firstPurchaseDay: number | null = null;
  const paidWorkouts = new Set<string>(), loginClaims = new Set<number>(), questClaims = new Set<number>();
  const owned = new Set<Outfit>(['base']);
  let outfit: Outfit = 'base';
  const points: Record<string, number> = Object.fromEntries((kind === 'legacy' ? MUSCLE_IDS : ZONE_IDS).map(id => [id, 0]));
  const recent: { day: number; exerciseId: ExerciseId }[] = [];
  const grants: Entry[] = [], identities = new Set<string>();
  const trace: SimulationSnapshot[] = [];
  let duplicatePayouts = 0;
  const snapshot = (): SimulationSnapshot => ({
    xp, coins, highestFloor, paidWorkouts: paidWorkouts.size,
    loginClaims: loginClaims.size, questClaims: questClaims.size,
    ownedOutfits: [...owned], outfit, points: { ...points },
  });
  const grant = (policy: RewardPolicyId, source: string, gainXp: number, gainCoins: number) => {
    // Count actual duplicate attempts at the model's grant boundary, not
    // normal retries blocked by eligibility or session identity.
    const identity = policy + ':' + source;
    if (identities.has(identity)) { duplicatePayouts++; return; }
    identities.add(identity);
    grants.push({ policy, source, xp: gainXp, coins: gainCoins });
    xp += gainXp; coins += gainCoins; incomeCoins += gainCoins;
  };
  const buy = (cost: number, day: number): boolean => {
    if (coins < cost) return false;
    coins -= cost; spentCoins += cost;
    if (firstPurchaseDay === null) firstPurchaseDay = day;
    return true;
  };
  const price = (id: 'ember' | 'steel') => id === 'ember' ? balance.emberPrice : balance.steelPrice;
  for (const event of events) {
    assertEvent(event);
    switch (event.kind) {
      case 'workout':
        if (paidWorkouts.has(event.id)) break;
        paidWorkouts.add(event.id);
        grant('workout-base', event.id, balance.workoutXp, balance.workoutCoins);
        recent.unshift({ day: event.day, exerciseId: event.exerciseId });
        if (recent.length > 60) recent.pop();
        if (event.mode === 'tower' && highestFloor < ECONOMY_V1.towerTargetsMs.length &&
            event.durationMs <= ECONOMY_V1.towerTargetsMs[highestFloor]) {
          highestFloor++;
          grant('tower-first-clear', String(highestFloor), balance.towerXp, balance.towerCoins);
        }
        break;
      case 'login':
        // Match the domain's monotone local-day high-water mark. An out-of-order
        // event is a clock-rollback stress case, never a new daily entitlement.
        if (!hasClaimAtOrAfter(loginClaims, event.day)) {
          loginClaims.add(event.day);
          grant('daily-login', String(event.day), 0, balance.loginCoins);
        }
        break;
      case 'quest':
        if (!hasClaimAtOrAfter(questClaims, event.day) &&
            recent.some(w => w.day === event.day && w.exerciseId === 'squat')) {
          questClaims.add(event.day);
          grant('daily-squat', String(event.day), balance.questXp, balance.questCoins);
        }
        break;
      case 'outfit':
        if (owned.has(event.outfit)) outfit = event.outfit;
        else if (event.outfit !== 'base' && buy(price(event.outfit), event.day)) {
          owned.add(event.outfit); outfit = event.outfit;
        }
        break;
      case 'muscle':
        if (kind === 'legacy' && points[event.muscle] < ECONOMY_V1.muscle.maxLevel &&
            buy(balance.muscleBaseCost + points[event.muscle] * balance.muscleStepCost, event.day)) points[event.muscle]++;
        break;
      case 'zone':
        // This scenario starts with regional V1. Migration from broad levels
        // is separately covered by the real domain's muscleZones tests.
        if (kind === 'regional' && points[event.zone] < ZONE_POINT_MAX &&
            buy(balance.zonePointCost, event.day)) points[event.zone]++;
        break;
    }
    negativeWallet ||= coins < 0 || xp < 0;
    trace.push(snapshot());
  }
  return { final: snapshot(), trace, grants, incomeCoins, spentCoins, firstPurchaseDay,
    unavailableOutfits: OUTFIT_IDS.filter(id => !owned.has(id) && coins < price(id)).length,
    negativeWallet, duplicatePayouts };
}

export const SCENARIOS = ['irregular', 'regular', 'active', 'no-missions', 'tower-replay', 'return-after-30'] as const;
export type Scenario = typeof SCENARIOS[number];
function randomFrom(seed: number) {
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) throw Error('Invalid simulation seed');
  let state = seed >>> 0;
  // 32-bit LCG; deterministic even for seed zero, not cryptographic RNG.
  return () => { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return state / 0x100000000; };
}
export function scenarioEvents(scenario: Scenario, seed: number, days = 60, kind: ProgressionKind = 'legacy'): SyntheticEvent[] {
  if (!(SCENARIOS as readonly string[]).includes(scenario) || !Number.isInteger(days) || days < 1 || days > 365 ||
      (kind !== 'legacy' && kind !== 'regional')) throw Error('Invalid scenario');
  const random = randomFrom(seed), events: SyntheticEvent[] = [];
  const chance = scenario === 'irregular' ? .28 : scenario === 'active' ? .72 : .5;
  let previousClaimDay: number | null = null;
  for (let day = 0; day < days; day++) {
    // Thirty complete absent days: no claim, no exercise, no penalties.
    if (scenario === 'return-after-30' && day >= 8 && day < 38) continue;
    if (scenario !== 'tower-replay' && random() >= chance) continue;
    if (scenario !== 'no-missions') {
      events.push({ kind: 'login', day }, { kind: 'login', day });
      // Replay a previously claimed date, never an unvisited day. A clock
      // rollback is a duplicate-payment stress case, not simulated attendance.
      if (previousClaimDay !== null) events.push({ kind: 'login', day: previousClaimDay });
      previousClaimDay = day;
    }
    const exerciseId = scenario === 'tower-replay' || random() < .6 ? 'squat'
      : EXERCISES[Math.floor(random() * EXERCISES.length)];
    const mode: WorkoutMode = scenario === 'tower-replay' ? 'tower' : 'training';
    const durationMs = mode === 'tower' ? (day === 0 ? 111000 : 65000)
      : exerciseId === 'plank' ? 35000 : 80000;
    const completion: SyntheticEvent = { kind: 'workout', day, id: 'session-' + day, exerciseId, mode, durationMs };
    // These are synthetic verified-completion events, not fitness prescriptions.
    events.push(completion, { ...completion });
    if (scenario !== 'no-missions') events.push({ kind: 'quest', day }, { kind: 'quest', day });
    events.push({ kind: 'outfit', day, outfit: 'ember' }, { kind: 'outfit', day, outfit: 'steel' },
      { kind: 'outfit', day, outfit: 'base' }, { kind: 'outfit', day, outfit: 'ember' });
    if (kind === 'legacy') events.push({ kind: 'muscle', day, muscle: MUSCLE_IDS[day % MUSCLE_IDS.length] });
    else events.push({ kind: 'zone', day, zone: ZONE_IDS[day % ZONE_IDS.length] });
  }
  return events;
}
export function runEconomyStudy(seed: number, profilesPerScenario = 32, days = 60, balance = BASELINE_BALANCE) {
  const random = randomFrom(seed);
  validateBalance(balance);
  if (!Number.isInteger(profilesPerScenario) || profilesPerScenario < 1 || profilesPerScenario > 128 ||
      !Number.isInteger(days) || days < 1 || days > 365) throw Error('Invalid study size');
  const kinds: readonly ProgressionKind[] = ['legacy', 'regional'];
  // Pair the same visits, exercises and retries across progression kinds and
  // candidate balances. Only the purchase branch or policy amounts can differ.
  const pairedSeeds = SCENARIOS.map(() =>
    Array.from({ length: profilesPerScenario }, () => Math.floor(random() * 0x100000000)));
  type AggregateInput = Omit<SimulationResult, 'trace' | 'grants'>;
  const strata = kinds.flatMap(kind => SCENARIOS.map((scenario, i) => {
    const results: AggregateInput[] = pairedSeeds[i].map(profileSeed => {
      const result = simulateEconomy(scenarioEvents(scenario, profileSeed, days, kind), balance, kind);
      // Do not retain all per-event traces and grants across a study stratum.
      return { final: result.final, incomeCoins: result.incomeCoins, spentCoins: result.spentCoins,
        firstPurchaseDay: result.firstPurchaseDay, unavailableOutfits: result.unavailableOutfits,
        negativeWallet: result.negativeWallet, duplicatePayouts: result.duplicatePayouts };
    });
    const purchaseDays = results.map(r => r.firstPurchaseDay).filter((d): d is number => d !== null).sort((a,b) => a-b);
    const sum = (f: (r: AggregateInput) => number) => results.reduce((n,r) => n + f(r), 0);
    const quantile = (q: number) => purchaseDays.length ? purchaseDays[Math.ceil(q * purchaseDays.length)-1] : null;
    return { kind, scenario, profiles: results.length,
      incomeCoins: sum(r => r.incomeCoins), spentCoins: sum(r => r.spentCoins), finalCoins: sum(r => r.final.coins),
      completedWorkouts: sum(r => r.final.paidWorkouts), loginClaims: sum(r => r.final.loginClaims),
      questClaims: sum(r => r.final.questClaims), firstClears: sum(r => r.final.highestFloor),
      firstPurchase: { days: purchaseDays, noPurchase: results.length - purchaseDays.length, p50: quantile(.5), p90: quantile(.9) },
      unavailableOutfits: sum(r => r.unavailableOutfits), outfitOpportunities: results.length * OUTFIT_IDS.length,
      unavailableOutfitShare: sum(r => r.unavailableOutfits) / (results.length * OUTFIT_IDS.length),
      negativeWalletProfiles: sum(r => Number(r.negativeWallet)), duplicatePayouts: sum(r => r.duplicatePayouts) };
  }));
  return { schemaVersion: 1, evidence: 'synthetic-only', balanceId: balance.id, seed, days,
    profiles: strata.reduce((n,s) => n + s.profiles, 0), strata };
}
