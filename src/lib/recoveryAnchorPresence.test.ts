import {afterEach,describe,expect,it,vi} from 'vitest';
import {RECOVERY_ANCHOR_DATABASE} from './profileRecoveryAnchor';
import {CUTOVER_DATABASE,retirementFor,type CutoverMetadata} from './profileCutoverMetadata';
import {selectProfileEntry,type EntryProbe} from './profileEntryGate';
import {createLegacyWriteGuard} from './legacyWriteFence';
import {browserCutoverPort} from './profileCutoverBrowser';
import {PROFILE_WRITE_LOCK} from './profileLock';

const origin='http://127.0.0.1:5189';
const meta:CutoverMetadata={schemaVersion:1,id:'11111111-1111-4111-8111-111111111111',origin,
  sourceSha256:'a'.repeat(64),coreSha256:'b'.repeat(64),phase:'staged'};
const marker=JSON.stringify(retirementFor(meta,'22222222-2222-4222-8222-222222222222:0'));
const probe=(raw:string|null,names:string[],extra:Partial<EntryProbe>={}):EntryProbe=>({origin,eligible:true,
  readMarker:()=>raw,listDatabases:async()=>names.map(name=>({name})),...extra});
const blocked={route:'blocked',reason:'recovery-anchor'};
afterEach(()=>vi.unstubAllGlobals());

describe('independent recovery anchor presence fence',()=>{
  it.each([
    {raw:null,names:[RECOVERY_ANCHOR_DATABASE]},
    {raw:marker,names:[RECOVERY_ANCHOR_DATABASE]},
    {raw:null,names:[CUTOVER_DATABASE,RECOVERY_ANCHOR_DATABASE]},
    {raw:marker,names:[CUTOVER_DATABASE,RECOVERY_ANCHOR_DATABASE]},
    {raw:'broken-other-marker',names:[RECOVERY_ANCHOR_DATABASE]},
  ])('does not open a wallet while recovery evidence exists: %#',async({raw,names})=>{
    expect(await selectProfileEntry(probe(raw,names))).toEqual(blocked);
  });
  it('does not forget observed anchor evidence if a later marker read fails',async()=>{
    const readMarker=vi.fn().mockReturnValueOnce(null).mockImplementation(()=>{throw Error('denied')});
    expect(await selectProfileEntry(probe(null,[RECOVERY_ANCHOR_DATABASE],{readMarker})))
      .toEqual({route:'blocked',reason:'storage'});
  });
  it('does not mark malformed inventory as retryable when it contains anchor evidence',async()=>{
    expect(await selectProfileEntry(probe(null,[],{listDatabases:async()=>[{name:RECOVERY_ANCHOR_DATABASE},{}]})))
      .toEqual({route:'blocked',reason:'inventory'});
  });
  it('fences the mounted legacy writer after lock grant and latches the refusal even if evidence disappears',async()=>{
    let names:string[]=[],held=false;
    const request=vi.fn(async(name:string,_options:unknown,callback:()=>unknown)=>{
      expect(name).toBe(PROFILE_WRITE_LOCK);held=true;
      try{return await callback()}finally{held=false}
    });
    vi.stubGlobal('navigator',{locks:{request}});
    const inventory=vi.fn(async()=>{expect(held).toBe(true);return names.map(name=>({name}))});
    const guarded=createLegacyWriteGuard(()=>probe(null,[],{listDatabases:inventory}));
    expect(await guarded(()=>42)).toEqual({status:'completed',value:42});
    const mutation=vi.fn();
    names=[RECOVERY_ANCHOR_DATABASE];
    expect(await guarded(mutation)).toEqual({status:'unavailable',reason:'retired'});
    names=[];
    expect(await guarded(mutation)).toEqual({status:'unavailable',reason:'retired'});
    expect(mutation).not.toHaveBeenCalled();expect(inventory).toHaveBeenCalledTimes(2);
  });
  it.each([false,true])('refuses cutover inventory with anchor evidence, target present=%s',async(present)=>{
    const names=[RECOVERY_ANCHOR_DATABASE,...(present?[CUTOVER_DATABASE]:[])];
    const open=vi.fn(),deleteDatabase=vi.fn();
    vi.stubGlobal('location',{origin});
    vi.stubGlobal('navigator',{serviceWorker:{controller:null,getRegistrations:async()=>[]}});
    vi.stubGlobal('indexedDB',{databases:async()=>names.map(name=>({name})),open,deleteDatabase});
    expect(await browserCutoverPort().inventory()).toBeNull();
    expect(open).not.toHaveBeenCalled();expect(deleteDatabase).not.toHaveBeenCalled();
  });
  it('keeps ordinary inventory and existing verified v1 entry behavior when no anchor exists',async()=>{
    expect(await selectProfileEntry(probe(null,[]))).toEqual({route:'legacy'});
    expect(await selectProfileEntry(probe(marker,[CUTOVER_DATABASE]))).toEqual({route:'candidate',retirement:marker});
    let names:string[]=[];
    const open=vi.fn(),deleteDatabase=vi.fn();
    vi.stubGlobal('location',{origin});
    vi.stubGlobal('navigator',{serviceWorker:{controller:null,getRegistrations:async()=>[]}});
    vi.stubGlobal('indexedDB',{databases:async()=>names.map(name=>({name})),open,deleteDatabase});
    expect(await browserCutoverPort().inventory()).toBe(false);
    names=[CUTOVER_DATABASE];expect(await browserCutoverPort().inventory()).toBe(true);
    expect(open).not.toHaveBeenCalled();expect(deleteDatabase).not.toHaveBeenCalled();
  });
});
