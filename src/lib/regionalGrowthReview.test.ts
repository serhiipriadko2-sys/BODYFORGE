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

  it('keeps the original arm endpoints and unrelated channels at every level', () => {
    const arms = ['biceps', 'triceps', 'forearms'];
    for (const build of ['lean','solid','full'] as const) {
      for (const id of ZONE_IDS) {
        let last = 0;
        for (let point=0;point<=12;point++) {
          const levels={...emptyZoneLevels(),[id]:point};
          const before=zoneWeights(build,levels);
          const after=growthReviewWeights(build,levels,true,'arms-early');
          const volume=id.toUpperCase()+'_VOLUME';
          const relief=id.toUpperCase()+'_RELIEF';
          const changed=Object.keys(after).filter(k=>after[k]!==before[k]);
          if (!arms.includes(id)||point===0||point===12) expect(after).toEqual(before);
          else {
            expect(changed).toEqual([volume,relief]);
            expect(after[volume]).toBeGreaterThan(before[volume]);
            expect(after[relief]).toBeCloseTo(.35*after[volume]+.65*after[volume]**2,12);
          }
          if(point>0)expect(after[volume]).toBeGreaterThan(last);
          expect(after[volume]).toBeLessThanOrEqual(1);
          expect(growthReviewWeights(build,levels,false,'arms-early')[relief]).toBe(0);
          last=after[volume];
        }
      }
      const levels=Object.fromEntries(ZONE_IDS.map(z=>[z,7])) as ReturnType<typeof emptyZoneLevels>;
      const a=zoneWeights(build,levels),b=growthReviewWeights(build,levels,true,'arms-early');
      expect(Object.keys(a).filter(k=>a[k]!==b[k]).sort()).toEqual(arms.flatMap(z=>[z.toUpperCase()+'_VOLUME',z.toUpperCase()+'_RELIEF']).sort());
    }
  });

  it('isolates only arm relief for the local max-level diagnostic', () => {
    for (const build of ['lean','solid','full'] as const) {
      for (const level of [0,1,6,12]) {
        const levels = Object.fromEntries(ZONE_IDS.map(z => [z,level])) as ReturnType<typeof emptyZoneLevels>;
        const original = zoneWeights(build, levels);
        for (const [profile,factor] of [['arms-relief-half',.5],['arms-volume-only',0]] as const) {
          const candidate = growthReviewWeights(build,levels,true,profile);
          for (const key of Object.keys(original)) {
            const armRelief = /^(BICEPS|TRICEPS|FOREARMS)_RELIEF$/.test(key);
            expect(candidate[key]).toBe(armRelief ? original[key]*factor : original[key]);
          }
          expect(growthReviewWeights(build,levels,false,profile)).toEqual(zoneWeights(build,levels,false));
        }
      }
    }
  });

});
