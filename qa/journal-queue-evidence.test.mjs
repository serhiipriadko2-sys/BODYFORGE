import test from 'node:test';
import assert from 'node:assert/strict';
import {journalQueueFailureMarker,parseJournalQueueFailure} from './journal-queue-evidence.mjs';
import {createRecoveryDiagnostics} from './release-gate-diagnostics.mjs';
const context={kind:'crash',phase:'award'};
const line='BF_JOURNAL_QUEUE_FAILURE crash award readiness-timeout 80';
const expected={kind:'crash',phase:'award',code:'readiness-timeout',checks:80};

test('fixed marker preserves phase, reason and count without the private payload',()=>{
  const error=Object.assign(Error('private fixture storage'),{code:'QA_JOURNAL_READINESS_TIMEOUT'});
  assert.equal(journalQueueFailureMarker(context,error,80),line);
  assert.deepEqual(parseJournalQueueFailure(line),expected);
  assert.equal(journalQueueFailureMarker(context,Error('private'),0),'BF_JOURNAL_QUEUE_FAILURE crash award unclassified 0');
  assert.equal(journalQueueFailureMarker({...context,kind:'private'},error,80),null);
  for(const n of [-1,1.5,10000,NaN])assert.equal(journalQueueFailureMarker(context,error,n),null);
});
test('all fixed phase and reason values parse; arbitrary text and noncanonical numbers do not',()=>{
  for(const kind of ['reload','close','crash'])for(const phase of ['prepare','hold','stage','readback','interrupt','holder','award','verify-reload']){
    const value=journalQueueFailureMarker({kind,phase},{code:'QA_CDP_TIMEOUT',message:'private'},1);
    assert.deepEqual(parseJournalQueueFailure(value),{kind,phase,code:'cdp-timeout',checks:1});
  }
  for(const bad of [line+' private',line.replace('award','private'),line.replace('crash','private'),
    line.replace('readiness-timeout','private'),line.replace('80','080'),line.replace('80','10000'),line+'x'.repeat(256)])
    assert.equal(parseJournalQueueFailure(bad),null);
});
test('release diagnostics retain only stderr for the explicitly enabled source-journal gate',()=>{
  const d=createRecoveryDiagnostics({captureJournalQueue:true}),out=d.stream('stdout'),err=d.stream('stderr');
  out.push(line+'\n');out.end();assert.equal(d.snapshot().journalQueueFailure,undefined);
  err.push(line.slice(0,24));err.push(line.slice(24)+'\r');err.push('\n');err.end();
  const copy=d.snapshot();assert.deepEqual(copy.journalQueueFailure,expected);
  copy.journalQueueFailure.phase='private';
  assert.deepEqual(d.snapshot().journalQueueFailure,expected);
  const other=createRecoveryDiagnostics(),s=other.stream('stderr');s.push(line+'\n');s.end();
  assert.equal(other.snapshot().journalQueueFailure,undefined);
});
