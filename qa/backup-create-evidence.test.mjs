import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {observeBackupCreationEvidence,formatBackupCreationEvidence,parseBackupCreationEvidence} from './backup-create-evidence.mjs';
import {createRecoveryDiagnostics} from './release-gate-diagnostics.mjs';
const key='bodyforge:pilot:v1',privateText='PRIVATE_DO_NOT_LOG';
const profile=bit=>JSON.stringify({game:{created:bit,nickname:privateText},coins:12345678});
function fixture({view='created',issue=null,primary=profile(true),backup=profile(false),failRead=false}={}){
  const element=values=>({getAttribute:k=>values[k]??null});
  const shell=['created','uncreated'].includes(view)?element({'data-fighter-created':String(view==='created')}):null;
  const recovery=shell||view==='unmounted'?null:element({'data-storage-status':view,'data-write-issue':issue});
  return {document:{querySelector:s=>s==='.app-shell'?shell:recovery},localStorage:{getItem:k=>{if(failRead)throw Error(privateText);return k===key?primary:k===key+':backup'?backup:null}}};
}
const sample={view:'unavailable',issue:'authority-unknown',primary:'missing',backup:'missing'};
const evidence=formatBackupCreationEvidence(sample);
const line='BF_BACKUP_HELP_DIAGNOSTIC create-persist readiness-timeout 8 '+evidence;
test('serialize closure-free browser probe; only enum tokens leave the page',()=>{
  const deps=fixture(), actual=vm.runInNewContext('('+observeBackupCreationEvidence.toString()+')(deps)',{deps});
  assert.deepEqual(JSON.parse(JSON.stringify(actual)),{view:'created',issue:'none',primary:'created',backup:'uncreated'});
  assert.ok(!JSON.stringify(actual).includes(privateText));assert.ok(!JSON.stringify(actual).includes('12345678'));
});
test('distinguish authority refusal from partial primary write and conflict',()=>{
  assert.deepEqual(observeBackupCreationEvidence(fixture({view:'unavailable',issue:'authority-unknown',primary:null,backup:null})),sample);
  assert.deepEqual(observeBackupCreationEvidence(fixture({view:'unavailable',issue:null,primary:null,backup:profile(true)})),{view:'unavailable',issue:'none',primary:'missing',backup:'created'});
  assert.deepEqual(observeBackupCreationEvidence(fixture({view:'conflict',issue:'stale-revision',primary:profile(false),backup:profile(true)})),{view:'conflict',issue:'stale-revision',primary:'uncreated',backup:'created'});
});
test('unreadable, malformed and unknown data never echo private strings',()=>{
  assert.deepEqual(observeBackupCreationEvidence(fixture({view:privateText,issue:privateText,primary:'{',backup:'{}'})),{view:'unknown',issue:'unknown',primary:'invalid',backup:'invalid'});
  assert.deepEqual(observeBackupCreationEvidence(fixture({view:'unmounted',failRead:true})),{view:'unmounted',issue:'unknown',primary:'unavailable',backup:'unavailable'});
  const out=formatBackupCreationEvidence({view:privateText,issue:privateText,primary:'created\n'+privateText});
  assert.equal(out,'view=unknown issue=unknown primary=unknown backup=unknown');
});
test('strict formatter and parser round trip only four allowed fields',()=>{
  assert.deepEqual(parseBackupCreationEvidence(evidence),sample);
  for(const s of [evidence+' extra='+privateText,evidence+'\n',evidence.replace('authority-unknown',privateText),evidence.replace('primary=missing','primary=maybe'),'view=created',null])assert.equal(parseBackupCreationEvidence(s),null);
});
test('release receipt captures sanitized creation evidence with fragmented CRLF',()=>{
  const d=createRecoveryDiagnostics(),err=d.stream('stderr');
  err.push(line.slice(0,43));err.push(line.slice(43)+'\r\n');err.end();
  const expected={stage:'create-persist',code:'readiness-timeout',checks:8,creation:sample};
  assert.deepEqual(d.snapshot().backupHelpFailure,expected);
  const a=d.snapshot();a.backupHelpFailure.creation.issue=privateText;
  assert.deepEqual(d.snapshot().backupHelpFailure,expected);
});
test('legacy failure receipt remains compatible, and first valid record wins',()=>{
  const d=createRecoveryDiagnostics(),err=d.stream('stderr');
  err.push('BF_BACKUP_HELP_DIAGNOSTIC create-persist readiness-timeout 8\n'+line+'\n');err.end();
  assert.deepEqual(d.snapshot().backupHelpFailure,{stage:'create-persist',code:'readiness-timeout',checks:8});
});
test('extended evidence is rejected for wrong channel, stage, invalid tokens or surplus fields',()=>{
  const d=createRecoveryDiagnostics(),out=d.stream('stdout'),err=d.stream('stderr');
  out.push(line+'\n');out.end();
  for(const bad of [line.replace('create-persist','fresh'),line.replace('authority-unknown',privateText),line+' extra='+privateText,line+' '.repeat(200)])err.push(bad+'\n');
  assert.equal(d.snapshot().backupHelpFailure,undefined);
  err.push(line.replace('create-persist','create-receipt')+'\n');err.end();
  assert.equal(d.snapshot().backupHelpFailure.stage,'create-receipt');
  assert.deepEqual(d.snapshot().backupHelpFailure.creation,sample);
});

