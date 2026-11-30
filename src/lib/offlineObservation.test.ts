import { describe, expect, it } from 'vitest';
import type { OfflineObservation } from './offlineClient';
import {
  invalidateOfflineObservation, OFFLINE_OBSERVATION_TTL_MS, settleOfflineObservation,
} from './offlineObservation';

const now = 100_000;
const ready: OfflineObservation = {
  phase: 'ready',
  observedAt: now,
  cache: { kind: 'training', version: 'a'.repeat(64), state: 'ready', bytes: 1024, count: 10 },
  capacity: { count: 2, currentPresent: true },
  cleanup: { state: 'partial', removed: 1, remaining: 1 },
  updatePending: false,
};
const stale = { phase: 'unobserved', stale: true };

describe('offline observation freshness at the UI boundary', () => {
  it('accepts a current observation unchanged', () => {
    expect(settleOfflineObservation(ready, 3, 3, now)).toBe(ready);
    expect(settleOfflineObservation(ready, 3, 3, now + OFFLINE_OBSERVATION_TTL_MS - 1)).toBe(ready);
    const unprepared: OfflineObservation = { phase: 'unprepared' };
    expect(settleOfflineObservation(unprepared, 3, 3, now)).toBe(unprepared);
  });

  it.each<OfflineObservation['phase']>(['ready', 'needs-reopen', 'unprepared', 'repair-needed',
    'unknown', 'busy', 'space-low', 'conflict', 'installing', 'offline'])(
    'discards %s after an event during an operation without exposing old metadata', phase => {
      expect(settleOfflineObservation({ ...ready, phase }, 3, 4, now)).toEqual(stale);
    },
  );

  it('expires exactly at the TTL and fails closed on clock rollback and invalid timestamps', () => {
    expect(settleOfflineObservation(ready, 3, 3, now + OFFLINE_OBSERVATION_TTL_MS)).toEqual(stale);
    expect(settleOfflineObservation(ready, 3, 3, now - 1)).toEqual(stale);
    for (const observedAt of [NaN, Infinity, -Infinity, 0]) {
      expect(settleOfflineObservation({ ...ready, observedAt }, 3, 3, now)).toEqual(stale);
    }
    expect(settleOfflineObservation(ready, 3, 3, NaN)).toEqual(stale);
  });

  it('retains the explicit disable acknowledgement rather than pretending no action took place', () => {
    const released: OfflineObservation = { phase: 'released' };
    expect(settleOfflineObservation(released, 3, 4, now, true)).toBe(released);
    expect(settleOfflineObservation(released, 3, 4, now)).toEqual(stale);
    expect(invalidateOfflineObservation(released)).toBe(released);
    expect(settleOfflineObservation({ ...ready, phase: 'unknown' }, 3, 4, now, true)).toEqual(stale);
  });

  it('removes all readiness metadata on idle invalidation and is idempotent', () => {
    expect(invalidateOfflineObservation(ready)).toEqual(stale);
    const result = invalidateOfflineObservation(ready);
    expect(invalidateOfflineObservation(result)).toBe(result);
    const initial: OfflineObservation = { phase: 'unobserved' };
    expect(invalidateOfflineObservation(initial)).toBe(initial);
  });
});
