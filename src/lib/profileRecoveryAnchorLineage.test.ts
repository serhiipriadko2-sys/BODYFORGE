import { describe, expect, it } from 'vitest';
import { readRecoveryAnchor, planRecoveryRevocation } from './profileRecoveryAnchor';
import { retirementFor, type CutoverMetadata } from './profileCutoverMetadata';

const origin = 'http://127.0.0.1:5189';
const generation = '11111111-1111-4111-8111-111111111111';
const foreign = '33333333-3333-4333-8333-333333333333';
const marker: CutoverMetadata = {
  schemaVersion: 1, id: '22222222-2222-4222-8222-222222222222', origin,
  sourceSha256: 'a'.repeat(64), coreSha256: 'b'.repeat(64),
  phase: 'active', stagedRevision: generation + ':0',
};
const retirement = JSON.stringify(retirementFor(marker, marker.stagedRevision));
const raw = (epoch: string, state: 'sealed' | 'revoked' | 'reserved') => JSON.stringify({
  schemaVersion: 1, origin, retirement, revision: epoch + ':3',
  checkpointSha256: 'c'.repeat(64), state,
  ...(state === 'reserved' ? {
    reservationId: '44444444-4444-4444-8444-444444444444',
    targetGeneration: '55555555-5555-4555-8555-555555555555',
  } : {}),
});

describe('BF-102 recovery anchor lineage boundary', () => {
  it.each(['sealed', 'revoked', 'reserved'] as const)('accepts a canonical %s record from the retired generation', state => {
    expect(readRecoveryAnchor(raw(generation, state))?.state).toBe(state);
  });
  it.each(['sealed', 'revoked', 'reserved'] as const)('rejects a canonical %s record from a foreign generation', state => {
    expect(readRecoveryAnchor(raw(foreign, state))).toBeNull();
  });
  it('refuses to issue a revocation plan for a foreign-generation checkpoint', () => {
    expect(planRecoveryRevocation(raw(foreign, 'sealed'), 'revoke')).toEqual({status:'blocked',reason:'transition'});
  });
});
