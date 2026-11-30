import {describe,expect,it,vi} from 'vitest';
import {freshGame} from './game';
import {addCompletedWorkout,STORAGE_KEY,PROFILE_BACKUP_KEY,type Profile} from './progression';
import {resultJournalEntry, type CompletedWorkoutResult} from './workoutJournal';
import {TRANSACTION_EVIDENCE_PREFIX, TRANSACTION_PREPARED_PREFIX, TRANSACTION_PARKED_PREFIX, normalizeRawSnapshot} from './profileTransactionSnapshot';
import {exportCandidateCopy,inspectCandidateCopy,isIssuedCandidateCopy} from './profileTransactionCopy';
import {createPartitionedProfileStore} from './profilePartitionStore';
import type {ExperimentalProfileStore,TransactionSnapshot} from './profileTransactionStore';

const revision='11111111-1111-4111-8111-111111111111:3';
const prior:Profile={profileId:'synthetic-fighter',creditedWorkoutIds:[],xp:0,coins:100,workouts:[],game:{...freshGame(),created:true}};
const completed:CompletedWorkoutResult={schemaVersion:1,profileId:'synthetic-fighter',sessionId:'paid-1',
  mode:'training',floor:null,durationMs:65000,finishedAt:'2026-11-30T12:00:00.000Z',repetitions:20};
const paid=addCompletedWorkout(prior,completed.durationMs,new Date(completed.finishedAt),{sessionId:completed.sessionId,mode:'training'});
const original=resultJournalEntry(completed)!;
const ev={key:TRANSACTION_EVIDENCE_PREFIX+original.key,raw:JSON.stringify({schemaVersion:1,key:original.key,raw:original.raw,
  baseProfileRaw:JSON.stringify(prior),state:'settled'})};
const snapshot:TransactionSnapshot={revision,entries:normalizeRawSnapshot([
  {key:STORAGE_KEY,raw:JSON.stringify(paid)},{key:PROFILE_BACKUP_KEY,raw:JSON.stringify(prior)},ev])!};
