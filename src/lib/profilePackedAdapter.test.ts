import {describe,expect,it,vi} from 'vitest';
import {STORAGE_KEY,PROFILE_BACKUP_KEY} from './progression';
import {createProfileDraft,normalizeRawSnapshot,sameRawSnapshot,TRANSACTION_EVIDENCE_PREFIX,type RawProfileSnapshot} from './profileTransactionSnapshot';
import {wrapPackedProfileStore} from './profilePackedAdapter';
import type {ExperimentalProfileStore,DraftDecision,TransactionResult} from './profileTransactionStore';
import type {WorkoutJournalPort} from './workoutJournal';

const snapshot=(raw:string):RawProfileSnapshot=>normalizeRawSnapshot([{key:STORAGE_KEY,raw}],'partitioned')!;
function fixture(){
  let entries:RawProfileSnapshot=[],exists=false,sequence=0;
  let beforeWrite:(()=>void)|null=null;
  const revision=()=> 'test:'+sequence;
  const seed=vi.fn(async(rows:RawProfileSnapshot):Promise<TransactionResult<null>>=>{
    if(exists)return {status:'conflict',revision:revision()};
    entries=rows;exists=true;
    return {status:'committed',revision:revision(),changed:true,value:null};
  });
  const backing:ExperimentalProfileStore={
    databaseName:'test-only',
    async read(){return exists?{status:'ready',snapshot:{revision:revision(),entries}}:{status:'uninitialized'}},
    async initialize(){throw Error('Use authorized seed')},
    async initializeMigration(){throw Error('Not used')},
    async transact<T>(expected:string,operation:(p:WorkoutJournalPort)=>DraftDecision<T>):Promise<TransactionResult<T>>{
      beforeWrite?.();beforeWrite=null;
      if(expected!==revision())return {status:'conflict',revision:revision()};
      const draft=createProfileDraft(entries,'partitioned'),out=operation(draft);
      if(!out.commit)return {status:'rejected',revision:revision(),value:out.value};
      const next=draft.snapshot(),changed=!sameRawSnapshot(entries,next);
      if(changed){sequence++;entries=next}
      return {status:'committed',revision:revision(),changed,value:out.value};
    }
  };
  return {store:wrapPackedProfileStore(backing,seed),seed,physical:()=>entries,revision,
    beforeWrite:(hook:()=>void)=>{beforeWrite=hook},
    tamper:(raw:string,advance=false)=>{entries=snapshot(raw);if(advance)sequence++}};
}
describe('packed store adapter transaction fence',()=>{
  it('commits exact logical rows, preserves unchanged physical originals and rejects reinitialization',async()=>{
    const f=fixture(),original='x'.repeat(4000);
    expect(await f.store.read()).toEqual({status:'uninitialized'});
    expect((await f.store.initialize(snapshot(original))).status).toBe('committed');
    const packed=f.physical()[0].raw;
    expect(packed.startsWith('g:')).toBe(true);
    expect((await f.store.initialize(snapshot('other'))).status).toBe('conflict');
    const result=await f.store.transact(f.revision(),draft=>{
      expect(draft.getItem(STORAGE_KEY)).toBe(original);
      draft.setItem(PROFILE_BACKUP_KEY,'opaque\ud800');
      return {commit:true,value:42};
    });
    expect(result).toMatchObject({status:'committed',changed:true,value:42});
    expect(f.physical()[0].raw).toBe(packed);
    expect(await f.store.read()).toEqual({status:'ready',snapshot:{revision:f.revision(),
      entries:[{key:STORAGE_KEY,raw:original},{key:PROFILE_BACKUP_KEY,raw:'opaque\ud800'}]}});
    const before=f.physical();
    expect(await f.store.transact(f.revision(),()=>({commit:true,value:'same'}))).toMatchObject({status:'committed',changed:false});
    expect(f.physical()).toBe(before);
  });
  it('never sends an unauthorized, malformed or cancelled seed to the physical store',async()=>{
    const f=fixture(),abort=new AbortController();abort.abort();
    expect(await f.store.initialize([{key:TRANSACTION_EVIDENCE_PREFIX+'forged',raw:'x'}])).toMatchObject({status:'unavailable'});
    expect(await f.store.initialize([{key:'unrelated',raw:'x'}])).toMatchObject({status:'unavailable'});
    expect(await f.store.initialize(snapshot('x'),abort.signal)).toEqual({status:'unavailable',reason:'cancelled-or-unknown'});
    expect(f.seed).not.toHaveBeenCalled();
    expect(await f.store.read()).toEqual({status:'uninitialized'});
  });
  it('fences exact physical changes even if the revision is unchanged',async()=>{
    const f=fixture();await f.store.initialize(snapshot('old'));
    f.beforeWrite(()=>f.tamper('r:bad'));
    expect(await f.store.transact(f.revision(),p=>{p.setItem(STORAGE_KEY,'next');return {commit:true,value:null}}))
      .toEqual({status:'unavailable',reason:'readback'});
    expect(f.physical()).toEqual(snapshot('r:bad'));
    expect(f.revision()).toBe('test:0');
  });
  it('does not rebase a speculative draft after another committed revision',async()=>{
    const f=fixture();await f.store.initialize(snapshot('old'));
    f.beforeWrite(()=>f.tamper('r:other',true));
    const operation=vi.fn((p:WorkoutJournalPort)=>{p.setItem(STORAGE_KEY,'next');return {commit:true,value:null}});
    expect(await f.store.transact('test:0',operation)).toEqual({status:'conflict',revision:'test:1'});
    expect(operation).toHaveBeenCalledTimes(1);
    expect(f.physical()).toEqual(snapshot('r:other'));
    expect(await f.store.transact('test:0',operation)).toEqual({status:'conflict',revision:'test:1'});
    expect(operation).toHaveBeenCalledTimes(1);
  });
  it('rejects corrupt physical originals and cancellation during speculative work without a write',async()=>{
    const f=fixture();await f.store.initialize(snapshot('old'));
    const abort=new AbortController();
    const before=f.physical();
    expect(await f.store.transact(f.revision(),p=>{
      p.setItem(STORAGE_KEY,'x'.repeat(10000));abort.abort();return {commit:true,value:null};
    },abort.signal)).toEqual({status:'unavailable',reason:'cancelled-or-unknown'});
    expect(f.physical()).toBe(before);
    f.tamper('g:1024:AAAA');
    const operation=vi.fn(()=>({commit:true,value:null}));
    expect(await f.store.read()).toEqual({status:'unavailable',reason:'invalid-record'});
    expect(await f.store.transact(f.revision(),operation)).toEqual({status:'unavailable',reason:'invalid-record'});
    expect(operation).not.toHaveBeenCalled();
    expect(f.physical()).toEqual(snapshot('g:1024:AAAA'));
  });
  it('captures the synchronous commit decision before asynchronous packing',async()=>{
    const f=fixture();await f.store.initialize(snapshot('old'));
    const decision={commit:false,value:'rejected'};
    const result=await f.store.transact(f.revision(),p=>{
      p.setItem(STORAGE_KEY,'not permitted');
      queueMicrotask(()=>{decision.commit=true;decision.value='mutated'});
      return decision;
    });
    expect(result).toMatchObject({status:'rejected',value:'rejected'});
    expect(f.physical()).toEqual(snapshot('r:old'));
  });
});
