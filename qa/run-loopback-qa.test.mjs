import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {annotationText,failingTestLines,failureMarkers,withQaLoopbackProxyExclusion} from './run-loopback-qa.mjs';

test('adds only numeric loopback and leaves proxy URLs and other environment intact',()=>{
  const source={HTTP_PROXY:'http://fixture.invalid:8080',NO_PROXY:'internal.invalid,10.0.0.1',GITHUB_OUTPUT:'synthetic'};
  const actual=withQaLoopbackProxyExclusion(source,'linux');
  assert.deepEqual(actual,{...source,NO_PROXY:'internal.invalid,10.0.0.1,127.0.0.1'});
  assert.equal(source.NO_PROXY,'internal.invalid,10.0.0.1');
  assert.deepEqual(withQaLoopbackProxyExclusion(actual,'linux'),actual);
});

test('preserves the effective lowercase list without widening existing exclusions',()=>{
  const source={no_proxy:'lower.invalid',NO_PROXY:'upper.invalid',HTTP_PROXY:'synthetic'};
  assert.deepEqual(withQaLoopbackProxyExclusion(source,'linux'),{
    no_proxy:'lower.invalid,127.0.0.1',NO_PROXY:'upper.invalid,127.0.0.1',HTTP_PROXY:'synthetic'
  });
  assert.deepEqual(withQaLoopbackProxyExclusion({NO_PROXY:'*'},'linux'),{NO_PROXY:'*'});
  assert.deepEqual(withQaLoopbackProxyExclusion({NO_PROXY:'127.0.0.1:1234'},'linux'),
    {NO_PROXY:'127.0.0.1:1234,127.0.0.1'});
  assert.deepEqual(withQaLoopbackProxyExclusion({},'linux'),{NO_PROXY:'127.0.0.1'});
});

test('normalizes Windows case variants to one effective variable',()=>{
  assert.deepEqual(withQaLoopbackProxyExclusion({No_Proxy:'existing.invalid',HTTP_PROXY:'synthetic'},'win32'),
    {NO_PROXY:'existing.invalid,127.0.0.1',HTTP_PROXY:'synthetic'});
  assert.throws(()=>withQaLoopbackProxyExclusion({no_proxy:'one',NO_PROXY:'two'},'win32'),/ambiguous/i);
});

test('empty lowercase preserves an existing uppercase list without losing external exclusions',()=>{
  assert.deepEqual(withQaLoopbackProxyExclusion({no_proxy:'',NO_PROXY:'upper.invalid'},'linux'),
    {no_proxy:'upper.invalid,127.0.0.1',NO_PROXY:'upper.invalid,127.0.0.1'});
});

function run(args,env){
  return new Promise((resolve,reject)=>{
    const child=spawn(process.execPath,args,{env,stdio:['ignore','pipe','pipe'],windowsHide:true});
    let stdout='',stderr='';
    const timer=setTimeout(()=>child.kill(),10000);
    child.stdout.on('data',c=>{stdout+=c;});
    child.stderr.on('data',c=>{stderr+=c;});
    child.once('error',e=>{clearTimeout(timer);reject(e);});
    child.once('close',code=>{clearTimeout(timer);resolve({code,stdout,stderr});});
  });
}

test('real child bootstrap isolates loopback from inherited proxy without turning proxy off',async()=>{
  let originRequests=0,proxyRequests=0;
  const origin=createServer((req,res)=>{originRequests++;res.end('synthetic-version');}).listen(0,'127.0.0.1');
  const proxy=createServer((req,res)=>{proxyRequests++;res.writeHead(502);res.end();}).listen(0,'127.0.0.1');
  proxy.on('connect',(_req,socket)=>{proxyRequests++;socket.end('HTTP/1.1 502 Bad Gateway\r\nConnection: close\r\n\r\n');});
  try{
    await Promise.all([once(origin,'listening'),once(proxy,'listening')]);
    const proxyUrl='http://127.0.0.1:'+proxy.address().port;
    const url='http://127.0.0.1:'+origin.address().port+'/json/version';
    const env=Object.fromEntries(Object.entries(process.env).filter(([key])=>!/^(?:https?_proxy|all_proxy|no_proxy|node_use_env_proxy|node_options)$/i.test(key)));
    Object.assign(env,{NODE_USE_ENV_PROXY:'1',HTTP_PROXY:proxyUrl,NO_PROXY:''});
    const script="try{const r=await fetch(process.argv[1],{signal:AbortSignal.timeout(2000)});if(!r.ok||await r.text()!=='synthetic-version')process.exitCode=42;else console.log('DIRECT_OK')}catch{process.exitCode=42}";
    const args=['--input-type=module','-e',script,url];
    const red=await run(args,env);
    assert.equal(red.code,42);
    assert.equal(originRequests,0);
    assert.ok(proxyRequests>=1);
    const before=proxyRequests;
    const wrapper=fileURLToPath(new URL('./run-loopback-qa.mjs',import.meta.url));
    const green=await run([wrapper,...args],env);
    assert.equal(green.code,0,green.stderr);
    assert.match(green.stdout,/DIRECT_OK/);
    assert.equal(originRequests,1);
    assert.equal(proxyRequests,before);
    assert.equal(env.NODE_USE_ENV_PROXY,'1');
  }finally{
    origin.closeAllConnections();proxy.closeAllConnections();
    await Promise.all([new Promise(r=>origin.close(r)),new Promise(r=>proxy.close(r))]);
  }
});

