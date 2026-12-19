// BF-107: production browser proof with only synthetic, disposable profile data.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { requirePreviewOrigin, waitForOwnedBrowser, newOwnedPage, cleanupOwnedChrome } from './owned-chrome.mjs';
import { pulseFailureMarker } from './release-gate-diagnostics.mjs';
import { navigateInitialPulse } from './pulse-initial-navigation.mjs';

const origin = process.env.BODYFORGE_QA_ORIGIN;
const args=process.argv.slice(2);
assert.ok(args.length===0||(args.length===1&&args[0]==='--calendar'),'unknown pulse scenario');
const calendar=args.length===1;
const marker=calendar?'BF107_PULSE_CALENDAR':'BF107_PULSE_IDENTITY';
const kind=calendar?'pulse-calendar':'pulse-identity';
const prefix=calendar?'bf-pulse-calendar-':'bf-pulse-identity-';
const calendarStart=Date.parse('2026-12-08T12:00:00Z');

// Change only this disposable document's clock. Wall-time based timeouts
// still advance normally. UTC is pinned independently in the browser.
function installCalendarClock(start, allowedOrigin){
  if(location.origin!==allowedOrigin)return;
  const RealDate=globalThis.Date;
  let offset=start-RealDate.now(),advanced=false;
  globalThis.Date=new Proxy(RealDate,{
    construct(target,args){return Reflect.construct(target,args.length?args:[RealDate.now()+offset])},
    apply(){return new RealDate(RealDate.now()+offset).toString()},
    get(target,key,receiver){return key==='now'?()=>RealDate.now()+offset:Reflect.get(target,key,receiver)},
  });
  window.__bfAdvanceCalendar=()=>{
    if(advanced)return false;
    advanced=true;offset+=86400000;
    document.dispatchEvent(new Event('visibilitychange'));
    return true;
  };
}
const key = 'bodyforge:pilot:v1';
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const pending = new Map();
let profile, chrome, identity, ws, completion, seq = 0, checks = 0, exceptions = 0, stage='preflight';
const fault=(code,message)=>Object.assign(Error(message),{code});

