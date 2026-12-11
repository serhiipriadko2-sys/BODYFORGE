// Typed, bounded diagnostics for the owned-browser integration gate.
// Never retain arbitrary child output, profile names, endpoints, or stack traces.
import {parseBackupCreationEvidence} from './backup-create-evidence.mjs';
import {parseMobileWalletFailure,parseMobileInventoryEvidence,MOBILE_WALLET_FAILURE_PREFIX,MOBILE_WALLET_FAILURE_MAX_LENGTH} from './mobile-wallet-evidence.mjs';
import {parseJournalQueueFailure} from './journal-queue-evidence.mjs';
import {parseMobileQueueEvidence} from './mobile-lock-queue.mjs';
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
const screenContentCreationStages=new Set(['fixture-create-dispatch','fixture-create-persist','fixture-create-receipt']);
const screenContentStages=new Set(['preflight','browser','keyboard-bypass','fixture',...screenContentCreationStages,'avatar','camera',
  'activity-copy-exact','activity-language-exact','step-presence','camera-steps-save',
  'activity-language-storage','camera-reopen','camera-help','activity-copy-partial','activity-language-partial','complete']);
const screenContentCodes=new Set(['assertion','readiness-timeout','page-evaluation','cdp-timeout','cdp-protocol','cdp-send','cdp-open','identity','unclassified']);
export function screenContentFailureCode(error){
  if(error?.name==='OwnershipError')return 'identity';
  switch(error?.code){
    case 'ERR_ASSERTION':return 'assertion';
    case 'QA_READINESS_TIMEOUT':
    case 'QA_SCREEN_READINESS_TIMEOUT':return 'readiness-timeout';
    case 'QA_SCREEN_EVALUATION':return 'page-evaluation';
    case 'QA_CDP_TIMEOUT':return 'cdp-timeout';
    case 'QA_CDP_PROTOCOL':return 'cdp-protocol';
    case 'QA_CDP_SEND':return 'cdp-send';
    case 'QA_CDP_OPEN':return 'cdp-open';
    default:return 'unclassified';
  }
}
const cameraLifecycleStages=new Set(['browser','permission-denied','permission-reentry','unsupported-api',
  'cancel-pending-permission','disconnect-pending-play','ended-acquisition','background-pending-play','pose-runtime-not-started']);
const cameraLifecycleCodes=new Set(['assertion','readiness-timeout','page-evaluation','cdp-timeout','cdp-protocol','cdp-send','cdp-open','cdp-closed','cdp-socket','cdp-event','cdp-invalid','identity','unclassified']);
const cameraTransportCodes=new Map([['QA_CDP_OPEN_TIMEOUT','cdp-open'],['QA_CDP_CLOSED','cdp-closed'],['QA_CDP_SOCKET_ERROR','cdp-socket'],['QA_CDP_EVENT','cdp-event'],['QA_CDP_INVALID_MESSAGE','cdp-invalid'],['QA_CDP_INVALID_METHOD','cdp-invalid']]);
export function cameraLifecycleFailureMarker(stage,error,checks){
  if(!cameraLifecycleStages.has(stage)||!Number.isInteger(checks)||checks<0||checks>9999)return null;
  const code=error?.code==='QA_CAMERA_READINESS_TIMEOUT'?'readiness-timeout':
    error?.code==='QA_CAMERA_EVALUATION'?'page-evaluation':cameraTransportCodes.get(error?.code)??screenContentFailureCode(error);
  return 'BF_CAMERA_LIFECYCLE_DIAGNOSTIC '+stage+' '+code+' '+checks;
}
const avatarObserverStages=new Set(['browser','preview','partial-setup','missing-api','complete']);
const avatarObserverMethods=new Set([...screenMethods,'Page.reload','Page.loadEventFired','Runtime.exceptionThrown']);
const avatarObserverCodes=new Set(['assertion','readiness-timeout','page-evaluation','cdp-timeout','cdp-protocol','cdp-send','cdp-open','cdp-closed','cdp-socket','cdp-event','cdp-invalid','identity','unclassified']);
export function avatarObserversFailureMarker(stage,error,checks){
  if(!avatarObserverStages.has(stage)||!Number.isSafeInteger(checks)||checks<0||checks>9999)return null;
  const code=error?.code==='QA_AVATAR_ASSERTION'?'assertion':error?.code==='QA_AVATAR_READINESS_TIMEOUT'?'readiness-timeout':
    error?.code==='QA_AVATAR_EVALUATION'?'page-evaluation':cameraTransportCodes.get(error?.code)??screenContentFailureCode(error);
  const method=code.startsWith('cdp-')&&avatarObserverMethods.has(error?.method)?' '+error.method:'';
  return 'BF_AVATAR_OBSERVERS_DIAGNOSTIC '+stage+' '+code+' '+checks+method;
}
const settingsStages=new Set(['preflight','browser','connect','configure','entry','create','fault-arm','fault-request',
  'fault-loading','fault-error','fault-layout','navigate-away','navigate-return','fault-accounting',
  'reload-control','reload-navigation','reload-ready','recovered-settings','viewport-320','viewport-360','viewport-390','viewport-428','final']);
const settingsCases=new Set(['none','SettingsFaq','ProgressBackupPanel','OfflineReadinessPanel']);
const settingsErrorCodes=new Map([
  ['ERR_ASSERTION','assertion'],['QA_SETTINGS_READINESS_TIMEOUT','readiness-timeout'],
  ['QA_SETTINGS_EVALUATION','page-evaluation'],['QA_SETTINGS_FAULT_EVIDENCE','fault-evidence'],
  ['QA_SETTINGS_SCREENSHOT','screenshot'],['QA_SETTINGS_NAVIGATION','navigation'],
  ['QA_CDP_TIMEOUT','cdp-timeout'],['QA_CDP_CLOSED','cdp-closed'],['QA_CDP_SEND','cdp-send'],
  ['QA_CDP_OPEN','cdp-open'],['QA_CDP_PROTOCOL','cdp-protocol'],
]);
const settingsCodes=new Set(['identity','unclassified',...settingsErrorCodes.values()]);
export function settingsFailureCode(error){
  if(error?.name==='OwnershipError')return 'identity';
  return settingsErrorCodes.get(error?.code)??'unclassified';
}
const backupHelpStages=new Set(['preflight','browser','fresh','created','create-select','create-click','create-lock','create-persist','create-receipt','offline-observation-freshness',
  'offline-capacity-fixture','offline-capacity-warning','offline-low-quota','viewport-320','viewport-390','viewport-428','complete']);
const offlineBrowserStages = {
  'pose-egress': new Set(['preview','canary-server','browser','application','deny','resource-deny','ocular-build','ocular-nav','ocular-draw','ocular-atlas','ocular-policy','ocular-save','ocular-fallback']),
  'offline-shell': new Set(['inputs','server','browser','browser-launch','browser-identity',
    'browser-identity-file','browser-identity-endpoint','browser-identity-endpoint-timeout','browser-identity-endpoint-refused',
    'browser-identity-endpoint-connection','browser-identity-endpoint-http','browser-identity-endpoint-json','browser-identity-endpoint-other',
    'browser-identity-readback','browser-identity-deadline','browser-target',
    'browser-target-confirm','browser-target-create','browser-connect','browser-page-enable','browser-network-enable',
    'browser-cache-disable','browser-navigate','browser-initial-shell','browser-initial-save',
    'install','repair','second-controlled-tab','bad-update','capacity-block',
    'good-update','explicit-maintenance','offline','eviction','recovery-offline','recovery-online','recovery-partial',
    'recovery-stale-version','recovery-exit']),
};
const multitabStatuses=new Set(['saved','conflict','unavailable','recovery-required','cancelled','invalid','missing','other']);
const pilotTransportCodes=new Set(['QA_CDP_OPEN_TIMEOUT','QA_CDP_TIMEOUT','QA_CDP_CLOSED','QA_CDP_SOCKET_ERROR',
  'QA_CDP_SEND','QA_CDP_PROTOCOL','QA_CDP_EVENT','QA_CDP_INVALID_MESSAGE','QA_CDP_INVALID_METHOD']);
