import { describe, expect, it } from 'vitest';
import { sampleAvatarIdle } from './avatarIdle';
import { sampleRegionalAvatarIdle } from './regionalAvatarGaze';
import { eyeAngles } from './regionalFoundationEyes';

describe('V39 idle ocular fixation', () => {
  const gaze=(t:number)=>sampleRegionalAvatarIdle(t).gaze;
  it('holds a relaxed neutral gaze, then settles on a stable target', () => {
    expect([0,.1,.4,.89].map(gaze)).toEqual([0,0,0,0]);
    expect([1.11,1.3,1.7,2.1].map(gaze)).toEqual([.5,.5,.5,.5]);
  });
  it('moves smoothly and monotonically between consecutive targets', () => {
    expect(gaze(.9)).toBe(0);
    expect(gaze(1)).toBeCloseTo(.25,10);
    expect(gaze(1.1)).toBeCloseTo(.5,10);
    let prior=gaze(2.15);
    for(let i=1;i<=20;i++){
      const now=gaze(2.15+i*.01);
      expect(now).toBeLessThanOrEqual(prior+1e-10);
      prior=now;
    }
    expect(prior).toBeCloseTo(-.34,10);
  });
  it('returns to neutral without a discontinuity at the cycle seam', () => {
    expect([11.4,12.7999,12.8,12.81,25.6].map(gaze)).toEqual([0,0,0,0,0]);
    expect(gaze(1.2+12.8)).toBeCloseTo(gaze(1.2),10);
  });
  it('preserves all existing breathing, head, blink and lean samples', () => {
    for(let t=0;t<40;t+=.037){
      const {gaze:unused,...original}=sampleAvatarIdle(t);
      const {gaze:next,...regional}=sampleRegionalAvatarIdle(t);
      expect(regional).toEqual(original);
      expect(Math.abs(next)).toBeLessThanOrEqual(.7+1e-9);
      const left=eyeAngles('L',next),right=eyeAngles('R',next);
      expect(right[1]-left[1]).toBeCloseTo(2,10);
    }
  });
  it('is deterministic for seek/reset and invalid time', () => {
    for(const t of [NaN,Infinity,-Infinity,-1,0])expect(sampleRegionalAvatarIdle(t)).toEqual(sampleAvatarIdle(0));
    const a=sampleRegionalAvatarIdle(5.5);
    sampleRegionalAvatarIdle(9);
    expect(sampleRegionalAvatarIdle(5.5)).toEqual(a);
  });
});
