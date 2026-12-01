import { createContext, useContext, type ComponentType } from 'react';
import type { Profile } from '../lib/progression';
import type { CompletedWorkoutResult } from '../lib/workoutJournal';
import type { ActivityHistoryIndex } from '../lib/activityHistory';
import type { PreparedProgressBackup } from '../lib/progressBackup';

/** A selected surface owns all wallet reads used by the shared screens.
 * null is the existing legacy application. No URL/flag chooses an authority. */
export interface ProfileSurface {
  readonly allowFreshRecovery?:false;
  readActivity(profile:Profile,signal:AbortSignal):Promise<ActivityHistoryIndex>;
  prepareEvidence(profile:Profile,pending:CompletedWorkoutResult|null):Promise<PreparedProgressBackup>;
  BackupPanel:ComponentType<{profile:Profile;pendingResult:CompletedWorkoutResult|null;disabled:boolean}>;
}
export const ProfileSurfaceContext=createContext<ProfileSurface|null>(null);
export const useProfileSurface=()=>useContext(ProfileSurfaceContext);
