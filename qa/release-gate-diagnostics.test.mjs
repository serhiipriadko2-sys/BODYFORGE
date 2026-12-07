import test from 'node:test';
import assert from 'node:assert/strict';
import {createRecoveryDiagnostics,recoveryFailureCode,cleanupFailureCode} from './release-gate-diagnostics.mjs';
import {windowsRecoveryFailureCode} from './owned-chrome-windows.mjs';
import * as diagnosticsModule from './release-gate-diagnostics.mjs';

test('known stages and failures survive split chunks and separate output streams',()=>{
  const d=createRecoveryDiagnostics(),out=d.stream(),err=d.stream();
  out.push('BF005_RECOVERY_STA');
  err.push('BF005_RECOVERY_FAILURE recover-first native-recovery\r\n');
  out.push('GE recover-first\r\n');
  err.push('BF005_RECOVERY_CLEANUP_UNVERIFIED');err.end();
  assert.deepEqual(d.snapshot(),{stage:'recover-first',failure:{stage:'recover-first',code:'native-recovery'},cleanupUnverified:true});
});
test('arbitrary child text, unknown codes and suffixed markers are never retained',()=>{
  const d=createRecoveryDiagnostics(),s=d.stream();
  s.push('C:\\Private\\canary.txt BF005_RECOVERY_STAGE launch-first\nBF005_RECOVERY_STAGE private-path\nBF005_RECOVERY_FAILURE recover-first secret-canary\nBF005_RECOVERY_CLEANUP_UNVERIFIED extra\n');
  s.push('x'.repeat(1000)+'BF005_RECOVERY_STAGE launch-second\n');
  assert.deepEqual(d.snapshot(),{cleanupUnverified:false});
  s.push('BF005_RECOVERY_STAGE verify-final\n');
  assert.deepEqual(d.snapshot(),{stage:'verify-final',cleanupUnverified:false});
});
test('first valid failure is immutable and only approved codes leave the parser',()=>{
  const d=createRecoveryDiagnostics(),s=d.stream();
  s.push('BF005_RECOVERY_FAILURE launch-first launcher\nBF005_RECOVERY_FAILURE close-second identity\n');
  const snapshot=d.snapshot();snapshot.failure.code='secret';
  assert.deepEqual(d.snapshot(),{failure:{stage:'launch-first',code:'launcher'},cleanupUnverified:false});
});
test('classifier maps known errors without leaking any raw message',()=>{
  for(const [error,code] of [
    [{code:'ERR_ASSERTION',message:'private'},'assertion'],
    [Error('Disposable launcher PID unavailable'),'launcher'],
    [Error('CDP endpoint does not match disposable identity'),'identity'],
    [Error('Exact-profile Windows recovery failed'),'native-recovery'],
    [Error('Disposable profile removal unconfirmed (EPERM)'),'profile-removal'],
    [Error('Owned CDP open timeout'),'cdp-transport'],
    [Error('C:\\Private\\secret-canary'),'unclassified'],
    [null,'unclassified'],
  ])assert.equal(recoveryFailureCode(error),code);
});

test("cleanup diagnostics keep first typed failure across split chunks, not arbitrary text",()=>{
  const d=createRecoveryDiagnostics(),out=d.stream(),err=d.stream();
  out.push("QA_OWNED_CLEANUP_FAILURE native-");
  err.push("QA_OWNED_CLEANUP_FAILURE private-stage native-handle\n");
  out.push("recovery native-scope-uninspectable\r\n");
  err.push("QA_OWNED_CLEANUP_FAILURE debug-port debug-port\n");
  out.push("QA_OWNED_CLEANUP_FAILURE profile-removal secret-canary\n");
  const snapshot=d.snapshot();snapshot.cleanupFailure.code="mutated";
  assert.deepEqual(d.snapshot(),{cleanupFailure:{stage:"native-recovery",code:"native-scope-uninspectable"},cleanupUnverified:false});
});
test("native errors are classified without retaining raw stderr or arbitrary code",()=>{
  assert.equal(windowsRecoveryFailureCode({killed:true},"private"),"native-timeout");
  assert.equal(windowsRecoveryFailureCode({},"C:\\Private\\secret Chrome process scope uninspectable"),"native-scope-uninspectable");
  assert.equal(windowsRecoveryFailureCode({},"process creation mismatch"),"native-creation-mismatch");
  assert.equal(windowsRecoveryFailureCode({},"private"),"native-other");
  assert.equal(cleanupFailureCode("native-recovery",{cleanupCode:"native-receipt"}),"native-receipt");
  assert.equal(cleanupFailureCode("native-recovery",{cleanupCode:"private-path"}),"unclassified");
  assert.equal(cleanupFailureCode("debug-port",Error("private")),"debug-port");
  assert.equal(cleanupFailureCode("profile-removal",Error("private")),"profile-removal");
});

