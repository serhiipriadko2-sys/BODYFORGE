import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {createProtectedCutoverStore,createPackedProfileStore} from './profilePartitionStore';
import {wrapProtectedCutoverStore} from './profileRecoveryAnchorStore';
import {CUTOVER_DATABASE,CUTOVER_NAMESPACE,retirementFor,type CutoverMetadata} from './profileCutoverMetadata';
import {recoverTransactionalProfile} from './profileTransactionOperations';
import {PROFILE_WRITE_LOCK} from './profileLock';
import type {RecoveryBinding} from './profileCutoverRecovery';

const origin='http://127.0.0.1:5189',generation='11111111-1111-4111-8111-111111111111';
const meta:CutoverMetadata={schemaVersion:1,id:'22222222-2222-4222-8222-222222222222',origin,
  sourceSha256:'a'.repeat(64),coreSha256:'b'.repeat(64),phase:'active',stagedRevision:generation+':0'};
const binding:RecoveryBinding={origin,retirement:JSON.stringify(retirementFor(meta,meta.stagedRevision))};
const revision=generation+':1';
const open=vi.fn(()=>{throw Error('synthetic unavailable storage')});
const factory={open} as unknown as IDBFactory;
const callback=vi.fn(()=>({commit:true,value:null}));
const lock=vi.fn(async(name:string,_options:unknown,run:()=>unknown)=>{
  expect(name).toBe(PROFILE_WRITE_LOCK);return await run();
});
beforeEach(()=>{
  vi.stubGlobal('location',{origin});vi.stubGlobal('navigator',{locks:{request:lock}});
  open.mockClear();callback.mockClear();lock.mockClear();
});
afterEach(()=>vi.unstubAllGlobals());

describe('protected version-two writer admission',()=>{
  it('exposes no seed, restore, raw backing, or raw anchor writer',()=>{
    const store=createProtectedCutoverStore(factory,binding);
    expect(Object.keys(store).sort()).toEqual(['allowFreshRecovery','databaseName','read','sealRecovery','transact']);
    expect(store.databaseName).toBe(CUTOVER_DATABASE);
    expect(store.allowFreshRecovery).toBe(false);expect(Object.isFrozen(store)).toBe(true);
    expect(open).not.toHaveBeenCalled();
  });
  it('rejects a historical adapter attached directly to the wrapper',async()=>{
    const old=createPackedProfileStore(factory,CUTOVER_NAMESPACE);
    const store=wrapProtectedCutoverStore(factory,old,binding);
    expect(await store.read()).toEqual({status:'unavailable',reason:'invalid-operation'});
    expect((await store.transact(revision,callback)).status).toBe('unavailable');
    expect((await store.sealRecovery('{}','seal')).status).toBe('blocked');
    expect(callback).not.toHaveBeenCalled();expect(open).not.toHaveBeenCalled();
  });
  it('rejects a foreign origin before opening any database',async()=>{
    const store=createProtectedCutoverStore(factory,{...binding,origin:'http://127.0.0.1:5190'});
    expect((await store.read()).status).toBe('unavailable');
    expect((await store.transact(revision,callback)).status).toBe('unavailable');
    expect((await store.sealRecovery('{}','seal')).status).toBe('blocked');
    expect(open).not.toHaveBeenCalled();expect(callback).not.toHaveBeenCalled();
  });
  it('reads only the fenced version and refuses unavailable storage before touching the anchor',async()=>{
    const store=createProtectedCutoverStore(factory,binding);
    expect((await store.transact(revision,callback)).status).toBe('unavailable');
    expect(open).toHaveBeenCalledExactlyOnceWith(CUTOVER_DATABASE,2);
    expect(callback).not.toHaveBeenCalled();expect(lock).toHaveBeenCalledTimes(1);
  });
  it('refuses writes or seals when cooperative locking is unavailable',async()=>{
    vi.stubGlobal('navigator',{});
    const store=createProtectedCutoverStore(factory,binding);
    expect((await store.transact(revision,callback)).status).toBe('unavailable');
    expect(await store.sealRecovery('{}','seal')).toEqual({status:'blocked',reason:'lock'});
    expect(open).not.toHaveBeenCalled();expect(callback).not.toHaveBeenCalled();
  });
  it('refuses fresh reset, explicit seal cancellation and pre-cancelled writes',async()=>{
    const store=createProtectedCutoverStore(factory,binding),controller=new AbortController();controller.abort();
    expect(await recoverTransactionalProfile(store,revision,'empty')).toEqual({status:'unavailable',reason:'invalid-operation'});
    expect(await store.sealRecovery('{}','cancel')).toEqual({status:'blocked',reason:'cancelled'});
    expect(await store.transact(revision,callback,controller.signal)).toEqual({status:'unavailable',reason:'cancelled-or-unknown'});
    expect(open).not.toHaveBeenCalled();expect(callback).not.toHaveBeenCalled();expect(lock).not.toHaveBeenCalled();
  });
});
