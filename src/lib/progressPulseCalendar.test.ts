import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import ProgressPulseBoard from '../components/ProgressPulseBoard';
import { parseProfile, type Workout } from './progression';
import { comparePulsePeriods } from './progressPulse';

const workout=(id:string,date:Date):Workout=>({
  id,finishedAt:date.toISOString(),durationMs:35000,repetitions:20,xp:120,
});

describe('BF-107 calendar rollback preserves dated observations without claiming complete periods',()=>{
  it.each([7,30] as const)('withholds an exact %i-day comparison until a future local date is reached',range=>{
    const now=new Date(2026,11,31,9);
    const records=[workout('today',new Date(2026,11,31,18)),
      workout('previous',new Date(2026,11,31-range,12)),
      workout('future',new Date(2027,0,1,0))];
    const before=JSON.stringify(records);
    const rolledBack=comparePulsePeriods(records,now,range,3,'complete');
    expect(rolledBack).toMatchObject({historyLimited:true,current:{sessions:1,reps:20},previous:{sessions:1}});
    expect(rolledBack.current.days.at(-1)?.date).toBe('2026-12-31');
    const recovered=comparePulsePeriods(records,new Date(2027,0,1,9),range,3,'complete');
    expect(recovered).toMatchObject({historyLimited:false,current:{sessions:2,reps:40},previous:{sessions:1}});
    expect(JSON.stringify(records)).toBe(before);
  });

  it('does not classify a later timestamp on the same local day as a future calendar date',()=>{
    const now=new Date(2026,9,25,1);
    const entries=[workout('same-day',new Date(2026,9,25,23,59,59,999))];
    expect(comparePulsePeriods(entries,now,7,1,'complete')).toMatchObject({
      historyLimited:false,current:{sessions:1,reps:20},
    });
  });

  it('renders unknown days rather than definitive zeroes for a future-dated legacy profile',()=>{
    const now=new Date(2026,11,8,12);
    const profile=parseProfile({xp:120,coins:35,workouts:[workout('future',new Date(2026,11,9,10))]});
    const before=JSON.stringify(profile);
    const markup=renderToStaticMarkup(createElement(ProgressPulseBoard,{
      profile,now,activityVisible:true,actionsDisabled:false,onTraining:()=>{},onAvatar:()=>{},
    }));
    expect(markup).toContain('data-history-limited="true"');
    expect(markup).toContain('data-pulse-delta="unavailable"');
    expect(markup).not.toContain('data-prior-sessions=');
    expect(JSON.stringify(profile)).toBe(before);
  });
});
