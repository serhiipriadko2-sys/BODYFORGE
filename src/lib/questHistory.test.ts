import { describe, expect, it } from 'vitest';
import { canClaimQuest, claimDailyQuest, freshGame, QUEST_COINS, QUEST_XP } from './game';
import { indexActivityHistory } from './activityHistory';
import { addCompletedWorkout, parseProfile, type Profile } from './progression';
import { resultJournalEntry } from './workoutJournal';
import type { ExerciseId } from './trainingCatalog';

const profileId = 'quest-history-qa';
const squatAt = new Date('2026-10-25T08:00:00Z');
const today = new Date('2026-10-25T12:00:00Z');

function fixture() {
  let profile: Profile = {
    profileId, xp: 0, coins: 0, creditedWorkoutIds: [], workouts: [],
    game: { ...freshGame(), created: true },
  };
  const entries: { key: string; raw: string; state: 'settled' }[] = [];
  const complete = (id: string, date: Date, exerciseId: ExerciseId) => {
    const durationMs = 65000;
    profile = addCompletedWorkout(profile, durationMs, date, {
      sessionId: id, exerciseId, mode: 'training',
    });
    const entry = resultJournalEntry({
      schemaVersion: 1, profileId, sessionId: id, mode: 'training', floor: null,
      exerciseId, durationMs, finishedAt: date.toISOString(), repetitions: 20,
    });
    if (!entry) throw Error('Invalid synthetic quest receipt');
    entries.push({ key: entry.key, raw: entry.raw, state: 'settled' });
  };
  // The only squat is older than the 60-row visible window. All later rows are
  // pushups, so the capped profile cannot establish today's quest by itself.
  complete('old-squat', squatAt, 'squat');
  for (let index = 0; index < 60; index++) complete('pushup-' + index, today, 'pushup');
  const raw = JSON.stringify(profile);
  const loaded = parseProfile(JSON.parse(raw));
  const index = indexActivityHistory(raw, loaded, { status: 'ready', entries });
  return { profile: loaded, raw, index };
}

describe('verified full-history quest eligibility', () => {
  it('restores a confirmed old squat beyond the last-60 display window', () => {
    const { profile, index } = fixture();
    expect(profile.workouts).toHaveLength(60);
    expect(index.complete).toBe(true);
    expect(index.records).toHaveLength(61);
    expect(canClaimQuest(profile, today)).toBe(false);
    expect(canClaimQuest(profile, today, index)).toBe(true);

    const claimed = claimDailyQuest(profile, today, index);
    expect(claimed.xp - profile.xp).toBe(QUEST_XP);
    expect(claimed.coins - profile.coins).toBe(QUEST_COINS);
    expect(claimed.workouts).toBe(profile.workouts);
    expect(claimDailyQuest(claimed, today, index)).toBe(claimed);
  });

  it('fails closed for partial, unavailable, or missing history evidence', () => {
    const { profile, raw, index } = fixture();
    const partial = { ...index, complete: false };
    expect(canClaimQuest(profile, today, partial)).toBe(false);
    expect(claimDailyQuest(profile, today, partial)).toBe(profile);
    expect(canClaimQuest(profile, today, null)).toBe(false);
    expect(claimDailyQuest(profile, today, null)).toBe(profile);

    const unavailable = indexActivityHistory(raw, profile, { status: 'unavailable', entries: [] });
    expect(unavailable.complete).toBe(false);
    expect(canClaimQuest(profile, today, unavailable)).toBe(false);
    expect(claimDailyQuest(profile, today, unavailable)).toBe(profile);
  });
});
