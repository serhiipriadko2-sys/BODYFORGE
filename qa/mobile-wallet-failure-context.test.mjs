// BF-703: bounded timeout observations, never raw profile or UI text.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as wallet from './mobile-wallet-evidence.mjs';
import { createRecoveryDiagnostics } from './release-gate-diagnostics.mjs';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

// Exercise the actual mobile script's daily-login dispatch and shared trace
// wrapper, without loading the rest of the browser runner.
test('daily login is dispatched once inside a bounded revision trace, including on failure',async()=>{
  const source=readFileSync(new URL('./mobile-e2e.mjs',import.meta.url),'utf8').replace(/\r\n/g,'\n');
  const helperStart=source.indexOf('async function tracedWalletAction(');
  const helperEnd=source.indexOf('\nasync function reloadApp(',helperStart);
  const start=source.indexOf("  // Daily quest actions belong to Forge.");
  const end=source.indexOf('  s=await snapshot();',start);
  assert.ok(helperStart>=0&&helperEnd>helperStart&&start>=0&&end>start,'actual daily action and shared helper available');
  const helper=source.slice(helperStart,helperEnd),action=source.slice(start,end);
  for(const fail of [false,true]){
    const events=[],fault=Error('synthetic receipt failure');
    const ctx={
      click:async selector=>events.push(['click',selector]),
      until:async()=>{},
      withWalletTrace:async(stage,op)=>{
        events.push(['trace-start',stage]);
        try{await op();}finally{events.push(['trace-restore',stage]);}
      },
      waitMobileWallet:async(stage,expected,previous,trace)=>{
        events.push(['settlement',stage,expected.coins,previous.coins,previous.loginClaimed,trace===true]);
        if(fail)throw fault;
      },
    };
    const result=vm.runInNewContext(helper+'\n(async()=>{'+action+'})()',ctx);
    if(fail)await assert.rejects(result,e=>e===fault);else await result;
    assert.deepEqual(events,[
      ['click','.mobile-nav button:nth-child(1)'],
      ['trace-start','daily-login'],
      ['click','#quests .quest-button'],
      ['settlement','daily-login',10,0,false,true],
      ['trace-restore','daily-login'],
    ]);
  }
});


const before={coins:180,arms:0,outfit:'base'}, after={coins:155,arms:1,outfit:'base'};
const profile=(e)=>JSON.stringify({coins:e.coins,game:{created:true,muscles:{arms:e.arms},outfit:e.outfit,
  lastLoginDay:e.loginClaimed===false?null:'2026-01-02',nickname:'private-canary'}});
