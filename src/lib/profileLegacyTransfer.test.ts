import {describe,expect,it,vi} from 'vitest';
import {freshGame} from './game';
import {addCompletedWorkout,STORAGE_KEY,PROFILE_BACKUP_KEY,type Profile} from './progression';
import {PROFILE_EPOCH_KEY} from './profileEpoch';
import {resultJournalEntry,type CompletedWorkoutResult} from './workoutJournal';
import {exportLegacyTransfer,inspectLegacyTransfer,restoreLegacyTransfer,MAX_LEGACY_TRANSFER_BYTES} from './profileLegacyTransfer';
import {readLegacyAuxiliaryEvidence,type LegacyTransactionCapture} from './profileTransactionMigration';
import {TRANSACTION_LEGACY_AUX_KEY,TRANSACTION_EVIDENCE_PREFIX,normalizeRawSnapshot} from './profileTransactionSnapshot';
import {projectTransactionalView,readTransactionalActivity} from './profileTransactionView';
import {exportCandidateCopy,inspectCandidateCopy} from './profileTransactionCopy';
import type {ExperimentalProfileStore,TransactionSnapshot} from './profileTransactionStore';

const finish='2026-11-25T10:00:00.000Z';
const epoch='11111111-1111-4111-8111-111111111111';
const revision='22222222-2222-4222-8222-222222222222:0';
const player:Profile={profileId:'synthetic-fighter',creditedWorkoutIds:[],xp:0,coins:100,workouts:[],game:{...freshGame(),created:true}};
const completed:CompletedWorkoutResult={schemaVersion:1,profileId:'synthetic-fighter',sessionId:'paid-1',mode:'training',
  floor:null,durationMs:65000,finishedAt:finish,repetitions:20};
