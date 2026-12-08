import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {matchEvents,evaluateFieldStudy,validateDataset} from './field-study-metrics.mjs';

const protocol={protocolId:'protocol-abcdef12',baselineSha256:'a'.repeat(64),candidateSha256:'b'.repeat(64),matchToleranceMs:100,bootstrapSeed:123456,bootstrapSamples:100};
const reference=(eventsMs=[],finished=false)=>({eventsMs,intervalsMs:[],finished,adjudication:'agreed',observerCount:2});
const result=(eventsMs=[],finished=false)=>({eventsMs,intervalsMs:[],finished,trackingCancelled:false,observedMs:10000,latenciesMs:[10,20,30]});
function session(n=1,participant=1,overrides={}){
  return {sessionCode:'s-'+n.toString(16).padStart(8,'0'),participantCode:'p-'+participant.toString(16).padStart(8,'0'),
    split:'holdout',consentConfirmed:true,exerciseId:'squat',deviceClass:'mid',surface:'chrome',condition:'normal',durationMs:10000,
    reference:reference([1000,2000]),baseline:result([1000,3000]),candidate:result([1005,2005]),...overrides};
}
const dataset=(sessions,kind='synthetic')=>({schemaVersion:1,dataKind:kind,protocol:{...protocol},sessions});
test('maximum-cardinality matching does not reuse a prediction or choose nearest-first',()=>{
  assert.deepEqual(matchEvents([100,180],[20,160],80),{tp:2,fp:0,fn:0,totalMatchedErrorMs:100});
});
test('duplicates remain false positives and exact boundary matches',()=>{
  assert.deepEqual(matchEvents([100,300],[100,100,400],100),{tp:2,fp:1,fn:0,totalMatchedErrorMs:100});
});
test('matching minimizes total error among equal-cardinality matchings',()=>{
  assert.deepEqual(matchEvents([100,300],[90,101,302],100),{tp:2,fp:1,fn:0,totalMatchedErrorMs:3});
});
test('empty inputs and undefined denominators are explicit',()=>{
  assert.deepEqual(matchEvents([],[],100),{tp:0,fp:0,fn:0,totalMatchedErrorMs:0});
  const g=evaluateFieldStudy(dataset([session(1,1,{condition:'still',reference:reference(),baseline:result(),candidate:result()})])).groups[0];
  assert.equal(g.candidate.precision,null);assert.equal(g.candidate.recall,null);assert.equal(g.candidate.f1,null);
  assert.equal(g.candidate.falseRepsPerMinute,0);assert.equal(g.uncertainty.intervals,null);
});
test('count MAE does not conceal extra and missing events with equal count',()=>{
  const g=evaluateFieldStudy(dataset([session()])).groups[0];
  assert.equal(g.baseline.countMae,0);assert.equal(g.baseline.precision,.5);assert.equal(g.baseline.recall,.5);
  assert.equal(g.candidate.precision,1);assert.equal(g.candidate.recall,1);
  assert.equal(g.pairedDelta.precision,.5);
});
test('negative false rep rate, false finish, coverage, cancel and latency are separate',()=>{
  const g=evaluateFieldStudy(dataset([session(1,1,{condition:'partial',reference:reference(),
    baseline:{...result([1000,2000],true),observedMs:5000,trackingCancelled:true},candidate:result()})])).groups[0];
  assert.equal(g.baseline.falseRepsPerMinute,12);assert.equal(g.baseline.falseFinishes,1);
  assert.equal(g.baseline.falseFinishRate,1);assert.equal(g.baseline.trackingCancelRate,1);
  assert.equal(g.baseline.trackingCoverage,.5);assert.equal(g.baseline.latencyP95Ms,30);
});
test('plank reports interval overlap and duration error without rep precision',()=>{
  const s=session(1,1,{exerciseId:'plank',reference:{...reference(),intervalsMs:[[1000,5000]]},
    baseline:{...result(),intervalsMs:[[2000,6000]]},candidate:{...result(),intervalsMs:[[1000,4800]]}});
  const g=evaluateFieldStudy(dataset([s])).groups[0];
  assert.equal(g.baseline.plankMaeMs,0);assert.equal(g.baseline.plankIntervalIou,.6);
  assert.equal(g.candidate.plankMaeMs,200);assert.equal(g.candidate.precision,null);assert.equal(g.candidate.countMae,null);
});
test('ambiguous exclusions are reported, including completely excluded strata',()=>{
  const s=session(1,1,{reference:{...reference([1000]),adjudication:'ambiguous'}});
  const g=evaluateFieldStudy(dataset([s])).groups[0];
  assert.equal(g.excludedAmbiguous,1);assert.equal(g.excludedFraction,1);
  assert.equal(g.eligibleSessions,0);assert.equal(g.candidate.precision,null);assert.equal(g.participants,0);
});
test('participant split leakage and duplicate sessions are rejected',()=>{
  assert.throws(()=>validateDataset(dataset([session(),session(2,1,{split:'development'})])),/participant leakage/);
  assert.throws(()=>validateDataset(dataset([session(),session()])),/duplicate session/);
});
test('development and holdout and different device strata stay separate',()=>{
  const r=evaluateFieldStudy(dataset([session(1,1),session(2,2,{split:'development'}),session(3,3,{deviceClass:'low'})]));
  assert.equal(r.groups.length,3);assert.equal(r.groups.reduce((n,x)=>n+x.eligibleSessions,0),3);
});
test('real data requires consent and at least two observer attestations',()=>{
  assert.throws(()=>validateDataset(dataset([session(1,1,{consentConfirmed:false})],'field')),/consent/);
  assert.throws(()=>validateDataset(dataset([session(1,1,{reference:{...reference(),observerCount:1}})],'field')),/observer/);
});
test('unknown fields, invalid times, overlapping intervals and missing candidates fail closed',()=>{
  assert.throws(()=>validateDataset(dataset([{...session(),name:'unexpected'}])),/fields/);
  assert.throws(()=>validateDataset(dataset([session(1,1,{candidate:result([11000])})])),/invalid/);
  assert.throws(()=>validateDataset(dataset([session(1,1,{candidate:result([2000,1000])})])),/order/);
  assert.throws(()=>validateDataset(dataset([session(1,1,{exerciseId:'plank',reference:{...reference(),intervalsMs:[[1,5],[4,8]]}})])),/overlap/);
  const noCandidate=session();delete noCandidate.candidate;
  assert.throws(()=>validateDataset(dataset([noCandidate])),/fields/);
});
test('field input never automatically claims acceptance and synthetic output remains synthetic',()=>{
  for(const kind of ['synthetic','field']){
    const r=evaluateFieldStudy(dataset([session()],kind));
    assert.equal(r.acceptance,'NOT_EVALUATED');
    assert.equal(r.evidenceStatus,kind==='synthetic'?'SYNTHETIC_ONLY':'FIELD_INPUT_NOT_INDEPENDENTLY_VERIFIED');
  }
});
test('paired participant bootstrap is deterministic, keeps the participant as cluster, and reports missing CI denominators',()=>{
  const d=dataset([session(1,1),session(2,1),session(3,2)]);
  const a=evaluateFieldStudy(d),b=evaluateFieldStudy(d);
  assert.deepEqual(a,b);
  const u=a.groups[0].uncertainty;
  assert.equal(u.participants,2);assert.equal(u.resamples,100);
  assert.deepEqual(u.intervals.precision.delta,{nDefined:100,lower:.5,upper:.5});
  assert.deepEqual(u.intervals.plankMaeMs.delta,{nDefined:0,lower:null,upper:null});
  assert.equal(JSON.stringify(a).includes('p-00000001'),false);
});
test('fixed-seed paired bootstrap is invariant to reordered heterogeneous participant sessions', () => {
  const sessions = Array.from({length: 7}, (_, i) => session(i + 1, i + 1, {
    reference: reference([1000, 2000, 3000, 4000, 5000]),
    baseline: result([1000, 2000, 3000, 4000, 5000].slice(0, i % 5)),
    candidate: result([1000, 2000, 3000, 4000, 5000].slice(0, 1 + (i * 3) % 5)),
  }));
  sessions.push(session(8, 2, {candidate: result([1000]), baseline: result([1000, 2000, 3000])}));
  const first = evaluateFieldStudy(dataset(sessions));
  for (const order of [sessions.slice().reverse(), [...sessions.slice(3), ...sessions.slice(0, 3)]]) {
    const reordered = evaluateFieldStudy(dataset(order));
    assert.deepEqual(reordered.groups[0].uncertainty, first.groups[0].uncertainty);
    assert.deepEqual(reordered, first);
  }
  assert.equal(first.groups[0].participants, 7);
  assert.equal(first.groups[0].eligibleSessions, 8);
});

