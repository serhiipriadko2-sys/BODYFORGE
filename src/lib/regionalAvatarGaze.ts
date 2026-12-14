import { sampleAvatarIdle, type AvatarIdlePose } from './avatarIdle';

// A quiet studio character, not a physiological eye-tracking simulation.
// Keep the original +/-6 degree globe envelope; use at most 70% of it.
// Softened 200 ms transitions are intentional at the existing 20 Hz clock.
const cycleSeconds = 12.8;
const transitionSeconds = .2;
const targets = [
  [.9, .5], [2.15, -.34], [3.65, 0],
  [5.2, -.7], [6.1, -.25], [7.45, .38],
  [8.6, 0], [10.1, .64], [11.1, 0],
] as const;

/** Eye-relative fixations; head, blink and breath retain the existing pose.
 * A pure time function: no RNG, catch-up events, extra timers or global state.
 * Ends at the initial neutral gaze, so wrapping and reset are continuous. */
export function sampleRegionalAvatarIdle(seconds: number): AvatarIdlePose {
  const pose = sampleAvatarIdle(seconds);
  if (!Number.isFinite(seconds) || seconds <= 0) return pose;
  const time = seconds % cycleSeconds;
  let previous: number = 0;
  for (const [start, target] of targets) {
    if (time < start) break;
    const t = Math.min(1, (time - start) / transitionSeconds);
    if (t < 1) {
      const smooth = t * t * (3 - 2 * t);
      return { ...pose, gaze: previous + (target - previous) * smooth };
    }
    previous = target;
  }
  return { ...pose, gaze: previous };
}
