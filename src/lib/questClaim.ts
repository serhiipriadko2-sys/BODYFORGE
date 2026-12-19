import type { ActivityHistoryIndex } from './activityHistory';
import { canClaimQuest, claimDailyQuest } from './game';
import { sameQuestProfile, type Profile } from './progression';

export type QuestHistoryReader = (
  profile: Profile,
  signal: AbortSignal,
) => Promise<ActivityHistoryIndex | null>;

export interface QuestClaimSurfaceSnapshot {
  readonly profile: Profile;
  readonly revision: string | null;
  readonly ready: boolean;
  readonly saving: boolean;
}

/** A transactional surface must keep the exact profile reference and CAS
 * revision that authorized the read. A same-object revision bump is still stale. */
export function isCurrentQuestClaimSurface(
  expectedProfile: Profile,
  candidate: Profile,
  expectedRevision: string,
  current: QuestClaimSurfaceSnapshot,
): boolean {
  return current.ready && !current.saving && current.revision === expectedRevision &&
    candidate === current.profile && sameQuestProfile(candidate, expectedProfile);
}

/**
 * Re-read the evidence at claim time, then apply only to the same profile
 * revision that was observed. The history itself must belong to `expectedRevision`;
 * the caller's `isCurrent` is a read-only guard and the storage write must still
 * perform its own revision/CAS check.
 */
export async function claimQuestWithFreshHistory(
  expectedProfile: Profile,
  now: Date,
  read: QuestHistoryReader,
  isCurrent: (profile: Profile) => boolean,
  signal: AbortSignal,
  expectedRevision: string,
): Promise<Profile | null> {
  if (signal.aborted || !isCurrent(expectedProfile)) return null;
  const history = await read(expectedProfile, signal);
  if (signal.aborted || !history?.complete || history.revision !== expectedRevision ||
      !isCurrent(expectedProfile) || !canClaimQuest(expectedProfile, now, history)) return null;
  return claimDailyQuest(expectedProfile, now, history);
}
