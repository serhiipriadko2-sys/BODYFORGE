// BF-703: retain only the first bounded, typed mobile-wallet failure.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as wallet from './mobile-wallet-evidence.mjs';
import { createRecoveryDiagnostics } from './release-gate-diagnostics.mjs';

const marker='BF_MOBILE_WALLET_FAILURE muscle-upgrade receipt-mismatch';
const empty={cleanupUnverified:false};
const expected={mobileWalletFailure:{stage:'muscle-upgrade',status:'receipt-mismatch'},cleanupUnverified:false};

test('mobile wallet failure keeps the exact stage and closed-domain status',()=>{
  assert.equal(wallet.mobileWalletFailureMarker('muscle-upgrade','receipt-mismatch'),marker);
  assert.deepEqual(wallet.parseMobileWalletFailure(marker),expected.mobileWalletFailure);
  for(const stage of ['daily-login','muscle-upgrade','outfit-purchase','outfit-reload']){
    for(const status of ['probe-unavailable','write-busy','replacement-pending','wallet-mismatch','receipt-absent',
      'receipt-empty','receipt-invalid','receipt-mismatch','wallet-changed','unknown']){
      const value=wallet.mobileWalletFailureMarker(stage,status);
      assert.deepEqual(wallet.parseMobileWalletFailure(value),{stage,status});
    }
  }
  assert.equal(wallet.mobileWalletFailureMarker('private-canary','receipt-mismatch'),null);
  assert.equal(wallet.mobileWalletFailureMarker('muscle-upgrade','private-canary'),
    'BF_MOBILE_WALLET_FAILURE muscle-upgrade unknown');
  assert.equal(wallet.mobileWalletFailureMarker('muscle-upgrade','settled'),null);
});

test('release diagnostics preserve the first complete mobile stderr receipt only in its own gate',()=>{
  const d=createRecoveryDiagnostics({captureMobileWallet:true});
  const out=d.stream('stdout'),err=d.stream('stderr');
  out.push(marker+'\n');out.end();
  assert.deepEqual(d.snapshot(),empty);
  for(const line of [marker,'BF_MOBILE_WALLET_FAILURE outfit-purchase wallet-mismatch']){
    for(let i=0;i<line.length;i+=7)err.push(line.slice(i,i+7));
    err.push('\r\n');
  }
  err.end();
  assert.deepEqual(d.snapshot(),expected);
  d.snapshot().mobileWalletFailure.status='private-canary';
  assert.deepEqual(d.snapshot(),expected);
  const other=createRecoveryDiagnostics();
  const stream=other.stream('stderr');stream.push(marker+'\n');stream.end();
  assert.deepEqual(other.snapshot(),empty);
});

test('invalid, oversized or private input cannot contaminate the mobile receipt',()=>{
  const d=createRecoveryDiagnostics({captureMobileWallet:true}),err=d.stream('stderr');
  for(const line of [
    'prefix '+marker,marker+' private-canary',marker+'\t',
    marker.replace('muscle-upgrade','private-canary'),marker.replace('receipt-mismatch','settled'),
    marker.replace('receipt-mismatch','private-canary'),marker+' '.repeat(400),
    'BF_MOBILE_WALLET_FAILURE muscle-upgrade',
  ]){
    assert.equal(wallet.parseMobileWalletFailure(line),null);
    err.push(line+'\n');
  }
  assert.deepEqual(d.snapshot(),empty);
  err.push(marker);err.end();
  assert.deepEqual(d.snapshot(),expected);
  assert.ok(!JSON.stringify(d.snapshot()).includes('private-canary'));
});