function fixture(value:TransactionSnapshot=snapshot){
  const read=vi.fn(async()=>({status:'ready' as const,snapshot:value}));
  return {read,store:{read} as unknown as ExperimentalProfileStore};
}
async function exported(value:TransactionSnapshot=snapshot){
  const result=await exportCandidateCopy(fixture(value).store,revision,undefined,new Date('2026-11-30T12:30:00.000Z'));
  if(result.status!=='ready')throw Error('Export failed: '+result.reason);
  return result;
}
async function rehash(data:Record<string,unknown>){
  const {sha256:_old,...payload}=data;
  const bytes=new TextEncoder().encode(JSON.stringify(payload));
  const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
  return JSON.stringify({...payload,sha256:Array.from(digest,b=>b.toString(16).padStart(2,'0')).join('')});
}
describe('isolated candidate copy format',()=>{
  it('exports a point-in-time exact copy and issues a frozen plan only after inspection',async()=>{
    const file=await exported();
    expect(file.byteLength).toBe(new Blob([file.json]).size);
    expect(file.sha256).toMatch(/^[a-f0-9]{64}$/);
    const parsed=await inspectCandidateCopy(file.json);
    expect(parsed.status).toBe('planned');
    if(parsed.status!=='planned')throw Error('not planned');
    expect(parsed.plan.entries).toEqual(snapshot.entries);
    expect(parsed.plan.sourceRevision).toBe(revision);
    expect(isIssuedCandidateCopy(parsed.plan)).toBe(true);
    expect(isIssuedCandidateCopy({...parsed.plan})).toBe(false);
    expect(Object.isFrozen(parsed.plan)).toBe(true);
    expect(Object.isFrozen(parsed.plan.entries[0])).toBe(true);
    const open=vi.fn(()=>{throw Error('unexpected DB access')});
    const store=createPartitionedProfileStore({open} as unknown as IDBFactory,'copy-test');
    expect(await store.initializeCopy(parsed.plan,'cancel')).toEqual({status:'cancelled'});
    expect(await store.initializeCopy({...parsed.plan},'copy')).toEqual({status:'invalid-plan'});
    expect(open).not.toHaveBeenCalled();
  });
  it('rejects stale observation, cancelled read, corrupt digest, noncanonical and ambiguous JSON',async()=>{
    const file=await exported();
    expect(await exportCandidateCopy(fixture().store,revision+':bad')).toEqual({status:'blocked',reason:'conflict'});
    const aborted=new AbortController();aborted.abort();
    const f=fixture();
    expect(await exportCandidateCopy(f.store,revision,aborted.signal)).toEqual({status:'blocked',reason:'cancelled'});
    expect(f.read).not.toHaveBeenCalled();
    expect(await inspectCandidateCopy(file.json,aborted.signal)).toEqual({status:'blocked',reason:'cancelled'});
    const data=JSON.parse(file.json);data.sha256='0'.repeat(64);
    expect(await inspectCandidateCopy(JSON.stringify(data))).toEqual({status:'blocked',reason:'digest-mismatch'});
    expect(await inspectCandidateCopy(' '+file.json)).toEqual({status:'blocked',reason:'invalid-format'});
    expect(await inspectCandidateCopy(file.json.replace('"schemaVersion":1','"schemaVersion":1,"schemaVersion":1'))).toEqual({status:'blocked',reason:'invalid-format'});
  });
  it('blocks active, prepared, quarantined or unsupported sources instead of dropping rows',async()=>{
    const active={...ev,raw:ev.raw.replace('"settled"','"active"')};
    const preparation={key:TRANSACTION_PREPARED_PREFIX+'prepared-open',raw:JSON.stringify({schemaVersion:1,
      session:{schemaVersion:1,profileId:'synthetic-fighter',sessionId:'prepared-open',mode:'training',floor:null,exerciseId:'squat'},
      baseProfileRaw:JSON.stringify(paid),epoch:null})};
    for(const extra of [[active,{key:original.key,raw:original.raw}],[{...ev,raw:ev.raw.replace('"settled"','"quarantined"')}],
      [{key:STORAGE_KEY+':quarantine:0',raw:'opaque'}],[ev,preparation]]){
      const entries=normalizeRawSnapshot([{key:STORAGE_KEY,raw:JSON.stringify(paid)},...extra])!;
      expect((await exportCandidateCopy(fixture({revision,entries}).store,revision)).status).toBe('blocked');
    }
    const file=await exported(),data=JSON.parse(file.json);
    data.snapshot.entries=data.snapshot.entries.map((row:{key:string;raw:string})=>row.key===ev.key?
      {...row,raw:row.raw.replace('"settled"','"active"')}:row);
    expect((await inspectCandidateCopy(await rehash(data))).status).toBe('blocked');
  });

  it('includes exact parked originals without counting them as paid and rejects contradictory or corrupt tickets',async()=>{
    const preparation={key:TRANSACTION_PARKED_PREFIX+'parked-open',raw:JSON.stringify({schemaVersion:1,
      session:{schemaVersion:1,profileId:'synthetic-fighter',sessionId:'parked-open',mode:'training',floor:null,exerciseId:'squat'},
      baseProfileRaw:JSON.stringify(paid),epoch:null})};
    const entries=normalizeRawSnapshot([...snapshot.entries,preparation])!;
    const file=await exported({revision,entries});
    const inspected=await inspectCandidateCopy(file.json);
    expect(inspected.status).toBe('planned');
    if(inspected.status!=='planned')throw Error('not planned');
    expect(inspected.plan.entries).toEqual(entries);
    const contradictory={...preparation,key:TRANSACTION_PREPARED_PREFIX+'parked-open'};
    const corrupt={...preparation,raw:'{unreadable'};
    for(const rows of [[...entries,contradictory],[...snapshot.entries,corrupt]]){
      const source={revision,entries:normalizeRawSnapshot(rows)!};
      expect((await exportCandidateCopy(fixture(source).store,revision)).status).toBe('blocked');
    }
    const data=JSON.parse(file.json);
    data.snapshot.entries=normalizeRawSnapshot([...data.snapshot.entries,contradictory]);
    expect((await inspectCandidateCopy(await rehash(data))).status).toBe('blocked');
  });
  it('rejects a rehashed but semantically disputed settled receipt',async()=>{
    const file=await exported(),data=JSON.parse(file.json);
    data.snapshot.entries=data.snapshot.entries.map((row:{key:string;raw:string})=>{
      if(row.key!==ev.key)return row;
      const evidence=JSON.parse(row.raw);
      evidence.raw=resultJournalEntry({...completed,durationMs:66000})!.raw;
      return {...row,raw:JSON.stringify(evidence)};
    });
    expect(await inspectCandidateCopy(await rehash(data))).toEqual({status:'blocked',reason:'unsupported-history'});
  });
});
