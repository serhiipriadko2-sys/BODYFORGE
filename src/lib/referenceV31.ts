import type { GameState } from './game';
import { normalizeZoneProgress, zonesReviewEnabled, emptyZoneLevels, ZONE_IDS, ZONE_POINT_MAX, TOTAL_ZONE_POINTS, type ZoneLevels } from './muscleZones';

// Vite enables this only in the checkout containing the pinned master export.
// Explicit historical foundation reviews must keep their own model and economy.
export function usesV31(): boolean {
  if (!import.meta.env.DEV || !import.meta.env.BF_LOCAL_V31 || typeof window === 'undefined') return false;
  return ['localhost', '127.0.0.1'].includes(window.location.hostname) &&
    !new URLSearchParams(window.location.search).has('avatarFoundation') && import.meta.env.MODE !== 'regional';
}

/** Explicit loopback-only authoring view. Its sliders cannot authorize a purchase. */
export function v31PreviewEnabled(): boolean {
  return usesV31() && new URLSearchParams(window.location.search).get('v31Preview') === '1';
}

export function zonePurchasesEnabled(game: Pick<GameState, 'zoneProgress'>): boolean {
  // A legacy profile gets a regional record only after the first successful debit.
  return zonesReviewEnabled() || (usesV31() && !v31PreviewEnabled() &&
    (game.zoneProgress === undefined || normalizeZoneProgress(game.zoneProgress) !== null));
}

// A representative balanced distribution, never a game save. Each consecutive
// point increases one zone. At multiples of 15 all zones have the same level.
export function previewLevels(total: number): ZoneLevels {
  if (!Number.isInteger(total) || total < 0 || total > TOTAL_ZONE_POINTS) throw Error('Invalid preview');
  const levels = emptyZoneLevels();
  const base = Math.floor(total / ZONE_IDS.length);
  ZONE_IDS.forEach((id, i) => { levels[id] = base + Number(i < total % ZONE_IDS.length); });
  return levels;
}

export function referenceWeights(level: number) {
  if (!Number.isInteger(level) || level < 0 || level > ZONE_POINT_MAX) throw Error('Invalid V31 level');
  const volume = level / ZONE_POINT_MAX;
  return { volume, relief: .35 * volume + .65 * volume * volume };
}
