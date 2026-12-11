import { profileReplacementPending, type Profile } from './progression';
import { readProfileEpoch } from './profileEpoch';
import type { CompletedWorkoutResult } from './workoutJournal';
import { createProgressExport } from './progressExport';
import { readDurableJournal } from './durableJournal';
import { readProfileQuarantine } from './profileQuarantineExport';
import { inspectStoredBackupProfile, MAX_PROGRESS_BACKUP_BYTES, type BackupProfileIntegrity } from './progressBackupInspector';

export type BackupCapacity = 'within-limit' | 'near-limit' | 'oversize';
export function classifyBackupBytes(bytes: number): BackupCapacity {
  return bytes > MAX_PROGRESS_BACKUP_BYTES ? 'oversize'
    : bytes >= MAX_PROGRESS_BACKUP_BYTES * 0.75 ? 'near-limit' : 'within-limit';
}

export interface PreparedProgressBackup {
  readonly json: string;
  readonly filename: string;
  /** Source-read and profile integrity are separate from local inspection capacity. */
  readonly complete: boolean;
  /** Legacy profile inspection only; transactional recovery evidence has no legacy profile. */
  readonly profileIntegrity?: BackupProfileIntegrity;
  readonly byteLength: number;
  readonly capacity: BackupCapacity;
  readonly sourcesChangedDuringRead?: boolean;
}

function readBackupLineage() {
  try {
    return { pending: profileReplacementPending(), epoch: readProfileEpoch() };
  } catch {
    return null;
  }
}

/** Build evidence without touching any app storage or making network requests.
 * The caller must later ask for a SECOND, direct user click to download.
 * iOS Safari can reject programmatic downloads triggered after an async wait.
 */
export async function prepareProgressBackup(
  profile: Profile, pendingResult: CompletedWorkoutResult | null, now = new Date(),
  kind: 'backup' | 'recovery-evidence' = 'backup',
): Promise<PreparedProgressBackup> {
  const lineage = readBackupLineage();
  const local = createProgressExport(profile, pendingResult);
  const profileQuarantine = readProfileQuarantine();
  const durable = await readDurableJournal();
  // IndexedDB reads are asynchronous. Check the other stores again before
  // claiming a complete snapshot: another tab may have changed the wallet,
  // journal or appearance while the durable read was in flight.
  const latestLineage = readBackupLineage();
  const sourcesChangedDuringRead = lineage?.pending !== latestLineage?.pending || lineage?.epoch !== latestLineage?.epoch
    || JSON.stringify(local) !== JSON.stringify(createProgressExport(profile, pendingResult))
    || JSON.stringify(profileQuarantine) !== JSON.stringify(readProfileQuarantine());
  const { integrity: profileIntegrity } = inspectStoredBackupProfile(local.storedProfileRaw, local.storedBackupRaw);
  const complete = kind === 'backup' && profileIntegrity === 'readable' && lineage?.pending === false && latestLineage?.pending === false && !sourcesChangedDuringRead && local.storedProfileRaw !== null && local.storageReadStatus === 'ready' && local.journalReadStatus === 'ready'
    && local.quarantineReadStatus === 'ready' && profileQuarantine.status === 'ready' && durable.status === 'ready'
    && Object.values(local.auxiliaryReadStatus).every((status) => status === 'ready');
  const json = JSON.stringify({
    exportFormat: kind === 'backup' ? 'bodyforge-manual-backup' : 'bodyforge-recovery-evidence',
    exportSchemaVersion: 1,
    exportedAt: now.toISOString(),
    complete,
    sourcesChangedDuringRead,
    ...local,
    storedProfileQuarantineRaw: profileQuarantine.entries,
    profileQuarantineReadStatus: profileQuarantine.status,
    durableResults: durable.entries,
    durableReadStatus: durable.status,
  });
  // Compact JSON retains every field and exact embedded raw string; it avoids
  // unnecessary indentation in a potentially large local evidence file.
  const byteLength = new Blob([json]).size;
  const capacity = classifyBackupBytes(byteLength);
  const stamp = now.toISOString().replace(/[:.]/g, '-');
  // A file name remains visible after download, when the in-app warning is gone.
  const prefix = !complete || capacity === 'oversize' ? 'bodyforge-backup-evidence-' : 'bodyforge-backup-';
  return { json, filename: prefix + stamp + '.json', complete, profileIntegrity, byteLength, capacity, sourcesChangedDuringRead };
}

/** Must be invoked synchronously from a real user click. The file is private:
 * never fetch(), share(), upload() or copy it to the clipboard implicitly.
 */
export function requestProgressBackupDownload(
  prepared: Pick<PreparedProgressBackup, 'json' | 'filename' | 'complete'>,
): void {
  requestLocalBackupDownload(new Blob([prepared.json], { type: 'application/json;charset=utf-8' }), prepared.filename);
}

/** Same second-click download path for the optional verified gzip wrapper. */
export function requestLocalBackupDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  let clicked = false;
  try {
    link.href = url;
    link.download = filename;
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    clicked = true;
  } finally {
    link.remove();
    if (clicked) {
      // A delayed revocation gives mobile browsers time to start the download.
      window.setTimeout(() => URL.revokeObjectURL(url), 60000);
    } else {
      URL.revokeObjectURL(url);
    }
  }
}
