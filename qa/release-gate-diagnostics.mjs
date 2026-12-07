// Typed, bounded diagnostics for the owned-browser integration gate.
// Never retain arbitrary child output, profile names, endpoints, or stack traces.
const stages=new Set(['launch-first','launch-second','verify-distinct','recover-first','verify-recovery','verify-second','close-second','verify-final']);
const reasons=new Set(['assertion','launcher','identity','native-recovery','cdp-transport','profile-removal','unclassified']);
export function recoveryFailureCode(error){
  if(error?.code==='ERR_ASSERTION')return 'assertion';
  const m=typeof error?.message==='string'?error.message:'';
  if(/launcher|spawn|launch failed/i.test(m))return 'launcher';
  if(/identity|endpoint|profile link|profile changed|profile mismatch/i.test(m))return 'identity';
  if(/Windows recovery|Windows profile recovery|owned termination|owned processes remain/i.test(m))return 'native-recovery';
  if(/profile removal/i.test(m))return 'profile-removal';
  if(/CDP|fetch failed|timeout|HTTP|DevTools|aborted/i.test(m))return 'cdp-transport';
  return 'unclassified';
}
const cleanupStages=new Set(["bind","identity","cdp-close","launcher-wait","post-close-identity","native-recovery","launcher-exit","debug-port","profile-removal"]);
const cleanupCodes=new Set(["identity","launcher","native-recovery","cdp-transport","profile-removal","debug-port","unclassified",
  "native-timeout","native-scope-uninspectable","native-scope-ambiguous","native-creation-mismatch","native-image-mismatch","native-image-unavailable","native-wait-unavailable",
  "native-handle","native-termination","native-exit","native-remaining","native-count","native-other","native-receipt"]);
export function cleanupFailureCode(stage,error){
  if(cleanupCodes.has(error?.cleanupCode))return error.cleanupCode;
  if(error?.name==="OwnershipError")return "identity";
  if(stage==="debug-port")return "debug-port";
  if(stage==="profile-removal"&&error?.name!=="OwnershipError")return "profile-removal";
  const code=recoveryFailureCode(error);
  return cleanupCodes.has(code)?code:"unclassified";
}
const screenStages=new Set(['preflight','browser','fresh','create','responsive','responsive-ax','responsive-keyboard','short-rail','date-keyboard','shortcuts','complete']);
const screenMethods=new Set(['Runtime.evaluate','Emulation.setDeviceMetricsOverride','Emulation.setEmulatedMedia',
  'Page.bringToFront',
  'Input.dispatchKeyEvent','Input.dispatchMouseEvent','DOM.getDocument','DOM.querySelectorAll',
  'Accessibility.getPartialAXTree','Page.captureScreenshot','Page.enable','Runtime.enable','Network.enable',
  'Network.setCacheDisabled','Page.addScriptToEvaluateOnNewDocument','Page.navigate']);