function check(ok, label) {
  assert.ok(ok, label);
  checks++;
  console.log('PASS', label);
}
function cdp(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = ++seq;
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(Object.assign(fault('QA_CDP_TIMEOUT','CDP timeout'),{screenCdp:{kind:'timeout',method}}));
    }, 12000);
    pending.set(id, { resolve, reject, timer, method });
    try { ws.send(JSON.stringify({ id, method, params })); }
    catch { clearTimeout(timer); pending.delete(id); reject(fault('QA_CDP_SEND','CDP send failed')); }
  });
}
async function js(expression) {
  const result = await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (result.exceptionDetails) throw fault('QA_SCREEN_EVALUATION','Browser evaluation failed');
  return result.result.value;
}
async function until(expression, label) {
  const deadline = Date.now() + 30000;
  while (Date.now() < deadline) {
    if (await js(expression)) return true;
    await pause(120);
  }
  throw fault('QA_READINESS_TIMEOUT','Readiness timeout: '+label);
}
async function click(selector) {
  const s = JSON.stringify(selector);
  await until('(()=>{const b=document.querySelector('+s+');return !!b&&!b.disabled})()', 'enabled '+selector);
  check(await js('(()=>{const b=document.querySelector('+s+');if(!b||b.disabled)return false;b.click();return true})()'), 'click '+selector);
}
async function setRange(range, sessions) {
  await js('(()=>{const e=document.querySelector("#pulse-activity-range");e.value='+JSON.stringify(String(range))+';e.dispatchEvent(new Event("change",{bubbles:true}));return true})()');
  await until('document.querySelector(".pulse-date-strip")?.dataset.period==='+JSON.stringify(String(range)), 'range '+range);
  const rangeSize=await js('document.querySelectorAll(".pulse-date-button").length');
  check(rangeSize===range, 'calendar size '+range);
  const sessionCount=await js('document.querySelector("[data-period-sessions]")?.dataset.periodSessions');
  check(sessionCount===String(sessions), 'only undisputed sessions in '+range+' days');
  const withheld=await js('document.querySelector(".pulse-trend-card")?.dataset.historyLimited==="true"&&document.querySelector(".pulse-comparison")?.dataset.pulseDelta==="unavailable"&&!document.querySelector("[data-prior-sessions]")');
  check(withheld, 'comparison withheld for incomplete history '+range);
  check(await js('document.querySelector("[data-period-reps]")?.dataset.periodReps==='+JSON.stringify(String(sessions*20))), 'only undisputed repetitions '+range);
  return {range:rangeSize,sessions:Number(sessionCount),withheld};
}
try {
  const build = await requirePreviewOrigin(origin, process.env.BODYFORGE_QA_EXPECT_ENTRY_SHA256);
  const expectedIndex=process.env.BODYFORGE_QA_EXPECT_INDEX_SHA256;
  assert.match(expectedIndex??'',/^[a-f0-9]{64}$/,'expected production index SHA-256 required');
  // Both modes use the same fixed local calendar and explicit UTC timezone.
  const row = (id, offset) => ({ id, finishedAt: new Date(Date.UTC(2026,11,8-offset,1)).toISOString(),
    durationMs:35000, repetitions:20, xp:120 });
  const seed = JSON.stringify({
    xp: calendar?360:960, coins: calendar?105:280,
    workouts: calendar?[row('future',-1),row('confirmed',1),row('older-confirmed',20)]
      :[row('disputed-week',0), row('disputed-week',7), row('disputed-month',0), row('disputed-month',30), row('confirmed',1), row('older-confirmed',20),
        // A JS parser can turn November 31 into December 1, and an unzoned
        // timestamp into a device-dependent instant. Both remain in storage,
        // but neither may add a confirmed session to the 7/30-day view.
        {...row('impossible-date',1),finishedAt:'2026-11-31T01:00:00Z'},
        {...row('missing-zone',0),finishedAt:'2026-12-08T01:00:00'}],
    game:{created:true,nickname:'PULSE QA',build:'lean',muscles:{arms:0,core:0,legs:0,back:0},
      outfit:'base',ownedOutfits:['base'],lastLoginDay:null,lastQuestClaimDay:null,highestClearedFloor:0,bestGhost:null}
  });
  stage='browser';
  profile = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  chrome = spawn(process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', [
    '--headless=new','--disable-webgl','--no-first-run','--no-default-browser-check','--disable-background-networking',
    '--disable-component-update','--no-proxy-server','--remote-debugging-address=127.0.0.1','--remote-debugging-port=0',
    '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1','--user-data-dir='+profile,'about:blank'
  ], { stdio:'ignore', windowsHide:true });
  identity = await waitForOwnedBrowser(profile, chrome);
  const tab = await newOwnedPage(identity);
  stage='connect';
  ws = new WebSocket(tab.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    const timer=setTimeout(()=>reject(fault('QA_CDP_OPEN','CDP open timeout')),5000);
    ws.addEventListener('open',()=>{clearTimeout(timer);resolve()},{once:true});
    ws.addEventListener('error',()=>{clearTimeout(timer);reject(fault('QA_CDP_OPEN','CDP open failed'))},{once:true});
  });
  ws.addEventListener('message', event => {
    const m=JSON.parse(event.data), p=pending.get(m.id);
    if(p){pending.delete(m.id);clearTimeout(p.timer);m.error?p.reject(fault('QA_CDP_PROTOCOL','CDP command failed')):p.resolve(m.result)}
    else if(m.method==='Runtime.exceptionThrown')exceptions++;
  });
  stage='configure';
  await cdp('Page.enable'); await cdp('Runtime.enable'); await cdp('Network.enable');
  await cdp('Network.setCacheDisabled',{cacheDisabled:true});
  await cdp('Network.setBypassServiceWorker',{bypass:true});
  await cdp('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
  await cdp('Page.addScriptToEvaluateOnNewDocument',{source:'if(location.origin==='+JSON.stringify(origin)+'){if(localStorage.getItem('+JSON.stringify(key)+')===null)localStorage.setItem('+JSON.stringify(key)+','+JSON.stringify(seed)+');window.__bfCameraAttempts=0;if(navigator.mediaDevices)Object.defineProperty(navigator.mediaDevices,"getUserMedia",{configurable:true,value:()=>{window.__bfCameraAttempts++;return Promise.reject(new DOMException("QA camera disabled","NotAllowedError"))}})}'});
  await cdp('Emulation.setTimezoneOverride',{timezoneId:'UTC'});
  await cdp('Page.addScriptToEvaluateOnNewDocument',{source:'('+installCalendarClock.toString()+')('+calendarStart+','+JSON.stringify(origin)+')'});
  stage='navigate';
  const navigation=await navigateInitialPulse({cdp,js,until,target:origin+'/',entry:build.entry,seed});
  if(navigation==='read-back')console.log('BF_PULSE_INITIAL_NAVIGATION_READBACK');
  stage='profile-ready';
  await until('document.querySelector(".app-shell")?.dataset.fighterCreated==="true"&&document.visibilityState==="visible"', 'synthetic profile ready');
  stage='entry-hash';
  const entrySha256=await js('(async()=>{const p='+JSON.stringify(build.entry)+';if(!document.querySelector("script[src="+JSON.stringify(p)+"]"))return null;const r=await fetch(p,{cache:"no-store",redirect:"error"});if(!r.ok)return null;const h=await crypto.subtle.digest("SHA-256",await r.arrayBuffer());return Array.from(new Uint8Array(h),x=>x.toString(16).padStart(2,"0")).join("")})()');
  check(entrySha256===build.sha256, 'browser entry hash matches production build');
  stage='index-hash';
  const indexSha256=await js('(async()=>{const r=await fetch("/",{cache:"no-store",redirect:"error"});if(!r.ok)return null;const h=await crypto.subtle.digest("SHA-256",await r.arrayBuffer());return Array.from(new Uint8Array(h),x=>x.toString(16).padStart(2,"0")).join("")})()');
  check(indexSha256===expectedIndex, 'browser index hash matches production build');
  stage='seed-readback';
  const bytes='JSON.stringify(["bodyforge:pilot:v1","bodyforge:pilot:v1:backup"].map(k=>localStorage.getItem(k)))';
  const initialQuest=await js('document.querySelector("#quests .quest-card:nth-child(2) .quest-button")?.textContent?.trim()');
  check(await js('localStorage.getItem('+JSON.stringify(key)+')')===seed && initialQuest==='\u0412\u042b\u041f\u041e\u041b\u041d\u0418\u0422\u042c',
    'exact synthetic history and quest requires training before navigation');
  const before=await js(bytes);
  stage='activity-ready';
  await click('.mobile-nav button:nth-child(2)');
  await until('document.querySelector(".app-shell")?.dataset.screen==="challenge"&&document.querySelector(".pulse-trend-card")?.dataset.historyIndex==="ready"&&document.querySelectorAll(".pulse-date-button").length===7', 'activity reader settled');
  stage='range-7-first';const first=await setRange(7,1);
  stage='range-30';const month=await setRange(30,2);
  stage='range-7-return';const last=await setRange(7,1);
  const ranges=[first,month,last];
  let recovery;
  if(calendar){
    stage='calendar-recovery';
    const inventory=await js('({known:document.querySelector(".pulse-trend-card")?.dataset.historyKnown,expected:document.querySelector(".pulse-trend-card")?.dataset.historyExpected})');
    check(inventory.known==='3'&&inventory.expected==='3','three distinct saved identities, one future local date');
    check(await js('window.__bfAdvanceCalendar()')===true,'advance only the disposable document clock by one UTC day');
    await until('document.querySelector(".pulse-trend-card")?.dataset.historyIndex==="ready"&&document.querySelector(".pulse-trend-card")?.dataset.historyLimited==="false"&&document.querySelector(".pulse-date-strip .pulse-date-button:last-child")?.dataset.pulseDate==="2026-12-09"','calendar recovery');
    const actual=await js('({day:document.querySelector(".pulse-date-strip .pulse-date-button:last-child")?.dataset.pulseDate,sessions:document.querySelector("[data-period-sessions]")?.dataset.periodSessions,reps:document.querySelector("[data-period-reps]")?.dataset.periodReps,priorSessions:document.querySelector("[data-prior-sessions]")?.dataset.priorSessions,delta:document.querySelector(".pulse-comparison")?.dataset.pulseDelta,exact:document.querySelector(".pulse-trend-card")?.dataset.historyLimited==="false"})');
    check(actual.day==='2026-12-09'&&actual.sessions==='2'&&actual.reps==='40','previously future session is now counted on its original day');
    await until('document.querySelector("#quests .quest-card:nth-child(2) .quest-button")?.textContent?.trim()===\'\u0417\u0410\u0411\u0420\u0410\u0422\u042c\'',
      'verified quest read resumes after calendar recovery');
    const recoveredQuest=await js('document.querySelector("#quests .quest-card:nth-child(2) .quest-button")?.textContent?.trim()');
    check(actual.exact===true&&actual.priorSessions==='0'&&actual.delta==='2'&&recoveredQuest==='\u0417\u0410\u0411\u0420\u0410\u0422\u042c',
      'exact comparison and quest availability resume after calendar recovery');
    recovery={identityCount:Number(inventory.known),day:actual.day,sessions:Number(actual.sessions),reps:Number(actual.reps),
      priorSessions:Number(actual.priorSessions),delta:Number(actual.delta),exact:actual.exact};
  }
  stage='save-invariance';
  const playerBytesUnchanged=await js(bytes)===before;
  check(playerBytesUnchanged, 'view and range selection preserve exact wallet and backup bytes');
  stage='camera';
  const cameraCalls=await js('window.__bfCameraAttempts');
  check(cameraCalls===0, 'no camera access');
  stage='exceptions';
  check(exceptions===0, 'no uncaught browser exceptions');
  stage='complete';
  completion={checks,syntheticOnly:true,playerBytesUnchanged,rangeSequence:ranges.map(r=>r.range),
    confirmedSessions:ranges.map(r=>r.sessions),comparisonWithheld:ranges.every(r=>r.withheld===true),
    cameraCalls,uncaughtExceptions:exceptions,indexSha256,entrySha256,...(recovery?{recovery}:{})};
} catch(error) {
  console.error(pulseFailureMarker(kind,stage,error,checks));
  process.exitCode=1;
} finally {
  for(const p of pending.values()){clearTimeout(p.timer);p.reject(Error('QA cleanup'))}
  pending.clear();
  ws?.close();
  if(chrome)try{await cleanupOwnedChrome(profile,prefix,chrome,identity)}
  catch{console.error(marker+'_CLEANUP_UNVERIFIED');process.exitCode=1}
}
if(!process.exitCode&&completion)console.log(marker+'_PASS '+JSON.stringify(completion));
