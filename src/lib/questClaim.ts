import type { ActivityHistoryIndex } from './activityHistory';
import { canClaimQuest, claimDailyQuest } from './game';
import type { Profile } from './progression';

export type QuestHistoryReader = (
  profile: Profile,
  signal: AbortSignal,
) => Promise<ActivityHistoryIndex | null>;

/**
 * Re-read the evidence at claim time, then apply only to the same profile
 * revision that was observed. The caller's `isCurrent` is a read-only guard;
 * the storage write must still perform its own revision/CAS check.
 */
export async function claimQuestWithFreshHistory(
  expectedProfile: Profile,
  now: Date,
  read: QuestHistoryReader,
  isCurrent: (profile: Profile) => boolean,
  signal: AbortSignal,
): Promise<Profile | null> {
  if (signal.aborted || !isCurrent(expectedProfile)) return null;
  const history = await read(expectedProfile, signal);
  if (signal.aborted || !history?.complete || !isCurrent(expectedProfile) ||
      !canClaimQuest(expectedProfile, now, history)) return null;
  return claimDailyQuest(expectedProfile, now, history);
}
