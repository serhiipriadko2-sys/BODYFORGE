import test from 'node:test';
import assert from 'node:assert/strict';
import {formatBackupCreationEvidence,parseBackupCreationEvidence} from './backup-create-evidence.mjs';
import {summarizeCreationRevisionTrace} from './creation-revision-trace.mjs';
import {createRecoveryDiagnostics} from './release-gate-diagnostics.mjs';
const sample={view:'created',issue:'none',primary:'created',backup:'created'};
const reasons=['settled','write-busy','wallet-unavailable','wallet-mismatch','inventory-unavailable','receipt-absent',
  'receipt-read-unavailable','receipt-invalid','digest-timeout','wallet-changed','receipt-mismatch','probe-unavailable','unknown'];
const trace=(elapsed,store,budget)=>({schemaVersion:1,dropped:0,events:[
  {id:1,phase:'open-start',elapsedMs:0},{id:1,phase:'open-success',elapsedMs:elapsed,store,atOrBeyondBudget:budget},
  {id:1,phase:'close',elapsedMs:elapsed}]});
const boundary={lock:'fulfilled',...summarizeCreationRevisionTrace(trace(5200,'present',true))};
const combined={...sample,...boundary,receipt:'digest-timeout'};
const exact='view=created issue=none primary=created backup=created lock=fulfilled revision=open-ok openMs=5200 openBudget=reached openStore=present openTransactions=0 openClosed=yes receipt=digest-timeout';
const privateText='PRIVATE_VALUE_NOT_A_DIAGNOSTIC';
test('every typed receipt reason survives with both observed database-open boundaries',()=>{
  for(const [elapsed,store,budget] of [[5200,'present',true],[12,'missing',false],[0,'unknown',false]])
    for(const receipt of reasons){
      const value={...sample,lock:'fulfilled',...summarizeCreationRevisionTrace(trace(elapsed,store,budget)),receipt};
      assert.deepEqual(parseBackupCreationEvidence(formatBackupCreationEvidence(value)),value);
    }
});
test('receipt-only and receipt plus old trace remain independently expressible',()=>{
  for(const value of [{...sample,receipt:'digest-timeout'},{...sample,lock:'fulfilled',revision:'open-late',receipt:'receipt-read-unavailable'},
    {...sample,lock:'fulfilled',revision:'open-missing-store',receipt:'receipt-absent'}])
    assert.deepEqual(parseBackupCreationEvidence(formatBackupCreationEvidence(value)),value);
});
test('canonical combined grammar rejects partial boundary, duplicates, injected fields, and invalid ranges',()=>{
  assert.equal(formatBackupCreationEvidence(combined),exact);
  assert.deepEqual(parseBackupCreationEvidence(exact),combined);
  for(const bad of [exact.replace('openMs=5200','openMs=120001'),exact.replace('openTransactions=0','openTransactions=41'),
    exact.replace('openClosed=yes ',''),exact.replace('openStore=present','openStore='+privateText),
    exact.replace('receipt=digest-timeout','receipt='+privateText),exact+' receipt=settled',exact+' raw='+privateText,
    exact.replace('lock=fulfilled revision=open-ok ',''),exact+'\n',exact+'x'.repeat(400)])
    assert.equal(parseBackupCreationEvidence(bad),null,bad.slice(0,40));
});
test('invalid optional boundary is omitted without losing valid receipt or exporting private bytes',()=>{
  const value={...combined,openStore:privateText,receipt:'receipt-invalid',raw:privateText};
  const suffix=formatBackupCreationEvidence(value);
  assert.ok(!suffix.includes(privateText));assert.deepEqual(parseBackupCreationEvidence(suffix),
    {...sample,lock:'fulfilled',revision:'open-ok',receipt:'receipt-invalid'});
  const invalid=formatBackupCreationEvidence({...combined,receipt:privateText});
  assert.ok(!invalid.includes(privateText));assert.deepEqual(parseBackupCreationEvidence(invalid),{...combined,receipt:'unknown'});
});
test('chunked stderr transport retains combined evidence and rejects an invalid or wrong-stage record',()=>{
  const line='BF_BACKUP_HELP_DIAGNOSTIC create-receipt assertion 8 '+exact;
  const d=createRecoveryDiagnostics(),out=d.stream('stdout'),err=d.stream('stderr');
  out.push(line+'\n');out.end();
  err.push(line.replace('create-receipt','fresh')+'\n');
  err.push(line.replace('receipt=digest-timeout','receipt='+privateText)+'\n');
  assert.equal(d.snapshot().backupHelpFailure,undefined);
  err.push(line.slice(0,97));err.push(line.slice(97)+'\r\n');err.end();
  assert.deepEqual(d.snapshot().backupHelpFailure,{stage:'create-receipt',code:'assertion',checks:8,creation:combined});
});
test('existing base and boundary-only grammar stay compatible',()=>{
  for(const value of [sample,{...sample,...boundary}])
    assert.deepEqual(parseBackupCreationEvidence(formatBackupCreationEvidence(value)),value);
});