function fixture(raw,{view='ready',issue=null,storageDenied=false}={}){
  const recovery=['checking','unavailable','conflict','pending-result','recovery-required','private-canary'].includes(view);
  const calls={reads:0,writes:0};
  return {calls,deps:{
    storage:{getItem(key){assert.equal(key,'bodyforge:pilot:v1');calls.reads++;if(storageDenied)throw Error('private-canary');return raw},
      setItem(){calls.writes++;throw Error('read-only evidence')}},
    document:{querySelector(selector){
      if(selector==='[data-storage-status]')return recovery?{getAttribute:name=>name==='data-storage-status'?view:issue}:null;
      if(selector==='[data-entry-route=legacy-reconciliation]')return view==='review'?{}:null;
      if(selector==='.app-shell')return view==='ready'?{}:null;
      return null;
    }}
  }};
}
test('timeout evidence distinguishes an unchanged wallet from a divergent or applied wallet',()=>{
  for(const [raw,want] of [[profile(before),'before'],[profile(after),'after'],
    [profile({...before,coins:42}),'other'],[null,'absent'],['{broken','invalid'],
    ['{}','invalid']]){
    const f=fixture(raw);
    assert.deepEqual(wallet.inspectMobileWalletFailureContext(after,before,f.deps),{wallet:want,view:'ready',issue:'none'});
    assert.deepEqual(f.calls,{reads:1,writes:0});
  }
});
test('timeout evidence exposes only known recovery state and never arbitrary page content',()=>{
  for(const [view,issue,wantView,wantIssue] of [
    ['unavailable','failed','unavailable','failed'],['conflict','stale-revision','conflict','stale-revision'],
    ['checking',null,'checking','none'],['review',null,'review','none'],
    ['private-canary','private-canary','other','other']]){
    const f=fixture(profile(before),{view,issue});
    const result=wallet.inspectMobileWalletFailureContext(after,before,f.deps);
    assert.deepEqual(result,{wallet:'before',view:wantView,issue:wantIssue});
    assert.ok(!JSON.stringify(result).includes('private-canary'));
  }
  const f=fixture(null,{storageDenied:true,view:'unavailable',issue:'authority-unknown'});
  assert.deepEqual(wallet.inspectMobileWalletFailureContext(after,before,f.deps),
    {wallet:'unavailable',view:'unavailable',issue:'authority-unknown'});
});
test('serialized observer handles an unclaimed login without reading or writing other keys',()=>{
  const observe=Function('return ('+wallet.inspectMobileWalletFailureContext.toString()+')')();
  const pre={coins:0,arms:0,outfit:'base',loginClaimed:false};
  const f=fixture(profile(pre));
  assert.deepEqual(observe({...pre,coins:10,loginClaimed:true},pre,f.deps),
    {wallet:'before',view:'ready',issue:'none'});
  assert.equal(f.calls.writes,0);
});
test('the first extended diagnostic survives fragmented stderr, cannot leak arbitrary strings, and remains backward compatible',()=>{
  const context={wallet:'before',view:'conflict',issue:'stale-revision'};
  const value=wallet.mobileWalletFailureMarker('muscle-upgrade','wallet-mismatch',context);
  assert.equal(value,'BF_MOBILE_WALLET_FAILURE muscle-upgrade wallet-mismatch before conflict stale-revision');
  const expected={stage:'muscle-upgrade',status:'wallet-mismatch',...context};
  assert.deepEqual(wallet.parseMobileWalletFailure(value),expected);
  assert.deepEqual(wallet.parseMobileWalletFailure('BF_MOBILE_WALLET_FAILURE muscle-upgrade wallet-mismatch'),
    {stage:'muscle-upgrade',status:'wallet-mismatch'});
  const invalid=wallet.mobileWalletFailureMarker('muscle-upgrade','wallet-mismatch',{...context,issue:'private-canary'});
  assert.equal(invalid,'BF_MOBILE_WALLET_FAILURE muscle-upgrade wallet-mismatch');
  assert.equal(wallet.parseMobileWalletFailure(value.replace('stale-revision','private-canary')),null);
  const d=createRecoveryDiagnostics({captureMobileWallet:true});
  const err=d.stream('stderr'),out=d.stream('stdout');
  out.push(value+'\n');out.end();
  assert.equal(d.snapshot().mobileWalletFailure,undefined);
  err.push(value.slice(0,39));err.push(value.slice(39)+'\r\n');err.end();
  assert.deepEqual(d.snapshot().mobileWalletFailure,expected);
  d.snapshot().mobileWalletFailure.view='private-canary';
  assert.deepEqual(d.snapshot().mobileWalletFailure,expected);
});

test('a denied global localStorage getter still permits a bounded UI observation',()=>{
  const f=fixture(null,{view:'unavailable',issue:'authority-unknown'});
  const globals={get localStorage(){throw Error('private-canary')},document:f.deps.document};
  const observe=Function('globalThis','return ('+wallet.inspectMobileWalletFailureContext.toString()+')')(globals);
  assert.deepEqual(observe(after,before),{wallet:'unavailable',view:'unavailable',issue:'authority-unknown'});
});