test('condition reports distinguish observed, all ambiguous and unobserved evidence', () => {
  const sessions = [
    session(1, 1),
    session(2, 1, {condition: 'still', reference: reference(), baseline: result([1000], true), candidate: result()}),
    session(3, 2, {condition: 'still', reference: reference(), baseline: result(), candidate: result()}),
    session(4, 3, {condition: 'partial', reference: {...reference(), adjudication: 'ambiguous'}}),
    session(5, 4, {condition: 'still', reference: {...reference(), adjudication: 'ambiguous'}}),
    session(6, 5, {condition: 'slow', split: 'development'}),
  ];
  const report = evaluateFieldStudy(dataset(sessions));
  const group = report.groups.find(g => g.split === 'holdout');
  const conditions = group.conditionResults;
  assert.equal(conditions.length, 6);
  assert.equal(conditions.reduce((sum, c) => sum + c.totalSessions, 0), group.totalSessions);
  assert.equal(conditions.reduce((sum, c) => sum + c.eligibleSessions, 0), group.eligibleSessions);
  assert.equal(conditions.reduce((sum, c) => sum + c.excludedAmbiguous, 0), group.excludedAmbiguous);
  const still = conditions.find(c => c.condition === 'still');
  assert.equal(still.status, 'observed');
  assert.equal(still.totalSessions, 3);
  assert.equal(still.eligibleSessions, 2);
  assert.equal(still.excludedAmbiguous, 1);
  assert.equal(still.participants, 2);
  assert.equal(still.baseline.falseFinishes, 1);
  assert.equal(still.baseline.falseRepsPerMinute, 3);
  assert.equal(still.candidate.falseRepsPerMinute, 0);
  assert.equal(still.candidate.precision, null);
  const partial = conditions.find(c => c.condition === 'partial');
  assert.equal(partial.status, 'all_ambiguous');
  assert.equal(partial.totalSessions, 1);
  assert.equal(partial.eligibleSessions, 0);
  assert.equal(partial.excludedAmbiguous, 1);
  assert.equal(partial.participants, 0);
  assert.equal(partial.baseline, null);
  assert.equal(partial.candidate, null);
  const slow = conditions.find(c => c.condition === 'slow');
  assert.equal(slow.status, 'not_observed');
  assert.equal(slow.totalSessions, 0);
  assert.equal(slow.candidate, null);
  assert.equal(report.groups.find(g => g.split === 'development').conditionResults.find(c => c.condition === 'slow').status, 'observed');
  assert.equal(report.acceptance, 'NOT_EVALUATED');
  assert.doesNotMatch(JSON.stringify(report), /[ps]-[a-f0-9]{8,64}/);
});

