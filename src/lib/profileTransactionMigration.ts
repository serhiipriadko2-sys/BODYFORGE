import { loadProfileState, STORAGE_KEY, PROFILE_BACKUP_KEY, PROFILE_REPLACEMENT_MARKER_KEY } from './progression';
import { PROFILE_EPOCH_KEY } from './profileEpoch';
import { RESULT_JOURNAL_PREFIX, resultJournalEntry, resultQuarantineKey } from './workoutJournal';
import { AVATAR_LOOK_KEY } from './avatarLook';
import { APPEARANCE_KEY } from './appearance';
import { MANUAL_STEPS_KEY } from './stepsLog';
import { DAILY_PLAN_KEY } from './dailyPlan';
import type { DurableJournalEntry } from './durableJournal';
import { coversPaidHistory, snapshotSettledHistory } from './settledImportHistory';
import { inspectImportProfile } from './progressImportPreview';
import { createProfileDraft, MAX_TRANSACTION_CODE_UNITS, normalizeRawSnapshot, scopedProfileKey,
  TRANSACTION_EVIDENCE_PREFIX, TRANSACTION_LEGACY_AUX_KEY, isTransactionPrivateKey, type RawProfileSnapshot } from './profileTransactionSnapshot';

const AUX = {avatarLook:AVATAR_LOOK_KEY,appearance:APPEARANCE_KEY,manualSteps:MANUAL_STEPS_KEY,dailyPlan:DAILY_PLAN_KEY} as const;
const AUX_KEYS = Object.keys(AUX) as (keyof typeof AUX)[];
export type LegacyAuxiliary = Readonly<Record<keyof typeof AUX,string | null>>;
type Auxiliary = LegacyAuxiliary;
const fixed = [STORAGE_KEY,PROFILE_BACKUP_KEY,PROFILE_EPOCH_KEY,PROFILE_REPLACEMENT_MARKER_KEY];
export interface LegacyTransactionCapture {
  readonly schemaVersion: 1;
  readonly local: RawProfileSnapshot;
  readonly durable: readonly DurableJournalEntry[];
  readonly auxiliary: Auxiliary;
}
export interface LegacyTransactionPlan {
  readonly entries: RawProfileSnapshot;
  readonly auxiliary: Auxiliary;
  readonly sourceCounts: { readonly local: number; readonly durable: number };
  readonly candidateOnly: true;
}
export type MigrationPlanResult = {status:'planned';plan:LegacyTransactionPlan} |
  {status:'blocked';reason:'invalid-source'|'source-changed'|'profile-recovery'|'unsupported-profile'|
    'journal-conflict'|'quarantine-conflict'|'settled-proof-missing'|'capacity'};
