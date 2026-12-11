import test from 'node:test';
import assert from 'node:assert/strict';
import {awaitStartupIdentity} from './owned-chrome.mjs';
import {createRecoveryDiagnostics} from './release-gate-diagnostics.mjs';
const identity={port:49152,browserPath:'/devtools/browser/11111111-2222-3333-4444-555555555555'};
function fixture({read=()=>identity,confirm=async()=>{},pauseExtra=0}={}){
  let time=0;const observations=[],budgets=[];
  const advance=ms=>{time+=ms};
  return {advance,observations,budgets,run:(observe=o=>observations.push(o))=>awaitStartupIdentity(read,
    async(value,budget)=>{budgets.push(budget);return confirm(value,budget,advance)},()=>{},
    {now:()=>time,pause:async ms=>advance(ms+pauseExtra),timeoutMs:1000,pollMs:100,observe})};
}
test('startup observation distinguishes missing identity without inventing endpoint attempts',async()=>{
  const f=fixture({read:()=>null});
  await assert.rejects(f.run(),e=>e.code==='QA_CHROME_STARTUP_TIMEOUT'&&e.startupStage==='file');
  assert.deepEqual(f.observations,[{outcome:'timeout',stage:'file',elapsedMs:1000,identityMs:-1,polls:10,probes:0,endpointMs:0,maxProbeMs:0,maxPollLagMs:0}]);
});
test('endpoint timeout measurements retain only time and counts, never identity or private failure',async()=>{
  const f=fixture({confirm:async(i,budget,advance)=>{advance(budget);throw new DOMException('PRIVATE transport','TimeoutError')}});
  await assert.rejects(f.run(),e=>e.code==='QA_CHROME_STARTUP_TIMEOUT'&&e.startupEndpointFailure==='timeout');
  assert.deepEqual(f.observations,[{outcome:'timeout',stage:'endpoint',elapsedMs:1000,identityMs:0,polls:1,probes:1,endpointMs:1000,maxProbeMs:1000,maxPollLagMs:0}]);
  assert.equal(JSON.stringify(f.observations).includes('PRIVATE'),false);
  assert.equal(JSON.stringify(f.observations).includes('49152'),false);
});
test('late polling is visible independently of endpoint work and cannot approve a launch',async()=>{
  const f=fixture({read:()=>null,pauseExtra:1000});
  await assert.rejects(f.run(),{code:'QA_CHROME_STARTUP_TIMEOUT'});
  assert.deepEqual(f.observations,[{outcome:'timeout',stage:'file',elapsedMs:1100,identityMs:-1,polls:1,probes:0,endpointMs:0,maxProbeMs:0,maxPollLagMs:1000}]);
});
test('a successful delayed endpoint reports its own elapsed work exactly once',async()=>{
  const f=fixture({confirm:async(i,budget,advance)=>{advance(25)}});
  assert.deepEqual(await f.run(),identity);
  assert.deepEqual(f.observations,[{outcome:'ready',stage:'endpoint',elapsedMs:25,identityMs:0,polls:1,probes:1,endpointMs:25,maxProbeMs:25,maxPollLagMs:0}]);
});
test('observer failures cannot change success or the original timeout result',async()=>{
  const broken=()=>{throw Error('observation unavailable')};
  assert.deepEqual(await fixture().run(broken),identity);
  await assert.rejects(fixture({read:()=>null}).run(broken),e=>e.code==='QA_CHROME_STARTUP_TIMEOUT');
});
test('ownership rejection is preserved even if the observation sink fails',async()=>{
  const fault=Error('PRIVATE identity refusal');
  await assert.rejects(fixture({read:()=>{throw fault}}).run(()=>{throw Error('sink')}),e=>e===fault);
});
const marker='BF604_STARTUP_TIMING v1 timeout endpoint 1000 0 1 1 1000 1000 0';
function collect(value,channel='stderr'){
  const d=createRecoveryDiagnostics(),s=d.stream(channel);
  for(let i=0;i<value.length;i+=7)s.push(value.slice(i,i+7));s.end();return d.snapshot();
}
test('bounded timing survives chunked stderr for failure receipts without becoming success evidence',()=>{
  const data=collect(marker+'\r\nBF604_BROWSER_DIAGNOSTIC offline-shell browser-identity-endpoint-timeout cdp-transport\n');
  assert.deepEqual(data.offlineStartupTiming,{outcome:'timeout',stage:'endpoint',elapsedMs:1000,identityMs:0,polls:1,probes:1,endpointMs:1000,maxProbeMs:1000,maxPollLagMs:0});
  assert.deepEqual(data.offlineBrowserFailure,{gate:'offline-shell',stage:'browser-identity-endpoint-timeout',code:'cdp-transport'});
  assert.equal(collect(marker+'\n','stdout').offlineStartupTiming,undefined);
});
test('malformed, inconsistent and private timing records are discarded; first valid observation wins',()=>{
  for(const sample of [marker+' private',marker.replace('endpoint','PRIVATE'),marker.replace('1000 0 1','0001000 0 1'),
    marker.replace('1000 0 1 1','1000 1001 1 1'),marker.replace('1 1 1000','1 0 1000'),
    marker.replace('1000 1000 0','1000 1001 0'),marker.replace('1000 1000 0','1001 1000 0'),
    marker.replace('1000 1000 0','1000 1000 1001'),marker.replace('v1','v2'),marker+'x'.repeat(300)]){
    assert.equal(collect(sample+'\n').offlineStartupTiming,undefined,sample);
  }
  assert.equal(collect(marker+'\n'+marker.replace('timeout','failed')+'\n').offlineStartupTiming?.outcome,'timeout');
});