test('condition metrics preserve plank interval units and negative exposure', () => {
  const s = session(1, 1, {exerciseId: 'plank', condition: 'still', reference: reference(),
    baseline: {...result(), intervalsMs: [[1000, 2000]]}, candidate: result()});
  const still = evaluateFieldStudy(dataset([s])).groups[0].conditionResults.find(c => c.condition === 'still');
  assert.equal(still.baseline.plankMaeMs, 1000);
  assert.equal(still.baseline.plankIntervalIou, 0);
  assert.equal(still.baseline.falseRepsPerMinute, null);
  assert.equal(still.candidate.plankMaeMs, 0);
  assert.equal(still.candidate.plankIntervalIou, null);
});

test('zero false finishes retain uncertainty across eligible participants', () => {
  const sessions = [
    session(1, 1), session(2, 1), session(3, 2),
    session(4, 3, {reference: reference([1000], true)}),
    session(5, 4, {reference: {...reference(), adjudication: 'ambiguous'}}),
  ];
  const group = evaluateFieldStudy(dataset(sessions)).groups[0];
  assert.equal(group.candidate.falseFinishEligible, 3);
  assert.deepEqual(group.falseFinishParticipantRisk.candidate, {
    eligibleParticipants: 2, participantsWithFalseFinish: 0,
    zeroEventUpper95: 1 - Math.sqrt(0.05),
  });
  assert.equal(group.uncertainty.intervals.falseFinishRate.candidate.upper, 0);
});

