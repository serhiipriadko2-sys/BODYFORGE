import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {createLegacyWriteGuard} from './legacyWriteFence';
import {PROFILE_WRITE_LOCK} from './profileLock';
import {CUTOVER_DATABASE,retirementFor,type CutoverMetadata} from './profileCutoverMetadata';
import type {EntryProbe} from './profileEntryGate';

const origin='http://127.0.0.1:5189';
const meta:CutoverMetadata={schemaVersion:1,id:'11111111-1111-4111-8111-111111111111',origin,
  sourceSha256:'a'.repeat(64),coreSha256:'b'.repeat(64),phase:'staged'};
const marker=JSON.stringify(retirementFor(meta,'22222222-2222-4222-8222-222222222222:0'));
let held=false,names:string[]=[],raw:string|null=null;
const request=vi.fn(async(name:string,_options:unknown,callback:()=>unknown)=>{
  expect(name).toBe(PROFILE_WRITE_LOCK);expect(held).toBe(false);held=true;
  try{return await callback()}finally{held=false}
});
const inventory=vi.fn(async()=>{expect(held).toBe(true);return names.map(name=>({name}))});
const probe=():EntryProbe=>({origin,eligible:true,readMarker:()=>{expect(held).toBe(true);return raw},listDatabases:inventory});
beforeEach(()=>{
  held=false;names=[];raw=null;request.mockClear();inventory.mockClear();
  vi.stubGlobal('navigator',{locks:{request}});
});
afterEach(()=>vi.unstubAllGlobals());