test('new native diagnostics and screen failures retain only fixed tokens',()=>{
  assert.equal(windowsRecoveryFailureCode({},'process image unavailable'),'native-image-unavailable');
  assert.equal(windowsRecoveryFailureCode({},'owned wait state unavailable'),'native-wait-unavailable');
  assert.equal(cleanupFailureCode('native-recovery',{cleanupCode:'native-image-unavailable'}),'native-image-unavailable');
  const d=createRecoveryDiagnostics(),r=d.stream();
  r.push('BF_SCREEN_OWNERSHIP_DIAGNOSTIC fresh private-path\nBF_SCREEN_OWNERSHIP_DIAGNOSTIC unknown assertion\n');
  assert.deepEqual(d.snapshot(),{cleanupUnverified:false});
  r.push('BF_SCREEN_OWNERSHIP_DIAGNOSTIC responsive cdp-transport\nBF_SCREEN_OWNERSHIP_DIAGNOSTIC fresh assertion\n');
  r.push('QA_OWNED_CLEANUP_FAILURE native-recovery native-wait-unavailable\n');
  assert.deepEqual(d.snapshot(),{screenFailure:{stage:'responsive',code:'cdp-transport'},cleanupFailure:{stage:'native-recovery',code:'native-wait-unavailable'},cleanupUnverified:false});
});


// The real release runner consumes the same bounded evidence parser.
const evidenceLaunch=n=>'QA_OWNED_BROWSER '+JSON.stringify({port:49000+n,browserPath:'/devtools/browser/11111111-2222-3333-4444-55555555555'+n});
const evidenceClean='QA_OWNED_CLEANUP PASS attempts=1 mode=graceful-windows-verified exactProfileBefore=0 terminated=0 remaining=0';
const finishReport='BODYFORGE_FINISH_SAVE_PASS '+JSON.stringify({assertions:49,completedCases:3,observations:{private:'not-retained'}});
const finishLines=['race','quota','conflict'].flatMap((name,i)=>[evidenceLaunch(i+1),evidenceClean,'QA_CASE_CLOSED '+name]).concat(finishReport);
const settingsReport='BODYFORGE_SETTINGS_RECOVERY_PASS '+JSON.stringify({checks:64,cases:3,widths:[320,360,390,428],origin:'private'});
const settingsFaults=['SettingsFaq','ProgressBackupPanel','OfflineReadinessPanel'].map((moduleName,i)=>
  'QA_OPTIONAL_FAULT_PROOF '+JSON.stringify({moduleName,intercepted:i===0?2:1,failed:i===0?2:1,successful:false}));
