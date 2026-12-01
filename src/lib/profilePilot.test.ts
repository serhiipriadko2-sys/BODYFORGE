import {describe,expect,it,vi} from 'vitest';
import {PILOT_DATABASE,pilotAddressAllowed,inspectPilotIsolation,observePilot,inspectPilotFile,restorePilotFile,pilotGameplayStore,
  MAX_PILOT_FILE_BYTES,type PilotEnvironment} from './profilePilot';
import {STORAGE_KEY,PROFILE_BACKUP_KEY,addCompletedWorkout,type Profile} from './progression';
import {freshGame} from './game';
import {PROFILE_EPOCH_KEY} from './profileEpoch';
import {resultJournalEntry,type CompletedWorkoutResult} from './workoutJournal';
import {createProfileDraft,TRANSACTION_LEGACY_AUX_KEY,type RawProfileSnapshot} from './profileTransactionSnapshot';
import {exportLegacyTransfer} from './profileLegacyTransfer';
import {exportCandidateCopy} from './profileTransactionCopy';
import {recoverTransactionalProfile} from './profileTransactionOperations';
import type {LegacyTransactionCapture} from './profileTransactionMigration';
import type {PackedProfileStore} from './profilePackedAdapter';
import type {TransactionRead,TransactionSnapshot} from './profileTransactionStore';

const revision='22222222-2222-4222-8222-222222222222:0';
const sourceRevision='33333333-3333-4333-8333-333333333333:2';
const date='2026-11-25T10:00:00.000Z';
const profile:Profile={profileId:'synthetic-pilot',creditedWorkoutIds:[],xp:0,coins:100,workouts:[],game:{...freshGame(),created:true}};
const done:CompletedWorkoutResult={schemaVersion:1,profileId:profile.profileId!,sessionId:'pilot-paid',mode:'training',
  floor:null,durationMs:65000,finishedAt:date,repetitions:20};
const paid=addCompletedWorkout(profile,65000,new Date(date),{sessionId:done.sessionId,mode:'training'});
const original=resultJournalEntry(done)!;
const capture:LegacyTransactionCapture={schemaVersion:1,local:[{key:STORAGE_KEY,raw:JSON.stringify(paid,null,2)},
  {key:PROFILE_BACKUP_KEY,raw:JSON.stringify(profile)},{key:PROFILE_EPOCH_KEY,raw:'11111111-1111-4111-8111-111111111111'}],
  durable:[{key:original.key,raw:original.raw,baseProfileRaw:JSON.stringify(profile),state:'settled'}],
  auxiliary:{avatarLook:' {opaque\ud800 ',appearance:null,manualSteps:null,dailyPlan:null}};
const env=(extra:Partial<PilotEnvironment>={}):PilotEnvironment=>({compiled:true,secure:true,url:'http://127.0.0.1:5189/pilot',
  storage:{length:0,key:()=>null},databases:async()=>[],workers:async()=>({controlled:false,registrations:0}),...extra});
