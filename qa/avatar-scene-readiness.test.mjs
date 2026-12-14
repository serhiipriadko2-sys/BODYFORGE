import test from 'node:test';
import assert from 'node:assert/strict';
import {runInNewContext} from 'node:vm';
import {isCompleteAthleteScene,completeAthleteSceneExpression,awaitCompleteAthleteScene} from './avatar-scene-readiness.mjs';

function fixture(){
  const shell={dataset:{avatarSource:'cc0',avatarAsset:'athlete',avatarRevision:'detail-v2',skinMap:'ready',detailMaps:'3'}};
  const canvas={dataset:{groomGeometry:'strands',fabricMaps:'2',ocularDetail:'fitted-pbr',trainerDetail:'fitted-geometry',
    studioIbl:'measured-hdr',browDetail:'fitted-strands',scanDetail:'scan-microrelief',dermalRegions:'regional-v3',
    lipResponse:'microgrooves-v1',renderLoop:'on-demand'},closest:selector=>selector==='[data-avatar-source]'?shell:null};
  return {shell,canvas,doc:{querySelector:selector=>selector==='#onboarding canvas'?canvas:null}};
}
test('only the equivalent fully installed static athlete can enter the idle sample',()=>{
  const {shell,canvas,doc}=fixture();
  assert.equal(isCompleteAthleteScene(doc),true);
  assert.equal(runInNewContext(completeAthleteSceneExpression,{document:doc}),true);
  for(const dataset of [shell.dataset,canvas.dataset])for(const key of Object.keys(dataset)){
    if(key==='dermalRegions')continue;
    const value=dataset[key];delete dataset[key];
    assert.equal(isCompleteAthleteScene(doc),false,key);
    dataset[key]=value;
  }
  canvas.dataset.dermalRegions='base';delete canvas.dataset.lipResponse;
  assert.equal(isCompleteAthleteScene(doc),true);
  canvas.dataset.renderLoop='continuous';
  assert.equal(isCompleteAthleteScene(doc),false);
  assert.equal(isCompleteAthleteScene({querySelector:()=>null}),false);
});
test('late scan material blocks sampling until it is actually installed',async()=>{
  const {canvas,doc}=fixture();delete canvas.dataset.scanDetail;
  const calls=[];
  await awaitCompleteAthleteScene(async(expression,label,budget)=>{
    calls.push('ready');
    assert.equal(label,'idle');
    assert.equal(budget,35000);
    assert.equal(runInNewContext(expression,{document:doc}),false);
    canvas.dataset.scanDetail='scan-microrelief';
    assert.equal(runInNewContext(expression,{document:doc}),true);
  },async(expression,awaitPromise)=>{
    if(expression.startsWith('new Promise')){calls.push('frames');assert.equal(awaitPromise,true);return;}
    calls.push('recheck');return runInNewContext(expression,{document:doc});
  },'idle');
  assert.deepEqual(calls,['ready','frames','recheck']);
});
test('readiness failure or loss after the frame drain cannot admit a sample',async()=>{
  let called=false;
  await assert.rejects(awaitCompleteAthleteScene(async()=>{throw Error('material absent')},async()=>{called=true},'idle'),/material absent/);
  assert.equal(called,false);
  await assert.rejects(awaitCompleteAthleteScene(async()=>{},async()=>false,'idle'),/Equivalent scene changed/);
});