const settingsLines=[evidenceLaunch(1),...settingsFaults,evidenceClean,settingsReport];
const catalogReport='BODYFORGE_8_EXERCISE_CATALOG_E2E_PASS {"checks":52}';
function browserEvidence(kind,lines,errors=[]){
  const d=diagnosticsModule.createBrowserEvidence(kind),out=d.stream('stdout'),err=d.stream('stderr');
  const raw=lines.join('\r\n');
  for(let i=0;i<raw.length;i+=7)out.push(raw.slice(i,i+7));
  for(const e of errors)err.push(e+'\n');
  out.end();err.end();return d.snapshot();
}
test('release finish requires three distinct ordered launches, cleanups and cases plus complete result',()=>{
  const r=browserEvidence('finish-save',finishLines);
  assert.deepEqual(r,{pass:true,expectedBrowsers:3,launched:3,cleaned:3,closedCases:3,reports:1,checks:49});
  assert.equal(JSON.stringify(r).includes('private'),false);
});
test('one cleanup or an early success report cannot pass the three-case finish gate',()=>{
  assert.equal(browserEvidence('finish-save',finishLines.filter((_,i)=>i!==4)).pass,false);
  assert.equal(browserEvidence('finish-save',[...finishLines.slice(0,3),finishReport]).pass,false);
  assert.equal(browserEvidence('finish-save',[finishReport,...finishLines.slice(0,-1)]).pass,false);
});
test('finish rejects missing cases, wrong order, duplicate identities and duplicate reports',()=>{
  for(const lines of [
    finishLines.filter((_,i)=>i!==2),
    finishLines.map((l,i)=>i===2?'QA_CASE_CLOSED conflict':l),
    finishLines.map((l,i)=>i===3?evidenceLaunch(1):l),
    [...finishLines,finishReport],
    finishLines.map((l,i)=>i===9?finishReport.replace('"completedCases":3','"completedCases":1'):l),
    finishLines.map((l,i)=>i===9?finishReport.replace('"assertions":49','"assertions":48'):l),
  ])assert.equal(browserEvidence('finish-save',lines).pass,false);
});
test('settings gate checks all three failures and exact four viewport widths',()=>{
  assert.deepEqual(browserEvidence('settings-recovery',settingsLines),{pass:true,expectedBrowsers:1,launched:1,cleaned:1,closedCases:0,reports:1,checks:64,faultCases:3});
  for(const r of [
    settingsReport.replace('"cases":3','"cases":2'),
    settingsReport.replace('[320,360,390,428]','[320,360,390]'),
    settingsReport.replace('"checks":64','"checks":63'),
    settingsReport+' private',
  ])assert.equal(browserEvidence('settings-recovery',[...settingsLines.slice(0,-1),r]).pass,false);
});
test('settings rejects missing, repeated, incomplete or escaped optional-chunk fault evidence',()=>{
  for(const lines of [
    settingsLines.filter((_,i)=>i!==1),
    settingsLines.map((l,i)=>i===2?settingsFaults[0]:l),
    settingsLines.map((l,i)=>i===1?l.replace('"failed":2','"failed":1'):l),
    settingsLines.map((l,i)=>i===1?l.replace('"successful":false','"successful":true'):l),
    settingsLines.map((l,i)=>i===1?l.replace('"intercepted":2','"intercepted":9').replace('"failed":2','"failed":9'):l),
    [...settingsLines,settingsFaults[0]],
    [evidenceLaunch(1),evidenceClean,...settingsFaults,settingsReport],
  ])assert.equal(browserEvidence('settings-recovery',lines).pass,false);
});
test('catalog accepts the documented report-before-cleanup order but requires cleanup and coverage',()=>{
  const lines=[evidenceLaunch(1),catalogReport,evidenceClean];
  assert.equal(browserEvidence('exercise-catalog',lines).pass,true);
  assert.equal(browserEvidence('exercise-catalog',lines.slice(0,2)).pass,false);
  assert.equal(browserEvidence('exercise-catalog',lines.map(l=>l===catalogReport?catalogReport.replace('52','51'):l)).pass,false);
  assert.equal(browserEvidence('exercise-catalog',[...lines,evidenceClean]).pass,false);
});
test('cleanup substring lookalikes and reported failures never qualify',()=>{
  for(const c of [
    evidenceClean.replace('remaining=0','remaining=10'),
    evidenceClean.replace('remaining=0','remaining=0 private'),
    evidenceClean.replace('mode=graceful-windows-verified','mode=graceful-or-no-spawn'),
    evidenceClean.replace('terminated=0','terminated=1'),
    'prefix '+evidenceClean,
  ])assert.equal(browserEvidence('exercise-catalog',[evidenceLaunch(1),catalogReport,c]).pass,false);
  for(const error of ['QA_OWNED_PAGE_CLOSE FAIL private','QA_OWNED_CLEANUP FAIL private',
    'QA_OWNED_CLEANUP_FAILURE native-recovery native-receipt','BODYFORGE_8_EXERCISE_CATALOG_E2E_FAIL private']){
    const r=browserEvidence('exercise-catalog',[evidenceLaunch(1),catalogReport,evidenceClean],[error]);
    assert.equal(r.pass,false);assert.equal(r.reason,'reported-failure');assert.equal(JSON.stringify(r).includes('private'),false);
  }
});
test('evidence is line-framed, bounded, and cannot be assembled across stdout and stderr',()=>{
  const d=diagnosticsModule.createBrowserEvidence('exercise-catalog'),out=d.stream(),err=d.stream('stderr');
  out.push(evidenceLaunch(1)+'\nBODYFORGE_8_EXERCISE_');err.push('CATALOG_E2E_PASS {"checks":52}\n');
  out.push('\n'+evidenceClean+'\n');out.end();err.end();assert.equal(d.snapshot().pass,false);
  const lines=[evidenceLaunch(1),catalogReport,evidenceClean];
  assert.equal(browserEvidence('exercise-catalog',lines,['x'.repeat(5000)]).pass,true);
  assert.equal(browserEvidence('exercise-catalog',[...lines,catalogReport+' '.repeat(5000)]).reason,'oversized-evidence');
  assert.equal(browserEvidence('exercise-catalog',[evidenceLaunch(1),evidenceClean],[catalogReport]).pass,false);
  assert.throws(()=>diagnosticsModule.createBrowserEvidence('__proto__'));
});

