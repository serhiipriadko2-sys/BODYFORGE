import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {createProtectedCutoverStore,createPackedProfileStore} from './profilePartitionStore';
import {profileGameplayPort} from './profileRecoveryAnchorStore';
import {TransactionalProfileController} from './profileTransactionController';
import {CUTOVER_DATABASE,CUTOVER_NAMESPACE,retirementFor,type CutoverMetadata} from './profileCutoverMetadata';
import {PROFILE_WRITE_LOCK} from './profileLock';
import type {RecoveryBinding} from './profileCutoverRecovery';

const origin='http://127.0.0.1:5189',generation='11111111-1111-4111-8111-111111111111';
const meta:CutoverMetadata={schemaVersion:1,id:'22222222-2222-4222-8222-222222222222',origin,
  sourceSha256:'a'.repeat(64),coreSha256:'b'.repeat(64),phase:'active',stagedRevision:generation+':0'};
const binding:RecoveryBinding={origin,retirement:JSON.stringify(retirementFor(meta,meta.stagedRevision))};
const open=vi.fn(()=>{throw Error('synthetic unavailable storage')});
const factory={open} as unknown as IDBFactory;
const lock=vi.fn(async(name:string,_options:unknown,run:()=>unknown)=>{
  expect(name).toBe(PROFILE_WRITE_LOCK);return await run();
});
beforeEach(()=>{
  vi.stubGlobal('location',{origin});vi.stubGlobal('navigator',{locks:{request:lock}});
  open.mockClear();lock.mockClear();
});
afterEach(()=>vi.unstubAllGlobals());

describe('protected controller capability separation',()=>{
  it('uses the issued gameplay capability even when passed an inspection store',()=>{
    const source=createProtectedCutoverStore(factory,binding);
    const port=profileGameplayPort(source);
    expect(port).not.toBe(source);
    expect(profileGameplayPort(source)).toBe(port);
    expect(profileGameplayPort(port)).toBe(port);
    expect(Object.isFrozen(port)).toBe(true);
    expect(Object.keys(port).sort()).toEqual(['allowFreshRecovery','databaseName','read','transact']);
    expect(port.allowFreshRecovery).toBe(false);
    expect(new TransactionalProfileController(source).store).toBe(port);
    expect(open).not.toHaveBeenCalled();expect(lock).not.toHaveBeenCalled();
  });
  it('preserves ordinary candidate store behavior',()=>{
    const store=createPackedProfileStore(factory,CUTOVER_NAMESPACE);
    expect(profileGameplayPort(store)).toBe(store);
    expect(new TransactionalProfileController(store).store).toBe(store);
    expect(open).not.toHaveBeenCalled();
  });
  it('does not present a ready game when the protected wallet cannot be observed',async()=>{
    const controller=new TransactionalProfileController(createProtectedCutoverStore(factory,binding));
    await controller.reload();
    expect(controller.getSnapshot()).toMatchObject({status:'unavailable',revision:null,isSaving:false});
    expect(await controller.beginWorkout('training')).toBeNull();
    expect(open).toHaveBeenCalledExactlyOnceWith(CUTOVER_DATABASE,2);
    expect(lock).toHaveBeenCalledTimes(1);
  });
  it('does not open a wallet for gameplay when the cross-tab lock is absent',async()=>{
    vi.stubGlobal('navigator',{});
    const source=createProtectedCutoverStore(factory,binding);
    const controller=new TransactionalProfileController(source);
    await controller.reload();
    expect(controller.getSnapshot()).toMatchObject({status:'unavailable',revision:null,isSaving:false});
    expect(open).not.toHaveBeenCalled();
    // Read-only evidence inspection is still independently available.
    expect((await source.read()).status).toBe('unavailable');
    expect(open).toHaveBeenCalledExactlyOnceWith(CUTOVER_DATABASE,2);
  });
  it('pre-cancelled gameplay reads do not request a lock or open storage',async()=>{
    const port=profileGameplayPort(createProtectedCutoverStore(factory,binding));
    const a=new AbortController();a.abort();
    expect(await port.read(a.signal)).toEqual({status:'unavailable',reason:'cancelled-or-unknown'});
    expect(open).not.toHaveBeenCalled();expect(lock).not.toHaveBeenCalled();
  });
});
