// Exercise the real gate and typed parser; only the child-process streams are synthetic.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {EventEmitter} from 'node:events';
import {createRecoveryDiagnostics} from './release-gate-diagnostics.mjs';

const source=fs.readFileSync(new URL('./release-gates.mjs',import.meta.url),'utf8').replace(/\r\n/g,'\n');
const start=source.indexOf('async function gate(label,'),end=source.indexOf('\nlet browserReplayed',start);
assert.ok(start>=0&&end>start,'actual gate available');
const gateSource=source.slice(start,end);
const cleanup='QA_OWNED_CLEANUP PASS remaining=0\n';
const success='BODYFORGE_TOWER_20REPS_E2E_PASS assertions=66\n'+cleanup;
const marker='BF_PILOT_TRANSPORT QA_CDP_TIMEOUT Runtime.evaluate';
const expected={code:'QA_CDP_TIMEOUT',method:'Runtime.evaluate'};
async function run({exit=0,stdout=success,stderr='',replay=false}={}){
  const receipt={checks:{}};
  const spawn=()=>{
    const child=new EventEmitter();
    child.stdout=new EventEmitter();child.stderr=new EventEmitter();
    child.stdout.setEncoding=child.stderr.setEncoding=()=>{};
    child.kill=()=>{throw Error('unexpected child termination')};
    queueMicrotask(()=>{
      for(const [stream,value] of [[child.stdout,stdout],[child.stderr,stderr]]){
        for(let i=0;i<value.length;i+=7)stream.emit('data',value.slice(i,i+7));
        stream.emit('end');
      }
      child.emit('close',exit,null);
    });
    return child;
  };
  const ctx={requireResources:()=>{},console:{error:()=>{}},spawn,process:{execPath:'synthetic-node'},
    root:'synthetic-root',createRecoveryDiagnostics,receipt,setTimeout,clearTimeout,
    extra:replay?{replayExit:14,replayMarkers:['QA_BROWSER_TRANSPORT_TIMEOUT','QA_OWNED_CLEANUP PASS','remaining=0']}:{} };
  let result,error;
  try{result=await vm.runInNewContext(gateSource+"\ngate('synthetic-tower',['qa/tower20-e2e.mjs'],['BODYFORGE_TOWER_20REPS_E2E_PASS','QA_OWNED_CLEANUP PASS','remaining=0'],extra)",ctx)}
  catch(e){error=e.message}
  return {result,error,receipt:receipt.checks['synthetic-tower']};
}

test('complete tower evidence without an infrastructure failure still passes',async()=>{
  const r=await run();assert.equal(r.result,true);assert.equal(r.receipt.pass,true);
});
test('typed tower transport failure defeats exit zero and all success markers',async()=>{
  const r=await run({stderr:marker+'\r\n'});
  assert.equal(r.error,'required gate failed');assert.equal(r.receipt.pass,false);
  assert.deepEqual(JSON.parse(JSON.stringify(r.receipt.pilotTransportFailure)),expected);
});
test('uncertain tower transport cannot authorize replay from coincidental generic markers',async()=>{
  const r=await run({exit:14,stdout:'QA_BROWSER_TRANSPORT_TIMEOUT\n'+cleanup,stderr:marker+'\n',replay:true});
  assert.equal(r.error,'required gate failed');assert.equal(r.result,undefined);
  assert.equal(r.receipt.pass,false);
  assert.deepEqual(JSON.parse(JSON.stringify(r.receipt.pilotTransportFailure)),expected);
});
test('first typed transport failure is retained, not replaced by a later command',async()=>{
  const r=await run({exit:14,stderr:marker+'\nBF_PILOT_TRANSPORT QA_CDP_TIMEOUT Page.reload\n'});
  assert.equal(r.error,'required gate failed');
  assert.deepEqual(JSON.parse(JSON.stringify(r.receipt.pilotTransportFailure)),expected);
});
test('stdout and malformed transport lookalikes cannot forge a typed failure',async()=>{
  for(const sample of [marker+' private',marker.replace('Runtime.evaluate','Private.Operation'),'BF_PILOT_TRANSPORT PRIVATE_CODE Runtime.evaluate',marker+'x'.repeat(300)]){
    const r=await run({stderr:sample+'\n'});assert.equal(r.result,true);
    assert.equal(r.receipt.pilotTransportFailure,undefined);
  }
  assert.equal((await run({stdout:success+marker+'\n'})).result,true);
});
