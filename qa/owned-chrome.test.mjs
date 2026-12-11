import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { execFileSync } from 'node:child_process';
import { parseDevToolsIdentity, readStartupIdentity, checkedEndpoint, requirePreviewOrigin } from './owned-chrome.mjs';
const browserPath = '/devtools/browser/11111111-2222-3333-4444-555555555555';
const identity = { port: 49152, browserPath };
test('reads both lines of a disposable Chrome identity', () => {
  assert.deepEqual(parseDevToolsIdentity('49152\r\n' + browserPath + '\r\n'), identity);
});
test('startup waits for the writer to release and finish the identity file', () => {
  for (const code of ['EBUSY', 'EACCES', 'EPERM', 'ENOENT']) {
    assert.equal(readStartupIdentity(() => { throw Object.assign(Error('fixture'), {code}); }), null);
  }
  assert.equal(readStartupIdentity(() => '49152\r\n/devtools/browser/11111111-2222'), null);
  assert.deepEqual(readStartupIdentity(() => '49152\r\n' + browserPath), identity);
  assert.throws(() => readStartupIdentity(() => '49152\n/devtools/page/fake'));
  assert.throws(() => readStartupIdentity(() => { throw Error('Invalid disposable identity file'); }));
});
for (const raw of ['49152', '0\n' + browserPath, '65536\n' + browserPath, '49152\n/devtools/page/fake', '49152\n' + browserPath + '\nextra']) {
  test('rejects invalid identity ' + JSON.stringify(raw), () => assert.throws(() => parseDevToolsIdentity(raw)));
}
test('accepts only the exact browser UUID at the verified loopback port', () => {
  const good = 'ws://127.0.0.1:49152' + browserPath;
  assert.equal(checkedEndpoint(good, identity), good);
  for (const bad of [good.replace('11111111', 'aaaaaaaa'), good.replace('49152','49153'),
    good.replace('127.0.0.1','localhost'), good + '?x=1', good.replace('ws:', 'wss:')]) {
    assert.throws(() => checkedEndpoint(bad, identity));
  }
});
test('page ID cannot be substituted for another target or the browser', () => {
  const good = 'ws://127.0.0.1:49152/devtools/page/ABC123';
  assert.equal(checkedEndpoint(good, identity, 'ABC123'), good);
  assert.throws(() => checkedEndpoint(good, identity, 'OTHER'));
  assert.throws(() => checkedEndpoint(good, identity));
});

test('preview proof rejects missing, stale and fallback entry responses', async t => {
  const entry = '/assets/index-Test123.js';
  const contents = 'console.log("test build")';
  const digest = createHash('sha256').update(contents).digest('hex');
  let html = '<script type="module" src="' + entry + '"></script>';
  let mediaType = 'text/javascript';
  let requests = 0;
  const server = createServer((request, response) => {
    requests++;
    if (request.url === entry) {
      response.writeHead(200, { 'Content-Type': mediaType });
      response.end(contents);
      return;
    }
    response.writeHead(200, { 'Content-Type': 'text/html' });
    response.end(html);
  }).listen(0, '127.0.0.1');
  t.after(() => new Promise(resolve => server.close(resolve)));
  await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;
  await assert.rejects(requirePreviewOrigin(origin, ''), /EXPECT_ENTRY_SHA256/);
  await assert.rejects(requirePreviewOrigin('http://localhost:' + server.address().port, digest), /loopback/);
  assert.equal(requests, 0);
  assert.deepEqual(await requirePreviewOrigin(origin, digest.toUpperCase()), { entry, sha256: digest });
  await assert.rejects(requirePreviewOrigin(origin, '0'.repeat(64)), /mismatch/);
  mediaType = 'text/html';
  await assert.rejects(requirePreviewOrigin(origin, digest), /not JavaScript/);
  html = '<script type="module" src="/@vite/client"></script>';
  await assert.rejects(requirePreviewOrigin(origin, digest), /production preview/);
});

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ChildProcess } from 'node:child_process';
import { cleanupOwnedChrome } from './owned-chrome.mjs';

function cleanupFixture(t) {
  const prefix='bf-owned-cleanup-unit-';
  const profile=fs.mkdtempSync(path.join(os.tmpdir(),prefix));
  t.after(()=>fs.rmSync(profile,{recursive:true,force:true}));
  const executable=path.join(os.tmpdir(),process.platform==='win32'?'chrome.exe':'chrome');
  const chrome=Object.assign(new ChildProcess(),{
    spawnfile:executable,spawnargs:[executable,'--remote-debugging-address=127.0.0.1',
      '--remote-debugging-port=0','--user-data-dir='+profile,'about:blank'],
    pid:2147483647,exitCode:0,
  });
  chrome.kill=()=>{throw Error('test must never signal a process')};
  fs.writeFileSync(path.join(profile,'canary.txt'),'SYNTHETIC_OWNED_TEST');
  return {prefix,profile,chrome};
}
test('cleanup refuses a profile not bound to the launcher arguments',async t=>{
  const {prefix,profile,chrome}=cleanupFixture(t);
  chrome.spawnargs[3]='--user-data-dir='+profile+'-other';
  await assert.rejects(cleanupOwnedChrome(profile,prefix,chrome),/launch.*profile|profile.*launch/i);
  assert.equal(fs.readFileSync(path.join(profile,'canary.txt'),'utf8'),'SYNTHETIC_OWNED_TEST');
});
test('cleanup rejects multiple profile arguments without touching the directory',async t=>{
  const {prefix,profile,chrome}=cleanupFixture(t);
  chrome.spawnargs.push('--user-data-dir='+profile+'-other');
  await assert.rejects(cleanupOwnedChrome(profile,prefix,chrome),/launch.*profile|profile.*launch/i);
  assert.equal(fs.existsSync(profile),true);
});
test('cleanup rejects a supplied identity different from the profile before contacting CDP',async t=>{
  const {prefix,profile,chrome}=cleanupFixture(t);
  fs.writeFileSync(path.join(profile,'DevToolsActivePort'),'49152\n'+browserPath+'\n');
  const saved=globalThis.fetch;let requests=0;
  globalThis.fetch=async()=>{requests++;throw Error('synthetic no network')};
  t.after(()=>{globalThis.fetch=saved});
  await assert.rejects(cleanupOwnedChrome(profile,prefix,chrome,{...identity,port:49153}),/identity.*mismatch|mismatch.*identity/i);
  assert.equal(requests,0);
  assert.equal(fs.existsSync(profile),true);
});
test('cleanup refuses a linked profile root even when the launcher arguments match',async t=>{
  const {prefix,profile,chrome}=cleanupFixture(t);
  const target=profile+'-target';
  fs.renameSync(profile,target);
  t.after(()=>fs.rmSync(target,{recursive:true,force:true}));
  fs.symlinkSync(target,profile,process.platform==='win32'?'junction':'dir');
  await assert.rejects(cleanupOwnedChrome(profile,prefix,chrome),/profile.*link|link.*profile/i);
  assert.equal(fs.lstatSync(profile).isSymbolicLink(),true);
  assert.equal(fs.readFileSync(path.join(target,'canary.txt'),'utf8'),'SYNTHETIC_OWNED_TEST');
});

