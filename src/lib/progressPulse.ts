import { localDay } from './game';
import type { Workout } from './progression';
import { isExerciseId } from './trainingCatalog';

export type ActivityRecord = Pick<Workout, 'id' | 'finishedAt' | 'repetitions' | 'exerciseId' | 'holdSeconds'>;
export type PulseRange = 7 | 30;
export type PulseDay = { date: string; label: string; sessions: number; reps: number; holdSeconds?: number };
export type PulseTrend = { days: PulseDay[]; sessions: number; reps: number; holdSeconds: number; activeDays: number; peak: number };
export type PulseComparison = {
  current: PulseTrend; previous: PulseTrend; deltaSessions: number;
  /** The available records cannot establish complete coverage of calendar dates. */
  historyLimited: boolean;
};

const EMPTY: PulseTrend = { days: [], sessions: 0, reps: 0, holdSeconds: 0, activeDays: 0, peak: 0 };

/** Only use an unambiguous ISO timestamp to assign a saved workout to a local
 * calendar day. Date.parse can roll impossible dates into a different month
 * and interpret legacy locale strings in the current device time zone.
 * This is a read-only display boundary, not a save validation or migration. */
function activityDate(raw: unknown): Date | null {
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

type ActivityObservation = {
  timestamp: number;
  day: string;
  exerciseId: NonNullable<ActivityRecord['exerciseId']>;
};

/** One identity set across the entire read-only projection, not one per date
 * window. Equivalent observations collapse; conflicting valid observations
 * are withheld rather than assigning a paid session to an arbitrary date.
 * An invalid row cannot override an otherwise valid observation. */
function collectActivityObservations(workouts: readonly ActivityRecord[]) {
  const observations = new Map<string, ActivityObservation>();
  const disputed = new Set<string>();
  const uncertainDates = new Set<string>();
  for (const workout of workouts) {
    if (typeof workout.id !== 'string' || !workout.id.trim() || disputed.has(workout.id)) continue;
    const exerciseId = workout.exerciseId === undefined ? 'squat' : workout.exerciseId;
    if (!isExerciseId(exerciseId)) continue;
    if (exerciseId === 'plank' ? workout.repetitions !== 0 || workout.holdSeconds !== 30
      : workout.repetitions !== 20) continue;
    const when = activityDate(workout.finishedAt);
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

/**
 * Exactly 7 or 30 LOCAL calendar days, not a rolling fixed 24-hour duration.
 * Only verified full sessions count (20 repetitions or 30 seconds of plank). Dates, time zones, and DST are
 * resolved using noon on the local calendar to avoid midnight transitions.
 * Rendering never writes to the game profile or creates reward entries.
 */
export function activityPulse(
  workouts: readonly ActivityRecord[], now: Date, range: PulseRange = 7,
): PulseTrend {
  return pulseFromObservations(collectActivityObservations(workouts).observations, now, range);
}

function pulseFromObservations(
  observations: readonly ActivityObservation[], now: Date, range: PulseRange,
): PulseTrend {
  if (!Number.isFinite(now.getTime()) || (range !== 7 && range !== 30)) return { ...EMPTY, days: [] };
  const weekday = new Intl.DateTimeFormat('ru-RU', { weekday: 'short' });
  const days: PulseDay[] = Array.from({ length: range }, (_, index) => {
    const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (range - 1) + index, 12);
    return {
      date: localDay(day),
      label: weekday.format(day).replace('.', '').toUpperCase(),
      sessions: 0, reps: 0, holdSeconds: 0,
    };
  });
  const byDay = new Map(days.map(day => [day.date, day]));
  for (const observation of observations) {
    const day = byDay.get(observation.day);
    if (!day) continue;
    const isPlank = observation.exerciseId === 'plank';
    day.sessions += 1;
    day.reps += isPlank ? 0 : 20;
    day.holdSeconds = (day.holdSeconds ?? 0) + (isPlank ? 30 : 0);
  }
  return {
    days,
    sessions: days.reduce((count, day) => count + day.sessions, 0),
    reps: days.reduce((count, day) => count + day.reps, 0),
    holdSeconds: days.reduce((seconds, day) => seconds + (day.holdSeconds ?? 0), 0),
    activeDays: days.filter(day => day.sessions > 0).length,
    peak: Math.max(0, ...days.map(day => day.sessions)),
  };
}

/** Kept as the backwards-compatible seven-day view of activityPulse. */
export function weeklyPulse(workouts: readonly Workout[], now: Date): PulseTrend {
  return activityPulse(workouts, now, 7);
}

/** Compare two non-overlapping periods with equal LOCAL-calendar lengths.
 * A capped history or a larger lifetime count tells us that some records may
 * be missing, but does not tell us on which dates.
 */
export function comparePulsePeriods(
  workouts: readonly ActivityRecord[], now: Date, range: PulseRange, recordedWorkoutCount = workouts.length,
  coverage?: 'complete' | 'partial',
): PulseComparison {
  const { observations, disputed, unresolvedDate } = collectActivityObservations(workouts);
  // A known receipt dated after the current local day can be caused by a
  // device clock rollback. Keep its original date, but do not claim that
  // the displayed periods have trustworthy coverage until that date arrives.
  // The UI's reference time is a day snapshot, not a ticking clock: a later
  // timestamp on the same calendar day is intentionally still counted.
  const nextDay = new Date(now.getTime());
  nextDay.setHours(24, 0, 0, 0);
  const futureDated = observations.some(row => row.timestamp >= nextDay.getTime());
  const historyLimited = coverage === 'partial' || disputed || unresolvedDate || futureDated || recordedWorkoutCount > observations.length ||
    (coverage !== 'complete' && workouts.length >= 60);
  const current = pulseFromObservations(observations, now, range);
  if (!current.days.length) return {
    current, previous: { ...EMPTY, days: [] }, deltaSessions: 0,
    historyLimited,
  };
  const previousEnd = new Date(now.getFullYear(), now.getMonth(), now.getDate() - range, 12);
  const previous = pulseFromObservations(observations, previousEnd, range);
  return {
    current, previous, deltaSessions: current.sessions - previous.sessions,
    historyLimited,
  };
}
