import {describe,expect,it,vi} from 'vitest';
import {freshGame} from './game';
import {STORAGE_KEY,PROFILE_BACKUP_KEY,type Profile} from './progression';
import {CUTOVER_DATABASE,CUTOVER_KEY,retirementFor,type CutoverMetadata} from './profileCutoverMetadata';
import {exportCutoverRecovery,type RecoveryBinding} from './profileCutoverRecovery';
import {normalizeRawSnapshot,type RawProfileSnapshot} from './profileTransactionSnapshot';
import {planRecoverySeal,readRecoveryAnchor} from './profileRecoveryAnchor';
import type {TransactionRead,TransactionSnapshot} from './profileTransactionStore';

const origin='http://127.0.0.1:5189',generation='11111111-1111-4111-8111-111111111111';
const meta:CutoverMetadata={schemaVersion:1,id:'22222222-2222-4222-8222-222222222222',origin,
  sourceSha256:'a'.repeat(64),coreSha256:'b'.repeat(64),phase:'active',stagedRevision:generation+':0'};
const retirement=JSON.stringify(retirementFor(meta,meta.stagedRevision));
const foreignRetirement=JSON.stringify(retirementFor({...meta,id:'33333333-3333-4333-8333-333333333333'},meta.stagedRevision));
function fixture(coins=100):TransactionSnapshot{
  const p:Profile={profileId:'synthetic-binding-race',creditedWorkoutIds:[],xp:0,coins,workouts:[],game:{...freshGame(),created:true}};
  return {revision:generation+':3',entries:normalizeRawSnapshot([
    {key:STORAGE_KEY,raw:JSON.stringify(p)},{key:PROFILE_BACKUP_KEY,raw:JSON.stringify(p)},{key:CUTOVER_KEY,raw:JSON.stringify(meta)},
  ],'partitioned')!};
}
async function file(snapshot:TransactionSnapshot,binding:RecoveryBinding){
  const result=await exportCutoverRecovery({databaseName:CUTOVER_DATABASE,read:async()=>({status:'ready',snapshot})},
    snapshot.revision,binding,undefined,new Date('2026-12-01T10:00:00Z'));
  if(result.status!=='ready')throw Error(result.reason);
  return result.json;
}
describe('recovery seal async binding stability',()=>{
  it('pins the inspected binding even if caller mutates it during the final observation',async()=>{
    const binding={origin,retirement},snapshot=fixture(),json=await file(snapshot,binding);
    const read=vi.fn<()=>Promise<TransactionRead>>()
      .mockResolvedValueOnce({status:'ready',snapshot})
      .mockImplementationOnce(async()=>{
        binding.retirement=foreignRetirement;
        return {status:'ready',snapshot};
      });
    const result=await planRecoverySeal({databaseName:CUTOVER_DATABASE,read},json,binding,null,'seal');
    expect(result.status).toBe('planned');
    if(result.status!=='planned')throw Error(result.reason);
    expect(readRecoveryAnchor(result.plan.after)?.retirement).toBe(retirement);
    expect(binding.retirement).toBe(foreignRetirement);
  });
  it('rejects same-revision drift even if the source reuses a mutable observation',async()=>{
    const binding={origin,retirement},initial=fixture(),json=await file(initial,binding);
    const shared:{revision:string;entries:RawProfileSnapshot}={...initial};
    const read=vi.fn<()=>Promise<TransactionRead>>()
      .mockResolvedValueOnce({status:'ready',snapshot:shared})
      .mockImplementationOnce(async()=>{
        shared.entries=fixture(90).entries;
        return {status:'ready',snapshot:shared};
      });
    expect(await planRecoverySeal({databaseName:CUTOVER_DATABASE,read},json,binding,null,'seal'))
      .toEqual({status:'blocked',reason:'source-changed'});
  });
  it('pins the first observation before asynchronous digest work',async()=>{
    const binding={origin,retirement},initial=fixture(),json=await file(initial,binding);
    const shared:{revision:string;entries:RawProfileSnapshot}={...fixture(90)};
    const read=vi.fn<()=>Promise<TransactionRead>>().mockImplementation(async()=>({status:'ready',snapshot:shared}));
    const originalDigest=crypto.subtle.digest.bind(crypto.subtle);
    const digest=vi.spyOn(crypto.subtle,'digest').mockImplementationOnce((algorithm,data)=>{
      shared.entries=initial.entries;
      return originalDigest(algorithm,data);
    });
    try{
      expect(await planRecoverySeal({databaseName:CUTOVER_DATABASE,read},json,binding,null,'seal'))
        .toEqual({status:'blocked',reason:'stale-file'});
      expect(digest).toHaveBeenCalledOnce();
      expect(shared.entries).toEqual(initial.entries);
    }finally{digest.mockRestore()}
  });

  it('accepts stable independent observations and the original binding',async()=>{
    const binding={origin,retirement},snapshot=fixture(),json=await file(snapshot,binding);
    const read=vi.fn<()=>Promise<TransactionRead>>().mockResolvedValueOnce({status:'ready',snapshot})
      .mockResolvedValueOnce({status:'ready',snapshot:fixture()});
    const result=await planRecoverySeal({databaseName:CUTOVER_DATABASE,read},json,binding,null,'seal');
    expect(result.status).toBe('planned');
    if(result.status!=='planned')throw Error(result.reason);
    expect(readRecoveryAnchor(result.plan.after)?.retirement).toBe(retirement);
  });
});
