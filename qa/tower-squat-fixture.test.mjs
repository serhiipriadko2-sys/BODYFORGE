import test from 'node:test';
import assert from 'node:assert/strict';
import { createTowerSquatFixture } from './tower-squat-fixture.mjs';
import { SquatCounter, StableKneeTracker } from '../src/lib/squatCounter.ts';

function points(angle, ratio) {
  const r = (180 - angle) * Math.PI / 180;
  const p = Array.from({length:33}, () => ({x:.5,y:.5,visibility:0}));
  p[23] = {x:.5,y:.30,visibility:.98};
  p[25] = {x:.5,y:.51,visibility:.98};
  p[27] = {x:.5+.22*Math.sin(r)/ratio,y:.51+.22*Math.cos(r),visibility:.98};
  return p;
}
function exercise(intervals, ratio) {
  const f = createTowerSquatFixture(), c = new SquatCounter(), tracker = new StableKneeTracker();
  let time = 0, count = 0, doneAt = null, started = null;
  for (let i=0; i<1200; i++) {
    time += intervals[i%intervals.length];
    const reading = tracker.update(points(f.sample(time),ratio),ratio);
    const s = c.update(reading.angle,time,reading.side);
    if(s.calibrated && started === null) started=time;
    count=s.count;
    if(count===20 && doneAt===null) doneAt=time-started;
    if(f.diagnostics().phase==='done' && i>500) break;
  }
  assert.equal(f.diagnostics().failure,null);
  assert.equal(f.diagnostics().cycles,20);
  assert.equal(count,20,'finite fixture must produce exactly 20 credited repetitions');
  assert.ok(doneAt!==null && doneAt<=70000, 'fixture fits final-floor budget under declared frame schedules');
  return doneAt;
}
for (const intervals of [[90],[100],[160],[250],[330],[400],[97,323,125,400,91,200],[180,400,95,340,210,130]]) {
  test('finite fixture counts exactly 20 under cadence '+intervals.join('/'),()=>{
    for(const ratio of [4/3,9/16,16/9]) exercise(intervals,ratio);
  });
}
// The successful stream's contract is continuous observations, not arbitrary
// jitter. Keep both historically tested broken schedules as negative cases.
for (const intervals of [[97,323,125,441,91,200],[180,500,95,340,210,130]]) {
  test('fixture rejects interrupted cadence '+intervals.join('/'),()=>{
    for(const ratio of [4/3,9/16,16/9]) {
      const f=createTowerSquatFixture(),c=new SquatCounter(),tracker=new StableKneeTracker();
      let now=0,stopped=null;
      for(let i=0;i<80;i++){
        now+=intervals[i%intervals.length];
        const p=tracker.update(points(f.sample(now),ratio),ratio);
        const snapshot=c.update(p.angle,now,p.side);
        if(f.diagnostics().failure){
          stopped??={cycles:f.diagnostics().cycles,count:snapshot.count};
          assert.equal(f.diagnostics().cycles,stopped.cycles,'failure must latch before another fixture cycle');
          assert.equal(snapshot.count,stopped.count,'standing after interrupted stream cannot credit more repetitions');
        }
      }
      assert.ok(stopped,'schedule must be rejected');
      assert.match(f.diagnostics().failure,/gap exceeded 400 ms/);
    }
  });
}
test('startup delay requires fresh stationary observations before the first full rep',()=>{
  for (const gap of [400,401,535,850,851]) {
    const f=createTowerSquatFixture(1),c=new SquatCounter(),tracker=new StableKneeTracker();
    const feed=now=>{const p=tracker.update(points(f.sample(now),4/3),4/3);return c.update(p.angle,now,p.side);};
    assert.equal(feed(0).count,0);
    const afterGap=feed(gap);
    assert.equal(afterGap.count,0);
    assert.equal(f.diagnostics().maxGapMs,gap);
    if(gap===851){
      assert.match(f.diagnostics().failure,/gap exceeded 850 ms/);
      for(let now=gap+100;now<gap+4000;now+=100)assert.equal(feed(now).count,0);
      assert.equal(f.diagnostics().cycles,0);
    }else{
      assert.equal(f.diagnostics().failure,null);
      assert.equal(afterGap.calibrated,gap===400,'only an uninterrupted standing interval may calibrate');
      const firstAfterGap=feed(gap+100);
      assert.equal(firstAfterGap.count,0);
      assert.equal(firstAfterGap.calibrated,gap===400);
      assert.equal(f.diagnostics().phase,'calibrate');
      const secondAfterGap=feed(gap+200);
      assert.equal(secondAfterGap.count,0);
      assert.equal(secondAfterGap.calibrated,true,'fresh observations must restore calibration before motion');
      assert.equal(f.diagnostics().phase,gap===400?'down':'calibrate');
      for(let now=gap+300;now<gap+4000;now+=100)feed(now);
      assert.equal(f.diagnostics().failure,null);
      assert.equal(f.diagnostics().cycles,1);
      assert.equal(feed(gap+4100).count,1);
    }
  }
});
test('a late startup frame discards a scheduled descent and rearms from a new standing hold',()=>{
  const f=createTowerSquatFixture(1);
  for(const time of [0,100,200]) assert.equal(f.sample(time),174);
  assert.equal(f.sample(601),174);
  assert.equal(f.sample(701),174);
  assert.equal(f.sample(801),174);
  assert.equal(f.diagnostics().phase,'calibrate');
  assert.equal(f.sample(901),95);
  assert.equal(f.diagnostics().failure,null);
});
test('continuity boundary: exactly 400ms allowed, 401ms rejected during a partial squat',()=>{
  for (const gap of [400,401]) {
    const f=createTowerSquatFixture(1),c=new SquatCounter(),tracker=new StableKneeTracker();
    const feed=now=>{const p=tracker.update(points(f.sample(now),4/3),4/3);return c.update(p.angle,now,p.side);};
    feed(0);feed(100);feed(200);feed(300);
    const bottom=feed(500);assert.equal(bottom.phase,'bottom');
    const returned=feed(500+gap);
    assert.equal(f.diagnostics().maxGapMs,gap);
    if(gap===400){
      assert.equal(f.diagnostics().failure,null);
      assert.equal(feed(1000).phase,'bottom');
      assert.equal(feed(1100).count,1);
    }else{
      assert.match(f.diagnostics().failure,/gap exceeded 400 ms/);
      assert.equal(returned.phase,'calibrate');
      assert.equal(feed(1001).count,0);assert.equal(feed(1101).count,0);
      assert.equal(f.diagnostics().cycles,0);
    }
  }
});
test('rejects broken time and long gaps instead of hiding interrupted motion',()=>{
  const f=createTowerSquatFixture();
  f.sample(100); f.sample(200); f.sample(1200);
  assert.match(f.diagnostics().failure,/gap/);
  assert.equal(f.sample(1300),174);
  const b=createTowerSquatFixture(); b.sample(100); b.sample(100);
  assert.match(b.diagnostics().failure,/non-monotonic/);
});
test('never emits more than the requested complete cycles',()=>{
  const f=createTowerSquatFixture(1);
  for(let t=0;t<10000;t+=100) f.sample(t);
  assert.equal(f.diagnostics().cycles,1);
  assert.equal(f.diagnostics().phase,'done');
  assert.equal(f.sample(10100),174);
});