// Source-mode regressions are mandatory but must not be confused with preview.
const sourceReports={
  journal:['BODYFORGE_JOURNAL_PASS',{assertions:189,crashes:3,queueOnly:false,observations:{
    identityRecovery:{distinct:true,walletUnchanged:true,mirrorReplay:true},queue:{workouts:1,xp:185,coins:65},
    'prelock-reload':{floor:1},'prelock-close':{floor:1},'prelock-crash':{floor:1},beforePrimary:{repetitions:20}}}],
  'dedup-recovery':['BODYFORGE_DEDUP_RECOVERY_PASS',{assertions:42,crashes:0,queueOnly:false,observations:{
    dedupRecovery:{fixtureWorkouts:65,visibleHistory:60,actualIndexedDB:true,actualReloads:2,explicitBackupRestore:true,cameraInvoked:false},
    hotDedupRecovery:{nativeStorageEvent:true,emptyJournals:true,recoveredView:{reason:'reward-identities'}}}}],
  multitab:['BODYFORGE_MULTITAB_PASS',{assertions:47,observations:{
    explicitReconciliation:{bothWritesFailed:true,changedReviewRefused:true,exactWalletPreserved:true,normalSavingResumed:true},
    publication:{retriedOnce:true,exactWalletWrites:true},
    criticalSection:{resultA:{status:'saved',revision:'PRIVATE-QA'},resultB:{status:'conflict'},staleWallet:{reads:2,writes:0},finalCoins:110,backupCoins:100},
    lifecycle:{abortResult:{status:'cancelled'},navigationPreserved:true,unsupportedPreserved:true},
    ui:Object.fromEntries(['realStorageEvent','queuedLatestCancelled','queuedPageReloadCancelled','queuedPageCloseCancelled',
      'supersededSnapshotPreserved','purchaseTimeoutRetryOnce','recoveryProtected','unsupportedMutationRefused'].map(k=>[k,true]))}}],
};
const sourceLine=(kind,value=sourceReports[kind][1])=>sourceReports[kind][0]+' '+JSON.stringify(value);
const sourceNetwork='QA_RESILIENCE_NETWORK_PROOF {"externalRequests":0,"guardFailed":false,"syntheticPose":true}';
const sourceResilience='BODYFORGE_RESILIENCE_E2E_PASS assertions=73';
test('source regressions accept only full reports followed by verified cleanup',()=>{
  for(const kind of Object.keys(sourceReports)){
    const r=browserEvidence(kind,[evidenceLaunch(1),sourceLine(kind),evidenceClean]);
    assert.equal(r.pass,true);assert.equal(r.checks,sourceReports[kind][1].assertions);
    assert.equal(JSON.stringify(r).includes('PRIVATE-QA'),false);
    assert.equal(r.crashes,sourceReports[kind][1].crashes);
  }
  assert.deepEqual(browserEvidence('resilience',[evidenceLaunch(1),sourceNetwork,sourceResilience,evidenceClean]),
    {pass:true,expectedBrowsers:1,launched:1,cleaned:1,closedCases:0,reports:1,checks:73,networkProofs:1});
});
test('source reports reject reduced coverage, wrong order, cleanup omissions and wrong streams',()=>{
  for(const kind of Object.keys(sourceReports)){
    const l=sourceLine(kind),value=sourceReports[kind][1];
    for(const lines of [[evidenceLaunch(1),l],[evidenceLaunch(1),evidenceClean,l],[l,evidenceLaunch(1),evidenceClean],
      [evidenceLaunch(1),l,l,evidenceClean],[evidenceLaunch(1),sourceLine(kind,{...value,assertions:value.assertions-1}),evidenceClean],
      [evidenceLaunch(1),l,evidenceClean,evidenceClean]])assert.equal(browserEvidence(kind,lines).pass,false);
    assert.equal(browserEvidence(kind,[evidenceLaunch(1),evidenceClean],[l]).pass,false);
  }
});
test('journal modes and the expected three real renderer crashes cannot be substituted',()=>{
  for(const kind of ['journal','dedup-recovery']){
    const v=sourceReports[kind][1];
    for(const change of [{crashes:v.crashes+1},{queueOnly:true},{queueOnly:undefined},{crashes:undefined},{observations:{}}])
      assert.equal(browserEvidence(kind,[evidenceLaunch(1),sourceLine(kind,{...v,...change}),evidenceClean]).pass,false);
  }
  assert.equal(browserEvidence('journal',[evidenceLaunch(1),sourceLine('dedup-recovery'),evidenceClean]).pass,false);
});
test('semantic source observations are required beyond assertion count',()=>{
  for(const [kind,mutate] of [
    ['journal',v=>{v.observations.queue.coins=130;}],
    ['dedup-recovery',v=>{v.observations.dedupRecovery.cameraInvoked=true;}],
    ['multitab',v=>{v.observations.ui.purchaseTimeoutRetryOnce=false;}],
    ['multitab',v=>{v.observations.criticalSection.resultB.status='saved';}],
    ['multitab',v=>{delete v.observations.criticalSection.staleWallet;}],
    ['multitab',v=>{v.observations.criticalSection.staleWallet.writes=1;}],
    ['multitab',v=>{delete v.observations.publication;}],
    ['multitab',v=>{delete v.observations.explicitReconciliation;}],
  ]){
    const value=structuredClone(sourceReports[kind][1]);mutate(value);
    assert.equal(browserEvidence(kind,[evidenceLaunch(1),sourceLine(kind,value),evidenceClean]).pass,false);
  }
});
test('resilience requires exact local-only proof and rejects external requests or incomplete reports',()=>{
  for(const lines of [
    [evidenceLaunch(1),sourceResilience,evidenceClean],
    [evidenceLaunch(1),sourceResilience,sourceNetwork,evidenceClean],
    [evidenceLaunch(1),sourceNetwork,sourceNetwork,sourceResilience,evidenceClean],
    [evidenceLaunch(1),sourceNetwork.replace('"externalRequests":0','"externalRequests":1'),sourceResilience,evidenceClean],
    [evidenceLaunch(1),sourceNetwork.replace('"guardFailed":false','"guardFailed":true'),sourceResilience,evidenceClean],
    [evidenceLaunch(1),sourceNetwork.replace('"syntheticPose":true','"syntheticPose":false'),sourceResilience,evidenceClean],
    [evidenceLaunch(1),sourceNetwork,sourceResilience.replace('73','72'),evidenceClean],
    [evidenceLaunch(1),sourceNetwork,sourceResilience+' extra',evidenceClean],
    [evidenceLaunch(1),sourceNetwork,'QA_RESILIENCE_REMOTE_BLOCKED pose-runtime',sourceResilience,evidenceClean],
    [evidenceLaunch(1),sourceNetwork,sourceResilience],
  ])assert.equal(browserEvidence('resilience',lines).pass,false);
});

