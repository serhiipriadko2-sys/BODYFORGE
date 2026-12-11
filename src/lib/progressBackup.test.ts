import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseProfile, PROFILE_BACKUP_KEY, PROFILE_REPLACEMENT_MARKER_KEY, STORAGE_KEY } from './progression';
import { PROFILE_EPOCH_KEY } from './profileEpoch';
import { AVATAR_LOOK_KEY } from './avatarLook';
import { APPEARANCE_KEY } from './appearance';
import { MANUAL_STEPS_KEY } from './stepsLog';
import { DAILY_PLAN_KEY } from './dailyPlan';
import { readDurableJournal } from './durableJournal';
import { classifyBackupBytes, prepareProgressBackup, requestProgressBackupDownload } from './progressBackup';
import { inspectProgressBackupJson, MAX_PROGRESS_BACKUP_BYTES } from './progressBackupInspector';

vi.mock('./durableJournal', () => ({ readDurableJournal: vi.fn() }));

const original = {
  profile: '{"xp":200,"coins":51,"workouts":[]}',
  avatar: '{"version":2,"unknown":"raw future data"}',
  appearance: '{damaged appearance',
  steps: '{"version":1,"day":"2026-10-27","count":2000,"source":"manual"}',
  plan: '{"version":3,"future":true}',
};
let values: Map<string, string>;
let setItem: ReturnType<typeof vi.fn>;
let removeItem: ReturnType<typeof vi.fn>;

beforeEach(() => {
  values = new Map([
    [STORAGE_KEY, original.profile],
    [PROFILE_BACKUP_KEY, original.profile],
    [AVATAR_LOOK_KEY, original.avatar],
    [APPEARANCE_KEY, original.appearance],
    [MANUAL_STEPS_KEY, original.steps],
    [DAILY_PLAN_KEY, original.plan],
  ]);
  setItem = vi.fn();
  removeItem = vi.fn();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => values.get(key) ?? null,
    setItem, removeItem,
    key: (i: number) => [...values.keys()][i] ?? null,
    get length() { return values.size; },
  });
  vi.mocked(readDurableJournal).mockResolvedValue({ status: 'ready', entries: [] });
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.clearAllMocks(); });

