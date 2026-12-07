import {describe,expect,it,vi} from 'vitest';
import {freshGame} from './game';
import {addCompletedWorkout,STORAGE_KEY,PROFILE_BACKUP_KEY,type Profile} from './progression';
import {resultJournalEntry,type CompletedWorkoutResult} from './workoutJournal';
import {CUTOVER_DATABASE,CUTOVER_KEY,retirementFor,type CutoverMetadata} from './profileCutoverMetadata';
import {TRANSACTION_EVIDENCE_PREFIX,TRANSACTION_PREPARED_PREFIX,normalizeRawSnapshot} from './profileTransactionSnapshot';
import {exportCutoverRecovery,inspectCutoverRecovery,type RecoveryBinding} from './profileCutoverRecovery';
import type {ExperimentalProfileStore,TransactionRead,TransactionSnapshot} from './profileTransactionStore';

const origin='http://127.0.0.1:5189',generation='11111111-1111-4111-8111-111111111111';
const meta:CutoverMetadata={schemaVersion:1,id:'22222222-2222-4222-8222-222222222222',origin,
  sourceSha256:'a'.repeat(64),coreSha256:'b'.repeat(64),phase:'active',stagedRevision:generation+':0'};
const binding:RecoveryBinding={origin,retirement:JSON.stringify(retirementFor(meta,meta.stagedRevision))};
const prior:Profile={profileId:'synthetic-fighter',creditedWorkoutIds:[],xp:0,coins:100,workouts:[],game:{...freshGame(),created:true}};
const completed:CompletedWorkoutResult={schemaVersion:1,profileId:'synthetic-fighter',sessionId:'paid-1',
  mode:'training',floor:null,durationMs:65000,finishedAt:'2026-11-30T12:00:00.000Z',repetitions:20};
const paid=addCompletedWorkout(prior,completed.durationMs,new Date(completed.finishedAt),{sessionId:completed.sessionId,mode:'training'});
const original=resultJournalEntry(completed)!;
const ev={key:TRANSACTION_EVIDENCE_PREFIX+original.key,raw:JSON.stringify({schemaVersion:1,key:original.key,raw:original.raw,
  baseProfileRaw:JSON.stringify(prior),state:'settled'})};
const snapshot:TransactionSnapshot={revision:generation+':3',entries:normalizeRawSnapshot([
  {key:STORAGE_KEY,raw:JSON.stringify(paid,null,2)},{key:PROFILE_BACKUP_KEY,raw:JSON.stringify(prior)},ev,
  {key:CUTOVER_KEY,raw:JSON.stringify(meta)}],'partitioned')!};
function fixture(value:TransactionSnapshot=snapshot){
  const read=vi.fn(async():Promise<TransactionRead>=>({status:'ready',snapshot:value}));
  return {read,store:{databaseName:CUTOVER_DATABASE,read} satisfies Pick<ExperimentalProfileStore,'databaseName'|'read'>};
}
const now=new Date('2026-12-01T10:00:00.000Z');
async function exported(value:TransactionSnapshot=snapshot){
  const result=await exportCutoverRecovery(fixture(value).store,value.revision,binding,undefined,now);
  if(result.status!=='ready')throw Error('Export failed: '+result.reason);
  return result;
}
async function rehash(data:Record<string,unknown>){
  const {sha256:_old,...payload}=data;
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(payload)));
  return JSON.stringify({...payload,sha256:Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('')});
}
describe('V3 portable recovery checkpoint',()=>{
  it('exports twice-read exact rows, including the retirement lineage, paid history and backup',async()=>{
    const f=fixture(),file=await exportCutoverRecovery(f.store,snapshot.revision,binding,undefined,now);
    expect(f.read).toHaveBeenCalledTimes(2);
    if(file.status!=='ready')throw Error(file.reason);
    expect(file.byteLength).toBe(new Blob([file.json]).size);
    const inspected=await inspectCutoverRecovery(file.json,binding);
    if(inspected.status!=='inspected')throw Error(inspected.reason);
    expect(inspected.snapshot).toEqual(snapshot);
    expect(inspected.summary).toEqual(file.summary);
    expect(inspected.summary).toMatchObject({revision:snapshot.revision,coins:135,xp:120,workouts:1,rows:4,freshness:'unknown'});
    expect(Object.isFrozen(inspected.snapshot.entries[0])).toBe(true);
    expect(Object.keys(inspected).sort()).toEqual(['snapshot','status','summary']); // no write permit
  });
  it('blocks stale or inconsistent observations, cancellation and another namespace',async()=>{
    const f=fixture();
    expect(await exportCutoverRecovery(f.store,generation+':2',binding)).toEqual({status:'blocked',reason:'conflict'});
    expect(await exportCutoverRecovery({...f.store,databaseName:'another'},snapshot.revision,binding)).toEqual({status:'blocked',reason:'binding'});
    f.read.mockReset().mockResolvedValueOnce({status:'ready',snapshot}).mockResolvedValueOnce({status:'uninitialized'});
    expect(await exportCutoverRecovery(f.store,snapshot.revision,binding)).toEqual({status:'blocked',reason:'conflict'});
    const changed={...snapshot,entries:normalizeRawSnapshot(snapshot.entries.map(r=>r.key===STORAGE_KEY?{...r,raw:JSON.stringify({...paid,coins:136})}:r),'partitioned')!};
    f.read.mockReset().mockResolvedValueOnce({status:'ready',snapshot}).mockResolvedValueOnce({status:'ready',snapshot:changed});
    expect(await exportCutoverRecovery(f.store,snapshot.revision,binding)).toEqual({status:'blocked',reason:'conflict'});
    const a=new AbortController();a.abort();
    expect(await exportCutoverRecovery(f.store,snapshot.revision,binding,a.signal)).toEqual({status:'blocked',reason:'cancelled'});
    const file=await exported();
    expect(await inspectCutoverRecovery(file.json,binding,a.signal)).toEqual({status:'blocked',reason:'cancelled'});
  });
  it('rejects damaged checksums, duplicate keys and another retirement binding',async()=>{
    const file=await exported(),value=JSON.parse(file.json);
    expect(await inspectCutoverRecovery(file.json,{...binding,origin:'http://127.0.0.1:5190'})).toEqual({status:'blocked',reason:'binding'});
    expect(await inspectCutoverRecovery(file.json,{...binding,retirement:binding.retirement.replace(/a{64}/,'c'.repeat(64))})).toEqual({status:'blocked',reason:'binding'});
    expect(await inspectCutoverRecovery(JSON.stringify({...value,sha256:'0'.repeat(64)}),binding)).toEqual({status:'blocked',reason:'digest-mismatch'});
    for(const text of [' '+file.json,file.json.replace('"schemaVersion":1','"schemaVersion":1,"schemaVersion":1'),
      await rehash({...value,snapshot:{...snapshot,entries:[...snapshot.entries,snapshot.entries[0]]}}),
      await rehash({...value,snapshot:{...snapshot,revision:generation+':0'}}),
      await rehash({...value,purpose:'restore'})]){
      expect((await inspectCutoverRecovery(text,binding)).status).toBe('blocked');
    }
  });
  it('rejects semantic tampering even with a recomputed checksum and preserves unknown freshness',async()=>{
    const file=await exported(),value=JSON.parse(file.json);
    const corrupt={...snapshot,entries:normalizeRawSnapshot(snapshot.entries.map(r=>r.key===ev.key?
      {...r,raw:r.raw.replace('"settled"','"active"')}:r),'partitioned')!};
    expect((await inspectCutoverRecovery(await rehash({...value,snapshot:corrupt}),binding)).status).toBe('blocked');
    const wrongMeta={...snapshot,entries:normalizeRawSnapshot(snapshot.entries.map(r=>r.key===CUTOVER_KEY?
      {...r,raw:JSON.stringify({...meta,coreSha256:'c'.repeat(64)})}:r),'partitioned')!};
    expect((await inspectCutoverRecovery(await rehash({...value,snapshot:wrongMeta}),binding)).status).toBe('blocked');
    const open={...snapshot,entries:normalizeRawSnapshot([...snapshot.entries,{key:TRANSACTION_PREPARED_PREFIX+'open',raw:'{}'}],'partitioned')!};
    expect((await exportCutoverRecovery(fixture(open).store,open.revision,binding)).status).toBe('blocked');
    const older=await inspectCutoverRecovery(file.json,binding);
    expect(older.status==='inspected'&&older.summary.freshness).toBe('unknown');
  });
});