// BF-201/BF-202/BF-702: these formerly standalone production regressions
// must provide their own complete, ordered evidence and verified cleanup.
const cameraGateReports=[
  ['camera-lifecycle','BODYFORGE_CAMERA_LIFECYCLE_PASS','BODYFORGE_CAMERA_LIFECYCLE_FAIL',{checks:41},true,41],
  ['camera-frame-zoom','BODYFORGE_CAMERA_FRAME_GATE_PASS','BODYFORGE_CAMERA_FRAME_GATE_FAIL',{checks:31},true,31],
  ['exercise-motion','BODYFORGE_ALL_MOTION_E2E_PASS','BODYFORGE_ALL_MOTION_E2E_FAIL',
    {modes:8,completed:2,evidence:'synthetic landmarks and fake browser camera'},false,8],
];
function cameraGateLines(spec,body=spec[3]){
  const report=spec[1]+' '+JSON.stringify(body);
  return spec[4]?[evidenceLaunch(1),report,evidenceClean]:[evidenceLaunch(1),evidenceClean,report];
}
test('camera and motion gates accept their actual complete report and cleanup order',()=>{
  for(const spec of cameraGateReports){
    const r=browserEvidence(spec[0],cameraGateLines(spec));
    assert.deepEqual(r,{pass:true,expectedBrowsers:1,launched:1,cleaned:1,closedCases:0,reports:1,checks:spec[5]});
  }
});
test('camera gates reject reduced coverage, bad types and report shape',()=>{
  for(const spec of cameraGateReports.slice(0,2)){
    for(const body of [{checks:spec[5]-1},{checks:String(spec[5])},{checks:spec[5]+.5},{checks:100001},{},null,
      {checks:spec[5],private:'not-retained'}])
      assert.equal(browserEvidence(spec[0],cameraGateLines(spec,body)).pass,false);
  }
});
test('motion gate requires exactly eight modes and two completed synthetic workouts',()=>{
  const spec=cameraGateReports[2];
  for(const change of [{modes:1},{modes:9},{modes:'8'},{completed:1},{completed:3},{completed:'2'},
    {evidence:'human accuracy'},{evidence:undefined},{private:'not-retained'}])
    assert.equal(browserEvidence(spec[0],cameraGateLines(spec,{...spec[3],...change})).pass,false);
  assert.equal(browserEvidence(spec[0],cameraGateLines(spec).map(l=>l.replace('BODYFORGE_ALL_MOTION_E2E_PASS','BODYFORGE_SINGLE_MOTION_E2E_PASS'))).pass,false);
});
test('camera release evidence fails closed on missing cleanup, wrong order, duplicates and failure reports',()=>{
  for(const spec of cameraGateReports){
    const lines=cameraGateLines(spec);
    const report=lines.find(l=>l.startsWith(spec[1]));
    for(const bad of [
      lines.filter(l=>l!==evidenceClean),lines.filter(l=>l!==report),lines.slice(1),
      [lines[0],lines[2],lines[1]],[...lines,report],[...lines,evidenceClean],
      lines.map(l=>l===evidenceClean?l.replace('remaining=0','remaining=10'):l),
      lines.map(l=>l===report?'prefix '+l:l),lines.map(l=>l===report?l+' extra':l),
    ])assert.equal(browserEvidence(spec[0],bad).pass,false);
    for(const failure of [spec[2]+' private','QA_OWNED_CLEANUP FAIL private','QA_OWNED_CLEANUP_FAILURE native-recovery native-receipt']){
      const r=browserEvidence(spec[0],lines,[failure]);
      assert.equal(r.pass,false);assert.equal(r.reason,'reported-failure');
      assert.equal(JSON.stringify(r).includes('private'),false);
    }
    assert.equal(browserEvidence(spec[0],lines.filter(l=>l!==report),[report]).pass,false);
  }
});
test('motion cleanup uncertainty cannot be masked by a completed report',()=>{
  const spec=cameraGateReports[2];
  const r=browserEvidence(spec[0],cameraGateLines(spec),['BF_MOTION_CLEANUP_UNVERIFIED']);
  assert.equal(r.pass,false);
  assert.equal(r.reason,'reported-failure');
});



