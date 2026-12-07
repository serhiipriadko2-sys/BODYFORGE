const KEY = 'bodyforge:legacy-revision-recovery:v1';

export function requestLegacyRevisionRecovery() {
  try {
    sessionStorage.setItem(KEY, 'review');
    location.reload();
    return true;
  } catch { return false; }
}

export function legacyRevisionRecoveryRequested() {
  try {
    return sessionStorage.getItem(KEY) === 'review' &&
      (performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined)?.type === 'reload';
  } catch { return false; }
}

export function leaveLegacyRevisionRecovery() {
  try { sessionStorage.removeItem(KEY); }
  catch { return false; }
  location.reload();
  return true;
}