const file=(text:string)=>new Blob([text],{type:'application/json'});
async function legacyFile(captureValue=capture){
  const exported=await exportLegacyTransfer(captureValue,captureValue,undefined,new Date(date));
  if(exported.status!=='ready')throw Error('fixture export failed');
  return exported;
}
function target(initial:TransactionRead={status:'uninitialized'}){
  let state=initial;
  const read=vi.fn<PackedProfileStore['read']>(async()=>state);
  const initialize=vi.fn<PackedProfileStore['initialize']>(async()=>({status:'unavailable',reason:'invalid-operation'}));
  const seed=(entries:RawProfileSnapshot)=>{
    if(state.status==='ready')return {status:'conflict' as const,revision:state.snapshot.revision};
    state={status:'ready',snapshot:{revision,entries}};
    return {status:'committed' as const,revision,changed:true,value:null};
  };
  const initializeCopy=vi.fn<PackedProfileStore['initializeCopy']>(async plan=>seed(plan.entries));
  const initializeMigration=vi.fn<PackedProfileStore['initializeMigration']>(async plan=>seed(plan.entries));
  const store={databaseName:PILOT_DATABASE,encoding:'packed-row-v1',layout:'partitioned',read,initialize,initializeCopy,initializeMigration,
    async applyHandoverSeal(){return {status:'unavailable' as const,reason:'invalid-operation' as const}},
    async initializeHandover(){return {status:'unavailable' as const,reason:'invalid-operation' as const}},
    async initializeHandoverReservation(){return {status:'unavailable' as const,reason:'invalid-operation' as const}},
    async applyHandoverActivation(){return {status:'unavailable' as const,reason:'invalid-operation' as const}},
    async initializeCutover(){return {status:'unavailable' as const,reason:'invalid-operation' as const}},
    async applyCutoverActivation(){return {status:'unavailable' as const,reason:'invalid-operation' as const}},
    async transact<T>(_expected:string,action:Parameters<PackedProfileStore['transact']>[1]){
      if(state.status!=='ready')return {status:'uninitialized' as const};
      try{
        const draft=createProfileDraft(state.snapshot.entries,'partitioned'),result=action(draft);
        if(!result.commit)return {status:'rejected' as const,revision,value:result.value as T};
        state={status:'ready',snapshot:{revision,entries:draft.snapshot()}};
        return {status:'committed' as const,revision,changed:true,value:result.value as T};
      }catch{return {status:'unavailable' as const,reason:'invalid-operation' as const}}
    }
  } as PackedProfileStore;
  return {store,read,initialize,initializeCopy,initializeMigration,state:()=>state};
}
describe('compiled pilot origin and storage boundary',()=>{
  it('accepts only the explicit compiled loopback URL and no query or hash',()=>{
    expect(pilotAddressAllowed(true,true,'http://127.0.0.1:5189/pilot')).toBe(true);
    for(const url of ['http://127.0.0.1:5189/','http://127.0.0.1:5189/pilot?copy=1','http://127.0.0.1:5189/pilot#x',
      'http://localhost:5189/pilot','https://127.0.0.1:5189/pilot','https://example.com/pilot','http://127.0.0.1/pilot',
      'http://user@127.0.0.1:5189/pilot','http://127.0.0.1:5189/pilot/','not a URL']){
      expect(pilotAddressAllowed(true,true,url)).toBe(false);
    }
    expect(pilotAddressAllowed(false,true,env().url)).toBe(false);
    expect(pilotAddressAllowed(true,false,env().url)).toBe(false);
  });
  it('blocks worker registrations, old wallet keys, foreign databases, and unavailable inventory before reading the destination',async()=>{
    const f=target();
    for(const e of [env({workers:async()=>({controlled:true,registrations:0})}),env({workers:async()=>({controlled:false,registrations:1})}),
      env({storage:{length:1,key:()=>STORAGE_KEY}}),env({databases:async()=>[{name:'bodyforge:durable-results:v1'}]}),
      env({databases:async()=>[{name:'unknown'}]}),env({databases:async()=>{throw Error('denied')}}),
      env({storage:{length:1,key:()=>null}}),env({compiled:false})]){
      expect((await observePilot(f.store,e)).status).toBe('blocked');
    }
    expect(f.read).not.toHaveBeenCalled();expect(f.initialize).not.toHaveBeenCalled();
    expect(await inspectPilotIsolation(env({storage:{length:1,key:()=> 'bodyforge:appearance:v1'}}))).toEqual({status:'isolated',databasePresent:false});
  });
  it('requires explicit file import for absent storage, but never initializes existing empty or walletless databases',async()=>{
    const absent=target();
    expect(await observePilot(absent.store,env())).toEqual({status:'import'});
    expect(await observePilot(absent.store,env({databases:async()=>[{name:PILOT_DATABASE}]}))).toEqual({status:'blocked',reason:'existing-empty'});
    expect(absent.initialize).not.toHaveBeenCalled();
    const empty=target({status:'ready',snapshot:{revision,entries:[]}});
    expect(await observePilot(empty.store,env({databases:async()=>[{name:PILOT_DATABASE}]}))).toEqual({status:'blocked',reason:'missing-wallet'});
    const bad=target({status:'unavailable',reason:'invalid-record'});
    expect(await observePilot(bad.store,env())).toEqual({status:'blocked',reason:'invalid-record'});
    const recovery=target({status:'ready',snapshot:{revision,entries:[{key:PROFILE_BACKUP_KEY,raw:'{opaque'}]}});
    expect(await observePilot(recovery.store,env())).toEqual({status:'open',revision});
  });
  it('does not allow empty gameplay or removal of the last wallet original',async()=>{
    const f=target(),guard=pilotGameplayStore(f.store);
    expect(await guard.read()).toEqual({status:'unavailable',reason:'invalid-record'});
    expect((await guard.initialize([])).status).toBe('unavailable');
    expect(f.initialize).not.toHaveBeenCalled();
    const present=target({status:'ready',snapshot:{revision,entries:[{key:STORAGE_KEY,raw:JSON.stringify(profile)}]}});
    const gameplay=pilotGameplayStore(present.store),before=present.state();
    expect((await gameplay.read()).status).toBe('ready');
    expect(await recoverTransactionalProfile(gameplay,revision,'empty')).toEqual({status:'unavailable',reason:'invalid-operation'});
    expect(present.state()).toEqual(before);
    expect((await gameplay.transact(revision,d=>{d.removeItem(STORAGE_KEY);return {commit:true,value:null}})).status).toBe('unavailable');
    expect(present.state()).toEqual(before);
    expect((await gameplay.transact(revision,d=>{d.setItem(STORAGE_KEY,JSON.stringify({...profile,coins:101}));return {commit:true,value:null}})).status).toBe('committed');
  });
});
describe('compiled pilot explicit import',()=>{
  it('retains the exact legacy file and settings archive without opening an empty profile',async()=>{
    const legacy=await legacyFile(),inspection=await inspectPilotFile(file(legacy.json));
    expect(inspection.status).toBe('planned');if(inspection.status!=='planned')throw Error('fixture plan');
    expect(inspection.plan.kind).toBe('legacy');
    const f=target();expect(await restorePilotFile(f.store,env(),inspection.plan,'cancel')).toEqual({status:'cancelled'});
    expect(await restorePilotFile(f.store,env(),{...inspection.plan},'copy')).toEqual({status:'invalid-plan'});
    expect(f.initializeMigration).not.toHaveBeenCalled();
    expect(await restorePilotFile(f.store,env(),inspection.plan,'copy')).toEqual({status:'verified',revision});
    const read=f.state();if(read.status!=='ready')throw Error('missing');
    const metadata=read.snapshot.entries.find(row=>row.key===TRANSACTION_LEGACY_AUX_KEY)!;
    expect(JSON.parse(metadata.raw).auxiliary).toEqual(capture.auxiliary);
    expect(read.snapshot.entries.find(row=>row.key===STORAGE_KEY)?.raw).toBe(capture.local[0].raw);
    expect(await observePilot(f.store,env({databases:async()=>[{name:PILOT_DATABASE}]}))).toEqual({status:'open',revision});
    expect(await restorePilotFile(f.store,env(),inspection.plan,'copy')).toEqual({status:'blocked'});
    expect(f.initializeMigration).toHaveBeenCalledTimes(1);
  });
  it('copies a candidate file with a new generation and exact readback',async()=>{
    const legacy=await inspectPilotFile(file((await legacyFile()).json));
    if(legacy.status!=='planned'||legacy.plan.kind!=='legacy')throw Error('fixture');
    const snapshot:TransactionSnapshot={revision:sourceRevision,entries:legacy.plan.plan.migration.entries};
    const origin=target({status:'ready',snapshot});
    const copy=await exportCandidateCopy(origin.store,sourceRevision);
    if(copy.status!=='ready')throw Error('fixture');
    const result=await inspectPilotFile(file(copy.json));
    if(result.status!=='planned'||result.plan.kind!=='candidate')throw Error('candidate fixture');
    const f=target();
    expect(await restorePilotFile(f.store,env(),result.plan,'copy')).toEqual({status:'verified',revision});
    expect(f.state()).toEqual({status:'ready',snapshot:{revision,entries:snapshot.entries}});
    expect(origin.state()).toEqual({status:'ready',snapshot});
  });
  it('rejects tampered, unresolved, invalid UTF-8, length mismatch and oversize inputs',async()=>{
    const legacy=await legacyFile();
    expect(await inspectPilotFile(file(JSON.stringify({...JSON.parse(legacy.json),sha256:'0'.repeat(64)})))).toEqual({status:'blocked',reason:'digest-mismatch'});
    const active={...capture,durable:[{...capture.durable[0],state:'active' as const}]};
    expect((await inspectPilotFile(file((await legacyFile(active)).json))).status).toBe('evidence-only');
    expect((await inspectPilotFile(new Blob([new Uint8Array([0xc3,0x28])]))).status).toBe('blocked');
    const read=vi.fn(async()=>new ArrayBuffer(1));
    expect((await inspectPilotFile({size:MAX_PILOT_FILE_BYTES+1,arrayBuffer:read})).status).toBe('blocked');
    expect(read).not.toHaveBeenCalled();
    expect(await inspectPilotFile({size:2,arrayBuffer:read})).toEqual({status:'blocked',reason:'read'});
    const abort=new AbortController();abort.abort();
    expect(await inspectPilotFile({size:1,arrayBuffer:read},abort.signal)).toEqual({status:'blocked',reason:'cancelled'});
  });
  it('rechecks isolation before a confirmed write and does not retry unknown readback',async()=>{
    const result=await inspectPilotFile(file((await legacyFile()).json));
    if(result.status!=='planned')throw Error('fixture');
    const f=target();
    expect(await restorePilotFile(f.store,env({workers:async()=>({controlled:true,registrations:1})}),result.plan,'copy')).toEqual({status:'blocked'});
    expect(f.initializeMigration).not.toHaveBeenCalled();
    f.read.mockResolvedValueOnce({status:'uninitialized'}).mockResolvedValueOnce({status:'unavailable',reason:'readback'});
    expect(await restorePilotFile(f.store,env(),result.plan,'copy')).toEqual({status:'unconfirmed'});
    expect(f.initializeMigration).toHaveBeenCalledTimes(1);
    expect(f.state().status).toBe('ready');
  });
});