test('same-origin cutover gate requires compiled main entry and portable read-only recovery after loss',()=>{
  const kind='same-origin-cutover';
  const proof={assertions:318,compiledSource:true,compiledCutover:true,exactStaging:true,staleSourceBlocked:true,
    actualActivationAbort:true,explicitResume:true,mainEntryV3Routing:true,staleWriterBlocked:true,noDualWrite:true,
    legacyDriftBlocked:true,missingMarkerBlocked:true,missingTargetBlocked:true,foreignAuthorityBlocked:true,
    mainEntryNoAutoMigration:true,mainEntryWorkerFence:true,mainEntryLostBindingBlocked:true,
    portableRecoveryDownloaded:true,recoveryReadAfterLoss:true,staleRecoveryUnknown:true,tamperedRecoveryRejected:true,recoveryNoWrites:true,
    liveLegacyStagedFence:true,liveLegacyActiveFence:true,realWorkerLifecycle:true,lateOfflineRegistrationBlocked:true,
    realCachedEntryBlocked:true,reopenAfterWorkerRelease:true,productionRouting:true,physicalCamera:false};
  const line=body=>'BODYFORGE_SAME_ORIGIN_CUTOVER_PASS '+JSON.stringify(body);
  const lines=[evidenceLaunch(1),line(proof),evidenceClean];
  assert.deepEqual(browserEvidence(kind,lines),
    {pass:true,expectedBrowsers:1,launched:1,cleaned:1,closedCases:0,reports:1,checks:318});
  for(const key of Object.keys(proof)){
    const changed={...proof,[key]:typeof proof[key]==='boolean'?!proof[key]:317};
    assert.equal(browserEvidence(kind,[lines[0],line(changed),lines[2]]).pass,false);
    const omitted={...proof};delete omitted[key];
    assert.equal(browserEvidence(kind,[lines[0],line(omitted),lines[2]]).pass,false);
  }
  for(const bad of [lines.slice(0,2),lines.slice(1),[lines[0],lines[2],lines[1]],[...lines,lines[1]],
    [lines[0],lines[1],evidenceClean.replace('remaining=0','remaining=1')]]){
    assert.equal(browserEvidence(kind,bad).pass,false);
  }
});

test('recovery anchor gate requires real CAS, abort, loss and one reservation without wallet activation',()=>{
  const kind='recovery-anchor';
  const proof={assertions:59,actualIndexedDB:true,exactLiveCheckpoint:true,sealRace:true,strictAbort:true,
    revokeBeforeSyntheticWrite:true,staleCheckpointBlocked:true,actualTargetDeletion:true,oneReservation:true,
    corruptionPreserved:true,walletRecreated:false,productionRouting:false,physicalCamera:false};
  const line=body=>'BODYFORGE_RECOVERY_ANCHOR_PASS '+JSON.stringify(body);
  const lines=[evidenceLaunch(1),line(proof),evidenceClean];
  assert.deepEqual(browserEvidence(kind,lines),
    {pass:true,expectedBrowsers:1,launched:1,cleaned:1,closedCases:0,reports:1,checks:59});
  for(const key of Object.keys(proof)){
    const changed={...proof,[key]:typeof proof[key]==='boolean'?!proof[key]:58};
    assert.equal(browserEvidence(kind,[lines[0],line(changed),lines[2]]).pass,false);
    const omitted={...proof};delete omitted[key];
    assert.equal(browserEvidence(kind,[lines[0],line(omitted),lines[2]]).pass,false);
  }
  for(const bad of [lines.slice(0,2),lines.slice(1),[lines[0],lines[2],lines[1]],[...lines,lines[1]],
    [lines[0],lines[1],evidenceClean.replace('remaining=0','remaining=1')],
    [lines[0],line({...proof,unknown:true}),lines[2]],
    [lines[0],lines[1],'BODYFORGE_RECOVERY_ANCHOR_FAIL synthetic',lines[2]]]){
    assert.equal(browserEvidence(kind,bad).pass,false);
  }
});

test('compiled pilot gate requires isolated origins, stale transaction refusal and durable receiver reservation',()=>{
  const kind='compiled-pilot';
  const proof={assertions:251,compiledSource:true,compiledPilot:true,isolatedOrigins:5,
    exactLegacyTransfer:true,explicitOpen:true,noEmptyBootstrap:true,oldWriterIsolated:true,staleTabConflict:true,
    exactCandidateTransfer:true,foreignWalletBlocked:true,corruptionBlocked:true,freshResetBlocked:true,noOfflineRegistration:true,
    sealedSource:true,sealedStaleWriteBlocked:true,targetBound:true,exactHandover:true,onwardRecovery:true,sealedReexport:true,
    receiverReservedBeforeSeal:true,reservationReceiptBound:true,reservationReload:true,wrongTokenBlocked:true,
    productionRouting:false,physicalCamera:false};
  const line=body=>'BODYFORGE_COMPILED_PILOT_PASS '+JSON.stringify(body);
  const lines=[evidenceLaunch(1),line(proof),evidenceClean];
  assert.deepEqual(browserEvidence(kind,lines),
    {pass:true,expectedBrowsers:1,launched:1,cleaned:1,closedCases:0,reports:1,checks:251});
  for(const changed of [{assertions:250},{compiledSource:false},{compiledPilot:false},{isolatedOrigins:3},
    {exactLegacyTransfer:false},{explicitOpen:false},{noEmptyBootstrap:false},{oldWriterIsolated:false},
    {staleTabConflict:false},{exactCandidateTransfer:false},{foreignWalletBlocked:false},{corruptionBlocked:false},
    {freshResetBlocked:false},{noOfflineRegistration:false},{sealedSource:false},{sealedStaleWriteBlocked:false},
    {targetBound:false},{exactHandover:false},{onwardRecovery:false},{sealedReexport:false},
    {receiverReservedBeforeSeal:false},{reservationReceiptBound:false},{reservationReload:false},{wrongTokenBlocked:false},
    {productionRouting:true},{physicalCamera:true},{unknown:true}]){
    assert.equal(browserEvidence(kind,[lines[0],line({...proof,...changed}),lines[2]]).pass,false);
  }
  for(const bad of [lines.slice(0,2),lines.slice(1),[lines[0],lines[2],lines[1]],[...lines,lines[1]],
    [lines[0],lines[1],evidenceClean.replace('remaining=0','remaining=1')]]){
    assert.equal(browserEvidence(kind,bad).pass,false);
  }
});