test('bounded latest-open evidence survives fragmented stderr without leaking arbitrary fields',()=>{
  const context={wallet:'before',view:'unavailable',issue:'failed'};
  const boundary={revision:'open-ok',openMs:5200,openBudget:'reached',openStore:'present',openTransactions:0,openClosed:'yes'};
  const marker=wallet.mobileWalletFailureMarker('muscle-upgrade','wallet-mismatch',context,boundary);
  const expected={stage:'muscle-upgrade',status:'wallet-mismatch',...context,...boundary};
  assert.ok(marker.length<=256);
  assert.deepEqual(wallet.parseMobileWalletFailure(marker),expected);
  const d=createRecoveryDiagnostics({captureMobileWallet:true}),err=d.stream('stderr');
  err.push(marker.slice(0,71));err.push(marker.slice(71)+'\r\n');err.end();
  assert.deepEqual(d.snapshot().mobileWalletFailure,expected);
  for(const bad of [marker.replace('5200','120001'),marker.replace('openTransactions=0','openTransactions=41'),
    marker.replace('openStore=present','openStore=private-canary'),marker.replace('revision=open-ok','revision=private-canary'),marker.replace(' openClosed=yes','')])
    assert.equal(wallet.parseMobileWalletFailure(bad),null);
  assert.ok(!wallet.mobileWalletFailureMarker('muscle-upgrade','wallet-mismatch',context,{...boundary,openStore:'private-canary'}).includes('private-canary'));
});

test('unreviewed purchase failure keeps its refusal phase and app transaction boundary',()=>{
  const context={wallet:'before',view:'unavailable',issue:'failed'};
  const boundary={revision:'read-abort',openMs:15,openBudget:'within',openStore:'present',openTransactions:1,openClosed:'yes'};
  for(const status of ['refusal-review-unconfirmed','refusal-wallet-unconfirmed','refusal-receipt-unconfirmed']){
    const value=wallet.mobileWalletFailureMarker('unreviewed-purchase',status,context,boundary);
    assert.ok(typeof value==='string'&&value.length<=256);
    assert.deepEqual(wallet.parseMobileWalletFailure(value),{stage:'unreviewed-purchase',status,...context,...boundary});
    const d=createRecoveryDiagnostics({captureMobileWallet:true}),err=d.stream('stderr');
    err.push(value.slice(0,39));err.push(value.slice(39)+'\r\n');err.end();
    assert.deepEqual(d.snapshot().mobileWalletFailure,{stage:'unreviewed-purchase',status,...context,...boundary});
    assert.equal(wallet.parseMobileWalletFailure(value+' private-canary'),null);
  }
  assert.equal(wallet.mobileWalletFailureMarker('unreviewed-purchase','refusal-review-unconfirmed'),
    'BF_MOBILE_WALLET_FAILURE unreviewed-purchase refusal-review-unconfirmed');
});

test('typed transaction operation and observed abort survive the release receipt',()=>{
  const context={wallet:'before',view:'unavailable',issue:'failed'};
  const boundary={revision:'write-abort',openMs:24,openBudget:'within',openStore:'present',
    openTransactions:1,openClosed:'yes',txOp:'get',txMs:5000,txAbort:'called'};
  const marker=wallet.mobileWalletFailureMarker('muscle-upgrade','wallet-mismatch',context,boundary);
  const expected={stage:'muscle-upgrade',status:'wallet-mismatch',...context,...boundary};
  assert.ok(marker.length<=256);
  assert.deepEqual(wallet.parseMobileWalletFailure(marker),expected);
  const d=createRecoveryDiagnostics({captureMobileWallet:true}),err=d.stream('stderr');
  err.push(marker.slice(0,81));err.push(marker.slice(81)+'\r\n');err.end();
  assert.deepEqual(d.snapshot().mobileWalletFailure,expected);
  for(const bad of [marker.replace('txOp=get','txOp=private-canary'),
    marker.replace('txMs=5000','txMs=120001'),marker.replace('txAbort=called','txAbort=private-canary'),
    marker.replace('openTransactions=1','openTransactions=0'),marker.replace(' txAbort=called','')]){
    assert.equal(wallet.parseMobileWalletFailure(bad),null);
  }
  const unsafe=wallet.mobileWalletFailureMarker('muscle-upgrade','wallet-mismatch',context,{...boundary,txOp:'private-canary'});
  assert.ok(!unsafe.includes('private-canary'));
});
