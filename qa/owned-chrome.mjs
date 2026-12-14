// Shared isolation boundary for destructive browser QA.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { ChildProcess } from 'node:child_process';
import { recoverWindowsChrome } from './owned-chrome-windows.mjs';
import { cleanupFailureCode } from './release-gate-diagnostics.mjs';

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const navigationInterruptions = new Set([
  'Inspected target navigated or closed',
  'Execution context was destroyed',
  'Cannot find context with specified id',
]);
function expectedNavigationInterruption(error) {
  if (!(error instanceof Error)) return false;
  if (error.code==='QA_CDP_PROTOCOL'&&error.method==='Runtime.evaluate'&&
      error.protocolReason==='navigation-context') return true;
  try {
    const protocol = JSON.parse(error.message);
    return protocol?.code === -32000 && navigationInterruptions.has(protocol.message);
  } catch { return false; }
}

/** Read-only freshness probes after a known navigation. Never replay a
 * click/reload, accept the old document, or swallow unrelated CDP failures.
 * Individual probes must have their own transport timeout. */
export async function waitForExpectedNavigation(probe, label, {
  timeoutMs = 16000, pollMs = 180, now = () => performance.now(), pause = sleep,
} = {}) {
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0 ||
      !Number.isFinite(pollMs) || pollMs <= 0) throw Error('Invalid navigation timing');
  const deadline = now() + timeoutMs;
  while (now() < deadline) {
    try {
      if (await probe() === true && now() < deadline) return;
    } catch (error) {
      if (!expectedNavigationInterruption(error)) throw error;
    }
    const remaining = deadline - now();
    if (remaining <= 0) break;
    await pause(Math.min(pollMs, remaining));
  }
  throw Error('TIMEOUT ' + label);
}
class OwnershipError extends Error { constructor(message){super(message);this.name='OwnershipError';} }
const launches = new WeakMap();
const samePath = (a,b) => process.platform==='win32'
  ? path.resolve(a).toLowerCase()===path.resolve(b).toLowerCase()
  : path.resolve(a)===path.resolve(b);
