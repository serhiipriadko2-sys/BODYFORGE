import { describe, expect, it, vi } from 'vitest';
import { freshGame } from './game';
import { addCompletedWorkout, STORAGE_KEY, PROFILE_BACKUP_KEY, PROFILE_REPLACEMENT_MARKER_KEY, type Profile } from './progression';
import { PROFILE_EPOCH_KEY } from './profileEpoch';
import { resultJournalEntry, resultQuarantineKey, RESULT_JOURNAL_PREFIX, type CompletedWorkoutResult } from './workoutJournal';
import { captureLegacyTransactionSource, matchesLegacyTransactionPlan, planLegacyProfileTransaction, type LegacyTransactionCapture } from './profileTransactionMigration';
import { createExperimentalProfileStore } from './profileTransactionStore';
import { TRANSACTION_EVIDENCE_PREFIX } from './profileTransactionSnapshot';
import type { DurableJournalEntry } from './durableJournal';

const finish='2026-11-25T10:00:00.000Z';
const epoch='11111111-1111-4111-8111-111111111111';
const player: Profile={profileId:'synthetic-fighter',creditedWorkoutIds:[],xp:0,coins:100,workouts:[],game:{...freshGame(),created:true}};
function completed(id:string, profileId='synthetic-fighter'): CompletedWorkoutResult {
  return {schemaVersion:1,profileId,sessionId:id,mode:'training',floor:null,durationMs:65000,finishedAt:finish,repetitions:20};
}
const paid=addCompletedWorkout(player,65000,new Date(finish),{sessionId:'paid'});
const primary=JSON.stringify(paid,null,2), backup=JSON.stringify(player);
function row(id:string,state:DurableJournalEntry['state'],profileId?:string): DurableJournalEntry {
  const entry=resultJournalEntry(completed(id,profileId))!;
  return {key:entry.key,raw:entry.raw,baseProfileRaw:backup,state};
}
const paidRow=row('paid','settled');
const activeRow=row('pending','active');
const foreignRow=row('foreign','settled','different-fighter');
const badRow:DurableJournalEntry={key:RESULT_JOURNAL_PREFIX+'bad',raw:'{opaque\ud800',baseProfileRaw:null,state:'quarantined'};
const localOnly={key:RESULT_JOURNAL_PREFIX+'local-only',raw:'{damaged local'};
function capture():LegacyTransactionCapture {
  return {schemaVersion:1,local:[{key:STORAGE_KEY,raw:primary},{key:PROFILE_BACKUP_KEY,raw:backup},
    {key:PROFILE_EPOCH_KEY,raw:epoch},{key:paidRow.key,raw:paidRow.raw},localOnly,
    {key:STORAGE_KEY+':quarantine:0',raw:'{old profile'}],
    durable:[paidRow,activeRow,foreignRow,badRow],
    auxiliary:{avatarLook:'{opaque appearance',appearance:null,manualSteps:'{steps',dailyPlan:null}};
}
const planned=async (source:LegacyTransactionCapture)=>{
  const result=await planLegacyProfileTransaction(source,source);
  if(result.status!=='planned')throw Error('Expected plan: '+result.reason);
  return result.plan;
};