// Exercise the real decision function. Only its external process streams are simulated.
test('startup timings are retained but never approve a missing or failed browser result',async()=>{
  const fs=await import('node:fs'),vm=await import('node:vm');
  const {EventEmitter}=await import('node:events');
  const source=fs.readFileSync(new URL('./release-gates.mjs',import.meta.url),'utf8').replace(/\r\n/g,'\n');
  const start=source.indexOf('async function gate(label,'),end=source.indexOf('\nlet browserReplayed',start);
  assert.ok(start>=0&&end>start);
  const gateSource=source.slice(start,end);
  for(const [exit,stdout,failure,pass] of [[0,'READY\n','',true],[0,'','',false],
    [16,'READY\n','BF604_BROWSER_DIAGNOSTIC offline-shell browser-identity-endpoint-timeout cdp-transport\n',false],
    [0,'READY\n','BF604_BROWSER_DIAGNOSTIC offline-shell browser-identity-endpoint-timeout cdp-transport\n',false]]){
    const receipt={checks:{}};
    const spawn=()=>{
      const child=new EventEmitter();child.stdout=new EventEmitter();child.stderr=new EventEmitter();
      child.stdout.setEncoding=child.stderr.setEncoding=()=>{};child.kill=()=>assert.fail('unexpected kill');
      queueMicrotask(()=>{child.stdout.emit('data',stdout);child.stderr.emit('data',marker+'\n'+failure);
        child.stdout.emit('end');child.stderr.emit('end');child.emit('close',exit,null)});
      return child;
    };
    const context={requireResources:()=>{},console:{error:()=>{}},spawn,process:{execPath:'synthetic-node'},root:'synthetic-root',
      createRecoveryDiagnostics,receipt,setTimeout,clearTimeout};
    const run=()=>vm.runInNewContext(gateSource+"\ngate('offline-worker-shell-browser',['qa/offline-worker-shell-e2e.mjs'],['READY'])",context);
    if(pass)assert.equal(await run(),true);else await assert.rejects(run(),/required gate failed/);
    const actual=receipt.checks['offline-worker-shell-browser'];
    assert.equal(actual.pass,pass);assert.equal(actual.diagnostics.offlineStartupTiming.elapsedMs,1000);
  }
});
test('formatter rejects additional data and callback receives an immutable bounded record',async()=>{
  const {offlineStartupTimingMarker}=await import('./release-gate-diagnostics.mjs');
  const f=fixture();
  const value=await f.run(o=>{assert.equal(Object.isFrozen(o),true);assert.equal(offlineStartupTimingMarker({...o,private:'SECRET'}),null);
    f.observations.push(offlineStartupTimingMarker(o));});
  assert.deepEqual(value,identity);assert.deepEqual(f.observations,['BF604_STARTUP_TIMING v1 ready endpoint 0 0 1 1 0 0 0']);
});