const pilotCommandCodes=new Set(['QA_CDP_TIMEOUT','QA_CDP_SEND','QA_CDP_PROTOCOL','QA_CDP_EVENT']);
const pilotTransportMethods=new Set(['Page.enable','Page.navigate','Page.addScriptToEvaluateOnNewDocument',
  'Page.reload','Page.bringToFront','Page.captureScreenshot','Page.removeScriptToEvaluateOnNewDocument',
  'Runtime.enable','Runtime.evaluate','Runtime.exceptionThrown','Emulation.setDeviceMetricsOverride',
  'Fetch.enable','Fetch.disable','Fetch.fulfillRequest','Fetch.requestPaused','Page.loadEventFired']);
// Commands used by the backup/help gate; only fixed method names are retained.
for(const method of ['Page.bringToFront','Page.captureScreenshot','Network.enable',
  'Network.setCacheDisabled','Network.setBypassServiceWorker','Input.dispatchKeyEvent',
    'Input.dispatchTouchEvent','Runtime.consoleAPICalled'])pilotTransportMethods.add(method);
export function pilotTransportMarker(error){
  const {code,method}=error??{};
  if(!pilotTransportCodes.has(code)||(method===undefined?pilotCommandCodes.has(code):!pilotTransportMethods.has(method)))return null;
  return 'BF_PILOT_TRANSPORT '+code+(method===undefined?'':' '+method);
}
export function multitabStatusMarker(first,second){
  const read=value=>{
    const status=value?.status;
    return status==null?'missing':multitabStatuses.has(status)?status:'other';
  };
  return 'BF_MULTITAB_RACE_STATUS '+read(first)+' '+read(second);
}
const offlineStartupMarker='BF604_OFFLINE_STARTUP_CLEANUP_PASS';
const offlineStartupLateIdentityMarker='BF604_OFFLINE_STARTUP_CLEANUP_LATE_IDENTITY_PASS';
const offlineStartupEndpointTimeoutMarker='BF604_OFFLINE_STARTUP_CLEANUP_ENDPOINT_TIMEOUT_PASS';
const boundedCount=n=>Number.isSafeInteger(n)&&n>=0&&n<=100000;
export function offlineStartupCleanupMarker(value){
  return value?.mode==='verified-windows-recovery'&&value.profileRemoved===true&&
    value.launcherExited===true&&value.portClosed===null&&value.remaining===0&&
    boundedCount(value.attempts)&&value.attempts>0&&boundedCount(value.exactProfileBefore)&&
    boundedCount(value.terminated)&&value.terminated<=value.exactProfileBefore?offlineStartupMarker:null;
}
// A debugger identity may become visible only during cleanup after the
// pre-admission file deadline. It is not permission to run a browser test.
// In that case require affirmative closure of the newly observed port,
// in addition to the same launcher, exact-profile and native sweep proof.
export function offlineStartupLateIdentityCleanupMarker(value){
  const mode=value?.mode;
  return (mode==='verified-windows-recovery'||(mode==='graceful-windows-verified'&&value.terminated===0))&&
    value.profileRemoved===true&&value.launcherExited===true&&value.portClosed===true&&value.remaining===0&&
    boundedCount(value.attempts)&&value.attempts>0&&boundedCount(value.exactProfileBefore)&&
    boundedCount(value.terminated)&&value.terminated<=value.exactProfileBefore?offlineStartupLateIdentityMarker:null;
}
// The first endpoint probe can exhaust the remaining startup deadline after
// a late identity appears. It still has not admitted a browser or created a
// target. Use a distinct proof, with affirmative closure of the known port.
export function offlineStartupEndpointTimeoutCleanupMarker(value){
  return offlineStartupLateIdentityCleanupMarker(value)?offlineStartupEndpointTimeoutMarker:null;
}
function validLateEndpointTiming(value){
  // The actual startup deadline is 15 s, with a maximum 3 s endpoint probe.
  // Durations are floored separately, so allow at most 2 ms rounding loss.
  return validStartupTiming(value)&&value.outcome==='timeout'&&value.stage==='endpoint'&&
    value.elapsedMs>=15000&&value.identityMs>=12000&&value.identityMs<15000&&
    value.polls>0&&value.probes===1&&value.endpointMs>0&&value.maxProbeMs===value.endpointMs&&
    value.identityMs+value.endpointMs>=14998&&value.identityMs+value.endpointMs<=value.elapsedMs;
}
// One pre-functional retry requires a typed cleanup proof. The first
// failure is retained, and the fresh browser must pass every check.
export function canReplayOfflineStartup(record){
  const d=record?.diagnostics,b=record?.browserEvidence,f=d?.offlineBrowserFailure;
  if(!(record?.exit===16&&record.pass===false&&d?.cleanupUnverified===false&&
    f&&Object.keys(f).length===3&&f.gate==='offline-shell'&&f.code==='cdp-transport'&&
    b&&Object.keys(b).length===8&&b.pass===false&&b.expectedBrowsers===1&&b.launched===0&&
    b.cleaned===0&&b.closedCases===0&&b.reports===0&&b.checks===0&&
    ['reported-failure','invalid-cleanup'].includes(b.reason)))return false;
  const hasTiming=Object.hasOwn(d,'offlineStartupTiming'),timing=d.offlineStartupTiming;
  if(f.stage==='browser-identity-endpoint-timeout'){
    return Object.keys(d).length===4&&d.offlineStartupEndpointTimeoutCleanup===true&&
      !Object.hasOwn(d,'offlineStartupCleanup')&&!Object.hasOwn(d,'offlineStartupLateIdentityCleanup')&&
      validLateEndpointTiming(timing);
  }
  const cleanup=(d.offlineStartupCleanup===true&&!Object.hasOwn(d,'offlineStartupLateIdentityCleanup'))||
    (d.offlineStartupLateIdentityCleanup===true&&!Object.hasOwn(d,'offlineStartupCleanup'));
  // The original missing-file contract is unchanged. Timing cannot substitute for cleanup.
  if(hasTiming&&(!validStartupTiming(timing)||timing.outcome!=='timeout'||timing.stage!=='file'||
    timing.identityMs!==-1||timing.polls<=0||timing.probes!==0))return false;
  return f.stage==='browser-identity-file'&&Object.keys(d).length===(hasTiming?4:3)&&cleanup&&
    !Object.hasOwn(d,'offlineStartupEndpointTimeoutCleanup');
}
function offlineStartupRelevant(value){
  return ['QA_OWNED_BROWSER','QA_OWNED_CLEANUP','BF604_BROWSER_DIAGNOSTIC',
    'BF604_WORKER_SHELL_FAIL','BF604_WORKER_SHELL_PASS','BF604_WORKER_CLEANUP_UNVERIFIED',
    'BF604_OFFLINE_STARTUP_CLEANUP'].some(prefix=>value.startsWith(prefix));
}
export const MAX_RECOVERY_DIAGNOSTIC_LENGTH=256;
// Observational only: these timings cannot grant browser ownership or PASS.
const startupTimingFields=['elapsedMs','identityMs','polls','probes','endpointMs','maxProbeMs','maxPollLagMs'];
function validStartupTiming(value){
  if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).length!==9||
    !['ready','timeout','failed'].includes(value.outcome)||!['file','endpoint','readback','deadline'].includes(value.stage)||
    startupTimingFields.some(k=>!Number.isSafeInteger(value[k])||value[k]<(k==='identityMs'?-1:0)||value[k]>600000))return false;
  const {elapsedMs,identityMs,polls,probes,endpointMs,maxProbeMs,maxPollLagMs,outcome}=value;
  return polls<=10000&&probes<=polls&&identityMs<=elapsedMs&&endpointMs<=elapsedMs&&maxProbeMs<=endpointMs&&
    maxPollLagMs<=elapsedMs&&(probes>0?identityMs>=0:endpointMs===0&&maxProbeMs===0)&&
    (outcome!=='ready'||(probes>0&&identityMs>=0));
}
export function offlineStartupTimingMarker(value){
  return validStartupTiming(value)?'BF604_STARTUP_TIMING v1 '+value.outcome+' '+value.stage+' '+
    startupTimingFields.map(k=>value[k]).join(' '):null;
}
function parseOfflineStartupTiming(value){
  if(value.length>160)return null;
  const parts=value.split(' ');
  if(parts.length!==11||parts[0]!=='BF604_STARTUP_TIMING'||parts[1]!=='v1')return null;
  const [, ,outcome,stage,...tokens]=parts;
  if(tokens.some((v,i)=>!(/^(?:0|[1-9]\d{0,5})$/.test(v)||(i===1&&v==='-1'))))return null;
  const result={outcome,stage,...Object.fromEntries(startupTimingFields.map((k,i)=>[k,Number(tokens[i])]))};
  return validStartupTiming(result)?result:null;
}

