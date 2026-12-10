import type { MuscleZone } from '../src/lib/muscleZones';

// V39's pinned V6 rest coordinates (metres). Centres are derived from the
// dominant V28 volume field support, not from the current paid morphology.
// Bilateral limbs use one side; the camera stays identical for A and B.
export const DETAIL_FRAMES = {
  shoulders: [.25, 1.30, 2.2],
  biceps: [.28, 1.18, 1.9],
  triceps: [.28, 1.19, 1.9],
  forearms: [.32, 1.03, 1.9],
  chest: [0, 1.24, 2.5],
  abs: [0, 1.064, 1.9],
  obliques: [.13, 1.06, 1.9],
  quads: [.13, .669, 2.2],
  hamstrings: [.13, .672, 2.2],
  glutes: [0, .824, 2.5],
  calves: [.18, .317, 2.0],
  traps: [0, 1.346, 2.4],
  lats: [.14, 1.144, 2.2],
  midback: [0, 1.283, 2.4],
  lowerback: [0, 1.057, 1.9],
} as const satisfies Record<MuscleZone, readonly [number, number, number]>;
