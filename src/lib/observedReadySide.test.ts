import { describe, expect, it } from 'vitest';
import { ExerciseMotionCounter, measureExercise } from './exerciseCounter';
import type { PosePoint } from './squatCounter';

type Kind = 'pushup' | 'crunch' | 'leg-raise';
type Phase = 'ready' | 'neutral' | 'active';
type XY = Record<number, [number, number]>;
const rest: Record<Kind, XY> = {
  pushup: {11:[.23,.45],13:[.25,.60],15:[.27,.75],23:[.50,.50],27:[.78,.56]},
  crunch: {11:[.29,.69],23:[.52,.69],25:[.68,.55],27:[.74,.75]},
  'leg-raise': {11:[.25,.65],23:[.48,.65],25:[.65,.65],27:[.78,.65]},
};
const neutral: Record<Kind, XY> = {
  pushup: {13:[.34,.60]},
  crunch: {11:[.35,.57]},
  'leg-raise': {25:[.62,.55],27:[.76,.45]},
};
const active: Record<Kind, XY> = {
  pushup: {13:[.38,.53],15:[.29,.67]},
  crunch: {11:[.46,.42]},
  'leg-raise': {25:[.535,.45],27:[.59,.25]},
};
function frame(id:Kind, left:Phase|null, right:Phase|null, ratio=1, mirror=false):PosePoint[] {
  const points:PosePoint[]=Array.from({length:33},()=>({x:.5,y:.5,visibility:0,presence:0}));
  for(const [offset,phase] of [[0,left],[1,right]] as const) {
    if(!phase) continue;
    const rows={...rest[id],...(phase==='neutral'?neutral[id]:phase==='active'?active[id]:{})};
    for(const [i,[x,y]] of Object.entries(rows)) points[Number(i)+offset]={
      x:.5+(x-.5)*.55/ratio*(mirror?-1:1),y:.5+(y-.5)*.55,visibility:.99,presence:.99,
    };
  }
  return points;
}
describe.each(['pushup','crunch','leg-raise'] as const)('%s observed-side calibration', id=>{
  it.each([9/16,1,16/9])('prefers an eligible rest pose to a neutral side at aspect %s',ratio=>{
    for(const mirror of [false,true]){
      expect(measureExercise(id,frame(id,'neutral',null,ratio,mirror),ratio)).toMatchObject({side:'left',ready:false,engaged:false});
      expect(measureExercise(id,frame(id,null,'ready',ratio,mirror),ratio)).toMatchObject({side:'right',ready:true,engaged:false});
      expect(measureExercise(id,frame(id,'neutral','ready',ratio,mirror),ratio)).toMatchObject({side:'right',ready:true,engaged:false});
      expect(measureExercise(id,frame(id,'ready','neutral',ratio,mirror),ratio)).toMatchObject({side:'left',ready:true,engaged:false});
    }
  });
  it('counts a complete cycle only on the selected calibrated side',()=>{
    const c=new ExerciseMotionCounter(id);
    for(const t of [0,100])c.update(frame(id,'neutral','ready'),t);
    expect(c.update(frame(id,'neutral','ready'),200)).toMatchObject({side:'right',snapshot:{phase:'ready',count:0}});
    for(const t of [300,430,620])c.update(frame(id,'neutral','active'),t);
    c.update(frame(id,'neutral','ready'),740);
    expect(c.update(frame(id,'neutral','ready'),850)).toMatchObject({side:'right',snapshot:{phase:'ready',count:1}});
  });
  it('does not interpret an engaged observation on either side as a fresh rest pose',()=>{
    for(const [left,right] of [['active','ready'],['ready','active']] as const){
      const c=new ExerciseMotionCounter(id);
      for(const t of [0,100,200,300]){
        const p=frame(id,left,right);
        expect(measureExercise(id,p)).toMatchObject({ready:false,engaged:true});
        expect(c.update(p,t)).toMatchObject({side:null,snapshot:{phase:'calibrate',count:0}});
      }
    }
  });
  it('never borrows another side after calibration',()=>{
    const c=new ExerciseMotionCounter(id);
    for(const t of [0,100,200])c.update(frame(id,'neutral','ready'),t);
    for(const t of [300,430,620])c.update(frame(id,'active','neutral'),t);
    expect(c.update(frame(id,'ready','neutral'),740)).toMatchObject({side:'right',snapshot:{count:0}});
    expect(c.update(frame(id,'ready','neutral'),850).snapshot.count).toBe(0);
    // Losing the calibrated side requires fresh calibration, not a phase transfer.
    expect(c.update(frame(id,'ready',null),950)).toMatchObject({snapshot:{phase:'calibrate',count:0}});
  });
});
