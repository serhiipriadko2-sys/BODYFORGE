/**
 * BODYFORGE solo game rules. Everything here is local-only, not an online
 * authority: wallet, quests and recorded camera scores must be revalidated
 * by a server before any competitive use.
 */
import type { Profile } from './progression';
import type { ActivityHistoryIndex } from './activityHistory';
import { completedSquatsToday, localDay } from './workoutCalendar';
import { ECONOMY_V1, compatibleRewardBalance, RewardArithmeticError } from './economyRules';
import { emptyZoneLevels, isMuscleZone, legacyProjection, normalizeZoneProgress, zoneLevelsForGame, ZONE_POINT_COST, ZONE_POINT_MAX, type MuscleZone, type ZoneProgress } from './muscleZones';

export type BodyBuild = 'lean' | 'solid' | 'full';
export type Muscle = 'arms' | 'core' | 'legs' | 'back';
export type Outfit = 'base' | 'ember' | 'steel';
export type WorkoutMode = 'training' | 'tower' | 'ghost';

export const MUSCLES: ReadonlyArray<{ id: Muscle; label: string; description: string }> = [
  { id: 'arms', label: 'Руки', description: 'Плечи, бицепсы и трицепсы' },
  { id: 'core', label: 'Корпус', description: 'Грудь, пресс и боковые мышцы' },
  { id: 'legs', label: 'Ноги', description: 'Сила приседа' },
  { id: 'back', label: 'Спина', description: 'Ширина и осанка' },
];

export const OUTFITS: ReadonlyArray<{ id: Outfit; label: string; price: number; detail: string }> = [
  { id: 'base', label: 'Стартовый комплект', price: ECONOMY_V1.outfitPrices.base, detail: 'Тренировочные шорты' },
  { id: 'ember', label: 'Огненный след', price: ECONOMY_V1.outfitPrices.ember, detail: 'Форма с медными акцентами' },
  { id: 'steel', label: 'Холодная сталь', price: ECONOMY_V1.outfitPrices.steel, detail: 'Тёмная металлическая форма' },
];

export const TOWER_FLOORS = [
  { floor: 1, name: 'Искра', bot: 'УЧЕНИК', targetMs: ECONOMY_V1.towerTargetsMs[0] },
  { floor: 2, name: 'Уголь', bot: 'ПОДМАСТЕРЬЕ', targetMs: ECONOMY_V1.towerTargetsMs[1] },
  { floor: 3, name: 'Молот', bot: 'КУЗНЕЦ', targetMs: ECONOMY_V1.towerTargetsMs[2] },
  { floor: 4, name: 'Закалка', bot: 'МАСТЕР', targetMs: ECONOMY_V1.towerTargetsMs[3] },
  { floor: 5, name: 'Сталь', bot: 'ЧЕМПИОН', targetMs: ECONOMY_V1.towerTargetsMs[4] },
] as const;

export const LOGIN_COINS = ECONOMY_V1.rewards['daily-login'].coins;
export const QUEST_XP = ECONOMY_V1.rewards['daily-squat'].xp;
export const QUEST_COINS = ECONOMY_V1.rewards['daily-squat'].coins;
export const TOWER_XP = ECONOMY_V1.rewards['tower-first-clear'].xp;
export const TOWER_COINS = ECONOMY_V1.rewards['tower-first-clear'].coins;

export interface GameState {
  created: boolean;
  nickname: string;
  build: BodyBuild;
  muscles: Record<Muscle, number>;
  /** Optional versioned regional progression; null preserves a corruption gate. */
  zoneProgress?: ZoneProgress | null;
  outfit: Outfit;
  ownedOutfits: Outfit[];
  lastLoginDay: string | null;
  lastQuestClaimDay: string | null;
  /** Optional on legacy saves; last-claimed dates alone cannot detect clock rollback. */
  claimedLoginDays?: string[];
  claimedQuestDays?: string[];
  highestClearedFloor: number;
  bestGhost: { durationMs: number; splitsMs: number[] } | null;
}

