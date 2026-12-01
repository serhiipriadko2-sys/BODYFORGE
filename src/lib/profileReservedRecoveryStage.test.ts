import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {stageProtectedRecovery} from './profileRecoveryAnchorStore';
import {CUTOVER_DATABASE,CUTOVER_KEY,retirementFor,type CutoverMetadata} from './profileCutoverMetadata';
import {exportCutoverRecovery,type RecoveryBinding} from './profileCutoverRecovery';
import {freshGame} from './game';
import {STORAGE_KEY,PROFILE_BACKUP_KEY,type Profile} from './progression';
import {normalizeRawSnapshot} from './profileTransactionSnapshot';
import type {TransactionRead,TransactionSnapshot} from './profileTransactionStore';

const origin='http://127.0.0.1:5189',generation='11111111-1111-4111-8111-111111111111';
const meta:CutoverMetadata={schemaVersion:1,id:'22222222-2222-4222-8222-222222222222',origin,
  sourceSha256:'a'.repeat(64),coreSha256:'b'.repeat(64),phase:'active',stagedRevision:generation+':0'};
const binding:RecoveryBinding={origin,retirement:JSON.stringify(retirementFor(meta,meta.stagedRevision))};
const profile:Profile={profileId:'synthetic-recovery-stage',creditedWorkoutIds:[],xp:0,coins:100,workouts:[],game:{...freshGame(),created:true}};
const snapshot:TransactionSnapshot={revision:generation+':1',entries:normalizeRawSnapshot([
  {key:STORAGE_KEY,raw:JSON.stringify(profile)},{key:PROFILE_BACKUP_KEY,raw:JSON.stringify(profile)},
  {key:CUTOVER_KEY,raw:JSON.stringify(meta)}],'partitioned')!};
async function file(){
  const result=await exportCutoverRecovery({databaseName:CUTOVER_DATABASE,read:async():Promise<TransactionRead>=>({status:'ready',snapshot})},
    snapshot.revision,binding,undefined,new Date('2026-12-01T10:00:00Z'));
  if(result.status!=='ready')throw Error(result.reason);
  return result.json;
}
const open=vi.fn(()=>{throw Error('synthetic unavailable storage')});
const databases=vi.fn(async()=>[]);
const factory={open,databases} as unknown as IDBFactory;
const lock=vi.fn(async(_name:string,_options:unknown,run:()=>unknown)=>await run());
beforeEach(()=>{vi.stubGlobal('location',{origin});vi.stubGlobal('navigator',{locks:{request:lock}});open.mockClear();databases.mockClear();lock.mockClear()});
afterEach(()=>vi.unstubAllGlobals());

describe('reserved recovery staging admission',()=>{
  it('refuses cancellation without reading any storage or acquiring a lock',async()=>{
    expect(await stageProtectedRecovery(factory,'{}',binding,'cancel')).toEqual({status:'blocked',reason:'cancelled'});
    const a=new AbortController();a.abort();
    expect(await stageProtectedRecovery(factory,'{}',binding,'stage',a.signal)).toEqual({status:'blocked',reason:'cancelled'});
    expect(await stageProtectedRecovery(factory,'{}',binding,'resume',a.signal)).toEqual({status:'blocked',reason:'cancelled'});
    expect(open).not.toHaveBeenCalled();expect(databases).not.toHaveBeenCalled();expect(lock).not.toHaveBeenCalled();
  });
  it('rejects foreign origin and invalid or changed checkpoint before storage access',async()=>{
    const json=await file();
    expect(await stageProtectedRecovery(factory,json,{...binding,origin:'http://127.0.0.1:5190'},'stage')).toEqual({status:'blocked',reason:'binding'});
    for(const input of ['{}',json+' '])for(const decision of ['stage','resume'] as const){
      expect((await stageProtectedRecovery(factory,input,binding,decision)).status).toBe('blocked');
    }
    expect(open).not.toHaveBeenCalled();expect(databases).not.toHaveBeenCalled();expect(lock).not.toHaveBeenCalled();
  });
  it('refuses a valid checkpoint when the cooperative lock is absent',async()=>{
    vi.stubGlobal('navigator',{});
    expect(await stageProtectedRecovery(factory,await file(),binding,'stage')).toEqual({status:'blocked',reason:'lock'});
    expect(open).not.toHaveBeenCalled();expect(databases).not.toHaveBeenCalled();
  });
  it('reads only the protected anchor version and cannot create a target without it',async()=>{
    const json=await file();
    for(const decision of ['stage','resume'] as const)
      expect(await stageProtectedRecovery(factory,json,binding,decision)).toEqual({status:'blocked',reason:'anchor'});
    expect(open.mock.calls).toEqual([['bodyforge:cutover-recovery-anchor:v1',2],['bodyforge:cutover-recovery-anchor:v1',2]]);
    expect(databases).not.toHaveBeenCalled();expect(lock).toHaveBeenCalledTimes(2);
  });
});
