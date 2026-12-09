import { ECONOMY_V1 } from './economyRules';
import type { Workout } from './progression';
import { isExerciseId } from './trainingCatalog';

export type ActivityRecord = Pick<Workout, 'id' | 'finishedAt' | 'repetitions' | 'exerciseId' | 'holdSeconds'>;

export function localDay(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/** Only use an unambiguous ISO timestamp to assign a saved workout to a local
 * calendar day. Date.parse can roll impossible dates into a different month
 * and interpret legacy locale strings in the current device time zone.
 * This interprets dated evidence; it never rewrites or migrates saved records. */
export function parseWorkoutInstant(raw: unknown): Date | null {
  if (typeof raw !== 'string') return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/.exec(raw);
  if (!match || match[0] !== raw) return null;
  const year = Number(match[1]), month = Number(match[2]), day = Number(match[3]);
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const daysInMonth = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (month < 1 || month > 12 || day < 1 || day > daysInMonth[month - 1]) return null;
  const date = new Date(raw);
  return Number.isFinite(date.getTime()) ? date : null;
}

/** Equality of independently validated instants, never equality of two parser rollovers. */
export function sameWorkoutInstant(a: unknown, b: unknown): boolean {
  const first = parseWorkoutInstant(a), second = parseWorkoutInstant(b);
  return first !== null && second !== null && first.getTime() === second.getTime();
}

export type ActivityObservation = {
  timestamp: number;
  day: string;
  exerciseId: NonNullable<ActivityRecord['exerciseId']>;
};

/** One identity set across the entire read-only projection, not one per date
 * window. Equivalent observations collapse; conflicting valid observations
 * are withheld rather than assigning a paid session to an arbitrary date.
 * An invalid row cannot override an otherwise valid observation. */
export function collectActivityObservations(workouts: readonly ActivityRecord[]) {
  const observations = new Map<string, ActivityObservation>();
  const disputed = new Set<string>();
  const uncertainDates = new Set<string>();
  for (const workout of workouts) {
    if (typeof workout.id !== 'string' || !workout.id.trim() || disputed.has(workout.id)) continue;
    const exerciseId = workout.exerciseId === undefined ? 'squat' : workout.exerciseId;
    if (!isExerciseId(exerciseId)) continue;
    if (exerciseId === 'plank' ? workout.repetitions !== 0 || workout.holdSeconds !== ECONOMY_V1.targets.plankSeconds
      : workout.repetitions !== ECONOMY_V1.targets.repetitions) continue;
    const when = parseWorkoutInstant(workout.finishedAt);
    if (!when) { uncertainDates.add(workout.id); continue; }
    const timestamp = when.getTime();
    const existing = observations.get(workout.id);
    if (existing) {
      if (existing.timestamp !== timestamp || existing.exerciseId !== exerciseId) {
        observations.delete(workout.id);
        disputed.add(workout.id);
      }
      continue;
    }
    observations.set(workout.id, { timestamp, day: localDay(when), exerciseId });
  }
  // A malformed observation must not erase a valid observation of the same ID.
  const unresolvedDate = [...uncertainDates].some(id => !observations.has(id));
  return { observations: [...observations.values()], disputed: disputed.size > 0, unresolvedDate };
}

/** Shared daily-plan and quest eligibility. Count only undisputed, dated
 * full squat identities in the requested local day. Existing reward grants,
 * legacy profile loading and all storage writes remain outside this module. */
export function completedSquatsToday(workouts: readonly ActivityRecord[], now: Date): number {
  if (!Number.isFinite(now.getTime())) return 0;
  const day = localDay(now);
  return collectActivityObservations(workouts).observations.reduce((reps, row) =>
    row.day === day && row.exerciseId === 'squat' ? reps + ECONOMY_V1.targets.repetitions : reps, 0);
}
