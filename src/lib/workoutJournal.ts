import { nextTowerFloor, TOWER_FLOORS, type WorkoutMode } from './game';
import { RewardArithmeticError } from './economyRules';
import { isExerciseId, type ExerciseId } from './trainingCatalog';
import { readProfileEpoch, sessionIdForEpoch, sessionMatchesEpoch } from './profileEpoch';
import { createLocalId } from './secureLocalId';
import { parseWorkoutInstant } from './workoutCalendar';
import { addCompletedWorkout, loadProfileState, saveProfile, STORAGE_KEY, TARGET_REPS, validWorkoutHold, type ProfileLoadResult } from './progression';

export const RESULT_JOURNAL_PREFIX = `${STORAGE_KEY}:result:`;
export const RESULT_QUARANTINE_PREFIX = `${STORAGE_KEY}:result-quarantine:`;
export type WorkoutJournalPort = Pick<Storage, 'getItem' | 'setItem' | 'removeItem' | 'length' | 'key'>;
export interface WorkoutSession {
  schemaVersion: 1;
  profileId: string;
  sessionId: string;
  mode: WorkoutMode;
  floor: number | null;
  exerciseId?: ExerciseId;
}
export interface CompletedWorkoutResult extends WorkoutSession {
  durationMs: number;
  finishedAt: string;
  repetitions: 20 | 0;
  holdSeconds?: 30;
  splitsMs?: number[];
}
export interface JournalEntry { key: string; raw: string; result: CompletedWorkoutResult | null }
export type JournalOutcome = {
  status: 'saved' | 'unavailable' | 'mismatch' | 'invalid' | 'recovery-required' | 'conflict';
  state: ProfileLoadResult;
  /** Observed domain refusal; not a storage error or a saved-state field. */
  reason?: 'reward-arithmetic';
  /** Internal acknowledgement only; absent until strict settled read-back. */
  settledSessionIds?: string[];
};
const validId = (id: unknown): id is string => typeof id === 'string' && id.trim().length > 0 && id.length <= 128;

/** New session IDs must be encodable; historical profile IDs stay opaque. */
function validSessionId(id: unknown): id is string {
  if (!validId(id)) return false;
  try { encodeURIComponent(id); return true; } catch { return false; }
}

/** Keep existing quarantine keys unchanged. A corrupt UTF-16 source key must
 * remain distinct and exportable, not be repaired into a different identity.
 * The literal %u16: marker cannot occur in encodeURIComponent output. */
export function resultQuarantineKey(sourceKey: string): string {
  try { return RESULT_QUARANTINE_PREFIX + encodeURIComponent(sourceKey); }
  catch {
    const units = sourceKey.split('').map(unit => unit.charCodeAt(0).toString(16).padStart(4, '0')).join('');
    return RESULT_QUARANTINE_PREFIX + '%u16:' + units;
  }
}

function parseResult(value: unknown): CompletedWorkoutResult | null {
  if (!value || typeof value !== 'object') return null;
  const r = value as Partial<CompletedWorkoutResult>;
  if (r.schemaVersion !== 1 || !validId(r.profileId) || !validSessionId(r.sessionId) ||
      !['training', 'tower', 'ghost'].includes(r.mode ?? '') ||
      typeof r.durationMs !== 'number' || !Number.isFinite(r.durationMs) || r.durationMs <= 0 ||
      typeof r.finishedAt !== 'string' || !Number.isFinite(Date.parse(r.finishedAt))) return null;
  if (r.exerciseId !== undefined && !isExerciseId(r.exerciseId)) return null;
  const exerciseId = r.exerciseId ?? 'squat';
  if (exerciseId !== 'squat' && r.mode !== 'training') return null;
  if (!validWorkoutHold(exerciseId, r.durationMs, r.holdSeconds)) return null;
  if (exerciseId === 'plank' ? r.repetitions !== 0 || r.splitsMs !== undefined
    : r.repetitions !== TARGET_REPS) return null;
  if (r.mode === 'tower'
    ? !Number.isInteger(r.floor) || r.floor! < 1 || r.floor! > TOWER_FLOORS.length
    : r.floor !== null) return null;
  if (r.splitsMs !== undefined && (!Array.isArray(r.splitsMs) || r.splitsMs.length !== TARGET_REPS ||
      Array.from(r.splitsMs).some((ms, i) => !Number.isFinite(ms) || ms < 0 || ms > r.durationMs! || (i > 0 && ms < r.splitsMs![i - 1])))) return null;
  return { schemaVersion: 1, profileId: r.profileId, sessionId: r.sessionId, mode: r.mode!, floor: r.floor!,
    durationMs: r.durationMs, finishedAt: r.finishedAt, repetitions: exerciseId === 'plank' ? 0 : 20,
    ...(r.exerciseId !== undefined ? { exerciseId } : {}),
    ...(exerciseId === 'plank' ? { holdSeconds: 30 as const } : {}),
    ...(r.splitsMs ? { splitsMs: [...r.splitsMs] } : {}) };
}

