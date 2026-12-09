import { describe, expect, it } from 'vitest';
import { freshGame } from './game';
import { addCompletedWorkout, parseProfile, PROFILE_BACKUP_KEY, STORAGE_KEY, type Profile } from './progression';
import { indexActivityHistory, visibleActivityHistory } from './activityHistory';
import { coversPaidHistory, snapshotSettledHistory } from './settledImportHistory';
import {
  commitWorkoutResult, quarantineWorkoutResults, readResultJournal, reconcileWorkoutResults,
  resultJournalEntry, resultQuarantineKey, type CompletedWorkoutResult, type WorkoutJournalPort,
} from './workoutJournal';

const canonical = '2026-03-02T12:00:00.000Z';
const equivalent = '2026-03-02T15:00:00+03:00';
const impossible = '2026-02-30T12:00:00Z';
const player = (): Profile => ({
  profileId: 'calendar-qa', xp: 500, coins: 900, workouts: [], creditedWorkoutIds: [],
  game: { ...freshGame(), created: true },
});
const result = (finishedAt: string, sessionId = 'calendar-session'): CompletedWorkoutResult => ({
  schemaVersion: 1, profileId: 'calendar-qa', sessionId, mode: 'training', floor: null,
  durationMs: 65000, finishedAt, repetitions: 20,
});
function row(finishedAt: string, sessionId = 'calendar-session') {
  const entry = resultJournalEntry(result(finishedAt, sessionId))!;
  return { key: entry.key, raw: entry.raw, baseProfileRaw: null, state: 'settled' as const };
}
const trained = () => addCompletedWorkout(player(), 65000, new Date(canonical), { sessionId: 'calendar-session' });
const dated = (p: Profile, finishedAt: string): Profile =>
  ({ ...p, workouts: p.workouts.map(w => ({ ...w, finishedAt })) });
function memory(p = player()) {
  const values = new Map([[STORAGE_KEY, JSON.stringify(p)], [PROFILE_BACKUP_KEY, JSON.stringify(p) + ' ']]);
  const port: WorkoutJournalPort = {
    getItem: key => values.get(key) ?? null, setItem: (key, raw) => { values.set(key, raw); },
    removeItem: key => { values.delete(key); }, key: i => [...values.keys()][i] ?? null,
    get length() { return values.size; },
  };
  return { values, port };
}

describe('BF-107 / BF-106: calendar evidence cannot be normalized into agreement', () => {
  it('keeps equivalent explicit offsets compatible', async () => {
    const p = trained(), raw = JSON.stringify(p), archive = row(equivalent);
    expect(indexActivityHistory(raw, parseProfile(p), { status: 'ready', entries: [archive] }))
      .toMatchObject({ complete: true, expectedCount: 1, restoredCount: 0 });
    const h = await snapshotSettledHistory([archive]);
    expect(h).toBeDefined();
    expect(coversPaidHistory(raw, h)).toBe(true);
  });

  it.each([[canonical, impossible], [impossible, canonical], [impossible, impossible]])(
    'does not prove an impossible date agrees: %s vs %s', async (visible, archived) => {
      const p = dated(trained(), visible), raw = JSON.stringify(p), archive = row(archived);
      const before = JSON.stringify(archive);
      const view = indexActivityHistory(raw, parseProfile(p), { status: 'ready', entries: [archive] });
      expect(view.complete).toBe(false);
      expect(view.records).toHaveLength(0);
      const h = await snapshotSettledHistory([archive]);
      expect(h).toBeDefined(); // The immutable historical original remains exportable.
      expect(coversPaidHistory(raw, h)).toBe(false);
      expect(JSON.stringify(archive)).toBe(before);
      expect(JSON.stringify(p)).toBe(raw);
    });

  it('does not present an invalid visible date as a complete calendar', () => {
    const p = dated(trained(), impossible), raw = JSON.stringify(p);
    expect(visibleActivityHistory(p).complete).toBe(false);
    expect(indexActivityHistory(raw, parseProfile(p), { status: 'ready', entries: [] }))
      .toMatchObject({ complete: false, expectedCount: 1 });
    expect(p.workouts[0].finishedAt).toBe(impossible);
  });

  it('does not restore a nonexistent date for an archived-only paid ID', () => {
    const p = { ...trained(), workouts: [] };
    const raw = JSON.stringify(p), archive = row(impossible);
    expect(indexActivityHistory(raw, parseProfile(p), { status: 'ready', entries: [archive] }))
      .toMatchObject({ complete: false, expectedCount: 1, restoredCount: 0, records: [] });
  });
});

describe('BF-703: invalid dates cannot authorize replayed currency', () => {
  it.each([impossible, '2026-03-02T12:00:00', '2026-03-02', '03/02/2026 12:00:00'])(
    'retains exact uncredited journal bytes and allows only explicit quarantine: %s', finishedAt => {
      const { values, port } = memory(), entry = resultJournalEntry(result(finishedAt))!;
      const wallet = [values.get(STORAGE_KEY), values.get(PROFILE_BACKUP_KEY)];
      expect(commitWorkoutResult(result(finishedAt), port).status).toBe('invalid');
      expect(values.get(entry.key)).toBe(entry.raw);
      expect(reconcileWorkoutResults(port).status).toBe('invalid');
      expect([values.get(STORAGE_KEY), values.get(PROFILE_BACKUP_KEY)]).toEqual(wallet);
      const snapshot = readResultJournal(port);
      expect(snapshot.entries).toHaveLength(1);
      expect(quarantineWorkoutResults(snapshot.entries, port).status).toBe('saved');
      expect(values.has(entry.key)).toBe(false);
      expect(JSON.parse(values.get(resultQuarantineKey(entry.key))!)).toEqual({
        schemaVersion: 1, sourceKey: entry.key, raw: entry.raw,
      });
      expect([values.get(STORAGE_KEY), values.get(PROFILE_BACKUP_KEY)]).toEqual(wallet);
    });

  it('pays an independent valid completion once and does not normalize the damaged neighbor', () => {
    const { values, port } = memory(), bad = resultJournalEntry(result(impossible, 'bad'))!;
    values.set(bad.key, bad.raw);
    expect(commitWorkoutResult(result(equivalent, 'good'), port).status).toBe('invalid');
    const paid = values.get(STORAGE_KEY);
    expect(JSON.parse(paid!)).toMatchObject({ xp: 620, coins: 935, creditedWorkoutIds: ['good'],
      workouts: [{ id: 'good', finishedAt: canonical }] });
    expect(values.get(bad.key)).toBe(bad.raw);
    expect(reconcileWorkoutResults(port).status).toBe('invalid');
    expect(values.get(STORAGE_KEY)).toBe(paid);
  });

  it('does not pay an already credited legacy malformed record again', () => {
    const p = dated(trained(), impossible), { values, port } = memory(p);
    const entry = resultJournalEntry(result(impossible))!, before = values.get(STORAGE_KEY);
    values.set(entry.key, entry.raw);
    expect(quarantineWorkoutResults(readResultJournal(port).entries, port).status).toBe('conflict');
    expect(reconcileWorkoutResults(port).status).toBe('saved');
    expect(values.get(STORAGE_KEY)).toBe(before);
    expect(values.has(entry.key)).toBe(false);
  });
});
