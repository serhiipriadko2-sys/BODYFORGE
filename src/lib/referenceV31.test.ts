import { describe, expect, it } from 'vitest';
import { previewLevels, referenceWeights } from './referenceV31';
import { zoneLevelsForGame, ZONE_IDS, zoneTotal } from './muscleZones';

describe('V31 in-game preview', () => {
  it('covers every total with exactly one additional point per step', () => {
    let last = previewLevels(0);
    for (let total = 0; total <= 180; total++) {
      const current = previewLevels(total);
      expect(zoneTotal(current)).toBe(total);
      const diffs = ZONE_IDS.map(id => current[id] - last[id]);
      expect(diffs.filter(Boolean)).toEqual(total ? [1] : []);
      if (!(total % 15)) expect(ZONE_IDS.every(id => current[id] === total / 15)).toBe(true);
      last = current;
    }
  });
  it('keeps the original channels independent through all 13 states of each zone', () => {
    for (const zone of ZONE_IDS) for (let level = 0; level <= 12; level++) {
      const saved = { muscles: { arms: 0, core: 0, legs: 0, back: 0 }, zoneProgress: { version: 1 as const, levels: { ...previewLevels(0), [zone]: level } } };
      const view = zoneLevelsForGame(saved)!;
      expect(zoneTotal(view)).toBe(level);
      const t = level / 12;
      expect(referenceWeights(view[zone]).volume).toBe(t);
      expect(referenceWeights(view[zone]).relief).toBeCloseTo(t * (.35 + .65 * t), 12);
      view[zone] = 12 - level;
      expect(saved.zoneProgress.levels[zone]).toBe(level);
    }
  });
  it('maps all legacy combinations without changing the saved values', () => {
    for (let i = 0; i < 1296; i++) {
      const muscles = Object.freeze({ arms:i%6, core:Math.floor(i/6)%6, legs:Math.floor(i/36)%6, back:Math.floor(i/216) });
      const view = zoneLevelsForGame({ muscles })!;
      expect([view.biceps,view.abs,view.quads,view.traps]).toEqual(Object.values(muscles).map(n => Math.round(n*12/5)));
    }
  });
  it('rejects invalid levels', () => {
    for (const n of [-1, 0.1, NaN, Infinity, 181]) expect(() => previewLevels(n)).toThrow();
    for (const n of [-1, 0.1, NaN, Infinity, 13]) expect(() => referenceWeights(n)).toThrow();
  });
});