test('unlaunched child cannot authorize closing a supplied on-disk browser identity',async t=>{
  const {prefix,profile,chrome}=cleanupFixture(t);
  chrome.pid=undefined;
  fs.writeFileSync(path.join(profile,'DevToolsActivePort'),'49152\n'+browserPath+'\n');
  const saved=globalThis.fetch;let requests=0;
  globalThis.fetch=async()=>{requests++;throw Error('synthetic no network')};
  t.after(()=>{globalThis.fetch=saved});
  await assert.rejects(cleanupOwnedChrome(profile,prefix,chrome,identity),/identity.*launcher|launcher.*identity/i);
  assert.equal(requests,0);
  assert.equal(fs.existsSync(profile),true);
});
test('a different loopback browser UUID prevents cleanup and preserves the profile',async t=>{
  const {prefix,profile,chrome}=cleanupFixture(t);
  let requests=0;
  const server=createServer((request,response)=>{
    requests++;
    response.writeHead(200,{'Content-Type':'application/json'});
    response.end(JSON.stringify({webSocketDebuggerUrl:'ws://127.0.0.1:'+server.address().port+browserPath.replace('11111111','aaaaaaaa')}));
  }).listen(0,'127.0.0.1');
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  await once(server,'listening');
  const local={port:server.address().port,browserPath};
  fs.writeFileSync(path.join(profile,'DevToolsActivePort'),local.port+'\n'+browserPath+'\n');
  await assert.rejects(cleanupOwnedChrome(profile,prefix,chrome,local),/endpoint does not match/i);
  assert.equal(requests,1);
  assert.equal(fs.existsSync(profile),true);
});
test('identity hard link is rejected before contacting any endpoint',async t=>{
  const {prefix,profile,chrome}=cleanupFixture(t);
  const target=path.join(profile,'identity-fixture.txt');
  fs.writeFileSync(target,'49152\n'+browserPath+'\n');
  fs.linkSync(target,path.join(profile,'DevToolsActivePort'));
  await assert.rejects(cleanupOwnedChrome(profile,prefix,chrome,identity),/identity file/i);
  assert.equal(fs.existsSync(profile),true);
});
test('failed spawn without identity can remove only its bound disposable directory',async t=>{
  const {prefix,profile,chrome}=cleanupFixture(t);
  chrome.pid=undefined;
  const result=await cleanupOwnedChrome(profile,prefix,chrome);
  assert.equal(result.mode,'graceful-or-no-spawn');
  assert.equal(result.profileRemoved,true);
  assert.equal(result.portClosed,null);
  assert.equal(fs.existsSync(profile),false);
});


