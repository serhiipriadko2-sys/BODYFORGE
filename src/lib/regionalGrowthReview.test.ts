import { describe, expect, it } from 'vitest';
import { emptyZoneLevels, ZONE_IDS } from './muscleZones';
import { growthReviewWeights } from './regionalGrowthReview';
import { zoneWeights } from './zoneMorphRuntime';

describe('local-only regional growth comparison', () => {
  it('retains the exact baseline and identical endpoints for all builds and zones', () => {
    for (const build of ['lean', 'solid', 'full'] as const) {
      for (const id of ZONE_IDS) {
        for (const point of [0, 1, 6, 12]) {
          const levels = { ...emptyZoneLevels(), [id]: point };
          expect(growthReviewWeights(build, levels, true, 'baseline')).toEqual(zoneWeights(build, levels));
          if (point === 0 || point === 12)
            expect(growthReviewWeights(build, levels, true, 'early')).toEqual(zoneWeights(build, levels));
        }
      }
    }
  });
  it('has strictly positive bounded steps, independent channels and stronger early response', () => {
    for (const build of ['lean', 'solid', 'full'] as const) {
      for (const id of ZONE_IDS) {
        const zero = growthReviewWeights(build, emptyZoneLevels(), true, 'early');
        const volume = id.toUpperCase() + '_VOLUME', relief = id.toUpperCase() + '_RELIEF';
        let last = zero;
        for (let point = 1; point <= 12; point++) {
          const levels = { ...emptyZoneLevels(), [id]: point };
          const next = growthReviewWeights(build, levels, true, 'early');
          const baseline = zoneWeights(build, levels);
          expect(Object.keys(next).filter(key => next[key] !== zero[key])).toEqual([volume, relief]);
          for (const key of [volume, relief]) {
            expect(next[key]).toBeGreaterThan(last[key]);
            expect(next[key]).toBeLessThanOrEqual(1);
            if (point < 12) expect(next[key]).toBeGreaterThan(baseline[key]);
          }
          expect(growthReviewWeights(build, levels, false, 'early')[relief]).toBe(0);
          expect(levels[id]).toBe(point);
          last = next;
        }
      }
    }
  });
  it('keeps the original strict validation and rejects an unknown review profile', () => {
    expect(() => growthReviewWeights('solid', { ...emptyZoneLevels(), biceps: 13 }, true, 'early')).toThrow();
    expect(() => growthReviewWeights('solid', emptyZoneLevels(), true, 'unknown' as never)).toThrow();
  });
});
