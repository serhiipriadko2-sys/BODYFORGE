import {
  beatTowerFloor, freshGame, normalizeGame, storeGhost,
  type GameState, type WorkoutMode,
} from './game';
import { isExerciseId, type ExerciseId } from './trainingCatalog';
import { readWorkoutReceipt, recordWorkoutReceipt } from './workoutReceipt';
import { readProfileEpoch } from './profileEpoch';
import { ECONOMY_V1, compatibleRewardBalance, RewardArithmeticError } from './economyRules';
import { createLocalId } from './secureLocalId';

export const TARGET_REPS = ECONOMY_V1.targets.repetitions;
export const XP_REWARD = ECONOMY_V1.rewards['workout-base'].xp;
export const COIN_REWARD = ECONOMY_V1.rewards['workout-base'].coins;
// Do not change the key: upgrading a game must not destroy prior workout progress.
export const STORAGE_KEY = 'bodyforge:pilot:v1';
export const PROFILE_BACKUP_KEY = `${STORAGE_KEY}:backup`;
export const PROFILE_REPLACEMENT_MARKER_KEY = `${STORAGE_KEY}:replace-pending:v1`;

/** A staged replacement owns the profile pair until explicit settlement. */
/** Storage injection keeps wallet rules identical in the legacy and isolated
 * transactional paths. The injected port is a synchronous, private draft. */
export type ProfileStoragePort = Pick<Storage, 'getItem' | 'setItem'> & { readonly preserveExactFallback?: true };

export function profileReplacementPending(port?: Pick<Storage, 'getItem'>): boolean {
  return (port ?? localStorage).getItem(PROFILE_REPLACEMENT_MARKER_KEY) !== null;
}

function readUsablePrimary(storage: Pick<Storage, 'getItem'>): string | null {
  if (profileReplacementPending(storage)) throw Error('Replacement pending');
  readProfileEpoch(storage); // Corrupt lineage cannot authorize writes or rewards.
  return storage.getItem(STORAGE_KEY);
}
const QUARANTINE_PREFIX = `${STORAGE_KEY}:quarantine:`;

export interface Workout {
  id: string;
  finishedAt: string;
  durationMs: number;
  repetitions: number;
  xp: number;
  mode?: WorkoutMode;
  /** Absent on legacy records, which are squats. */
  exerciseId?: ExerciseId;
  /** Recorded only for timed plank sessions; never counted as repetitions. */
  holdSeconds?: number;
  /** Measured finish times, in ms from calibrated start, for each rep. */
  splitsMs?: number[];
  /** Use readWorkoutReceipt to access supported versions. Opaque values round-trip. */
  receipt?: unknown;
}

export interface ProfileTotals { workouts: number; repetitions: number; bestDurationMs: number | null; holdSeconds?: number }

export interface Profile {
  /** Stable local identity; assigned under the write lock before a workout. */
  profileId?: string;
  /** Reward identities outlive the last-60 display history. Optional on legacy
   * saves; null preserves a missing or unreadable ledger across read/export round-trips. */
  creditedWorkoutIds?: string[] | null;
  /** Optional on legacy saves; updated independently of the last-60 display history. */
  totals?: ProfileTotals;
  xp: number;
  coins: number;
  workouts: Workout[];
  game: GameState;
}

export interface ProfileLoadResult {
  profile: Profile;
  status: 'ready' | 'empty' | 'recovery-required' | 'unavailable';
  backupAvailable: boolean;
  /** Exact observed primary value for optimistic stale-tab detection; never sent to a server. */
  revision: string | null;
}

export type ProfilePersistResult = 'saved' | 'recovery-required' | 'unavailable' | 'conflict';
export type ProfileWriteResult =
  | { status: 'saved'; revision: string }
  | { status: Exclude<ProfilePersistResult, 'saved'> };

export const EMPTY_PROFILE: Profile = { xp: 0, coins: 0, workouts: [], game: freshGame() };