describe('legacy mutation authority fence',()=>{
  it('checks inside the existing lock and does not change ordinary save results',async()=>{
    const operation=vi.fn(()=>{expect(held).toBe(true);return 'saved'});
    const guarded=createLegacyWriteGuard(probe);
    expect(await guarded(operation)).toEqual({status:'completed',value:'saved'});
    expect(inventory).toHaveBeenCalledOnce();expect(operation).toHaveBeenCalledOnce();
  });
  it('blocks an already-open legacy client despite a stale absent marker; never downgrades within that document',async()=>{
    const guarded=createLegacyWriteGuard(probe),write=vi.fn();
    expect(await guarded(()=>42)).toEqual({status:'completed',value:42});
    names=[CUTOVER_DATABASE];raw=null;
    expect(await guarded(write)).toEqual({status:'unavailable',reason:'retired'});
    names=[];raw=null;
    expect(await guarded(write)).toEqual({status:'unavailable',reason:'retired'});
    expect(write).not.toHaveBeenCalled();
    expect(inventory).toHaveBeenCalledTimes(2);
  });
  it('checks after grant, not when the request was queued',async()=>{
    let grant!:()=>void;
    vi.stubGlobal('navigator',{locks:{request:(_n:unknown,_o:unknown,cb:()=>unknown)=>new Promise(resolve=>{
      grant=()=>{held=true;Promise.resolve(cb()).then(resolve).finally(()=>{held=false})};
    })}});
    const write=vi.fn(),guarded=createLegacyWriteGuard(probe);
    const pending=guarded(write);expect(inventory).not.toHaveBeenCalled();
    names=[CUTOVER_DATABASE];grant();
    expect(await pending).toEqual({status:'unavailable',reason:'retired'});
    expect(write).not.toHaveBeenCalled();
  });
  it('blocks a surviving retirement marker even when the target is missing',async()=>{
    raw=marker;
    const write=vi.fn();
    expect(await createLegacyWriteGuard(probe)(write)).toEqual({status:'unavailable',reason:'retired'});
    expect(write).not.toHaveBeenCalled();
  });
  it('never runs a mutation on unreadable inventory and permits a retry only without known cutover evidence',async()=>{
    const guarded=createLegacyWriteGuard(()=>({...probe(),listDatabases:async()=>{
      expect(held).toBe(true);if(!names.length)throw Error('denied');return names.map(name=>({name}));
    }})),write=vi.fn(()=>1);
    expect(await guarded(write)).toEqual({status:'unavailable',reason:'authority-unknown'});
    expect(write).not.toHaveBeenCalled();
    names=['ordinary-db'];
    expect(await guarded(write)).toEqual({status:'completed',value:1});
  });
  it('cancelled inventory releases the granted lock before a native read settles',async()=>{
    vi.useFakeTimers();
    let finish!: (rows: {name:string}[])=>void;
    const stalled=new Promise<{name:string}[]>(resolve=>{finish=resolve});
    const list=vi.fn().mockReturnValueOnce(stalled).mockResolvedValue([{name:'ordinary-db'}]);
    const guard=createLegacyWriteGuard(()=>({...probe(),listDatabases:list}));
    const a=new AbortController(),firstWrite=vi.fn(),secondWrite=vi.fn(()=>42);
    let result:unknown;
    const first=guard(firstWrite,{signal:a.signal}).then(value=>{result=value;return value});
    try{
      await vi.advanceTimersByTimeAsync(0);
      expect(list).toHaveBeenCalledOnce();expect(held).toBe(true);
      a.abort();
      await vi.advanceTimersByTimeAsync(0);
      expect(result).toEqual({status:'cancelled'});
      expect(held).toBe(false);
      expect(vi.getTimerCount()).toBe(0);
      expect(await guard(secondWrite)).toEqual({status:'completed',value:42});
      expect(secondWrite).toHaveBeenCalledOnce();
      finish([]);await first;await vi.advanceTimersByTimeAsync(0);
      expect(firstWrite).not.toHaveBeenCalled();
    }finally{finish([]);await first;vi.useRealTimers()}
  });
  it('retains the observed retirement marker across cancelled inventory and later evidence loss',async()=>{
    vi.useFakeTimers();
    let finish!: (rows:{name:string}[])=>void;
    const stalled=new Promise<{name:string}[]>(resolve=>{finish=resolve});
    const list=vi.fn().mockReturnValueOnce(stalled).mockResolvedValue([]);
    raw=marker;
    const guard=createLegacyWriteGuard(()=>({...probe(),listDatabases:list}));
    const controller=new AbortController(),firstWrite=vi.fn(),nextWrite=vi.fn();
    const first=guard(firstWrite,{signal:controller.signal});
    try{
      await vi.advanceTimersByTimeAsync(0);
      expect(held).toBe(true);
      expect(list).toHaveBeenCalledOnce();
      controller.abort();
      await vi.advanceTimersByTimeAsync(0);
      expect(await first).toEqual({status:'cancelled'});
      expect(held).toBe(false);
      // A cooperating tab must not downgrade after seeing retirement evidence.
      raw=null;names=[];
      expect(await guard(nextWrite)).toEqual({status:'unavailable',reason:'authority-unknown'});
      expect(list).toHaveBeenCalledOnce();
      expect(firstWrite).not.toHaveBeenCalled();
      expect(nextWrite).not.toHaveBeenCalled();
    }finally{finish([]);await first;vi.useRealTimers()}
  });
  it('latches a completed retirement observation even if cancellation wins before the guard resumes',async()=>{
    names=[CUTOVER_DATABASE];
    const controller=new AbortController(),write=vi.fn();
    let reads=0;
    const guard=createLegacyWriteGuard(()=>({...probe(),readMarker:()=>{
      expect(held).toBe(true);
      if(++reads===2)controller.abort();
      return raw;
    }}));
    expect(await guard(write,{signal:controller.signal})).toEqual({status:'cancelled'});
    names=[];raw=null;
    expect(await guard(write)).toEqual({status:'unavailable',reason:'retired'});
    expect(inventory).toHaveBeenCalledOnce();
    expect(write).not.toHaveBeenCalled();
  });

  it('preserves cancellation and unsupported lock semantics',async()=>{
    const guarded=createLegacyWriteGuard(probe),write=vi.fn(),a=new AbortController();
    a.abort();
    expect(await guarded(write,{signal:a.signal})).toEqual({status:'cancelled'});
    expect(request).not.toHaveBeenCalled();
    vi.stubGlobal('navigator',{});
    expect(await guarded(write)).toEqual({status:'unavailable',reason:'unsupported'});
    expect(write).not.toHaveBeenCalled();expect(inventory).not.toHaveBeenCalled();
  });
  it('does not execute after cancellation during the authority observation',async()=>{
    const a=new AbortController(),write=vi.fn();
    const guarded=createLegacyWriteGuard(()=>({...probe(),listDatabases:async()=>{a.abort();return []}}));
    expect(await guarded(write,{signal:a.signal})).toEqual({status:'cancelled'});
    expect(write).not.toHaveBeenCalled();
  });
});
