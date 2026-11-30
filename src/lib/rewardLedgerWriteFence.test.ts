import { afterEach, describe, expect, it, vi } from 'vitest';
import { buyOrEquipOutfit, freshGame } from './game';
import {
  addCompletedWorkout, loadProfileState, saveProfile,
  PROFILE_BACKUP_KEY, STORAGE_KEY, type Profile,
} from './progression';

const day = new Date('2026-11-25T10:00:00Z');

function cappedProfile(): Profile {
  let profile: Profile = { profileId: 'ledger-fixture', xp: 0, coins: 0,
    workouts: [], creditedWorkoutIds: [], game: { ...freshGame(), created: true } };
  for (let i = 0; i < 65; i++) {
    profile = addCompletedWorkout(profile, 32_000, day, { sessionId: 'paid-' + i });
  }
  return profile;
}

function storage(profile: Profile) {
  const raw = JSON.stringify(profile);
  const backup = JSON.stringify({ ...profile, coins: profile.coins - 1 });
  const values = new Map([[STORAGE_KEY, raw], [PROFILE_BACKUP_KEY, backup]]);
  const setItem = vi.fn((key: string, value: string) => { values.set(key, value); });
  vi.stubGlobal('window', {});
  vi.stubGlobal('localStorage', { getItem: (key: string) => values.get(key) ?? null, setItem });
  return { raw, backup, values, setItem };
}

afterEach(() => vi.unstubAllGlobals());

describe('BF-102 ordinary writes preserve previously credited workout identities', () => {
  it.each(['remove', 'replace'] as const)('rejects %s of an archived paid ID before touching either save', action => {
    const original = cappedProfile();
    const { raw, backup, values, setItem } = storage(original);
    const loaded = loadProfileState();
    expect(loaded.status).toBe('ready');
    expect(loaded.profile.workouts.some(row => row.id === 'paid-0')).toBe(false);
    const ids = loaded.profile.creditedWorkoutIds!.filter(id => id !== 'paid-0');
    if (action === 'replace') ids.push('unknown-substitute');
    const proposed = { ...loaded.profile, creditedWorkoutIds: ids };
    expect(saveProfile(proposed, { expectedRaw: raw })).toEqual({ status: 'recovery-required' });
    expect(values.get(STORAGE_KEY)).toBe(raw);
    expect(values.get(PROFILE_BACKUP_KEY)).toBe(backup);
    expect(setItem).not.toHaveBeenCalled();
    const preserved = loadProfileState().profile;
    expect(addCompletedWorkout(preserved, 32_000, day, { sessionId: 'paid-0' })).toBe(preserved);
  });

  it('allows ordinary purchases and additions without reopening historical payments', () => {
    const original = cappedProfile();
    const { raw, values } = storage(original);
    const bought = buyOrEquipOutfit(loadProfileState().profile, 'ember');
    const purchase = saveProfile(bought, { expectedRaw: raw });
    expect(purchase.status).toBe('saved');
    const loaded = loadProfileState();
    const next = addCompletedWorkout(loaded.profile, 32_000, day, { sessionId: 'new-paid' });
    expect(saveProfile(next, { expectedRaw: loaded.revision }).status).toBe('saved');
    const saved = loadProfileState().profile;
    expect(saved.creditedWorkoutIds).toEqual([...original.creditedWorkoutIds!, 'new-paid']);
    expect(saved.xp).toBe(original.xp + 120);
    expect(saved.coins).toBe(original.coins - 60 + 35);
    expect(saved.totals?.workouts).toBe(66);
    expect(addCompletedWorkout(saved, 32_000, day, { sessionId: 'paid-0' })).toBe(saved);
    expect(values.get(STORAGE_KEY)).not.toBe(raw);
  });
});