test('legacy transfer gate requires exact source, explicit copy and no activation',()=>{
  const kind='legacy-transfer';
  const proof={assertions:55,sourceExportUi:true,targetImportUi:true,exactSource:true,inertAuxiliary:true,
    tamperReject:true,evidenceOnly:true,cancelNoWrites:true,existingDestinationFence:true,independentReopen:true,
    readAbsentNoCreate:true,productionRouting:false,physicalCamera:false};
  const line=body=>'BODYFORGE_LEGACY_TRANSFER_PASS '+JSON.stringify(body);
  const lines=[evidenceLaunch(1),line(proof),evidenceClean];
  assert.deepEqual(browserEvidence(kind,lines),
    {pass:true,expectedBrowsers:1,launched:1,cleaned:1,closedCases:0,reports:1,checks:55});
  for(const changed of [{assertions:54},{sourceExportUi:false},{targetImportUi:false},{exactSource:false},
    {inertAuxiliary:false},{tamperReject:false},{evidenceOnly:false},{cancelNoWrites:false},
    {existingDestinationFence:false},{independentReopen:false},{readAbsentNoCreate:false},
    {productionRouting:true},{physicalCamera:true},{unknown:true}]){
    assert.equal(browserEvidence(kind,[lines[0],line({...proof,...changed}),lines[2]]).pass,false);
  }
  for(const bad of [lines.slice(0,2),lines.slice(1),[lines[0],lines[2],lines[1]],[...lines,lines[1]],
    [lines[0],lines[1],evidenceClean.replace('remaining=0','remaining=1')]]){
    assert.equal(browserEvidence(kind,bad).pass,false);
  }
});

test('transaction candidate release gate requires isolated IndexedDB evidence and verified cleanup',()=>{
  const kind='profile-transaction-candidate';
  const proof={assertions:824,competingPairs:30,strictAbort:true,readbackFault:true,aba:true,
    actualIndexedDB:true,legacyHistory:65,migrationCopy:true,preparedBinding:true,sharedAppView:true,
    syntheticWorkout:true,settlementAbortRetry:true,partitionedRecords:true,partitionedPairs:10,longHistory:1024,
    exactCopyRestore:true,candidateCopyUi:true,preparationParking:true,preparationCapacity:32,
    lateParkedSettlement:true,parkedCopy:true,packedRows:true,packedPairs:10,packedHistory:1024,packedCopyUi:true,
    productionRouting:false,physicalCamera:false};
  const line=body=>'BODYFORGE_PROFILE_TRANSACTION_CANDIDATE_PASS '+JSON.stringify(body);
  const lines=[evidenceLaunch(1),line(proof),evidenceClean];
  assert.deepEqual(browserEvidence(kind,lines),
    {pass:true,expectedBrowsers:1,launched:1,cleaned:1,closedCases:0,reports:1,checks:824});
  for(const changed of [{assertions:823},{competingPairs:29},{strictAbort:false},{readbackFault:false},
    {aba:false},{actualIndexedDB:false},{legacyHistory:64},{migrationCopy:undefined},
    {preparedBinding:false},{sharedAppView:false},{syntheticWorkout:false},{settlementAbortRetry:false},
    {partitionedRecords:false},{partitionedPairs:9},{longHistory:1023},{exactCopyRestore:false},{candidateCopyUi:false},
    {preparationParking:false},{preparationCapacity:31},{lateParkedSettlement:false},{parkedCopy:false},
    {packedRows:false},{packedPairs:9},{packedHistory:1023},{packedCopyUi:false},
    {productionRouting:true},{physicalCamera:true},{private:'not-retained'}]){
    assert.equal(browserEvidence(kind,[lines[0],line({...proof,...changed}),lines[2]]).pass,false);
  }
  for(const bad of [lines.slice(0,2),lines.slice(1),[lines[0],lines[2],lines[1]],
    [...lines,lines[1]],[...lines,evidenceClean],
    [lines[0],lines[1],evidenceClean.replace('remaining=0','remaining=1')]]){
    assert.equal(browserEvidence(kind,bad).pass,false);
  }
  assert.equal(browserEvidence(kind,[lines[0],lines[2]],[lines[1]]).pass,false);
  assert.equal(browserEvidence(kind,lines,['BODYFORGE_PROFILE_TRANSACTION_CANDIDATE_FAIL private']).pass,false);
});