describe('manual BODYFORGE backup without changing game state', () => {
  it('prepares a complete raw snapshot with profile, appearance, look, steps and plan', async () => {
    const corrupted = '{broken recovered original\\n';
    values.set(`${STORAGE_KEY}:quarantine:0`, corrupted);
    const before = [...values];
    const now = new Date('2026-10-27T18:30:00.000Z');
    const prepared = await prepareProgressBackup(parseProfile(null), null, now);
    const payload = JSON.parse(prepared.json);
    expect(prepared.complete).toBe(true);
    expect(prepared.filename).toBe('bodyforge-backup-2026-10-27T18-30-00-000Z.json');
    expect(payload).toMatchObject({
      exportFormat: 'bodyforge-manual-backup', exportSchemaVersion: 1,
      exportedAt: now.toISOString(), durableReadStatus: 'ready',
      storedProfileRaw: original.profile,
      profileQuarantineReadStatus: 'ready',
      storedProfileQuarantineRaw: [{ key: `${STORAGE_KEY}:quarantine:0`, raw: corrupted }],
      storedAuxiliaryRaw: {
        avatarLook: original.avatar, appearance: original.appearance,
        manualSteps: original.steps, dailyPlan: original.plan,
      },
    });
    expect([...values]).toEqual(before);
    expect(setItem).not.toHaveBeenCalled();
    expect(removeItem).not.toHaveBeenCalled();
  });

  it('counts exact UTF-8 bytes, compacts only the envelope and keeps opaque Unicode originals', async () => {
    const raw = '{"name":"Боец 😀", "future":true}';
    values.set(AVATAR_LOOK_KEY, raw);
    const prepared = await prepareProgressBackup(parseProfile(null), null);
    expect(prepared.byteLength).toBe(new TextEncoder().encode(prepared.json).length);
    expect(prepared.capacity).toBe('within-limit');
    expect(prepared.json).not.toContain('\\n  ');
    expect(JSON.parse(prepared.json).storedAuxiliaryRaw.avatarLook).toBe(raw);
    expect(inspectProgressBackupJson(prepared.json).state).toBe('readable');
  });

  it.each([
    ['{broken profile', 'damaged'],
    ['{"xp":200,"coins":51,"workouts":[],"creditedWorkoutIds":null}', 'ambiguous-rewards'],
  ] as const)('does not certify damaged source evidence (%s)', async (raw, integrity) => {
    values.set(STORAGE_KEY, raw);
    const before = [...values];
    const prepared = await prepareProgressBackup(parseProfile(null), null);
    const payload = JSON.parse(prepared.json);
    expect(prepared.complete).toBe(false);
    expect(prepared.profileIntegrity).toBe(integrity);
    expect(payload.complete).toBe(false);
    expect(payload.storedProfileRaw).toBe(raw);
    expect(inspectProgressBackupJson(prepared.json).state).toBe('incomplete');
    expect([...values]).toEqual(before);
    expect(setItem).not.toHaveBeenCalled();
    expect(removeItem).not.toHaveBeenCalled();
  });

  it.each(['damaged-profile', 'unavailable-journal', 'concurrent-change', 'recovery-evidence'] as const)(
    'gives incomplete downloads an evidence filename even within the size limit (%s)', async reason => {
      const now = new Date('2026-12-09T12:00:00.000Z');
      if (reason === 'damaged-profile') values.set(STORAGE_KEY, '{damaged');
      const raw = values.get(STORAGE_KEY);
      if (reason === 'unavailable-journal') {
        vi.mocked(readDurableJournal).mockResolvedValue({ status: 'unavailable', entries: [] });
      } else if (reason === 'concurrent-change') {
        vi.mocked(readDurableJournal).mockImplementation(async () => {
          values.set(STORAGE_KEY, '{"xp":300,"coins":51,"workouts":[]}');
          return { status: 'ready', entries: [] };
        });
      }
      const prepared = await prepareProgressBackup(parseProfile(null), null, now,
        reason === 'recovery-evidence' ? 'recovery-evidence' : 'backup');
      expect(prepared.complete).toBe(false);
      expect(prepared.capacity).toBe('within-limit');
      expect(prepared.filename).toBe('bodyforge-backup-evidence-2026-12-09T12-00-00-000Z.json');
      expect(JSON.parse(prepared.json).storedProfileRaw).toBe(raw);
      expect(setItem).not.toHaveBeenCalled();
      expect(removeItem).not.toHaveBeenCalled();
    },
  );

  it('classifies the soft warning and hard file limit independently of source completeness', () => {
    const limit = MAX_PROGRESS_BACKUP_BYTES;
    expect(classifyBackupBytes(limit * 0.75 - 1)).toBe('within-limit');
    expect(classifyBackupBytes(limit * 0.75)).toBe('near-limit');
    expect(classifyBackupBytes(limit)).toBe('near-limit');
    expect(classifyBackupBytes(limit + 1)).toBe('oversize');
  });

  it('keeps oversized raw evidence downloadable without suggesting the built-in reader can inspect it', async () => {
    const raw = 'я'.repeat(MAX_PROGRESS_BACKUP_BYTES / 2);
    vi.mocked(readDurableJournal).mockResolvedValue({ status: 'ready', entries: [
      { key: STORAGE_KEY + ':result:large', raw: '{}', baseProfileRaw: raw, state: 'settled' },
    ] });
    const prepared = await prepareProgressBackup(parseProfile(null), null);
    expect(prepared.complete).toBe(true);
    expect(prepared.capacity).toBe('oversize');
    expect(prepared.byteLength).toBeGreaterThan(MAX_PROGRESS_BACKUP_BYTES);
    expect(prepared.filename).toContain('bodyforge-backup-evidence-');
    expect(JSON.parse(prepared.json).durableResults[0].baseProfileRaw === raw).toBe(true);
    expect(inspectProgressBackupJson(prepared.json).state).toBe('invalid');
    expect(setItem).not.toHaveBeenCalled();
    expect(removeItem).not.toHaveBeenCalled();
  });

  it.each(['already-staged', 'staged-during-read', 'resolved-during-read'] as const)(
    'labels backup evidence incomplete while replacement is %s', async timing => {
      if (timing !== 'staged-during-read') values.set(PROFILE_REPLACEMENT_MARKER_KEY, 'staged');
      vi.mocked(readDurableJournal).mockImplementation(async () => {
        if (timing === 'staged-during-read') values.set(PROFILE_REPLACEMENT_MARKER_KEY, 'staged');
        if (timing === 'resolved-during-read') values.delete(PROFILE_REPLACEMENT_MARKER_KEY);
        return { status: 'ready', entries: [] };
      });
      const prepared = await prepareProgressBackup(parseProfile(null), null);
      expect(prepared.complete).toBe(false);
      expect(prepared.sourcesChangedDuringRead).toBe(timing !== 'already-staged');
      expect(JSON.parse(prepared.json).storedProfileRaw).toBe(original.profile);
      expect(inspectProgressBackupJson(prepared.json).state).toBe('incomplete');
      expect(setItem).not.toHaveBeenCalled();
      expect(removeItem).not.toHaveBeenCalled();
    },
  );

  it('treats an epoch-only change as a new source revision', async () => {
    vi.mocked(readDurableJournal).mockImplementation(async () => {
      values.set(PROFILE_EPOCH_KEY, '00000000-0000-4000-8000-000000000001');
      return { status: 'ready', entries: [] };
    });
    const prepared = await prepareProgressBackup(parseProfile(null), null);
    expect(prepared.complete).toBe(false);
    expect(prepared.sourcesChangedDuringRead).toBe(true);
    expect(JSON.parse(prepared.json).storedProfileRaw).toBe(original.profile);
    expect(setItem).not.toHaveBeenCalled();
  });

  it('keeps readable originals when lineage metadata is malformed or blocked', async () => {
    values.set(PROFILE_EPOCH_KEY, '{damaged');
    expect((await prepareProgressBackup(parseProfile(null), null)).complete).toBe(false);
    const readable = localStorage;
    vi.stubGlobal('localStorage', {
      ...readable,
      getItem(key: string) {
        if (key === PROFILE_REPLACEMENT_MARKER_KEY) throw new DOMException('blocked', 'SecurityError');
        return readable.getItem(key);
      },
    });
    const prepared = await prepareProgressBackup(parseProfile(null), null);
    expect(prepared.complete).toBe(false);
    expect(JSON.parse(prepared.json).storedProfileRaw).toBe(original.profile);
  });

  it('detects a cross-tab mutation while an asynchronous IndexedDB read is in progress', async () => {
    const before = values.get(STORAGE_KEY);
    vi.mocked(readDurableJournal).mockImplementation(async () => {
      values.set(STORAGE_KEY, '{"xp":300,"coins":51,"workouts":[]}');
      return { status: 'ready', entries: [] };
    });
    const prepared = await prepareProgressBackup(parseProfile(null), null);
    const payload = JSON.parse(prepared.json);
    expect(payload.sourcesChangedDuringRead).toBe(true);
    expect(payload.complete).toBe(false);
    expect(prepared.complete).toBe(false);
    expect(payload.storedProfileRaw).toBe(before);
    expect(values.get(STORAGE_KEY)).not.toBe(before);
    expect(setItem).not.toHaveBeenCalled();
    expect(removeItem).not.toHaveBeenCalled();
  });

  it('marks a concurrent appearance change without losing the original opaque bytes', async () => {
    vi.mocked(readDurableJournal).mockImplementation(async () => {
      values.set(AVATAR_LOOK_KEY, '{ "version": 3, "anotherTab": true }');
      return { status: 'ready', entries: [] };
    });
    const prepared = await prepareProgressBackup(parseProfile(null), null);
    const payload = JSON.parse(prepared.json);
    expect(prepared.complete).toBe(false);
    expect(payload.sourcesChangedDuringRead).toBe(true);
    expect(payload.storedAuxiliaryRaw.avatarLook).toBe(original.avatar);
    expect(setItem).not.toHaveBeenCalled();
  });

  it('marks blocked IndexedDB or settings as incomplete, never invents missing data', async () => {
    vi.mocked(readDurableJournal).mockResolvedValue({ status: 'unavailable', entries: [] });
    const originalStore = globalThis.localStorage;
    vi.stubGlobal('localStorage', {
      ...originalStore,
      getItem: (key: string) => {
        if (key === AVATAR_LOOK_KEY) throw new DOMException('blocked', 'SecurityError');
        return values.get(key) ?? null;
      },
      key: (i: number) => [...values.keys()][i] ?? null,
      get length() { return values.size; },
    });
    const prepared = await prepareProgressBackup(parseProfile(null), null);
    const payload = JSON.parse(prepared.json);
    expect(prepared.complete).toBe(false);
    expect(payload.complete).toBe(false);
    expect(payload.durableReadStatus).toBe('unavailable');
    expect(payload.storedAuxiliaryRaw.avatarLook).toBeNull();
    expect(payload.auxiliaryReadStatus.avatarLook).toBe('unavailable');
    expect(payload.storedAuxiliaryRaw.manualSteps).toBe(original.steps);
    expect(setItem).not.toHaveBeenCalled();
  });

  it('does not label a RAM-only profile as a complete durable backup', async () => {
    values.delete(STORAGE_KEY);
    const prepared = await prepareProgressBackup(parseProfile(null), null);
    const payload = JSON.parse(prepared.json);
    expect(prepared.complete).toBe(false);
    expect(payload.complete).toBe(false);
    expect(payload.storedProfileRaw).toBeNull();
    expect(setItem).not.toHaveBeenCalled();
  });

  it('requests a local JSON download directly from a click, without sending data', async () => {
    const link = { href: '', download: '', style: { display: '' }, click: vi.fn(), remove: vi.fn() };
    const appendChild = vi.fn();
    const createObjectURL = vi.fn((_blob: Blob) => 'blob:bodyforge-local');
    const revokeObjectURL = vi.fn();
    const setTimeout = vi.fn();
    vi.stubGlobal('document', { createElement: vi.fn(() => link), body: { appendChild } });
    vi.stubGlobal('URL', { createObjectURL, revokeObjectURL });
    vi.stubGlobal('window', { setTimeout });
    const prepared = { json: '{"xp":7}', filename: 'bodyforge-backup-test.json', complete: true };
    requestProgressBackupDownload(prepared);
    expect(link.download).toBe(prepared.filename);
    expect(link.href).toBe('blob:bodyforge-local');
    expect(link.click).toHaveBeenCalledOnce();
    expect(link.remove).toHaveBeenCalledOnce();
    expect(appendChild).toHaveBeenCalledWith(link);
    expect(setTimeout).toHaveBeenCalledWith(expect.any(Function), 60000);
    expect(revokeObjectURL).not.toHaveBeenCalled();
    expect(await (createObjectURL.mock.calls[0][0] as Blob).text()).toBe(prepared.json);
    expect(setItem).not.toHaveBeenCalled();
    expect(removeItem).not.toHaveBeenCalled();
  });

  it('revokes a failed download attempt rather than leaking a blob URL', () => {
    const link = { href: '', download: '', style: { display: '' }, click: vi.fn(() => { throw Error('blocked'); }), remove: vi.fn() };
    const revokeObjectURL = vi.fn();
    vi.stubGlobal('document', { createElement: () => link, body: { appendChild: vi.fn() } });
    vi.stubGlobal('URL', { createObjectURL: () => 'blob:blocked', revokeObjectURL });
    vi.stubGlobal('window', { setTimeout: vi.fn() });
    expect(() => requestProgressBackupDownload({
      json: '{"xp":7}', filename: 'bodyforge-backup.json', complete: false,
    })).toThrow('blocked');
    expect(link.remove).toHaveBeenCalledOnce();
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:blocked');
    expect(setItem).not.toHaveBeenCalled();
  });
});
