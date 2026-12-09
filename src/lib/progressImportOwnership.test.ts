import { afterEach, describe, expect, it, vi } from 'vitest';
import { freshGame, type GameState, type Outfit } from './game';
import { emptyZoneLevels, legacyProjection, legacyToZones, MUSCLE_ZONES, type ZoneLevels } from './muscleZones';
import { parseProfile, type Profile } from './progression';
import { previewProgressImportFile, previewProgressImportJson } from './progressImportPreview';

const outfitWarning = 'В копии нет приобретённых комплектов:';
const upgradeWarning = 'В копии ниже игровые улучшения мышц:';
function profile(game: Partial<GameState> = {}): Profile {
  return parseProfile({ profileId: 'bf106-ownership-test', xp: 400, coins: 200,
    workouts: [], creditedWorkoutIds: [], game: { ...freshGame(), created: true, ...game } });
}
function regional(levels: ZoneLevels): Profile {
  return profile({ zoneProgress: { version: 1, levels }, muscles: legacyProjection(levels) });
}
function backup(incoming: Profile): string {
  return JSON.stringify({ exportFormat: 'bodyforge-manual-backup', exportSchemaVersion: 1,
    exportedAt: '2026-12-08T12:00:00.000Z', complete: true, sourcesChangedDuringRead: false,
    storedProfileRaw: JSON.stringify(incoming), storedBackupRaw: null,
    storageReadStatus: 'ready', journalReadStatus: 'ready', quarantineReadStatus: 'ready',
    profileQuarantineReadStatus: 'ready', durableReadStatus: 'ready',
    auxiliaryReadStatus: { avatarLook: 'ready', appearance: 'ready', manualSteps: 'ready', dailyPlan: 'ready' },
    storedAuxiliaryRaw: { avatarLook: null, appearance: null, manualSteps: null, dailyPlan: null },
    pendingResultOriginals: [], quarantinedResults: [], storedProfileQuarantineRaw: [], durableResults: [] });
}
function compare(current: Profile, incoming: Profile) {
  const result = previewProgressImportJson(backup(incoming), current);
  expect(result).toMatchObject({ state: 'preview-ready', identity: 'same', applyAuthorized: false });
  return result;
}
afterEach(() => vi.unstubAllGlobals());