function present(filename) {
  try { fs.lstatSync(filename); return true; }
  catch (error) { if (error.code==='ENOENT') return false; throw error; }
}
function profileKey(profile) {
  const stat=fs.lstatSync(profile,{bigint:true});
  if (stat.isSymbolicLink()||!stat.isDirectory()) throw new OwnershipError('Disposable profile link or type mismatch');
  return [stat.dev,stat.ino,stat.birthtimeNs].map(String).join(':');
}
function bindLaunch(profile,prefix,chrome) {
  if (typeof profile!=='string'||!path.isAbsolute(profile)||!samePath(path.dirname(profile),os.tmpdir())||
      typeof prefix!=='string'||!/^bf-[a-z0-9-]+-$/.test(prefix)||
      !path.basename(profile).startsWith(prefix)||!/^[a-zA-Z0-9]{6}$/.test(path.basename(profile).slice(prefix.length)))
    throw new OwnershipError('Unexpected disposable profile');
  const key=profileKey(profile);
  const canonical=fs.realpathSync.native(profile);
  if (!samePath(canonical,path.join(fs.realpathSync.native(os.tmpdir()),path.basename(profile))))
    throw new OwnershipError('Noncanonical disposable profile');
  const args=chrome?.spawnargs?.slice(1);
  const exactly=(name,value)=>Array.isArray(args)&&args.filter(x=>typeof x==='string'&&(x===name||x.startsWith(name+'='))).length===1&&args.includes(name+'='+value);
  if (!(chrome instanceof ChildProcess)||typeof chrome.spawnfile!=='string'||
      !path.isAbsolute(chrome.spawnfile)||!['chrome.exe','chromium.exe','chrome','chromium','chromium-browser','google-chrome','google-chrome-stable'].includes(path.basename(chrome.spawnfile).toLowerCase())||
      !exactly('--user-data-dir',profile)||!exactly('--remote-debugging-address','127.0.0.1')||!exactly('--remote-debugging-port','0'))
    throw new OwnershipError('Launcher profile or debug arguments mismatch');
  const old=launches.get(chrome);
  if(old){
    if (!samePath(old.profile,canonical)||old.key!==key||!samePath(old.executable,chrome.spawnfile)||old.pid!==chrome.pid)
      throw new OwnershipError('Disposable launcher or profile changed');
    return old;
  }
  const proof={profile:canonical,key,executable:chrome.spawnfile,pid:chrome.pid,identity:null,
    startupCandidate:null,identityRejected:false};
  launches.set(chrome,proof);
  return proof;
}
function assertProfile(proof) {
  if (profileKey(proof.profile)!==proof.key||!samePath(fs.realpathSync.native(proof.profile),proof.profile))
    throw new OwnershipError('Disposable profile changed');
}
function readIdentityRaw(proof) {
  const file=path.join(proof.profile,'DevToolsActivePort');
  if(!present(file))return null;
  const stat=fs.lstatSync(file);
  if(stat.isSymbolicLink()||!stat.isFile()||stat.nlink!==1||stat.size>256)
    throw new OwnershipError('Invalid disposable identity file');
  return fs.readFileSync(file,'utf8');
}
function readIdentity(proof) {
  assertProfile(proof);
  const raw=readIdentityRaw(proof);
  return raw===null?null:parseDevToolsIdentity(raw);
}
function sameIdentity(a,b) { return a?.port===b?.port&&a?.browserPath===b?.browserPath; }
function cleanupIdentity(proof,supplied) {
  // A demonstrated identity substitution is a permanent veto for this launch,
  // even if the file is subsequently restored. An unconfirmed candidate is
  // only a constraint on cleanup, never independent authority to close CDP.
  if(proof.identityRejected)throw new OwnershipError('Disposable browser identity rejected');
  const disk=readIdentity(proof);
  const prior=proof.identity;
  if(disk&&proof.startupCandidate&&!sameIdentity(disk,proof.startupCandidate))
    throw new OwnershipError('Disposable identity mismatch');
  if(supplied){
    const checked=parseDevToolsIdentity(String(supplied.port)+'\n'+String(supplied.browserPath));
    if(!sameIdentity(supplied,checked)||(!disk&&!prior)||
      (disk&&!sameIdentity(disk,supplied))||(prior&&!sameIdentity(prior,supplied)))
      throw new OwnershipError('Disposable identity mismatch');
  }
  if(disk&&prior&&!sameIdentity(disk,prior))throw new OwnershipError('Disposable identity mismatch');
  return {identity:prior||disk||null,disk};
}
function exited(chrome) { return chrome.pid===undefined||chrome.exitCode!==null||chrome.signalCode!==null; }
async function waitExit(chrome,ms) {
  const until=Date.now()+ms;
  while(!exited(chrome)&&Date.now()<until)await sleep(100);
  return exited(chrome);
}
async function closedPort(port) {
  const until=Date.now()+2000;
  do {
    const closed=await new Promise(resolve=>{
      const socket=net.createConnection({host:'127.0.0.1',port});
      const done=value=>{socket.destroy();resolve(value)};
      socket.setTimeout(600);
      socket.once('connect',()=>done(false));
      socket.once('timeout',()=>done(false));
      socket.once('error',error=>done(error.code==='ECONNREFUSED'));
    });
    if(closed)return true;
    await sleep(100);
  }while(Date.now()<until);
  return false;
}