export function sameWorkoutResult(a: unknown, b: unknown): boolean {
  const first = parseResult(a), second = parseResult(b);
  return !!first && !!second && JSON.stringify(first) === JSON.stringify(second);
}

export function resultJournalEntry(input: unknown): JournalEntry | null {
  const result = parseResult(input);
  return result ? { key: RESULT_JOURNAL_PREFIX + encodeURIComponent(result.sessionId), raw: JSON.stringify(result), result } : null;
}

/** Quarantine is an exportable local recovery copy, never a source of rewards. */
export function readQuarantinedResults(port?: WorkoutJournalPort): { status: 'ready' | 'unavailable'; entries: { key: string; raw: string }[] } {
  const entries: { key: string; raw: string }[] = [];
  try {
    for (let i = 0; i < (port ?? localStorage).length; i++) {
      const key = (port ?? localStorage).key(i);
      if (!key?.startsWith(RESULT_QUARANTINE_PREFIX)) continue;
      const raw = (port ?? localStorage).getItem(key);
      if (raw !== null) entries.push({ key, raw });
    }
    entries.sort((a, b) => a.key.localeCompare(b.key));
    return { status: 'ready', entries };
  } catch { return { status: 'unavailable', entries }; }
}

/** Caller MUST hold PROFILE_WRITE_LOCK. Only the explicitly confirmed snapshot
 * may move. Applicable/credited results require reconciliation, never quarantine. */
export function quarantineWorkoutResults(expected: readonly JournalEntry[], port?: WorkoutJournalPort): JournalOutcome {
  const state = loadProfileState(port), journal = readResultJournal(port);
  if (state.status === 'unavailable' || state.status === 'recovery-required') return { status: state.status, state };
  if (journal.status !== 'ready') return { status: 'unavailable', state };
  if (expected.length !== journal.entries.length || new Set(expected.map((e) => e.key)).size !== expected.length ||
      journal.entries.some((e) => !expected.some((confirmed) => confirmed.key === e.key && confirmed.raw === e.raw))) {
    return { status: 'conflict', state };
  }
  for (const { result } of journal.entries) {
    if (result && state.profile.profileId === result.profileId &&
        (state.profile.creditedWorkoutIds?.includes(result.sessionId) || state.profile.workouts.some((w) => w.id === result.sessionId) ||
          (parseWorkoutInstant(result.finishedAt) !== null && sessionMatchesEpoch(result.sessionId, readProfileEpoch(port)) &&
            (result.mode !== 'tower' || state.profile.game.highestClearedFloor + 1 === result.floor)))) return { status: 'conflict', state };
  }
  try {
    for (const entry of journal.entries) {
      const key = resultQuarantineKey(entry.key);
      const raw = JSON.stringify({ schemaVersion: 1, sourceKey: entry.key, raw: entry.raw });
      const existing = (port ?? localStorage).getItem(key);
      if (existing !== null && existing !== raw) return { status: 'invalid', state: loadProfileState(port) };
      if (existing === null) (port ?? localStorage).setItem(key, raw);
      if ((port ?? localStorage).getItem(key) !== raw) return { status: 'unavailable', state: loadProfileState(port) };
      if ((port ?? localStorage).getItem(entry.key) !== entry.raw) return { status: 'conflict', state: loadProfileState(port) };
      (port ?? localStorage).removeItem(entry.key);
      if ((port ?? localStorage).getItem(entry.key) !== null) return { status: 'unavailable', state: loadProfileState(port) };
    }
    return { status: 'saved', state: loadProfileState(port) };
  } catch { return { status: 'unavailable', state: loadProfileState(port) }; }
}