describe('recovery export request stability',()=>{
  const alternateMeta={...meta,id:'33333333-3333-4333-8333-333333333333'};
  const alternateRetirement=JSON.stringify(retirementFor(alternateMeta,alternateMeta.stagedRevision));
  const alternateSnapshot={...snapshot,entries:normalizeRawSnapshot(snapshot.entries.map(r=>r.key===CUTOVER_KEY?
    {...r,raw:JSON.stringify(alternateMeta)}:r),'partitioned')!};
  it('refuses a different retirement lineage substituted during the first read',async()=>{
    const mutable={...binding},f=fixture(alternateSnapshot);
    f.read.mockImplementationOnce(async()=>{
      mutable.retirement=alternateRetirement;
      return {status:'ready',snapshot:alternateSnapshot};
    });
    expect(await exportCutoverRecovery(f.store,snapshot.revision,mutable,undefined,now))
      .toEqual({status:'blocked',reason:'binding'});
    expect(mutable.retirement).toBe(alternateRetirement);
    expect(f.read).toHaveBeenCalledOnce();
  });
  it('keeps the original validated lineage when the caller later mutates its binding',async()=>{
    const mutable={...binding},f=fixture();
    f.read.mockImplementationOnce(async()=>{
      mutable.retirement=alternateRetirement;
      return {status:'ready',snapshot};
    });
    const result=await exportCutoverRecovery(f.store,snapshot.revision,mutable,undefined,now);
    expect(result.status).toBe('ready');
    if(result.status!=='ready')throw Error(result.reason);
    const inspected=await inspectCutoverRecovery(result.json,binding);
    expect(inspected.status).toBe('inspected');
    expect(JSON.parse(result.json).retirement).toBe(binding.retirement);
    expect((await inspectCutoverRecovery(result.json,mutable)).status).toBe('blocked');
    expect(f.read).toHaveBeenCalledTimes(2);
  });
  it('captures the export timestamp before awaiting the storage observation',async()=>{
    const requested=new Date(now.getTime()),f=fixture();
    f.read.mockImplementationOnce(async()=>{
      requested.setUTCDate(requested.getUTCDate()+1);
      return {status:'ready',snapshot};
    });
    const result=await exportCutoverRecovery(f.store,snapshot.revision,binding,undefined,requested);
    expect(result.status).toBe('ready');
    if(result.status!=='ready')throw Error(result.reason);
    expect(result.summary.exportedAt).toBe(now.toISOString());
    expect(JSON.parse(result.json).exportedAt).toBe(now.toISOString());
    expect(requested.toISOString()).not.toBe(now.toISOString());
    expect(f.read).toHaveBeenCalledTimes(2);
  });
});
