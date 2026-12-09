import { describe, expect, it } from 'vitest';
import { ExerciseMotionCounter, measureExercise } from './exerciseCounter';
import type { PosePoint } from './squatCounter';
import type { ExerciseId } from './trainingCatalog';

type Kind = Exclude<ExerciseId, 'squat'>;
const hidden = (): PosePoint[] => Array.from({ length: 33 }, () => ({ x: .5, y: .5, visibility: 0 }));
const assign = (p: PosePoint[], entries: Record<number, [number, number]>) => {
  for (const [key, [x, y]] of Object.entries(entries)) p[Number(key)] = { x, y, visibility: .99, presence: .99 };
  return p;
};
function frame(id: Kind, state: 'ready' | 'active', side: 'left' | 'right' = 'left'): PosePoint[] {
  const p = hidden();
  if (id === 'lunge') {
    assign(p, { 23: [.40,.35], 25: [.40,.55], 27: [.40,.75],
                24: [.60,.35], 26: [.60,.55], 28: [.60,.75] });
    if (state === 'active') {
      if (side === 'left') assign(p, {23:[.35,.49],25:[.52,.55],27:[.48,.73]});
      else assign(p, {24:[.65,.49],26:[.48,.55],28:[.52,.73]});
    }
  }
  if (id === 'pushup') {
    assign(p, {11:[.23,.45],13:[.25,.60],15:[.27,.75],23:[.50,.50],27:[.78,.56]});
    if (state === 'active') assign(p,{13:[.38,.53],15:[.29,.67]});
  }
  if (id === 'jumping-jack') {
    assign(p, {11:[.42,.27],12:[.58,.27],23:[.43,.50],24:[.57,.50],
      15: state === 'ready' ? [.43,.58] : [.28,.08],
      16: state === 'ready' ? [.57,.58] : [.72,.08],
      27: state === 'ready' ? [.45,.85] : [.25,.83],
      28: state === 'ready' ? [.55,.85] : [.75,.83]});
  }
  if (id === 'high-knees') {
    assign(p, {23:[.43,.45],24:[.57,.45],25:[.43,.64],26:[.57,.64],27:[.43,.82],28:[.57,.82]});
    if (state === 'active') {
      if (side === 'left') assign(p,{25:[.44,.44],27:[.46,.66]});
      else assign(p,{26:[.56,.44],28:[.54,.66]});
    }
  }
  if (id === 'crunch') {
    assign(p, {11: state === 'ready' ? [.29,.69] : [.46,.42],
      23:[.52,.69],25:[.68,.55],27:[.74,.75]});
  }
  if (id === 'leg-raise') {
    assign(p, {11:[.25,.65],23:[.48,.65],
      25: state === 'ready' ? [.65,.65] : [.535,.45],
      27: state === 'ready' ? [.78,.65] : [.59,.25]});
  }
  if (id === 'plank') {
    assign(p, {11:[.22,.55],13:[.24,.68],23:[.50,.56],27:[.80,.57]});
    if (state === 'active') assign(p,{23:[.50,.83]});
  }
  return p;
}
function runRep(counter: ExerciseMotionCounter, id: Kind, start: number, side: 'left'|'right'='left') {
  let output = counter.update(frame(id,'ready'),start);
  output = counter.update(frame(id,'ready'),start+100);
  output = counter.update(frame(id,'ready'),start+200);
  output = counter.update(frame(id,'active',side),start+300);
  output = counter.update(frame(id,'active',side),start+430);
  output = counter.update(frame(id,'ready'),start+740);
  output = counter.update(frame(id,'ready'),start+850);
  return output;
}

const scaled = (points: PosePoint[], factor: number): PosePoint[] =>
  points.map((point) => ({ ...point,
    x: .5 + (point.x - .5) * factor,
    y: .5 + (point.y - .5) * factor,
  }));