/** Read-only inspection. Unknown versions and damaged originals remain exportable. */
export function readResultJournal(port?: WorkoutJournalPort): { status: 'ready' | 'unavailable'; entries: JournalEntry[] } {
  const entries: JournalEntry[] = [];
  try {
    for (let i = 0; i < (port ?? localStorage).length; i++) {
      const key = (port ?? localStorage).key(i);
      if (!key?.startsWith(RESULT_JOURNAL_PREFIX)) continue;
      const raw = (port ?? localStorage).getItem(key);
      if (raw === null) continue;
      let result: CompletedWorkoutResult | null = null;
      try { result = parseResult(JSON.parse(raw)); } catch { /* Preserve raw bytes. */ }
      if (result && key !== RESULT_JOURNAL_PREFIX + encodeURIComponent(result.sessionId)) result = null;
      entries.push({ key, raw, result });
    }
    entries.sort((a, b) => (a.result?.finishedAt ?? '').localeCompare(b.result?.finishedAt ?? '') || a.key.localeCompare(b.key));
    return { status: 'ready', entries };
  } catch { return { status: 'unavailable', entries }; }
}

/** Caller MUST hold PROFILE_WRITE_LOCK. Legacy identity is never generated by parsing. */
export function prepareWorkoutSession(expectedRaw: string | null, mode: WorkoutMode, exerciseId: ExerciseId = 'squat', port?: WorkoutJournalPort):
  | { status: 'ready'; state: ProfileLoadResult; session: WorkoutSession }
  | { status: 'unavailable' | 'conflict' | 'recovery-required'; state: ProfileLoadResult } {
  let state = loadProfileState(port);
  if (state.status === 'unavailable' || state.status === 'recovery-required') return { status: state.status, state };
  if (state.revision !== expectedRaw) return { status: 'conflict', state };
  let epoch: string | null;
  try { epoch = readProfileEpoch(port); } catch { return { status: 'unavailable', state }; }
  if (!state.profile.game.created || !['training', 'tower', 'ghost'].includes(mode) || !isExerciseId(exerciseId) ||
      (exerciseId !== 'squat' && mode !== 'training') ||
      (mode === 'tower' && state.profile.game.highestClearedFloor >= TOWER_FLOORS.length)) return { status: 'unavailable', state };
  // Generate both required IDs before the first durable write.
  let sessionId: string, profileId: string;
  try {
    sessionId = sessionIdForEpoch(createLocalId(), epoch);
    profileId = state.profile.profileId || createLocalId();
  } catch { return { status: 'unavailable', state }; }
  if (!state.profile.profileId) {
    // Establish a new identity and its known ledger in the same locked write.
    // Legacy history cannot prove unknown older IDs, nor adopt pending IDs.
    const knownIds = new Set([...(state.profile.creditedWorkoutIds ?? []),
      ...state.profile.workouts.map((workout) => workout.id).filter(validId)]);
    const write = saveProfile({ ...state.profile, profileId, creditedWorkoutIds: [...knownIds] }, { expectedRaw: state.revision }, port);
    if (write.status !== 'saved') return { status: write.status, state: loadProfileState(port) };
    state = loadProfileState(port);
    if (state.status !== 'ready' || state.revision !== write.revision || !state.profile.profileId) return { status: 'unavailable', state };
  }
  return { status: 'ready', state, session: { schemaVersion: 1, profileId: state.profile.profileId!, sessionId, mode,
    floor: mode === 'tower' ? nextTowerFloor(state.profile.game).floor : null,
    ...(exerciseId !== 'squat' ? { exerciseId } : {}) } };
}

