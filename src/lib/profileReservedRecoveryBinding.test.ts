import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {classifyReservedRecoveryBinding} from './profileReservedRecoveryBinding';
import {prepareReservedRecoveryBinding} from './profileRecoveryAnchorStore';
import {applyReservedBindingWritePlan} from './profilePartitionStore';
import {CUTOVER_DATABASE,CUTOVER_KEY,retirementFor,type CutoverMetadata} from './profileCutoverMetadata';
import {exportCutoverRecovery,inspectCutoverRecovery,type RecoveryBinding} from './profileCutoverRecovery';
import {freshGame} from './game';
import {STORAGE_KEY,PROFILE_BACKUP_KEY,type Profile} from './progression';
import {normalizeRawSnapshot} from './profileTransactionSnapshot';
import type {TransactionSnapshot} from './profileTransactionStore';

const origin='http://127.0.0.1:5189',generation='11111111-1111-4111-8111-111111111111';
const targetGeneration='33333333-3333-4333-8333-333333333333',reservationId='44444444-4444-4444-8444-444444444444';
const meta:CutoverMetadata={schemaVersion:1,id:'22222222-2222-4222-8222-222222222222',origin,
  sourceSha256:'a'.repeat(64),coreSha256:'b'.repeat(64),phase:'active',stagedRevision:generation+':0'};
const binding:RecoveryBinding={origin,retirement:JSON.stringify(retirementFor(meta,meta.stagedRevision))};
const profile:Profile={profileId:'synthetic-binding-prepare',creditedWorkoutIds:[],xp:0,coins:100,workouts:[],game:{...freshGame(),created:true}};
const snapshot:TransactionSnapshot={revision:generation+':3',entries:normalizeRawSnapshot([
  {key:STORAGE_KEY,raw:JSON.stringify(profile,null,2)},{key:PROFILE_BACKUP_KEY,raw:JSON.stringify(profile)},
  {key:CUTOVER_KEY,raw:JSON.stringify(meta)}],'partitioned')!};
const staged={revision:targetGeneration+':0',entries:snapshot.entries};
async function fixture(){
  const file=await exportCutoverRecovery({databaseName:CUTOVER_DATABASE,read:async()=>({status:'ready',snapshot})},
    snapshot.revision,binding,undefined,new Date('2026-12-01T10:00:00Z'));
  if(file.status!=='ready')throw Error(file.reason);
  const checked=await inspectCutoverRecovery(file.json,binding);
  if(checked.status!=='inspected')throw Error(checked.reason);
  const anchor={schemaVersion:1,...binding,revision:snapshot.revision,checkpointSha256:checked.summary.sha256,
    state:'reserved',reservationId,targetGeneration};
  return {file,checked,anchor,raw:JSON.stringify(anchor)};
}
const open=vi.fn(()=>{throw Error('unavailable storage')});
const databases=vi.fn(async()=>[]);
const factory={open,databases} as unknown as IDBFactory;
const lock=vi.fn(async(_name:string,_options:unknown,run:()=>unknown)=>await run());
beforeEach(()=>{vi.stubGlobal('location',{origin});vi.stubGlobal('navigator',{locks:{request:lock}});open.mockClear();databases.mockClear();lock.mockClear()});
afterEach(()=>vi.unstubAllGlobals());

describe('reserved recovery binding preparation',()=>{
  it('derives exactly one new-generation metadata row and accepts only exact staged or prepared revisions',async()=>{
    const f=await fixture(),plan=classifyReservedRecoveryBinding(f.checked,binding,f.raw,staged);
    if(plan.status!=='staged')throw Error('staged classification');
    const newMeta={...meta,stagedRevision:targetGeneration+':0',recoveryReservationId:reservationId};
    expect(plan.after.revision).toBe(targetGeneration+':1');
    expect(plan.nextRetirement).toBe(JSON.stringify(retirementFor(newMeta,newMeta.stagedRevision)));
    expect(plan.after.entries).toEqual(snapshot.entries.map(r=>r.key===CUTOVER_KEY?{...r,raw:JSON.stringify(newMeta)}:r));
    expect(plan.before).toEqual(staged);
    expect(classifyReservedRecoveryBinding(f.checked,binding,f.raw,plan.after)).toEqual({...plan,status:'prepared'});
    for(const bad of [{...plan.after,revision:targetGeneration+':0'},{...staged,revision:targetGeneration+':1'},
      {...plan.after,revision:targetGeneration+':2'},{...staged,revision:generation+':0'}])
      expect(classifyReservedRecoveryBinding(f.checked,binding,f.raw,bad).status).toBe('blocked');
  });
  it('refuses another reservation, modified payload, noncanonical rows and forged physical permits',async()=>{
    const f=await fixture();
    for(const raw of [JSON.stringify({...f.anchor,checkpointSha256:'d'.repeat(64)}),JSON.stringify({...f.anchor,state:'sealed'}),
      JSON.stringify({...f.anchor,retirement:'bad'}),f.raw+' '])
      expect(classifyReservedRecoveryBinding(f.checked,binding,raw,staged).status).toBe('blocked');
    const drift={...staged,entries:normalizeRawSnapshot(staged.entries.map(r=>r.key===STORAGE_KEY?{...r,raw:JSON.stringify({...profile,coins:101})}:r),'partitioned')!};
    expect(classifyReservedRecoveryBinding(f.checked,binding,f.raw,drift)).toEqual({status:'blocked',reason:'reserved-target-conflict'});
    expect(classifyReservedRecoveryBinding(f.checked,binding,f.raw,{...staged,entries:[...staged.entries].reverse()}).status).toBe('blocked');
    expect(await applyReservedBindingWritePlan(factory,{kind:'reserved-binding',revision:staged.revision})).toEqual({status:'unavailable',reason:'invalid-operation'});
    expect(open).not.toHaveBeenCalled();
  });
  it('cancelled, malformed and foreign file requests do not access storage',async()=>{
    const f=await fixture(),signal=new AbortController();signal.abort();
    expect(await prepareReservedRecoveryBinding(factory,f.file.json,binding,'cancel')).toEqual({status:'blocked',reason:'cancelled'});
    expect(await prepareReservedRecoveryBinding(factory,f.file.json,binding,'prepare',signal.signal)).toEqual({status:'blocked',reason:'cancelled'});
    expect((await prepareReservedRecoveryBinding(factory,'{}',binding,'prepare')).status).toBe('blocked');
    expect(await prepareReservedRecoveryBinding(factory,f.file.json,{...binding,origin:'http://127.0.0.1:5190'},'prepare')).toEqual({status:'blocked',reason:'binding'});
    expect(open).not.toHaveBeenCalled();expect(databases).not.toHaveBeenCalled();expect(lock).not.toHaveBeenCalled();
  });
  it('requires actual protected reservation before touching a target',async()=>{
    const f=await fixture();
    expect(await prepareReservedRecoveryBinding(factory,f.file.json,binding,'prepare')).toEqual({status:'blocked',reason:'reservation'});
    expect(open.mock.calls).toEqual([['bodyforge:cutover-recovery-anchor:v1',2]]);
    expect(databases).not.toHaveBeenCalled();
  });
});