export function createRecoveryDiagnostics({captureMultitab=false,capturePilotTransport=false,captureMobileWallet=false,captureJournalQueue=false,captureCameraLifecycle=false,captureAvatarObservers=false}={}){
  let stage, failure, screenFailure, screenContentFailure, settingsFailure, backupHelpFailure, offlineBrowserFailure, offlineStartupTiming, cleanupFailure, multitabRace, pilotTransportFailure, mobileWalletFailure, journalQueueFailure, cameraLifecycleFailure, avatarObserversFailure, cleanupUnverified=false;
  const mobileQueueByStage=new Map(),mobileInventoryByStage=new Map();
  let startupClean=0,startupCleanMode=null,startupMarker=0,startupMarkerKind=null,startupDiag=0,startupDiagStage=null,startupFail=0,startupInvalid=false;
  let startupTimingCount=0,startupTimingInvalid=false;
  function line(raw,channel){
    const value=raw.endsWith('\r')?raw.slice(0,-1):raw;
    if(value.startsWith('BF604_STARTUP_TIMING')){
      const parsed=channel==='stderr'?parseOfflineStartupTiming(value):null;
      if(++startupTimingCount!==1||!parsed||startupDiag!==0||startupFail!==0)startupTimingInvalid=true;
      if(parsed&&!offlineStartupTiming)offlineStartupTiming=parsed;
    }
    if(offlineStartupRelevant(value)){
      if(value.startsWith('QA_OWNED_CLEANUP PASS')){
        const m=/^QA_OWNED_CLEANUP PASS attempts=([1-9]\d*) mode=(verified-windows-recovery|graceful-windows-verified) exactProfileBefore=(\d+) terminated=(\d+) remaining=0$/.exec(value);
        if(channel!=='stdout'||!m||++startupClean!==1||![m[1],m[3],m[4]].every(n=>boundedCount(Number(n)))||
          Number(m[4])>Number(m[3])||(m[2]==='graceful-windows-verified'&&Number(m[4])!==0))startupInvalid=true;
        else startupCleanMode=m[2];
      }else if([offlineStartupMarker,offlineStartupLateIdentityMarker,offlineStartupEndpointTimeoutMarker].includes(value)&&channel==='stdout'){
        if(++startupMarker!==1||startupClean!==1||!startupCleanMode||
          (value===offlineStartupMarker&&startupCleanMode!=='verified-windows-recovery'))startupInvalid=true;
        else startupMarkerKind=value;
      }else if(channel==='stderr'&&['BF604_BROWSER_DIAGNOSTIC offline-shell browser-identity-file cdp-transport',
        'BF604_BROWSER_DIAGNOSTIC offline-shell browser-identity-endpoint-timeout cdp-transport'].includes(value)){
        if(++startupDiag!==1)startupInvalid=true;
        else startupDiagStage=value.split(' ')[2];
      }else if(channel==='stderr'&&['BF604_WORKER_SHELL_FAIL browser-identity-file',
        'BF604_WORKER_SHELL_FAIL browser-identity-endpoint-timeout'].includes(value)){
        if(++startupFail!==1||startupDiag!==1||value.split(' ')[1]!==startupDiagStage)startupInvalid=true;
      }else startupInvalid=true;
    }
    if(captureCameraLifecycle&&channel==='stderr'&&!cameraLifecycleFailure){
      const camera=/^BF_CAMERA_LIFECYCLE_DIAGNOSTIC ([a-z-]+) ([a-z-]+) (0|[1-9]\d{0,3})$/.exec(value);
      if(camera&&camera[0]===value&&cameraLifecycleStages.has(camera[1])&&cameraLifecycleCodes.has(camera[2]))
        cameraLifecycleFailure={stage:camera[1],code:camera[2],checks:Number(camera[3])};
    }
    if(captureAvatarObservers&&channel==='stderr'&&!avatarObserversFailure){
      const avatar=/^BF_AVATAR_OBSERVERS_DIAGNOSTIC ([a-z-]+) ([a-z-]+) (0|[1-9]\d{0,3})(?: ([A-Za-z]+\.[A-Za-z]+))?$/.exec(value);
      if(avatar&&avatar[0]===value&&avatarObserverStages.has(avatar[1])&&avatarObserverCodes.has(avatar[2])&&
         (!avatar[4]||(avatar[2].startsWith('cdp-')&&avatarObserverMethods.has(avatar[4]))))
        avatarObserversFailure={stage:avatar[1],code:avatar[2],checks:Number(avatar[3]),...(avatar[4]?{method:avatar[4]}:{})};
    }
    if(captureJournalQueue&&channel==='stderr'&&!journalQueueFailure){
      journalQueueFailure=parseJournalQueueFailure(value)??undefined;
    }
    if(captureMobileWallet&&channel==='stdout'){
      const queue=parseMobileQueueEvidence(value);
      if(queue)mobileQueueByStage.set(queue.stage,mobileQueueByStage.has(queue.stage)?null:queue);
      const inventory=parseMobileInventoryEvidence(value);
      if(inventory)mobileInventoryByStage.set(inventory.stage,mobileInventoryByStage.has(inventory.stage)?null:inventory);
    }
    if(captureMobileWallet&&channel==='stderr'&&!mobileWalletFailure){
      mobileWalletFailure=parseMobileWalletFailure(value)??undefined;
    }
    if(capturePilotTransport&&channel==='stderr'&&!pilotTransportFailure){
      const match=/^BF_PILOT_TRANSPORT ([A-Z_]+)(?: ([A-Za-z]+\.[A-Za-z]+))?$/.exec(value);
      if(match){
        const [,code,method]=match;
        if(pilotTransportMarker({code,method})===value)pilotTransportFailure={code,...(method?{method}:{})};
      }
    }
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
    const content=/^BF_SCREEN_CONTENT_FAIL ([a-z-]+) ([a-z-]+) (\d{1,4})(?: (.+))?$/.exec(value);
    if(channel==='stderr'&&content&&screenContentStages.has(content[1])&&screenContentCodes.has(content[2])&&!screenContentFailure){
      const [,stage,code,checks,suffix]=content;
      const creation=suffix&&screenContentCreationStages.has(stage)?parseBackupCreationEvidence(suffix):null;
      if(suffix===undefined||creation)screenContentFailure={stage,code,checks:Number(checks),...(creation?{creation}:{})};
    }
    const settings=/^BF_SETTINGS_RECOVERY_DIAGNOSTIC ([a-z0-9-]+) ([A-Za-z]+) ([a-z-]+) (\d{1,4})$/.exec(value);
    if(channel==='stderr'&&settings&&settingsStages.has(settings[1])&&settingsCases.has(settings[2])&&settingsCodes.has(settings[3])&&!settingsFailure)
      settingsFailure={stage:settings[1],case:settings[2],code:settings[3],checks:Number(settings[4])};
    const help=/^BF_BACKUP_HELP_DIAGNOSTIC ([a-z0-9-]+) ([a-z-]+) (\d{1,4})(?: (.+))?$/.exec(value);
    if(channel==='stderr'&&help&&backupHelpStages.has(help[1])&&(reasons.has(help[2])||help[2]==='readiness-timeout')&&!backupHelpFailure){
      const [,stage,code,checks,suffix]=help;
      const creation=suffix&&['create-persist','create-receipt'].includes(stage)?parseBackupCreationEvidence(suffix):null;
      if(suffix===undefined||creation)backupHelpFailure={stage,code,checks:Number(checks),...(creation?{creation}:{})};
    }
    const offline = /^BF604_BROWSER_DIAGNOSTIC (pose-egress|offline-shell) ([a-z-]+) ([a-z-]+)$/.exec(value);
    if (offline && offlineBrowserStages[offline[1]].has(offline[2]) &&
        (reasons.has(offline[3]) || (offline[1]==='offline-shell' && offline[3]==='readiness-timeout')) && !offlineBrowserFailure)
      offlineBrowserFailure = { gate: offline[1], stage: offline[2], code: offline[3] };
    if(value==='BF005_RECOVERY_CLEANUP_UNVERIFIED'||
      (captureMobileWallet&&channel==='stderr'&&(value==='BF_MOBILE_REVISION_CLEANUP_UNVERIFIED'||value==='BF_MOBILE_LOCK_TRACE_RESTORE_FAIL')))cleanupUnverified=true;
    const cleanup=/^QA_OWNED_CLEANUP_FAILURE ([a-z-]+) ([a-z-]+)$/.exec(value);
    if(cleanup&&cleanupStages.has(cleanup[1])&&cleanupCodes.has(cleanup[2])&&!cleanupFailure)
      cleanupFailure={stage:cleanup[1],code:cleanup[2]};
  }
  function startupProof(){
    if(startupInvalid||startupClean!==1||startupMarker!==1||startupDiag!==1||startupFail!==1)return {};
    if(startupDiagStage==='browser-identity-file'){
      if(startupMarkerKind===offlineStartupMarker)return {offlineStartupCleanup:true};
      if(startupMarkerKind===offlineStartupLateIdentityMarker)return {offlineStartupLateIdentityCleanup:true};
    }
    if(startupDiagStage==='browser-identity-endpoint-timeout'&&startupMarkerKind===offlineStartupEndpointTimeoutMarker&&
      !startupTimingInvalid&&startupTimingCount===1&&validLateEndpointTiming(offlineStartupTiming))
      return {offlineStartupEndpointTimeoutCleanup:true};
    return {};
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
              // Only the typed stderr wallet envelope may use its own bound.
              const limit=captureMobileWallet&&channel==='stderr'&&buffer.startsWith(MOBILE_WALLET_FAILURE_PREFIX)
                ? MOBILE_WALLET_FAILURE_MAX_LENGTH+1 : MAX_RECOVERY_DIAGNOSTIC_LENGTH;
              if(buffer.length<limit)buffer+=c;
              else{if(offlineStartupRelevant(buffer))startupInvalid=true;if(buffer.startsWith('BF604_STARTUP_TIMING'))startupTimingInvalid=true;buffer='';discard=true;}
            }
          }
        },
        end(){if(!discard&&buffer)line(buffer,channel);buffer='';discard=false;},
      };
    },
    snapshot(){return { ...(stage?{stage}:{}),...(failure?{failure:{...failure}}:{}),...(screenFailure?{screenFailure:{...screenFailure,...(screenFailure.transport?{transport:{...screenFailure.transport}}:{})}}:{}),...(screenContentFailure?{screenContentFailure:{...screenContentFailure,...(screenContentFailure.creation?{creation:{...screenContentFailure.creation}}:{})}}:{}),...(settingsFailure?{settingsFailure:{...settingsFailure}}:{}),...(backupHelpFailure?{backupHelpFailure:{...backupHelpFailure,...(backupHelpFailure.creation?{creation:{...backupHelpFailure.creation}}:{})}}:{}),...(offlineBrowserFailure?{offlineBrowserFailure:{...offlineBrowserFailure}}:{}),...(offlineStartupTiming?{offlineStartupTiming:{...offlineStartupTiming}}:{}),...startupProof(),...(cleanupFailure?{cleanupFailure:{...cleanupFailure}}:{}),...(multitabRace?{multitabRace:{...multitabRace}}:{}),...(pilotTransportFailure?{pilotTransportFailure:{...pilotTransportFailure}}:{}),...(mobileWalletFailure?{mobileWalletFailure:{...mobileWalletFailure}}:{}),...(mobileWalletFailure&&mobileQueueByStage.get(mobileWalletFailure.stage)?{mobileQueueEvidence:{...mobileQueueByStage.get(mobileWalletFailure.stage)}}:{}),...(mobileWalletFailure?.issue==='authority-unknown'&&mobileWalletFailure.revision==='not-started'&&mobileWalletFailure.lock==='granted'&&mobileInventoryByStage.get(mobileWalletFailure.stage)?{mobileInventoryEvidence:{...mobileInventoryByStage.get(mobileWalletFailure.stage)}}:{}),...(journalQueueFailure?{journalQueueFailure:{...journalQueueFailure}}:{}),...(cameraLifecycleFailure?{cameraLifecycleFailure:{...cameraLifecycleFailure}}:{}),...(avatarObserversFailure?{avatarObserversFailure:{...avatarObserversFailure}}:{}),cleanupUnverified };},
  };
}