export function freshGame(): GameState {
  return {
    created: false,
    nickname: 'НОВЫЙ БОЕЦ',
    build: 'lean',
    muscles: { arms: 0, core: 0, legs: 0, back: 0 },
    outfit: 'base',
    ownedOutfits: ['base'],
    lastLoginDay: null,
    lastQuestClaimDay: null,
    highestClearedFloor: 0,
    bestGhost: null,
  };
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
function validDay(value: unknown): string | null {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value ? value : null;
}

function claimedDays(value: unknown, legacy: unknown): string[] {
  const entries: unknown[] = Array.isArray(value) ? value : [];
  return [...new Set([...entries, legacy].map(validDay).filter((day): day is string => day !== null))];
}
const validBuild = (v: unknown): v is BodyBuild => v === 'lean' || v === 'solid' || v === 'full';
const validOutfit = (v: unknown): v is Outfit => v === 'base' || v === 'ember' || v === 'steel';
export const MAX_MUSCLE_LEVEL = ECONOMY_V1.muscle.maxLevel;
const muscleLevel = (value: unknown) =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= MAX_MUSCLE_LEVEL ? value : 0;

export function normalizeGame(value: unknown): GameState {
  const base = freshGame();
  if (!isRecord(value)) return base;
  const rawMuscles = isRecord(value.muscles) ? value.muscles : {};
  const zoneProgress = Object.hasOwn(value, 'zoneProgress') ? normalizeZoneProgress(value.zoneProgress) : undefined;
  const legacyMuscles = { arms: muscleLevel(rawMuscles.arms), core: muscleLevel(rawMuscles.core), legs: muscleLevel(rawMuscles.legs), back: muscleLevel(rawMuscles.back) };
  const owned: Outfit[] = Array.isArray(value.ownedOutfits)
    ? value.ownedOutfits.filter((item): item is Outfit => validOutfit(item)) : [];
  const ownedOutfits: Outfit[] = Array.from(new Set<Outfit>(['base', ...owned]));
  const rawGhost = isRecord(value.bestGhost) ? value.bestGhost : null;
  const duration = rawGhost?.durationMs;
  const splits: unknown[] = rawGhost && Array.isArray(rawGhost.splitsMs) ? rawGhost.splitsMs : [];
  const bestGhost = typeof duration === 'number' && Number.isFinite(duration) && duration > 0
    && splits.length === ECONOMY_V1.targets.repetitions
    && Array.from(splits).every((ms): ms is number => typeof ms === 'number' && Number.isFinite(ms) && ms >= 0 && ms <= duration)
    && Array.from(splits).every((ms, index) => typeof ms === 'number' && (index === 0 || (typeof splits[index - 1] === 'number' && ms >= (splits[index - 1] as number))))
    ? { durationMs: duration, splitsMs: [...splits] as number[] } : null;

  return {
    created: value.created === true,
    nickname: typeof value.nickname === 'string' && value.nickname.trim().length > 0
      ? value.nickname.trim().slice(0, 20) : base.nickname,
    build: validBuild(value.build) ? value.build : base.build,
    muscles: zoneProgress ? legacyProjection(zoneProgress.levels) : legacyMuscles,
    ...(zoneProgress === undefined ? {} : { zoneProgress }),
    ownedOutfits,
    outfit: validOutfit(value.outfit) && ownedOutfits.includes(value.outfit) ? value.outfit : 'base',
    lastLoginDay: validDay(value.lastLoginDay),
    lastQuestClaimDay: validDay(value.lastQuestClaimDay),
    ...('claimedLoginDays' in value ? { claimedLoginDays: claimedDays(value.claimedLoginDays, value.lastLoginDay) } : {}),
    ...('claimedQuestDays' in value ? { claimedQuestDays: claimedDays(value.claimedQuestDays, value.lastQuestClaimDay) } : {}),
    highestClearedFloor: typeof value.highestClearedFloor === 'number'
      && Number.isInteger(value.highestClearedFloor)
      ? Math.min(TOWER_FLOORS.length, Math.max(0, value.highestClearedFloor)) : 0,
    bestGhost,
  };
}

export { localDay } from './workoutCalendar';

export function muscleCost(currentLevel: number): number {
  return ECONOMY_V1.muscle.baseCost + Math.max(0, currentLevel) * ECONOMY_V1.muscle.stepCost;
}

export function createFighter(profile: Profile, build: BodyBuild, nickname: string, regional = false): Profile {
  const name = nickname.trim().slice(0, 20);
  if (profile.game.created || name.length < 2 || !validBuild(build) || (build === 'full' && !regional)) return profile;
  return { ...profile, game: { ...profile.game, created: true, build, nickname: name, ...(regional ? { zoneProgress: { version: 1, levels: emptyZoneLevels() }, muscles: { arms: 0, core: 0, legs: 0, back: 0 } } : {}) } };
}

/** Preserve readable legacy balances, but never grant a paid item when binary64
 * arithmetic cannot represent the exact configured debit. */
export function exactDebit(balance: number, price: number): number | null {
  if (!Number.isFinite(balance) || balance < 0 || !Number.isSafeInteger(price) || price < 0 || balance < price) return null;
  const next = balance - price;
  return next >= 0 && balance - next === price ? next : null;
}

export function upgradeMuscle(profile: Profile, muscle: Muscle): Profile {
  if (profile.game.zoneProgress !== undefined || !MUSCLES.some((entry) => entry.id === muscle)) return profile;
  const currentLevel = profile.game.muscles[muscle];
  if (!profile.game.created || !Number.isFinite(profile.coins) || profile.coins < 0 ||
      !Number.isInteger(currentLevel) || currentLevel < 0 || currentLevel >= MAX_MUSCLE_LEVEL) return profile;
  const coins = exactDebit(profile.coins, muscleCost(currentLevel));
  if (coins === null) return profile;
  return {
    ...profile,
    coins,
    game: {
      ...profile.game,
      muscles: { ...profile.game.muscles, [muscle]: currentLevel + 1 },
    },
  };
}

/** One paid point changes exactly one anatomical zone. Old broad upgrades are migrated only on success. */
export function upgradeMuscleZone(profile: Profile, zone: MuscleZone): Profile {
  if (!isMuscleZone(zone) || !profile.game.created) return profile;
  const coins = exactDebit(profile.coins, ZONE_POINT_COST);
  if (coins === null) return profile;
  const levels = zoneLevelsForGame(profile.game);
  if (!levels || levels[zone] >= ZONE_POINT_MAX) return profile;
  const next = { ...levels, [zone]: levels[zone] + 1 };
  return { ...profile, coins, game: { ...profile.game, zoneProgress: { version: 1, levels: next }, muscles: legacyProjection(next) } };
}

export function buyOrEquipOutfit(profile: Profile, outfit: Outfit): Profile {
  if (!profile.game.created || !Number.isFinite(profile.coins) || profile.coins < 0) return profile;
  const definition = OUTFITS.find((item) => item.id === outfit);
  if (!definition) return profile;
  const alreadyOwned = profile.game.ownedOutfits.includes(outfit);
  if (alreadyOwned && profile.game.outfit === outfit) return profile;
  const coins = alreadyOwned ? profile.coins : exactDebit(profile.coins, definition.price);
  if (coins === null) return profile;
  return {
    ...profile,
    coins,
    game: {
      ...profile.game,
      outfit,
      ownedOutfits: alreadyOwned
        ? profile.game.ownedOutfits
        : [...profile.game.ownedOutfits, outfit],
    },
  };
}

export function hasClaimedDailyReward(game: GameState, kind: 'login' | 'quest', now: Date): boolean {
  const day = localDay(now);
  const claimed = kind === 'login' ? game.claimedLoginDays : game.claimedQuestDays;
  const legacy = validDay(kind === 'login' ? game.lastLoginDay : game.lastQuestClaimDay);
  if (claimedDays(claimed, legacy).includes(day)) return true;
  // Legacy saves have only the last claimed date, not a complete claim set.
  // An earlier date may already have been paid, so fail closed while that
  // history is unavailable. A successful claim materializes claimed*Days;
  // afterwards exact history still permits a genuinely unclaimed date after
  // correcting a future clock, without reopening either old claim.
  return !Array.isArray(claimed) && legacy !== null && day <= legacy;
}

export function canClaimLogin(profile: Profile, now = new Date()): boolean {
  return profile.game.created && validDay(localDay(now)) !== null
    && !hasClaimedDailyReward(profile.game, 'login', now);
}

export function claimLogin(profile: Profile, now = new Date()): Profile {
  if (!canClaimLogin(profile, now)) return profile;
  const coins = compatibleRewardBalance(profile.coins, LOGIN_COINS);
  if (coins === null) return profile;
  const day = localDay(now);
  return {
    ...profile,
    coins,
    game: { ...profile.game, lastLoginDay: day,
      claimedLoginDays: [...claimedDays(profile.game.claimedLoginDays, profile.game.lastLoginDay), day] },
  };
}

/**
 * The activity surface supplies the same verified, full-history index used by
 * ProgressPulseBoard. A null index means that the read is pending or failed and
 * must fail closed. Omitting the index keeps the pure record-rule API used by
 * legacy domain simulations; the application always supplies an index.
 */
export function canClaimQuest(profile: Profile, now = new Date(), history?: ActivityHistoryIndex | null): boolean {
  const day = localDay(now);
  const records = history ? history.records : profile.workouts;
  const verified = history === undefined || history?.complete === true;
  return profile.game.created && validDay(day) !== null && !hasClaimedDailyReward(profile.game, 'quest', now)
    && verified && completedSquatsToday(records, now) >= ECONOMY_V1.targets.repetitions;
}

export function claimDailyQuest(profile: Profile, now = new Date(), history?: ActivityHistoryIndex | null): Profile {
  if (!canClaimQuest(profile, now, history)) return profile;
  const xp = compatibleRewardBalance(profile.xp, QUEST_XP);
  const coins = compatibleRewardBalance(profile.coins, QUEST_COINS);
  if (xp === null || coins === null) return profile;
  return {
    ...profile,
    xp,
    coins,
    game: { ...profile.game, lastQuestClaimDay: localDay(now),
      claimedQuestDays: [...claimedDays(profile.game.claimedQuestDays, profile.game.lastQuestClaimDay), localDay(now)] },
  };
}

export function nextTowerFloor(game: GameState) {
  return TOWER_FLOORS[Math.min(game.highestClearedFloor, TOWER_FLOORS.length - 1)];
}

export function beatTowerFloor(profile: Profile, durationMs: number): Profile {
  if (!Number.isFinite(durationMs) || durationMs <= 0 || !profile.game.created) return profile;
  const floor = nextTowerFloor(profile.game);
  if (profile.game.highestClearedFloor >= TOWER_FLOORS.length || durationMs > floor.targetMs) return profile;
  const xp = compatibleRewardBalance(profile.xp, TOWER_XP);
  const coins = compatibleRewardBalance(profile.coins, TOWER_COINS);
  // A qualifying completion must remain pending, not silently lose its bonus.
  if (xp === null || coins === null) throw new RewardArithmeticError();
  return {
    ...profile,
    xp,
    coins,
    game: { ...profile.game, highestClearedFloor: floor.floor },
  };
}

export function storeGhost(profile: Profile, durationMs: number, splitsMs: number[]): Profile {
  if (!Array.isArray(splitsMs) || splitsMs.length !== ECONOMY_V1.targets.repetitions) return profile;
  if (!Number.isFinite(durationMs) || durationMs <= 0 || Array.from(splitsMs).some((ms, index) =>
    !Number.isFinite(ms) || ms < 0 || ms > durationMs || (index !== 0 && ms < splitsMs[index - 1]))) return profile;
  if (profile.game.bestGhost && profile.game.bestGhost.durationMs <= durationMs) return profile;
  return {
    ...profile,
    game: { ...profile.game, bestGhost: { durationMs, splitsMs: [...splitsMs] } },
  };
}

/** The local opponent selected at race start, not a mutable profile record. */
export type GhostOpponent = Readonly<{ durationMs: number; splitsMs: readonly number[] }>;
export type GhostRaceOutcome = 'win' | 'draw' | 'loss';

export function freezeGhostOpponent(ghost: GameState['bestGhost']): GhostOpponent | null {
  if (!ghost) return null;
  return Object.freeze({ durationMs: ghost.durationMs, splitsMs: Object.freeze([...ghost.splitsMs]) });
}

export function ghostRaceOutcome(opponent: GhostOpponent | null, durationMs: number): GhostRaceOutcome | null {
  if (!opponent || !Number.isFinite(durationMs) || durationMs <= 0 ||
      !Number.isFinite(opponent.durationMs) || opponent.durationMs <= 0) return null;
  return durationMs < opponent.durationMs ? 'win' : durationMs === opponent.durationMs ? 'draw' : 'loss';
}

export function ghostRepetitions(splitsMs: readonly number[], elapsedMs: number): number {
  return splitsMs.filter((ms) => ms <= elapsedMs).length;
}
