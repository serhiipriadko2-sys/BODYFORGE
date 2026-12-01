import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {freshGame} from './game';
import {STORAGE_KEY,PROFILE_BACKUP_KEY,type Profile} from './progression';
import {CUTOVER_DATABASE,CUTOVER_KEY,retirementFor,type CutoverMetadata} from './profileCutoverMetadata';
import {exportCutoverRecovery,type RecoveryBinding} from './profileCutoverRecovery';
import {normalizeRawSnapshot} from './profileTransactionSnapshot';
import type {TransactionRead,TransactionSnapshot} from './profileTransactionStore';
import {applyWriterVersionFence,inspectWriterVersionFence,planWriterVersionFence,type WriterFencePlan} from './profileWriterVersionFence';

const origin='http://127.0.0.1:5189',generation='11111111-1111-4111-8111-111111111111';
const metadata:CutoverMetadata={schemaVersion:1,id:'22222222-2222-4222-8222-222222222222',origin,
  sourceSha256:'a'.repeat(64),coreSha256:'b'.repeat(64),phase:'active',stagedRevision:generation+':0'};
const binding:RecoveryBinding={origin,retirement:JSON.stringify(retirementFor(metadata,metadata.stagedRevision))};
const profile:Profile={profileId:'synthetic-writer-fence',creditedWorkoutIds:[],xp:0,coins:100,workouts:[],game:{...freshGame(),created:true}};
const snapshot:TransactionSnapshot={revision:generation+':1',entries:normalizeRawSnapshot([
  {key:STORAGE_KEY,raw:JSON.stringify(profile)},{key:PROFILE_BACKUP_KEY,raw:JSON.stringify(profile)},
  {key:CUTOVER_KEY,raw:JSON.stringify(metadata)}],'partitioned')!};
async function checkpoint(){
  const result=await exportCutoverRecovery({databaseName:CUTOVER_DATABASE,
    read:async():Promise<TransactionRead>=>({status:'ready',snapshot})},snapshot.revision,binding,undefined,new Date('2026-12-01T10:00:00Z'));
  if(result.status!=='ready')throw Error(result.reason);
  return result.json;
}
const open=vi.fn(()=>{throw Error('synthetic unavailable storage')});
const factory={open} as unknown as IDBFactory;
const forged:WriterFencePlan={kind:'writer-version-fence',origin,revision:snapshot.revision};
beforeEach(()=>{vi.stubGlobal('location',{origin});open.mockClear()});
afterEach(()=>vi.unstubAllGlobals());

describe('isolated writer-version fence admission',()=>{
  it('refuses explicit cancellation before inspecting any storage',async()=>{
    expect(await planWriterVersionFence(factory,'{}',binding,'cancel')).toEqual({status:'blocked',reason:'cancelled'});
    expect(await applyWriterVersionFence(factory,forged,'cancel')).toEqual({status:'blocked',reason:'cancelled'});
    expect(open).not.toHaveBeenCalled();
  });
  it('refuses already cancelled requests, including inspection',async()=>{
    const a=new AbortController();a.abort();
    expect(await planWriterVersionFence(factory,'{}',binding,'fence',a.signal)).toEqual({status:'blocked',reason:'cancelled'});
    expect(await applyWriterVersionFence(factory,forged,'fence',a.signal)).toEqual({status:'blocked',reason:'cancelled'});
    expect(await inspectWriterVersionFence(factory,'{}',binding,a.signal)).toEqual({status:'blocked',reason:'cancelled'});
    expect(open).not.toHaveBeenCalled();
  });
  it('rejects forged plans without opening a database',async()=>{
    expect(await applyWriterVersionFence(factory,forged,'fence')).toEqual({status:'blocked',reason:'invalid-plan'});
    expect(await applyWriterVersionFence(factory,Object.freeze({...forged}),'fence')).toEqual({status:'blocked',reason:'invalid-plan'});
    expect(open).not.toHaveBeenCalled();
  });
  it('rejects malformed, changed and foreign checkpoint bindings without storage access',async()=>{
    const json=await checkpoint();
    for(const input of ['{}',json+' ']){
      expect(await planWriterVersionFence(factory,input,binding,'fence')).toEqual({status:'blocked',reason:'binding'});
      expect(await inspectWriterVersionFence(factory,input,binding)).toEqual({status:'blocked',reason:'binding'});
    }
    const foreign={...binding,origin:'http://127.0.0.1:5190'};
    expect(await planWriterVersionFence(factory,json,foreign,'fence')).toEqual({status:'blocked',reason:'binding'});
    expect(await inspectWriterVersionFence(factory,json,foreign)).toEqual({status:'blocked',reason:'binding'});
    vi.stubGlobal('location',{origin:'https://example.com'});
    expect(await planWriterVersionFence(factory,json,binding,'fence')).toEqual({status:'blocked',reason:'binding'});
    expect(open).not.toHaveBeenCalled();
  });
  it('planning reads only the known cutover database at version one and refuses unavailable storage',async()=>{
    expect(await planWriterVersionFence(factory,await checkpoint(),binding,'fence')).toEqual({status:'blocked',reason:'storage'});
    expect(open).toHaveBeenCalledExactlyOnceWith(CUTOVER_DATABASE,1);
  });
  it('inspection observes only the known fenced version and refuses unavailable storage',async()=>{
    expect(await inspectWriterVersionFence(factory,await checkpoint(),binding)).toEqual({status:'blocked',reason:'storage'});
    expect(open).toHaveBeenCalledExactlyOnceWith(CUTOVER_DATABASE,2);
  });
});
