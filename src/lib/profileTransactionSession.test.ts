import { describe, expect, it, vi } from 'vitest';
import { freshGame } from './game';
import { loadProfileState, STORAGE_KEY, type Profile } from './progression';
import { PROFILE_EPOCH_KEY } from './profileEpoch';
import { resultJournalEntry, resultQuarantineKey, type CompletedWorkoutResult } from './workoutJournal';
import { createProfileDraft, TRANSACTION_PREPARED_PREFIX, TRANSACTION_PARKED_PREFIX, TRANSACTION_EVIDENCE_PREFIX, type RawProfileSnapshot } from './profileTransactionSnapshot';
import { prepareBoundWorkout, stageBoundWorkout, abandonBoundWorkout, parkBoundWorkout, readPreparationState, readBoundPreparations, type BoundWorkoutPreparation } from './profileTransactionSession';
import { saveTransactionalProfile, settleTransactionalWorkouts, quarantineTransactionalWorkouts } from './profileTransactionOperations';
import { planLegacyProfileTransaction, type LegacyTransactionCapture } from './profileTransactionMigration';
import { createExperimentalProfileStore, type ExperimentalProfileStore, type TransactionResult, type DraftDecision } from './profileTransactionStore';
import type { WorkoutJournalPort } from './workoutJournal';

const player:Profile={profileId:'synthetic-player',creditedWorkoutIds:[],xp:0,coins:100,workouts:[],game:{...freshGame(),created:true}};
const epoch='11111111-1111-4111-8111-111111111111';
function fixture(extra:RawProfileSnapshot=[]){
  let entries=createProfileDraft([{key:STORAGE_KEY,raw:JSON.stringify(player)},...extra]).snapshot(),seq=0;
  let conflicts=0;
  const revision=()=> 'fixture:'+seq;
  const store:ExperimentalProfileStore={
    databaseName:'test-only',
    async read(){return {status:'ready',snapshot:{revision:revision(),entries}}},
    async initialize(){throw Error('not used')},
    async initializeMigration(){throw Error('not used')},
    async transact<T>(expected:string,operation:(p:WorkoutJournalPort)=>DraftDecision<T>):Promise<TransactionResult<T>>{
      if(conflicts>0){conflicts--;seq++;return {status:'conflict',revision:revision()}}
      if(expected!==revision())return {status:'conflict',revision:revision()};
      const draft=createProfileDraft(entries), decision=operation(draft);
      if(!decision.commit)return {status:'rejected',revision:revision(),value:decision.value};
      const next=draft.snapshot(),changed=JSON.stringify(next)!==JSON.stringify(entries);
      entries=next;if(changed)seq++;
      return {status:'committed',revision:revision(),changed,value:decision.value};
    }
  };
  return {store,revision,entries:()=>entries,read:(key:string)=>createProfileDraft(entries).getItem(key),
    failCAS:(n:number)=>{conflicts=n}};
}
type Fixture=ReturnType<typeof fixture>;
async function prepare(f:Fixture,mode:'training'|'tower'|'ghost'='training',exerciseId:'squat'|'plank'='squat'){
  const r=await prepareBoundWorkout(f.store,f.revision(),mode,exerciseId);
  if(r.status!=='committed'||r.value.status!=='ready')throw Error('Prepare failed');
  return r.value.preparation;
}
function finish(p:BoundWorkoutPreparation):CompletedWorkoutResult{
  return {...p.session,durationMs:p.session.exerciseId==='plank'?31000:65000,finishedAt:'2026-11-30T12:00:00.000Z',
    repetitions:p.session.exerciseId==='plank'?0:20,...(p.session.exerciseId==='plank'?{holdSeconds:30 as const}:{})};
}
const evidence=(f:Fixture,r:CompletedWorkoutResult)=>JSON.parse(f.read(TRANSACTION_EVIDENCE_PREFIX+resultJournalEntry(r)!.key)!);
const preparations=(f:Fixture)=>readBoundPreparations(createProfileDraft(f.entries()));

