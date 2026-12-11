import { loadProfileState, type ProfileLoadResult } from './progression';
import { readProfileEpoch, sessionMatchesEpoch } from './profileEpoch';
import { parseWorkoutInstant } from './workoutCalendar';
import { readDurableJournal, stageDurableResults, markDurableResults } from './durableJournal';
import { readResultJournal, reconcileWorkoutResults, quarantineWorkoutResults, resultJournalEntry,
  resultQuarantineKey, type CompletedWorkoutResult, type JournalEntry, type JournalOutcome } from './workoutJournal';

interface Context { signal: AbortSignal; isCurrent: () => boolean }
const credited = (state: ProfileLoadResult, result: CompletedWorkoutResult) => state.status === 'ready' &&
  state.profile.profileId === result.profileId && (state.profile.creditedWorkoutIds?.includes(result.sessionId) ||
    state.profile.workouts.some((w) => w.id === result.sessionId));
const failed = (status: JournalOutcome['status'] = 'unavailable'): JournalOutcome => ({ status, state: loadProfileState() });

function decoded(raw: string): CompletedWorkoutResult | null {
  try { return resultJournalEntry(JSON.parse(raw))?.result ?? null; } catch { return null; }
}

/** A success flag alone is not durable proof. Require the exact keys and
 * immutable values to be read back at the requested terminal state. */
function verifiedTerminalRows(
  acknowledgement: Awaited<ReturnType<typeof markDurableResults>>,
  expected: readonly { key: string; raw: string }[],
  terminal: 'settled' | 'quarantined',
) {
  if (acknowledgement.status !== 'saved' || !Array.isArray(acknowledgement.entries)
      || acknowledgement.entries.length !== expected.length) return null;
  const pending = new Map(expected.map(({ key, raw }) => [key, raw]));
  if (pending.size !== expected.length) return null;
  for (const entry of acknowledgement.entries) {
    if (!entry || entry.state !== terminal || !pending.has(entry.key)
        || pending.get(entry.key) !== entry.raw) return null;
    pending.delete(entry.key);
  }
  return pending.size === 0 ? acknowledgement.entries : null;
}

function preserveQuarantine(entry: { key: string; raw: string }): boolean {
  const key = resultQuarantineKey(entry.key);
  const raw = JSON.stringify({ schemaVersion: 1, sourceKey: entry.key, raw: entry.raw });
  const existing = localStorage.getItem(key);
  if (existing !== null && existing !== raw) return false;
  if (existing === null) localStorage.setItem(key, raw);
  if (localStorage.getItem(key) !== raw) return false;
  const active = localStorage.getItem(entry.key);
  if (active !== null && active !== entry.raw) return false;
  if (active !== null) localStorage.removeItem(entry.key);
  return localStorage.getItem(entry.key) === null;
}

/** Caller holds the exclusive Web Lock across every await. IndexedDB strict
 * completion precedes local rewards. Settled rows remain: localStorage itself
 * can roll back when the entire browser/storage process is killed. */
export async function replayDurableWorkouts(pending: CompletedWorkoutResult | null, context: Context): Promise<JournalOutcome> {
  const initial = loadProfileState();
  if (initial.status === 'recovery-required' || initial.status === 'unavailable') return { status: initial.status, state: initial };
  const local = readResultJournal();
  if (local.status !== 'ready') return failed();
  const own = pending ? resultJournalEntry(pending) : null;
  if (pending && !own) return failed('invalid');
  const staged = await stageDurableResults([...local.entries, ...(own ? [own] : [])], loadProfileState().revision, context.signal);
  if (!context.isCurrent()) return failed();
  if (staged.status !== 'saved') return failed(staged.status);
  const durable = await readDurableJournal();
  if (!context.isCurrent() || durable.status !== 'ready') return failed();
  try {
    for (const entry of durable.entries) {
      if (entry.state === 'quarantined') {
        if (!preserveQuarantine(entry)) return failed('invalid');
        continue;
      }
      const result = decoded(entry.raw);
      // Foreign settled history is kept for export, never attached to a reset fighter.
      if (entry.state === 'settled' && (!result || loadProfileState().profile.profileId !== result.profileId || credited(loadProfileState(), result) ||
          !sessionMatchesEpoch(result.sessionId, readProfileEpoch()))) continue;
      const existing = localStorage.getItem(entry.key);
      if (existing !== null && existing !== entry.raw) return failed('invalid');
      if (existing === null) localStorage.setItem(entry.key, entry.raw);
      if (localStorage.getItem(entry.key) !== entry.raw) return failed();
    }
  } catch { return failed(); }
  const outcome = reconcileWorkoutResults();
  const settled = durable.entries.filter((entry) => {
    const result = decoded(entry.raw);
    return entry.state !== 'quarantined' && result && credited(outcome.state, result);
  });
  const acknowledgement = await markDurableResults(settled, 'settled', context.signal);
  const confirmed = verifiedTerminalRows(acknowledgement, settled, 'settled');
  if (!context.isCurrent() || !confirmed) return failed();
  const settledSessionIds: string[] = [];
  for (const entry of confirmed) {
    const result = decoded(entry.raw);
    if (!result) return failed('invalid');
    settledSessionIds.push(result.sessionId);
  }
  return { ...outcome, settledSessionIds };
}

/** The durable deferral is recorded first, so a restart cannot resurrect a
 * result the owner explicitly set aside. All copies remain exportable. */
export async function quarantineDurableWorkouts(expected: readonly JournalEntry[], context: Context): Promise<JournalOutcome> {
  // Preflight without writing: reuse the synchronous quarantine's exact eligibility
  // rules, but never move an applicable result or a changed confirmation snapshot.
  const local = readResultJournal(), state = loadProfileState();
  if (state.status === 'unavailable' || state.status === 'recovery-required') return { status: state.status, state };
  if (local.status !== 'ready') return failed();
  if (local.entries.length !== expected.length || local.entries.some((entry) => !expected.some((e) => e.key === entry.key && e.raw === entry.raw))) return failed('conflict');
  if (local.entries.some(({ result }) => result && state.profile.profileId === result.profileId &&
      (credited(state, result) || (parseWorkoutInstant(result.finishedAt) !== null && sessionMatchesEpoch(result.sessionId, readProfileEpoch()) &&
        (result.mode !== 'tower' || state.profile.game.highestClearedFloor + 1 === result.floor))))) return failed('conflict');
  const staged = await stageDurableResults(expected, state.revision, context.signal);
  if (!context.isCurrent() || staged.status !== 'saved' || !Array.isArray(staged.entries)) return failed();
  // A settled original may be the only proof of an earlier payment after wallet
  // rollback. Refusing its date is not authority to relabel it as unpaid.
  const ambiguous = new Set(local.entries.filter(({ result }) =>
    result && parseWorkoutInstant(result.finishedAt) === null).map(({ key }) => key));
  if (staged.entries.some(row => row.state === 'settled' && ambiguous.has(row.key))) return failed('conflict');
  const marked = await markDurableResults(expected, 'quarantined', context.signal);
  if (!context.isCurrent() || !verifiedTerminalRows(marked, expected, 'quarantined')) return failed();
  return quarantineWorkoutResults(expected);
}