// Multi-surface functional gates require complete evidence, not
// arbitrary substrings or a single cleanup marker for multiple cases.
const egressDirectives=Object.freeze(['img-src','font-src','media-src','frame-src','object-src','form-action','base-uri']);
const egressScope='connection and selected document-resource CSP plus actual ocular PBR/fallback on exact production HTML; not a complete script, egress or SDK certificate';
const buildHash=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const workerShellScope='generated worker, disposable synthetic shell; no model, real save or product-origin registration';
const browserContracts=Object.freeze({
  'offline-worker-shell':Object.freeze({marker:'BF604_WORKER_SHELL_PASS',failure:'BF604_WORKER_SHELL_FAIL',
    cleanupFailure:'BF604_WORKER_CLEANUP_UNVERIFIED',countField:'checks',minimum:68,browsers:1,
    validate:r=>Object.keys(r).length===5&&r.cleanup===true&&r.scope===workerShellScope&&
      Number.isSafeInteger(r.offlineUpdateRequests)&&r.offlineUpdateRequests>=0&&r.offlineUpdateRequests<=100000&&r.offlineAssetRequests===0}),
  'pose-egress':Object.freeze({marker:'BF604_EGRESS_PASS',failure:'BF604_EGRESS_FAIL',
    cleanupFailure:'BF604_EGRESS_CLEANUP_UNVERIFIED',countField:'enforcedViolations',minimum:3,browsers:1,buildBound:true,
    validate:(r,b)=>Object.keys(r).length===19&&r.canaryRequests===0&&r.positiveControl===1&&
      Array.isArray(r.resourceDirectivesDenied)&&r.resourceDirectivesDenied.length===egressDirectives.length&&
      egressDirectives.every((v,i)=>r.resourceDirectivesDenied[i]===v)&&
      r.baseUnchanged===true&&r.fetchDenied===true&&r.xhrDenied===true&&typeof r.beaconReturnRejected==='boolean'&&
      r.sameOriginFetch===true&&r.cameraCalls===0&&r.ocularFitted===true&&r.ocularGpuDraw===true&&
      r.ocularFallback===true&&r.ocularUnexpectedCsp===0&&r.ocularSaveUnchanged===true&&
      r.indexSha256===b.indexSha256&&r.entrySha256===b.entrySha256&&r.cleanup===true&&r.scope===egressScope}),
  'backup-help':Object.freeze({marker:'BF_BACKUP_HELP_PASS',failure:'BF_BACKUP_HELP_FAIL',
    cleanupFailure:'BF_BACKUP_HELP_CLEANUP_UNVERIFIED',countField:'checks',minimum:56,browsers:1,
    validate:r=>Object.keys(r).length===4&&Array.isArray(r.widths)&&r.widths.length===3&&
      [320,390,428].every((v,i)=>r.widths[i]===v)&&r.playerBytesUnchanged===true&&
      !!r.creation&&Object.keys(r.creation).length===3&&
      ['selectionVerified','queuedBeforeWrite','receiptVerified'].every(k=>r.creation[k]===true)}),
  'screen-content':Object.freeze({marker:'BF_SCREEN_CONTENT_PASS',failure:'BF_SCREEN_CONTENT_FAIL',
    cleanupFailure:'BF_SCREEN_CONTENT_CLEANUP_UNVERIFIED',countField:'checks',minimum:142,browsers:1,
    validate:r=>Object.keys(r).length===6&&r.visual==='not-requested'&&r.profileBytesUnchanged===true&&
      r.manualSteps===4321&&r.savedReps===20&&r.avatar==='cc0'}),
  'finish-save':Object.freeze({marker:'BODYFORGE_FINISH_SAVE_PASS',failure:'BODYFORGE_FINISH_SAVE_FAIL',
    countField:'assertions',minimum:68,browsers:4,caseNames:Object.freeze(['race','quota','conflict','arithmetic']),
    validate:r=>{
      const proof=r.observations?.arithmetic,quota=r.observations?.quotaRetry;
      return !!proof&&Object.keys(proof).length===5&&
        ['typedReason','unchangedWallet','reload','export','durableOriginal'].every(key=>proof[key]===true)&&
        !!quota&&Object.keys(quota).length===5&&
        ['staleStatusObserved','blockedUntilLockReleased','denialObserved','originalsUnchanged','settledBeforeQuotaRelease'].every(key=>quota[key]===true);
    }}),
  'settings-recovery':Object.freeze({marker:'BODYFORGE_SETTINGS_RECOVERY_PASS',failure:'BODYFORGE_SETTINGS_RECOVERY_FAIL',
    countField:'checks',minimum:64,browsers:1,cases:3,widths:Object.freeze([320,360,390,428]),
    faultNames:Object.freeze(['SettingsFaq','ProgressBackupPanel','OfflineReadinessPanel'])}),
  'exercise-catalog':Object.freeze({marker:'BODYFORGE_8_EXERCISE_CATALOG_E2E_PASS',failure:'BODYFORGE_8_EXERCISE_CATALOG_E2E_FAIL',
    countField:'checks',minimum:52,browsers:1}),
  'camera-lifecycle':Object.freeze({marker:'BODYFORGE_CAMERA_LIFECYCLE_PASS',failure:'BODYFORGE_CAMERA_LIFECYCLE_FAIL',
    countField:'checks',minimum:41,browsers:1,beforeCleanup:true,
    validate:r=>Object.keys(r).length===1}),
  'camera-frame-zoom':Object.freeze({marker:'BODYFORGE_CAMERA_FRAME_GATE_PASS',failure:'BODYFORGE_CAMERA_FRAME_GATE_FAIL',
    countField:'checks',minimum:34,browsers:1,beforeCleanup:true,
    validate:r=>Object.keys(r).length===2&&r.geometryTransitionGuard===true}),
  'exercise-motion':Object.freeze({marker:'BODYFORGE_ALL_MOTION_E2E_PASS',failure:'BODYFORGE_ALL_MOTION_E2E_FAIL',
    countField:'modes',minimum:8,browsers:1,
    validate:r=>Object.keys(r).length===3&&r.modes===8&&r.completed===2&&
      r.evidence==='synthetic landmarks and fake browser camera'}),
  'journal':Object.freeze({marker:'BODYFORGE_JOURNAL_PASS',failure:'BODYFORGE_JOURNAL_FAIL',
    countField:'assertions',minimum:221,browsers:1,beforeCleanup:true,crashes:3,
    validate:r=>r.observations?.identityRecovery?.originals===6&&
      r.observations.identityRecovery.calendarOriginals===2&&r.observations.identityRecovery.distinct===true&&
      r.observations.identityRecovery.walletUnchanged===true&&r.observations.identityRecovery.mirrorReplay===true&&
      r.observations.queue?.workouts===1&&r.observations.queue?.xp===185&&r.observations.queue?.coins===65&&
      ['reload','close','crash'].every(k=>r.observations['prelock-'+k]?.floor===1)&&
      r.observations.beforePrimary?.repetitions===20&&
      ['explicitReview','cancelPreserved','walletBytesPreserved','receiptVerified','journalSettled','exactReload'].every(k=>r.observations.afterPrimary?.[k]===true)&&
      ['cancelPreserved','changedBackupRefused','receiptOnly','sameDocument','pendingIdentityPreserved','oneReward','keyboardReview','keyboardCancel','refusedFocus','liveStatus'].every(k=>r.observations.pendingReview?.[k]===true)&&
      ['heldModule','readableStatus'].every(k=>r.observations.recoveryLoading?.[k]===true)}),
  'dedup-recovery':Object.freeze({marker:'BODYFORGE_DEDUP_RECOVERY_PASS',failure:'BODYFORGE_JOURNAL_FAIL',
    countField:'assertions',minimum:42,browsers:1,beforeCleanup:true,crashes:0,
    validate:r=>r.observations?.dedupRecovery?.fixtureWorkouts===65&&
      r.observations.dedupRecovery.visibleHistory===60&&r.observations.dedupRecovery.actualIndexedDB===true&&
      r.observations.dedupRecovery.actualReloads===2&&r.observations.dedupRecovery.explicitBackupRestore===true&&
      r.observations.dedupRecovery.cameraInvoked===false&&r.observations.hotDedupRecovery?.nativeStorageEvent===true&&
      r.observations.hotDedupRecovery.emptyJournals===true&&r.observations.hotDedupRecovery.recoveredView?.reason==='reward-identities'}),
  'same-origin-cutover':Object.freeze({marker:'BODYFORGE_SAME_ORIGIN_CUTOVER_PASS',failure:'BODYFORGE_SAME_ORIGIN_CUTOVER_FAIL',
    countField:'assertions',minimum:330,browsers:1,beforeCleanup:true,
    validate:r=>Object.keys(r).length===31&&r.compiledSource===true&&r.compiledCutover===true&&r.exactStaging===true&&
      r.staleSourceBlocked===true&&r.actualActivationAbort===true&&r.explicitResume===true&&r.mainEntryV3Routing===true&&
      r.staleWriterBlocked===true&&r.noDualWrite===true&&r.legacyDriftBlocked===true&&r.missingMarkerBlocked===true&&
      r.missingTargetBlocked===true&&r.foreignAuthorityBlocked===true&&r.mainEntryNoAutoMigration===true&&
      r.mainEntryWorkerFence===true&&r.mainEntryLostBindingBlocked===true&&r.portableRecoveryDownloaded===true&&
      r.recoveryReadAfterLoss===true&&r.staleRecoveryUnknown===true&&r.tamperedRecoveryRejected===true&&r.recoveryNoWrites===true&&
      r.liveLegacyStagedFence===true&&r.liveLegacyActiveFence===true&&r.realWorkerLifecycle===true&&
      r.lateOfflineRegistrationBlocked===true&&r.realCachedEntryBlocked===true&&r.reopenAfterWorkerRelease===true&&r.legacyReceiptPreserved===true&&r.productionRouting===true&&r.physicalCamera===false}),
  'recovery-anchor':Object.freeze({marker:'BODYFORGE_RECOVERY_ANCHOR_PASS',failure:'BODYFORGE_RECOVERY_ANCHOR_FAIL',
    countField:'assertions',minimum:59,browsers:1,beforeCleanup:true,
    validate:r=>Object.keys(r).length===13&&r.actualIndexedDB===true&&r.exactLiveCheckpoint===true&&r.sealRace===true&&
      r.strictAbort===true&&r.revokeBeforeSyntheticWrite===true&&r.staleCheckpointBlocked===true&&r.actualTargetDeletion===true&&
      r.oneReservation===true&&r.corruptionPreserved===true&&r.walletRecreated===false&&r.productionRouting===false&&r.physicalCamera===false}),
  'writer-version-fence':Object.freeze({marker:'BF102_WRITER_VERSION_FENCE_PASS',failure:'BF102_WRITER_VERSION_FENCE_FAIL',
    countField:'assertions',minimum:80,browsers:1,beforeCleanup:true,
    validate:r=>Object.keys(r).length===12&&
      r.actualIndexedDB===true&&r.exactPhysicalPreserved===true&&r.staleRevisionRefused===true&&
      r.sameRevisionDriftRefused===true&&r.missingNoCreate===true&&r.lateBlockedUpgradeAborted===true&&
      r.actualUpgradeAbort===true&&r.oneWinner===true&&r.oldAdapterRefused===true&&
      r.syntheticOnly===true&&r.gameplayIntegration===false}),
  'initial-protection':Object.freeze({marker:'BF102_INITIAL_PROTECTION_PASS',failure:'BF102_INITIAL_PROTECTION_FAIL',
    countField:'assertions',minimum:120,browsers:1,beforeCleanup:true,
    validate:r=>Object.keys(r).length===18&&r.actualIndexedDB===true&&r.actualWebLocks===true&&
      r.actualLocalStorage===true&&r.noWritePreview===true&&r.oneUsePreview===true&&r.oldWriterPreserved===true&&
      r.lateMarkerDriftBlocked===true&&r.exactFence===true&&r.strictSealResume===true&&r.pendingNoGameplay===true&&
      r.anchorLossNoCreate===true&&r.targetLossNoCreate===true&&r.explicitMigrationProof===true&&r.strictAdmission===true&&r.legacySealDenied===true&&r.freshExportBoundary===true&&r.syntheticOnly===true}),
  'protected-writer':Object.freeze({marker:'BF102_PROTECTED_WRITER_PASS',failure:'BF102_PROTECTED_WRITER_FAIL',
    countField:'assertions',minimum:123,browsers:1,beforeCleanup:true,
    validate:r=>Object.keys(r).length===13&&
      r.actualIndexedDB===true&&r.actualWebLocks===true&&r.oldWalletRefused===true&&
      r.oldAnchorRefused===true&&r.atomicAnchorBirth===true&&r.revocationBeforeCallback===true&&
      r.failedRevocationNoMutation===true&&r.failedWalletKeepsRevoked===true&&r.exactSinglePayout===true&&
      r.missingTargetNoCreate===true&&r.syntheticOnly===true&&r.productionRouting===false}),
  'protected-controller':Object.freeze({marker:'BF102_PROTECTED_CONTROLLER_PASS',failure:'BF102_PROTECTED_CONTROLLER_FAIL',
    countField:'assertions',minimum:120,browsers:1,beforeCleanup:true,
    validate:r=>Object.keys(r).length===16&&
      r.actualIndexedDB===true&&r.actualWebLocks===true&&r.actualController===true&&
      r.onePreparation===true&&r.parkedCompletion===true&&r.settlementAbort===true&&
      r.reopenPaysOnce===true&&r.inspectionSeparated===true&&r.missingNoCreate===true&&
      r.arithmeticRefusal===true&&r.arithmeticExact===true&&r.arithmeticReopen===true&&r.arithmeticExport===true&&
      r.syntheticOnly===true&&r.productionRouting===false}),
  'reserved-recovery-stage':Object.freeze({marker:'BF102_RESERVED_RECOVERY_STAGE_PASS',failure:'BF102_RESERVED_RECOVERY_STAGE_FAIL',
    countField:'assertions',minimum:119,browsers:1,beforeCleanup:true,
    validate:r=>Object.keys(r).length===15&&
      r.actualIndexedDB===true&&r.actualWebLocks===true&&r.paidHistoryExact===true&&
      r.parkedEvidenceExact===true&&r.reserveAbort===true&&r.birthAbort===true&&
      r.oneGeneration===true&&r.sameRevisionDriftRefused===true&&r.existingEmptyRefused===true&&
      r.bindingAbort===true&&r.bindingPreparedOnce===true&&r.preparedGameplayDenied===true&&
      r.noActivation===true&&r.syntheticOnly===true}),
  'reserved-finalization':Object.freeze({marker:'BF102_RESERVED_FINALIZATION_PASS',failure:'BF102_RESERVED_FINALIZATION_FAIL',
    countField:'assertions',minimum:116,browsers:1,beforeCleanup:true,
    supplement:Object.freeze({marker:'BF102_FINALIZED_ADMISSION_EVIDENCE_PASS',minimum:23,
      validate:r=>Object.keys(r).length===6&&r.actualIndexedDB===true&&r.actualWebLocks===true&&
        r.readOnly===true&&r.gameplayDenied===true&&r.syntheticOnly===true}),
    validate:r=>Object.keys(r).length===14&&
      r.actualIndexedDB===true&&r.actualWebLocks===true&&r.actualLocalStorage===true&&
      r.paidHistoryExact===true&&r.parkedEvidenceExact===true&&r.coreDriftRefused===true&&
      r.workerInventoryRefused===true&&r.markerFault===true&&r.finalizationAbort===true&&
      r.oneFinalization===true&&r.consumedReservationNoCreate===true&&r.gameplayDenied===true&&
      r.syntheticOnly===true}),
  'recovered-activation':Object.freeze({marker:'BF102_RECOVERED_ACTIVATION_PASS',failure:'BF102_RECOVERED_ACTIVATION_FAIL',
    countField:'assertions',minimum:198,browsers:1,beforeCleanup:true,
    validate:r=>Object.keys(r).length===14&&Number.isSafeInteger(r.activationAssertions)&&
      r.activationAssertions>=91&&r.assertions>=107+r.activationAssertions&&
      r.actualIndexedDB===true&&r.actualWebLocks===true&&r.activationAbort===true&&
      r.oneActivation===true&&r.liveAuthority===true&&r.lateMarkerFence===true&&
      r.oneReward===true&&r.secondRecovery===true&&r.anchorLossNoCreate===true&&
      r.oldRouteBlocked===true&&r.syntheticOnly===true&&r.productionRouting===false}),
  'initial-protection-ui':Object.freeze({marker:'BF102_INITIAL_PROTECTION_UI_PASS',failure:'BF102_INITIAL_PROTECTION_UI_FAIL',
    countField:'assertions',minimum:118,browsers:1,beforeCleanup:true,
    validate:r=>Object.keys(r).length===11&&r.compiledRoute===true&&r.actualFileInputs===true&&
      r.actualDownload===true&&r.explicitSteps===true&&r.oldWriterPreserved===true&&r.strictSealResume===true&&
      r.ordinaryAdmission===true&&r.markerDriftBlocked===true&&r.anchorLossNoCreate===true&&r.syntheticOnly===true}),
  'pending-recovery-ui':Object.freeze({marker:'BF102_PENDING_RECOVERY_UI_PASS',failure:'BF102_PENDING_RECOVERY_UI_FAIL',
    countField:'assertions',minimum:128,browsers:1,beforeCleanup:true,
    validate:r=>Object.keys(r).length===14&&Number.isSafeInteger(r.uiAssertions)&&r.uiAssertions>=107&&
      r.assertions>=21+r.uiAssertions&&r.compiledRoute===true&&r.readOnlyPreview===true&&
      r.oneUsePreview===true&&r.liveAuthority===true&&r.actualFileInputs===true&&r.explicitSteps===true&&
      r.exactResume===true&&r.partialFinalizationResume===true&&r.markerDriftBlocked===true&&
      r.anchorLossNoCreate===true&&r.gameplayDenied===true&&r.syntheticOnly===true}),
  'recovered-ui':Object.freeze({marker:'BF102_RECOVERED_UI_PASS',failure:'BF102_RECOVERED_UI_FAIL',
    countField:'assertions',minimum:156,browsers:1,beforeCleanup:true,
    validate:r=>Object.keys(r).length===11&&Number.isSafeInteger(r.uiAssertions)&&r.uiAssertions>=49&&
      r.assertions>=107+r.uiAssertions&&r.compiledRoute===true&&r.actualFileInputs===true&&
      r.actualDownload===true&&r.confirmationRequired===true&&r.exactActivation===true&&
      r.sealReadback===true&&r.markerDriftBlocked===true&&r.anchorLossNoCreate===true&&r.syntheticOnly===true}),
  'compiled-pilot':Object.freeze({marker:'BODYFORGE_COMPILED_PILOT_PASS',failure:'BODYFORGE_COMPILED_PILOT_FAIL',
    countField:'assertions',minimum:256,browsers:1,beforeCleanup:true,
    validate:r=>Object.keys(r).length===30&&r.compiledSource===true&&r.compiledPilot===true&&r.isolatedOrigins===5&&
      r.legacyReceiptBound===true&&r.legacyExportReceiptPreserved===true&&r.legacyImportReceiptPreserved===true&&r.legacyStaleReceiptPreserved===true&&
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
  'legacy-revision-publication':Object.freeze({marker:'BF_LEGACY_REVISION_PUBLICATION_PASS',failure:'BF_LEGACY_REVISION_PUBLICATION_FAIL',
    countField:'checks',minimum:186,browsers:1,beforeCleanup:true,
    validate:r=>Object.keys(r).length===30&&
      ['actualIndexedDB','actualWebLocks','actualDeadlineRefused','sameDocumentOnly','noCallbackReplay','foreignDriftRefused','freshMismatchRefused','syntheticOnly',
       'readOnlyNoCreate','bootstrapFailureNoMutation','emptyStoreRequiresReview','firstPostimageRecovery','observedReceiptLossRefused','sameDocumentRebootstrapRefused','preimageDigestTimeoutRefused','postimageDigestTimeoutUnconfirmed','lateDigestIgnored','reviewDigestTimeoutRefused','confirmedPreimageReadAbortRetried','persistentPreimageReadAbortRefused','preimageReadDriftRefused','confirmedBootstrapReadBackAbortRetried','admissionReadRetryBudgetBounded','bootstrapReadBackDriftRefused','authorityInventoryTimeoutRefused','authorityExplicitRetryOnce','cancelledAuthorityReleasesLock','lateCancelledAuthorityIgnored','cancelledRetirementRemainsFenced'].every(key=>r[key]===true)}),
  'steps-feedback':Object.freeze({marker:'BF405_STEPS_FEEDBACK_PASS',failure:'BF405_STEPS_FEEDBACK_FAIL',
    cleanupFailure:'BF405_STEPS_FEEDBACK_CLEANUP_UNVERIFIED',countField:'checks',minimum:41,browsers:1,buildBound:true,
    validate:(r,b)=>Object.keys(r).length===9&&r.syntheticOnly===true&&r.playerBytesUnchanged===true&&
      r.cameraCalls===0&&r.uncaughtExceptions===0&&r.stepWriteAttempts===4&&
      Array.isArray(r.feedbackSequence)&&r.feedbackSequence.length===12&&
      ['draftUnsaved','saved','draftUnsaved','invalidCount','draftUnsaved','writeFailed','saved',
       'draftUnsaved','otherTabDraft','otherTabDraft','saved','none'].every((value,i)=>r.feedbackSequence[i]===value)&&
      r.indexSha256===b.indexSha256&&r.entrySha256===b.entrySha256}),
  'forge-write-motion':Object.freeze({marker:'BODYFORGE_FORGE_WRITE_MOTION_PASS',failure:'BODYFORGE_FORGE_WRITE_MOTION_FAIL',
    cleanupFailure:'BODYFORGE_FORGE_WRITE_MOTION_CLEANUP_UNVERIFIED',countField:'checks',minimum:7,browsers:1,buildBound:true,
    validate:(r,b)=>Object.keys(r).length===9&&r.checks===7&&r.indexSha256===b.indexSha256&&r.entrySha256===b.entrySha256&&
      ['syntheticOnly','exactDebit','unchangedWhileHeld','sameCanvas','motionSuspended','motionResumed'].every(k=>r[k]===true)}),
  'journal-gate':Object.freeze({marker:'BODYFORGE_JOURNAL_GATE_E2E_PASS',failure:'BODYFORGE_JOURNAL_GATE_E2E_FAIL',
    countField:'assertions',minimum:30,browsers:1,beforeCleanup:true,
    validate:r=>Object.keys(r).length===12&&
      ['actualIndexedDB','actualWebLocks','syntheticOnly','queueCancelNoWrite','sharedOwnedFailure',
       'exclusiveOwnedFailure','walletAndJournalUnchanged','commitReadbackFence','exactlyOnceReward',
       'recoveryPreservesResult','noUncaughtErrors'].every(k=>r[k]===true)}),
  'multitab':Object.freeze({marker:'BODYFORGE_MULTITAB_PASS',failure:'BODYFORGE_MULTITAB_FAIL',
    countField:'assertions',minimum:56,browsers:1,beforeCleanup:true,
    validate:r=>r.observations?.criticalSection?.resultA?.status==='saved'&&
      r.observations.criticalSection.resultB?.status==='conflict'&&
      Number.isSafeInteger(r.observations.criticalSection.staleWallet?.reads)&&
      r.observations.criticalSection.staleWallet.reads>0&&r.observations.criticalSection.staleWallet.writes===0&&
      r.observations.criticalSection.finalCoins===110&&r.observations.criticalSection.backupCoins===100&&
      r.observations.publication?.retriedOnce===true&&r.observations.publication.exactWalletWrites===true&&
      ['failed','noReplay','released','walletUnchanged'].every(k=>r.observations.ownedWriteFailure?.[k]===true)&&
      ['bothWritesFailed','changedReviewRefused','exactWalletPreserved','normalSavingResumed']
        .every(key=>r.observations.explicitReconciliation?.[key]===true)&&
      ['blockedBeforeReview','changedBackupRefused','confirmationReadOnlyWallet','explicitRestoreQuarantined'].every(key=>r.observations.damagedReconciliation?.[key]===true)&&
      r.observations.lifecycle?.abortResult?.status==='cancelled'&&
      r.observations.lifecycle.navigationPreserved===true&&r.observations.lifecycle.unsupportedPreserved===true&&
      ['realStorageEvent','queuedLatestCancelled','queuedPageReloadCancelled','queuedPageCloseCancelled',
        'supersededSnapshotPreserved','purchaseTimeoutRetryOnce','recoveryProtected','unsupportedMutationRefused']
        .every(k=>r.observations.ui?.[k]===true)}),
  'pulse-identity':Object.freeze({marker:'BF107_PULSE_IDENTITY_PASS',failure:'BF107_PULSE_IDENTITY_FAIL',
    cleanupFailure:'BF107_PULSE_IDENTITY_CLEANUP_UNVERIFIED',countField:'checks',minimum:19,browsers:1,buildBound:true,
    validate:(r,b)=>Object.keys(r).length===10&&r.syntheticOnly===true&&r.playerBytesUnchanged===true&&
      Array.isArray(r.rangeSequence)&&r.rangeSequence.length===3&&[7,30,7].every((v,i)=>r.rangeSequence[i]===v)&&
      Array.isArray(r.confirmedSessions)&&r.confirmedSessions.length===3&&[1,2,1].every((v,i)=>r.confirmedSessions[i]===v)&&
      r.comparisonWithheld===true&&r.cameraCalls===0&&r.uncaughtExceptions===0&&
      r.indexSha256===b.indexSha256&&r.entrySha256===b.entrySha256}),
  'pulse-calendar':Object.freeze({marker:'BF107_PULSE_CALENDAR_PASS',failure:'BF107_PULSE_CALENDAR_FAIL',
    cleanupFailure:'BF107_PULSE_CALENDAR_CLEANUP_UNVERIFIED',countField:'checks',minimum:23,browsers:1,buildBound:true,
    validate:(r,b)=>{
      const {recovery,...base}=r;
      return browserContracts['pulse-identity'].validate(base,b)&&recovery&&typeof recovery==='object'&&
        !Array.isArray(recovery)&&Object.keys(recovery).length===7&&recovery.identityCount===3&&
        recovery.day==='2026-12-09'&&recovery.sessions===2&&recovery.reps===40&&
        recovery.priorSessions===0&&recovery.delta===2&&recovery.exact===true;
    }}),
  'resilience':Object.freeze({marker:'BODYFORGE_RESILIENCE_E2E_PASS',failure:'BODYFORGE_RESILIENCE_E2E_FAIL',
    countField:'assertions',minimum:73,browsers:1,beforeCleanup:true,assertionLine:true,networkProof:true}),
});
// Pulse failures retain only a bounded stage, error category and assertion count.
const pulseStages=new Set(['preflight','browser','connect','configure','navigate','profile-ready',
  'entry-hash','index-hash','seed-readback','activity-ready','range-7-first','range-30','range-7-return',
  'calendar-recovery','save-invariance','camera','exceptions','complete']);
function validPulseFailure(kind,stage,code,checks){
  const limit=kind==='pulse-calendar'?23:kind==='pulse-identity'?19:-1;
  return limit>=0&&pulseStages.has(stage)&&(kind==='pulse-calendar'||stage!=='calendar-recovery')&&
    screenContentCodes.has(code)&&Number.isSafeInteger(checks)&&checks>=0&&checks<=limit;
}
export function pulseFailureMarker(kind,stage,error,checks){
  const code=screenContentFailureCode(error);
  if(!validPulseFailure(kind,stage,code,checks))throw Error('invalid pulse diagnostic');
  return (kind==='pulse-calendar'?'BF107_PULSE_CALENDAR_FAIL':'BF107_PULSE_IDENTITY_FAIL')+' '+stage+' '+code+' '+checks;
}
function parsePulseFailure(kind,value){
  const marker=kind==='pulse-calendar'?'BF107_PULSE_CALENDAR_FAIL':kind==='pulse-identity'?'BF107_PULSE_IDENTITY_FAIL':null;
  if(!marker||!value.startsWith(marker+' ')||value.length>120)return null;
  const match=/^([a-z0-9-]+) ([a-z-]+) (0|[1-9][0-9]?)$/.exec(value.slice(marker.length+1));
  if(!match||match[0]!==value.slice(marker.length+1))return null;
  const [,stage,code,count]=match,checks=Number(count);
  return validPulseFailure(kind,stage,code,checks)?{stage,code,checks}:null;
}
// Manual steps failures use the same bounded browser-evidence channel as pulse.
const stepsFeedbackStages=new Set(['preflight','browser-launch','browser-identity','browser-target','connect','configure',
  'entry','verify-build','open-editor','initial-state','first-save','invalid-count','write-failure',
  'peer-update','day-rollover','final']);
const stepsFeedbackCodes=new Map([['ERR_ASSERTION','assertion'],['QA_STEPS_READINESS_TIMEOUT','readiness-timeout'],
  ['QA_STEPS_EVALUATION','page-evaluation'],['QA_STEPS_NAVIGATION','navigation'],['QA_CDP_TIMEOUT','cdp-timeout'],
  ['QA_CDP_PROTOCOL','cdp-protocol'],['QA_CDP_SEND','cdp-send'],['QA_CDP_OPEN_TIMEOUT','cdp-open'],
  ['QA_CDP_CLOSED','cdp-closed'],['QA_CDP_SOCKET_ERROR','cdp-socket'],['QA_CDP_EVENT','cdp-event'],
  ['QA_CDP_INVALID_MESSAGE','cdp-invalid'],['QA_CDP_INVALID_METHOD','cdp-invalid']]);
const stepsFeedbackCodeSet=new Set(['identity','unclassified',...stepsFeedbackCodes.values()]);
function validStepsFeedbackFailure(stage,code,checks){return stepsFeedbackStages.has(stage)&&stepsFeedbackCodeSet.has(code)&&
  Number.isSafeInteger(checks)&&checks>=0&&checks<=9999;}
export function stepsFeedbackFailureMarker(stage,error,checks){
  const code=error?.name==='OwnershipError'?'identity':stepsFeedbackCodes.get(error?.code)??'unclassified';
  return validStepsFeedbackFailure(stage,code,checks)?'BF405_STEPS_FEEDBACK_FAIL '+stage+' '+code+' '+checks:null;
}
function parseStepsFeedbackFailure(kind,value){
  if(kind!=='steps-feedback'||value.length>120)return null;
  const m=/^BF405_STEPS_FEEDBACK_FAIL ([a-z-]+) ([a-z-]+) (0|[1-9]\d{0,3})$/.exec(value);
  if(!m||m[0]!==value||!validStepsFeedbackFailure(m[1],m[2],Number(m[3])))return null;
  return {stage:m[1],code:m[2],checks:Number(m[3])};
}
const browserId=/^\/devtools\/browser\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const cleanupProof=/^QA_OWNED_CLEANUP PASS attempts=([1-9]\d*) mode=(?:graceful-windows-verified|verified-windows-recovery) exactProfileBefore=(\d+) terminated=(\d+) remaining=0$/;
export function createBrowserEvidence(kind,expectedBuild){
  if(!Object.hasOwn(browserContracts,kind))throw Error('unknown browser evidence contract');
  const spec=browserContracts[kind];
  let build;
  if(spec.buildBound){
    if(!expectedBuild||typeof expectedBuild!=='object'||Array.isArray(expectedBuild)||Object.keys(expectedBuild).length!==2||
      !Object.hasOwn(expectedBuild,'indexSha256')||!Object.hasOwn(expectedBuild,'entrySha256')||
      !buildHash(expectedBuild.indexSha256)||!buildHash(expectedBuild.entrySha256))throw Error('invalid expected browser build');
    build=Object.freeze({indexSha256:expectedBuild.indexSha256,entrySha256:expectedBuild.entrySha256});
  }
  let launched=0,cleaned=0,closedCases=0,reports=0,checks=0,faultCases=0,networkProofs=0,crashes,reason;
  let supplementReports=0,supplementChecks=0,pulseFailure,stepsFeedbackFailure;
  const identities=new Set();
  const fail=code=>{reason??=code;};
  const relevant=value=>['QA_OWNED_BROWSER','QA_OWNED_CLEANUP','QA_OWNED_PAGE_CLOSE','QA_CASE_CLOSED','QA_OPTIONAL_FAULT_PROOF','QA_RESILIENCE_NETWORK_PROOF','QA_RESILIENCE_REMOTE_BLOCKED','BF_MOTION_CLEANUP_UNVERIFIED',spec.marker,spec.failure,...(spec.cleanupFailure?[spec.cleanupFailure]:[]),...(spec.supplement?[spec.supplement.marker]:[])]
    .some(prefix=>value.startsWith(prefix));
  function line(raw,channel){
    const value=raw.endsWith('\r')?raw.slice(0,-1):raw;
    if(!relevant(value))return;
    if(value.startsWith(spec.failure)||(spec.cleanupFailure&&value.startsWith(spec.cleanupFailure))||value.startsWith('BF_MOTION_CLEANUP_UNVERIFIED')||value.startsWith('QA_RESILIENCE_REMOTE_BLOCKED')||value.startsWith('QA_OWNED_PAGE_CLOSE')||
        value.startsWith('QA_OWNED_CLEANUP FAIL')||value.startsWith('QA_OWNED_CLEANUP_FAILURE')){
      if(channel==='stderr'&&!pulseFailure)pulseFailure=parsePulseFailure(kind,value)??undefined;
      if(channel==='stderr'&&!stepsFeedbackFailure)stepsFeedbackFailure=parseStepsFeedbackFailure(kind,value)??undefined;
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
    if(spec.supplement&&value.startsWith(spec.supplement.marker)){
      supplementReports=Math.min(supplementReports+1,2);
      try{
        const prefix=spec.supplement.marker+' ';
        if(supplementReports!==1||launched!==spec.browsers||cleaned!==0||reports||!value.startsWith(prefix))throw Error();
        const body=JSON.parse(value.slice(prefix.length));
        if(!body||typeof body!=='object'||Array.isArray(body)||!Number.isSafeInteger(body.assertions)||
          body.assertions<spec.supplement.minimum||body.assertions>100000||!spec.supplement.validate(body))throw Error();
        supplementChecks=body.assertions;
      }catch{fail('invalid-supplement');}
      return;
    }
    if(value.startsWith(spec.marker)){
      reports=Math.min(reports+1,2);
      try{
        if(reports!==1||!value.startsWith(spec.marker+' ')||launched!==spec.browsers||
            (spec.beforeCleanup?cleaned!==0:kind!=='exercise-catalog'&&cleaned!==spec.browsers)||
            (spec.caseNames&&closedCases!==spec.caseNames.length)||
            (spec.faultNames&&faultCases!==spec.faultNames.length)||
            (spec.networkProof&&networkProofs!==1)||(spec.supplement&&supplementReports!==1))throw Error();
        const body=value.slice(spec.marker.length+1);
        const result=spec.assertionLine?{assertions:/^assertions=([1-9]\d*)$/.test(body)?Number(body.slice(11)):NaN}:JSON.parse(body);
        if(!result||typeof result!=='object'||Array.isArray(result))throw Error();
        const n=result[spec.countField];
        if(!Number.isSafeInteger(n)||n<spec.minimum||n>100000||
          (spec.supplement&&n<spec.minimum-spec.supplement.minimum+supplementChecks))throw Error();
        if(spec.caseNames&&result.completedCases!==spec.caseNames.length)throw Error();
        if(spec.cases!==undefined&&(result.cases!==spec.cases||
            !Array.isArray(result.widths)||result.widths.length!==spec.widths.length||
            !spec.widths.every((w,i)=>result.widths[i]===w)))throw Error();
        if(spec.validate&&!spec.validate(result,build))throw Error();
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
        (!spec.caseNames||closedCases===spec.caseNames.length)&&(!spec.faultNames||faultCases===spec.faultNames.length)&&(!spec.networkProof||networkProofs===1)&&(!spec.supplement||supplementReports===1&&supplementChecks>=spec.supplement.minimum);
      return {pass:!reason&&complete,expectedBrowsers:spec.browsers,launched,cleaned,closedCases,reports,checks,
        ...(spec.supplement?{supplementReports,supplementChecks}:{}),...(spec.faultNames?{faultCases}:{}),...(spec.networkProof?{networkProofs}:{}),...(spec.crashes!==undefined&&crashes!==undefined?{crashes}:{}),...(pulseFailure?{pulseFailure:{...pulseFailure}}:{}),...(stepsFeedbackFailure?{stepsFeedbackFailure:{...stepsFeedbackFailure}}:{}),...(reason?{reason}:!complete?{reason:'incomplete-evidence'}:{})};
    },
  };
}