test('wrapper preserves child failure status',async()=>{
  const wrapper=fileURLToPath(new URL('./run-loopback-qa.mjs',import.meta.url));
  assert.equal((await run([wrapper,'-e','process.exitCode=23'],process.env)).code,23);
});

test('extracts failing test names from TAP and spec reporters for CI annotations',()=>{
  const tap=['TAP version 13','ok 1 - passes','not ok 2 - fails at the boundary','# fail 1'].join('\n');
  assert.deepEqual(failingTestLines(tap),['fails at the boundary']);
  const spec=['✔ passes (1.2ms)','✖ nested failure (3.4ms)','✖ another one'].join('\n');
  assert.deepEqual(failingTestLines(spec),['nested failure','another one']);
  assert.deepEqual(failingTestLines(''),[]);
  assert.deepEqual(failingTestLines('not ok 1 - ctl\u0001char'),['ctl char']);
  assert.equal(failingTestLines('not ok 1 - one\nnot ok 1 - one').length,1);
  assert.equal(failingTestLines(Array.from({length:40},(_,i)=>'not ok '+i+' - t'+i).join('\n')).length,20);
});

test('the CI capture path keeps the child status and annotates only failures',async()=>{
  const wrapper=fileURLToPath(new URL('./run-loopback-qa.mjs',import.meta.url));
  const env={...process.env,GITHUB_ACTIONS:'true'};
  const green=await run([wrapper,'-e','console.log("TAP version 13");console.log("ok 1 - fine");'],env);
  assert.equal(green.code,0,green.stderr);
  assert.match(green.stdout,/ok 1 - fine/);
  assert.doesNotMatch(green.stdout,/::error/);
  const red=await run([wrapper,'-e','console.log("not ok 1 - broken at the edge");process.exitCode=7'],env);
  assert.equal(red.code,7);
  assert.match(red.stdout,/::error title=QA test failure::broken at the edge/);
});

test('an interactive local run still streams instead of hiding the child output',async()=>{
  const wrapper=fileURLToPath(new URL('./run-loopback-qa.mjs',import.meta.url));
  const env={...process.env};
  delete env.GITHUB_ACTIONS;
  const green=await run([wrapper,'-e','console.log("streamed-marker")'],env);
  assert.equal(green.code,0,green.stderr);
  assert.match(green.stdout,/streamed-marker/);
});

test('annotates non-node:test harness failures without leaking full output',()=>{
  const stderr=['PASS click .mobile-nav','BODYFORGE_UI_POLISH_VERIFY_FAIL Error: FAIL No page horizontal overflow: 320 forge','    at check (file:///qa/interface-polish-e2e.mjs:35:1)','PASS outro'].join('\n');
  const markers=failureMarkers(stderr);
  assert.deepEqual(markers,[
    'BODYFORGE_UI_POLISH_VERIFY_FAIL Error: FAIL No page horizontal overflow: 320 forge',
    'at check (file:///qa/interface-polish-e2e.mjs:35:1)',
  ].slice(0,1));
  assert.deepEqual(failureMarkers('PASS only'),[]);
  assert.deepEqual(failureMarkers('FAIL credential token=abc'),[]);
  assert.equal(annotationText('x'.repeat(400)).length,240);
  assert.equal(annotationText('a\u0000b  c'),'a b c');
});
