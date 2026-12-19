import { describe, expect, it, vi } from 'vitest';
import type { ActivityHistoryIndex } from './activityHistory';
import { QUEST_COINS, QUEST_XP, freshGame } from './game';
import { claimQuestWithFreshHistory, isCurrentQuestClaimSurface } from './questClaim';
import { addCompletedWorkout, sameQuestProfile, type Profile } from './progression';

const now = new Date('2026-10-25T12:00:00Z');
function fixture() {
  let profile: Profile = {
    profileId: 'quest-claim-race', xp: 0, coins: 0, creditedWorkoutIds: [], workouts: [],
    game: { ...freshGame(), created: true },
  };
  profile = addCompletedWorkout(profile, 65000, now, {
    sessionId: 'today-squat', exerciseId: 'squat', mode: 'training',
  });
  const history: ActivityHistoryIndex = {
    records: profile.workouts, complete: true, expectedCount: 1, restoredCount: 0,
    revision: 'revision-1',
  };
  return { profile, history };
}

describe('fresh verified quest claim', () => {
  it('distinguishes wallet and quest-day changes from the same history', () => {
    const { profile } = fixture();
    expect(sameQuestProfile(profile, { ...profile })).toBe(true);
    expect(sameQuestProfile(profile, { ...profile, xp: profile.xp + 1 })).toBe(false);
    expect(sameQuestProfile(profile, { ...profile, coins: profile.coins + 1 })).toBe(false);
    expect(sameQuestProfile(profile, { ...profile, game: { ...profile.game, lastQuestClaimDay: '2026-10-24' } })).toBe(false);
  });

  it('rejects a transactional revision bump even when the profile reference is unchanged', () => {
    const { profile } = fixture();
    const current = { profile, revision: 'revision-1', ready: true, saving: false };
    expect(isCurrentQuestClaimSurface(profile, profile, 'revision-1', current)).toBe(true);
    expect(isCurrentQuestClaimSurface(profile, profile, 'revision-1', { ...current, revision: 'revision-2' })).toBe(false);
    expect(isCurrentQuestClaimSurface(profile, profile, 'revision-1', { ...current, saving: true })).toBe(false);
    expect(isCurrentQuestClaimSurface(profile, profile, 'revision-1', { ...current, ready: false })).toBe(false);
    const changed = { ...profile, xp: profile.xp + 1 };
    expect(isCurrentQuestClaimSurface(profile, changed, 'revision-1', { ...current, profile: changed })).toBe(false);
  });

  it('reads again immediately before applying the reward', async () => {
    const { profile, history } = fixture();
    const controller = new AbortController();
    const read = vi.fn(async () => history);
    const result = await claimQuestWithFreshHistory(profile, now, read, () => true, controller.signal, 'revision-1');
    expect(read).toHaveBeenCalledOnce();
    expect(read).toHaveBeenCalledWith(profile, controller.signal);
    expect(result?.xp).toBe(profile.xp + QUEST_XP);
    expect(result?.coins).toBe(profile.coins + QUEST_COINS);
  });

  it('rejects a complete fresh read without the expected storage revision', async () => {
    const { profile, history } = fixture();
    const controller = new AbortController();
    const unversioned: ActivityHistoryIndex = {
      records: history.records, complete: history.complete,
      expectedCount: history.expectedCount, restoredCount: history.restoredCount,
    };
    const read = vi.fn(async () => unversioned);
    const result = await claimQuestWithFreshHistory(profile, now, read, () => true, controller.signal, 'revision-1');
    expect(result).toBeNull();
    expect(read).toHaveBeenCalledOnce();
    const stale = await claimQuestWithFreshHistory(profile, now, async () => ({ ...history, revision: 'revision-2' }),
      () => true, controller.signal, 'revision-1');
    expect(stale).toBeNull();
  });

  it('rejects a complete read when the profile revision changes while waiting', async () => {
    const { profile, history } = fixture();
    const controller = new AbortController();
    let current = profile;
    let revision = 'revision-1';
    let resolveRead!: (value: ActivityHistoryIndex) => void;
    const read = vi.fn(() => new Promise<ActivityHistoryIndex>(resolve => { resolveRead = resolve; }));
    const pending = claimQuestWithFreshHistory(profile, now, read, candidate =>
      candidate === profile && current === profile && revision === 'revision-1', controller.signal, 'revision-1');
    current = { ...profile, xp: profile.xp + 1 };
    revision = 'revision-2';
    resolveRead(history);
    expect(await pending).toBeNull();
    expect(current.xp).toBe(profile.xp + 1);
  });

  it('rejects a stale wallet snapshot even when the revision token is unchanged', async () => {
    const { profile, history } = fixture();
    const controller = new AbortController();
    const current = { ...profile, xp: profile.xp + 1 };
    const result = await claimQuestWithFreshHistory(profile, now, async () => history,
      candidate => candidate === profile && sameQuestProfile(current, candidate), controller.signal, 'revision-1');
    expect(result).toBeNull();
    expect(current.xp).toBe(profile.xp + 1);
  });

  it('fails closed for a partial fresh read and an aborted read', async () => {
    const { profile, history } = fixture();
    const controller = new AbortController();
    expect(await claimQuestWithFreshHistory(profile, now, async () => ({ ...history, complete: false }),
      () => true, controller.signal, 'revision-1')).toBeNull();
    controller.abort();
    const read = vi.fn(async () => history);
    expect(await claimQuestWithFreshHistory(profile, now, read, () => true, controller.signal, 'revision-1')).toBeNull();
    expect(read).not.toHaveBeenCalled();
  });
});