test('valid pre-identity timing preserves independently proven replay; timing alone never authorizes it',async()=>{
  const {canReplayOfflineStartup}=await import('./release-gate-diagnostics.mjs');
  const timing={outcome:'timeout',stage:'file',elapsedMs:15001,identityMs:-1,polls:142,probes:0,endpointMs:0,maxProbeMs:0,maxPollLagMs:10};
  const diagnostics={cleanupUnverified:false,offlineStartupCleanup:true,
    offlineBrowserFailure:{gate:'offline-shell',stage:'browser-identity-file',code:'cdp-transport'}};
  const record={exit:16,pass:false,diagnostics,browserEvidence:{pass:false,expectedBrowsers:1,launched:0,cleaned:0,closedCases:0,reports:0,checks:0,reason:'reported-failure'}};
  assert.equal(canReplayOfflineStartup(record),true);
  const withTiming={...record,diagnostics:{...diagnostics,offlineStartupTiming:timing}};
  assert.equal(canReplayOfflineStartup(withTiming),true);
  for(const change of [{outcome:'ready'},{stage:'endpoint'},{identityMs:10},{probes:1},{private:'secret'},{elapsedMs:NaN}]){
    assert.equal(canReplayOfflineStartup({...withTiming,diagnostics:{...diagnostics,offlineStartupTiming:{...timing,...change}}}),false);
  }
  for(const change of [{offlineStartupCleanup:false},{cleanupUnverified:true},{unexpected:true},
    {offlineBrowserFailure:{gate:'offline-shell',stage:'browser-identity-endpoint',code:'cdp-transport'}}]){
    assert.equal(canReplayOfflineStartup({...withTiming,diagnostics:{...withTiming.diagnostics,...change}}),false);
  }
  assert.equal(canReplayOfflineStartup({...withTiming,browserEvidence:{...record.browserEvidence,launched:1}}),false);
  assert.equal(canReplayOfflineStartup({...withTiming,diagnostics:{offlineStartupTiming:timing}}),false);
});

test('measured pre-admission failure preserves either exclusive verified cleanup proof',async()=>{
  const {canReplayOfflineStartup}=await import('./release-gate-diagnostics.mjs');
  for(const key of ['offlineStartupCleanup','offlineStartupLateIdentityCleanup']){
    const diagnostics={cleanupUnverified:false,[key]:true,
      offlineBrowserFailure:{gate:'offline-shell',stage:'browser-identity-file',code:'cdp-transport'},
      offlineStartupTiming:{outcome:'timeout',stage:'file',elapsedMs:15001,identityMs:-1,polls:142,probes:0,endpointMs:0,maxProbeMs:0,maxPollLagMs:10}};
    const record={exit:16,pass:false,diagnostics,browserEvidence:{pass:false,expectedBrowsers:1,launched:0,cleaned:0,closedCases:0,reports:0,checks:0,reason:'reported-failure'}};
    assert.equal(canReplayOfflineStartup(record),true);
    const other=key==='offlineStartupCleanup'?'offlineStartupLateIdentityCleanup':'offlineStartupCleanup';
    assert.equal(canReplayOfflineStartup({...record,diagnostics:{...diagnostics,[other]:true}}),false);
    assert.equal(canReplayOfflineStartup({...record,diagnostics:{...diagnostics,[key]:false}}),false);
    assert.equal(canReplayOfflineStartup({...record,diagnostics:{...diagnostics,offlineStartupTiming:{...diagnostics.offlineStartupTiming,stage:'endpoint'}}}),false);
  }
});