// This budget is for synthetic test processes only, including Windows startup
// and Add-Type compilation on a loaded hosted runner. Production recovery
// deadlines and retry/termination policy are deliberately unchanged.
function runSyntheticPowerShell(script, env = process.env, execute = execFileSync) {
  const shell = path.join(env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const encoded = Buffer.from(script, 'utf16le').toString('base64');
  return execute(shell, ['-NoLogo', '-NoProfile', '-NonInteractive', '-EncodedCommand', encoded], {
    encoding: 'utf8', windowsHide: true, shell: false, timeout: 60_000, env,
  });
}

test('synthetic PowerShell transport preserves exact source and fails closed without retry', () => {
  const script = `$ErrorActionPreference='Stop'\n[Console]::WriteLine('fixture "quoted"')`;
  const env = { SystemRoot: 'C:\\SyntheticWindows', BF_SYNTHETIC_CSHARP: 'fixture' };
  let calls = 0;
  const timeout = Object.assign(Error('synthetic timeout'), { code: 'ETIMEDOUT', stdout: 'PASS' });
  const execute = (file, args, options) => {
    calls++;
    assert.equal(file, path.join(env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'));
    assert.deepEqual(args.slice(0, 4), ['-NoLogo', '-NoProfile', '-NonInteractive', '-EncodedCommand']);
    assert.equal(args.length, 5);
    assert.equal(Buffer.from(args[4], 'base64').toString('utf16le'), script);
    assert.deepEqual(options, { encoding: 'utf8', windowsHide: true, shell: false, timeout: 60_000, env });
    throw timeout;
  };
  assert.throws(() => runSyntheticPowerShell(script, env, execute), error => error === timeout);
  assert.equal(calls, 1);
  assert.equal(runSyntheticPowerShell(script, env, () => 'synthetic output'), 'synthetic output');
});

// Execute the actual read-only scope wrapper with synthetic enumerations.
// No real process enumeration or termination occurs in these tests.
test('Windows scope retries only incomplete reads, discards partial results and remains fail-closed', {skip:process.platform!=='win32'}, async()=>{
  const source=fs.readFileSync(new URL('./owned-chrome-windows.mjs',import.meta.url),'utf8').replace(/\r\n/g,'\n');
  const wrapper=source.match(/function Find-Owned \{[\s\S]*?\n\}\n\n\$before=@\(Find-Owned\)/)?.[0]?.replace(/\n\n\$before=@\(Find-Owned\)$/,'');
  assert.ok(wrapper);
  const setup="$ErrorActionPreference='Stop'\n$script:calls=0\n$script:elapsed=0\n$script:kind='transient'\nfunction Start-Sleep {param([int]$Milliseconds);$script:elapsed+=$Milliseconds}\nfunction Find-OwnedOnce {\n  $script:calls++\n  if($script:kind -eq 'other' -or ($script:kind -eq 'late-conflict' -and $script:calls -gt 1)){throw 'Ambiguous exact-profile process'}\n  if(($script:kind -eq 'transient' -and $script:calls -gt 1) -or ($script:kind -eq 'delayed' -and $script:elapsed -ge 1600)){return 222}\n  111\n  throw 'Chrome process scope uninspectable'\n}\nfunction Setup($kind){$script:kind=$kind;$script:calls=0;$script:elapsed=0}\nfunction RequireFailure($expected,$attempts,$elapsed){\n  $failed=$false\n  try{$r=@(Find-Owned)}catch{if($_.Exception.Message -ceq $expected){$failed=$true}else{throw}}\n  if(-not $failed -or $script:calls -ne $attempts -or $script:elapsed -ne $elapsed){throw 'unexpected inventory retry boundary'}\n}\n";
  const checks="Setup delayed\n$r=@(Find-Owned)\nif($script:calls -ne 4 -or $script:elapsed -ne 3000 -or $r.Count -ne 1 -or $r[0] -ne 222){throw 'delayed complete inventory not recovered'}\nSetup transient\n$r=@(Find-Owned)\nif($script:calls -ne 2 -or $script:elapsed -ne 500 -or $r.Count -ne 1 -or $r[0] -ne 222){throw 'partial enumeration leaked or unexpected first pause'}\nSetup persistent\nRequireFailure 'Chrome process scope uninspectable' 4 3000\nSetup other\nRequireFailure 'Ambiguous exact-profile process' 1 0\nSetup late-conflict\nRequireFailure 'Ambiguous exact-profile process' 2 500\n[Console]::WriteLine('BF_SCOPE_READ_RETRY_PASS')\n";
  const output=runSyntheticPowerShell(setup+'\n'+wrapper+'\n'+checks);
  assert.match(output,/^BF_SCOPE_READ_RETRY_PASS\s*$/);
});

// Compile the exact production handle-decision code with synthetic native calls.
// This test cannot open, inspect or terminate any real process.
// Use production recovery orchestration with a fake inventory and fake Reap.
test('Windows cleanup confirms an empty inventory without reaping twice', {skip:process.platform!=='win32'}, async()=>{
  const source=fs.readFileSync(new URL('./owned-chrome-windows.mjs',import.meta.url),'utf8').replace(/\r\n/g,'\n');
  const start=source.indexOf('$before=@(Find-Owned)');
  const end=source.indexOf('\n'+String.fromCharCode(96)+';',start);
  assert.ok(start>=0&&end>start,'production recovery orchestration available');
  const recover='function Test-Recovery {\n'+source.slice(start,end)+'\n}\n';
  const setup=[
    "$ErrorActionPreference='Stop'",
    "$exe='synthetic.exe'",
    "Add-Type -TypeDefinition 'public static class BfOwnedChromeNative { public static int Calls; public static bool Reap(int id,long stamp,string executable) { Calls++; return true; } }'",
    "function Start-Sleep {param([int]$Milliseconds); $script:pauses++;$script:elapsed+=$Milliseconds}",
    "function Find-Owned {",
    "  $script:reads++",
    "  if($script:mode -eq 'incomplete' -and $script:reads -gt 1){throw 'Chrome process scope uninspectable'}",
    "  if($script:mode -eq 'empty' -or ($script:mode -eq 'transient' -and $script:reads -gt 3) -or ($script:mode -eq 'delayed' -and $script:elapsed -ge 1200)){return}",
    "  if($script:mode -eq 'new-persistent' -and $script:reads -gt 1){[pscustomobject]@{Pid=8;Created=91};return}",
    "  [pscustomobject]@{Pid=7;Created=90}",
    "}",
    "function Setup($mode){$script:mode=$mode;$script:reads=0;$script:pauses=0;$script:elapsed=0;[BfOwnedChromeNative]::Calls=0}",
    "function AssertCounts($reads,$pauses,$reaps){if($script:reads -ne $reads -or $script:pauses -ne $pauses -or [BfOwnedChromeNative]::Calls -ne $reaps){throw 'unexpected recovery attempts'}}",
    "function RequireFailure($expected){$failed=$false;try{Test-Recovery}catch{if($_.Exception.Message -ceq $expected){$failed=$true}else{throw}};if(-not $failed){throw 'expected recovery to fail'}}",
  ].join('\n');
  const checks=[
    "Setup transient;Test-Recovery;AssertCounts 4 2 1",
    "Setup delayed;Test-Recovery;AssertCounts 4 2 1;if($script:elapsed -ne 1500){throw 'unexpected delayed inventory wait'}",
    "Setup persistent;RequireFailure 'Owned processes remain';AssertCounts 5 3 1;if($script:elapsed -ne 3000){throw 'inventory grace not bounded'}",
    "Setup new-persistent;RequireFailure 'Owned processes remain';AssertCounts 5 3 1;if($script:elapsed -ne 3000){throw 'new process must not authorize more termination'}",
    "Setup incomplete;RequireFailure 'Chrome process scope uninspectable';AssertCounts 2 0 1",
    "Setup empty;Test-Recovery;AssertCounts 2 0 0",
  ].join('\n');
  const output=runSyntheticPowerShell(setup+'\n'+recover+checks);
  assert.deepEqual(output.trim().split(/\r?\n/).map(line=>JSON.parse(line)),[
    {before:1,terminated:1,remaining:0},{before:1,terminated:1,remaining:0},{before:0,terminated:0,remaining:0},
  ]);
});

test('Windows native recovery distinguishes exited handles, unreadable images, actual mismatches and termination races', {skip:process.platform!=='win32'}, async()=>{
  const source=fs.readFileSync(new URL('./owned-chrome-windows.mjs',import.meta.url),'utf8').replace(/\r\n/g,'\n');
  const methods=source.match(/  static bool IsExited\(IntPtr h,uint milliseconds=0\) \{[\s\S]*?\n\}\n'@/)?.[0]?.replace(/\n\}\n'@$/,'')?.replaceAll('Marshal.GetLastWin32Error()','SyntheticLastError()');
  assert.ok(methods);
  const csharp="using System;\nusing System.Text;\nusing System.Runtime.InteropServices;\npublic static class BfSyntheticReap {\n  static uint[] waits;\n  static int index, term, closed, grace;\n  static int SyntheticLastError(){return 0;}\n  static bool timesOk, imageOk, terminateOk;\n  static long creation;\n  static string image;\n  static IntPtr OpenProcess(uint a,bool i,int p){return new IntPtr(123);}\n  static bool GetProcessTimes(IntPtr h,out long c,out long e,out long k,out long u){c=creation;e=k=u=0;return timesOk;}\n  static bool QueryFullProcessImageName(IntPtr h,int f,StringBuilder b,ref int n){if(imageOk)b.Append(image);return imageOk;}\n  static bool TerminateProcess(IntPtr h,uint c){term++;return terminateOk;}\n  static uint WaitForSingleObject(IntPtr h,uint m){if(m==500)grace++;else if(m!=0&&m!=3000)throw new Exception(\"unexpected wait duration\");if(index>=waits.Length)throw new Exception(\"unexpected wait\");return waits[index++];}\n  static bool CloseHandle(IntPtr h){closed++;return true;}\n  static void Case(uint[] w,bool t,bool q,string img,long stamp,bool kill,bool result,string error,int expectedTerm,int expectedGrace=1) {\n    waits=w;index=term=closed=grace=0;timesOk=t;imageOk=q;image=img;creation=stamp;terminateOk=kill;\n    string actual=null;bool returned=false;\n    try{returned=Reap(123,1000,\"chrome.exe\");}catch(InvalidOperationException e){actual=e.Message;}\n    if(actual!=error || (actual==null && returned!=result) || term!=expectedTerm || closed!=1 || index!=w.Length || grace!=(((w[0]==258 && (!t || !q) && (stamp==1000 || !t)) || (!kill && expectedTerm==1)) ? expectedGrace : 0))\n      throw new Exception(\"synthetic outcome mismatch\");\n  }\n  public static int Run(){\n    Case(new uint[]{0},true,true,\"chrome.exe\",1000,true,false,null,0);\n    Case(new uint[]{258,0},false,true,\"chrome.exe\",1000,true,false,null,0);\n    Case(new uint[]{258,258},false,true,\"chrome.exe\",1000,true,false,\"creation time unavailable\",0);\n    Case(new uint[]{258},true,true,\"chrome.exe\",2000,true,false,\"process creation mismatch\",0);\n    Case(new uint[]{258,0},true,false,\"\",1000,true,false,null,0);\n    Case(new uint[]{258,258,258,258},true,false,\"\",1000,true,false,\"process image unavailable\",0,3);\n    Case(new uint[]{258,258,0},true,false,\"\",1000,true,false,null,0,2);\n    Case(new uint[]{258},true,true,\"other.exe\",1000,true,false,\"process image mismatch\",0);\n    Case(new uint[]{4294967295},true,true,\"chrome.exe\",1000,true,false,\"owned wait state unavailable\",0);\n    Case(new uint[]{258,4294967295},true,false,\"\",1000,true,false,\"owned wait state unavailable\",0);\n    Case(new uint[]{258,0},true,true,\"chrome.exe\",1000,true,false,null,0);\n    Case(new uint[]{258,258,0},true,true,\"CHROME.EXE\",1000,true,true,null,1);\n    Case(new uint[]{258,258,0},true,true,\"chrome.exe\",1000,false,false,null,1);\n    Case(new uint[]{258,258,258},true,true,\"chrome.exe\",1000,false,false,\"owned termination failed\",1);\n    Case(new uint[]{258,258,258,258},true,true,\"chrome.exe\",1000,true,false,\"owned exit unconfirmed\",1);\n    Case(new uint[]{258,258,258,0},true,true,\"chrome.exe\",1000,true,true,null,1);\n    Case(new uint[]{258,258,4294967295},true,true,\"chrome.exe\",1000,true,false,\"owned wait state unavailable\",1);\n    Case(new uint[]{258,258,258,4294967295},true,true,\"chrome.exe\",1000,true,false,\"owned wait state unavailable\",1);\n    Case(new uint[]{258,258,4294967295},true,true,\"chrome.exe\",1000,false,false,\"owned wait state unavailable\",1);\n    return 19;\n  }\n"+methods+'\n}';
  const script="$ErrorActionPreference='Stop'\nAdd-Type -TypeDefinition ([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($env:BF_SYNTHETIC_CSHARP)))\n[Console]::WriteLine([BfSyntheticReap]::Run())";
  const output=runSyntheticPowerShell(script, {...process.env,BF_SYNTHETIC_CSHARP:Buffer.from(csharp).toString('base64')});
  assert.match(output,/^19\s*$/);
});

// Expected Page.navigate/Page.reload transitions may destroy the old CDP
// execution context. Retry only read-only freshness probes, never actions.
import * as ownedNavigation from './owned-chrome.mjs';
function navigationClock(){
  let t=0;
  return {now:()=>t,pause:async ms=>{t+=ms},advance:ms=>{t+=ms}};
}
const navigationError=(message,code=-32000)=>Error(JSON.stringify({code,message}));
test('expected navigation tolerates exact transient CDP errors, then requires a fresh predicate',async()=>{
  const clock=navigationClock(),calls=[
    navigationError('Inspected target navigated or closed'),
    navigationError('Execution context was destroyed'),
    navigationError('Cannot find context with specified id'),
    false,true
  ];
  let count=0;
  await ownedNavigation.waitForExpectedNavigation(async()=>{
    const result=calls[count++];
    if(result instanceof Error)throw result;
    return result;
  },'fresh document',{...clock,timeoutMs:100,pollMs:5});
  assert.equal(count,5);assert.equal(clock.now(),20);
});
test('stale or truthy nonboolean document probes cannot pass navigation',async()=>{
  for(const stale of [false,null,1,'true',{}]){
    const clock=navigationClock();let count=0;
    await assert.rejects(ownedNavigation.waitForExpectedNavigation(async()=>{count++;return stale;},
      'fresh document',{...clock,timeoutMs:15,pollMs:5}),/TIMEOUT fresh document/);
    assert.equal(count,3);assert.equal(clock.now(),15);
  }
});
test('unrelated protocol failures and transport loss are never retried',async()=>{
  for(const error of [Error('Owned CDP disconnected'),Error('Runtime.evaluate timeout'),
    Error('Execution context was destroyed'),navigationError('Inspected target navigated or closed',-32603),
    navigationError('Execution context was destroyed: unexpected'),navigationError('Permission denied')]){
    const clock=navigationClock();let count=0;
    await assert.rejects(ownedNavigation.waitForExpectedNavigation(async()=>{count++;throw error;},
      'fresh document',{...clock,timeoutMs:15,pollMs:5}),e=>e===error);
    assert.equal(count,1);assert.equal(clock.now(),0);
  }
});
test('permanently missing execution context cannot pass after the bounded navigation window',async()=>{
  const clock=navigationClock();let count=0;
  await assert.rejects(ownedNavigation.waitForExpectedNavigation(async()=>{
    count++;throw navigationError('Inspected target navigated or closed');
  },'fresh document',{...clock,timeoutMs:12,pollMs:5}),/TIMEOUT fresh document/);
  assert.equal(count,3);assert.equal(clock.now(),12);
});
test('late successful probe cannot extend the navigation deadline',async()=>{
  const clock=navigationClock();let count=0;
  await assert.rejects(ownedNavigation.waitForExpectedNavigation(async()=>{count++;clock.advance(15);return true;},
    'fresh document',{...clock,timeoutMs:15,pollMs:5}),/TIMEOUT fresh document/);
  assert.equal(count,1);
});


// Execute the actual PowerShell enumeration and retry logic with synthetic
// records only. No CIM access, real process handle or termination is possible.
test('Windows exact-profile scope distinguishes incomplete metadata from conflicting identity', {skip:process.platform!=='win32'}, async()=>{
  const source=fs.readFileSync(new URL('./owned-chrome-windows.mjs',import.meta.url),'utf8').replace(/\r\n/g,'\n');
  const start=source.indexOf('function Find-OwnedOnce {'),end=source.indexOf('\n\n$before=@(Find-Owned)',start);
  assert.ok(start>=0&&end>start,'production enumeration wrapper available');
  const functions=source.slice(start,end);
  const setup=[
    "$ErrorActionPreference='Stop'",
    "$profile='C:\\synthetic\\bf-owned-fixture-A1b2C3'",
    "$exe='C:\\synthetic\\chrome.exe'",
    "$name='chrome.exe'",
    "Add-Type -TypeDefinition 'public static class BfOwnedChromeNative { public static string[] Args(string command) { return command.Split((char)124); } }'",
    "function Start-Sleep {param([int]$Milliseconds)}",
    "function Row($pidValue,$cmd,$image,$created){ [pscustomobject]@{ProcessId=$pidValue;CommandLine=$cmd;ExecutablePath=$image;CreationDate=$created} }",
    "$stamp=[DateTime]::Parse('2026-01-02T03:04:05Z').ToUniversalTime()",
    "$exact='chrome.exe|--user-data-dir='+$profile",
    "$separate='chrome.exe|--user-data-dir|'+$profile",
    "$good=Row 101 $exact $exe $stamp",
    "$later=Row 202 $separate $exe.ToUpperInvariant() $stamp",
    "$other=Row 303 ($exact+'-unrelated') $exe $stamp",
    "$missingExe=Row 404 $exact $null $stamp",
    "$missingCreated=Row 405 $exact $exe $null",
    "$missingPid=Row 0 $exact $exe $stamp",
    "$duplicate=Row 406 ($exact+'|--user-data-dir='+$profile) $exe $stamp",
    "$wrongImage=Row 407 $exact 'C:\\other\\chrome.exe' $null",
    "$noCommand=Row 408 $null $exe $stamp",
    "$blankCommand=Row 409 '   ' $exe $stamp",
    "$blankImage=Row 410 $null '   ' $stamp",
    "$script:calls=0;$script:firstRows=@();$script:laterRows=@()",
    "function Get-CimInstance { param($ClassName,$Filter,$OperationTimeoutSec); $script:calls++; if($script:calls -eq 1){$script:firstRows}else{$script:laterRows} }",
    "function Setup($first,$later){$script:calls=0;$script:firstRows=@($first);$script:laterRows=@($later)}",
    "function RequireFailure($expected,$attempts){$failed=$false;try{$r=@(Find-Owned)}catch{if($_.Exception.Message -ceq $expected){$failed=$true}else{throw}};if(-not $failed -or $script:calls -ne $attempts){throw 'synthetic scope failure mismatch'}}",
  ].join('\n');
  const checks=[
    "Setup @($good,$other) @();$r=@(Find-Owned);if($script:calls -ne 1 -or $r.Count -ne 1 -or $r[0].Pid -ne 101 -or $r[0].Created -ne $stamp.ToFileTimeUtc()){throw 'exact profile mismatch'}",
    "foreach($incomplete in @($blankCommand,$blankImage,$missingExe,$missingCreated,$missingPid,$noCommand)){",
    "  Setup @($good,$incomplete) @($later,$other);$r=@(Find-Owned)",
    "  if($script:calls -ne 2 -or $r.Count -ne 1 -or $r[0].Pid -ne 202){throw 'incomplete snapshot or partial result leaked'}",
    "  Setup @($incomplete) @($incomplete);RequireFailure 'Chrome process scope uninspectable' 4",
    "}",
    "foreach($conflict in @($duplicate,$wrongImage)){",
    "  Setup @($good,$conflict) @($later);RequireFailure 'Ambiguous exact-profile process' 1",
    "}",
    "[Console]::WriteLine('BF_SCOPE_METADATA_PASS')",
  ].join('\n');
  const output=runSyntheticPowerShell(setup+'\n'+functions+'\n'+checks);
  assert.match(output,/^BF_SCOPE_METADATA_PASS\s*$/);
});

// Startup must distinguish an incomplete write from ownership failure.
test('every legitimate incomplete identity prefix stays pending; invalid prefixes fail closed',()=>{
  for(const newline of ['\n','\r\n']){
    const complete='49152'+newline+browserPath;
    for(let i=0;i<complete.length;i++){
      assert.equal(readStartupIdentity(()=>complete.slice(0,i)),null,'partial length '+i);
    }
    assert.deepEqual(readStartupIdentity(()=>complete),identity);
  }
  for(const raw of ['x','0','65536','49152\n/devtools/page/','49152\n/devtools/browser/11111111x',
    '49152\n/devtools/browser/11111111--','49152\n/devtools/browser/11111111-2222-3333-4444-555555555555\nextra']){
    assert.throws(()=>readStartupIdentity(()=>raw),/identity/i);
  }
});

test('startup keeps the first complete identity pinned across transient endpoint and read-back failures',async()=>{
  const {awaitStartupIdentity}=await import('./owned-chrome.mjs');
  let elapsed=0,confirmations=0,checks=0;
  const reads=[null,identity,null,identity,null,identity,identity];
  const actual=await awaitStartupIdentity(
    ()=>reads.shift()??null,
    async current=>{assert.deepEqual(current,identity);if(++confirmations===1)throw Error('fixture transport unavailable')},
    ()=>{checks++},
    {now:()=>elapsed,pause:async ms=>{elapsed+=ms},timeoutMs:1000,pollMs:100},
  );
  assert.deepEqual(actual,identity);
  assert.equal(confirmations,3);
  assert.ok(checks>=confirmations);
  assert.equal(reads.length,0);
});

test('changed full identity and unrelated ownership faults cannot be retried or accepted',async()=>{
  const {awaitStartupIdentity}=await import('./owned-chrome.mjs');
  const changed={...identity,port:49153};
  for(const ready of [false,true]){
    let elapsed=0,confirmations=0;
    const reads=[identity,changed];
    await assert.rejects(awaitStartupIdentity(()=>reads.shift()??null,async()=>{
      confirmations++;if(!ready)throw Error('fixture transport unavailable');
    },()=>{}, {now:()=>elapsed,pause:async ms=>{elapsed+=ms},timeoutMs:1000,pollMs:100}),/identity mismatch/i);
    assert.equal(confirmations,1);
  }
  const fault=Error('fixture ownership read refused');
  await assert.rejects(awaitStartupIdentity(()=>{throw fault},async()=>assert.fail('never confirm'),()=>{}),e=>e===fault);
});

test('startup reports a typed deadline and cannot grant ownership after the deadline',async()=>{
  const {awaitStartupIdentity}=await import('./owned-chrome.mjs');
  for(const late of [false,true]){
    let elapsed=0,confirmations=0;
    await assert.rejects(awaitStartupIdentity(()=>late?identity:null,async()=>{confirmations++;elapsed=100},()=>{},
      {now:()=>elapsed,pause:async ms=>{elapsed+=ms},timeoutMs:100,pollMs:25}),
      e=>e.code==='QA_CHROME_STARTUP_TIMEOUT'&&/startup timeout/i.test(e.message));
    assert.equal(elapsed,100);
    assert.equal(confirmations,late?1:0);
  }
});

test('a startup identity substitution permanently vetoes cleanup and re-admission',async t=>{
  const {waitForOwnedBrowser}=await import('./owned-chrome.mjs');
  const {prefix,profile,chrome}=cleanupFixture(t);
  const filename=path.join(profile,'DevToolsActivePort');
  const other=browserPath.replace('11111111','aaaaaaaa');
  const write=value=>fs.writeFileSync(filename,'49152\n'+value+'\n');
  write(browserPath);
  const original=globalThis.fetch;
  let calls=0;
  globalThis.fetch=async()=>{
    calls++;
    // The first endpoint answers correctly, but the file is replaced before
    // the required read-back. Later fixture responses cannot authorize CDP.
    if(calls===1){
      write(other);
      return {ok:true,json:async()=>({webSocketDebuggerUrl:'ws://127.0.0.1:49152'+browserPath})};
    }
    return {ok:true,json:async()=>({webSocketDebuggerUrl:'ws://127.0.0.1:1'+other})};
  };
  t.after(()=>{globalThis.fetch=original});
  await assert.rejects(waitForOwnedBrowser(profile,chrome),/identity mismatch/i);
  assert.equal(calls,1);
  await assert.rejects(cleanupOwnedChrome(profile,prefix,chrome),/identity|endpoint/i);
  assert.equal(calls,1,'cleanup must not contact the substituted endpoint');
  write(browserPath);
  await assert.rejects(waitForOwnedBrowser(profile,chrome),/identity/i);
  await assert.rejects(cleanupOwnedChrome(profile,prefix,chrome),/identity/i);
  assert.equal(calls,1,'restoring the file must not erase a proven ownership fault');
  assert.equal(fs.readFileSync(path.join(profile,'canary.txt'),'utf8'),'SYNTHETIC_OWNED_TEST');
});

test('unconfirmed startup identity constrains cleanup after a launcher failure',async t=>{
  const {waitForOwnedBrowser}=await import('./owned-chrome.mjs');
  const {prefix,profile,chrome}=cleanupFixture(t);
  const filename=path.join(profile,'DevToolsActivePort');
  fs.writeFileSync(filename,'49152\n'+browserPath+'\n');
  const original=globalThis.fetch;
  let calls=0;
  globalThis.fetch=async()=>{
    calls++;
    if(calls===1){
      chrome.emit('error',Error('fixture launcher failed'));
      throw Error('fixture transport failed');
    }
    return {ok:true,json:async()=>({webSocketDebuggerUrl:'ws://127.0.0.1:1'+browserPath})};
  };
  t.after(()=>{globalThis.fetch=original});
  await assert.rejects(waitForOwnedBrowser(profile,chrome),/fixture launcher failed/);
  fs.writeFileSync(filename,'49153\n'+browserPath+'\n');
  await assert.rejects(cleanupOwnedChrome(profile,prefix,chrome),/identity mismatch/i);
  assert.equal(calls,1,'an unconfirmed launch cannot authorize a different browser');
  assert.equal(fs.readFileSync(path.join(profile,'canary.txt'),'utf8'),'SYNTHETIC_OWNED_TEST');
});

test('cleanup identity conflicts permanently veto readmission and further cleanup',async t=>{
  const {waitForOwnedBrowser}=await import('./owned-chrome.mjs');
  for(const conflict of ['disk','endpoint']){
    const {prefix,profile,chrome}=cleanupFixture(t);
    const filename=path.join(profile,'DevToolsActivePort');
    const original=globalThis.fetch;
    const other=browserPath.replace('11111111','aaaaaaaa');
    const write=value=>fs.writeFileSync(filename,'49152\n'+value+'\n');
    write(browserPath);
    let calls=0,endpoint=browserPath;
    globalThis.fetch=async()=>{
      calls++;
      return {ok:true,json:async()=>({webSocketDebuggerUrl:'ws://127.0.0.1:49152'+endpoint})};
    };
    try{
      const admitted=await waitForOwnedBrowser(profile,chrome);
      assert.deepEqual(admitted,identity);
      if(conflict==='disk')write(other);else endpoint=other;
      await assert.rejects(cleanupOwnedChrome(profile,prefix,chrome,admitted),/identity|endpoint/i);
      const refusedCalls=calls;
      assert.equal(refusedCalls,conflict==='disk'?1:2);
      write(browserPath);endpoint=browserPath;
      await assert.rejects(waitForOwnedBrowser(profile,chrome),/identity rejected/i);
      await assert.rejects(cleanupOwnedChrome(profile,prefix,chrome,admitted),/identity rejected/i);
      assert.equal(calls,refusedCalls,'restored identity must not grant fresh endpoint authority');
      assert.equal(fs.readFileSync(path.join(profile,'canary.txt'),'utf8'),'SYNTHETIC_OWNED_TEST');
    }finally{globalThis.fetch=original}
  }
});

test('startup rechecks identity even after a failed final probe',async()=>{
  const {awaitStartupIdentity}=await import('./owned-chrome.mjs');
  let elapsed=0,reads=0,confirms=0;
  const changed={...identity,port:49153};
  await assert.rejects(awaitStartupIdentity(
    ()=>++reads===1?identity:changed,
    async()=>{confirms++;elapsed=100;throw Error('synthetic endpoint timeout')},
    ()=>{},
    {now:()=>elapsed,pause:async ms=>{elapsed+=ms},timeoutMs:100,pollMs:25}
  ),error=>error.name==='OwnershipError'&&/identity mismatch/i.test(error.message));
  assert.equal(confirms,1);
  assert.equal(reads,2);
});
test('startup probes receive only the remaining bounded time budget',async()=>{
  const {awaitStartupIdentity}=await import('./owned-chrome.mjs');
  let elapsed=0;const budgets=[];
  await assert.rejects(awaitStartupIdentity(
    ()=>identity,
    async(current,budget)=>{assert.deepEqual(current,identity);budgets.push(budget);elapsed+=budget??3000;throw Error('synthetic endpoint unavailable')},
    ()=>{},
    {now:()=>elapsed,pause:async ms=>{elapsed+=ms},timeoutMs:3200,pollMs:100}
  ),error=>error.code==='QA_CHROME_STARTUP_TIMEOUT');
  assert.deepEqual(budgets,[3000,100]);
  assert.equal(elapsed,3200);
});
test('startup exhaustion distinguishes file, endpoint and read-back evidence without granting ownership',async()=>{
  const {awaitStartupIdentity}=await import('./owned-chrome.mjs');
  for(const phase of ['file','endpoint','readback','deadline']){
    let elapsed=0,reads=0,confirmations=0;
    await assert.rejects(awaitStartupIdentity(
      ()=>{reads++;return phase==='file'||(phase==='readback'&&reads%2===0)?null:identity},
      async()=>{confirmations++;if(phase==='endpoint')throw Error('synthetic unavailable');if(phase==='deadline')elapsed=100},
      ()=>{},
      {now:()=>elapsed,pause:async ms=>{elapsed+=ms},timeoutMs:100,pollMs:25}
    ),error=>error.code==='QA_CHROME_STARTUP_TIMEOUT'&&error.startupStage===phase);
    assert.equal(elapsed,100);
    if(phase==='file')assert.equal(confirmations,0);
  }
});

test('startup endpoint exhaustion retains only a fixed typed reason',async()=>{
  const {awaitStartupIdentity}=await import('./owned-chrome.mjs');
  const cases=[
    [new DOMException('PRIVATE','TimeoutError'),'timeout'],
    [new TypeError('PRIVATE',{cause:Object.assign(Error('PRIVATE'),{code:'ECONNREFUSED'})}),'refused'],
    [new TypeError('PRIVATE',{cause:Object.assign(Error('PRIVATE'),{code:'UND_ERR_CONNECT_TIMEOUT'})}),'timeout'],
    [new TypeError('PRIVATE',{cause:Object.assign(Error('PRIVATE'),{code:'ECONNRESET'})}),'connection'],
    [Object.assign(Error('PRIVATE'),{code:'QA_HTTP_STATUS'}),'http'],
    [new SyntaxError('PRIVATE'),'json'],
    [Object.assign(Error('PRIVATE'),{code:'PRIVATE'}),'other'],
  ];
  for(const [cause,expected] of cases){
    let elapsed=0;
    await assert.rejects(awaitStartupIdentity(()=>identity,async()=>{elapsed=100;throw cause},()=>{},
      {now:()=>elapsed,pause:async ms=>{elapsed+=ms},timeoutMs:100,pollMs:25}),
    error=>error.code==='QA_CHROME_STARTUP_TIMEOUT'&&error.startupStage==='endpoint'&&
      error.startupEndpointFailure===expected&&!JSON.stringify(error).includes('PRIVATE')&&!error.message.includes('PRIVATE'));
  }
});

test('read-back failure does not retain stale endpoint error classification',async()=>{
  const {awaitStartupIdentity}=await import('./owned-chrome.mjs');
  let elapsed=0,reads=0;
  await assert.rejects(awaitStartupIdentity(()=>++reads===1?identity:null,
    async()=>{elapsed=100;throw new DOMException('synthetic','TimeoutError')},()=>{},
    {now:()=>elapsed,pause:async ms=>{elapsed+=ms},timeoutMs:100,pollMs:25}),
    e=>e.startupStage==='readback'&&!Object.hasOwn(e,'startupEndpointFailure'));
});

test('cleanup retains a startup candidate across a missing file and rejects a late substitute',async t=>{
  const {prefix,profile,chrome}=cleanupFixture(t);
  const {waitForOwnedBrowser}=await import('./owned-chrome.mjs');
  const file=path.join(profile,'DevToolsActivePort');
  // The fake executable cannot reach native recovery even if this test
  // regresses. The test never launches or signals a process.
  chrome.spawnfile=path.join(profile,'never-created',process.platform==='win32'?'chrome.exe':'chrome');
  chrome.spawnargs[0]=chrome.spawnfile;
  fs.writeFileSync(file,'49152\n'+browserPath+'\n');
  const saved=globalThis.fetch;let requests=0;
  globalThis.fetch=async()=>{
    requests++;
    fs.unlinkSync(file);
    chrome.exitCode=9;
    throw Error('synthetic endpoint unavailable');
  };
  t.after(()=>{globalThis.fetch=saved});
  await assert.rejects(waitForOwnedBrowser(profile,chrome),/launcher exit 9/);
  assert.equal(requests,1);
  assert.equal(fs.existsSync(file),false);
  const pending=cleanupOwnedChrome(profile,prefix,chrome);
  fs.writeFileSync(file,'49153\n'+browserPath+'\n');
  await assert.rejects(pending,/Disposable identity mismatch/);
  assert.equal(requests,1,'no CDP authority from a missing candidate');
  assert.equal(fs.readFileSync(path.join(profile,'canary.txt'),'utf8'),'SYNTHETIC_OWNED_TEST');
  // Restoring the first candidate cannot clear a demonstrated substitution.
  fs.writeFileSync(file,'49152\n'+browserPath+'\n');
  await assert.rejects(cleanupOwnedChrome(profile,prefix,chrome),/identity rejected/);
  assert.equal(requests,1);
});
test('late identity cannot be ignored when the launcher has no PID',async t=>{
  const {prefix,profile,chrome}=cleanupFixture(t);
  chrome.pid=undefined;
  const pending=cleanupOwnedChrome(profile,prefix,chrome);
  fs.writeFileSync(path.join(profile,'DevToolsActivePort'),'49152\n'+browserPath+'\n');
  await assert.rejects(pending,/identity|launcher/i);
  assert.equal(fs.readFileSync(path.join(profile,'canary.txt'),'utf8'),'SYNTHETIC_OWNED_TEST');
});
