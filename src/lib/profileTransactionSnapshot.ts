import { PROFILE_BACKUP_KEY, PROFILE_REPLACEMENT_MARKER_KEY, STORAGE_KEY } from './progression';
import { PROFILE_EPOCH_KEY } from './profileEpoch';
import { PROFILE_AUTHORITY_KEY } from './profileAuthority';
import { CUTOVER_KEY } from './profileCutoverMetadata';
import { RESULT_JOURNAL_PREFIX, RESULT_QUARANTINE_PREFIX, type WorkoutJournalPort } from './workoutJournal';

/** Experimental authority only; never used as a localStorage key by the app. */
export const TRANSACTION_EVIDENCE_PREFIX = 'bodyforge:experimental-profile:evidence:';
export const TRANSACTION_PREPARED_PREFIX = 'bodyforge:experimental-profile:prepared:';
export const TRANSACTION_PARKED_PREFIX = 'bodyforge:experimental-profile:parked:';
export const TRANSACTION_LEGACY_AUX_KEY = 'bodyforge:experimental-profile:legacy-auxiliary:v1';
export const isTransactionPrivateKey = (key:string) => key===CUTOVER_KEY||key===PROFILE_AUTHORITY_KEY||key===TRANSACTION_LEGACY_AUX_KEY||key.startsWith(TRANSACTION_EVIDENCE_PREFIX)||key.startsWith(TRANSACTION_PREPARED_PREFIX)||key.startsWith(TRANSACTION_PARKED_PREFIX);
const PROFILE_QUARANTINE_PREFIX = STORAGE_KEY + ':quarantine:';
// Bound the isolated candidate's single-row clone cost. Oversize rejects the
// ENTIRE snapshot; never truncate history or silently initialize an empty wallet.
export const MAX_TRANSACTION_CODE_UNITS = 16 * 1024 * 1024;
// The partitioned candidate raises the TOTAL logical bound, not the per-row bound.
// This is an application safety limit, not a browser quota or a production SLA.
export const MAX_PARTITIONED_CODE_UNITS = 64 * 1024 * 1024;
export type SnapshotLayout = 'single' | 'partitioned';
const MAX_ENTRIES = 100_000;
export interface RawProfileEntry { readonly key: string; readonly raw: string }
export type RawProfileSnapshot = readonly RawProfileEntry[];

const fixed = new Set([STORAGE_KEY, PROFILE_BACKUP_KEY, PROFILE_REPLACEMENT_MARKER_KEY, PROFILE_EPOCH_KEY, TRANSACTION_LEGACY_AUX_KEY, PROFILE_AUTHORITY_KEY, CUTOVER_KEY]);
export function scopedProfileKey(key: unknown): key is string {
  return typeof key === 'string' && (fixed.has(key) || [
    PROFILE_QUARANTINE_PREFIX, RESULT_JOURNAL_PREFIX, RESULT_QUARANTINE_PREFIX, TRANSACTION_EVIDENCE_PREFIX, TRANSACTION_PREPARED_PREFIX, TRANSACTION_PARKED_PREFIX,
  ].some(prefix => key.startsWith(prefix)));
}
export function normalizeRawSnapshot(input: unknown, layout: SnapshotLayout = 'single'): RawProfileSnapshot | null {
  if (!Array.isArray(input) || input.length > MAX_ENTRIES) return null;
  const limit = layout === 'partitioned' ? MAX_PARTITIONED_CODE_UNITS : MAX_TRANSACTION_CODE_UNITS;
  let units = 0;
  const seen = new Set<string>(), entries: RawProfileEntry[] = [];
  for (const value of input) {
    if (!value || typeof value !== 'object' || Object.keys(value).length !== 2 || !Object.hasOwn(value,'key') || !Object.hasOwn(value,'raw') ||
        !scopedProfileKey(value.key) || typeof value.raw !== 'string' || seen.has(value.key)) return null;
    const rowUnits = value.key.length + value.raw.length;
    units += rowUnits;
    if (rowUnits > MAX_TRANSACTION_CODE_UNITS || units > limit) return null;
    seen.add(value.key);
    entries.push(Object.freeze({ key: value.key, raw: value.raw }));
  }
  entries.sort((a,b) => a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
  return Object.freeze(entries);
}
export function sameRawSnapshot(a: RawProfileSnapshot, b: RawProfileSnapshot): boolean {
  return a.length === b.length && a.every((row,i) => row.key === b[i].key && row.raw === b[i].raw);
}

/** In-memory draft implements the existing storage port. Nothing here opens
 * a browser database or touches localStorage. Drafts never escape as authority. */
export function createProfileDraft(input: RawProfileSnapshot, layout: SnapshotLayout = 'single'): WorkoutJournalPort & { readonly preserveExactFallback:true; snapshot(): RawProfileSnapshot } {
  const valid = normalizeRawSnapshot(input, layout);
  if (!valid) throw Error('Invalid scoped profile snapshot');
  const map = new Map(valid.map(({ key,raw }) => [key,raw]));
  let keys: string[] | null = null;
  function assertKey(key: string) { if (!scopedProfileKey(key)) throw Error('Out-of-scope profile key'); }
  return {
    preserveExactFallback:true,
    get length() { return map.size; },
    key(index) { keys ??= [...map.keys()]; return keys[index] ?? null; },
    getItem(key) { assertKey(key); return map.get(key) ?? null; },
    setItem(key,raw) {
      assertKey(key);
      if (typeof raw !== 'string') throw Error('Invalid raw profile value');
      if (!map.has(key)) keys = null;
      map.set(key,raw);
    },
    removeItem(key) { assertKey(key); if (map.delete(key)) keys = null; },
    snapshot() {
      const next = normalizeRawSnapshot([...map].map(([key,raw]) => ({key,raw})), layout);
      if (!next) throw Error('Profile snapshot exceeds candidate bounds');
      return next;
    },
  };
}