describe('BF-102 experimental migration preserves exact original evidence',()=>{
  it('captures only scoped supplied keys and never reads unrelated storage',()=>{
    const source=capture();
    const map=new Map(source.local.map(row=>[row.key,row.raw]));
    map.set('unrelated','secret synthetic value');
    map.set('bodyforge:appearance:v1','{appearance');
    const storage={get length(){return map.size},key:(i:number)=>[...map.keys()][i]??null,
      getItem:vi.fn((key:string)=>map.get(key)??null)};
    expect(captureLegacyTransactionSource(storage,{status:'unavailable',entries:[]})).toEqual({status:'unavailable'});
    expect(storage.getItem).not.toHaveBeenCalled();
    const result=captureLegacyTransactionSource(storage,{status:'ready',entries:source.durable});
    expect(result.status).toBe('captured');
    if(result.status==='captured'){
      expect(result.capture.local).toHaveLength(source.local.length);
      expect(result.capture.auxiliary.appearance).toBe('{appearance');
      expect(result.capture.durable).toHaveLength(4);
    }
    expect(storage.getItem).not.toHaveBeenCalledWith('unrelated');
  });
  it('blocks a changed raw string during capture',()=>{
    const map=new Map([[STORAGE_KEY,primary]]);
    let reads=0;
    const port={length:1,key:()=>STORAGE_KEY,getItem:(key:string)=>{
      if(key===STORAGE_KEY && ++reads>1)return 'changed';
      return map.get(key)??null;
    }};
    expect(captureLegacyTransactionSource(port,{status:'ready',entries:[]})).toEqual({status:'unavailable'});
  });
  it('copies wallet, fallback, epoch, pending, quarantined and settled evidence without mutating sources',async()=>{
    const source=capture(), before=JSON.stringify(source);
    const plan=await planned(source);
    expect(JSON.stringify(source)).toBe(before);
    const map=new Map(plan.entries.map(row=>[row.key,row.raw]));
    expect(map.get(STORAGE_KEY)).toBe(primary);
    expect(map.get(PROFILE_BACKUP_KEY)).toBe(backup);
    expect(map.get(PROFILE_EPOCH_KEY)).toBe(epoch);
    expect(map.get(STORAGE_KEY+':quarantine:0')).toBe('{old profile');
    expect(map.has(paidRow.key)).toBe(false); // redundant active copy, paid proof verified
    for(const entry of source.durable)expect(JSON.parse(map.get(TRANSACTION_EVIDENCE_PREFIX+entry.key)!)).toEqual({schemaVersion:1,...entry});
    expect(map.get(activeRow.key)).toBe(activeRow.raw);
    expect(map.get(localOnly.key)).toBe(localOnly.raw);
    expect(JSON.parse(map.get(TRANSACTION_EVIDENCE_PREFIX+localOnly.key)!)).toEqual({schemaVersion:1,...localOnly,baseProfileRaw:null,state:'active'});
    expect(map.get(resultQuarantineKey(badRow.key))).toBe(JSON.stringify({schemaVersion:1,sourceKey:badRow.key,raw:badRow.raw}));
    expect(map.has(badRow.key)).toBe(false);
    expect(plan.auxiliary).toEqual(source.auxiliary);
    expect(matchesLegacyTransactionPlan(plan,{...source,local:[...source.local].reverse(),durable:[...source.durable].reverse()})).toBe(true);
    expect(matchesLegacyTransactionPlan({...plan},source)).toBe(false);
    expect(matchesLegacyTransactionPlan(plan,{...source,auxiliary:{...source.auxiliary,appearance:'changed'}})).toBe(false);
  });
  it('does not open a database for a cancelled, forged or stale migration',async()=>{
    const source=capture(),plan=await planned(source);
    const open=vi.fn(()=>{throw Error('DB access forbidden')});
    const store=createExperimentalProfileStore({open} as unknown as IDBFactory,'unit-guard');
    expect(await store.initializeMigration(plan,source,'cancel')).toEqual({status:'cancelled'});
    expect(await store.initializeMigration({...plan},source,'copy')).toEqual({status:'stale-source'});
    expect(await store.initializeMigration(plan,{...source,durable:[]},'copy')).toEqual({status:'stale-source'});
    expect(await store.initialize(plan.entries)).toEqual({status:'unavailable',reason:'invalid-operation'});
    expect(open).not.toHaveBeenCalled();
  });
  it('blocks two different observations, including auxiliary or durable source changes',async()=>{
    const source=capture();
    for(const changed of [{...source,auxiliary:{...source.auxiliary,dailyPlan:'changed'}},{...source,durable:source.durable.slice(1)},
      {...source,local:source.local.filter(row=>row.key!==PROFILE_BACKUP_KEY)}]){
      expect(await planLegacyProfileTransaction(source,changed)).toEqual({status:'blocked',reason:'source-changed'});
    }
  });
  it('blocks mismatched duplicates, contradictory tombstones and unknown settlement proofs',async()=>{
    const source=capture();
    const cases:[LegacyTransactionCapture,string][]=[
      [{...source,local:[...source.local,{key:activeRow.key,raw:'different'}]},'journal-conflict'],
      [{...source,local:[...source.local,{key:resultQuarantineKey(activeRow.key),raw:'held'}]},'quarantine-conflict'],
      [{...source,local:[...source.local,{key:resultQuarantineKey(badRow.key),raw:'different'}]},'quarantine-conflict'],
      [{...source,durable:[...source.durable,row('unpaid','settled')]},'settled-proof-missing'],
      [{...source,durable:[...source.durable,{...row('opaque','settled'),raw:'{bad'}]},'settled-proof-missing'],
      [{...source,local:[...source.local,{key:PROFILE_REPLACEMENT_MARKER_KEY,raw:'unfinished'}]},'profile-recovery'],
      [{...source,durable:[...source.durable,paidRow]},'invalid-source'],
    ];
    for(const [fixture,reason] of cases)expect(await planLegacyProfileTransaction(fixture,fixture)).toEqual({status:'blocked',reason});
  });
  it('refuses a settled result whose ID exists but available original workout disagrees',async()=>{
    const source=capture();
    const altered=resultJournalEntry({...completed('paid'),durationMs:66000})!;
    const changed={...source,local:source.local.filter(x=>x.key!==paidRow.key),
      durable:[{...paidRow,raw:altered.raw},...source.durable.slice(1)]};
    expect(await planLegacyProfileTransaction(changed,changed)).toEqual({status:'blocked',reason:'settled-proof-missing'});
  });
});