describe('identity-bound candidate completion protocol',()=>{
  it('durably prepares exactly one ticket and does not pay until settlement',async()=>{
    const f=fixture(), before=f.read(STORAGE_KEY), p=await prepare(f);
    expect(p.baseProfileRaw).toBe(before);
    expect(preparations(f)).toEqual({status:'ready',entries:[p]});
    const result=finish(p);
    expect((await stageBoundWorkout(f.store,result,p)).status).toBe('committed');
    expect(f.read(STORAGE_KEY)).toBe(before);
    expect(preparations(f).entries).toEqual([]);
    expect(evidence(f,result)).toMatchObject({baseProfileRaw:before,state:'active'});
    expect((await settleTransactionalWorkouts(f.store,f.revision())).status).toBe('committed');
    expect(loadProfileState(createProfileDraft(f.entries())).profile).toMatchObject({xp:120,coins:135});
    expect(evidence(f,result).state).toBe('settled');
    const beforeReplay=f.entries();
    expect(await stageBoundWorkout(f.store,result,p)).toMatchObject({status:'committed',changed:false,value:{status:'already-settled'}});
    expect(f.entries()).toEqual(beforeReplay);
  });
  it('rejects forged tickets, wrong mode/floor/exercise, altered baseline and arbitrary session IDs',async()=>{
    const f=fixture(),p=await prepare(f,'tower'),result=finish(p),before=f.entries();
    for(const wrong of [{...result,mode:'training' as const,floor:null},{...result,floor:2},
      {...result,sessionId:'invented'}, {...result,exerciseId:'plank' as const,repetitions:0 as const,holdSeconds:30 as const}]){
      expect((await stageBoundWorkout(f.store,wrong,p)).status).not.toBe('committed');
      expect(f.entries()).toEqual(before);
    }
    const forged={...p,session:{...p.session,sessionId:'invented'}};
    expect((await stageBoundWorkout(f.store,finish(forged),forged)).status).toBe('rejected');
    expect((await stageBoundWorkout(f.store,result,{...p,baseProfileRaw:JSON.stringify({...player,coins:900})})).status).toBe('rejected');
    expect(f.entries()).toEqual(before);
  });
  it('retains the original preparation baseline even after another ordinary wallet write',async()=>{
    const f=fixture(),p=await prepare(f),result=finish(p);
    expect((await saveTransactionalProfile(f.store,f.revision(),{...player,coins:110})).status).toBe('committed');
    expect(f.read(STORAGE_KEY)).not.toBe(p.baseProfileRaw);
    expect((await stageBoundWorkout(f.store,result,p)).status).toBe('committed');
    expect(evidence(f,result).baseProfileRaw).toBe(p.baseProfileRaw);
    expect((await settleTransactionalWorkouts(f.store,f.revision())).status).toBe('committed');
    expect(loadProfileState(createProfileDraft(f.entries())).profile).toMatchObject({xp:120,coins:145});
  });
  it('preserves a late pre-epoch completion without paying it in the new epoch',async()=>{
    const f=fixture(),p=await prepare(f),r=finish(p);
    await f.store.transact(f.revision(),port=>{port.setItem(PROFILE_EPOCH_KEY,epoch);return {commit:true,value:null}});
    expect((await stageBoundWorkout(f.store,r,p)).status).toBe('committed');
    const settled=await settleTransactionalWorkouts(f.store,f.revision());
    expect(settled).toMatchObject({status:'rejected',value:{status:'mismatch'}});
    expect(evidence(f,r).state).toBe('active');
    expect(loadProfileState(createProfileDraft(f.entries())).profile.xp).toBe(0);
    const original=resultJournalEntry(r)!;
    expect((await quarantineTransactionalWorkouts(f.store,f.revision(),[original])).status).toBe('committed');
    expect(await stageBoundWorkout(f.store,r,p)).toMatchObject({status:'committed',changed:false,value:{status:'already-quarantined'}});
  });
  it('uses a bounded CAS retry only for append; three conflicts keep the ticket and completion unacknowledged',async()=>{
    const f=fixture(),p=await prepare(f),r=finish(p);
    f.failCAS(3);
    expect((await stageBoundWorkout(f.store,r,p)).status).toBe('conflict');
    expect(preparations(f).entries).toEqual([p]);
    expect(f.read(resultJournalEntry(r)!.key)).toBeNull();
    f.failCAS(2);
    expect((await stageBoundWorkout(f.store,r,p)).status).toBe('committed');
    expect(preparations(f).entries).toEqual([]);
  });
  it('allows explicit abandonment only before staging, never erases a winning completion',async()=>{
    const f=fixture(),p=await prepare(f),r=finish(p);
    expect((await abandonBoundWorkout(f.store,p)).status).toBe('committed');
    expect((await stageBoundWorkout(f.store,r,p)).status).toBe('rejected');
    const next=await prepare(f),completed=finish(next);
    await stageBoundWorkout(f.store,completed,next);
    const before=f.entries();
    expect((await abandonBoundWorkout(f.store,next)).status).toBe('rejected');
    expect(f.entries()).toEqual(before);
  });
  it('rejects same ID with altered result after an acknowledged stage',async()=>{
    const f=fixture(),p=await prepare(f,'training','plank'),r=finish(p);
    expect((await stageBoundWorkout(f.store,r,p)).status).toBe('committed');
    const before=f.entries();
    expect((await stageBoundWorkout(f.store,{...r,durationMs:32000},p)).status).toBe('rejected');
    expect(f.entries()).toEqual(before);
    await settleTransactionalWorkouts(f.store,f.revision());
    expect(loadProfileState(createProfileDraft(f.entries())).profile).toMatchObject({xp:120,coins:135,totals:{holdSeconds:30}});
  });
  it('limits unresolved preparations without deleting their evidence',async()=>{
    const f=fixture();
    for(let i=0;i<32;i++)await prepare(f);
    const before=f.entries();
    expect((await prepareBoundWorkout(f.store,f.revision(),'training')).status).toBe('rejected');
    expect(f.entries()).toEqual(before);
    const first=preparations(f).entries[0];
    await abandonBoundWorkout(f.store,first);
    expect((await prepareBoundWorkout(f.store,f.revision(),'training')).status).toBe('committed');
    expect(preparations(f).entries).toHaveLength(32);
  });

  it('parks one exact ticket without changing wallet or losing a late completion',async()=>{
    const f=fixture(),p=await prepare(f,'tower'),result=finish(p);
    const key=TRANSACTION_PREPARED_PREFIX+encodeURIComponent(p.session.sessionId);
    const reserve=TRANSACTION_PARKED_PREFIX+encodeURIComponent(p.session.sessionId);
    const raw=f.read(key),wallet=f.read(STORAGE_KEY),beforeRevision=f.revision();
    expect(await parkBoundWorkout(f.store,beforeRevision,p)).toMatchObject({status:'committed',changed:true,value:{status:'parked'}});
    expect(f.read(key)).toBeNull();
    expect(f.read(reserve)).toBe(raw);
    expect(f.read(STORAGE_KEY)).toBe(wallet);
    expect(readPreparationState(createProfileDraft(f.entries()))).toEqual({status:'ready',open:[],parked:[p]});
    const parked=f.entries();
    expect(await parkBoundWorkout(f.store,beforeRevision,p)).toMatchObject({status:'conflict'});
    expect(await parkBoundWorkout(f.store,f.revision(),p)).toMatchObject({status:'committed',changed:false,value:{status:'parked'}});
    expect(await abandonBoundWorkout(f.store,p)).toMatchObject({status:'committed',changed:false,value:{status:'parked'}});
    expect(f.entries()).toEqual(parked);
    expect(await stageBoundWorkout(f.store,result,p)).toMatchObject({status:'committed',value:{status:'staged'}});
    expect(f.read(reserve)).toBeNull();
    expect(evidence(f,result)).toMatchObject({state:'active',baseProfileRaw:p.baseProfileRaw});
    expect(f.read(STORAGE_KEY)).toBe(wallet);
    expect((await settleTransactionalWorkouts(f.store,f.revision())).status).toBe('committed');
    expect(loadProfileState(createProfileDraft(f.entries())).profile).toMatchObject({xp:185,coins:165});
    const settled=f.entries();
    expect(await stageBoundWorkout(f.store,result,p)).toMatchObject({status:'committed',changed:false,value:{status:'already-settled'}});
    expect(await parkBoundWorkout(f.store,f.revision(),p)).toMatchObject({status:'rejected'});
    expect(f.entries()).toEqual(settled);
  });
  it('rejects forged or stale parking, and never parks a staged session',async()=>{
    const f=fixture(),p=await prepare(f),r=finish(p),revision=f.revision(),before=f.entries();
    expect(await parkBoundWorkout(f.store,revision,{...p,baseProfileRaw:JSON.stringify({...player,coins:900})})).toMatchObject({status:'rejected'});
    expect(f.entries()).toEqual(before);
    await stageBoundWorkout(f.store,r,p);
    const staged=f.entries();
    expect(await parkBoundWorkout(f.store,revision,p)).toMatchObject({status:'conflict'});
    expect(await parkBoundWorkout(f.store,f.revision(),p)).toMatchObject({status:'rejected'});
    expect(f.entries()).toEqual(staged);
  });
  it('rejects duplicate open and parked records and contradictory result or quarantine rows',async()=>{
    const f=fixture(),p=await prepare(f),r=finish(p);
    const key=TRANSACTION_PREPARED_PREFIX+encodeURIComponent(p.session.sessionId);
    const reserve=TRANSACTION_PARKED_PREFIX+encodeURIComponent(p.session.sessionId);
    const raw=f.read(key)!;
    const duplicate=createProfileDraft(f.entries());
    duplicate.setItem(reserve,raw);
    expect(readPreparationState(duplicate).status).toBe('invalid');
    await f.store.transact(f.revision(),port=>{port.setItem(reserve,raw);return {commit:true,value:null}});
    const before=f.entries();
    expect(await stageBoundWorkout(f.store,r,p)).toMatchObject({status:'rejected'});
    expect(await parkBoundWorkout(f.store,f.revision(),p)).toMatchObject({status:'rejected'});
    expect(f.entries()).toEqual(before);
    const collision=createProfileDraft(before);
    collision.removeItem(key);
    const original=resultJournalEntry(r)!;
    collision.setItem(original.key,original.raw);
    expect(readPreparationState(collision).status).toBe('invalid');
    collision.removeItem(original.key);
    collision.setItem(resultQuarantineKey(original.key),'opaque prior quarantine');
    expect(readPreparationState(collision).status).toBe('invalid');
  });
  it('frees capacity through explicit parking without deleting originals or paying them',async()=>{
    const f=fixture();
    for(let i=0;i<32;i++)await prepare(f);
    const before=f.entries(),first=preparations(f).entries[0];
    expect(await prepareBoundWorkout(f.store,f.revision(),'training')).toMatchObject({status:'rejected',value:{status:'preparation-limit'}});
    expect(f.entries()).toEqual(before);
    const key=TRANSACTION_PREPARED_PREFIX+encodeURIComponent(first.session.sessionId);
    const reserve=TRANSACTION_PARKED_PREFIX+encodeURIComponent(first.session.sessionId);
    expect((await parkBoundWorkout(f.store,f.revision(),first)).status).toBe('committed');
    expect(f.read(reserve)).toBe(before.find(row=>row.key===key)?.raw);
    expect((await prepareBoundWorkout(f.store,f.revision(),'training')).status).toBe('committed');
    const view=readPreparationState(createProfileDraft(f.entries()));
    expect(view.open).toHaveLength(32);
    expect(view.parked).toEqual([first]);
    expect(loadProfileState(createProfileDraft(f.entries())).profile).toMatchObject({xp:0,coins:100,workouts:[]});
  });
  it('retains a parked completion across an epoch change without paying in the new epoch',async()=>{
    const f=fixture(),p=await prepare(f),r=finish(p);
    expect((await parkBoundWorkout(f.store,f.revision(),p)).status).toBe('committed');
    await f.store.transact(f.revision(),port=>{port.setItem(PROFILE_EPOCH_KEY,epoch);return {commit:true,value:null}});
    expect((await stageBoundWorkout(f.store,r,p)).status).toBe('committed');
    expect(await settleTransactionalWorkouts(f.store,f.revision())).toMatchObject({status:'rejected',value:{status:'mismatch'}});
    expect(evidence(f,r).state).toBe('active');
    expect(loadProfileState(createProfileDraft(f.entries())).profile.xp).toBe(0);
  });
  it('rejects raw injected prepared keys at bootstrap and in legacy copy plans',async()=>{
    const open=vi.fn(()=>{throw Error('unexpected DB access')});
    const store=createExperimentalProfileStore({open} as unknown as IDBFactory,'ticket-seed-test');
    const local=[{key:TRANSACTION_PREPARED_PREFIX+'forged',raw:'{}'}];
    expect(await store.initialize(local)).toEqual({status:'unavailable',reason:'invalid-operation'});
    expect(await store.initialize([{key:TRANSACTION_PARKED_PREFIX+'forged',raw:'{}'}])).toEqual({status:'unavailable',reason:'invalid-operation'});
    expect(open).not.toHaveBeenCalled();
    const capture:LegacyTransactionCapture={schemaVersion:1,local,durable:[],
      auxiliary:{avatarLook:null,appearance:null,manualSteps:null,dailyPlan:null}};
    expect(await planLegacyProfileTransaction(capture,capture)).toEqual({status:'blocked',reason:'invalid-source'});
    const parkedCapture={...capture,local:[{key:TRANSACTION_PARKED_PREFIX+'forged',raw:'{}'}]};
    expect(await planLegacyProfileTransaction(parkedCapture,parkedCapture)).toEqual({status:'blocked',reason:'invalid-source'});
  });
});
