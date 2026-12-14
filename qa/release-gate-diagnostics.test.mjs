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
test('compiled pilot retains the first typed transport failure from stderr only',()=>{
  const d=createRecoveryDiagnostics({capturePilotTransport:true}),out=d.stream(),err=d.stream('stderr');
  out.push('BF_PILOT_TRANSPORT QA_CDP_TIMEOUT Page.navigate\n');
  err.push('BF_PILOT_TRANSPORT QA_CDP_TIMEOUT Private.Operation\n');
  err.push('BF_PILOT_TRANSPORT QA_CDP_TIMEOUT Runtime.eval');
  err.push('uate\r\nBF_PILOT_TRANSPORT QA_CDP_CLOSED\n');
  assert.deepEqual(d.snapshot().pilotTransportFailure,{code:'QA_CDP_TIMEOUT',method:'Runtime.evaluate'});
  const other=createRecoveryDiagnostics();
  other.stream('stderr').push('BF_PILOT_TRANSPORT QA_CDP_TIMEOUT Runtime.evaluate\n');
  assert.equal(other.snapshot().pilotTransportFailure,undefined);
});
test('pilot transport marker excludes payloads and distinguishes opening from a command timeout',()=>{
  const marker=diagnosticsModule.pilotTransportMarker;
  assert.equal(marker({code:'QA_CDP_OPEN_TIMEOUT',message:'private endpoint'}),'BF_PILOT_TRANSPORT QA_CDP_OPEN_TIMEOUT');
  assert.equal(marker({code:'QA_CDP_TIMEOUT',method:'Fetch.fulfillRequest',params:{private:'payload'}}),
    'BF_PILOT_TRANSPORT QA_CDP_TIMEOUT Fetch.fulfillRequest');
  assert.equal(marker({code:'QA_CDP_TIMEOUT',method:'Runtime.evaluate\nBF_PILOT_TRANSPORT QA_CDP_SEND'}),null);
  assert.equal(marker({code:'UNKNOWN',method:'Page.navigate'}),null);
  assert.equal(marker({code:'QA_CDP_TIMEOUT'}),null);
  assert.equal(marker(null),null);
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
const arithmeticProof={typedReason:true,unchangedWallet:true,reload:true,export:true,durableOriginal:true};
const quotaRetryProof={staleStatusObserved:true,blockedUntilLockReleased:true,denialObserved:true,originalsUnchanged:true,settledBeforeQuotaRelease:true};
const finishReport='BODYFORGE_FINISH_SAVE_PASS '+JSON.stringify({assertions:68,completedCases:4,observations:{private:'not-retained',arithmetic:arithmeticProof,quotaRetry:quotaRetryProof}});
const finishLines=['race','quota','conflict','arithmetic'].flatMap((name,i)=>[evidenceLaunch(i+1),evidenceClean,'QA_CASE_CLOSED '+name]).concat(finishReport);
const settingsReport='BODYFORGE_SETTINGS_RECOVERY_PASS '+JSON.stringify({checks:64,cases:3,widths:[320,360,390,428],origin:'private'});
const settingsFaults=['SettingsFaq','ProgressBackupPanel','OfflineReadinessPanel'].map((moduleName,i)=>
  'QA_OPTIONAL_FAULT_PROOF '+JSON.stringify({moduleName,intercepted:i===0?2:1,failed:i===0?2:1,successful:false}));
const settingsLines=[evidenceLaunch(1),...settingsFaults,evidenceClean,settingsReport];
const catalogReport='BODYFORGE_8_EXERCISE_CATALOG_E2E_PASS {"checks":52}';
function browserEvidence(kind,lines,errors=[],expectedBuild){
  const d=diagnosticsModule.createBrowserEvidence(kind,expectedBuild),out=d.stream('stdout'),err=d.stream('stderr');
  const raw=lines.join('\r\n');
  for(let i=0;i<raw.length;i+=7)out.push(raw.slice(i,i+7));
  for(const e of errors)err.push(e+'\n');
  out.end();err.end();return d.snapshot();
}
test('screen content diagnostics keep only the first typed stderr failure',()=>{
  const d=createRecoveryDiagnostics(),out=d.stream('stdout'),err=d.stream('stderr');
  out.push('BF_SCREEN_CONTENT_FAIL avatar assertion 25\n');
  err.push('BF_SCREEN_CONTENT_FAIL unknown assertion 25\nBF_SCREEN_CONTENT_FAIL avatar private-path 25\n');
  err.push('BF_SCREEN_CONTENT_FAIL avatar assertion 25 private-canary\nBF_SCREEN_CONTENT_FAIL avatar assertion 10000\n');
  assert.deepEqual(d.snapshot(),{cleanupUnverified:false});
  err.push('BF_SCREEN_CONTENT_FAIL activity-language-exact readiness-');
  err.push('timeout 64\r\nBF_SCREEN_CONTENT_FAIL avatar assertion 25\n');
  err.end();out.end();
  const copy=d.snapshot();copy.screenContentFailure.code='modified';
  assert.deepEqual(d.snapshot(),{screenContentFailure:{stage:'activity-language-exact',code:'readiness-timeout',checks:64},cleanupUnverified:false});
  assert.equal(diagnosticsModule.screenContentFailureCode({code:'QA_CDP_TIMEOUT'}),'cdp-timeout');
  assert.equal(diagnosticsModule.screenContentFailureCode({code:'QA_SCREEN_READINESS_TIMEOUT'}),'readiness-timeout');
  assert.equal(diagnosticsModule.screenContentFailureCode({code:'QA_SCREEN_EVALUATION'}),'page-evaluation');
  assert.equal(diagnosticsModule.screenContentFailureCode({code:'ERR_ASSERTION'}),'assertion');
  assert.equal(diagnosticsModule.screenContentFailureCode(Error('private timeout canary')),'unclassified');
});

test('screen content requires complete typed evidence after verified browser cleanup',()=>{
  const marker='BF_SCREEN_CONTENT_PASS';
  const proof={checks:142,visual:'not-requested',profileBytesUnchanged:true,manualSteps:4321,savedReps:20,avatar:'cc0'};
  const report=p=>marker+' '+JSON.stringify(p);
  const lines=[evidenceLaunch(1),evidenceClean,report(proof)];
  assert.deepEqual(browserEvidence('screen-content',lines),{pass:true,expectedBrowsers:1,launched:1,cleaned:1,closedCases:0,reports:1,checks:142});
  for(const bad of [{checks:141},{visual:'captured'},{profileBytesUnchanged:false},{manualSteps:0},{savedReps:19},{avatar:'fallback'},{private:'canary'}])
    assert.equal(browserEvidence('screen-content',[...lines.slice(0,2),report({...proof,...bad})]).pass,false);
  for(const invalid of [[lines[0],lines[2]],[lines[0],lines[2],lines[1]],[...lines,lines[2]],[lines[0],lines[1],marker]])
    assert.equal(browserEvidence('screen-content',invalid).pass,false);
  assert.equal(browserEvidence('screen-content',lines,['BF_SCREEN_CONTENT_FAIL avatar assertion 25']).pass,false);
  assert.equal(browserEvidence('screen-content',lines,['BF_SCREEN_CONTENT_CLEANUP_UNVERIFIED']).pass,false);
});
test('release finish requires four distinct ordered launches, cleanups and cases plus complete result',()=>{
  const r=browserEvidence('finish-save',finishLines);
  assert.deepEqual(r,{pass:true,expectedBrowsers:4,launched:4,cleaned:4,closedCases:4,reports:1,checks:68});
  assert.equal(JSON.stringify(r).includes('private'),false);
});
test('one cleanup or an early success report cannot pass the four-case finish gate',()=>{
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
    finishLines.map((l,i)=>i===12?finishReport.replace('"completedCases":4','"completedCases":3'):l),
    finishLines.map((l,i)=>i===12?finishReport.replace('"assertions":68','"assertions":67'):l),
  ])assert.equal(browserEvidence('finish-save',lines).pass,false);
});
test('finish refuses the old three-case proof and missing or false arithmetic evidence',()=>{
  const old='BODYFORGE_FINISH_SAVE_PASS '+JSON.stringify({assertions:49,completedCases:3,observations:{}});
  assert.equal(browserEvidence('finish-save',[...finishLines.slice(0,9),old]).pass,false);
  for(const key of Object.keys(arithmeticProof)){
    for(const value of [false,null,undefined]){
      const report='BODYFORGE_FINISH_SAVE_PASS '+JSON.stringify({assertions:68,completedCases:4,observations:{arithmetic:{...arithmeticProof,[key]:value},quotaRetry:quotaRetryProof}});
      assert.equal(browserEvidence('finish-save',[...finishLines.slice(0,-1),report]).pass,false);
    }
  }
});
test('finish gate rejects absent or incomplete quota retry settlement evidence',()=>{
  const report=quotaRetry=>'BODYFORGE_FINISH_SAVE_PASS '+JSON.stringify({assertions:68,completedCases:4,observations:{arithmetic:arithmeticProof,quotaRetry}});
  const prefix=finishLines.slice(0,-1);
  assert.equal(browserEvidence('finish-save',[...prefix,report(undefined)]).pass,false);
  for(const key of Object.keys(quotaRetryProof)){
    for(const value of [false,null,undefined,'true']){
      assert.equal(browserEvidence('finish-save',[...prefix,report({...quotaRetryProof,[key]:value})]).pass,false);
    }
  }
  assert.equal(browserEvidence('finish-save',[...prefix,report({...quotaRetryProof,private:'canary'})]).pass,false);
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
  journal:['BODYFORGE_JOURNAL_PASS',{assertions:221,crashes:3,queueOnly:false,observations:{
    identityRecovery:{originals:6,calendarOriginals:2,distinct:true,walletUnchanged:true,mirrorReplay:true},queue:{workouts:1,xp:185,coins:65},
    'prelock-reload':{floor:1},'prelock-close':{floor:1},'prelock-crash':{floor:1},beforePrimary:{repetitions:20},
    afterPrimary:{explicitReview:true,cancelPreserved:true,walletBytesPreserved:true,receiptVerified:true,journalSettled:true,exactReload:true},
    recoveryLoading:{heldModule:true,readableStatus:true},
    pendingReview:{cancelPreserved:true,changedBackupRefused:true,receiptOnly:true,sameDocument:true,pendingIdentityPreserved:true,oneReward:true,keyboardReview:true,keyboardCancel:true,refusedFocus:true,liveStatus:true}}}],
  'dedup-recovery':['BODYFORGE_DEDUP_RECOVERY_PASS',{assertions:42,crashes:0,queueOnly:false,observations:{
    dedupRecovery:{fixtureWorkouts:65,visibleHistory:60,actualIndexedDB:true,actualReloads:2,explicitBackupRestore:true,cameraInvoked:false},
    hotDedupRecovery:{nativeStorageEvent:true,emptyJournals:true,recoveredView:{reason:'reward-identities'}}}}],
  multitab:['BODYFORGE_MULTITAB_PASS',{assertions:56,observations:{
    ownedWriteFailure:{failed:true,noReplay:true,released:true,walletUnchanged:true},
    damagedReconciliation:{blockedBeforeReview:true,changedBackupRefused:true,confirmationReadOnlyWallet:true,explicitRestoreQuarantined:true},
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
    ['journal',v=>{delete v.observations.identityRecovery.calendarOriginals;}],
    ['journal',v=>{v.observations.identityRecovery.calendarOriginals=0;}],
    ['journal',v=>{v.observations.identityRecovery.calendarOriginals='2';}],
    ['journal',v=>{v.observations.identityRecovery.originals=4;}],
    ['journal',v=>{delete v.observations.afterPrimary;}],
    ['journal',v=>{delete v.observations.pendingReview;}],
    ['journal',v=>{delete v.observations.recoveryLoading;}],
    ...Object.keys(sourceReports.journal[1].observations.recoveryLoading).flatMap(k=>[
      ['journal',v=>{v.observations.recoveryLoading[k]=false;}],
      ['journal',v=>{v.observations.recoveryLoading[k]='true';}],
      ['journal',v=>{delete v.observations.recoveryLoading[k];}]
    ]),
    ...Object.keys(sourceReports.journal[1].observations.pendingReview).flatMap(k=>[
      ['journal',v=>{v.observations.pendingReview[k]=false;}],
      ['journal',v=>{v.observations.pendingReview[k]='true';}],
      ['journal',v=>{delete v.observations.pendingReview[k];}]
    ]),
    ...Object.keys(sourceReports.journal[1].observations.afterPrimary).flatMap(k=>[
      ['journal',v=>{v.observations.afterPrimary[k]=false;}],
      ['journal',v=>{v.observations.afterPrimary[k]='true';}],
      ['journal',v=>{delete v.observations.afterPrimary[k];}]
    ]),
    ['dedup-recovery',v=>{v.observations.dedupRecovery.cameraInvoked=true;}],
    ['multitab',v=>{v.observations.ui.purchaseTimeoutRetryOnce=false;}],
    ['multitab',v=>{v.observations.criticalSection.resultB.status='saved';}],
    ['multitab',v=>{delete v.observations.criticalSection.staleWallet;}],
    ['multitab',v=>{v.observations.criticalSection.staleWallet.writes=1;}],
    ['multitab',v=>{delete v.observations.publication;}],
    ['multitab',v=>{delete v.observations.ownedWriteFailure;}],
    ...Object.keys(sourceReports.multitab[1].observations.ownedWriteFailure).flatMap(k=>[
      ['multitab',v=>{v.observations.ownedWriteFailure[k]=false;}],
      ['multitab',v=>{v.observations.ownedWriteFailure[k]='true';}],
      ['multitab',v=>{delete v.observations.ownedWriteFailure[k];}]
    ]),
    ['multitab',v=>{delete v.observations.explicitReconciliation;}],
    ['multitab',v=>{delete v.observations.damagedReconciliation;}],
    ['multitab',v=>{v.observations.damagedReconciliation.changedBackupRefused=false;}],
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
  ['camera-frame-zoom','BODYFORGE_CAMERA_FRAME_GATE_PASS','BODYFORGE_CAMERA_FRAME_GATE_FAIL',{checks:34,geometryTransitionGuard:true},true,34],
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
test('frame gate requires explicit geometry-transition coverage',()=>{
  const spec=cameraGateReports[1];
  for(const body of [{checks:34},{checks:34,geometryTransitionGuard:false},{checks:34,geometryTransitionGuard:'true'},{checks:33,geometryTransitionGuard:true}])
    assert.equal(browserEvidence(spec[0],cameraGateLines(spec,body)).pass,false);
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
  const proof={assertions:330,compiledSource:true,compiledCutover:true,exactStaging:true,staleSourceBlocked:true,
    actualActivationAbort:true,explicitResume:true,mainEntryV3Routing:true,staleWriterBlocked:true,noDualWrite:true,
    legacyDriftBlocked:true,missingMarkerBlocked:true,missingTargetBlocked:true,foreignAuthorityBlocked:true,
    mainEntryNoAutoMigration:true,mainEntryWorkerFence:true,mainEntryLostBindingBlocked:true,
    portableRecoveryDownloaded:true,recoveryReadAfterLoss:true,staleRecoveryUnknown:true,tamperedRecoveryRejected:true,recoveryNoWrites:true,
    liveLegacyStagedFence:true,liveLegacyActiveFence:true,realWorkerLifecycle:true,lateOfflineRegistrationBlocked:true,
    realCachedEntryBlocked:true,reopenAfterWorkerRelease:true,legacyReceiptPreserved:true,productionRouting:true,physicalCamera:false};
  const line=body=>'BODYFORGE_SAME_ORIGIN_CUTOVER_PASS '+JSON.stringify(body);
  const lines=[evidenceLaunch(1),line(proof),evidenceClean];
  assert.deepEqual(browserEvidence(kind,lines),
    {pass:true,expectedBrowsers:1,launched:1,cleaned:1,closedCases:0,reports:1,checks:330});
  const oldProof={...proof,assertions:318};delete oldProof.legacyReceiptPreserved;
  assert.equal(browserEvidence(kind,[lines[0],line(oldProof),lines[2]]).pass,false);
  assert.equal(browserEvidence(kind,[lines[0],line({...proof,legacyReceiptPreserved:'true'}),lines[2]]).pass,false);
  for(const key of Object.keys(proof)){
    const changed={...proof,[key]:typeof proof[key]==='boolean'?!proof[key]:329};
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
  const proof={assertions:256,compiledSource:true,compiledPilot:true,isolatedOrigins:5,
    legacyReceiptBound:true,legacyExportReceiptPreserved:true,legacyImportReceiptPreserved:true,legacyStaleReceiptPreserved:true,
    exactLegacyTransfer:true,explicitOpen:true,noEmptyBootstrap:true,oldWriterIsolated:true,staleTabConflict:true,
    exactCandidateTransfer:true,foreignWalletBlocked:true,corruptionBlocked:true,freshResetBlocked:true,noOfflineRegistration:true,
    sealedSource:true,sealedStaleWriteBlocked:true,targetBound:true,exactHandover:true,onwardRecovery:true,sealedReexport:true,
    receiverReservedBeforeSeal:true,reservationReceiptBound:true,reservationReload:true,wrongTokenBlocked:true,
    productionRouting:false,physicalCamera:false};
  const line=body=>'BODYFORGE_COMPILED_PILOT_PASS '+JSON.stringify(body);
  const lines=[evidenceLaunch(1),line(proof),evidenceClean];
  assert.deepEqual(browserEvidence(kind,lines),
    {pass:true,expectedBrowsers:1,launched:1,cleaned:1,closedCases:0,reports:1,checks:256});
  // The earlier proof schema and any partial or non-boolean receipt claims fail closed.
  const legacyKeys=['legacyReceiptBound','legacyExportReceiptPreserved','legacyImportReceiptPreserved','legacyStaleReceiptPreserved'];
  const oldProof={...proof,assertions:251};for(const key of legacyKeys)delete oldProof[key];
  assert.equal(browserEvidence(kind,[evidenceLaunch(1),line(oldProof),evidenceClean]).pass,false);
  for(const key of legacyKeys){
    const missing={...proof};delete missing[key];
    for(const invalid of [missing,{...proof,[key]:false},{...proof,[key]:'true'}])
      assert.equal(browserEvidence(kind,[evidenceLaunch(1),line(invalid),evidenceClean]).pass,false);
  }
  for(const changed of [{assertions:255},{compiledSource:false},{compiledPilot:false},{isolatedOrigins:3},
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

// Protected recovery is source-only evidence, never proof of production admission.
const protectedRecoveryProofs = [
  ['writer-version-fence','BF102_WRITER_VERSION_FENCE',{"assertions":80,"actualIndexedDB":true,"exactPhysicalPreserved":true,"staleRevisionRefused":true,"sameRevisionDriftRefused":true,"missingNoCreate":true,"lateBlockedUpgradeAborted":true,"actualUpgradeAbort":true,"oneWinner":true,"oldAdapterRefused":true,"syntheticOnly":true,"gameplayIntegration":false}],
  ['protected-writer','BF102_PROTECTED_WRITER',{"assertions":123,"actualIndexedDB":true,"actualWebLocks":true,"oldWalletRefused":true,"oldAnchorRefused":true,"atomicAnchorBirth":true,"revocationBeforeCallback":true,"failedRevocationNoMutation":true,"failedWalletKeepsRevoked":true,"exactSinglePayout":true,"missingTargetNoCreate":true,"syntheticOnly":true,"productionRouting":false}],
  ['protected-controller','BF102_PROTECTED_CONTROLLER',{"assertions":120,"actualIndexedDB":true,"actualWebLocks":true,"actualController":true,"onePreparation":true,"parkedCompletion":true,"settlementAbort":true,"reopenPaysOnce":true,"inspectionSeparated":true,"missingNoCreate":true,"arithmeticRefusal":true,"arithmeticExact":true,"arithmeticReopen":true,"arithmeticExport":true,"syntheticOnly":true,"productionRouting":false}],
  ['reserved-recovery-stage','BF102_RESERVED_RECOVERY_STAGE',{"assertions":119,"actualIndexedDB":true,"actualWebLocks":true,"paidHistoryExact":true,"parkedEvidenceExact":true,"reserveAbort":true,"birthAbort":true,"oneGeneration":true,"sameRevisionDriftRefused":true,"existingEmptyRefused":true,"bindingAbort":true,"bindingPreparedOnce":true,"preparedGameplayDenied":true,"noActivation":true,"syntheticOnly":true}],
];
for(const [kind,marker,proof] of protectedRecoveryProofs){
  test(kind+' requires complete typed evidence, exact scope and verified cleanup',()=>{
    const line=body=>marker+'_PASS '+JSON.stringify(body);
    const lines=[evidenceLaunch(1),line(proof),evidenceClean];
    assert.deepEqual(browserEvidence(kind,lines),{pass:true,expectedBrowsers:1,launched:1,cleaned:1,closedCases:0,reports:1,checks:proof.assertions});
    for(const key of Object.keys(proof)){
      const changed={...proof,[key]:typeof proof[key]==='boolean'?!proof[key]:proof.assertions-1};
      assert.equal(browserEvidence(kind,[lines[0],line(changed),lines[2]]).pass,false,key+' wrong');
      const omitted={...proof};delete omitted[key];
      assert.equal(browserEvidence(kind,[lines[0],line(omitted),lines[2]]).pass,false,key+' missing');
      const stringified={...proof,[key]:String(proof[key])};
      assert.equal(browserEvidence(kind,[lines[0],line(stringified),lines[2]]).pass,false,key+' wrong type');
    }
    for(const bad of [lines.slice(0,2),lines.slice(1),[lines[0],lines[2],lines[1]],[...lines,lines[1]],
      [...lines,evidenceClean],[lines[0],lines[1],evidenceClean.replace('remaining=0','remaining=1')],
      [lines[0],line({...proof,private:'not-retained'}),lines[2]]]){
      const result=browserEvidence(kind,bad);
      assert.equal(result.pass,false);
      assert.equal(JSON.stringify(result).includes('not-retained'),false);
    }
    assert.equal(browserEvidence(kind,[lines[0],lines[2]],[lines[1]]).pass,false);
    assert.equal(browserEvidence(kind,lines,[marker+'_FAIL synthetic']).pass,false);
  });
}

test('reserved finalization requires a separate complete read-only admission proof in the same owned browser',()=>{
  const kind='reserved-finalization',main={"assertions":116,"actualIndexedDB":true,"actualWebLocks":true,"actualLocalStorage":true,"paidHistoryExact":true,"parkedEvidenceExact":true,"coreDriftRefused":true,"workerInventoryRefused":true,"markerFault":true,"finalizationAbort":true,"oneFinalization":true,"consumedReservationNoCreate":true,"gameplayDenied":true,"syntheticOnly":true};
  const supplement={assertions:23,actualIndexedDB:true,actualWebLocks:true,readOnly:true,gameplayDenied:true,syntheticOnly:true};
  const mainLine=r=>'BF102_RESERVED_FINALIZATION_PASS '+JSON.stringify(r);
  const extraLine=r=>'BF102_FINALIZED_ADMISSION_EVIDENCE_PASS '+JSON.stringify(r);
  const lines=[evidenceLaunch(1),extraLine(supplement),mainLine(main),evidenceClean];
  assert.deepEqual(browserEvidence(kind,lines),{pass:true,expectedBrowsers:1,launched:1,cleaned:1,closedCases:0,reports:1,checks:116,supplementReports:1,supplementChecks:23});
  for(const key of Object.keys(supplement)){
    const changed={...supplement,[key]:typeof supplement[key]==='boolean'?!supplement[key]:22};
    assert.equal(browserEvidence(kind,[lines[0],extraLine(changed),lines[2],lines[3]]).pass,false);
    const omitted={...supplement};delete omitted[key];
    assert.equal(browserEvidence(kind,[lines[0],extraLine(omitted),lines[2],lines[3]]).pass,false);
    assert.equal(browserEvidence(kind,[lines[0],extraLine({...supplement,[key]:String(supplement[key])}),lines[2],lines[3]]).pass,false);
  }
  for(const bad of [
    [lines[0],lines[2],lines[3]], [lines[1],lines[0],lines[2],lines[3]],
    [lines[0],lines[2],lines[1],lines[3]], [lines[0],lines[1],lines[3],lines[2]],
    [lines[0],lines[1],lines[1],lines[2],lines[3]], lines.slice(0,3),
    [lines[0],extraLine({...supplement,assertions:24}),lines[2],lines[3]],
    [lines[0],extraLine({...supplement,private:'not-retained'}),lines[2],lines[3]],
    [lines[0],lines[1],mainLine({...main,assertions:115}),lines[3]],
    [...lines,lines[2]], [...lines,evidenceClean], [lines[0],lines[1],lines[2],evidenceClean.replace('remaining=0','remaining=1')]
  ])assert.equal(browserEvidence(kind,bad).pass,false);
  assert.equal(browserEvidence(kind,[lines[0],lines[2],lines[3]],[lines[1]]).pass,false);
  assert.equal(browserEvidence(kind,lines,['BF102_RESERVED_FINALIZATION_FAIL synthetic']).pass,false);
  for(const key of Object.keys(main)){
    const altered={...main,[key]:typeof main[key]==='boolean'?!main[key]:115};
    assert.equal(browserEvidence(kind,[lines[0],lines[1],mainLine(altered),lines[3]]).pass,false);
    const omitted={...main};delete omitted[key];
    assert.equal(browserEvidence(kind,[lines[0],lines[1],mainLine(omitted),lines[3]]).pass,false);
  }
});

test('recovered activation requires all typed activation and predecessor evidence before cleanup',()=>{
  const kind='recovered-activation';
  const proof={assertions:198,activationAssertions:91,actualIndexedDB:true,actualWebLocks:true,
    activationAbort:true,oneActivation:true,liveAuthority:true,lateMarkerFence:true,oneReward:true,
    secondRecovery:true,anchorLossNoCreate:true,oldRouteBlocked:true,syntheticOnly:true,productionRouting:false};
  const line=body=>'BF102_RECOVERED_ACTIVATION_PASS '+JSON.stringify(body);
  const lines=[evidenceLaunch(1),line(proof),evidenceClean];
  assert.deepEqual(browserEvidence(kind,lines),
    {pass:true,expectedBrowsers:1,launched:1,cleaned:1,closedCases:0,reports:1,checks:198});
  for(const key of Object.keys(proof)){
    const altered={...proof,[key]:typeof proof[key]==='boolean'?!proof[key]:proof[key]-1};
    assert.equal(browserEvidence(kind,[lines[0],line(altered),lines[2]]).pass,false,key+' wrong');
    const omitted={...proof};delete omitted[key];
    assert.equal(browserEvidence(kind,[lines[0],line(omitted),lines[2]]).pass,false,key+' missing');
    assert.equal(browserEvidence(kind,[lines[0],line({...proof,[key]:String(proof[key])}),lines[2]]).pass,false,key+' type');
  }
  for(const bad of [lines.slice(0,2),lines.slice(1),[lines[0],lines[2],lines[1]],
    [...lines,lines[1]],[...lines,evidenceClean],[lines[0],line({...proof,activationAssertions:92}),lines[2]],
    [lines[0],line({...proof,unexpected:'private'}),lines[2]],
    [lines[0],lines[1],evidenceClean.replace('remaining=0','remaining=1')]]){
    assert.equal(browserEvidence(kind,bad).pass,false);
  }
  assert.equal(browserEvidence(kind,[lines[0],lines[2]],[lines[1]]).pass,false);
  assert.equal(browserEvidence(kind,lines,['BF102_RECOVERED_ACTIVATION_FAIL synthetic']).pass,false);
});

const egressBuild={indexSha256:'a'.repeat(64),entrySha256:'b'.repeat(64)};
const egressProof={canaryRequests:0,positiveControl:1,enforcedViolations:3,
  resourceDirectivesDenied:['img-src','font-src','media-src','frame-src','object-src','form-action','base-uri'],
  baseUnchanged:true,fetchDenied:true,xhrDenied:true,beaconReturnRejected:false,sameOriginFetch:true,cameraCalls:0,
  ocularFitted:true,ocularGpuDraw:true,ocularFallback:true,ocularUnexpectedCsp:0,ocularSaveUnchanged:true,
  ...egressBuild,cleanup:true,scope:'connection and selected document-resource CSP plus actual ocular PBR/fallback on exact production HTML; not a complete script, egress or SDK certificate'};
const egressLaunch='QA_OWNED_BROWSER '+JSON.stringify({port:52998,browserPath:'/devtools/browser/eb532f4d-1e08-4456-aa80-8c26a0a50323'});
const egressClean='QA_OWNED_CLEANUP PASS attempts=1 mode=graceful-windows-verified exactProfileBefore=0 terminated=0 remaining=0';
const egressReport=(proof=egressProof)=>'BF604_EGRESS_PASS '+JSON.stringify(proof);
const egressResult=(proof=egressProof)=>browserEvidence('pose-egress',[egressLaunch,egressClean,egressReport(proof)],[],egressBuild);
test('pose egress accepts complete build-bound evidence after verified cleanup',()=>{
  assert.deepEqual(egressResult(),{pass:true,expectedBrowsers:1,launched:1,cleaned:1,closedCases:0,reports:1,checks:3});
  assert.equal(egressResult({...egressProof,beaconReturnRejected:true,enforcedViolations:4}).pass,true);
});
test('pose egress rejects every missing field and partial, wrong-type or unsafe claims',()=>{
  for(const key of Object.keys(egressProof)){
    const missing={...egressProof};delete missing[key];
    assert.equal(egressResult(missing).pass,false,key+' missing');
    assert.equal(egressResult({...egressProof,[key]:null}).pass,false,key+' null');
  }
  for(const [key,value] of [
    ['canaryRequests',1],['positiveControl',0],['enforcedViolations',2],['enforcedViolations','3'],
    ['resourceDirectivesDenied',[]],['resourceDirectivesDenied',Array(7).fill('img-src')],
    ['resourceDirectivesDenied',[...egressProof.resourceDirectivesDenied].reverse()],
    ['baseUnchanged',false],['fetchDenied',false],['xhrDenied',false],['beaconReturnRejected','false'],
    ['sameOriginFetch',false],['cameraCalls',1],['ocularFitted',false],['ocularGpuDraw',false],
    ['ocularFallback',false],['ocularUnexpectedCsp',1],['ocularSaveUnchanged',false],
    ['indexSha256','c'.repeat(64)],['entrySha256','c'.repeat(64)],['cleanup',false],['scope','full privacy certificate']
  ])assert.equal(egressResult({...egressProof,[key]:value}).pass,false,key);
  assert.equal(egressResult({...egressProof,extra:true}).pass,false);
});
test('pose egress pins the expected build before launch',()=>{
  for(const invalid of [undefined,null,{},[],{...egressBuild,other:1},{...egressBuild,indexSha256:'abc'},{...egressBuild,entrySha256:123}])
    assert.throws(()=>diagnosticsModule.createBrowserEvidence('pose-egress',invalid),/invalid expected browser build/);
  const mutable={...egressBuild},d=diagnosticsModule.createBrowserEvidence('pose-egress',mutable);
  mutable.indexSha256='c'.repeat(64);
  const stream=d.stream();stream.push([egressLaunch,egressClean,egressReport()].join('\n'));stream.end();
  assert.equal(d.snapshot().pass,true);
  assert.equal(browserEvidence('pose-egress',[egressLaunch,egressClean,egressReport()],[],{...egressBuild,entrySha256:'c'.repeat(64)}).pass,false);
});
test('pose egress refuses markers, duplicate reports, wrong order and cleanup uncertainty',()=>{
  for(const lines of [[egressReport()],[egressLaunch,egressReport(),egressClean],
    [egressLaunch,egressClean,'BF604_EGRESS_PASS'],[egressLaunch,egressClean,egressReport(),egressReport()],
    [egressLaunch,egressClean,egressReport(),'BF604_EGRESS_CLEANUP_UNVERIFIED'],
    [egressLaunch,egressClean,egressReport(),'BF604_EGRESS_FAIL assertion'],
    [egressLaunch,egressClean.replace('remaining=0','remaining=1'),egressReport()]])
    assert.equal(browserEvidence('pose-egress',lines,[],egressBuild).pass,false);
  assert.equal(browserEvidence('pose-egress',[egressLaunch,egressClean],[egressReport()],egressBuild).pass,false);
  assert.equal(browserEvidence('pose-egress',[egressLaunch,egressClean,egressReport()],['BF604_EGRESS_CLEANUP_UNVERIFIED'],egressBuild).pass,false);
});

test('compiled recovered UI requires exact typed UI and predecessor evidence',()=>{
  const proof={"assertions":156,"uiAssertions":49,"compiledRoute":true,"actualFileInputs":true,"actualDownload":true,"confirmationRequired":true,"exactActivation":true,"sealReadback":true,"markerDriftBlocked":true,"anchorLossNoCreate":true,"syntheticOnly":true};
  const line=r=>'BF102_RECOVERED_UI_PASS '+JSON.stringify(r),kind='recovered-ui';
  const lines=[evidenceLaunch(1),line(proof),evidenceClean];
  assert.deepEqual(browserEvidence(kind,lines),
    {pass:true,expectedBrowsers:1,launched:1,cleaned:1,closedCases:0,reports:1,checks:156});
  for(const key of Object.keys(proof)){
    const altered={...proof,[key]:typeof proof[key]==='boolean'?!proof[key]:proof[key]-1};
    assert.equal(browserEvidence(kind,[lines[0],line(altered),lines[2]]).pass,false);
    const omitted={...proof};delete omitted[key];
    assert.equal(browserEvidence(kind,[lines[0],line(omitted),lines[2]]).pass,false);
    assert.equal(browserEvidence(kind,[lines[0],line({...proof,[key]:String(proof[key])}),lines[2]]).pass,false);
  }
  for(const bad of [lines.slice(0,2),lines.slice(1),[lines[0],lines[2],lines[1]],
    [...lines,lines[1]],[...lines,evidenceClean],[lines[0],line({...proof,uiAssertions:50}),lines[2]],
    [lines[0],line({...proof,unknown:'private'}),lines[2]],
    [lines[0],lines[1],evidenceClean.replace('remaining=0','remaining=1')]])
    assert.equal(browserEvidence(kind,bad).pass,false);
  assert.equal(browserEvidence(kind,lines,['BF102_RECOVERED_UI_FAIL synthetic']).pass,false);
});

test('pending recovery UI requires exact preparation, confirmation, resume and predecessor evidence',()=>{
  const proof={"assertions":128,"uiAssertions":107,"compiledRoute":true,"readOnlyPreview":true,"oneUsePreview":true,"liveAuthority":true,"actualFileInputs":true,"explicitSteps":true,"exactResume":true,"partialFinalizationResume":true,"markerDriftBlocked":true,"anchorLossNoCreate":true,"gameplayDenied":true,"syntheticOnly":true};
  const line=r=>'BF102_PENDING_RECOVERY_UI_PASS '+JSON.stringify(r),kind='pending-recovery-ui';
  const lines=[evidenceLaunch(1),line(proof),evidenceClean];
  assert.deepEqual(browserEvidence(kind,lines),
    {pass:true,expectedBrowsers:1,launched:1,cleaned:1,closedCases:0,reports:1,checks:128});
  for(const key of Object.keys(proof)){
    const altered={...proof,[key]:typeof proof[key]==='boolean'?!proof[key]:proof[key]-1};
    assert.equal(browserEvidence(kind,[lines[0],line(altered),lines[2]]).pass,false,key+' wrong');
    const omitted={...proof};delete omitted[key];
    assert.equal(browserEvidence(kind,[lines[0],line(omitted),lines[2]]).pass,false,key+' missing');
    assert.equal(browserEvidence(kind,[lines[0],line({...proof,[key]:String(proof[key])}),lines[2]]).pass,false,key+' type');
  }
  for(const bad of [lines.slice(0,2),lines.slice(1),[lines[0],lines[2],lines[1]],
    [...lines,lines[1]],[...lines,evidenceClean],[lines[0],line({...proof,uiAssertions:108}),lines[2]],
    [lines[0],line({...proof,uiAssertions:107.5}),lines[2]],
    [lines[0],line({...proof,unknown:'private'}),lines[2]],
    [lines[0],lines[1],evidenceClean.replace('remaining=0','remaining=1')]])
    assert.equal(browserEvidence(kind,bad).pass,false);
  assert.equal(browserEvidence(kind,lines,['BF102_PENDING_RECOVERY_UI_FAIL synthetic']).pass,false);
  assert.equal(browserEvidence(kind,[lines[0],lines[2]],[lines[1]]).pass,false);
  assert.equal(browserEvidence(kind,[lines[0],line({...proof,assertions:130,uiAssertions:109}),lines[2]]).pass,true);
});

test('initial protection requires exact typed migration and fault evidence',()=>{
  const proof={"assertions":120,"actualIndexedDB":true,"actualWebLocks":true,"actualLocalStorage":true,"noWritePreview":true,"oneUsePreview":true,"oldWriterPreserved":true,"lateMarkerDriftBlocked":true,"exactFence":true,"strictSealResume":true,"pendingNoGameplay":true,"anchorLossNoCreate":true,"targetLossNoCreate":true,"explicitMigrationProof":true,"strictAdmission":true,"legacySealDenied":true,"freshExportBoundary":true,"syntheticOnly":true};
  const line=r=>'BF102_INITIAL_PROTECTION_PASS '+JSON.stringify(r),kind='initial-protection';
  const lines=[evidenceLaunch(1),line(proof),evidenceClean];
  assert.deepEqual(browserEvidence(kind,lines),
    {pass:true,expectedBrowsers:1,launched:1,cleaned:1,closedCases:0,reports:1,checks:120});
  for(const key of Object.keys(proof)){
    const wrong={...proof,[key]:typeof proof[key]==='boolean'?false:119};
    assert.equal(browserEvidence(kind,[lines[0],line(wrong),lines[2]]).pass,false,key+' wrong');
    const omitted={...proof};delete omitted[key];
    assert.equal(browserEvidence(kind,[lines[0],line(omitted),lines[2]]).pass,false,key+' missing');
    assert.equal(browserEvidence(kind,[lines[0],line({...proof,[key]:String(proof[key])}),lines[2]]).pass,false,key+' type');
  }
  for(const bad of [lines.slice(0,2),lines.slice(1),[lines[0],lines[2],lines[1]],
    [...lines,lines[1]],[...lines,evidenceClean],[lines[0],line({...proof,assertions:120.5}),lines[2]],
    [lines[0],line({...proof,unknown:'private'}),lines[2]],
    [lines[0],lines[1],evidenceClean.replace('remaining=0','remaining=1')]])
    assert.equal(browserEvidence(kind,bad).pass,false);
  assert.equal(browserEvidence(kind,lines,['BF102_INITIAL_PROTECTION_FAIL synthetic']).pass,false);
  assert.equal(browserEvidence(kind,[lines[0],lines[2]],[lines[1]]).pass,false);
});

test('compiled initial protection UI requires download, explicit steps and ordinary admission evidence',()=>{
  const proof={"assertions":118,"compiledRoute":true,"actualFileInputs":true,"actualDownload":true,"explicitSteps":true,"oldWriterPreserved":true,"strictSealResume":true,"ordinaryAdmission":true,"markerDriftBlocked":true,"anchorLossNoCreate":true,"syntheticOnly":true};
  const line=r=>'BF102_INITIAL_PROTECTION_UI_PASS '+JSON.stringify(r),kind='initial-protection-ui';
  const lines=[evidenceLaunch(1),line(proof),evidenceClean];
  assert.deepEqual(browserEvidence(kind,lines),
    {pass:true,expectedBrowsers:1,launched:1,cleaned:1,closedCases:0,reports:1,checks:118});
  for(const key of Object.keys(proof)){
    const wrong={...proof,[key]:typeof proof[key]==='boolean'?false:117};
    assert.equal(browserEvidence(kind,[lines[0],line(wrong),lines[2]]).pass,false,key+' wrong');
    const omitted={...proof};delete omitted[key];
    assert.equal(browserEvidence(kind,[lines[0],line(omitted),lines[2]]).pass,false,key+' missing');
    assert.equal(browserEvidence(kind,[lines[0],line({...proof,[key]:String(proof[key])}),lines[2]]).pass,false,key+' type');
  }
  for(const bad of [lines.slice(0,2),lines.slice(1),[lines[0],lines[2],lines[1]],
    [...lines,lines[1]],[...lines,evidenceClean],[lines[0],line({...proof,assertions:118.5}),lines[2]],
    [lines[0],line({...proof,unknown:'private'}),lines[2]],
    [lines[0],lines[1],evidenceClean.replace('remaining=0','remaining=1')]])
    assert.equal(browserEvidence(kind,bad).pass,false);
  assert.equal(browserEvidence(kind,lines,['BF102_INITIAL_PROTECTION_UI_FAIL synthetic']).pass,false);
  assert.equal(browserEvidence(kind,[lines[0],lines[2]],[lines[1]]).pass,false);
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

test('offline-shell timeout diagnostics distinguish state readiness from transport',()=>{
  const d=createRecoveryDiagnostics(),s=d.stream('stderr');
  s.push('BF604_BROWSER_DIAGNOSTIC pose-egress ocular-save readiness-timeout\n');
  s.push('BF604_BROWSER_DIAGNOSTIC offline-shell unknown readiness-timeout\n');
  s.push('BF604_BROWSER_DIAGNOSTIC offline-shell install readiness-timeout private\n');
  assert.equal(d.snapshot().offlineBrowserFailure,undefined);
  s.push('BF604_BROWSER_DIAGNOSTIC offline-shell recovery-offline readiness-');
  s.push('timeout\r\nBF604_BROWSER_DIAGNOSTIC offline-shell browser cdp-transport\n');
  const expected={gate:'offline-shell',stage:'recovery-offline',code:'readiness-timeout'};
  const copy=d.snapshot();assert.deepEqual(copy.offlineBrowserFailure,expected);
  copy.offlineBrowserFailure.code='private';assert.deepEqual(d.snapshot().offlineBrowserFailure,expected);
});
test('offline shell requires complete bounded evidence and verified cleanup',()=>{
  const kind='offline-worker-shell';
  const proof={checks:68,offlineUpdateRequests:2,offlineAssetRequests:0,cleanup:true,scope:'generated worker, disposable synthetic shell; no model, real save or product-origin registration'};
  const report=p=>'BF604_WORKER_SHELL_PASS '+JSON.stringify(p);
  const lines=[evidenceLaunch(1),evidenceClean,report(proof)];
  assert.deepEqual(browserEvidence(kind,lines),{pass:true,expectedBrowsers:1,launched:1,cleaned:1,closedCases:0,reports:1,checks:68});
  assert.equal(browserEvidence(kind,[lines[0],lines[1],report({...proof,offlineUpdateRequests:0})]).pass,true);
  for(const [key,value] of [['checks',67],['offlineUpdateRequests',-1],['offlineUpdateRequests',1.5],['offlineAssetRequests',1],['offlineAssetRequests','0'],['cleanup',false],['scope','private-canary']])
    assert.equal(browserEvidence(kind,[lines[0],lines[1],report({...proof,[key]:value})]).pass,false,key);
  for(const key of Object.keys(proof)){
    const missing={...proof};delete missing[key];
    assert.equal(browserEvidence(kind,[lines[0],lines[1],report(missing)]).pass,false,key);
  }
  for(const bad of [[lines[1],lines[2]],[lines[0],lines[2]],[lines[0],lines[2],lines[1]],[...lines,lines[2]],
    [lines[0],lines[1].replace('remaining=0','remaining=1'),lines[2]],[lines[0],lines[1],'BF604_WORKER_SHELL_PASS'],
    [lines[0],lines[1],report({...proof,offlineRequests:[{path:'secret-canary'}]})]]){
    const r=browserEvidence(kind,bad);assert.equal(r.pass,false);assert.equal(JSON.stringify(r).includes('secret-canary'),false);
  }
  for(const failure of ['BF604_WORKER_SHELL_FAIL install','BF604_WORKER_CLEANUP_UNVERIFIED'])
    assert.equal(browserEvidence(kind,lines,[failure]).pass,false);
});

test('backup help keeps bounded stderr diagnostics without accepting arbitrary details',()=>{
  const d=createRecoveryDiagnostics(),out=d.stream('stdout'),err=d.stream('stderr');
  out.push('BF_BACKUP_HELP_DIAGNOSTIC fresh assertion 5\n');
  err.push('BF_BACKUP_HELP_DIAGNOSTIC private-stage assertion 7\nBF_BACKUP_HELP_DIAGNOSTIC fresh assertion 5 private\n');
  assert.equal(d.snapshot().backupHelpFailure,undefined);
  err.push('BF_BACKUP_HELP_DIAGNOSTIC viewport-');err.push('390 readiness-timeout 36\r\n');
  err.push('BF_BACKUP_HELP_DIAGNOSTIC created cdp-transport 9\n');err.end();
  const r=d.snapshot();assert.deepEqual(r.backupHelpFailure,{stage:'viewport-390',code:'readiness-timeout',checks:36});
  r.backupHelpFailure.stage='mutated';assert.equal(d.snapshot().backupHelpFailure.stage,'viewport-390');
});

test('backup help requires settled creation evidence and a complete owned browser run',()=>{
  const marker='BF_BACKUP_HELP_PASS ',kind='backup-help';
  const proof={checks:56,widths:[320,390,428],playerBytesUnchanged:true,creation:{selectionVerified:true,queuedBeforeWrite:true,receiptVerified:true}};
  const lines=r=>[evidenceLaunch(1),evidenceClean,marker+JSON.stringify(r)];
  assert.equal(browserEvidence(kind,lines(proof)).pass,true);
  for(const p of [{...proof,checks:55},{...proof,widths:[320,390]},{...proof,playerBytesUnchanged:false},
    {...proof,creation:undefined},{...proof,creation:{...proof.creation,receiptVerified:false}},
    {...proof,creation:{...proof.creation,queuedBeforeWrite:'true'}},{...proof,creation:{...proof.creation,private:'canary'}},
    {...proof,private:'canary'}])assert.equal(browserEvidence(kind,lines(p)).pass,false);
  for(const invalid of [[lines(proof)[0],lines(proof)[2]],[lines(proof)[0],lines(proof)[2],lines(proof)[1]],
    [...lines(proof),lines(proof)[2]]])assert.equal(browserEvidence(kind,invalid).pass,false);
  assert.equal(browserEvidence(kind,lines(proof),['BF_BACKUP_HELP_FAIL create-receipt']).pass,false);
  assert.equal(browserEvidence(kind,lines(proof),['BF_BACKUP_HELP_CLEANUP_UNVERIFIED']).pass,false);
});
test('backup help distinguishes creation phases using bounded diagnostics',()=>{
  for(const stage of ['create-select','create-click','create-lock','create-persist','create-receipt']){
    const d=createRecoveryDiagnostics(),err=d.stream('stderr');
    err.push('BF_BACKUP_HELP_DIAGNOSTIC '+stage+' readiness-timeout 4\n');err.end();
    assert.deepEqual(d.snapshot().backupHelpFailure,{stage,code:'readiness-timeout',checks:4});
  }
});

test('first wallet publication requires all typed bootstrap and recovery evidence',()=>{
  const report={checks:186,actualIndexedDB:true,actualWebLocks:true,actualDeadlineRefused:true,sameDocumentOnly:true,noCallbackReplay:true,
    foreignDriftRefused:true,freshMismatchRefused:true,syntheticOnly:true,readOnlyNoCreate:true,
    bootstrapFailureNoMutation:true,emptyStoreRequiresReview:true,firstPostimageRecovery:true,observedReceiptLossRefused:true,sameDocumentRebootstrapRefused:true,preimageDigestTimeoutRefused:true,postimageDigestTimeoutUnconfirmed:true,lateDigestIgnored:true,reviewDigestTimeoutRefused:true,confirmedPreimageReadAbortRetried:true,persistentPreimageReadAbortRefused:true,preimageReadDriftRefused:true,confirmedBootstrapReadBackAbortRetried:true,admissionReadRetryBudgetBounded:true,bootstrapReadBackDriftRefused:true,authorityInventoryTimeoutRefused:true,authorityExplicitRetryOnce:true,cancelledAuthorityReleasesLock:true,lateCancelledAuthorityIgnored:true,cancelledRetirementRemainsFenced:true};
  const marker='BF_LEGACY_REVISION_PUBLICATION_PASS ',kind='legacy-revision-publication';
  const lines=r=>[evidenceLaunch(1),marker+JSON.stringify(r),evidenceClean];
  assert.equal(browserEvidence(kind,lines(report)).pass,true);
  for(const key of Object.keys(report).filter(k=>k!=='checks')){
    const missing={...report};delete missing[key];
    assert.equal(browserEvidence(kind,lines(missing)).pass,false);
    assert.equal(browserEvidence(kind,lines({...report,[key]:false})).pass,false);
  }
  assert.equal(browserEvidence(kind,lines({...report,checks:185})).pass,false);
  assert.equal(browserEvidence(kind,lines({...report,private:'not allowed'})).pass,false);
  assert.equal(browserEvidence(kind,lines(report).slice(0,2)).pass,false);
  assert.equal(browserEvidence(kind,[evidenceLaunch(1),evidenceClean,marker+JSON.stringify(report)]).pass,false);
  assert.equal(browserEvidence(kind,[...lines(report),marker+JSON.stringify(report)]).pass,false);
  assert.equal(browserEvidence(kind,lines(report),['BF_LEGACY_REVISION_PUBLICATION_FAIL']).pass,false);
});

test('settings failure diagnostics preserve the first typed stderr case without private output',()=>{
  const d=createRecoveryDiagnostics(),out=d.stream('stdout'),err=d.stream('stderr');
  const marker='BF_SETTINGS_RECOVERY_DIAGNOSTIC ';
  out.push(marker+'fault-loading SettingsFaq readiness-timeout 5\n');
  for(const bad of ['unknown SettingsFaq assertion 5','fault-loading private assertion 5',
    'fault-loading SettingsFaq private 5','fault-loading SettingsFaq assertion -1',
    'fault-loading SettingsFaq assertion 10000','fault-loading SettingsFaq assertion 5 canary'])
    err.push(marker+bad+'\n');
  err.push('x'.repeat(257)+marker+'fault-loading SettingsFaq assertion 5\n');
  assert.deepEqual(d.snapshot(),{cleanupUnverified:false});
  err.push(marker+'fault-loading ProgressBackupPanel readiness-');
  err.push('timeout 24\r\n'+marker+'recovered-settings OfflineReadinessPanel assertion 48\n');
  const first=d.snapshot();first.settingsFailure.case='mutated';
  assert.deepEqual(d.snapshot(),{settingsFailure:{stage:'fault-loading',case:'ProgressBackupPanel',code:'readiness-timeout',checks:24},cleanupUnverified:false});
  assert.equal(JSON.stringify(d.snapshot()).includes('canary'),false);
});
test('settings diagnostics classify typed causes rather than guessing from error messages',()=>{
  assert.equal(typeof diagnosticsModule.settingsFailureCode,'function');
  const classify=diagnosticsModule.settingsFailureCode;
  for(const [code,want] of [
    ['ERR_ASSERTION','assertion'],['QA_SETTINGS_READINESS_TIMEOUT','readiness-timeout'],
    ['QA_SETTINGS_EVALUATION','page-evaluation'],['QA_SETTINGS_FAULT_EVIDENCE','fault-evidence'],
    ['QA_SETTINGS_SCREENSHOT','screenshot'],['QA_SETTINGS_NAVIGATION','navigation'],
    ['QA_CDP_TIMEOUT','cdp-timeout'],['QA_CDP_CLOSED','cdp-closed'],['QA_CDP_SEND','cdp-send'],
    ['QA_CDP_OPEN','cdp-open'],['QA_CDP_PROTOCOL','cdp-protocol']])
    assert.equal(classify({code,message:'private-canary'}),want);
  assert.equal(classify({name:'OwnershipError',message:'private'}),'identity');
  assert.equal(classify(Error('CDP timeout private-canary')),'unclassified');
  assert.equal(classify(null),'unclassified');
});
test('settings stage context covers initial load, each fault and independent reload boundaries',()=>{
  for(const stage of ['preflight','browser','connect','configure','entry','create','fault-arm','fault-request',
    'fault-loading','fault-error','fault-layout','navigate-away','navigate-return','fault-accounting',
    'reload-control','reload-navigation','reload-ready','recovered-settings','viewport-320','viewport-360','viewport-390','viewport-428','final']){
    const d=createRecoveryDiagnostics(),s=d.stream('stderr');
    s.push('BF_SETTINGS_RECOVERY_DIAGNOSTIC '+stage+' none assertion 0');s.end();
    assert.deepEqual(d.snapshot().settingsFailure,{stage,case:'none',code:'assertion',checks:0});
  }
});

test('screen content distinguishes failed fighter dispatch and durable receipt with bounded observations',()=>{
  const d=createRecoveryDiagnostics(),out=d.stream(),err=d.stream('stderr');
  out.push('BF_SCREEN_CONTENT_FAIL fixture-create-persist readiness-timeout 22 view=created issue=none primary=created backup=missing\n');
  err.push('BF_SCREEN_CONTENT_FAIL fixture avatar 22 view=created issue=none primary=created backup=missing\n');
  err.push('BF_SCREEN_CONTENT_FAIL avatar assertion 25 view=created issue=none primary=created backup=missing\n');
  err.push('BF_SCREEN_CONTENT_FAIL fixture-create-persist readiness-timeout 22 view=created issue=secret primary=created backup=missing\n');
  assert.deepEqual(d.snapshot(),{cleanupUnverified:false});
  err.push('BF_SCREEN_CONTENT_FAIL fixture-create-receipt readiness-timeout 23 view=unavailable issue=stale-revision ');
  err.push('primary=created backup=missing\r\n');
  err.push('BF_SCREEN_CONTENT_FAIL fixture-create-dispatch assertion 24\n');
  const copy=d.snapshot();copy.screenContentFailure.creation.view='modified';
  assert.deepEqual(d.snapshot(),{screenContentFailure:{stage:'fixture-create-receipt',code:'readiness-timeout',checks:23,
    creation:{view:'unavailable',issue:'stale-revision',primary:'created',backup:'missing'}},cleanupUnverified:false});
  const other=createRecoveryDiagnostics(),stream=other.stream('stderr');
  stream.push('BF_SCREEN_CONTENT_FAIL fixture-create-dispatch assertion 21\n');
  assert.deepEqual(other.snapshot(),{screenContentFailure:{stage:'fixture-create-dispatch',code:'assertion',checks:21},cleanupUnverified:false});
});

test('screen content retains bounded native revision evidence for the failed initial save',()=>{
  const d=createRecoveryDiagnostics(),err=d.stream('stderr');
  err.push('BF_SCREEN_CONTENT_FAIL fixture-create-persist readiness-timeout 24 view=unavailable issue=failed primary=missing backup=missing lock=unknown revision=write-abort openMs=3515 openBudget=within openStore=present openTransactions=1 openClosed=yes\r\n');
  err.end();
  assert.deepEqual(d.snapshot(),{screenContentFailure:{stage:'fixture-create-persist',code:'readiness-timeout',checks:24,
    creation:{view:'unavailable',issue:'failed',primary:'missing',backup:'missing',lock:'unknown',revision:'write-abort',
      openMs:3515,openBudget:'within',openStore:'present',openTransactions:1,openClosed:'yes'}},cleanupUnverified:false});
});

test('journal lock gate requires complete typed evidence and verified cleanup',()=>{
  const kind='journal-gate',marker='BODYFORGE_JOURNAL_GATE_E2E_PASS';
  const proof={assertions:30,actualIndexedDB:true,actualWebLocks:true,syntheticOnly:true,
    queueCancelNoWrite:true,sharedOwnedFailure:true,exclusiveOwnedFailure:true,
    walletAndJournalUnchanged:true,commitReadbackFence:true,exactlyOnceReward:true,
    recoveryPreservesResult:true,noUncaughtErrors:true};
  const line=value=>marker+' '+JSON.stringify(value);
  const launch=evidenceLaunch(1),clean=evidenceClean,report=line(proof);
  assert.deepEqual(browserEvidence(kind,[launch,report,clean]),{
    pass:true,expectedBrowsers:1,launched:1,cleaned:1,closedCases:0,reports:1,checks:30});
  for(const key of Object.keys(proof).filter(k=>k!=='assertions')){
    const omitted={...proof};delete omitted[key];
    for(const altered of [omitted,{...proof,[key]:false},{...proof,[key]:'true'}])
      assert.equal(browserEvidence(kind,[launch,line(altered),clean]).pass,false,key);
  }
  for(const lines of [[launch,report],[launch,clean,report],[report,launch,clean],
    [launch,report,report,clean],[launch,report,clean,clean],
    [launch,line({...proof,assertions:29}),clean],[launch,line({...proof,assertions:'30'}),clean],
    [launch,line({...proof,private:'synthetic-canary'}),clean],
    [launch,marker+' assertions=30',clean]])
    assert.equal(browserEvidence(kind,lines).pass,false);
  assert.equal(browserEvidence(kind,[launch,clean],[report]).pass,false);
  assert.equal(browserEvidence(kind,[launch,report,clean],['BODYFORGE_JOURNAL_GATE_E2E_FAIL synthetic']).pass,false);
});

test('offline shell distinguishes bounded browser startup stages',()=>{
  const stages=['browser-launch','browser-identity','browser-identity-file','browser-identity-endpoint',
    'browser-identity-endpoint-timeout','browser-identity-endpoint-refused','browser-identity-endpoint-connection',
    'browser-identity-endpoint-http','browser-identity-endpoint-json','browser-identity-endpoint-other',
    'browser-identity-readback','browser-identity-deadline','browser-target','browser-target-confirm','browser-target-create',
    'browser-connect','browser-page-enable','browser-network-enable','browser-cache-disable',
    'browser-navigate','browser-initial-shell','browser-initial-save'];
  for(const stage of stages){
    const d=createRecoveryDiagnostics(),s=d.stream('stderr');
    s.push('BF604_BROWSER_DIAGNOSTIC pose-egress '+stage+' cdp-transport\n');
    s.push('BF604_BROWSER_DIAGNOSTIC offline-shell '+stage+' cdp-transport PRIVATE\n');
    assert.equal(d.snapshot().offlineBrowserFailure,undefined);
    s.push('BF604_BROWSER_DIAGNOSTIC offline-shell '+stage+' cdp-transport\r\n');
    s.push('BF604_BROWSER_DIAGNOSTIC offline-shell install assertion\n');
    s.end();
    assert.deepEqual(d.snapshot().offlineBrowserFailure,{gate:'offline-shell',stage,code:'cdp-transport'});
  }
});

test('forge write motion requires exact pinned build, typed proof and cleanup',()=>{
 const kind='forge-write-motion',marker='BODYFORGE_FORGE_WRITE_MOTION_PASS';
 const build={indexSha256:'a'.repeat(64),entrySha256:'b'.repeat(64)};
 const proof={checks:7,syntheticOnly:true,...build,exactDebit:true,unchangedWhileHeld:true,sameCanvas:true,motionSuspended:true,motionResumed:true};
 const line=value=>marker+' '+JSON.stringify(value);
 const launch=evidenceLaunch(1),clean=evidenceClean,report=line(proof);
 const observed=lines=>browserEvidence(kind,lines,[],build);
 assert.deepEqual(observed([launch,clean,report]),{pass:true,expectedBrowsers:1,launched:1,cleaned:1,closedCases:0,reports:1,checks:7});
 for(const key of Object.keys(proof)){
  const missing={...proof};delete missing[key];
  assert.equal(observed([launch,clean,line(missing)]).pass,false,key);
  const wrong=typeof proof[key]==='boolean'?false:typeof proof[key]==='string'?'c'.repeat(64):6;
  assert.equal(observed([launch,clean,line({...proof,[key]:wrong})]).pass,false,key);
 }
 for(const lines of [[launch,report],[launch,report,clean],[launch,clean,report,report],
  [launch,clean,line({...proof,private:'canary'})],[launch,clean,line({...proof,checks:8})]])
  assert.equal(observed(lines).pass,false);
 assert.equal(browserEvidence(kind,[launch,clean,report],['BODYFORGE_FORGE_WRITE_MOTION_FAIL synthetic'],build).pass,false);
});

test('offline pre-identity retry requires one verified cleanup and no connected browser or functional action',()=>{
 const {offlineStartupCleanupMarker,canReplayOfflineStartup}=diagnosticsModule;
 const cleanup={mode:'verified-windows-recovery',profileRemoved:true,launcherExited:true,portClosed:null,exactProfileBefore:2,terminated:2,remaining:0,attempts:1};
 const marker='BF604_OFFLINE_STARTUP_CLEANUP_PASS';
 assert.equal(offlineStartupCleanupMarker(cleanup),marker);
 for(const change of [{profileRemoved:false},{launcherExited:false},{portClosed:true},{remaining:1},{terminated:3},{mode:'graceful-windows-verified'},{exactProfileBefore:-1},{attempts:0}])
  assert.equal(offlineStartupCleanupMarker({...cleanup,...change}),null);
 const clean='QA_OWNED_CLEANUP PASS attempts=1 mode=verified-windows-recovery exactProfileBefore=2 terminated=2 remaining=0';
 const diag='BF604_BROWSER_DIAGNOSTIC offline-shell browser-identity-file cdp-transport';
 const failure='BF604_WORKER_SHELL_FAIL browser-identity-file';
 const capture=(out,err)=>{
  const d=createRecoveryDiagnostics(),a=d.stream('stdout'),b=d.stream('stderr');
  for(const [stream,lines] of [[a,out],[b,err]]){for(const line of lines){const text=line+'\r\n';for(let i=0;i<text.length;i+=7)stream.push(text.slice(i,i+7))}stream.end()}
  return d.snapshot();
 };
 const evidence={pass:false,expectedBrowsers:1,launched:0,cleaned:0,closedCases:0,reports:0,checks:0,reason:'reported-failure'};
 const record={exit:16,pass:false,browserEvidence:evidence,diagnostics:capture([clean,marker],[diag,failure])};
 assert.equal(record.diagnostics.offlineStartupCleanup,true);
 assert.equal(canReplayOfflineStartup(record),true);
 assert.equal(canReplayOfflineStartup({...record,browserEvidence:{...evidence,reason:'invalid-cleanup'}}),true);
 for(const [out,err] of [
  [[marker],[diag,failure]],[[clean],[diag,failure]],[[marker,clean],[diag,failure]],[[clean,marker,marker],[diag,failure]],
  [[clean,marker,evidenceLaunch(1)],[diag,failure]],[[clean,marker],[diag,failure,'BF604_WORKER_SHELL_FAIL install']],
  [[clean,marker],[diag.replace('browser-identity-file','browser-identity-endpoint'),failure]],
  [[clean,marker],[diag,failure,'QA_OWNED_CLEANUP_FAILURE debug-port debug-port']],
  [[clean,marker],[diag,failure,'BF604_WORKER_CLEANUP_UNVERIFIED']],
  [[clean,marker+' private'],[diag,failure]],[[clean,marker+'x'.repeat(300)],[diag,failure]],
  [[clean,marker,'BF604_WORKER_SHELL_PASS {}'],[diag,failure]],[[clean],[diag,failure,marker]]
 ])assert.equal(canReplayOfflineStartup({...record,diagnostics:capture(out,err)}),false);
 for(const change of [{exit:17},{pass:true},{browserEvidence:{...evidence,launched:1}},
  {browserEvidence:{...evidence,reports:1}},{browserEvidence:{...evidence,reason:'invalid-browser-launch'}},
  {diagnostics:{...record.diagnostics,cleanupUnverified:true}},{diagnostics:{...record.diagnostics,screenFailure:{}}}])
  assert.equal(canReplayOfflineStartup({...record,...change}),false);
});

test('camera lifecycle keeps scoped bounded failure evidence without raw output',()=>{
  const marker=diagnosticsModule.cameraLifecycleFailureMarker;
  assert.equal(marker('permission-denied',{code:'ERR_ASSERTION',message:'private'},12),'BF_CAMERA_LIFECYCLE_DIAGNOSTIC permission-denied assertion 12');
  assert.equal(marker('disconnect-pending-play',{code:'QA_CAMERA_READINESS_TIMEOUT'},34),'BF_CAMERA_LIFECYCLE_DIAGNOSTIC disconnect-pending-play readiness-timeout 34');
  assert.equal(marker('background-pending-play',{code:'QA_CDP_TIMEOUT'},50),'BF_CAMERA_LIFECYCLE_DIAGNOSTIC background-pending-play cdp-timeout 50');
  assert.equal(marker('browser',Error('private endpoint'),0),'BF_CAMERA_LIFECYCLE_DIAGNOSTIC browser unclassified 0');
  assert.equal(marker('private-stage',{code:'ERR_ASSERTION'},0),null);
  assert.equal(marker('browser',null,10000),null);
  const d=createRecoveryDiagnostics({captureCameraLifecycle:true}),out=d.stream('stdout'),err=d.stream('stderr');
  out.push('BF_CAMERA_LIFECYCLE_DIAGNOSTIC browser assertion 0\n');
  err.push('BF_CAMERA_LIFECYCLE_DIAGNOSTIC private-stage assertion 2\nBF_CAMERA_LIFECYCLE_DIAGNOSTIC browser private-code 2\n');
  err.push('BF_CAMERA_LIFECYCLE_DIAGNOSTIC browser assertion 10000\nBF_CAMERA_LIFECYCLE_DIAGNOSTIC browser assertion 01\nBF_CAMERA_LIFECYCLE_DIAGNOSTIC browser assertion 1 private\n');
  assert.deepEqual(d.snapshot(),{cleanupUnverified:false});
  err.push('BF_CAMERA_LIFECYCLE_DIAGNOSTIC disconnect-pending-play readiness-');
  err.push('timeout 34\r\nBF_CAMERA_LIFECYCLE_DIAGNOSTIC browser assertion 0\n');
  err.end();out.end();
  const copy=d.snapshot();copy.cameraLifecycleFailure.code='private';
  assert.deepEqual(d.snapshot(),{cameraLifecycleFailure:{stage:'disconnect-pending-play',code:'readiness-timeout',checks:34},cleanupUnverified:false});
  const other=createRecoveryDiagnostics();other.stream('stderr').push(marker('browser',null,0)+'\n');
  assert.equal(other.snapshot().cameraLifecycleFailure,undefined);
});

test('avatar observer failure is scoped, bounded and never exports a CDP payload',()=>{
  const marker=diagnosticsModule.avatarObserversFailureMarker;
  assert.equal(typeof marker,'function');
  const line=marker('partial-setup',{code:'QA_CDP_TIMEOUT',method:'Runtime.evaluate',message:'private-canary'},4);
  assert.equal(line,'BF_AVATAR_OBSERVERS_DIAGNOSTIC partial-setup cdp-timeout 4 Runtime.evaluate');
  assert.equal(marker('missing-api',{code:'QA_AVATAR_READINESS_TIMEOUT'},12),'BF_AVATAR_OBSERVERS_DIAGNOSTIC missing-api readiness-timeout 12');
  assert.equal(marker('missing-api',{code:'QA_CDP_TIMEOUT',method:'Private.Operation'},12),'BF_AVATAR_OBSERVERS_DIAGNOSTIC missing-api cdp-timeout 12');
  assert.equal(marker('private',{},0),null);assert.equal(marker('preview',{},10000),null);
  const d=createRecoveryDiagnostics({captureAvatarObservers:true}),err=d.stream('stderr'),out=d.stream();
  out.push(line+'\n');
  for(const bad of [line+' private-canary',line.replace('Runtime.evaluate','Private.Operation'),line.replace(' 4 ',' 04 '),line.replace('partial-setup','private'),line.replace('cdp-timeout','private')])err.push(bad+'\n');
  assert.equal(d.snapshot().avatarObserversFailure,undefined);
  err.push(line.slice(0,30));err.push(line.slice(30)+'\r\n'+marker('missing-api',{},9)+'\n');
  assert.deepEqual(d.snapshot().avatarObserversFailure,{stage:'partial-setup',code:'cdp-timeout',checks:4,method:'Runtime.evaluate'});
  const copy=d.snapshot();copy.avatarObserversFailure.stage='private';
  assert.equal(d.snapshot().avatarObserversFailure.stage,'partial-setup');
  const other=createRecoveryDiagnostics();other.stream('stderr').push(line+'\n');
  assert.equal(other.snapshot().avatarObserversFailure,undefined);
});

test('a late pre-admission identity permits replay only after its port and exact launch are verified closed',()=>{
  const {offlineStartupCleanupMarker,offlineStartupLateIdentityCleanupMarker,canReplayOfflineStartup}=diagnosticsModule;
  assert.equal(typeof offlineStartupLateIdentityCleanupMarker,'function');
  const marker='BF604_OFFLINE_STARTUP_CLEANUP_LATE_IDENTITY_PASS';
  const cleanup={mode:'verified-windows-recovery',profileRemoved:true,launcherExited:true,portClosed:true,exactProfileBefore:2,terminated:2,remaining:0,attempts:1};
  assert.equal(offlineStartupCleanupMarker(cleanup),null);
  assert.equal(offlineStartupLateIdentityCleanupMarker(cleanup),marker);
  assert.equal(offlineStartupLateIdentityCleanupMarker({...cleanup,mode:'graceful-windows-verified',terminated:0}),marker);
  for(const change of [{profileRemoved:false},{launcherExited:false},{portClosed:null},{portClosed:false},{remaining:1},{terminated:3},{mode:'graceful-or-no-spawn'},{mode:'graceful-windows-verified'},{exactProfileBefore:-1},{attempts:0}])
    assert.equal(offlineStartupLateIdentityCleanupMarker({...cleanup,...change}),null);
  const clean='QA_OWNED_CLEANUP PASS attempts=1 mode=verified-windows-recovery exactProfileBefore=2 terminated=2 remaining=0';
  const graceful=clean.replace('verified-windows-recovery','graceful-windows-verified').replace('terminated=2','terminated=0');
  const diag='BF604_BROWSER_DIAGNOSTIC offline-shell browser-identity-file cdp-transport',failure='BF604_WORKER_SHELL_FAIL browser-identity-file';
  const evidence={pass:false,expectedBrowsers:1,launched:0,cleaned:0,closedCases:0,reports:0,checks:0,reason:'reported-failure'};
  const capture=(out,err)=>{
    const d=createRecoveryDiagnostics(),a=d.stream('stdout'),b=d.stream('stderr');
    for(const [stream,lines] of [[a,out],[b,err]]){for(const line of lines){const text=line+'\r\n';for(let i=0;i<text.length;i+=7)stream.push(text.slice(i,i+7))}stream.end()}
    return d.snapshot();
  };
  const record=(out,err)=>({exit:16,pass:false,browserEvidence:evidence,diagnostics:capture(out,err)});
  for(const line of [clean,graceful]){
    const r=record([line,marker],[diag,failure]);
    assert.equal(r.diagnostics.offlineStartupLateIdentityCleanup,true);
    assert.equal(r.diagnostics.offlineStartupCleanup,undefined);
    assert.equal(canReplayOfflineStartup(r),true);
    assert.equal(canReplayOfflineStartup({...r,browserEvidence:{...evidence,launched:1}}),false);
    assert.equal(canReplayOfflineStartup({...r,diagnostics:{...r.diagnostics,offlineStartupCleanup:true}}),false);
  }
  for(const [out,err] of [
    [[marker],[diag,failure]],[[clean],[diag,failure]],[[marker,clean],[diag,failure]],[[clean,marker,marker],[diag,failure]],
    [[clean,marker,'BF604_OFFLINE_STARTUP_CLEANUP_PASS'],[diag,failure]],[[graceful,'BF604_OFFLINE_STARTUP_CLEANUP_PASS'],[diag,failure]],
    [[graceful.replace('terminated=0','terminated=1'),marker],[diag,failure]],
    [[clean,marker,evidenceLaunch(1)],[diag,failure]],[[clean,marker],[diag.replace('browser-identity-file','browser-identity-endpoint'),failure]],
    [[clean,marker],[diag,failure,'BF604_WORKER_CLEANUP_UNVERIFIED']],[[clean,marker],[diag,failure,'QA_OWNED_CLEANUP_FAILURE debug-port debug-port']],
    [[clean,marker+' private'],[diag,failure]],[[clean],[diag,failure,marker]],[[clean,marker,'BF604_WORKER_SHELL_PASS {}'],[diag,failure]]
  ])assert.equal(canReplayOfflineStartup(record(out,err)),false);
});

test('late first endpoint timeout is replayable only with exact pre-functional cleanup and one consistent observation',()=>{
  const {offlineStartupEndpointTimeoutCleanupMarker,canReplayOfflineStartup,offlineStartupTimingMarker}=diagnosticsModule;
  const marker='BF604_OFFLINE_STARTUP_CLEANUP_ENDPOINT_TIMEOUT_PASS';
  const cleanup={mode:'verified-windows-recovery',profileRemoved:true,launcherExited:true,portClosed:true,exactProfileBefore:2,terminated:2,remaining:0,attempts:1};
  assert.equal(offlineStartupEndpointTimeoutCleanupMarker(cleanup),marker);
  for(const bad of [{portClosed:null},{portClosed:false},{profileRemoved:false},{launcherExited:false},{remaining:1},{terminated:3},{attempts:0},{mode:'graceful-or-no-spawn'},{mode:'graceful-windows-verified'}])assert.equal(offlineStartupEndpointTimeoutCleanupMarker({...cleanup,...bad}),null);
  const clean='QA_OWNED_CLEANUP PASS attempts=1 mode=verified-windows-recovery exactProfileBefore=2 terminated=2 remaining=0';
  const diag='BF604_BROWSER_DIAGNOSTIC offline-shell browser-identity-endpoint-timeout cdp-transport';
  const fail='BF604_WORKER_SHELL_FAIL browser-identity-endpoint-timeout';
  const timing={outcome:'timeout',stage:'endpoint',elapsedMs:15004,identityMs:14709,polls:139,probes:1,endpointMs:294,maxProbeMs:294,maxPollLagMs:14};
  const obs=offlineStartupTimingMarker(timing);assert.ok(obs);
  const evidence={pass:false,expectedBrowsers:1,launched:0,cleaned:0,closedCases:0,reports:0,checks:0,reason:'reported-failure'};
  const capture=(out,err)=>{const d=createRecoveryDiagnostics(),a=d.stream('stdout'),b=d.stream('stderr');for(const [stream,lines] of [[a,out],[b,err]]){for(const line of lines){const text=line+'\r\n';for(let i=0;i<text.length;i+=7)stream.push(text.slice(i,i+7))}stream.end()}return d.snapshot()};
  const record=(out=[clean,marker],err=[obs,diag,fail])=>({exit:16,pass:false,browserEvidence:{...evidence},diagnostics:capture(out,err)});
  const valid=record();assert.equal(valid.diagnostics.offlineStartupEndpointTimeoutCleanup,true);assert.equal(canReplayOfflineStartup(valid),true);
  for(const [out,err] of [[[clean],[obs,diag,fail]],[[marker,clean],[obs,diag,fail]],[[clean,marker,marker],[obs,diag,fail]],[[clean,marker],[diag,fail]],[[clean,marker],[obs,obs,diag,fail]],[[clean,marker],[obs,'BF604_STARTUP_TIMING invalid',diag,fail]],[[clean,marker],[obs,'BF604_STARTUP_TIMING '+'x'.repeat(300),diag,fail]],[[clean,marker],[diag,fail,obs]],[[clean,marker],[obs,diag,fail.replace('endpoint-timeout','file')]],[[clean,marker],[obs,diag.replace('endpoint-timeout','endpoint-refused'),fail]],[[clean,marker],[obs,diag,fail,'BF604_WORKER_CLEANUP_UNVERIFIED']],[[clean,marker,evidenceLaunch(1)],[obs,diag,fail]],[[clean,'BF604_OFFLINE_STARTUP_CLEANUP_LATE_IDENTITY_PASS'],[obs,diag,fail]],[[clean,marker],[obs,diag,fail,'BF604_WORKER_SHELL_FAIL install']]])assert.equal(canReplayOfflineStartup(record(out,err)),false);
  for(const patch of [{stage:'file',identityMs:-1,probes:0,endpointMs:0,maxProbeMs:0},{outcome:'ready'},{elapsedMs:14999},{identityMs:11000},{identityMs:15000},{probes:2},{polls:0},{endpointMs:0,maxProbeMs:0},{endpointMs:294,maxProbeMs:293}]){const r=structuredClone(valid);Object.assign(r.diagnostics.offlineStartupTiming,patch);assert.equal(canReplayOfflineStartup(r),false)}
  for(const patch of [{cleanupUnverified:true},{offlineStartupLateIdentityCleanup:true},{offlineStartupCleanup:true},{privateField:true}]){const r=structuredClone(valid);Object.assign(r.diagnostics,patch);assert.equal(canReplayOfflineStartup(r),false)}
  for(const patch of [{launched:1},{cleaned:1},{reports:1},{checks:1}])assert.equal(canReplayOfflineStartup({...valid,browserEvidence:{...evidence,...patch}}),false);
  assert.equal(canReplayOfflineStartup({...valid,exit:17}),false);
});