/** Caller MUST hold PROFILE_WRITE_LOCK. Replays only onto the matching fresh profile. */
export function reconcileWorkoutResults(port?: WorkoutJournalPort): JournalOutcome {
  const journal = readResultJournal(port);
  if (journal.status !== 'ready') return { status: 'unavailable', state: loadProfileState(port) };
  let issue: JournalOutcome['status'] = 'saved';
  for (const entry of journal.entries) {
    const r = entry.result;
    if (!r) { issue = 'invalid'; continue; }
    const current = loadProfileState(port);
    if (current.status === 'unavailable' || current.status === 'recovery-required') return { status: current.status, state: current };
    if (current.status !== 'ready' || current.profile.profileId !== r.profileId) { issue = 'mismatch'; continue; }
    const credited = current.profile.creditedWorkoutIds?.includes(r.sessionId) || current.profile.workouts.some((w) => w.id === r.sessionId);
    // Dedup BEFORE the floor check: a crash after primary acknowledgement needs cleanup only.
    if (!credited) {
      // Preserve readable legacy originals, but never turn parser rollover or an ambiguous
      // local timestamp into a new paid completion. Already credited IDs remain idempotent.
      const finishedAt = parseWorkoutInstant(r.finishedAt);
      if (!finishedAt) { issue = 'invalid'; continue; }
      // Late pre-import results remain exact and exportable, but cannot refill
      // a replaced wallet. Explicit quarantine may resolve that mismatch.
      let epoch: string | null;
      try { epoch = readProfileEpoch(port); } catch { return { status: 'unavailable', state: current }; }
      if (!sessionMatchesEpoch(r.sessionId, epoch)) { issue = 'mismatch'; continue; }
      if (r.mode === 'tower' && current.profile.game.highestClearedFloor + 1 !== r.floor) { issue = 'mismatch'; continue; }
      let next: ReturnType<typeof addCompletedWorkout>;
      try {
        next = addCompletedWorkout(current.profile, r.durationMs, finishedAt, {
          sessionId: r.sessionId, mode: r.mode, splitsMs: r.splitsMs,
          exerciseId: r.exerciseId ?? 'squat', holdSeconds: r.holdSeconds,
        });
      } catch (error) {
        // Keep the exact pending result and its wallet intact; the transactional
        // caller discards the draft on unavailable. Do not mask unrelated errors.
        if (error instanceof RewardArithmeticError) return { status: 'unavailable', reason: 'reward-arithmetic', state: current };
        throw error;
      }
      const write = saveProfile(next, { expectedRaw: current.revision }, port);
      if (write.status !== 'saved') return { status: write.status === 'recovery-required' ? 'recovery-required' : 'unavailable', state: loadProfileState(port) };
      const checked = loadProfileState(port);
      if (checked.status !== 'ready' || checked.revision !== write.revision || checked.profile.profileId !== r.profileId ||
          !checked.profile.creditedWorkoutIds?.includes(r.sessionId)) return { status: 'unavailable', state: checked };
    }
    try {
      // Never delete a changed record, nor claim cleanup succeeded on a no-op removal.
      if ((port ?? localStorage).getItem(entry.key) !== entry.raw) return { status: 'invalid', state: loadProfileState(port) };
      (port ?? localStorage).removeItem(entry.key);
      if ((port ?? localStorage).getItem(entry.key) !== null) return { status: 'unavailable', state: loadProfileState(port) };
    } catch { return { status: 'unavailable', state: loadProfileState(port) }; }
  }
  return { status: issue, state: loadProfileState(port) };
}

/** Caller MUST hold PROFILE_WRITE_LOCK. The journal is verified before ANY reward. */
export function commitWorkoutResult(input: CompletedWorkoutResult, port?: WorkoutJournalPort): JournalOutcome {
  const result = parseResult(input);
  if (!result) return { status: 'invalid', state: loadProfileState(port) };
  const key = RESULT_JOURNAL_PREFIX + encodeURIComponent(result.sessionId), raw = JSON.stringify(result);
  try {
    const existing = (port ?? localStorage).getItem(key);
    if (existing !== null && existing !== raw) return { status: 'invalid', state: loadProfileState(port) };
    if (existing === null) (port ?? localStorage).setItem(key, raw);
    if ((port ?? localStorage).getItem(key) !== raw) return { status: 'unavailable', state: loadProfileState(port) };
  } catch { return { status: 'unavailable', state: loadProfileState(port) }; }
  return reconcileWorkoutResults(port);
}