test('zero-event bound distinguishes observed failures, no opportunity and one participant', () => {
  const sessions = [
    session(1, 1, {baseline: result([], true)}),
    session(2, 1, {baseline: result([], true)}),
    session(3, 2, {deviceClass: 'low', reference: reference([], true)}),
  ];
  const groups = evaluateFieldStudy(dataset(sessions)).groups;
  const mid = groups.find(group => group.deviceClass === 'mid').falseFinishParticipantRisk;
  const low = groups.find(group => group.deviceClass === 'low').falseFinishParticipantRisk;
  assert.deepEqual(mid.baseline, {
    eligibleParticipants: 1, participantsWithFalseFinish: 1, zeroEventUpper95: null,
  });
  assert.equal(mid.candidate.zeroEventUpper95, 0.95);
  assert.deepEqual(low.candidate, {
    eligibleParticipants: 0, participantsWithFalseFinish: 0, zeroEventUpper95: null,
  });
});

test('CLI rejects an unreadable input without logging the selected path', () => {
  const cli = fileURLToPath(new URL('./field-study-metrics.mjs', import.meta.url));
  const missing = fileURLToPath(new URL('./field-study-metrics.mjs/SYNTHETIC_PRIVATE_PATH.json', import.meta.url));
  const run = spawnSync(process.execPath, [cli, missing], {encoding: 'utf8'});
  assert.ifError(run.error);
  assert.equal(run.status, 2);
  assert.equal(run.stdout, '');
  assert.equal(run.stderr.trim(), 'BF213_INPUT_REJECTED: input could not be read');
});

test('analysis never mutates the input',()=>{
  const d=dataset([session()]);
  const before=JSON.stringify(d);
  evaluateFieldStudy(d);
  assert.equal(JSON.stringify(d),before);
});

test('event matching agrees with independent exhaustive assignments on small inputs',()=>{
  const sets=Array.from({length:16},(_,mask)=>[0,1,2,3].filter(i=>mask&(1<<i)));
  const multisets=[[]];
  function extend(xs,minimum){
    if(xs.length===3)return;
    for(let i=minimum;i<4;i++){
      const ys=[...xs,i];multisets.push(ys);extend(ys,i);
    }
  }
  extend([],0);
  function oracle(ref,pred,tol){
    let best={count:-1,cost:Infinity};
    function search(i,used,count,cost){
      if(i===ref.length){
        if(count>best.count||count===best.count&&cost<best.cost)best={count,cost};
        return;
      }
      search(i+1,used,count,cost);
      pred.forEach((v,j)=>{
        const delta=Math.abs(ref[i]-v);
        if(!(used&(1<<j))&&delta<=tol)search(i+1,used|(1<<j),count+1,cost+delta);
      });
    }
    search(0,0,0,0);
    return {tp:best.count,fp:pred.length-best.count,fn:ref.length-best.count,totalMatchedErrorMs:best.cost};
  }
  let cases=0;
  for(const r of sets)for(const p of multisets)for(const t of [0,1,2,3]){
    assert.deepEqual(matchEvents(r,p,t),oracle(r,p,t),JSON.stringify({r,p,t}));cases++;
  }
  assert.equal(cases,2240);
});