const rawValue = (v: unknown): v is string | null => v === null || typeof v === 'string';
export function normalizeLegacyTransactionCapture(value: LegacyTransactionCapture): LegacyTransactionCapture | null {
  if (!value || Object.keys(value).length !== 4 || value.schemaVersion !== 1 ||
      !Array.isArray(value.durable) || value.durable.length > 100_000 ||
      !value.auxiliary || Object.keys(value.auxiliary).length !== AUX_KEYS.length ||
      !AUX_KEYS.every(k => Object.hasOwn(value.auxiliary,k) && rawValue(value.auxiliary[k]))) return null;
  const local = normalizeRawSnapshot(value.local);
  if (!local || local.some(row => isTransactionPrivateKey(row.key))) return null;
  let units = local.reduce((n,row) => n + row.key.length + row.raw.length,0) +
    AUX_KEYS.reduce((n,k) => n + (value.auxiliary[k]?.length ?? 0),0);
  const keys = new Set<string>(), durable: DurableJournalEntry[] = [];
  for (const row of value.durable) {
    if (!row || Object.keys(row).length !== 4 || typeof row.key !== 'string' || !row.key.startsWith(RESULT_JOURNAL_PREFIX) ||
        typeof row.raw !== 'string' || !rawValue(row.baseProfileRaw) ||
        !['active','settled','quarantined'].includes(row.state) || keys.has(row.key)) return null;
    units += row.key.length + row.raw.length + (row.baseProfileRaw?.length ?? 0);
    if (units > MAX_TRANSACTION_CODE_UNITS) return null;
    keys.add(row.key);
    durable.push(Object.freeze({key:row.key,raw:row.raw,baseProfileRaw:row.baseProfileRaw,state:row.state}));
  }
  if (units > MAX_TRANSACTION_CODE_UNITS) return null;
  durable.sort((a,b) => a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
  return Object.freeze({schemaVersion:1,local,durable:Object.freeze(durable),
    auxiliary:Object.freeze(Object.fromEntries(AUX_KEYS.map(k=>[k,value.auxiliary[k]])) as Auxiliary)});
}

/** Explicit supplied ports only. A capture is evidence, not proof that all old
 * writers are stopped or that localStorage returned a fresh cross-tab view.
 * The future cutover must establish that separately. */
export function captureLegacyTransactionSource(storage: Pick<Storage,'length'|'key'|'getItem'>,
  durable: {status:'ready'|'unavailable';entries:readonly DurableJournalEntry[]}):
  {status:'captured';capture:LegacyTransactionCapture} | {status:'unavailable'} {
  if (durable.status !== 'ready') return {status:'unavailable'};
  try {
    const count = storage.length;
    const entries = new Map<string,string>();
    for (let i=0;i<count;i++) {
      const key = storage.key(i);
      if (key === null) return {status:'unavailable'};
      if (!scopedProfileKey(key)) continue;
      const raw = storage.getItem(key);
      if (raw === null || entries.has(key) || isTransactionPrivateKey(key)) return {status:'unavailable'};
      entries.set(key,raw);
    }
    const auxiliary = Object.fromEntries(AUX_KEYS.map(k=>[k,storage.getItem(AUX[k])])) as Auxiliary;
    if (storage.length !== count || fixed.some(key => storage.getItem(key) !== (entries.get(key) ?? null)))
      return {status:'unavailable'};
    // Re-read every scoped raw string; a missing/changed value is not a complete capture.
    for (const [key,raw] of entries) if (storage.getItem(key) !== raw) return {status:'unavailable'};
    const capture = normalizeLegacyTransactionCapture({schemaVersion:1,local:[...entries].map(([key,raw])=>({key,raw})),
      durable:durable.entries,auxiliary});
    return capture ? {status:'captured',capture} : {status:'unavailable'};
  } catch { return {status:'unavailable'}; }
}

const issued = new WeakMap<LegacyTransactionPlan,string>();
function resultFor(row: DurableJournalEntry) {
  try {
    const entry = resultJournalEntry(JSON.parse(row.raw));
    return entry?.key === row.key && entry.raw === row.raw ? entry.result : null;
  } catch { return null; }
}
const blocked = (reason: Extract<MigrationPlanResult,{status:'blocked'}>['reason']): MigrationPlanResult => ({status:'blocked',reason});

/** Pure planning: never replay rewards, mutate legacy sources, or open a DB.
 * Exact original rows are retained; only redundant active copies of proven
 * terminal rows are removed from the proposed experimental snapshot. */
export interface LegacyAuxiliaryEvidence {
  readonly schemaVersion:1;
  readonly sourceDigest:string;
  readonly auxiliary:LegacyAuxiliary;
}
function auxiliaryEvidence(auxiliary:LegacyAuxiliary,sourceDigest:string):LegacyAuxiliaryEvidence|null {
  if(!/^[a-f0-9]{64}$/.test(sourceDigest)||!auxiliary||Object.keys(auxiliary).length!==AUX_KEYS.length||
    !AUX_KEYS.every(k=>Object.hasOwn(auxiliary,k)&&rawValue(auxiliary[k])))return null;
  return Object.freeze({schemaVersion:1,sourceDigest,auxiliary:Object.freeze(Object.fromEntries(AUX_KEYS.map(k=>[k,auxiliary[k]])) as LegacyAuxiliary)});
}
/** An inert exact record, not settings application or an authenticity proof. */
export function readLegacyAuxiliaryEvidence(raw:string):LegacyAuxiliaryEvidence|null {
  try{
    const parsed=JSON.parse(raw) as LegacyAuxiliaryEvidence;
    if(!parsed||parsed.schemaVersion!==1||typeof parsed.sourceDigest!=='string')return null;
    const value=auxiliaryEvidence(parsed.auxiliary,parsed.sourceDigest);
    return value&&JSON.stringify(value)===raw?value:null;
  }catch{return null}
}
export async function planLegacyProfileTransaction(first: LegacyTransactionCapture, second: LegacyTransactionCapture,
  options?:{readonly retainAuxiliaryFromDigest:string}): Promise<MigrationPlanResult> {
  const a = normalizeLegacyTransactionCapture(first), b = normalizeLegacyTransactionCapture(second);
  if (!a || !b) return blocked('invalid-source');
  const canonical = JSON.stringify(a);
  if (canonical !== JSON.stringify(b)) return blocked('source-changed');
  const draft = createProfileDraft(a.local);
  const state = loadProfileState(draft);
  if (state.status !== 'ready' && state.status !== 'empty') return blocked('profile-recovery');
  if (state.revision !== null && !inspectImportProfile(state.revision)) return blocked('unsupported-profile');
  const sameSettled = a.durable.filter(row => row.state === 'settled' &&
    resultFor(row)?.profileId === state.profile.profileId);
  if (sameSettled.length) {
    const history = await snapshotSettledHistory(sameSettled);
    if (!history || !coversPaidHistory(state.revision,history)) return blocked('settled-proof-missing');
  }
  const map = new Map(a.local.map(({key,raw})=>[key,raw]));
  const durableKeys = new Set<string>();
  for (const row of a.durable) {
    durableKeys.add(row.key);
    const pending = map.get(row.key);
    if (pending !== undefined && pending !== row.raw) return blocked('journal-conflict');
    const qkey = resultQuarantineKey(row.key), quarantine = map.get(qkey);
    if (row.state === 'settled') {
      const result = resultFor(row);
      if (!result) return blocked('settled-proof-missing');
      if (quarantine !== undefined) return blocked('quarantine-conflict');
      if (pending !== undefined && result.profileId !== state.profile.profileId) return blocked('journal-conflict');
      // Same-lineage settled proof above is mandatory before removing redundancy.
      map.delete(row.key);
    } else if (row.state === 'active') {
      if (quarantine !== undefined) return blocked('quarantine-conflict');
      map.set(row.key,row.raw);
    } else {
      const tombstone = JSON.stringify({schemaVersion:1,sourceKey:row.key,raw:row.raw});
      if (quarantine !== undefined && quarantine !== tombstone) return blocked('quarantine-conflict');
      map.set(qkey,tombstone);
      map.delete(row.key);
    }
    map.set(TRANSACTION_EVIDENCE_PREFIX+row.key,JSON.stringify({schemaVersion:1,...row}));
  }
  for (const {key,raw} of a.local) {
    if (!key.startsWith(RESULT_JOURNAL_PREFIX) || durableKeys.has(key)) continue;
    if (map.has(resultQuarantineKey(key))) return blocked('quarantine-conflict');
    // No original baseline is known for a local-only result. Preserve null,
    // never claim the current wallet was its historical staging baseline.
    map.set(TRANSACTION_EVIDENCE_PREFIX+key,JSON.stringify({schemaVersion:1,key,raw,baseProfileRaw:null,state:'active'}));
  }
  if(options){
    const evidence=auxiliaryEvidence(a.auxiliary,options.retainAuxiliaryFromDigest);
    if(!evidence)return blocked('invalid-source');
    map.set(TRANSACTION_LEGACY_AUX_KEY,JSON.stringify(evidence));
  }
  const entries = normalizeRawSnapshot([...map].map(([key,raw])=>({key,raw})));
  if (!entries) return blocked('capacity');
  const plan: LegacyTransactionPlan = Object.freeze({entries,auxiliary:a.auxiliary,
    sourceCounts:Object.freeze({local:a.local.length,durable:a.durable.length}),candidateOnly:true});
  issued.set(plan,canonical);
  return {status:'planned',plan};
}

/** This identity is in-memory only, not owner consent or a deployment token.
 * Caller must provide a fresh third capture from the same controlled source. */
export function matchesLegacyTransactionPlan(plan: LegacyTransactionPlan, current: LegacyTransactionCapture): boolean {
  const expected = issued.get(plan);
  if (expected === undefined) return false;
  const normalized = normalizeLegacyTransactionCapture(current);
  return normalized !== null && JSON.stringify(normalized) === expected;
}