test('screen diagnostics retain only bounded transport details and the first failure',()=>{
  const d=createRecoveryDiagnostics(),out=d.stream(),err=d.stream();
  out.push('BF_SCREEN_OWNERSHIP_DIAGNOSTIC responsive-ax cdp-transport timeout Runtime.');
  err.push('BF_SCREEN_OWNERSHIP_DIAGNOSTIC responsive cdp-transport timeout Private.secret 390 4\n');
  out.push('evaluate 390 83\r\n');
  err.push('BF_SCREEN_OWNERSHIP_DIAGNOSTIC responsive-keyboard cdp-transport protocol Input.dispatchKeyEvent 320 99\n');
  const expected={screenFailure:{stage:'responsive-ax',code:'cdp-transport',transport:{kind:'timeout',method:'Runtime.evaluate',width:390,checks:83}},cleanupUnverified:false};
  const copy=d.snapshot();copy.screenFailure.transport.method='private';
  assert.deepEqual(d.snapshot(),expected);
});
test('screen diagnostics reject invalid or private transport tokens',()=>{
  for(const suffix of ['timeout Runtime.evaluate 999 1','timeout Runtime.evaluate 390 10000',
    'private Runtime.evaluate 390 1','timeout Runtime.evaluate 390 1 private',
    'timeout Private.secret 390 1','timeout Runtime.evaluate 390 -1']){
    const d=createRecoveryDiagnostics(),s=d.stream();
    s.push('BF_SCREEN_OWNERSHIP_DIAGNOSTIC responsive cdp-transport '+suffix+'\n');
    assert.deepEqual(d.snapshot(),{cleanupUnverified:false});
  }
  const d=createRecoveryDiagnostics(),s=d.stream();
  s.push('BF_SCREEN_OWNERSHIP_DIAGNOSTIC date-keyboard readiness-timeout\n');
  assert.deepEqual(d.snapshot(),{screenFailure:{stage:'date-keyboard',code:'readiness-timeout'},cleanupUnverified:false});
  for(const kind of ['send','protocol']){
    const a=createRecoveryDiagnostics(),b=a.stream();
    b.push('BF_SCREEN_OWNERSHIP_DIAGNOSTIC short-rail cdp-transport '+kind+' Input.dispatchKeyEvent 741 20\n');
    assert.deepEqual(a.snapshot().screenFailure.transport,{kind,method:'Input.dispatchKeyEvent',width:741,checks:20});
  }
});
test('preserves bounded screen foreground transport diagnostics',()=>{
  const diagnostics=createRecoveryDiagnostics(), err=diagnostics.stream();
  err.push('BF_SCREEN_OWNERSHIP_DIAGNOSTIC responsive cdp-transport timeout Page.bringToFront 390 4\n');
  err.end();
  assert.equal(diagnostics.snapshot().screenFailure?.transport?.method, 'Page.bringToFront');
});

const multitabDiagnostic = 'BF_MULTITAB_RACE_STATUS saved saved';
const readMultitabSnapshot = (inputs, options = {captureMultitab:true}) => {
  const d=createRecoveryDiagnostics(options);
  for(const [ch,chunks] of inputs) {
    const s=d.stream(ch); for(const chunk of chunks) s.push(chunk); s.end();
  }
  return d.snapshot();
};
test('marker emits only allowlisted status enums',()=>{
  let converted=false;
  const unexpected={toString(){converted=true;return 'PRIVATE_FIXTURE';}};
  assert.equal(diagnosticsModule.multitabStatusMarker({status:unexpected,revision:'DO NOT RETAIN'},undefined),'BF_MULTITAB_RACE_STATUS other missing');
  assert.equal(converted,false);
  assert.equal(diagnosticsModule.multitabStatusMarker({status:'cancelled'},{status:'conflict'}),'BF_MULTITAB_RACE_STATUS cancelled conflict');
});
test('stdout split frames plus CRLF parsed; first typed record wins',()=>{
  const val=readMultitabSnapshot([['stdout',[multitabDiagnostic.slice(0,15),multitabDiagnostic.slice(15)+'\r','\nBF_MULTITAB_RACE_STATUS conflict saved\n']]]);
  assert.deepEqual(val.multitabRace,{first:'saved',second:'saved'});
});
test('unscoped, stderr, malformed, overlong, and arbitrary data are discarded',()=>{
  assert.equal(readMultitabSnapshot([['stdout',[multitabDiagnostic]]],{}).multitabRace,undefined);
  assert.equal(readMultitabSnapshot([['stderr',[multitabDiagnostic]]]).multitabRace,undefined);
  assert.equal(readMultitabSnapshot([['stdout',[multitabDiagnostic+' PRIVATE_FIXTURE\nBF_MULTITAB_RACE_STATUS saved garbage\n'+multitabDiagnostic+'x'.repeat(650)+'\n']]]).multitabRace,undefined);
});

test('offline browser diagnostics accept only a known gate, stage and code', () => {
  const diagnostics = createRecoveryDiagnostics();
  const stream = diagnostics.stream('stderr');
  stream.push('BF604_BROWSER_DIAGNOSTIC pose-egress install cdp-transport\n');
  stream.push('BF604_BROWSER_DIAGNOSTIC offline-shell install cdp-transport extra-data\n');
  stream.push('BF604_BROWSER_DIAGNOSTIC pose-egress ocular-');
  stream.push('fallback cdp-transport\r\n');
  stream.push('BF604_BROWSER_DIAGNOSTIC offline-shell install assertion\n');
  stream.end();
  assert.deepEqual(diagnostics.snapshot().offlineBrowserFailure,
    { gate: 'pose-egress', stage: 'ocular-fallback', code: 'cdp-transport' });
});
