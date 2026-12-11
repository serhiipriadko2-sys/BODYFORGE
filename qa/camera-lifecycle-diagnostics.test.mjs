import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {EventEmitter} from 'node:events';
import {createRecoveryDiagnostics} from './release-gate-diagnostics.mjs';

const marker='BF_CAMERA_LIFECYCLE_DIAGNOSTIC disconnect-pending-play cdp-timeout 24';
const expected={stage:'disconnect-pending-play',code:'cdp-timeout',checks:24};
function collect(lines,channel='stderr',enabled=true){
  const d=createRecoveryDiagnostics({captureCameraLifecycle:enabled});
  const stream=d.stream(channel);
  for(const line of lines){
    for(let i=0;i<line.length;i+=7)stream.push(line.slice(i,i+7));
    stream.push('\r\n');
  }
  stream.end();
  return d.snapshot();
}
test('camera timeout evidence is bounded, stage-specific, stderr-only and first-failure immutable',()=>{
  assert.deepEqual(collect([marker,marker.replace('disconnect-pending-play','background-pending-play')]).cameraLifecycleFailure,expected);
  assert.equal(collect([marker],'stdout').cameraLifecycleFailure,undefined);
  assert.equal(collect([marker],'stderr',false).cameraLifecycleFailure,undefined);
  for(const bad of [marker+' private',marker.replace('disconnect-pending-play','private'),
    marker.replace('cdp-timeout','private-code'),
    marker.replace('24','00024'),marker.replace('24','10000'),marker+'x'.repeat(300)]){
    assert.equal(collect([bad]).cameraLifecycleFailure,undefined);
  }
  assert.deepEqual(collect(['BF_CAMERA_LIFECYCLE_DIAGNOSTIC browser cdp-open 0']).cameraLifecycleFailure,
    {stage:'browser',code:'cdp-open',checks:0});
});

const text=fs.readFileSync(new URL('./release-gates.mjs',import.meta.url),'utf8').replace(/\r\n/g,'\n');
const start=text.indexOf('async function gate(label,'),end=text.indexOf('\nlet browserReplayed',start);
assert.ok(start>=0&&end>start);
const gateSource=text.slice(start,end);
async function run({exit=0,stderr='',stdout='BODYFORGE_CAMERA_LIFECYCLE_PASS\nQA_OWNED_CLEANUP PASS remaining=0\n'}={}){
  const receipt={checks:{}},logs=[];
  const spawn=()=>{
    const child=new EventEmitter();
    child.stdout=new EventEmitter();child.stderr=new EventEmitter();
    child.stdout.setEncoding=child.stderr.setEncoding=()=>{};
    child.kill=()=>{throw Error('unexpected termination')};
    queueMicrotask(()=>{
      child.stdout.emit('data',stdout);child.stderr.emit('data',stderr.slice(0,20));
      child.stderr.emit('data',stderr.slice(20));child.stdout.emit('end');child.stderr.emit('end');
      child.emit('close',exit,null);
    });
    return child;
  };
  const ctx={requireResources:()=>{},console:{error:(...a)=>logs.push(a.join(' '))},spawn,
    process:{execPath:'synthetic-node'},root:'synthetic-root',createRecoveryDiagnostics,receipt,setTimeout,clearTimeout};
  let result,error;
  try{
    result=await vm.runInNewContext(gateSource+
      "\ngate('synthetic-camera-lifecycle',['qa/camera-lifecycle-e2e.mjs'],['BODYFORGE_CAMERA_LIFECYCLE_PASS','QA_OWNED_CLEANUP PASS'],{replayExit:16,replayMarkers:['QA_OWNED_CLEANUP PASS']})",ctx);
  }catch(e){error=e.message}
  return {result,error,receipt:receipt.checks['synthetic-camera-lifecycle'],logs};
}
test('a typed camera lifecycle failure cannot be hidden by success or an uncertain replay',async()=>{
  for(const exit of [0,16]){
    const r=await run({exit,stderr:marker+'\r\n'});
    assert.equal(r.error,'required gate failed');
    assert.equal(r.receipt.pass,false);
    assert.deepEqual(JSON.parse(JSON.stringify(r.receipt.diagnostics.cameraLifecycleFailure)),expected);
    assert.ok(r.logs.some(line=>line.includes('BODYFORGE_QA_CAMERA_LIFECYCLE_FAILURE')));
  }
  assert.equal((await run()).result,true);
});

test('shared CDP transport errors retain bounded camera evidence',async()=>{
  const {cameraLifecycleFailureMarker}=await import('./release-gate-diagnostics.mjs');
  for(const [code,expected] of [['QA_CDP_OPEN_TIMEOUT','cdp-open'],['QA_CDP_CLOSED','cdp-closed'],['QA_CDP_SOCKET_ERROR','cdp-socket'],['QA_CDP_EVENT','cdp-event'],['QA_CDP_INVALID_MESSAGE','cdp-invalid']]){
    const value=cameraLifecycleFailureMarker('browser',{code,message:'private payload'},0);
    assert.deepEqual(collect([value]).cameraLifecycleFailure,{stage:'browser',code:expected,checks:0});
    assert.ok(!value.includes('private'));
  }
});
