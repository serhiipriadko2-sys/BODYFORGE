import type { BodyBuild } from './game';
import { ZONE_IDS, ZONE_POINT_MAX, type ZoneLevels } from './muscleZones';
import { zoneWeights, type ZoneWeights } from './zoneMorphRuntime';

export type GrowthReviewProfile = 'baseline' | 'early';

/**
 * Local artistic comparison only. Reallocate the same bounded morph range:
 * stronger early response, smaller late steps, identical endpoints.
 * This is not a physiological model and must not change paid game levels.
 */
export function growthReviewWeights(build: BodyBuild, levels: ZoneLevels, relief: boolean,
    profile: GrowthReviewProfile): ZoneWeights {
  const weights = zoneWeights(build, levels, relief);
  if (profile === 'baseline') return weights;
  if (profile !== 'early') throw Error('Invalid growth review profile');
  for (const id of ZONE_IDS) {
    const t = levels[id] / ZONE_POINT_MAX;
    const u = t + .6 * t * (1 - t);
    weights[id.toUpperCase() + '_VOLUME'] = u;
    weights[id.toUpperCase() + '_RELIEF'] = relief ? u : 0;
  }
  return weights;
}
