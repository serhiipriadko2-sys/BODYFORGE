import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { installResiliencePoseFixture } from './resilience-pose-fixture.mjs';

const options = () => ({ runningMode: 'VIDEO', numPoses: 1, baseOptions: { delegate: 'GPU' } });
function setup(mode = 'fixed') {
  let native = 0;
  const unexpected = () => { native++; throw Error('Native model must not be invoked'); };
  const mp = { FilesetResolver: { forVisionTasks: unexpected }, PoseLandmarker: { createFromOptions: unexpected } };
  const target = {};
  installResiliencePoseFixture(mp, target, mode);
  return { mp, target, native: () => native };
}
test('real factory and resolver are never invoked; geometry is finite and stable', async () => {
  const {mp,target,native} = setup();
  const vision = await mp.FilesetResolver.forVisionTasks('https://example.invalid/runtime');
  const model = await mp.PoseLandmarker.createFromOptions(vision, options());
  const a = model.detectForVideo({videoWidth:640,videoHeight:480}, 0);
  const b = model.detectForVideo({videoWidth:640,videoHeight:480}, 10);
  assert.equal(a.landmarks[0].length,33);
  assert.deepEqual(a,b);
  assert.notEqual(a.landmarks,b.landmarks);
  assert.ok(a.landmarks[0].every(p => [p.x,p.y,p.visibility].every(Number.isFinite)));
  assert.equal(target.__poseCalls,2);
  model.close();
  assert.deepEqual(target.__bfResiliencePose(),{resolves:1,resolverFailures:0,created:1,closed:1,calls:2,afterClose:0,duplicateClose:0,invalidCalls:0});
  assert.equal(native(),0);
});
test('independent model lifetimes are tracked and stale use fails closed',async()=>{
  const {mp,target}=setup();
  const token=await mp.FilesetResolver.forVisionTasks();
  const a=await mp.PoseLandmarker.createFromOptions(token,options());
  const b=await mp.PoseLandmarker.createFromOptions(token,{...options(),baseOptions:{delegate:'CPU'}});
  a.close(); a.close();
  assert.throws(()=>a.detectForVideo({videoWidth:640,videoHeight:480},1),/already closed/);
  assert.equal(b.detectForVideo({videoWidth:640,videoHeight:480},2).landmarks.length,1);
  b.close();
  assert.deepEqual(target.__bfResiliencePose(),{resolves:1,resolverFailures:0,created:2,closed:2,calls:1,afterClose:1,duplicateClose:1,invalidCalls:0});
});
test('resolver failure is independent of the native runtime and cannot create a model',async()=>{
  const {mp,target,native}=setup('resolver-failure');
  await assert.rejects(mp.FilesetResolver.forVisionTasks(),/runtime offline/);
  await assert.rejects(mp.PoseLandmarker.createFromOptions({},options()),/Invalid synthetic/);
  assert.equal(target.__bfResiliencePose().created,0);
  assert.equal(target.__bfResiliencePose().resolverFailures,1);
  assert.equal(native(),0);
});
test('invalid input, mismatched token, duplicate installation and invalid mode are refused',async()=>{
  const {mp,target}=setup();
  const token=await mp.FilesetResolver.forVisionTasks();
  await assert.rejects(mp.PoseLandmarker.createFromOptions({},options()));
  await assert.rejects(mp.PoseLandmarker.createFromOptions(token,{...options(),numPoses:2}));
  const model=await mp.PoseLandmarker.createFromOptions(token,options());
  for(const [video,time] of [[{videoWidth:0,videoHeight:1},0],[{videoWidth:1,videoHeight:NaN},0],[{videoWidth:1,videoHeight:1},Infinity]])assert.throws(()=>model.detectForVideo(video,time));
  assert.equal(target.__bfResiliencePose().calls,0);
  assert.equal(target.__bfResiliencePose().invalidCalls,5);
  assert.throws(()=>installResiliencePoseFixture(mp,target));
  assert.throws(()=>installResiliencePoseFixture(mp,{},'unknown'));
});
test('fixture can execute from its serialized source without host imports',async()=>{
  const source='('+installResiliencePoseFixture.toString()+')';
  const installer=vm.runInNewContext(source,{}, {timeout:1000,contextCodeGeneration:{strings:false,wasm:false}});
  const mp={FilesetResolver:{},PoseLandmarker:{}},target={};
  installer(mp,target);
  const token=await mp.FilesetResolver.forVisionTasks();
  const model=await mp.PoseLandmarker.createFromOptions(token,options());
  assert.equal(model.detectForVideo({videoWidth:640,videoHeight:480},5).landmarks[0].length,33);
  model.close();
  assert.equal(target.__bfResiliencePose().closed,1);
});
