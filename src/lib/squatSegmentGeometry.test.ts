import { describe, expect, it } from 'vitest';
import { getKneeAngle, StableKneeTracker, type KneeSide, type PosePoint } from './squatCounter';

const RATIOS = [.5, 9 / 16, 1, 4 / 3, 16 / 9, 2];
const ROTATIONS = [0, 30, 60, 90, 120, 150];
const JOINT_ANGLES = [60, 95, 120, 174];
const INDEXES = { left: [23, 25, 27], right: [24, 26, 28] } as const;

/** Fixed image-height units, projected into MediaPipe's separate x/y units. */
function leg(
  ratio: number, upper: number, lower: number, side: KneeSide = 'left',
  jointAngle = 90, rotation = 0, mirror = 1,
): PosePoint[] {
  const points: PosePoint[] = Array.from({ length: 33 }, () => ({ x: .5, y: .5, visibility: 0 }));
  const point = (length: number, degrees: number): PosePoint => {
    const radians = degrees * Math.PI / 180;
    return {
      x: .5 + mirror * length * Math.cos(radians) / ratio,
      y: .5 + length * Math.sin(radians), visibility: .98, presence: .98,
    };
  };
  const [hip, knee, ankle] = INDEXES[side];
  points[hip] = point(upper, rotation);
  points[knee] = point(0, 0);
  points[ankle] = point(lower, rotation + jointAngle);
  return points;
}

it('rejects a subthreshold segment even when portrait normalization stretches x', () => {
  const points = leg(9 / 16, .018, .07);
  expect(getKneeAngle(points, 9 / 16)).toBeNull();
  expect(new StableKneeTracker().update(points, 9 / 16)).toEqual({ angle: null, side: null });
});

it('retains an adequate segment even when landscape normalization compresses x', () => {
  const points = leg(16 / 9, .03, .07);
  expect(getKneeAngle(points, 16 / 9)).toBeCloseTo(90, 8);
  expect(new StableKneeTracker().update(points, 16 / 9).side).toBe('left');
});

describe.each(['left', 'right'] as const)('equal-image segment eligibility: %s leg', side => {
  it.each(RATIOS)('preserves valid geometry at aspect ratio %s', ratio => {
    for (const [upper, lower] of [[.023, .07], [.07, .023]]) {
      for (const rotation of ROTATIONS) {
        for (const jointAngle of JOINT_ANGLES) {
          for (const mirror of [-1, 1]) {
            const points = leg(ratio, upper, lower, side, jointAngle, rotation, mirror);
            expect(getKneeAngle(points, ratio)).toBeCloseTo(jointAngle, 8);
            const measured = new StableKneeTracker().update(points, ratio);
            expect(measured.side).toBe(side);
            expect(measured.angle).toBeCloseTo(jointAngle, 8);
          }
        }
      }
    }
  });

  it.each(RATIOS)('rejects either undersized segment at aspect ratio %s', ratio => {
    for (const [upper, lower] of [[.021, .07], [.07, .021], [0, .07], [.07, 0]]) {
      for (const rotation of ROTATIONS) {
        for (const jointAngle of JOINT_ANGLES) {
          for (const mirror of [-1, 1]) {
            const points = leg(ratio, upper, lower, side, jointAngle, rotation, mirror);
            expect(getKneeAngle(points, ratio)).toBeNull();
            expect(new StableKneeTracker().update(points, ratio)).toEqual({ angle: null, side: null });
          }
        }
      }
    }
  });
});

it('keeps the existing cutoff on both sides of 0.022 image-height units', () => {
  for (const ratio of RATIOS) {
    for (const rotation of ROTATIONS) {
      expect(getKneeAngle(leg(ratio, .021999, .07, 'left', 90, rotation), ratio)).toBeNull();
      expect(getKneeAngle(leg(ratio, .022001, .07, 'left', 90, rotation), ratio)).toBeCloseTo(90, 8);
    }
  }
});

it('does not lock onto or retain an undersized high-confidence leg', () => {
  const ratio = 9 / 16;
  const combine = (upper: number) => {
    const points = leg(ratio, upper, .07);
    const right = leg(ratio, .07, .07, 'right', 120);
    for (const index of INDEXES.left) points[index].visibility = .99;
    for (const index of INDEXES.right) points[index] = { ...right[index], visibility: .90 };
    return points;
  };
  const tracker = new StableKneeTracker();
  expect(tracker.update(combine(.07), ratio).side).toBe('left');
  const recovered = tracker.update(combine(.018), ratio);
  expect(recovered.side).toBe('right');
  expect(recovered.angle).toBeCloseTo(120, 8);
  expect(new StableKneeTracker().update(combine(.018), ratio).side).toBe('right');
});