const paid=addCompletedWorkout(player,65000,new Date(finish),{sessionId:completed.sessionId,mode:'training'});
const original=resultJournalEntry(completed)!;
function source():LegacyTransactionCapture{
  return {schemaVersion:1,local:[{key:STORAGE_KEY,raw:JSON.stringify(paid,null,2)},{key:PROFILE_BACKUP_KEY,raw:JSON.stringify(player)},
    {key:PROFILE_EPOCH_KEY,raw:epoch}],durable:[{key:original.key,raw:original.raw,baseProfileRaw:JSON.stringify(player),state:'settled'}],
    auxiliary:{avatarLook:' {opaque\ud800 ',appearance:'{"opaque":true}',manualSteps:'{unknown steps}',dailyPlan:null}};
}
async function fileFor(capture:LegacyTransactionCapture=source()){
  const out=await exportLegacyTransfer(capture,capture,undefined,new Date(finish));
  if(out.status!=='ready')throw Error('Export failed: '+out.reason);
  return out;
}
async function planned(capture:LegacyTransactionCapture=source()){
  const result=await inspectLegacyTransfer((await fileFor(capture)).json);
  if(result.status!=='planned')throw Error('Plan failed: '+result.reason);
  return result.plan;
}
function target(){
  let observed:TransactionSnapshot|null=null;
  const initializeMigration=vi.fn<ExperimentalProfileStore['initializeMigration']>(async(plan)=>{
    if(observed)return {status:'conflict',revision};
    observed={revision,entries:plan.entries};
    return {status:'committed',revision,changed:true,value:null};
  });
  const read=vi.fn<ExperimentalProfileStore['read']>(async()=>observed?{status:'ready',snapshot:observed}:{status:'uninitialized'});
  const store={databaseName:'bodyforge:experimental-profile:v3:unit-test',initializeMigration,read} as unknown as ExperimentalProfileStore;
  return {store,initializeMigration,read,observed:()=>observed};
}
describe('portable legacy transfer',()=>{
  it('exports exact observations, preserves generation and inert auxiliary originals, verifies restore and subsequent candidate copy',async()=>{
    const s=source(),before=JSON.stringify(s),file=await fileFor(s);
    expect(file.byteLength).toBe(new Blob([file.json]).size);
    expect(file.sha256).toMatch(/^[a-f0-9]{64}$/);
    const plan=await planned(s);
    expect(JSON.stringify(s)).toBe(before);
    expect(plan.sourceDigest).toBe(file.sha256);
    expect(Object.isFrozen(plan.source.auxiliary)).toBe(true);
    expect(Object.isFrozen(plan.migration.entries[0])).toBe(true);
    const entries=plan.migration.entries;
    for(const row of s.local)expect(entries.find(x=>x.key===row.key)).toEqual(row);
    expect(JSON.parse(entries.find(x=>x.key===TRANSACTION_EVIDENCE_PREFIX+original.key)!.raw)).toEqual({schemaVersion:1,...s.durable[0]});
    const metadata=entries.find(x=>x.key===TRANSACTION_LEGACY_AUX_KEY)!;
    expect(readLegacyAuxiliaryEvidence(metadata.raw)).toEqual({schemaVersion:1,sourceDigest:file.sha256,auxiliary:s.auxiliary});
    const f=target();
    expect(await restoreLegacyTransfer(f.store,plan,'copy')).toEqual({status:'verified',revision,rows:entries.length});
    expect(f.observed()?.entries).toEqual(entries);
    expect(projectTransactionalView(f.observed()!).state.profile).toMatchObject({xp:120,coins:135});
    expect(await restoreLegacyTransfer(f.store,plan,'copy')).toEqual({status:'conflict'});
    const candidate=await exportCandidateCopy(f.store,revision);
    expect(candidate.status).toBe('ready');
    if(candidate.status!=='ready')throw Error('copy failed');
    const inspected=await inspectCandidateCopy(candidate.json);
    expect(inspected.status).toBe('planned');
    if(inspected.status==='planned')expect(inspected.plan.entries).toEqual(entries);
  });
  it('binds a fresh transactional history to the exact snapshot revision',async()=>{
    const plan=await planned(),f=target();
    expect(await restoreLegacyTransfer(f.store,plan,'copy')).toEqual({status:'verified',revision,rows:expect.any(Number)});
    const history=await readTransactionalActivity(f.store,paid,new AbortController().signal);
    expect(history.revision).toBe(revision);
    expect(history.complete).toBe(true);
  });
  it('rejects changed source observations and injected private keys without writing',async()=>{
    const s=source();
    expect(await exportLegacyTransfer(s,{...s,auxiliary:{...s.auxiliary,appearance:'changed'}})).toEqual({status:'blocked',reason:'source-changed'});
    expect(await exportLegacyTransfer(s,{...s,durable:[]})).toEqual({status:'blocked',reason:'source-changed'});
    const injected={...s,local:[...s.local,{key:TRANSACTION_LEGACY_AUX_KEY,raw:'{}'}]};
    expect(await exportLegacyTransfer(injected,injected)).toEqual({status:'blocked',reason:'invalid-source'});
    const aborted=new AbortController();aborted.abort();
    expect(await exportLegacyTransfer(s,s,aborted.signal)).toEqual({status:'blocked',reason:'cancelled'});
    const file=await fileFor();
    expect(await inspectLegacyTransfer(file.json,aborted.signal)).toEqual({status:'blocked',reason:'cancelled'});
  });
  it('rejects tampered, noncanonical and oversized files',async()=>{
    const file=await fileFor(),parsed=JSON.parse(file.json);
    parsed.sha256='0'.repeat(64);
    expect(await inspectLegacyTransfer(JSON.stringify(parsed))).toEqual({status:'blocked',reason:'digest-mismatch'});
    expect(await inspectLegacyTransfer(' '+file.json)).toEqual({status:'blocked',reason:'invalid-format'});
    expect(await inspectLegacyTransfer(file.json.replace('"schemaVersion":1','"schemaVersion":1,"schemaVersion":1')))
      .toEqual({status:'blocked',reason:'invalid-format'});
    expect(await inspectLegacyTransfer(' '.repeat(MAX_LEGACY_TRANSFER_BYTES+1))).toEqual({status:'blocked',reason:'capacity'});
  });
  it('keeps damaged, active or disputed records exportable but not authorized for a verified playable copy',async()=>{
    const s=source();
    for(const fixture of [
      {...s,local:s.local.map(row=>row.key===STORAGE_KEY?{...row,raw:'{damaged'}:row)},
      {...s,durable:[{...s.durable[0],state:'active' as const}]},
      {...s,durable:[{...s.durable[0],raw:'{opaque',state:'quarantined' as const}]},
      {...s,durable:[{...s.durable[0],raw:resultJournalEntry({...completed,durationMs:66000})!.raw}]},
    ]){
      const file=await fileFor(fixture);
      expect(JSON.parse(file.json).capture.durable[0].raw).toBe(fixture.durable[0].raw);
      expect((await inspectLegacyTransfer(file.json)).status).toBe('evidence-only');
    }
  });
  it('does not open a destination for cancelled, forged or noncandidate restore and requires independent exact readback',async()=>{
    const plan=await planned(),f=target();
    expect(await restoreLegacyTransfer(f.store,plan,'cancel')).toEqual({status:'cancelled'});
    expect(await restoreLegacyTransfer(f.store,{...plan},'copy')).toEqual({status:'invalid-plan'});
    expect(await restoreLegacyTransfer({...f.store,databaseName:'legacy'},plan,'copy')).toEqual({status:'invalid-plan'});
    expect(f.initializeMigration).not.toHaveBeenCalled();
    f.read.mockResolvedValueOnce({status:'ready',snapshot:{revision,entries:[]}});
    expect(await restoreLegacyTransfer(f.store,plan,'copy')).toEqual({status:'unconfirmed'});
    expect(f.initializeMigration).toHaveBeenCalledTimes(1);
  });
  it('makes malformed inert evidence visible as unavailable, never as applied settings',async()=>{
    const plan=await planned();
    const entries=normalizeRawSnapshot(plan.migration.entries.map(row=>row.key===TRANSACTION_LEGACY_AUX_KEY?
      {...row,raw:'{bad'}:row),'partitioned')!;
    expect(projectTransactionalView({revision,entries}).status).toBe('unavailable');
    const f=target();
    f.read.mockResolvedValueOnce({status:'ready',snapshot:{revision,entries}});
    expect(await exportCandidateCopy(f.store,revision)).toEqual({status:'blocked',reason:'not-quiet'});
  });
});
