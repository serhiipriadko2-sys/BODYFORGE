import { describe, expect, it } from 'vitest';
import { beatTowerFloor, claimDailyQuest, claimLogin, freshGame, hasClaimedDailyReward } from './game';
import { addCompletedWorkout, parseProfile, PROFILE_BACKUP_KEY, STORAGE_KEY, type Profile } from './progression';
import { commitWorkoutResult, reconcileWorkoutResults, readResultJournal, RESULT_JOURNAL_PREFIX, type CompletedWorkoutResult } from './workoutJournal';
import { readWorkoutReceipt } from './workoutReceipt';

const day=new Date(2026,11,2,12);
const profileId='synthetic-credit-qa';
const player=(coins=100,xp=0):Profile=>({profileId,creditedWorkoutIds:[],coins,xp,workouts:[],game:{...freshGame(),created:true}});
const eligibleQuest=(coins:number,xp:number):Profile=>({...player(coins,xp),creditedWorkoutIds:['prior-workout'],workouts:[{id:'prior-workout',finishedAt:day.toISOString(),durationMs:60000,repetitions:20,xp:120}]});
const error='Reward cannot be represented exactly';
const raw=(profile:Profile)=>JSON.stringify(parseProfile(profile));
function storage(profile:Profile){
  const values=new Map([[STORAGE_KEY,raw(profile)],[PROFILE_BACKUP_KEY,raw(profile)]]);
  const port={getItem:(key:string)=>values.get(key)??null,setItem:(key:string,value:string)=>{values.set(key,value)},removeItem:(key:string)=>{values.delete(key)},key:(i:number)=>[...values.keys()][i]??null,get length(){return values.size}};
  return {values,port};
}
function completion(mode:'training'|'tower'):CompletedWorkoutResult{
  return {schemaVersion:1,profileId,sessionId:'synthetic-credit-'+mode,mode,floor:mode==='tower'?1:null,durationMs:60000,finishedAt:day.toISOString(),repetitions:20};
}
describe('exact credit before consuming reward identity',()=>{
  it.each([1e20,Number.MAX_VALUE,Number.MIN_VALUE,2**51-0.25])('preserves login eligibility and balance %s when credit is inexact',coins=>{
    const p=player(coins),before=JSON.stringify(p);
    expect(claimLogin(p,day)).toBe(p);
    expect(hasClaimedDailyReward(p.game,'login',day)).toBe(false);
    expect(JSON.stringify(p)).toBe(before);
  });
  it.each([[100,2**53],[1e20,0],[Number.MIN_VALUE,0]])('does not consume quest or partially grant XP/coins (%s, %s)',(coins,xp)=>{
    const p=eligibleQuest(coins,xp),before=JSON.stringify(p);
    expect(claimDailyQuest(p,day)).toBe(p);
    expect(hasClaimedDailyReward(p.game,'quest',day)).toBe(false);
    expect(JSON.stringify(p)).toBe(before);
  });
  it.each([[1e20,0],[100,1e20],[Number.MIN_VALUE,0]])('refuses base workout credit without consuming identity (%s, %s)',(coins,xp)=>{
    const p=player(coins,xp),before=JSON.stringify(p);
    expect(()=>addCompletedWorkout(p,60000,day,{sessionId:'new-session'})).toThrow(error);
    expect(JSON.stringify(p)).toBe(before);
    expect(p.creditedWorkoutIds).toEqual([]);
  });
  it('refuses an eligible tower bonus rather than silently accepting a rounded grant',()=>{
    const p=player(100,2**53);
    expect(()=>beatTowerFloor(p,60000)).toThrow(error);
    expect(p.game.highestClearedFloor).toBe(0);
    expect(()=>addCompletedWorkout(p,60000,day,{sessionId:'tower-new',mode:'tower'})).toThrow(error);
    expect(p.workouts).toEqual([]);
    expect(p.creditedWorkoutIds).toEqual([]);
    expect(p.xp).toBe(2**53);
    expect(beatTowerFloor(p,120000)).toBe(p);
  });
  it('keeps already paid identity idempotent even at an anomalous later balance',()=>{
    const paid=addCompletedWorkout(player(),60000,day,{sessionId:'already-paid'});
    const p={...paid,coins:1e20};
    expect(addCompletedWorkout(p,60000,day,{sessionId:'already-paid'})).toBe(p);
  });
  it('preserves exactly representable legacy fractions and configured reward deltas',()=>{
    const p=player(0.5,0.5),login=claimLogin(p,day);
    expect(login.coins).toBe(10.5);
    expect(claimLogin(login,day)).toBe(login);
    const paid=addCompletedWorkout(login,60000,day,{sessionId:'exact-tower',mode:'tower'});
    expect(paid.xp).toBe(185.5);expect(paid.coins).toBe(75.5);
    const receipt=readWorkoutReceipt(paid.workouts[0]);
    expect(receipt?.grants.map(g=>[g.xpDelta,g.coinDelta])).toEqual([[120,35],[65,30]]);
    expect(paid.game.highestClearedFloor).toBe(1);
    const quest=claimDailyQuest(paid,day);
    expect(quest.xp).toBe(240.5);expect(quest.coins).toBe(95.5);
    expect(claimDailyQuest(quest,day)).toBe(quest);
    expect(parseProfile(JSON.parse(JSON.stringify(quest)))).toEqual(parseProfile(quest));
  });
  it.each(['training','tower'] as const)('retains the exact %s journal and wallet until the reward is representable',mode=>{
    const p=mode==='tower'?player(100,2**53):player(1e20);
    const {values,port}=storage(p),before=values.get(STORAGE_KEY),fallback=values.get(PROFILE_BACKUP_KEY);
    const result=completion(mode),key=RESULT_JOURNAL_PREFIX+encodeURIComponent(result.sessionId),serialized=JSON.stringify(result);
    const blocked=commitWorkoutResult(result,port);
    expect(blocked.status).toBe('unavailable');expect(blocked.state.status).toBe('ready');
    expect(values.get(STORAGE_KEY)).toBe(before);expect(values.get(PROFILE_BACKUP_KEY)).toBe(fallback);
    expect(values.get(key)).toBe(serialized);
    expect(readResultJournal(port).entries.map(row=>row.raw)).toEqual([serialized]);
    expect(reconcileWorkoutResults(port).status).toBe('unavailable');
    expect(values.get(key)).toBe(serialized);
    expect(values.get(STORAGE_KEY)).toBe(before);
    // Synthetic fixture correction only; no automatic rewrite or migration in production.
    const repaired=raw(player());
    values.set(STORAGE_KEY,repaired);values.set(PROFILE_BACKUP_KEY,repaired);
    const settled=reconcileWorkoutResults(port);
    expect(settled.status).toBe('saved');expect(settled.state.profile.creditedWorkoutIds).toEqual([result.sessionId]);
    expect(settled.state.profile.coins).toBe(mode==='tower'?165:135);
    expect(settled.state.profile.xp).toBe(mode==='tower'?185:120);
    expect(settled.state.profile.game.highestClearedFloor).toBe(mode==='tower'?1:0);
    expect(values.has(key)).toBe(false);
    const exact=values.get(STORAGE_KEY);
    expect(commitWorkoutResult(result,port).status).toBe('saved');
    expect(values.get(STORAGE_KEY)).toBe(exact);expect(values.has(key)).toBe(false);
  });
});

it('retains the original legacy arithmetic and receipt through repeated fractional rewards',()=>{
  let p=player(0.1+0.2,12.37);
  for(let i=0;i<100;i++){
    const expectedCoins=p.coins+35,expectedXp=p.xp+120;
    const next=addCompletedWorkout(p,60000,day,{sessionId:'legacy-fraction-'+i});
    expect(next.coins).toBe(expectedCoins);
    expect(next.xp).toBe(expectedXp);
    const reloaded=parseProfile(JSON.parse(JSON.stringify(next)));
    const evidence=readWorkoutReceipt(reloaded.workouts[0]);
    expect(evidence?.grants[0].coinDelta).toBe(next.coins-p.coins);
    expect(evidence?.grants[0].xpDelta).toBe(next.xp-p.xp);
    expect(addCompletedWorkout(reloaded,60000,day,{sessionId:'legacy-fraction-'+i})).toBe(reloaded);
    p=reloaded;
  }
  const login=claimLogin(player(0.1),day);
  expect(login.coins).toBe(0.1+10);
  expect(hasClaimedDailyReward(login.game,'login',day)).toBe(true);
});
