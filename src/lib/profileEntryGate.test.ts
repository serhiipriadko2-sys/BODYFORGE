import {describe,expect,it,vi} from 'vitest';
import {selectProfileEntry,type EntryProbe,retirementIntent} from './profileEntryGate';
import {CUTOVER_DATABASE,retirementFor,type CutoverMetadata} from './profileCutoverMetadata';
const origin='http://127.0.0.1:5189';
const metadata:CutoverMetadata={schemaVersion:1,id:'11111111-1111-4111-8111-111111111111',origin,
  sourceSha256:'a'.repeat(64),coreSha256:'b'.repeat(64),phase:'staged'};
const marker=JSON.stringify(retirementFor(metadata,'22222222-2222-4222-8222-222222222222:0'));
const make=(value:string|null,names:string[]=[],extra:Partial<EntryProbe>={}):EntryProbe=>({origin,eligible:true,
  readMarker:()=>value,listDatabases:async()=>names.map(name=>({name})),...extra});
describe('profile entry authority',()=>{
  it('preserves ordinary boot and replacement recovery when no cutover exists',async()=>{
    for(const value of [null,'{"ordinary":"replacement"}','broken-other-marker'])
      expect(await selectProfileEntry(make(value,['bodyforge:durable-results:v1']))).toEqual({route:'legacy'});
    expect(await selectProfileEntry(make(null,[],{origin:'https://example.com',eligible:false,listDatabases:undefined}))).toEqual({route:'legacy'});
  });
  it('never grants authority from marker or target alone',async()=>{
    expect(await selectProfileEntry(make(marker))).toEqual({route:'blocked',reason:'missing-target'});
    expect(await selectProfileEntry(make(null,[CUTOVER_DATABASE]))).toEqual({route:'blocked',reason:'retirement-missing'});
    expect(await selectProfileEntry(make('{"format":"bodyforge-legacy-retired"}',[CUTOVER_DATABASE]))).toEqual({route:'blocked',reason:'retirement-invalid'});
    expect(retirementIntent('{"format":"bodyforge-legacy-retired"}')).toBe(true);
    expect(await selectProfileEntry(make(marker,[CUTOVER_DATABASE],{origin:'http://127.0.0.1:5190'}))).toEqual({route:'blocked',reason:'retirement-invalid'});
  });
  it('permits only verified opening candidate, not an activation',async()=>{
    expect(await selectProfileEntry(make(marker,[CUTOVER_DATABASE]))).toEqual({route:'candidate',retirement:marker});
    expect(await selectProfileEntry(make(marker,[CUTOVER_DATABASE],{eligible:false}))).toEqual({route:'blocked',reason:'address'});
    expect(await selectProfileEntry(make(marker,[],{listDatabases:undefined}))).toEqual({route:'blocked',reason:'inventory'});
    expect(await selectProfileEntry(make(null,[],{listDatabases:undefined}))).toEqual({route:'blocked',reason:'inventory'});
  });
  it('does not route a recovered lineage to the old candidate even after anchor loss',async()=>{
    const recovered=JSON.stringify(retirementFor({...metadata,phase:'active',stagedRevision:'22222222-2222-4222-8222-222222222222:0',
      recoveryReservationId:'33333333-3333-4333-8333-333333333333'},'22222222-2222-4222-8222-222222222222:0'));
    expect(await selectProfileEntry(make(recovered,[CUTOVER_DATABASE]))).toEqual({route:'blocked',reason:'recovery-anchor'});
    expect(await selectProfileEntry(make(recovered))).toEqual({route:'blocked',reason:'recovery-anchor'});
  });
  it('does not open a fenced or unknown target in the old adapter when the anchor is absent',async()=>{
    const withVersion=(version:number)=>make(marker,[],{listDatabases:async()=>[{name:CUTOVER_DATABASE,version}]});
    expect(await selectProfileEntry(withVersion(1))).toEqual({route:'candidate',retirement:marker});
    for(const version of [2,3])expect(await selectProfileEntry(withVersion(version))).toEqual({route:'blocked',reason:'recovery-anchor'});
  });
  it('includes synchronous inventory invocation in the actual authority deadline',async()=>{
    const clock=vi.spyOn(performance,'now').mockReturnValue(100);
    try{
      const listDatabases=async()=>{clock.mockReturnValue(4180);return []};
      expect(await selectProfileEntry(make(null,[],{listDatabases}))).toEqual({route:'blocked',reason:'inventory',retryable:true});
    }finally{clock.mockRestore()}
  });
  it('rejects a late 4080 ms inventory response and permits only a new observation',async()=>{
    const clock=vi.spyOn(performance,'now').mockReturnValue(100);
    let finish!: (rows:{name:string}[])=>void;
    const held=new Promise<{name:string}[]>(resolve=>{finish=resolve});
    const listDatabases=vi.fn().mockReturnValueOnce(held).mockResolvedValue([{name:CUTOVER_DATABASE}]);
    try{
      const pending=selectProfileEntry(make(null,[],{listDatabases}));
      await Promise.resolve();
      clock.mockReturnValue(4180);finish([]);
      expect(await pending).toEqual({route:'blocked',reason:'inventory',retryable:true});
      expect(await selectProfileEntry(make(null,[],{listDatabases}))).toEqual({route:'blocked',reason:'retirement-missing'});
      expect(listDatabases).toHaveBeenCalledTimes(2);
    }finally{finish([]);clock.mockRestore()}
  });
  it('blocks inconsistent observations, errors, bad inventory and cancellation',async()=>{
    const readMarker=vi.fn().mockReturnValueOnce(null).mockReturnValue(marker);
    expect(await selectProfileEntry(make(null,[],{readMarker}))).toEqual({route:'blocked',reason:'observation-changed'});
    expect(await selectProfileEntry(make(null,[],{listDatabases:async()=>{throw Error('denied')}}))).toEqual({route:'blocked',reason:'inventory',retryable:true});
    expect(await selectProfileEntry(make(null,[],{listDatabases:async()=>[{}]}))).toEqual({route:'blocked',reason:'inventory',retryable:true});
    expect(await selectProfileEntry(make(null,[],{readMarker:()=>{throw Error('denied')}}))).toEqual({route:'blocked',reason:'storage',retryable:true});
    expect(await selectProfileEntry(make(marker,[],{listDatabases:async()=>{throw Error('denied')}}))).toEqual({route:'blocked',reason:'inventory'});
    const lateDenied=vi.fn().mockReturnValueOnce(null).mockImplementation(()=>{throw Error('denied')});
    expect(await selectProfileEntry(make(null,[CUTOVER_DATABASE],{readMarker:lateDenied}))).toEqual({route:'blocked',reason:'storage'});
    const signal=new AbortController();signal.abort();
    expect(await selectProfileEntry(make(null),signal.signal)).toEqual({route:'blocked',reason:'cancelled'});
  });
});
