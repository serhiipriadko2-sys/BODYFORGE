// BF-703: protect the combined backup and pilot diagnostics at the integration boundary.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRecoveryDiagnostics } from './release-gate-diagnostics.mjs';
import { formatBackupCreationEvidence } from './backup-create-evidence.mjs';

const creation = {
  view: 'unavailable', issue: 'authority-unknown', primary: 'missing',
  backup: 'missing', lock: 'fulfilled', revision: 'open-threw',
};
const backup = 'BF_BACKUP_HELP_DIAGNOSTIC create-persist readiness-timeout 8 ' +
  formatBackupCreationEvidence(creation);
const pilot = 'BF_PILOT_TRANSPORT QA_CDP_TIMEOUT Runtime.evaluate';
const expected = {
  backupHelpFailure: { stage: 'create-persist', code: 'readiness-timeout', checks: 8, creation },
  pilotTransportFailure: { code: 'QA_CDP_TIMEOUT', method: 'Runtime.evaluate' },
  cleanupUnverified: false,
};

for (const order of [[backup, pilot], [pilot, backup]]) {
  test('merged diagnostic channels retain both first failures: ' + order[0].split(' ')[0], () => {
    const d = createRecoveryDiagnostics({ capturePilotTransport: true });
    const out = d.stream('stdout');
    const err = d.stream('stderr');
    out.push(backup + '\n' + pilot + '\n');
    out.end();
    assert.deepEqual(d.snapshot(), { cleanupUnverified: false });
    for (const line of order) {
      err.push(line.slice(0, 27));
      err.push(line.slice(27) + '\r\n');
    }
    err.push('BF_PILOT_TRANSPORT QA_CDP_CLOSED\n');
    err.push('BF_BACKUP_HELP_DIAGNOSTIC create-receipt assertion 9\n');
    err.end();
    assert.deepEqual(d.snapshot(), expected);

    const receipt = d.snapshot();
    receipt.backupHelpFailure.creation.revision = 'private-canary';
    receipt.pilotTransportFailure.method = 'private-canary';
    assert.deepEqual(d.snapshot(), expected);
  });
}

test('invalid private diagnostic payloads do not suppress a later valid integrated receipt', () => {
  const d = createRecoveryDiagnostics({ capturePilotTransport: true });
  const err = d.stream('stderr');
  err.push(backup.replace('open-threw', 'private-canary') + '\n');
  err.push(pilot.replace('Runtime.evaluate', 'Private.Operation') + '\n');
  assert.deepEqual(d.snapshot(), { cleanupUnverified: false });
  err.push(backup + '\n' + pilot + '\n');
  err.end();
  assert.deepEqual(d.snapshot(), expected);
  assert.ok(!JSON.stringify(d.snapshot()).includes('private-canary'));
});
