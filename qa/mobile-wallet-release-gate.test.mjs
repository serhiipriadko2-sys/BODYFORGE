// Exercise the real release-gate function against synthetic child streams.
// No browser, profile, process termination, or production storage is accessed.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { EventEmitter } from 'node:events';
import { createRecoveryDiagnostics } from './release-gate-diagnostics.mjs';
import { mobileWalletFailureMarker, parseMobileWalletFailure } from './mobile-wallet-evidence.mjs';

const source = fs.readFileSync(new URL('./release-gates.mjs', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const start = source.indexOf('async function gate(label,');
const end = source.indexOf('\nlet browserReplayed', start);
assert.ok(start >= 0 && end > start, 'real release gate available');
const gateSource = source.slice(start, end);
const markers = ['BODYFORGE_MOBILE_E2E_PASS', 'QA_OWNED_CLEANUP PASS', 'remaining=0'];
const replayMarkers = ['BODYFORGE_MOBILE_CDP_TIMEOUT', 'QA_OWNED_CLEANUP PASS', 'remaining=0'];
const cleanup = 'QA_OWNED_CLEANUP PASS remaining=0\n';
const success = 'BODYFORGE_MOBILE_E2E_PASS\n' + cleanup;
const transport = 'BODYFORGE_MOBILE_CDP_TIMEOUT\n' + cleanup;
const failure = 'BF_MOBILE_WALLET_FAILURE muscle-upgrade receipt-mismatch';

async function run({ label = 'synthetic-mobile', exit = 0, stdout = '', stderr = '' }) {
  const receipt = { checks: {} }, logs = [];
  const spawn = () => {
    const child = new EventEmitter();
    child.stdout = new EventEmitter();
    child.stderr = new EventEmitter();
    child.stdout.setEncoding = child.stderr.setEncoding = () => {};
    child.kill = () => { throw Error('unexpected synthetic termination'); };
    queueMicrotask(() => {
      child.stdout.emit('data', stdout);
      child.stderr.emit('data', stderr.slice(0, 21));
      child.stderr.emit('data', stderr.slice(21));
      child.stdout.emit('end');
      child.stderr.emit('end');
      child.emit('close', exit, null);
    });
    return child;
  };
  const ctx = {
    requireResources: () => {}, console: { error: (...args) => logs.push(args.join(' ')) },
    spawn, process: { execPath: 'synthetic-node' }, root: 'synthetic-root',
    createRecoveryDiagnostics, receipt, setTimeout, clearTimeout, markers, replayMarkers, label,
  };
  let result, error;
  try {
    result = await vm.runInNewContext(gateSource +
      "\ngate(label,['qa/mobile-e2e.mjs'],markers,{replayExit:12,replayMarkers})", ctx);
  } catch (caught) { error = caught.message; }
  return { result, error, receipt: receipt.checks[label], logs };
}

test('complete successful mobile gate still passes', async () => {
  const r = await run({ stdout: success });
  assert.equal(r.result, true);
  assert.equal(r.receipt.pass, true);
});

test('typed wallet failure defeats even a success exit and all success markers', async () => {
  const r = await run({ stdout: success, stderr: failure + '\r\n' });
  assert.equal(r.error, 'required gate failed');
  assert.equal(r.receipt.pass, false);
  assert.equal(r.receipt.mobileWalletFailure.stage, 'muscle-upgrade');
  assert.equal(r.receipt.mobileWalletFailure.status, 'receipt-mismatch');
  assert.ok(r.logs.includes('BODYFORGE_QA_MOBILE_WALLET_FAILURE synthetic-mobile muscle-upgrade receipt-mismatch'));
});

for (const label of ['synthetic-mobile', 'synthetic-mobile-replay']) {
  test(label + ': semantic failure cannot be replayed as a transport failure', async () => {
    const r = await run({ label, exit: 12, stdout: transport, stderr: failure + '\n' });
    assert.equal(r.error, 'required gate failed');
    assert.equal(r.result, undefined);
    assert.equal(r.receipt.pass, false);
    assert.equal(r.receipt.mobileWalletFailure.status, 'receipt-mismatch');
  });
}

test('pure transport failure retains the existing bounded replay path', async () => {
  const r = await run({ exit: 12, stdout: transport });
  assert.equal(r.result, false);
  assert.equal(r.error, undefined);
  assert.equal(r.receipt.pass, false);
});

test('untrusted stdout cannot masquerade as a typed stderr wallet failure', async () => {
  const r = await run({ stdout: success + failure + '\n' });
  assert.equal(r.result, true);
  assert.equal(r.receipt.mobileWalletFailure, undefined);
});

// Context is observational, not a way to relax the semantic failure gate.
test('extended wallet evidence retains its bounded context and vetoes transport replay', async () => {
  const marker='BF_MOBILE_WALLET_FAILURE muscle-upgrade wallet-mismatch before unavailable failed';
  const r=await run({exit:12,stdout:transport,stderr:marker+'\n'});
  assert.equal(r.error,'required gate failed');
  assert.equal(r.receipt.pass,false);
  assert.deepEqual(JSON.parse(JSON.stringify(r.receipt.mobileWalletFailure)),
    {stage:'muscle-upgrade',status:'wallet-mismatch',wallet:'before',view:'unavailable',issue:'failed'});
});

test('transport replay refuses contradictory or unverified cleanup evidence', async () => {
  for (const marker of [
    'QA_OWNED_CLEANUP_FAILURE debug-port debug-port',
    'BF005_RECOVERY_CLEANUP_UNVERIFIED',
  ]) {
    const r=await run({exit:12,stdout:transport,stderr:marker+'\n'});
    assert.equal(r.error,'required gate failed');
    assert.equal(r.result,undefined);
    assert.equal(r.receipt.pass,false);
  }
});


test('creation uncertainty vetoes even a marked transport replay',async()=>{
  const marker='BF_MOBILE_WALLET_FAILURE fighter-create creation-persist-unconfirmed absent ready none';
  const r=await run({exit:12,stdout:transport,stderr:marker+'\n'});
  assert.equal(r.error,'required gate failed');
  assert.equal(r.receipt.pass,false);
  assert.equal(r.receipt.mobileWalletFailure.stage,'fighter-create');
  assert.equal(r.receipt.mobileWalletFailure.status,'creation-persist-unconfirmed');
});

test('typed revision boundary remains a semantic failure and vetoes transport replay',async()=>{
  const marker='BF_MOBILE_WALLET_FAILURE muscle-upgrade wallet-mismatch before unavailable failed revision=open-ok openMs=5200 openBudget=reached openStore=present openTransactions=0 openClosed=yes';
  const r=await run({exit:12,stdout:transport,stderr:marker+'\n'});
  assert.equal(r.error,'required gate failed');assert.equal(r.receipt.pass,false);
  assert.equal(r.receipt.mobileWalletFailure.revision,'open-ok');
  assert.equal(r.receipt.mobileWalletFailure.openMs,5200);
  assert.equal(r.receipt.mobileWalletFailure.openTransactions,0);
});

test('unreviewed purchase refusal uncertainty vetoes even marked transport replay',async()=>{
  for(const status of ['refusal-review-unconfirmed','refusal-wallet-unconfirmed','refusal-receipt-unconfirmed']){
    const marker='BF_MOBILE_WALLET_FAILURE unreviewed-purchase '+status+' before unavailable failed revision=read-abort';
    const r=await run({exit:12,stdout:transport,stderr:marker+'\n'});
    assert.equal(r.error,'required gate failed');
    assert.equal(r.receipt.pass,false);
    assert.equal(r.receipt.mobileWalletFailure.stage,'unreviewed-purchase');
    assert.equal(r.receipt.mobileWalletFailure.status,status);
  }
});

test('joint long receipt reaches the release gate and vetoes an uncertain replay',async()=>{
  const context={wallet:'unavailable',view:'recovery-required',issue:'authority-unknown'};
  const boundary={revision:'write-abort',openMs:120000,openBudget:'reached',
    openStore:'present',openTransactions:40,openClosed:'yes',
    txOp:'mixed',txMs:120000,txAbort:'not-seen',lock:'grant-budget-reached',lockWaitMs:120000};
  const stage='unreviewed-purchase',status='refusal-receipt-unconfirmed';
  const marker=mobileWalletFailureMarker(stage,status,context,boundary);
  assert.ok(marker.length>256&&marker.length<=384);
  for(const [exit,stdout] of [[12,transport],[0,success]]){
    const r=await run({exit,stdout,stderr:marker+'\r\n'});
    assert.equal(r.error,'required gate failed');
    assert.equal(r.receipt.pass,false);
    assert.deepEqual(JSON.parse(JSON.stringify(r.receipt.mobileWalletFailure)),{stage,status,...context,...boundary});
  }
  for(const invalid of [marker+' private-canary',marker+'x'.repeat(385),marker.replace('txOp=mixed','txOp=private-canary')]){
    const r=await run({stdout:success,stderr:invalid+'\n'});
    assert.equal(r.receipt.mobileWalletFailure,undefined);
  }
  const r=await run({stdout:success+marker+'\n'});
  assert.equal(r.receipt.mobileWalletFailure,undefined);
});

test('long bounded mobile wallet failure is not truncated into transport-only replay',async()=>{
 const marker='BF_MOBILE_WALLET_FAILURE unreviewed-purchase creation-receipt-unconfirmed unavailable recovery-required authority-unknown revision=write-started openMs=120000 openBudget=reached openStore=unknown openTransactions=40 openClosed=yes lock=aborted-before-grant lockWaitMs=120000';
 assert.ok(marker.length>256&&marker.length<=384);
 const r=await run({exit:12,stdout:transport,stderr:marker+'\r\n'});
 assert.equal(r.error,'required gate failed');
 assert.equal(r.receipt.mobileWalletFailure?.lock,'aborted-before-grant');
 assert.equal(r.receipt.mobileWalletFailure?.openMs,120000);
 const d=createRecoveryDiagnostics({captureMobileWallet:true});
 const stream=d.stream('stderr');stream.push(marker+'x'.repeat(385)+'\r\n');stream.end();
 assert.equal(d.snapshot().mobileWalletFailure,undefined);
 const other=createRecoveryDiagnostics({captureMobileWallet:true}),out=other.stream('stdout');
 out.push(marker+'\r\n');out.end();assert.equal(other.snapshot().mobileWalletFailure,undefined);
});

test('retain only the typed queue evidence belonging to the failed wallet stage',async()=>{
 const queue='BF_MOBILE_QUEUE_EVIDENCE daily-login observed 26 0 0 0 0 26 26 0 7257 500 held 20';
 const other=queue.replace('daily-login','muscle-upgrade');
 const failure='BF_MOBILE_WALLET_FAILURE daily-login probe-unavailable after unavailable failed revision=write-abort lock=granted lockWaitMs=7650';
 const r=await run({exit:12,stdout:transport+other+'\n'+queue+'\r\n',stderr:failure+'\n'});
 assert.equal(r.error,'required gate failed');assert.equal(r.receipt.pass,false);
 assert.deepEqual(JSON.parse(JSON.stringify(r.receipt.mobileQueueEvidence)),{
  stage:'daily-login',status:'observed',samples:26,heldAndQueued:0,sameClientPair:0,otherClientPair:0,
  queuedWithoutHolder:0,noPending:26,heldWithoutPending:26,empty:0,observedMs:7257,maxGapMs:500,prior:'held',priorAgeMs:20});
 for(const stdout of [transport+other+'\n',transport+queue+'\n'+queue+'\n',
  transport+queue+' private-canary\n',transport+queue+'x'.repeat(300)+'\n']){
  const x=await run({exit:12,stdout,stderr:failure+'\n'});
  assert.equal(x.receipt.mobileQueueEvidence,undefined);assert.equal(x.receipt.pass,false);
 }
 const wrongChannel=await run({exit:12,stdout:transport,stderr:failure+'\n'+queue+'\n'});
 assert.equal(wrongChannel.receipt.mobileQueueEvidence,undefined);
 const good=await run({stdout:success+queue+'\n'});
 assert.equal(good.result,true);assert.equal(good.receipt.mobileQueueEvidence,undefined);
 const pureTransport=await run({exit:12,stdout:transport+queue+'\n'});
 assert.equal(pureTransport.result,false);assert.equal(pureTransport.receipt.mobileQueueEvidence,undefined);
});

test('combined request-readiness and lock evidence remains bounded and vetoes replay',async()=>{
  const context={wallet:'unavailable',view:'recovery-required',issue:'authority-unknown'};
  const stage='unreviewed-purchase',status='refusal-receipt-unconfirmed';
  const base={revision:'write-abort',openMs:120000,openBudget:'reached',
    openStore:'present',openTransactions:40,openClosed:'yes',
    txOp:'get',txMs:120000,txAbort:'called',lock:'grant-budget-reached',lockWaitMs:120000};
  for(const txGetAtAbort of ['pending','ready','error']){
    const boundary={...base,txGetAtAbort};
    const marker=mobileWalletFailureMarker(stage,status,context,boundary);
    assert.ok(marker.length>256&&marker.length<=384);
    for(const [exit,stdout] of [[12,transport],[0,success]]){
      const r=await run({exit,stdout,stderr:marker+'\r\n'});
      assert.equal(r.error,'required gate failed');
      assert.equal(r.receipt.pass,false);
      assert.deepEqual(JSON.parse(JSON.stringify(r.receipt.mobileWalletFailure)),{stage,status,...context,...boundary});
    }
    const invalid=marker.replace('txGetAtAbort='+txGetAtAbort,'txGetAtAbort=private-canary');
    const r=await run({stdout:success,stderr:invalid+'\n'});
    assert.equal(r.receipt.mobileWalletFailure,undefined);
  }
});

test('every detailed creation failure remains semantic and cannot authorize replay',async()=>{
  for(const phase of ['platform','lock','storage','inventory','receipt','digest','transport','evaluate']){
    const status='probe-'+phase+'-unavailable';
    const marker=mobileWalletFailureMarker('fighter-create',status,{wallet:'absent',view:'unavailable',issue:'failed'});
    for(const [exit,stdout] of [[12,transport],[0,success]]){
      const r=await run({exit,stdout,stderr:marker+String.fromCharCode(10)});
      assert.equal(r.error,'required gate failed');assert.equal(r.receipt.pass,false);
      assert.equal(r.receipt.mobileWalletFailure.status,status);
    }
  }
});

test('unverified wallet observer restoration is fatal on success and transport replay',async()=>{
  const marker='BF_MOBILE_REVISION_CLEANUP_UNVERIFIED';
  for(const label of ['synthetic-mobile','synthetic-mobile-replay']){
    for(const [exit,stdout] of [[12,transport],[0,success]]){
      const r=await run({label,exit,stdout,stderr:marker+'\r\n'});
      assert.equal(r.error,'required gate failed');
      assert.equal(r.receipt.pass,false);
      assert.equal(r.receipt.diagnostics.cleanupUnverified,true);
    }
  }
  for(const r of [await run({stdout:success+marker+'\n'}),await run({stdout:success,stderr:marker+' private\n'})]){
    assert.equal(r.result,true);
  }
});
test('noncanonical leading zero lock duration is not valid typed evidence',()=>{
  const marker='BF_MOBILE_WALLET_FAILURE muscle-upgrade wallet-mismatch before unavailable timeout revision=not-started lock=granted lockWaitMs=0001';
  assert.equal(parseMobileWalletFailure(marker),null);
});

test('pre-open inventory timing is failure-only, stage-bound and not replay authority',async()=>{
 const failure='BF_MOBILE_WALLET_FAILURE muscle-upgrade wallet-mismatch before unavailable authority-unknown revision=not-started lock=granted lockWaitMs=2039';
 const marker='BF_MOBILE_INVENTORY_EVIDENCE muscle-upgrade fulfilled 4500';
 const r=await run({exit:12,stdout:transport+marker+'\r\n',stderr:failure+'\n'});
 assert.equal(r.error,'required gate failed');assert.equal(r.receipt.pass,false);
 assert.deepEqual(JSON.parse(JSON.stringify(r.receipt.mobileInventoryEvidence)),{stage:'muscle-upgrade',state:'fulfilled',elapsedMs:4500});
 for(const text of [marker.replace('muscle-upgrade','daily-login'),marker+' private-canary',marker.replace('4500','04500'),marker.replace('4500','120001'),marker+'\n'+marker]){
  const x=await run({exit:12,stdout:transport+text+'\n',stderr:failure+'\n'});assert.equal(x.receipt.mobileInventoryEvidence,undefined);assert.equal(x.receipt.pass,false);
 }
 const wrong=await run({exit:12,stdout:transport,stderr:failure+'\n'+marker+'\n'});assert.equal(wrong.receipt.mobileInventoryEvidence,undefined);
 for(const other of [failure.replace('authority-unknown','failed'),failure.replace('revision=not-started','revision=open-started'),failure.replace('lock=granted','lock=grant-after-abort')]){
  const x=await run({exit:12,stdout:transport+marker+'\n',stderr:other+'\n'});assert.equal(x.receipt.mobileInventoryEvidence,undefined);
 }
 const good=await run({stdout:success+marker+'\n'});assert.equal(good.result,true);assert.equal(good.receipt.mobileInventoryEvidence,undefined);
 const pure=await run({exit:12,stdout:transport+marker+'\n'});assert.equal(pure.result,false);assert.equal(pure.receipt.mobileInventoryEvidence,undefined);
});

test('document-wide lock observer restoration failure vetoes pass and replay',async()=>{
  const marker='BF_MOBILE_LOCK_TRACE_RESTORE_FAIL';
  for(const label of ['synthetic-mobile','synthetic-mobile-replay']){
    for(const [exit,stdout] of [[12,transport],[0,success]]){
      const r=await run({label,exit,stdout,stderr:marker+'\r\n'});
      assert.equal(r.error,'required gate failed');assert.equal(r.receipt.pass,false);
      assert.equal(r.receipt.diagnostics.cleanupUnverified,true);
    }
  }
  for(const r of [await run({stdout:success+marker+'\n'}),await run({stdout:success,stderr:marker+' private\n'})])assert.equal(r.result,true);
});

test('mobile terminal CDP failure vetoes success and transport replay',async()=>{
  for(const label of ['synthetic-mobile','synthetic-mobile-replay']){
    for(const [code,method] of [['QA_CDP_TIMEOUT','Runtime.evaluate'],['QA_CDP_PROTOCOL','Input.dispatchTouchEvent'],['QA_CDP_EVENT','Runtime.consoleAPICalled']]){
      const marker='BF_PILOT_TRANSPORT '+code+' '+method;
      for(const [exit,stdout] of [[12,transport],[0,success]]){
        const r=await run({label,exit,stdout,stderr:marker+'\r\n'});
        assert.equal(r.error,'required gate failed',marker);
        assert.equal(r.receipt.pass,false);
        assert.deepEqual(JSON.parse(JSON.stringify(r.receipt.pilotTransportFailure)),{code,method});
      }
    }
  }
});