describe('BF-106 exact ownership and game-upgrade comparison', () => {
  const wardrobes: Outfit[][] = [['base'], ['base', 'ember'], ['base', 'steel'], ['base', 'ember', 'steel']];
  it.each(wardrobes.flatMap(owned => wardrobes.map(imported => ({ owned, imported }))))
  ('compares item identities rather than wardrobe counts: $owned -> $imported', ({ owned, imported }) => {
    const result = compare(profile({ ownedOutfits: owned }), profile({ ownedOutfits: imported }));
    const warnings = result.warnings.filter(value => value.startsWith(outfitWarning));
    const missing = owned.filter(id => !imported.includes(id));
    expect(warnings).toHaveLength(missing.length ? 1 : 0);
    if (missing.length) {
      expect(warnings[0].includes('Огненный след')).toBe(missing.includes('ember'));
      expect(warnings[0].includes('Холодная сталь')).toBe(missing.includes('steel'));
    }
  });
  it('does not warn when the same purchases are reordered or a different owned item is equipped', () => {
    const result = compare(profile({ ownedOutfits: ['base', 'ember', 'steel'], outfit: 'ember' }),
      profile({ ownedOutfits: ['base', 'steel', 'ember'], outfit: 'steel' }));
    expect(result.warnings).toEqual([]);
  });
  it.each(MUSCLE_ZONES)('detects an individual $id loss hidden by the coarse projection', ({ id, label }) => {
    const levels = emptyZoneLevels(); levels[id] = 1;
    const current = regional(levels), incoming = regional(emptyZoneLevels());
    expect(current.game.muscles).toEqual(incoming.game.muscles);
    const result = compare(current, incoming);
    expect(result.current).toEqual(result.incoming);
    expect(result.warnings.filter(value => value.startsWith(upgradeWarning))).toEqual([
      `${upgradeWarning} ${label}. При замене эти улучшения уменьшатся.`,
    ]);
  });
  it.each(['arms', 'core', 'legs', 'back'] as const)('warns when legacy %s upgrades are reduced', group => {
    const current = profile({ muscles: { ...freshGame().muscles, [group]: 2 } });
    expect(compare(current, profile()).warnings.some(value => value.startsWith(upgradeWarning))).toBe(true);
  });
  it('detects one lost zone even when another compensates for its points', () => {
    const current = regional({ ...emptyZoneLevels(), biceps: 4 });
    const incoming = regional({ ...emptyZoneLevels(), triceps: 4 });
    expect(current.game.muscles).toEqual(incoming.game.muscles);
    const warning = compare(current, incoming).warnings.find(value => value.startsWith(upgradeWarning));
    expect(warning).toContain('Бицепсы');
    expect(warning).not.toContain('Трицепсы');
  });
  it('does not warn for identical or increased regional upgrades', () => {
    const current = regional({ ...emptyZoneLevels(), biceps: 1 });
    expect(compare(current, current).warnings).toEqual([]);
    expect(compare(current, regional({ ...emptyZoneLevels(), biceps: 2 })).warnings).toEqual([]);
  });
  it('compares legacy and regional formats through the existing canonical projection', () => {
    const legacy = profile({ muscles: { arms: 1, core: 2, legs: 3, back: 4 } });
    const converted = regional(legacyToZones(legacy.game.muscles));
    expect(compare(legacy, converted).warnings).toEqual([]);
    expect(compare(converted, legacy).warnings).toEqual([]);
  });
  it.each(['current', 'incoming'] as const)('does not imply verified upgrades when %s is unreadable', side => {
    const valid = regional({ ...emptyZoneLevels(), biceps: 1 });
    const unreadable = profile({ zoneProgress: null });
    const result = side === 'current' ? compare(unreadable, valid) : compare(valid, unreadable);
    expect(result.warnings.join(' ')).toContain('Игровые улучшения мышц не удалось сравнить');
  });
  it('never reads storage, sends data or modifies either compared profile', () => {
    const forbidden = vi.fn(() => { throw Error('forbidden'); });
    vi.stubGlobal('localStorage', { getItem: forbidden, setItem: forbidden, removeItem: forbidden });
    vi.stubGlobal('indexedDB', { open: forbidden }); vi.stubGlobal('fetch', forbidden);
    const current = profile({ ownedOutfits: ['base', 'ember'] }), incoming = profile({ ownedOutfits: ['base', 'steel'] });
    const before = JSON.stringify([current, incoming]);
    expect(compare(current, incoming).warnings.some(value => value.startsWith(outfitWarning))).toBe(true);
    expect(JSON.stringify([current, incoming])).toBe(before);
    expect(forbidden).not.toHaveBeenCalled();
  });
  it.each([false, true])('captures nested ownership before asynchronous file reading (initial loss: %s)', async loss => {
    const current = regional({ ...emptyZoneLevels(), biceps: loss ? 1 : 0 });
    current.game.ownedOutfits = loss ? ['base', 'ember'] : ['base'];
    const bytes = new TextEncoder().encode(backup(regional(emptyZoneLevels())));
    let release!: (value: ArrayBuffer) => void;
    const pending = previewProgressImportFile({ size: bytes.byteLength,
      arrayBuffer: () => new Promise(resolve => { release = resolve; }) }, current);
    current.game.ownedOutfits.splice(0, current.game.ownedOutfits.length, 'base', ...(loss ? [] : ['ember'] as Outfit[]));
    current.game.zoneProgress!.levels.biceps = loss ? 0 : 1;
    release(bytes.buffer as ArrayBuffer);
    const result = await pending;
    expect(result).toMatchObject({ state: 'preview-ready', applyAuthorized: false });
    expect(result.warnings.some(value => value.startsWith(outfitWarning))).toBe(loss);
    expect(result.warnings.some(value => value.startsWith(upgradeWarning))).toBe(loss);
  });
});