describe('geometric camera recognizers (synthetic landmark fixtures)', () => {
  it.each(['lunge','pushup','jumping-jack','high-knees','crunch','leg-raise'] as Kind[])(
    'counts one complete %s, rejects half cycle and stationary pose', (id) => {
      const ready = measureExercise(id, frame(id,'ready'));
      const active = measureExercise(id, frame(id,'active'));
      expect(ready?.ready, id + ' ready').toBe(true);
      expect(active?.engaged, id + ' engaged').toBe(true);
      const counter = new ExerciseMotionCounter(id);
      expect(runRep(counter,id,0).snapshot.count).toBe(1);
      for (let time=900;time<=1800;time+=100) {
        expect(counter.update(frame(id,'ready'),time).snapshot.count).toBe(1);
      }
      const shallow = new ExerciseMotionCounter(id);
      shallow.update(frame(id,'ready'),0);
      shallow.update(frame(id,'ready'),180);
      shallow.update(frame(id,'active'),280);
      shallow.update(frame(id,'ready'),330);
      shallow.update(frame(id,'ready'),430);
      expect(shallow.update(frame(id,'ready'),700).snapshot.count).toBe(0);
    }
  );
  it.each(['lunge', 'pushup', 'crunch', 'leg-raise'] as Kind[])(
    'recognizes %s at a smaller full-body scale without phantom repetitions', (id) => {
      for (const factor of [1, .55, .4]) {
        const ready = scaled(frame(id, 'ready'), factor);
        const active = scaled(frame(id, 'active'), factor);
        expect(measureExercise(id, ready)?.ready, id + ' ready scale ' + factor).toBe(true);
        expect(measureExercise(id, active)?.engaged, id + ' active scale ' + factor).toBe(true);
        const counter = new ExerciseMotionCounter(id);
        for (const [time, pose] of [[0, ready], [100, ready], [200, ready],
          [300, active], [430, active], [740, ready], [850, ready]] as const) {
          counter.update(pose, time);
        }
        expect(counter.update(ready, 950).snapshot.count, id + ' count scale ' + factor).toBe(1);
        for (let time = 1050; time <= 1550; time += 100) {
          expect(counter.update(ready, time).snapshot.count, id + ' stationary').toBe(1);
        }
      }
    },
  );
  it.each(['pushup', 'crunch', 'leg-raise'] as Kind[])(
    'recognizes a small %s using a wide 16:9 camera without duplicate counts', (id) => {
      const ratio = 16 / 9;
      const wide = (state: 'ready' | 'active') => scaled(frame(id, state), .4)
        .map((p) => ({ ...p, x: .5 + (p.x - .5) / ratio }));
      const ready = wide('ready');
      const active = wide('active');
      expect(measureExercise(id, ready, ratio)?.ready, id + ' wide ready').toBe(true);
      expect(measureExercise(id, active, ratio)?.engaged, id + ' wide active').toBe(true);
      const c = new ExerciseMotionCounter(id);
      for (const [time, pose] of [[0, ready], [100, ready], [200, ready],
        [300, active], [430, active], [740, ready], [850, ready]] as const) c.update(pose, time, ratio);
      expect(c.update(ready, 950, ratio).snapshot.count).toBe(1);
      for (let time = 1050; time <= 1450; time += 100) {
        expect(c.update(ready, time, ratio).snapshot.count).toBe(1);
      }
    },
  );
  it('counts a valid 30-second plank with a smaller body in a wide frame', () => {
    const ratio = 16 / 9;
    const valid = scaled(frame('plank', 'ready'), .4)
      .map((p) => ({ ...p, x: .5 + (p.x - .5) / ratio }));
    expect(measureExercise('plank', valid, ratio)?.ready).toBe(true);
    const c = new ExerciseMotionCounter('plank');
    let reading = c.update(valid, 0, ratio);
    for (let time = 100; time <= 31000; time += 100) reading = c.update(valid, time, ratio);
    expect(reading.snapshot.count).toBe(30);
    expect(c.update(scaled(frame('plank','active'),.4)
      .map((p) => ({ ...p, x:.5+(p.x-.5)/ratio })), 31100, ratio).snapshot.count).toBe(0);
  });
  it('never treats a tiny or degenerate body silhouette as a verified angle', () => {
    for (const id of ['lunge', 'pushup', 'crunch', 'leg-raise', 'plank'] as Kind[]) {
      const tiny = scaled(frame(id, 'ready'), .12);
      expect(measureExercise(id, tiny), id + ' tiny silhouette').toBeNull();
    }
  });
  it('counts jumping jacks at different distances and camera aspect ratios', () => {
    for (const ratio of [9 / 16, 1, 16 / 9]) {
      for (const factor of [1, .65, .5, .4]) {
        const ready = scaled(frame('jumping-jack', 'ready'), factor);
        const active = scaled(frame('jumping-jack', 'active'), factor);
        const context = 'scale ' + factor + ' ratio ' + ratio;
        expect(measureExercise('jumping-jack', ready, ratio)?.ready, 'ready ' + context).toBe(true);
        expect(measureExercise('jumping-jack', active, ratio)?.engaged, 'active ' + context).toBe(true);
        const counter = new ExerciseMotionCounter('jumping-jack');
        const sequence: [number, PosePoint[]][] = [
          [0, ready], [100, ready], [200, ready], [300, active], [430, active],
          [740, ready], [850, ready],
        ];
        for (const [at, pose] of sequence) counter.update(pose, at, ratio);
        expect(counter.update(ready, 950, ratio).snapshot.count, 'count ' + context).toBe(1);
      }
    }
  });
  it('never counts jumping jacks with only arms raised or only feet separated', () => {
    const fullStanding = frame('jumping-jack', 'ready');
    const wide = frame('jumping-jack', 'active');
    const armsOnly = fullStanding.map((p, i) => [15, 16].includes(i) ? wide[i] : p);
    const feetOnly = fullStanding.map((p, i) => [27, 28].includes(i) ? wide[i] : p);
    for (const ratio of [9 / 16, 16 / 9]) {
      for (const factor of [.4, 1]) {
        const standing = scaled(fullStanding, factor);
        for (const partialRaw of [armsOnly, feetOnly]) {
          const partial = scaled(partialRaw, factor);
          expect(measureExercise('jumping-jack', partial, ratio)?.engaged).toBe(false);
          const counter = new ExerciseMotionCounter('jumping-jack');
          for (const [time, pose] of [[0,standing], [180,standing], [300,partial],
            [430,partial], [800,standing], [930,standing]] as const) counter.update(pose, time, ratio);
          expect(counter.update(standing,1000,ratio).snapshot.count).toBe(0);
        }
      }
    }
  });
  it('calibrates and counts high knees when the athlete stands farther from camera', () => {
    for (const factor of [1, .55, .38]) {
      const c = new ExerciseMotionCounter('high-knees');
      expect(measureExercise('high-knees', scaled(frame('high-knees', 'ready'), factor))?.ready).toBe(true);
      expect(measureExercise('high-knees', scaled(frame('high-knees', 'active'), factor))?.engaged).toBe(true);
      const steps = [
        [0,'ready'], [100,'ready'], [200,'ready'],
        [300,'active'], [430,'active'], [740,'ready'], [850,'ready'],
      ] as const;
      let last = c.update(scaled(frame('high-knees','ready'),factor),0);
      for (const [time, phase] of steps.slice(1)) {
        last=c.update(scaled(frame('high-knees',phase),factor),time);
      }
      expect(last.snapshot.count, 'scale ' + factor).toBe(1);
    }
  });
  it.each([
    ['left', 'support'], ['right', 'support'],
    ['left', 'raised'], ['right', 'raised'],
  ] as const)('rejects a collapsed %s high-knee shin (%s leg)', (side, role) => {
    for (const factor of [.38, .55, 1]) {
      for (const ratio of [9 / 16, 1, 16 / 9]) {
        const transform = (pose: PosePoint[]) => scaled(pose, factor)
          .map(p => ({ ...p, x: .5 + (p.x - .5) / ratio }));
        const ready = transform(frame('high-knees', 'ready'));
        const active = frame('high-knees', 'active', side);
        const affected = role === 'raised' ? side : side === 'left' ? 'right' : 'left';
        const knee = affected === 'left' ? 25 : 26;
        const ankle = affected === 'left' ? 27 : 28;
        if (role === 'support') {
          active[knee] = { ...active[ankle], y: active[ankle].y - .001 };
        } else {
          active[ankle] = { ...active[knee], y: active[knee].y + .001 };
        }
        const invalid = transform(active);
        const context = side + '/' + role + '/' + factor + '/' + ratio;
        const counter = new ExerciseMotionCounter('high-knees');
        for (const [time, pose] of [[0, ready], [100, ready], [200, ready],
          [300, invalid], [430, invalid], [740, ready], [850, ready]] as const) {
          counter.update(pose, time, ratio);
        }
        expect(counter.update(ready, 950, ratio).snapshot.count, context).toBe(0);
        expect(measureExercise('high-knees', invalid, ratio), context).toBeNull();
      }
    }
  });

  it('preserves valid high-knee cycles at all existing supported scales and aspects', () => {
    for (const factor of [.38, .55, 1]) {
      for (const ratio of [9 / 16, 1, 16 / 9]) {
        const transform = (pose: PosePoint[]) => scaled(pose, factor)
          .map(p => ({ ...p, x: .5 + (p.x - .5) / ratio }));
        const ready = transform(frame('high-knees', 'ready'));
        const counter = new ExerciseMotionCounter('high-knees');
        for (const [start, side] of [[0, 'left'], [1000, 'right']] as const) {
          const active = transform(frame('high-knees', 'active', side));
          for (const [time, pose] of [[0, ready], [100, ready], [200, ready],
            [300, active], [430, active], [740, ready], [850, ready]] as const) {
            counter.update(pose, start + time, ratio);
          }
        }
        expect(counter.update(ready, 1950, ratio).snapshot.count).toBe(2);
      }
    }
  });

  it('never finishes a high-knee repetition by replacing the raised knee mid-cycle', () => {
    const c = new ExerciseMotionCounter('high-knees');
    c.update(frame('high-knees','ready'),0);
    c.update(frame('high-knees','ready'),200);
    c.update(frame('high-knees','active','left'),300);
    c.update(frame('high-knees','active','right'),430);
    c.update(frame('high-knees','ready'),740);
    expect(c.update(frame('high-knees','ready'),850).snapshot.count).toBe(0);
  });
  it('does not reward a motion whose return happened while joints were missing', () => {
    const c = new ExerciseMotionCounter('pushup');
    c.update(frame('pushup','ready'),0);
    c.update(frame('pushup','ready'),200);
    c.update(frame('pushup','active'),300);
    c.update(frame('pushup','active'),430);
    c.update(hidden(),550);
    c.update(hidden(),700);
    c.update(hidden(),870);
    c.update(frame('pushup','ready'),950);
    expect(c.update(frame('pushup','ready'),1100).snapshot.count).toBe(0);
    expect(runRep(c,'pushup',1600).snapshot.count).toBe(1);
  });
  it('counts alternating raised knees but not repeated pulses of the same knee', () => {
    const c = new ExerciseMotionCounter('high-knees');
    expect(runRep(c,'high-knees',0,'left').snapshot.count).toBe(1);
    expect(runRep(c,'high-knees',950,'left').snapshot.count).toBe(1);
    expect(runRep(c,'high-knees',1900,'right').snapshot.count).toBe(2);
  });
  it('keeps completed reps but discards an unfinished move after loss of tracking', () => {
    const c = new ExerciseMotionCounter('pushup');
    expect(runRep(c,'pushup',0).snapshot.count).toBe(1);
    c.update(frame('pushup','active'),1100);
    c.update(hidden(),2100);
    expect(c.update(frame('pushup','ready'),2300).snapshot.count).toBe(1);
    expect(c.update(frame('pushup','ready'),2500).snapshot.phase).toBe('ready');
  });
  it('does not count when the wrong joints or invalid coordinates are supplied', () => {
    const c = new ExerciseMotionCounter('pushup');
    expect(c.update(hidden(),100).snapshot.count).toBe(0);
    const bad = frame('pushup','active');
    bad[13] = { x: Number.NaN, y: .53, visibility: 1 };
    expect(measureExercise('pushup',bad)).toBeNull();
    expect(c.update(bad,200).tracking).toBe(false);
  });
  it('requires a continuous aligned 30-second plank with actual frame updates', () => {
    const c = new ExerciseMotionCounter('plank');
    let result = c.update(frame('plank','ready'),0);
    for (let t=100;t<31400;t+=100) result=c.update(frame('plank','ready'),t);
    expect(result.snapshot.count).toBe(30);
    const frozen = c.update(frame('plank','ready'),31400);
    expect(frozen.snapshot.count).toBe(30);
    const broken = c.update(frame('plank','active'),31500);
    expect(broken.snapshot.count).toBe(0);
  });
  it('uses a valid visible side of a plank when the other side is poorly aligned', () => {
    const points = frame('plank', 'active');
    assign(points, {
      12:[.26,.55], 14:[.28,.68], 24:[.55,.56], 28:[.83,.57],
    });
    expect(measureExercise('plank',points)).toMatchObject({ side:'right', ready:true });
  });
  it('pauses a plank on one missing frame without credit, then resets prolonged loss', () => {
    const c = new ExerciseMotionCounter('plank');
    c.update(frame('plank','ready'),0);
    c.update(frame('plank','ready'),400);
    let output = c.update(frame('plank','ready'),500);
    for(let t=600;t<=3500;t+=100) output=c.update(frame('plank','ready'),t);
    expect(output.snapshot.count).toBe(3);
    expect(c.update(hidden(),3600).snapshot.count).toBe(3);
    expect(c.update(frame('plank','ready'),3700).snapshot.count).toBe(3);
    expect(c.update(frame('plank','ready'),3800).snapshot.count).toBe(3);
    expect(c.update(hidden(),3900).snapshot.count).toBe(3);
    expect(c.update(hidden(),4200).snapshot.count).toBe(0);
    expect(c.update(frame('plank','ready'),4300).snapshot.calibrated).toBe(false);
  });
  it('blocks a held plank after a long timestamp gap (no offline credit)', () => {
    const c = new ExerciseMotionCounter('plank');
    c.update(frame('plank','ready'),0);
    c.update(frame('plank','ready'),400);
    c.update(frame('plank','ready'),500);
    expect(c.update(frame('plank','ready'),1200).snapshot.count).toBe(0);
  });
});
