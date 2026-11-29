// BF-501: immutable V1 balance. Definitions describe existing local rules,
// not permission to award currency, activate campaigns or trust imported data.
// A future policy must have its own version and an approved migration.
export const ECONOMY_V1 = Object.freeze({
  version: 1 as const,
  xpPerLevel: 250,
  targets: Object.freeze({ repetitions: 20 as const, plankSeconds: 30 as const }),
  rewards: Object.freeze({
    'workout-base': Object.freeze({ xp: 120, coins: 35 }),
    'daily-login': Object.freeze({ xp: 0, coins: 10 }),
    'daily-squat': Object.freeze({ xp: 55, coins: 20 }),
    'tower-first-clear': Object.freeze({ xp: 65, coins: 30 }),
  }),
  outfitPrices: Object.freeze({ base: 0, ember: 60, steel: 100 }),
  muscle: Object.freeze({ maxLevel: 5, baseCost: 25, stepCost: 25 }),
  towerTargetsMs: Object.freeze([110000, 100000, 90000, 80000, 70000] as const),
});

export type RewardPolicyId = keyof typeof ECONOMY_V1.rewards;
type ObjectiveRequirements =
  | { kind: 'completed-session'; repetitions: 20; plankSeconds: 30 }
  | { kind: 'daily-login' }
  | { kind: 'daily-squat'; exerciseId: 'squat'; repetitions: 20 }
  | { kind: 'tower-first-clear'; exerciseId: 'squat'; repetitions: 20; targetsMs: typeof ECONOMY_V1.towerTargetsMs };

export interface ObjectiveDefinition {
  readonly version: 1;
  readonly objectiveId: RewardPolicyId;
  readonly eligibility: 'local-session' | 'created-fighter' | 'local-daily-history' | 'next-uncleared-floor';
  readonly requirements: Readonly<ObjectiveRequirements>;
  readonly rewardPolicyId: RewardPolicyId;
  readonly optional: true;
}

const definition = (value: ObjectiveDefinition): ObjectiveDefinition => Object.freeze({
  ...value, requirements: Object.freeze(value.requirements),
});

export const OBJECTIVES_V1: readonly ObjectiveDefinition[] = Object.freeze([
  definition({ version: 1, objectiveId: 'workout-base', eligibility: 'local-session',
    requirements: { kind: 'completed-session', ...ECONOMY_V1.targets },
    rewardPolicyId: 'workout-base', optional: true }),
  definition({ version: 1, objectiveId: 'daily-login', eligibility: 'created-fighter',
    requirements: { kind: 'daily-login' }, rewardPolicyId: 'daily-login', optional: true }),
  definition({ version: 1, objectiveId: 'daily-squat', eligibility: 'local-daily-history',
    requirements: { kind: 'daily-squat', exerciseId: 'squat', repetitions: ECONOMY_V1.targets.repetitions },
    rewardPolicyId: 'daily-squat', optional: true }),
  definition({ version: 1, objectiveId: 'tower-first-clear', eligibility: 'next-uncleared-floor',
    requirements: { kind: 'tower-first-clear', exerciseId: 'squat', repetitions: ECONOMY_V1.targets.repetitions,
      targetsMs: ECONOMY_V1.towerTargetsMs }, rewardPolicyId: 'tower-first-clear', optional: true }),
]);