test('typed lock and IDB phase round trip through the release receipt',()=>{
  const extended={...sample,lock:'fulfilled',revision:'open-threw'};
  const suffix=formatBackupCreationEvidence(extended);
  assert.deepEqual(parseBackupCreationEvidence(suffix),extended);
  const d=createRecoveryDiagnostics(), err=d.stream('stderr');
  err.push('BF_BACKUP_HELP_DIAGNOSTIC create-persist readiness-timeout 8 '+suffix+'\n');err.end();
  assert.deepEqual(d.snapshot().backupHelpFailure.creation,extended);
  assert.equal(parseBackupCreationEvidence(suffix.replace('open-threw',privateText)),null);
  assert.equal(parseBackupCreationEvidence(suffix.replace(' revision=open-threw','')),null);
  assert.ok(!formatBackupCreationEvidence({...extended,revision:privateText}).includes(privateText));
});
test('bounded latest-open timing and schema evidence survives the typed CI receipt',()=>{
  const extended={...sample,lock:'fulfilled',revision:'open-ok',openMs:5200,openBudget:'reached',
    openStore:'present',openTransactions:0,openClosed:'yes'};
  const suffix=formatBackupCreationEvidence(extended);
  assert.deepEqual(parseBackupCreationEvidence(suffix),extended);
  const d=createRecoveryDiagnostics(),err=d.stream('stderr');
  const message='BF_BACKUP_HELP_DIAGNOSTIC create-persist readiness-timeout 8 '+suffix+'\r\n';
  err.push(message.slice(0,97));err.push(message.slice(97));err.end();
  assert.deepEqual(d.snapshot().backupHelpFailure.creation,extended);
  for(const bad of [suffix.replace('5200','120001'),suffix.replace('openTransactions=0','openTransactions=41'),
    suffix.replace('openStore=present','openStore='+privateText),suffix.replace(' openClosed=yes',''),suffix+' '+privateText])
    assert.equal(parseBackupCreationEvidence(bad),null);
  assert.ok(!formatBackupCreationEvidence({...extended,openStore:privateText}).includes(privateText));
});

test('receipt failure and delayed open retain only their allowlisted diagnostic phases',()=>{
  const extended={...sample,lock:'fulfilled',revision:'open-late',receipt:'receipt-read-unavailable'};
  const suffix=formatBackupCreationEvidence(extended);
  assert.deepEqual(parseBackupCreationEvidence(suffix),extended);
  for(const name of ['open-missing-store','open-ok']){
    const value={...extended,revision:name};
    assert.deepEqual(parseBackupCreationEvidence(formatBackupCreationEvidence(value)),value);
  }
  const receiptOnly={...sample,receipt:'digest-timeout'};
  assert.deepEqual(parseBackupCreationEvidence(formatBackupCreationEvidence(receiptOnly)),receiptOnly);
  assert.equal(parseBackupCreationEvidence(suffix.replace('receipt-read-unavailable',privateText)),null);
});