const screenWidths=new Set([0,320,390,428,640,740,741,990,1080,1280]);
const offlineBrowserStages = {
  'pose-egress': new Set(['preview','canary-server','browser','application','deny','ocular-build','ocular-nav','ocular-draw','ocular-atlas','ocular-policy','ocular-save','ocular-fallback']),
  'offline-shell': new Set(['inputs','server','browser','install','repair','second-controlled-tab','bad-update','capacity-block',
    'good-update','explicit-maintenance','offline','eviction','recovery-offline','recovery-online','recovery-partial',
    'recovery-stale-version','recovery-exit']),
};
const multitabStatuses=new Set(['saved','conflict','unavailable','recovery-required','cancelled','invalid','missing','other']);
export function multitabStatusMarker(first,second){
  const read=value=>{
    const status=value?.status;
    return status==null?'missing':multitabStatuses.has(status)?status:'other';
  };
  return 'BF_MULTITAB_RACE_STATUS '+read(first)+' '+read(second);
}
export function createRecoveryDiagnostics({captureMultitab=false}={}){
  let stage, failure, screenFailure, offlineBrowserFailure, cleanupFailure, multitabRace, cleanupUnverified=false;
  function line(raw,channel){
    const value=raw.endsWith('\r')?raw.slice(0,-1):raw;
    if(captureMultitab&&channel==='stdout'){
      const race=/^BF_MULTITAB_RACE_STATUS ([a-z-]+) ([a-z-]+)$/.exec(value);
      if(race&&multitabStatuses.has(race[1])&&multitabStatuses.has(race[2])&&!multitabRace)
        multitabRace={first:race[1],second:race[2]};
    }
    const prefix='BF005_RECOVERY_STAGE ';
    if(value.startsWith(prefix)){
      const s=value.slice(prefix.length);if(stages.has(s))stage=s;
      return;
    }
    const match=/^BF005_RECOVERY_FAILURE ([a-z-]+) ([a-z-]+)$/.exec(value);
    if(match&&stages.has(match[1])&&reasons.has(match[2])&&!failure)
      failure={stage:match[1],code:match[2]};
    const screen=/^BF_SCREEN_OWNERSHIP_DIAGNOSTIC ([a-z-]+) ([a-z-]+)(?: ([a-z-]+) ([A-Za-z]+\.[A-Za-z]+) (\d{1,4}) (\d{1,4}))?$/.exec(value);
    if(screen&&screenStages.has(screen[1])&&(reasons.has(screen[2])||screen[2]==='readiness-timeout')&&!screenFailure){
      const [,stage,code,kind,method,width,checks]=screen;
      if(!kind)screenFailure={stage,code};
      else if(code==='cdp-transport'&&['timeout','protocol','send'].includes(kind)&&screenMethods.has(method)&&screenWidths.has(Number(width)))
        screenFailure={stage,code,transport:{kind,method,width:Number(width),checks:Number(checks)}};
    }
    const offline = /^BF604_BROWSER_DIAGNOSTIC (pose-egress|offline-shell) ([a-z-]+) ([a-z-]+)$/.exec(value);
    if (offline && offlineBrowserStages[offline[1]].has(offline[2]) && reasons.has(offline[3]) && !offlineBrowserFailure)
      offlineBrowserFailure = { gate: offline[1], stage: offline[2], code: offline[3] };
    if(value==='BF005_RECOVERY_CLEANUP_UNVERIFIED')cleanupUnverified=true;
    const cleanup=/^QA_OWNED_CLEANUP_FAILURE ([a-z-]+) ([a-z-]+)$/.exec(value);
    if(cleanup&&cleanupStages.has(cleanup[1])&&cleanupCodes.has(cleanup[2])&&!cleanupFailure)
      cleanupFailure={stage:cleanup[1],code:cleanup[2]};
  }
  return {
    // Separate framing for stdout and stderr, including partial UTF-8/CRLF chunks.
    stream(channel='stdout'){
      let buffer='',discard=false;
      return {
        push(chunk){
          for(const c of String(chunk)){
            if(c==='\n'){
              if(!discard)line(buffer,channel);
              buffer='';discard=false;
            }else if(!discard){
              if(buffer.length<256)buffer+=c;
              else{buffer='';discard=true;}
            }
          }
        },
        end(){if(!discard&&buffer)line(buffer,channel);buffer='';discard=false;},
      };
    },
    snapshot(){return { ...(stage?{stage}:{}),...(failure?{failure:{...failure}}:{}),...(screenFailure?{screenFailure:{...screenFailure,...(screenFailure.transport?{transport:{...screenFailure.transport}}:{})}}:{}),...(offlineBrowserFailure?{offlineBrowserFailure:{...offlineBrowserFailure}}:{}),...(cleanupFailure?{cleanupFailure:{...cleanupFailure}}:{}),...(multitabRace?{multitabRace:{...multitabRace}}:{}),cleanupUnverified };},
  };
}