export function parseDevToolsIdentity(raw) {
  const [text, browserPath, ...extra] = raw.trim().split(/\r?\n/);
  const port = Number(text);
  if (!/^[1-9]\d{0,4}$/.test(text) || port > 65535 ||
      !/^\/devtools\/browser\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(browserPath || '') || extra.length) {
    throw new OwnershipError('Invalid disposable DevToolsActivePort identity');
  }
  return { port, browserPath };
}
export function checkedEndpoint(value, identity, pageId) {
  let url;
  try { url = new URL(value); } catch { throw new OwnershipError('Invalid CDP endpoint'); }
  const expected = pageId === undefined ? identity.browserPath : '/devtools/page/' + pageId;
  if (url.protocol !== 'ws:' || url.hostname !== '127.0.0.1' ||
      url.port !== String(identity.port) || url.pathname !== expected ||
      url.username || url.password || url.search || url.hash) {
    throw new OwnershipError('CDP endpoint does not match disposable identity');
  }
  return url.href;
}
async function get(url, options = {}, timeoutMs = 3000) {
  const response = await fetch(url, { ...options, redirect: 'error', signal: AbortSignal.timeout(timeoutMs) });
  if (!response.ok) throw Object.assign(Error('HTTP ' + response.status + ' for ' + url),{code:'QA_HTTP_STATUS'});
  return response;
}
function requireLoopbackOrigin(origin) {
  if (!/^http:\/\/127\.0\.0\.1:[1-9]\d{0,4}$/.test(origin) || Number(new URL(origin).port) > 65535) {
    throw Error('QA requires explicit loopback HTTP');
  }
}
export async function requirePreviewOrigin(origin, expectedSha256) {
  requireLoopbackOrigin(origin);
  if (!/^[0-9a-f]{64}$/i.test(expectedSha256 || '')) {
    throw Error('Set BODYFORGE_QA_EXPECT_ENTRY_SHA256 to the measured production entry digest');
  }
  const html = await (await get(origin + '/')).text();
  const entries = [...html.matchAll(/<script\b[^>]*\bsrc=["'](\/assets\/index-[\w-]+\.js)["']/g)];
  if (html.includes('/@vite/client') || entries.length !== 1) {
    throw Error('QA requires a production preview with exactly one hashed entry');
  }
  const entry = entries[0][1];
  const response = await get(origin + entry);
  if (!/^(?:text|application)\/(?:javascript|ecmascript)\b/i.test(response.headers.get('content-type') || '')) {
    throw Error('Preview entry is not JavaScript');
  }
  const sha256 = createHash('sha256').update(Buffer.from(await response.arrayBuffer())).digest('hex');
  if (sha256 !== expectedSha256.toLowerCase()) throw Error('Production entry SHA-256 mismatch: ' + sha256);
  return { entry, sha256 };
}
export async function requireDevOrigin(origin) {
  requireLoopbackOrigin(origin);
  if (!(await (await get(origin + '/')).text()).includes('/@vite/client')) {
    throw Error('Source-module QA requires Vite dev, not production preview');
  }
  const module = await get(origin + '/src/lib/progression.ts');
  if (!/javascript/.test(module.headers.get('content-type') || '')) throw Error('Vite source module unavailable');
}
async function confirmBrowser(identity, timeoutMs = 3000) {
  const version = await (await get('http://127.0.0.1:' + identity.port + '/json/version', {}, timeoutMs)).json();
  return checkedEndpoint(version.webSocketDebuggerUrl, identity);
}
/** A prefix of the exact two-line Chrome identity grammar is pending, not
 * proof. Once complete, both the disk and the loopback endpoint must agree. */
function incompleteBrowserPath(value) {
  const prefix='/devtools/browser/';
  if(prefix.startsWith(value))return true;
  if(!value.startsWith(prefix))return false;
  const uuid=value.slice(prefix.length),mask='xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx';
  return uuid.length<mask.length&&[...uuid].every((c,i)=>mask[i]==='-'?c==='-':/^[a-f0-9]$/i.test(c));
}
function incompleteIdentity(raw) {
  if(raw==='')return true;
  const lines=raw.split(/\r?\n/);
  const port=lines.length===1?lines[0].replace(/\r$/,''):lines[0];
  if(!/^[1-9]\d{0,4}$/.test(port)||Number(port)>65535)return false;
  return lines.length===1||(lines.length===2&&incompleteBrowserPath(lines[1]));
}
export function readStartupIdentity(read) {
  let raw;
  try { raw=read(); }
  catch(error) {
    if(['EBUSY','EACCES','EPERM','ENOENT'].includes(error?.code))return null;
    throw error;
  }
  if(raw===null)return null;
  try { return parseDevToolsIdentity(raw); }
  catch(error) {
    if(typeof raw==='string'&&incompleteIdentity(raw))return null;
    throw error;
  }
}

// Allowlisted endpoint observations, never raw messages, addresses or payloads.
function startupEndpointReason(error){
  if(error?.code==='QA_HTTP_STATUS')return 'http';
  if(error instanceof SyntaxError)return 'json';
  const code=error?.cause?.code??error?.code;
  if(error?.name==='TimeoutError'||['ETIMEDOUT','UND_ERR_CONNECT_TIMEOUT','UND_ERR_HEADERS_TIMEOUT','UND_ERR_BODY_TIMEOUT'].includes(code))return 'timeout';
  if(code==='ECONNREFUSED')return 'refused';
  if(['ECONNRESET','EPIPE','UND_ERR_SOCKET','ENETUNREACH','EHOSTUNREACH'].includes(code))return 'connection';
  return 'other';
}

/** Read-only, bounded startup polling. No ownership may be transferred to
 * a different complete identity while waiting for the endpoint to settle.
 * The cleanup path intentionally retains the strict disk reader. */
export async function awaitStartupIdentity(read,confirm,checkActive,{
  timeoutMs=15000,pollMs=100,now=()=>performance.now(),pause=sleep,observe,
}={}) {
  if(!Number.isFinite(timeoutMs)||timeoutMs<=0||!Number.isFinite(pollMs)||pollMs<=0)
    throw Error('Invalid Chrome startup timing');
  const started=now(),deadline=started+timeoutMs;
  let candidate=null,startupStage='file',endpointFailure='other';
  let outcome='failed',identityMs=-1,polls=0,probes=0,endpointMs=0,maxProbeMs=0,maxPollLagMs=0;
  try{
  while(now()<deadline){
    polls++;
    checkActive();
    const current=read();
    if(current){
      if(candidate&&!sameIdentity(candidate,current))throw new OwnershipError('Disposable identity mismatch');
      candidate??=Object.freeze({...current});
      if(identityMs<0)identityMs=now()-started;
      const budget=Math.floor(deadline-now());
      if(budget<1){startupStage='deadline';break}
      startupStage='endpoint';
      let ready=false;
      const probeStarted=now();probes++;
      try{await confirm(candidate,Math.min(3000,budget));ready=true;}
      catch(error){if(error instanceof OwnershipError)throw error;endpointFailure=startupEndpointReason(error);}
      finally{const duration=now()-probeStarted;endpointMs+=duration;maxProbeMs=Math.max(maxProbeMs,duration);}
      // Read back even after a failed final probe. A complete substitution
      // must veto this launch rather than be hidden by timeout exhaustion.
      checkActive();
      const after=read();
      if(after&&!sameIdentity(after,candidate))throw new OwnershipError('Disposable identity mismatch');
      if(!after)startupStage='readback';
      else if(ready){
        if(now()<deadline){outcome='ready';return candidate;}
        startupStage='deadline';
      }
    }else startupStage=candidate?'readback':'file';
    const remaining=deadline-now();
    if(remaining<=0)break;
    const requested=Math.min(pollMs,remaining),pauseStarted=now();
    await pause(requested);
    maxPollLagMs=Math.max(maxPollLagMs,now()-pauseStarted-requested);
  }
  // Fixed phases describe the last unmet readiness condition, not a causal
  // diagnosis. A timeout never authorizes CDP or erases an ownership veto.
  outcome='timeout';
  throw Object.assign(Error('Chrome startup timeout: debugger not ready'),{code:'QA_CHROME_STARTUP_TIMEOUT',startupStage,...(startupStage==='endpoint'?{startupEndpointFailure:endpointFailure}:{})});
  }finally{
    // Observation cannot authorize another attempt or replace the original error.
    try{observe?.(Object.freeze({outcome,stage:startupStage,elapsedMs:Math.floor(now()-started),
      identityMs:identityMs<0?-1:Math.floor(identityMs),polls,probes,endpointMs:Math.floor(endpointMs),
      maxProbeMs:Math.floor(maxProbeMs),maxPollLagMs:Math.floor(maxPollLagMs)}));}catch{/* Diagnostic only. */}
  }
}
export async function waitForOwnedBrowser(profile,chrome,{observeStartup}={}) {
  let launchError;
  if(chrome instanceof ChildProcess)chrome.on('error',error=>{launchError=error;});
  const proof=bindLaunch(profile,path.basename(profile).slice(0,-6),chrome);
  if(proof.identityRejected)throw new OwnershipError('Disposable browser identity rejected');
  if(!Number.isInteger(chrome.pid)||chrome.pid<=0)throw new OwnershipError('Disposable launcher PID unavailable');
  const checkActive=()=>{
    if(launchError)throw launchError;
    if(chrome.exitCode!==null&&chrome.exitCode!==0)throw Error('Chrome launcher exit '+chrome.exitCode);
    assertProfile(proof);
  };
  let identity;
  try{
    identity=await awaitStartupIdentity(()=>{
      // Root identity checks are outside the transient file-read boundary.
      assertProfile(proof);
      const current=readStartupIdentity(()=>readIdentityRaw(proof));
      if(current){
        if(proof.startupCandidate&&!sameIdentity(current,proof.startupCandidate))
          throw new OwnershipError('Disposable identity mismatch');
        proof.startupCandidate??=Object.freeze({...current});
      }
      return current;
    },confirmBrowser,checkActive,{observe:observeStartup});
  }catch(error){
    if(error instanceof OwnershipError)proof.identityRejected=true;
    throw error;
  }
  proof.identity=identity;
  console.log('QA_OWNED_BROWSER',JSON.stringify(proof.identity));
  return proof.identity;
}
export async function newOwnedPage(identity) {
  let phase = 'confirm';
  try {
    await confirmBrowser(identity);
    phase = 'create';
    // A timed-out PUT may already have created a target. Never repeat it
    // inside this browser; the caller must prove cleanup before any replay.
    const target = await (await get('http://127.0.0.1:' + identity.port + '/json/new?about:blank', { method: 'PUT' })).json();
    if (target.type !== 'page' || typeof target.id !== 'string' || !/^[\w-]+$/.test(target.id)) throw new OwnershipError('Invalid page descriptor');
    checkedEndpoint(target.webSocketDebuggerUrl, identity, target.id);
    return target;
  } catch (error) {
    if (error instanceof DOMException && error.name === 'TimeoutError') {
      throw Object.assign(new Error('Owned page ' + phase + ' transport timeout', { cause: error }), {
        code: 'QA_OWNED_TARGET_TIMEOUT', phase,
      });
    }
    throw error;
  }
}
export async function closeOwnedPage(identity, target) {
  checkedEndpoint(target.webSocketDebuggerUrl, identity, target.id);
  await confirmBrowser(identity);
  const response = await fetch('http://127.0.0.1:' + identity.port + '/json/close/' + target.id,
    { redirect: 'error', signal: AbortSignal.timeout(3000) });
  if (!response.ok && response.status !== 404) throw Error('Owned page close HTTP ' + response.status);
}
async function closeBrowser(identity) {
  const socket = new WebSocket(await confirmBrowser(identity));
  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(Error('Owned CDP open timeout')), 2000);
      socket.addEventListener('open', () => { clearTimeout(timer); resolve(); }, { once: true });
      socket.addEventListener('error', () => { clearTimeout(timer); reject(Error('Owned CDP connection failed')); }, { once: true });
    });
    const closed = new Promise(resolve => {
      const timer = setTimeout(() => resolve(false), 3000);
      socket.addEventListener('close', () => { clearTimeout(timer); resolve(true); }, { once: true });
    });
    socket.send(JSON.stringify({ id: 1, method: 'Browser.close' }));
    if (!await closed) throw Error('Owned Chrome close unconfirmed');
  } finally { socket.close(); }
}
export async function cleanupOwnedChrome(profile, prefix, chrome, identity) {
  let stage='bind',proof;
  try {
  // All destructive paths depend on the exact launcher, directory and identity proof.
  proof=bindLaunch(profile,prefix,chrome);
  stage='identity';
  const current=cleanupIdentity(proof,identity);
  // A complete startup candidate survives disappearance of the disk file.
  // It constrains every later observation and port closure, but never
  // grants independent authority to contact CDP.
  let observedIdentity=current.identity||proof.startupCandidate;
  if((!Number.isInteger(chrome.pid)||chrome.pid<=0)&&observedIdentity)
    throw new OwnershipError('Disposable launcher cannot authorize browser identity');
  let issue,graceful=false,recovery=null;
  stage='cdp-close';
  if(current.disk&&current.identity){
    try { await closeBrowser(current.identity); graceful=true; }
    catch(error) {
      if(error instanceof OwnershipError)throw error;
      issue=error;
    }
  }
  stage='launcher-wait';
  await waitExit(chrome,3000);
  stage='post-close-identity';
  assertProfile(proof);
  // A missing file after a recorded close is normal; a changed identity is not.
  const after=readIdentity(proof);
  if(after&&observedIdentity&&!sameIdentity(after,observedIdentity))throw new OwnershipError('Disposable identity mismatch');
  // A late identity is a constraint on cleanup, not authority to contact CDP.
  observedIdentity??=after;
  if(observedIdentity&&(!Number.isInteger(chrome.pid)||chrome.pid<=0))
    throw new OwnershipError('Disposable launcher cannot authorize late identity');
  stage='native-recovery';
  if(process.platform==='win32'&&chrome.pid!==undefined){
    recovery=await recoverWindowsChrome(proof.profile,proof.executable);
  }else if(chrome.pid!==undefined&&!graceful){
    // No unverified process-tree kill or directory deletion on other hosts.
    throw Error('Disposable browser graceful close unconfirmed on this platform');
  }
  stage='launcher-exit';
  if(!await waitExit(chrome,2000))throw Error('Disposable launcher exit unconfirmed');
  stage='post-close-identity';
  const finalIdentity=readIdentity(proof);
  if(finalIdentity&&observedIdentity&&!sameIdentity(finalIdentity,observedIdentity))
    throw new OwnershipError('Disposable identity mismatch');
  observedIdentity??=finalIdentity;
  if(observedIdentity&&(!Number.isInteger(chrome.pid)||chrome.pid<=0))
    throw new OwnershipError('Disposable launcher cannot authorize late identity');
  stage='debug-port';
  if(observedIdentity&&!await closedPort(observedIdentity.port))throw new OwnershipError('Disposable debugging port still listening or unverified');
  stage='profile-removal';
  // Do not touch a replaced or linked profile, including during removal retries.
  const deadline=Date.now()+15000;
  let attempts=0,lastCode;
  do {
    attempts++;
    if(!present(proof.profile))break;
    assertProfile(proof);
    try {fs.rmSync(proof.profile,{recursive:true,force:true,maxRetries:0});lastCode=undefined;}
    catch(error){lastCode=error.code;if(!['EPERM','EBUSY','ENOTEMPTY','EACCES'].includes(error.code))break;}
    if(!present(proof.profile))break;
    await sleep(350);
  }while(Date.now()<deadline);
  if(present(proof.profile))throw Error('Disposable profile removal unconfirmed'+(lastCode?' ('+lastCode+')':''));
  launches.delete(chrome);
  const mode=recovery?(issue||!graceful||recovery.terminated?'verified-windows-recovery':'graceful-windows-verified'):'graceful-or-no-spawn';
  const suffix=recovery?' exactProfileBefore='+recovery.before+' terminated='+recovery.terminated+' remaining='+recovery.remaining:'';
  console.log('QA_OWNED_CLEANUP PASS attempts='+attempts+' mode='+mode+suffix);
  return {mode,attempts,profileRemoved:true,launcherExited:true,portClosed:observedIdentity?true:null,
    exactProfileBefore:recovery?.before??null,terminated:recovery?.terminated??null,remaining:recovery?.remaining??null};
  }catch(error){
    // Ownership failures cannot be erased by restoring a previously observed
    // identity. Transient transport/removal errors remain separately classified.
    if(proof&&error instanceof OwnershipError&&
        ['identity','cdp-close','post-close-identity','profile-removal'].includes(stage)){
      proof.identityRejected=true;
    }
    console.error('QA_OWNED_CLEANUP_FAILURE',stage,cleanupFailureCode(stage,error));
    throw error;
  }
}
