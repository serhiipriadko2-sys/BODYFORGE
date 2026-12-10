import type { BodyBuild } from './game';
import { ZONE_IDS, ZONE_POINT_MAX, type ZoneLevels } from './muscleZones';
import { zoneWeights, type ZoneWeights } from './zoneMorphRuntime';

export type GrowthReviewProfile = 'baseline' | 'early' | 'arms-early' | 'arms-relief-half' | 'arms-volume-only';

export const ARM_GROWTH_ZONES = ['biceps', 'triceps', 'forearms'] as const;

/**
 * Local artistic comparison only. Reallocate the same bounded morph range:
 * stronger early response, smaller late steps, identical endpoints.
 * This is not a physiological model and must not change paid game levels.
 */
export function growthReviewWeights(build: BodyBuild, levels: ZoneLevels, relief: boolean,
    profile: GrowthReviewProfile): ZoneWeights {
  const weights = zoneWeights(build, levels, relief);
  if (profile === 'baseline') return weights;
  if (profile === 'arms-relief-half' || profile === 'arms-volume-only') {
    // Diagnostic ablation: keep the original volume weights, isolate relief.
    const factor = profile === 'arms-volume-only' ? 0 : .5;
    for (const id of ARM_GROWTH_ZONES) {
      const key = id.toUpperCase() + '_RELIEF';
      weights[key] *= factor;
    }
    return weights;
  }

  if (profile === 'arms-early') {
    // Reparameterize the original arm growth path, not its final anatomy.
    // Keep relief on the authored curve and every non-arm channel untouched.
    for (const id of ARM_GROWTH_ZONES) {
      const t = levels[id] / ZONE_POINT_MAX;
      const u = t + .85 * t * (1 - t);
      weights[id.toUpperCase() + '_VOLUME'] = u;
      weights[id.toUpperCase() + '_RELIEF'] = relief ? .35 * u + .65 * u * u : 0;
    }
    return weights;
  }
  if (profile !== 'early') throw Error('Invalid growth review profile');
  for (const id of ZONE_IDS) {
    const t = levels[id] / ZONE_POINT_MAX;
    const u = t + .6 * t * (1 - t);
    weights[id.toUpperCase() + '_VOLUME'] = u;
    weights[id.toUpperCase() + '_RELIEF'] = relief ? u : 0;
  }
  return weights;
}
