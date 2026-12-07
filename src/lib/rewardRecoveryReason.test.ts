import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import StorageRecovery from '../components/StorageRecovery';
import { freshGame } from './game';
import { PROFILE_BACKUP_KEY, STORAGE_KEY, type Profile } from './progression';
import { commitWorkoutResult, reconcileWorkoutResults, resultJournalEntry, type CompletedWorkoutResult, type WorkoutJournalPort } from './workoutJournal';
import { createProfileDraft, type RawProfileSnapshot } from './profileTransactionSnapshot';
import { TransactionalProfileController } from './profileTransactionController';
import { settleTransactionalWorkouts } from './profileTransactionOperations';
import { stageBoundWorkout, prepareBoundWorkout } from './profileTransactionSession';
import type { DraftDecision, ProfileTransactionPort, TransactionResult } from './profileTransactionStore';

vi.mock('../components/ReplacementRecoveryPanel', () => ({ default: () => null }));
vi.mock('../components/RecoveryExportButton', () => ({ default: () => createElement('button', { 'data-action': 'export-session' }) }));
const profile = (coins = 1e20, xp = 0): Profile => ({
  profileId: 'synthetic-recovery-feedback', creditedWorkoutIds: [], xp, coins, workouts: [], game: { ...freshGame(), created: true },
});
const result: CompletedWorkoutResult = {
  schemaVersion: 1, profileId: 'synthetic-recovery-feedback', sessionId: 'synthetic-result',
  mode: 'tower', floor: 1, durationMs: 60000, finishedAt: '2026-12-02T12:00:00.000Z', repetitions: 20,
};
function fixture(p = profile()) {
  let seq = 0, entries: RawProfileSnapshot = createProfileDraft([STORAGE_KEY, PROFILE_BACKUP_KEY].map(key => ({ key, raw: JSON.stringify(p) }))).snapshot();
  let unreadable = false, changeOnRejected = false;
  const revision = () => '11111111-1111-4111-8111-111111111111:' + seq;
  const store: ProfileTransactionPort = {
    databaseName: 'synthetic-only',
    async read() { return unreadable ? { status: 'unavailable', reason: 'storage' } : { status: 'ready', snapshot: { revision: revision(), entries } }; },
    async transact<T>(expected: string, operation: (port: WorkoutJournalPort) => DraftDecision<T>): Promise<TransactionResult<T>> {
      if (expected !== revision()) return { status: 'conflict', revision: revision() };
      const draft = createProfileDraft(entries), decision = operation(draft);
      if (!decision.commit) {
        const rejected = revision();
        if (changeOnRejected) seq++;
        return { status: 'rejected', revision: rejected, value: decision.value };
      }
      const next = draft.snapshot(), changed = JSON.stringify(entries) !== JSON.stringify(next);
      entries = next; if (changed) seq++;
      return { status: 'committed', changed, revision: revision(), value: decision.value };
    },
  };
  return { store, revision, entries: () => entries, failRead: () => { unreadable = true; }, drift: () => { changeOnRejected = true; } };
}
async function stage(f: ReturnType<typeof fixture>) {
  const prepared = await prepareBoundWorkout(f.store, f.revision(), 'tower');
  if (prepared.status !== 'committed' || prepared.value.status !== 'ready') throw Error('prepare');
  const bound = prepared.value.preparation;
  const completed: CompletedWorkoutResult = { ...result, ...bound.session };
  expect((await stageBoundWorkout(f.store, completed, bound)).status).toBe('committed');
  return completed;
}
const noop = () => undefined;
function screen(writeIssue: 'reward-arithmetic' | 'failed' | 'timeout' | null, status: 'unavailable' | 'conflict' | 'checking' = 'unavailable') {
  return renderToStaticMarkup(createElement(StorageRecovery, {
    status, writeIssue, backupAvailable: true, isSaving: false, profile: profile(),
    pendingResult: result, journalEntries: [resultJournalEntry(result)!],
    onOpenCurrent: noop, onRetry: noop, onReload: noop, onRecover: noop, onQuarantine: noop,
  }));
}
describe('reward arithmetic refusal is evidence, not a generic storage error', () => {
  it('returns a typed refusal and keeps original profile, backup and journal unchanged', () => {
    const f = fixture(), port = createProfileDraft(f.entries()), before = port.snapshot();
    expect(commitWorkoutResult(result, port)).toMatchObject({ status: 'unavailable', reason: 'reward-arithmetic' });
    const row = resultJournalEntry(result)!;
    expect(port.getItem(row.key)).toBe(row.raw);
    expect(port.snapshot().filter(r => r.key !== row.key)).toEqual(before);
    expect(reconcileWorkoutResults(port)).toMatchObject({ status: 'unavailable', reason: 'reward-arithmetic' });
    expect(port.getItem(row.key)).toBe(row.raw);
  });
  it('does not label failed journal writes or unrelated identities as arithmetic refusal', () => {
    const port = createProfileDraft(fixture().entries());
    const broken = { ...port, setItem() { throw Error('quota'); } };
    expect(commitWorkoutResult(result, broken)).not.toHaveProperty('reason');
    const foreign = { ...result, profileId: 'foreign-profile' };
    expect(commitWorkoutResult(foreign, port)).toMatchObject({ status: 'mismatch' });
    expect(reconcileWorkoutResults(port)).not.toHaveProperty('reason');
  });
  it('keeps the typed reason when a transactional draft is rejected without writes', async () => {
    const f = fixture();
    await stage(f);
    const before = f.entries(), revision = f.revision();
    expect(await settleTransactionalWorkouts(f.store, revision)).toMatchObject({
      status: 'rejected', revision, value: { status: 'unavailable', reason: 'reward-arithmetic' },
    });
    expect(f.entries()).toEqual(before); expect(f.revision()).toBe(revision);
  });
  it('publishes the reason after verified rejected settlement, and repeats it on reload', async () => {
    const f = fixture(), completed = await stage(f), before = f.entries(), revision = f.revision();
    for (let i = 0; i < 2; i++) {
      const c = new TransactionalProfileController(f.store);
      await c.reload();
      expect(c.getSnapshot()).toMatchObject({ status: 'unavailable', writeIssue: 'reward-arithmetic', isSaving: false, revision });
      expect(c.getSnapshot().journalEntries[0].result).toEqual(completed);
      await c.retry();
      expect(c.getSnapshot()).toMatchObject({ status: 'unavailable', writeIssue: 'reward-arithmetic', isSaving: false });
      expect(f.entries()).toEqual(before); expect(f.revision()).toBe(revision);
    }
  });
  it('reports the real failure at completion; a subsequent unreadable store clears the arithmetic reason', async () => {
    const f = fixture(), c = new TransactionalProfileController(f.store);
    await c.reload(); const session = await c.beginWorkout('tower');
    if (!session) throw Error('session');
    await c.completeWorkout({ ...result, ...session });
    expect(c.getSnapshot()).toMatchObject({ status: 'unavailable', writeIssue: 'reward-arithmetic', completionPhase: 'durable-pending', isSaving: false });
    f.failRead(); await c.retry();
    expect(c.getSnapshot()).toMatchObject({ status: 'unavailable', writeIssue: 'failed' });
  });
  it('does not publish a stale refusal after transactional read-back observes another revision', async () => {
    const f = fixture(); await stage(f); f.drift();
    const c = new TransactionalProfileController(f.store); await c.reload();
    expect(c.getSnapshot()).toMatchObject({ status: 'conflict', writeIssue: null });
  });
  it('still settles a valid grant and returns a ready profile without a refusal', async () => {
    const f = fixture(profile(100)), completed = await stage(f);
    const c = new TransactionalProfileController(f.store); await c.reload();
    expect(c.getSnapshot()).toMatchObject({ status: 'ready', writeIssue: null, profile: { coins: 165, xp: 185, creditedWorkoutIds: [completed.sessionId] } });
  });
  it('shows a specific accessible explanation and export without exposing destructive actions', () => {
    const html = screen('reward-arithmetic');
    expect(html).toContain('data-recovery-reason="reward-arithmetic"');
    expect(html).toContain('Награда не начислена');
    expect(html).toMatch(/role="alert"[^>]*>[^<]+/);
    expect(html).toContain('data-action="export-session"');
    expect(html).toContain('data-action="retry-save"');
    expect(html).not.toContain('data-action="request-fresh"');
    expect(html).not.toContain('data-action="request-quarantine"');
  });
  it('does not confuse other errors, conflict or checking with arithmetic refusal', () => {
    for (const html of [screen(null), screen('failed'), screen('timeout'), screen('reward-arithmetic', 'conflict'), screen('reward-arithmetic', 'checking')]) {
      expect(html).not.toContain('data-recovery-reason="reward-arithmetic"');
      expect(html).not.toContain('Награда не начислена');
    }
  });
});