export function getLevel(xp: number): number {
  return Math.floor(Math.max(0, xp) / ECONOMY_V1.xpPerLevel) + 1;
}

export function getLevelProgress(xp: number): number {
  return (Math.max(0, xp) % ECONOMY_V1.xpPerLevel) / ECONOMY_V1.xpPerLevel;
}

export function getRank(workoutCount: number): string {
  if (workoutCount >= 20) return 'ЛЕГЕНДА КУЗНИ';
  if (workoutCount >= 8) return 'ЖЕЛЕЗНЫЙ БОЕЦ';
  if (workoutCount >= 3) return 'УЧЕНИК КУЗНИ';
  return 'НОВОБРАНЕЦ';
}

export function formatTime(milliseconds: number): string {
  const centiseconds = Math.max(0, Math.floor(milliseconds / 10));
  const seconds = Math.floor(centiseconds / 100);
  return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}.${String(centiseconds % 100).padStart(2, '0')}`;
}

export function bestTime(workouts: Workout[]): number | null {
  const valid = workouts.filter((workout) => (!workout.exerciseId || workout.exerciseId === 'squat') && workout.repetitions === TARGET_REPS && workout.durationMs > 0);
  return valid.length ? Math.min(...valid.map((workout) => workout.durationMs)) : null;
}

export interface WorkoutOptions { mode?: WorkoutMode; splitsMs?: number[]; sessionId?: string; exerciseId?: ExerciseId; holdSeconds?: number }

export function getProfileTotals(profile: Profile): ProfileTotals {
  const recentReps = profile.workouts.reduce((sum, w) => sum + w.repetitions, 0);
  const recentHold = profile.workouts.reduce((sum, w) => sum + (w.holdSeconds ?? 0), 0);
  const history: ProfileTotals = { workouts: profile.workouts.length, repetitions: recentReps,
    bestDurationMs: bestTime(profile.workouts), ...(recentHold ? { holdSeconds: recentHold } : {}) };
  const t = profile.totals;
  if (!t || !Number.isSafeInteger(t.workouts) || t.workouts < history.workouts ||
      !Number.isSafeInteger(t.repetitions) || t.repetitions < recentReps || t.repetitions > t.workouts * TARGET_REPS ||
      (t.holdSeconds !== undefined && (!Number.isSafeInteger(t.holdSeconds) || t.holdSeconds < recentHold || t.holdSeconds > t.workouts * ECONOMY_V1.targets.plankSeconds)) ||
      (t.bestDurationMs !== null && (!Number.isFinite(t.bestDurationMs) || t.bestDurationMs <= 0))) return history;
  const candidates = [t.bestDurationMs, history.bestDurationMs].filter((v): v is number => v !== null);
  const holdSeconds = Math.max(t.holdSeconds ?? 0, recentHold);
  return { workouts: t.workouts, repetitions: t.repetitions,
    bestDurationMs: candidates.length ? Math.min(...candidates) : null,
    ...(holdSeconds ? { holdSeconds } : {}) };
}

function validWorkoutSplits(splits: unknown, durationMs: number): splits is number[] {
  // Saves and runtime input can violate TypeScript types; array-like values are not split times.
  return Array.isArray(splits) && splits.length === TARGET_REPS && Array.from(splits).every((ms, i) =>
    typeof ms === 'number' && Number.isFinite(ms) && ms >= 0 && ms <= durationMs
      && (i === 0 || ms >= splits[i - 1]));
}

const validWorkoutId = (id: unknown): id is string =>
  typeof id === 'string' && id.trim().length > 0 && id.length <= 128;

/** Historical IDs remain opaque; newly credited IDs must be usable as journal keys. */
function validNewWorkoutId(id: unknown): id is string {
  if (!validWorkoutId(id)) return false;
  try { encodeURIComponent(id); return true; } catch { return false; }
}

/** Read-only reward-ledger gate shared by storage and backup inspection. */
export function hasAmbiguousWorkoutIds(profile: object): boolean {
  if (!('creditedWorkoutIds' in profile)) {
    const record = profile as Partial<Profile>;
    // An identified paid save must have its full ledger. The visible last 60
    // cannot establish which older sessions were paid; never reconstruct it.
    return validWorkoutId(record.profileId) &&
      ((Array.isArray(record.workouts) && record.workouts.length > 0) ||
        (typeof record.totals?.workouts === 'number' && record.totals.workouts > 0));
  }
  const value = (profile as { creditedWorkoutIds: unknown }).creditedWorkoutIds;
  return !Array.isArray(value) || !Array.from(value).every(validWorkoutId);
}

function creditedWorkoutIds(value: unknown, history: Workout[]): Set<string> {
  const ids = Array.isArray(value) ? value.filter(validWorkoutId) : [];
  // Seed every known legacy ID before trimming a record from the visible history.
  return new Set([...ids, ...history.map((workout) => workout.id).filter(validWorkoutId)]);
}

/** Validate new reward inputs only. Historical profile records remain readable. */
export function validWorkoutHold(exerciseId: ExerciseId, durationMs: number, holdSeconds: unknown): boolean {
  return exerciseId === 'plank'
    ? holdSeconds === ECONOMY_V1.targets.plankSeconds && Number.isFinite(durationMs) && durationMs >= ECONOMY_V1.targets.plankSeconds * 1000
    : holdSeconds === undefined;
}

/** Applies a verified *local* camera result; not an anti-cheat proof for online PvP. */
export function addCompletedWorkout(
  profile: Profile, durationMs: number, now = new Date(), options: WorkoutOptions = {},
): Profile {
  if (!Number.isFinite(durationMs) || durationMs <= 0) throw new Error('Время тренировки должно быть положительным');
  if (options.sessionId !== undefined && !validNewWorkoutId(options.sessionId)) throw new Error('Invalid workout session ID');
  if (hasAmbiguousWorkoutIds(profile)) throw new Error('Reward identity ledger requires recovery');
  const exerciseId = options.exerciseId ?? 'squat';
  if (!isExerciseId(exerciseId)) throw new Error('Unknown exercise');
  if (exerciseId !== 'squat' && options.mode !== undefined && options.mode !== 'training') throw new Error('Only squats support competitive modes');
  if (!validWorkoutHold(exerciseId, durationMs, options.holdSeconds)) throw new Error('Invalid timed hold');
  const creditedReps = exerciseId === 'plank' ? 0 : TARGET_REPS;
  const creditedHold = exerciseId === 'plank' ? ECONOMY_V1.targets.plankSeconds : 0;
  const credited = creditedWorkoutIds(profile.creditedWorkoutIds, profile.workouts);
  if (options.sessionId && credited.has(options.sessionId)) return profile;
  const sessionId = options.sessionId ?? createLocalId();
  if (credited.has(sessionId)) throw new Error('Workout session ID collision');
  const xp = compatibleRewardBalance(profile.xp, XP_REWARD);
  const coins = compatibleRewardBalance(profile.coins, COIN_REWARD);
  if (xp === null || coins === null) throw new RewardArithmeticError();
  const totals = getProfileTotals(profile);
  const splits = options.splitsMs;
  const validSplits = validWorkoutSplits(splits, durationMs);
  const workout: Workout = {
    id: sessionId,
    finishedAt: now.toISOString(),
    durationMs,
    repetitions: creditedReps,
    xp: XP_REWARD,
    mode: options.mode ?? 'training',
    ...(exerciseId !== 'squat' ? { exerciseId } : {}),
    ...(creditedHold ? { holdSeconds: creditedHold } : {}),
    ...(validSplits ? { splitsMs: [...splits] } : {}),
  };
  const updated: Profile = {
    ...(profile.profileId ? { profileId: profile.profileId } : {}),
    creditedWorkoutIds: [...credited, workout.id],
    xp,
    coins,
    workouts: [workout, ...profile.workouts].slice(0, 60),
    game: normalizeGame(profile.game),
    totals: { workouts: totals.workouts + 1, repetitions: totals.repetitions + creditedReps,
      bestDurationMs: exerciseId === 'squat' ? Math.min(totals.bestDurationMs ?? durationMs, durationMs) : totals.bestDurationMs,
      ...((totals.holdSeconds ?? 0) + creditedHold ? { holdSeconds: (totals.holdSeconds ?? 0) + creditedHold } : {}) },
  };
  const withGhost = exerciseId === 'squat' && validSplits ? storeGhost(updated, durationMs, splits) : updated;
  const final = options.mode === 'tower' ? beatTowerFloor(withGhost, durationMs) : withGhost;
  workout.receipt = recordWorkoutReceipt(workout, profile, updated, final !== withGhost ? final : undefined);
  return final;
}

function validProfileRoot(value: unknown): value is Pick<Profile, 'xp' | 'coins' | 'workouts'> & { game?: unknown } {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const record = value as Partial<Profile>;
  return typeof record.xp === 'number' && Number.isFinite(record.xp) && record.xp >= 0
    && typeof record.coins === 'number' && Number.isFinite(record.coins) && record.coins >= 0
    && Array.isArray(record.workouts);
}

export function parseProfile(value: unknown): Profile {
  if (!validProfileRoot(value)) return { ...EMPTY_PROFILE, workouts: [], game: freshGame() };
  const record = value;
  const history = record.workouts.filter((item): item is Workout => {
    if (typeof item !== 'object' || item === null) return false;
    return typeof item.id === 'string' && typeof item.finishedAt === 'string'
      && Number.isFinite(Date.parse(item.finishedAt))
      && typeof item.durationMs === 'number' && Number.isFinite(item.durationMs) && item.durationMs > 0
      && ((item.exerciseId === 'plank' && item.repetitions === 0 && item.holdSeconds === ECONOMY_V1.targets.plankSeconds) ||
        ((item.exerciseId === undefined || (isExerciseId(item.exerciseId) && item.exerciseId !== 'plank')) &&
          item.repetitions === TARGET_REPS && item.holdSeconds === undefined)) &&
      typeof item.xp === 'number' && Number.isFinite(item.xp) && item.xp >= 0;
  });
  const workouts = history.slice(0, 60).map((workout) => {
    const { splitsMs, mode, exerciseId, holdSeconds, ...rest } = workout;
    const normalized: Workout = {
      ...rest,
      ...(mode === 'training' || mode === 'tower' || mode === 'ghost' ? { mode } : {}),
      ...(exerciseId && isExerciseId(exerciseId) ? { exerciseId } : {}),
      ...(exerciseId === 'plank' ? { holdSeconds } : {}),
      ...(validWorkoutSplits(splitsMs, workout.durationMs) ? { splitsMs: [...splitsMs] } : {}),
    };
    const receipt = readWorkoutReceipt(normalized);
    if (receipt) normalized.receipt = receipt;
    return normalized;
  });
  const parsed: Profile = { xp: record.xp, coins: record.coins, workouts, game: normalizeGame(record.game) };
  if ('profileId' in record && validWorkoutId(record.profileId)) parsed.profileId = record.profileId;
  if ('creditedWorkoutIds' in record || history.length > 60 || hasAmbiguousWorkoutIds(record)) {
    // Silently discarding a damaged dedup ledger can replay a paid result once
    // it leaves the last-60 history. Keep ambiguity visible after serialization.
    parsed.creditedWorkoutIds = hasAmbiguousWorkoutIds(record) ? null
      : [...creditedWorkoutIds('creditedWorkoutIds' in record ? record.creditedWorkoutIds : undefined, history)];
  }
  const totals = 'totals' in record && typeof record.totals === 'object' && record.totals !== null
    ? record.totals as ProfileTotals : undefined;
  if (totals || history.length > 60) {
    parsed.totals = getProfileTotals({ ...parsed, workouts: history, totals });
  }
  return parsed;
}

function decodeStoredProfile(raw: string | null, allowAmbiguousIds = false): Profile | null {
  if (raw === null) return null;
  try {
    const value: unknown = JSON.parse(raw);
    return validProfileRoot(value) && (allowAmbiguousIds || !hasAmbiguousWorkoutIds(value)) ? parseProfile(value) : null;
  } catch {
    return null;
  }
}

/** A complete, non-newer backup of the same fighter is independent local
 * evidence of paid IDs. A later backup can instead be evidence of a legitimate
 * primary rollback; anonymous or historically incomplete ledgers prove less.
 * Never merge the wallets or synthesize missing IDs. */
function canComparePaidHistory(profile: Profile): boolean {
  return validWorkoutId(profile.profileId) && Array.isArray(profile.creditedWorkoutIds) &&
    Number.isSafeInteger(profile.totals?.workouts) && (profile.totals?.workouts ?? 0) > 0;
}

export function rewardLedgerConflictsWithBackup(profile: Profile, backupRaw: string | null): boolean {
  if (!canComparePaidHistory(profile) || backupRaw === null) return false;
  try {
    const raw: unknown = JSON.parse(backupRaw);
    if (!validProfileRoot(raw) || hasAmbiguousWorkoutIds(raw)) return false;
    const backup = raw as Profile;
    const count = backup.totals?.workouts;
    const ledger = backup.creditedWorkoutIds;
    if (backup.profileId !== profile.profileId || !Array.isArray(ledger) ||
        typeof count !== 'number' || !Number.isSafeInteger(count) || count <= 0 ||
        count > profile.totals!.workouts) return false;
    const known = new Set(ledger);
    if (known.size !== count || known.size !== ledger.length ||
        !backup.workouts.every(row => row && validWorkoutId(row.id) && known.has(row.id))) return false;
    const current = new Set(profile.creditedWorkoutIds);
    if (![...known].some(id => !current.has(id))) return false;
    // Confirm the prior recorded lifetime count survives the legacy reader.
    return parseProfile(backup).totals?.workouts === count;
  } catch { return false; }
}

export function loadProfileState(port?: Pick<Storage, 'getItem'>): ProfileLoadResult {
  const empty = parseProfile(null);
  const unavailable: ProfileLoadResult = { profile: empty, status: 'unavailable', backupAvailable: false, revision: null };
  if (!port && typeof window === 'undefined') return unavailable;
  try {
    const storage = port ?? localStorage;
    const raw = readUsablePrimary(storage);
    const profile = decodeStoredProfile(raw);
    const backupRaw = !profile || canComparePaidHistory(profile)
      ? storage.getItem(PROFILE_BACKUP_KEY) : null;
    const conflict = profile !== null && rewardLedgerConflictsWithBackup(profile, backupRaw);
    if (profile && !conflict) return { profile, status: 'ready', backupAvailable: false, revision: raw };
    return {
      // A readable wallet is preserved for inspection/export, but cannot
      // authorize rewards while the identity ledger needs explicit recovery.
      profile: profile && conflict ? { ...profile, creditedWorkoutIds: null } : decodeStoredProfile(raw, true) ?? empty,
      status: raw !== null || backupRaw !== null ? 'recovery-required' : 'empty',
      backupAvailable: decodeStoredProfile(backupRaw) !== null,
      revision: raw,
    };
  } catch {
    return unavailable;
  }
}

/** Compatibility wrapper. Automatic persistence still independently protects unreadable originals. */
export function loadProfile(): Profile {
  return loadProfileState().profile;
}

function writeVerified(storage: ProfileStoragePort, key: string, raw: string): boolean {
  storage.setItem(key, raw);
  return storage.getItem(key) === raw;
}

/** Opaque recovery evidence; never merged into a current wallet. */
function preserveProfileOriginal(storage: ProfileStoragePort, raw: string): boolean {
  for (let index = 0; index < 1000; index += 1) {
    const key = QUARANTINE_PREFIX + index;
    const existing = storage.getItem(key);
    if (existing === raw) return true;
    if (existing === null) return writeVerified(storage, key, raw);
  }
  return false;
}

function hasDetailedHistory(raw: string | null): raw is string {
  if (raw === null) return false;
  try {
    const value: unknown = JSON.parse(raw);
    return validProfileRoot(value) && value.workouts.length >= 60;
  } catch { return false; }
}


/** JSON structural equality: stored object field order is not a workout fact. */
function sameStoredValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) || Array.isArray(b)) return Array.isArray(a) && Array.isArray(b) &&
    a.length === b.length && a.every((value, i) => sameStoredValue(value, b[i]));
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  const left = a as Record<string, unknown>, right = b as Record<string, unknown>;
  return Object.keys(left).length === Object.keys(right).length &&
    Object.keys(left).every(key => Object.prototype.hasOwnProperty.call(right, key) &&
      sameStoredValue(left[key], right[key]));
}

/** The wallet facts that can authorize a daily quest. Receipt property order is
 * deliberately excluded; balances, claim days, paid IDs and dated workout facts
 * must all agree before a fresh history index can be used for a reward. */
export function sameQuestProfile(left: Profile, right: Profile): boolean {
  const snapshot = (profile: Profile) => JSON.stringify({
    profileId: profile.profileId ?? null,
    xp: profile.xp,
    coins: profile.coins,
    creditedWorkoutIds: profile.creditedWorkoutIds ?? null,
    totals: profile.totals ? [profile.totals.workouts, profile.totals.repetitions,
      profile.totals.bestDurationMs, profile.totals.holdSeconds ?? null] : null,
    game: normalizeGame(profile.game),
    workouts: profile.workouts.map(row => [row.id, row.finishedAt, row.durationMs,
      row.repetitions, row.exerciseId ?? null, row.holdSeconds ?? null, row.mode ?? null, row.splitsMs ?? null]),
  });
  return snapshot(left) === snapshot(right);
}

/** File replacement must not erase or rewrite any available original record.
 * Callers validate both full profile strings before using this predicate. */
export function preservesStoredWorkoutHistory(beforeRaw: string, afterRaw: string): boolean {
  try {
    const before: unknown = JSON.parse(beforeRaw), after: unknown = JSON.parse(afterRaw);
    if (!validProfileRoot(before) || !validProfileRoot(after)) return false;
    const next = new Map(after.workouts.map(row => [row.id, row]));
    const seen = new Set<string>();
    return next.size === after.workouts.length && before.workouts.every(row => {
      if (!row || !validWorkoutId(row.id) || seen.has(row.id)) return false;
      seen.add(row.id);
      return next.has(row.id) && sameStoredValue(row, next.get(row.id));
    });
  } catch { return false; }
}

/** Last 60 is a view limit, not a license to delete detailed originals.
 * When a write would cross the cap, keep the same v1 stored shape with an
 * uncapped array. The existing quota/read-back checks remain the hard boundary.
 * Never invent an old date, reissue a grant or adopt another fighter's rows. */
function prepareStoredProfile(profile: Profile, raw: string | null, previous: Profile | null): { next: string; retained: boolean } | null {
  const normalized = parseProfile(profile);
  // Paid progression evidence is monotone during ordinary writes. Explicit
  // recovery/import have separate protocols; a purchase may spend coins or
  // equip an owned outfit, but cannot forget dates, cleared floors or ownership.
  if (previous) {
    if ((previous.profileId !== undefined && previous.profileId !== normalized.profileId) ||
        previous.game.highestClearedFloor > normalized.game.highestClearedFloor ||
        previous.game.ownedOutfits.some(outfit => !normalized.game.ownedOutfits.includes(outfit))) return null;
    for (const [days,last] of [['claimedLoginDays','lastLoginDay'],['claimedQuestDays','lastQuestClaimDay']] as const) {
      const known = new Set([...(normalized.game[days] ?? []),normalized.game[last]]);
      if ([...(previous.game[days] ?? []),previous.game[last]].some(day => day !== null && !known.has(day))) return null;
    }
  }
  // Ordinary saves may add paid identities, never forget a known one.
  // This includes capped history whose older workout rows no longer exist.
  const priorIds = previous?.creditedWorkoutIds;
  if (Array.isArray(priorIds)) {
    const nextIds = new Set(normalized.creditedWorkoutIds ?? []);
    if (priorIds.some(id => !nextIds.has(id))) return null;
  }
  const prior: unknown = raw === null ? null : JSON.parse(raw);
  if (raw !== null && !validProfileRoot(prior)) return null;
  const priorRows = validProfileRoot(prior) ? prior.workouts : [];
  const recentIds = new Set(normalized.workouts.map(row => row.id));
  const retentionNeeded = profile.workouts.length > 60 || priorRows.length > 60 ||
    ((priorRows.length === 60 || normalized.workouts.length === 60) &&
      priorRows.some(row => !row || !recentIds.has(row.id)));
  if (!retentionNeeded) return { next: JSON.stringify(normalized), retained: false };
  if (validProfileRoot(prior) && 'profileId' in prior && prior.profileId !== undefined &&
      prior.profileId !== normalized.profileId) return null;

  const originals = new Map<string, { original: Workout; normalized: Workout }>();
  // Prior rows own their original metadata; the proposed view may have
  // normalized optional fields but cannot change facts under an existing ID.
  for (const source of [priorRows, profile.workouts]) {
    const seen = new Set<string>();
    for (const row of source) {
      const parsed = parseProfile({ xp: 0, coins: 0, workouts: [row] }).workouts[0];
      if (!parsed || !validWorkoutId(parsed.id) || seen.has(parsed.id)) return null;
      seen.add(parsed.id);
      const known = originals.get(parsed.id);
      if (known && !sameStoredValue(known.normalized, parsed)) return null;
      if (!known) originals.set(parsed.id, { original: row, normalized: parsed });
    }
  }

  // Keep recent order identical to the intended display and the remaining
  // supplied/prior order stable. Preserve original objects, including receipts.
  const ordered = new Set([...normalized.workouts.map(row => row.id),
    ...profile.workouts.map(row => row.id), ...priorRows.map(row => row.id)]);
  const workouts = Array.from(ordered, id => originals.get(id)!.original);
  const retained = { ...normalized, workouts };
  // A missing identity, lowered total or changed visible order must block.
  // Do not let the compatibility reader silently rebuild an authorization.
  if (!sameStoredValue(parseProfile(retained), normalized)) return null;
  return { next: JSON.stringify(retained), retained: true };
}
/** Acknowledges only this write's verified revision. Another tab may change the
 * primary immediately afterwards; its revision must never be adopted as ours. */
export function saveProfile(profile: Profile, options: { expectedRaw?: string | null } = {}, port?: ProfileStoragePort): ProfileWriteResult {
  if (!validProfileRoot(profile)) return { status: 'unavailable' };
  if (hasAmbiguousWorkoutIds(profile)) return { status: 'recovery-required' };
  try {
    const storage = port ?? localStorage;
    const raw = readUsablePrimary(storage);
    // Detect a stale tab BEFORE altering the validated backup. This is optimistic
    // conflict detection, not server-authoritative or a transactional anti-cheat.
    if ('expectedRaw' in options && raw !== options.expectedRaw) return { status: 'conflict' };
    const previous = decodeStoredProfile(raw);
    // Recheck on every save, including the initial React effect and other tabs' changes.
    if (raw !== null && !previous) return { status: 'recovery-required' };
    const oldBackup = storage.getItem(PROFILE_BACKUP_KEY);
    if (raw === null && oldBackup !== null) return { status: 'recovery-required' };
    if (previous && rewardLedgerConflictsWithBackup(previous, oldBackup)) return { status: 'recovery-required' };
    const prepared = prepareStoredProfile(profile, raw, previous);
    if (!prepared) return { status: 'recovery-required' };
    const { next, retained } = prepared;
    // Transactional drafts retain the complete previous raw string atomically,
    // even for short histories. Legacy storage behavior is unchanged.
    const exactFallback = retained || port?.preserveExactFallback === true;
    // React StrictMode/reload must not replace yesterday's fallback with an
    // identical current snapshot. Seed a backup only when it is missing/invalid.
    const unchanged = previous && (retained && raw !== null
      ? sameStoredValue(JSON.parse(raw), JSON.parse(next))
      : JSON.stringify(previous) === next);
    if (unchanged && decodeStoredProfile(oldBackup)) {
      if (readUsablePrimary(storage) !== raw || storage.getItem(PROFILE_BACKUP_KEY) !== oldBackup)
        return { status: 'conflict' };
      if (exactFallback && raw !== null) return { status: 'saved', revision: raw };
      return raw === next || writeVerified(storage, STORAGE_KEY, next)
        ? { status: 'saved', revision: next } : { status: 'unavailable' };
    }
    const backup = previous ? (exactFallback && raw !== null ? raw : JSON.stringify(previous)) : next;
    // An older fallback may be the last surviving copy of dates/receipts.
    // Preserve its exact bytes separately rather than adopting stale balances.
    if (hasDetailedHistory(oldBackup) && oldBackup !== backup &&
        !preservesStoredWorkoutHistory(oldBackup, backup) &&
        !preservesStoredWorkoutHistory(oldBackup, next) &&
        !preserveProfileOriginal(storage, oldBackup)) return { status: 'unavailable' };
    if (readUsablePrimary(storage) !== raw || storage.getItem(PROFILE_BACKUP_KEY) !== oldBackup)
      return { status: 'conflict' };
    // Preserve a validated fallback before touching the primary; quota/no-op failures fail closed.
    if (!writeVerified(storage, PROFILE_BACKUP_KEY, backup)) return { status: 'unavailable' };
    if (readUsablePrimary(storage) !== raw) return { status: 'recovery-required' };
    return writeVerified(storage, STORAGE_KEY, next)
      ? { status: 'saved', revision: next } : { status: 'unavailable' };
  } catch {
    return { status: 'unavailable' };
  }
}

/** Existing callers retain the status-only API. React uses the revision receipt. */
export function persistProfile(profile: Profile, options: { expectedRaw?: string | null } = {}): ProfilePersistResult {
  return saveProfile(profile, options).status;
}

/** Explicit user action only: preserve the exact damaged original before replacing it. */
export function recoverProfile(source: 'backup' | 'empty', port?: ProfileStoragePort): ProfileLoadResult {
  const state = loadProfileState(port);
  if (state.status !== 'recovery-required') return state;
  try {
    const storage = port ?? localStorage;
    const raw = storage.getItem(STORAGE_KEY);
    const backupRaw = storage.getItem(PROFILE_BACKUP_KEY);
    const restored = source === 'backup' ? decodeStoredProfile(backupRaw) : parseProfile(null);
    if (!restored) return state;
    // If the primary was removed, preserve the surviving backup before a deliberate fresh start.
    const original = raw ?? backupRaw;
    if (original !== null && !preserveProfileOriginal(storage, original))
      return { ...state, status: 'unavailable' };
    if (source === 'empty' && hasDetailedHistory(backupRaw) && backupRaw !== original &&
        !preserveProfileOriginal(storage, backupRaw)) return { ...state, status: 'unavailable' };
    // A changed primary is never overwritten using a stale recovery decision.
    if (readUsablePrimary(storage) !== raw || storage.getItem(PROFILE_BACKUP_KEY) !== backupRaw)
      return loadProfileState(storage);
    // Preserve uncapped originals on explicit restore, not merely the display view.
    const restoredRaw = source === 'backup' && backupRaw !== null &&
      (port?.preserveExactFallback === true || JSON.parse(backupRaw).workouts.length > 60) ? backupRaw : JSON.stringify(restored);
    if (!writeVerified(storage, STORAGE_KEY, restoredRaw)) return { ...state, status: 'unavailable' };
    return loadProfileState(storage);
  } catch {
    return { ...state, status: 'unavailable' };
  }
}
