import type { OfflineObservation } from './offlineClient';

export const OFFLINE_OBSERVATION_TTL_MS = 60_000;

export type OfflinePanelObservation = OfflineObservation & { stale?: true };

const stale = (): OfflinePanelObservation => ({ phase: 'unobserved', stale: true });

/** A release acknowledgement is historical, not evidence that a new tab is offline-ready. */
export function invalidateOfflineObservation(previous: OfflinePanelObservation): OfflinePanelObservation {
  return previous.phase === 'released' || previous.phase === 'unobserved' ? previous : stale();
}

/** Never expose stale readiness, capacity, cleanup counts or mutation buttons.
 * An explicitly acknowledged unregister may already have taken effect.
 */
export function settleOfflineObservation(
  next: OfflineObservation, startedRevision: number, currentRevision: number, now: number,
  explicitDisable = false,
): OfflinePanelObservation {
  if (explicitDisable && next.phase === 'released') return next;
  if (startedRevision !== currentRevision) return stale();
  if (next.observedAt !== undefined &&
      (!Number.isFinite(now) || !Number.isFinite(next.observedAt) ||
        next.observedAt > now || now - next.observedAt >= OFFLINE_OBSERVATION_TTL_MS)) return stale();
  return next;
}
