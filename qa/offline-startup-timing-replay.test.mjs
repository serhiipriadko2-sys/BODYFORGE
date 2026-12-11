import test from 'node:test';
import assert from 'node:assert/strict';
import {createRecoveryDiagnostics,canReplayOfflineStartup,offlineStartupTimingMarker} from './release-gate-diagnostics.mjs';
const timing={outcome:'timeout',stage:'file',elapsedMs:15001,identityMs:-1,polls:100,probes:0,endpointMs:0,maxProbeMs:0,maxPollLagMs:50};
function record(value){
 const d=createRecoveryDiagnostics(),out=d.stream('stdout'),err=d.stream('stderr');
 if(value)err.push(offlineStartupTimingMarker(value)+'\n');
 err.push('BF604_BROWSER_DIAGNOSTIC offline-shell browser-identity-file cdp-transport\nBF604_WORKER_SHELL_FAIL browser-identity-file\n');
 out.push('QA_OWNED_CLEANUP PASS attempts=1 mode=verified-windows-recovery exactProfileBefore=2 terminated=2 remaining=0\nBF604_OFFLINE_STARTUP_CLEANUP_LATE_IDENTITY_PASS\n');
 out.end();err.end();
 return {exit:16,pass:false,diagnostics:d.snapshot(),browserEvidence:{pass:false,expectedBrowsers:1,launched:0,cleaned:0,closedCases:0,reports:0,checks:0,reason:'reported-failure'}};
}
test('valid observational startup timing preserves the existing exact pre-admission cleanup decision',()=>{
 const baseline=record(),observed=record(timing);
 assert.equal(canReplayOfflineStartup(baseline),true);
 assert.deepEqual(observed.diagnostics.offlineStartupTiming,timing);
 assert.equal(canReplayOfflineStartup(observed),true);
 assert.equal(observed.pass,false);
});
test('timing never grants replay without every original failure and cleanup condition',()=>{
 const changes=[r=>{r.exit=0},r=>{r.pass=true},r=>{r.browserEvidence.launched=1},r=>{r.browserEvidence.checks=1},
  r=>{r.diagnostics.cleanupUnverified=true},r=>{delete r.diagnostics.offlineStartupLateIdentityCleanup},
  r=>{r.diagnostics.offlineBrowserFailure.stage='browser-identity-endpoint'},r=>{r.diagnostics.private='canary'}];
 for(const change of changes)for(const value of [undefined,timing]){const r=record(value);change(r);assert.equal(canReplayOfflineStartup(r),false);}
 assert.equal(canReplayOfflineStartup({exit:16,pass:false,diagnostics:{offlineStartupTiming:timing}}),false);
});
test('contradictory or malformed optional timing fails the receipt contract closed',()=>{
 for(const change of [{outcome:'ready',stage:'endpoint',identityMs:2,probes:1,endpointMs:3,maxProbeMs:3},
  {stage:'readback'},{identityMs:0},{elapsedMs:-1},{private:'canary'},null,undefined]){
  const r=record();r.diagnostics.offlineStartupTiming=change==null?change:{...timing,...change};
  assert.equal(canReplayOfflineStartup(r),false);
 }
});