// Multi-surface functional gates require complete evidence, not
// arbitrary substrings or a single cleanup marker for multiple cases.
const browserContracts=Object.freeze({
  'finish-save':Object.freeze({marker:'BODYFORGE_FINISH_SAVE_PASS',failure:'BODYFORGE_FINISH_SAVE_FAIL',
    countField:'assertions',minimum:49,browsers:3,caseNames:Object.freeze(['race','quota','conflict'])}),
  'settings-recovery':Object.freeze({marker:'BODYFORGE_SETTINGS_RECOVERY_PASS',failure:'BODYFORGE_SETTINGS_RECOVERY_FAIL',
    countField:'checks',minimum:64,browsers:1,cases:3,widths:Object.freeze([320,360,390,428]),
    faultNames:Object.freeze(['SettingsFaq','ProgressBackupPanel','OfflineReadinessPanel'])}),
  'exercise-catalog':Object.freeze({marker:'BODYFORGE_8_EXERCISE_CATALOG_E2E_PASS',failure:'BODYFORGE_8_EXERCISE_CATALOG_E2E_FAIL',
    countField:'checks',minimum:52,browsers:1}),
  'camera-lifecycle':Object.freeze({marker:'BODYFORGE_CAMERA_LIFECYCLE_PASS',failure:'BODYFORGE_CAMERA_LIFECYCLE_FAIL',
    countField:'checks',minimum:41,browsers:1,beforeCleanup:true,
    validate:r=>Object.keys(r).length===1}),
  'camera-frame-zoom':Object.freeze({marker:'BODYFORGE_CAMERA_FRAME_GATE_PASS',failure:'BODYFORGE_CAMERA_FRAME_GATE_FAIL',
    countField:'checks',minimum:31,browsers:1,beforeCleanup:true,
    validate:r=>Object.keys(r).length===1}),
  'exercise-motion':Object.freeze({marker:'BODYFORGE_ALL_MOTION_E2E_PASS',failure:'BODYFORGE_ALL_MOTION_E2E_FAIL',
    countField:'modes',minimum:8,browsers:1,
    validate:r=>Object.keys(r).length===3&&r.modes===8&&r.completed===2&&
      r.evidence==='synthetic landmarks and fake browser camera'}),
  'journal':Object.freeze({marker:'BODYFORGE_JOURNAL_PASS',failure:'BODYFORGE_JOURNAL_FAIL',
    countField:'assertions',minimum:189,browsers:1,beforeCleanup:true,crashes:3,
    validate:r=>r.observations?.identityRecovery?.distinct===true&&
      r.observations.identityRecovery.walletUnchanged===true&&r.observations.identityRecovery.mirrorReplay===true&&
      r.observations.queue?.workouts===1&&r.observations.queue?.xp===185&&r.observations.queue?.coins===65&&
      ['reload','close','crash'].every(k=>r.observations['prelock-'+k]?.floor===1)&&
      r.observations.beforePrimary?.repetitions===20}),
  'dedup-recovery':Object.freeze({marker:'BODYFORGE_DEDUP_RECOVERY_PASS',failure:'BODYFORGE_JOURNAL_FAIL',
    countField:'assertions',minimum:42,browsers:1,beforeCleanup:true,crashes:0,
    validate:r=>r.observations?.dedupRecovery?.fixtureWorkouts===65&&
      r.observations.dedupRecovery.visibleHistory===60&&r.observations.dedupRecovery.actualIndexedDB===true&&
      r.observations.dedupRecovery.actualReloads===2&&r.observations.dedupRecovery.explicitBackupRestore===true&&
      r.observations.dedupRecovery.cameraInvoked===false&&r.observations.hotDedupRecovery?.nativeStorageEvent===true&&
      r.observations.hotDedupRecovery.emptyJournals===true&&r.observations.hotDedupRecovery.recoveredView?.reason==='reward-identities'}),
  'same-origin-cutover':Object.freeze({marker:'BODYFORGE_SAME_ORIGIN_CUTOVER_PASS',failure:'BODYFORGE_SAME_ORIGIN_CUTOVER_FAIL',
    countField:'assertions',minimum:318,browsers:1,beforeCleanup:true,
    validate:r=>Object.keys(r).length===30&&r.compiledSource===true&&r.compiledCutover===true&&r.exactStaging===true&&
      r.staleSourceBlocked===true&&r.actualActivationAbort===true&&r.explicitResume===true&&r.mainEntryV3Routing===true&&
      r.staleWriterBlocked===true&&r.noDualWrite===true&&r.legacyDriftBlocked===true&&r.missingMarkerBlocked===true&&
      r.missingTargetBlocked===true&&r.foreignAuthorityBlocked===true&&r.mainEntryNoAutoMigration===true&&
      r.mainEntryWorkerFence===true&&r.mainEntryLostBindingBlocked===true&&r.portableRecoveryDownloaded===true&&
      r.recoveryReadAfterLoss===true&&r.staleRecoveryUnknown===true&&r.tamperedRecoveryRejected===true&&r.recoveryNoWrites===true&&
      r.liveLegacyStagedFence===true&&r.liveLegacyActiveFence===true&&r.realWorkerLifecycle===true&&
      r.lateOfflineRegistrationBlocked===true&&r.realCachedEntryBlocked===true&&r.reopenAfterWorkerRelease===true&&r.productionRouting===true&&r.physicalCamera===false}),
  'recovery-anchor':Object.freeze({marker:'BODYFORGE_RECOVERY_ANCHOR_PASS',failure:'BODYFORGE_RECOVERY_ANCHOR_FAIL',
    countField:'assertions',minimum:59,browsers:1,beforeCleanup:true,
    validate:r=>Object.keys(r).length===13&&r.actualIndexedDB===true&&r.exactLiveCheckpoint===true&&r.sealRace===true&&
      r.strictAbort===true&&r.revokeBeforeSyntheticWrite===true&&r.staleCheckpointBlocked===true&&r.actualTargetDeletion===true&&
      r.oneReservation===true&&r.corruptionPreserved===true&&r.walletRecreated===false&&r.productionRouting===false&&r.physicalCamera===false}),
  'compiled-pilot':Object.freeze({marker:'BODYFORGE_COMPILED_PILOT_PASS',failure:'BODYFORGE_COMPILED_PILOT_FAIL',
    countField:'assertions',minimum:251,browsers:1,beforeCleanup:true,
    validate:r=>Object.keys(r).length===26&&r.compiledSource===true&&r.compiledPilot===true&&r.isolatedOrigins===5&&
      r.exactLegacyTransfer===true&&r.explicitOpen===true&&r.noEmptyBootstrap===true&&r.oldWriterIsolated===true&&
      r.staleTabConflict===true&&r.exactCandidateTransfer===true&&r.foreignWalletBlocked===true&&r.corruptionBlocked===true&&
      r.freshResetBlocked===true&&r.noOfflineRegistration===true&&r.sealedSource===true&&r.sealedStaleWriteBlocked===true&&
      r.targetBound===true&&r.exactHandover===true&&r.onwardRecovery===true&&r.sealedReexport===true&&
      r.receiverReservedBeforeSeal===true&&r.reservationReceiptBound===true&&r.reservationReload===true&&r.wrongTokenBlocked===true&&
      r.productionRouting===false&&r.physicalCamera===false}),
  'legacy-transfer':Object.freeze({marker:'BODYFORGE_LEGACY_TRANSFER_PASS',failure:'BODYFORGE_LEGACY_TRANSFER_FAIL',
    countField:'assertions',minimum:55,browsers:1,beforeCleanup:true,
    validate:r=>Object.keys(r).length===13&&r.sourceExportUi===true&&r.targetImportUi===true&&r.exactSource===true&&
      r.inertAuxiliary===true&&r.tamperReject===true&&r.evidenceOnly===true&&r.cancelNoWrites===true&&
      r.existingDestinationFence===true&&r.independentReopen===true&&r.readAbsentNoCreate===true&&
      r.productionRouting===false&&r.physicalCamera===false}),
  'profile-transaction-candidate':Object.freeze({marker:'BODYFORGE_PROFILE_TRANSACTION_CANDIDATE_PASS',failure:'BODYFORGE_PROFILE_TRANSACTION_CANDIDATE_FAIL',
    countField:'assertions',minimum:824,browsers:1,beforeCleanup:true,
    validate:r=>Object.keys(r).length===27&&r.competingPairs===30&&r.strictAbort===true&&
      r.readbackFault===true&&r.aba===true&&r.actualIndexedDB===true&&r.legacyHistory===65&&
      r.migrationCopy===true&&r.preparedBinding===true&&r.sharedAppView===true&&
      r.syntheticWorkout===true&&r.settlementAbortRetry===true&&r.partitionedRecords===true&&r.partitionedPairs===10&&
      r.longHistory===1024&&r.exactCopyRestore===true&&r.candidateCopyUi===true&&
      r.preparationParking===true&&r.preparationCapacity===32&&r.lateParkedSettlement===true&&r.parkedCopy===true&&
      r.packedRows===true&&r.packedPairs===10&&r.packedHistory===1024&&r.packedCopyUi===true&&
      r.productionRouting===false&&r.physicalCamera===false}),
  'multitab':Object.freeze({marker:'BODYFORGE_MULTITAB_PASS',failure:'BODYFORGE_MULTITAB_FAIL',
    countField:'assertions',minimum:47,browsers:1,beforeCleanup:true,
    validate:r=>r.observations?.criticalSection?.resultA?.status==='saved'&&
      r.observations.criticalSection.resultB?.status==='conflict'&&
      Number.isSafeInteger(r.observations.criticalSection.staleWallet?.reads)&&
      r.observations.criticalSection.staleWallet.reads>0&&r.observations.criticalSection.staleWallet.writes===0&&
      r.observations.criticalSection.finalCoins===110&&r.observations.criticalSection.backupCoins===100&&
      r.observations.publication?.retriedOnce===true&&r.observations.publication.exactWalletWrites===true&&
      ['bothWritesFailed','changedReviewRefused','exactWalletPreserved','normalSavingResumed']
        .every(key=>r.observations.explicitReconciliation?.[key]===true)&&
      r.observations.lifecycle?.abortResult?.status==='cancelled'&&
      r.observations.lifecycle.navigationPreserved===true&&r.observations.lifecycle.unsupportedPreserved===true&&
      ['realStorageEvent','queuedLatestCancelled','queuedPageReloadCancelled','queuedPageCloseCancelled',
        'supersededSnapshotPreserved','purchaseTimeoutRetryOnce','recoveryProtected','unsupportedMutationRefused']
        .every(k=>r.observations.ui?.[k]===true)}),
  'resilience':Object.freeze({marker:'BODYFORGE_RESILIENCE_E2E_PASS',failure:'BODYFORGE_RESILIENCE_E2E_FAIL',
    countField:'assertions',minimum:73,browsers:1,beforeCleanup:true,assertionLine:true,networkProof:true}),
});
const browserId=/^\/devtools\/browser\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const cleanupProof=/^QA_OWNED_CLEANUP PASS attempts=([1-9]\d*) mode=(?:graceful-windows-verified|verified-windows-recovery) exactProfileBefore=(\d+) terminated=(\d+) remaining=0$/;
export function createBrowserEvidence(kind){
  if(!Object.hasOwn(browserContracts,kind))throw Error('unknown browser evidence contract');
  const spec=browserContracts[kind];
  let launched=0,cleaned=0,closedCases=0,reports=0,checks=0,faultCases=0,networkProofs=0,crashes,reason;
  const identities=new Set();
  const fail=code=>{reason??=code;};
  const relevant=value=>['QA_OWNED_BROWSER','QA_OWNED_CLEANUP','QA_OWNED_PAGE_CLOSE','QA_CASE_CLOSED','QA_OPTIONAL_FAULT_PROOF','QA_RESILIENCE_NETWORK_PROOF','QA_RESILIENCE_REMOTE_BLOCKED','BF_MOTION_CLEANUP_UNVERIFIED',spec.marker,spec.failure]
    .some(prefix=>value.startsWith(prefix));
  function line(raw,channel){
    const value=raw.endsWith('\r')?raw.slice(0,-1):raw;
    if(!relevant(value))return;
    if(value.startsWith(spec.failure)||value.startsWith('BF_MOTION_CLEANUP_UNVERIFIED')||value.startsWith('QA_RESILIENCE_REMOTE_BLOCKED')||value.startsWith('QA_OWNED_PAGE_CLOSE')||
        value.startsWith('QA_OWNED_CLEANUP FAIL')||value.startsWith('QA_OWNED_CLEANUP_FAILURE')){
      fail('reported-failure');return;
    }
    if(channel!=='stdout'){fail('unexpected-evidence-stream');return;}
    if(value.startsWith('QA_OWNED_BROWSER')){
      try{
        const prefix='QA_OWNED_BROWSER ';
        if(!value.startsWith(prefix)||launched!==cleaned||launched>=spec.browsers||
            (spec.caseNames&&closedCases!==cleaned)||reports)throw Error();
        const id=JSON.parse(value.slice(prefix.length));
        if(!id||typeof id!=='object'||Array.isArray(id)||Object.keys(id).length!==2||
            !Number.isInteger(id.port)||id.port<1||id.port>65535||
            typeof id.browserPath!=='string'||!browserId.test(id.browserPath)||
            identities.has(id.browserPath.toLowerCase()))throw Error();
        identities.add(id.browserPath.toLowerCase());launched++;
      }catch{fail('invalid-browser-launch');}
      return;
    }
    if(value.startsWith('QA_OWNED_CLEANUP')){
      const m=cleanupProof.exec(value);
      if(!m||launched!==cleaned+1||!m.slice(1).every(n=>Number.isSafeInteger(Number(n)))||
          Number(m[3])>Number(m[2])){fail('invalid-cleanup');return;}
      cleaned++;return;
    }
    if(value.startsWith('QA_CASE_CLOSED')){
      if(!spec.caseNames||closedCases>=spec.caseNames.length||cleaned!==closedCases+1||
          value!=='QA_CASE_CLOSED '+spec.caseNames[closedCases]){
        fail('invalid-case');return;
      }
      closedCases++;return;
    }
    if(value.startsWith('QA_OPTIONAL_FAULT_PROOF')){
      try{
        const prefix='QA_OPTIONAL_FAULT_PROOF ';
        if(!spec.faultNames||faultCases>=spec.faultNames.length||launched!==1||cleaned!==0||reports||!value.startsWith(prefix))throw Error();
        const proof=JSON.parse(value.slice(prefix.length));
        if(!proof||typeof proof!=='object'||Array.isArray(proof)||Object.keys(proof).length!==4||
            proof.moduleName!==spec.faultNames[faultCases]||!Number.isSafeInteger(proof.intercepted)||
            proof.intercepted<1||proof.intercepted>8||proof.failed!==proof.intercepted||proof.successful!==false)throw Error();
        faultCases++;
      }catch{fail('invalid-fault-proof');}
      return;
    }
    if(value.startsWith('QA_RESILIENCE_NETWORK_PROOF')){
      try{
        const prefix='QA_RESILIENCE_NETWORK_PROOF ';
        if(!spec.networkProof||networkProofs!==0||launched!==1||cleaned!==0||reports||!value.startsWith(prefix))throw Error();
        const proof=JSON.parse(value.slice(prefix.length));
        if(!proof||typeof proof!=='object'||Array.isArray(proof)||Object.keys(proof).length!==3||
            proof.externalRequests!==0||proof.guardFailed!==false||proof.syntheticPose!==true)throw Error();
        networkProofs++;
      }catch{fail('invalid-network-proof');}
      return;
    }
    if(value.startsWith(spec.marker)){
      reports=Math.min(reports+1,2);
      try{
        if(reports!==1||!value.startsWith(spec.marker+' ')||launched!==spec.browsers||
            (spec.beforeCleanup?cleaned!==0:kind!=='exercise-catalog'&&cleaned!==spec.browsers)||
            (spec.caseNames&&closedCases!==spec.caseNames.length)||
            (spec.faultNames&&faultCases!==spec.faultNames.length)||
            (spec.networkProof&&networkProofs!==1))throw Error();
        const body=value.slice(spec.marker.length+1);
        const result=spec.assertionLine?{assertions:/^assertions=([1-9]\d*)$/.test(body)?Number(body.slice(11)):NaN}:JSON.parse(body);
        if(!result||typeof result!=='object'||Array.isArray(result))throw Error();
        const n=result[spec.countField];
        if(!Number.isSafeInteger(n)||n<spec.minimum||n>100000)throw Error();
        if(spec.caseNames&&result.completedCases!==spec.caseNames.length)throw Error();
        if(spec.cases!==undefined&&(result.cases!==spec.cases||
            !Array.isArray(result.widths)||result.widths.length!==spec.widths.length||
            !spec.widths.every((w,i)=>result.widths[i]===w)))throw Error();
        if(spec.validate&&!spec.validate(result))throw Error();
        if(spec.crashes!==undefined){if(result.crashes!==spec.crashes||result.queueOnly!==false)throw Error();crashes=result.crashes;}
        checks=n;
      }catch{fail('invalid-completion');}
    }
  }
  return {
    stream(channel='stdout'){
      if(channel!=='stdout'&&channel!=='stderr')throw Error('invalid evidence stream');
      let buffer='',discard=false,ended=false;
      return {
        push(chunk){
          if(ended)throw Error('evidence stream ended');
          for(const c of String(chunk)){
            if(c==='\n'){
              if(!discard)line(buffer,channel);
              buffer='';discard=false;
            }else if(!discard){
              if(buffer.length<4096)buffer+=c;
              else{if(relevant(buffer))fail('oversized-evidence');buffer='';discard=true;}
            }
          }
        },
        end(){if(ended)return;if(!discard&&buffer)line(buffer,channel);buffer='';discard=false;ended=true;},
      };
    },
    snapshot(){
      const complete=launched===spec.browsers&&cleaned===spec.browsers&&reports===1&&checks>=spec.minimum&&
        (!spec.caseNames||closedCases===spec.caseNames.length)&&(!spec.faultNames||faultCases===spec.faultNames.length)&&(!spec.networkProof||networkProofs===1);
      return {pass:!reason&&complete,expectedBrowsers:spec.browsers,launched,cleaned,closedCases,reports,checks,
        ...(spec.faultNames?{faultCases}:{}),...(spec.networkProof?{networkProofs}:{}),...(spec.crashes!==undefined&&crashes!==undefined?{crashes}:{}),...(reason?{reason}:!complete?{reason:'incomplete-evidence'}:{})};
    },
  };
}
