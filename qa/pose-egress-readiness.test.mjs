// Execute the actual runner functions; only browser responses and clocks are simulated.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {connectPilotCdp} from './pilot-cdp.mjs';

const source=fs.readFileSync(new URL('./pose-egress-e2e.mjs',import.meta.url),'utf8').replace(/\r\n/g,'\n');
const origin='http://127.0.0.1:49152';
function extract(start,end){
  const first=source.indexOf(start),last=source.indexOf(end,first+start.length);
  assert.ok(first>=0&&last>first,'real runner function available');
  return source.slice(first,last);
}
const readiness=extract('async function until(','\ntry{');
const command=extract('function cdp(','\nasync function js(');
function readyFixture({probe,onPause,page={location:{origin},document:{ready:true}}}={}){
  let now=0;
  const calls=[],pauses=[];
  const ctl={calls,pauses,page,advance:ms=>{now+=ms},setTime:value=>{now=value}};
  const js=async(expression,awaitPromise,budget)=>{
    calls.push({expression,awaitPromise,budget});
    return probe?probe(ctl,expression,awaitPromise,budget):vm.runInNewContext(expression,page);
  };
  const pause=async ms=>{pauses.push(ms);now+=ms;await onPause?.(ctl)};
  const until=vm.runInNewContext('('+readiness+')',{Date:{now:()=>now},performance:{now:()=>now},pause,js,origin});
  return {...ctl,run:(expression='document.ready')=>until(expression,'synthetic readiness')};
}

test('readiness never observes a ready-looking foreign document',async()=>{
  const page={location:{origin:'null'},document:{ready:true}};
  const f=readyFixture({page,onPause:()=>{page.location.origin=origin}});
  await f.run();
  assert.equal(f.calls.length,2);
  assert.equal(f.pauses.length,1);
});
test('a late successful response cannot admit the next command',async()=>{
  const f=readyFixture({probe:c=>{c.setTime(30000);return true}});
  await assert.rejects(f.run(),/timeout/i);
  assert.equal(f.calls.length,1);
});
test('each readiness command receives at most the remaining budget',async()=>{
  const f=readyFixture({probe:c=>{if(c.calls.length===1){c.advance(29000);return false}return true}});
  await f.run();
  assert.deepEqual(f.calls.map(c=>c.budget),[15000,850]);
});
test('only explicit boolean true admits readiness',async()=>{
  const f=readyFixture({probe:c=>c.calls.length===1?'ready':true});
  await f.run();
  assert.equal(f.calls.length,2);
});
test('only the exact read-only navigation interruption permits another observation',async()=>{
  const navigation=Object.assign(Error('navigation'),{code:'QA_CDP_PROTOCOL',method:'Runtime.evaluate',protocolReason:'navigation-context'});
  const f=readyFixture({probe:c=>{if(c.calls.length===1)throw navigation;return true}});
  await f.run();
  assert.equal(f.calls.length,2);
  for(const error of [
    Object.assign(Error('unrelated protocol'),{code:'QA_CDP_PROTOCOL',method:'Runtime.evaluate'}),
    Object.assign(Error('wrong method'),{code:'QA_CDP_PROTOCOL',method:'Page.reload',protocolReason:'navigation-context'}),
    Object.assign(Error('transport'),{code:'QA_CDP_TIMEOUT',method:'Runtime.evaluate'}),
  ]){
    const g=readyFixture({probe:()=>{throw error}});
    await assert.rejects(g.run(),e=>e===error);
    assert.equal(g.calls.length,1);
  }
});
test('an uncertain reload command fences every later command on the same connection',async()=>{
  const ws={readyState:1,sent:[],handlers:new Map(),
    addEventListener(name,fn){const xs=this.handlers.get(name)||[];xs.push(fn);this.handlers.set(name,xs)},
    send(raw){this.sent.push(JSON.parse(raw))}};
  const connection=await connectPilotCdp(ws,{openTimeoutMs:50,commandTimeoutMs:30});
  const cdp=vm.runInNewContext('('+command+')',{connection,ws,pending:new Map(),seq:0,setTimeout,clearTimeout,Promise,Error});
  const first=await cdp('Page.reload',{ignoreCache:true},15).catch(e=>e);
  const next=await cdp('Runtime.evaluate',{expression:'true'},15).catch(e=>e);
  assert.equal(ws.sent.length,1);
  assert.equal(first.code,'QA_CDP_TIMEOUT');
  assert.equal(first.method,'Page.reload');
  assert.equal(next,first);
});
test('same-origin fallback reload cannot admit the previous ready document',async()=>{
  const block=extract("  stage='ocular-fallback';","\n  await click(");
  let now=0,switched=false,script=null,reloaded=false,removed=false;
  const old=()=>({location:{origin},window:{},document:{querySelector:selector=>selector==='.app-shell'?{dataset:{fighterCreated:'true'}}:{disabled:false}}});
  let page=old();
  const cdp=async(method,params)=>{
    if(method==='Network.setBlockedURLs')return {};
    if(method==='Page.addScriptToEvaluateOnNewDocument'){script=params.source;return {identifier:'fresh-doc-script'}}
    if(method==='Page.reload'){reloaded=true;return {}}
    if(method==='Page.removeScriptToEvaluateOnNewDocument'){assert.equal(params.identifier,'fresh-doc-script');removed=true;return {}}
    throw Error('unexpected command '+method);
  };
  const js=async expression=>vm.runInNewContext(expression,page);
  const pause=async ms=>{now+=ms;if(reloaded&&!switched){page=old();switched=true;if(script)vm.runInNewContext(script,page)}};
  const context=vm.createContext({cdp,js,origin,stage:'',Date:{now:()=>now},performance:{now:()=>now},pause,assert,JSON});
  vm.runInContext(readiness,context);
  await vm.runInContext('(async()=>{'+block+'})()',context);
  assert.equal(switched,true,'old same-origin document is not a new navigation');
  assert.equal(removed,true,'temporary document marker is retired after admission');
});
