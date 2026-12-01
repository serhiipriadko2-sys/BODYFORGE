import {describe,expect,it,vi} from 'vitest';
import {CUTOVER_DATABASE,CUTOVER_KEY,readCutoverMetadata,readLegacyRetirement} from './profileCutoverMetadata';
import {activateCutover,observeCutover,stageCutover,cutoverGameplayStore,cutoverData,planCutoverSeed,type CutoverPort} from './profileCutover';
import {cutoverAddressAllowed} from './profileCutoverBrowser';
import {wrapPackedProfileStore} from './profilePackedAdapter';
import {createProfileDraft,normalizeRawSnapshot,sameRawSnapshot,type RawProfileSnapshot} from './profileTransactionSnapshot';
import {PROFILE_REPLACEMENT_MARKER_KEY,STORAGE_KEY,PROFILE_BACKUP_KEY,addCompletedWorkout,loadProfileState,saveProfile,type Profile} from './progression';
import {PROFILE_EPOCH_KEY} from './profileEpoch';
import {freshGame} from './game';
import {resultJournalEntry,type CompletedWorkoutResult,type WorkoutJournalPort} from './workoutJournal';
import {saveTransactionalProfile} from './profileTransactionOperations';
import {exportCandidateCopy} from './profileTransactionCopy';
import type {LegacyTransactionCapture} from './profileTransactionMigration';
import type {ExperimentalProfileStore,DraftDecision,TransactionResult} from './profileTransactionStore';

const origin='http://127.0.0.1:5189',generation='22222222-2222-4222-8222-222222222222';
const player:Profile={profileId:'synthetic-cutover',creditedWorkoutIds:[],xp:0,coins:100,workouts:[],game:{...freshGame(),created:true}};
const completed:CompletedWorkoutResult={schemaVersion:1,profileId:player.profileId!,sessionId:'paid-1',mode:'training',
  floor:null,durationMs:65000,finishedAt:'2026-11-25T10:00:00.000Z',repetitions:20};
const paid=addCompletedWorkout(player,65000,new Date(completed.finishedAt),{sessionId:completed.sessionId,mode:'training'});
const result=resultJournalEntry(completed)!;
const fixtureCapture:LegacyTransactionCapture={schemaVersion:1,local:normalizeRawSnapshot([
  {key:STORAGE_KEY,raw:JSON.stringify(paid,null,2)},{key:PROFILE_BACKUP_KEY,raw:JSON.stringify(player)},
  {key:PROFILE_EPOCH_KEY,raw:'11111111-1111-4111-8111-111111111111'}])!,
  durable:[{key:result.key,raw:result.raw,baseProfileRaw:JSON.stringify(player),state:'settled'}],
  auxiliary:{avatarLook:' {opaque\ud800 ',appearance:null,manualSteps:null,dailyPlan:null}};
function fixture(){
  let physical:RawProfileSnapshot=[],exists=false,sequence=0,marker:string|null=null,capture=structuredClone(fixtureCapture),captureCount=0;
  let nextCapture:(()=>void)|null=null;
  const revision=()=>generation+':'+sequence;
  const seed=vi.fn(async(rows:RawProfileSnapshot):Promise<TransactionResult<null>>=>{
    if(exists)return {status:'conflict',revision:revision()};
    physical=rows;exists=true;
    return {status:'committed',revision:revision(),changed:true,value:null};
  });
  const backing:ExperimentalProfileStore={databaseName:CUTOVER_DATABASE,
    async read(){return exists?{status:'ready',snapshot:{revision:revision(),entries:physical}}:{status:'uninitialized'}},
    async initialize(){throw Error('Use authorized seed')},async initializeMigration(){throw Error('Not used')},
    async transact<T>(expected:string,action:(draft:WorkoutJournalPort)=>DraftDecision<T>):Promise<TransactionResult<T>>{
      if(expected!==revision())return {status:'conflict',revision:revision()};
      const draft=createProfileDraft(physical,'partitioned'),out=action(draft);
      if(!out.commit)return {status:'rejected',revision:revision(),value:out.value};
      const next=draft.snapshot(),changed=!sameRawSnapshot(physical,next);
      if(changed){physical=next;sequence++}
      return {status:'committed',revision:revision(),changed,value:out.value};
    }};
  const store=wrapPackedProfileStore(backing,seed,origin);
  const writeMarker=vi.fn((raw:string)=>{if(marker!==null)return false;marker=raw;return true});
  const port:CutoverPort={origin,readMarker:()=>marker,writeMarker,inventory:async()=>exists,
    async capture(expected){captureCount++;const hook=nextCapture;nextCapture=null;hook?.();return expected===marker?structuredClone(capture):null},
    async exclusive(operation){return operation()}};
  const read=async()=>{const r=await store.read();if(r.status!=='ready')throw Error('fixture absent');return r.snapshot};
  return {store,port,read,revision,seed,writeMarker,captureCount:()=>captureCount,
    setMarker:(v:string|null)=>{marker=v},change:(coins:number)=>{capture={...capture,local:capture.local.map(r=>r.key===STORAGE_KEY?{...r,raw:JSON.stringify({...paid,coins})}:r)}},
    appearance:()=>{capture={...capture,auxiliary:{...capture.auxiliary,appearance:'new style'}}},
    lose:()=>{exists=false},onCapture:(fn:()=>void)=>{nextCapture=fn}};
}
async function stage(f:ReturnType<typeof fixture>){
  expect(await stageCutover(f.store,f.port,'stage')).toEqual({status:'verified',revision:generation+':0'});
  return f.read();
}
async function activate(f:ReturnType<typeof fixture>){
  expect(await activateCutover(f.store,f.port,generation+':0','activate')).toEqual({status:'verified',revision:generation+':1'});
  return f.read();
}
describe('same-origin cutover',()=>{
  it('only admits the dedicated compiled secure loopback path',()=>{
    expect(cutoverAddressAllowed(true,true,origin+'/cutover')).toBe(true);
    for(const url of [origin,origin+'/cutover?activate=1',origin+'/cutover#x','http://localhost:5189/cutover','https://example.com/cutover'])
      expect(cutoverAddressAllowed(true,true,url)).toBe(false);
    expect(cutoverAddressAllowed(false,true,origin+'/cutover')).toBe(false);
    expect(cutoverAddressAllowed(true,false,origin+'/cutover')).toBe(false);
  });
  it('stages exact source rows and denies all gameplay before retirement',async()=>{
    const f=fixture();
    expect(await observeCutover(f.store,f.port)).toEqual({status:'prepare'});
    expect((await stageCutover(f.store,f.port,'cancel')).status).toBe('blocked');
    expect(f.seed).not.toHaveBeenCalled();expect(f.writeMarker).not.toHaveBeenCalled();
    const before=await stage(f),raw=before.entries.find(r=>r.key===CUTOVER_KEY)!.raw;
    expect(readCutoverMetadata(raw)).toMatchObject({phase:'staged',origin});
    expect(readCutoverMetadata(' '+raw)).toBeNull();
    expect(cutoverData(before.entries).find(r=>r.key===STORAGE_KEY)?.raw).toBe(fixtureCapture.local.find(r=>r.key===STORAGE_KEY)?.raw);
    expect(cutoverData(before.entries).find(r=>r.key===PROFILE_BACKUP_KEY)?.raw).toBe(fixtureCapture.local.find(r=>r.key===PROFILE_BACKUP_KEY)?.raw);
    expect(f.port.readMarker()).toBeNull();
    expect(await observeCutover(f.store,f.port)).toEqual({status:'staged',revision:before.revision,interrupted:false});
    const op=vi.fn(()=>({commit:true,value:null}));
    expect((await f.store.transact(before.revision,op)).status).toBe('unavailable');expect(op).not.toHaveBeenCalled();
    expect((await exportCandidateCopy(f.store,before.revision)).status).toBe('blocked');
    expect((await stageCutover(f.store,f.port,'stage')).status).toBe('blocked');
    expect(await f.read()).toEqual(before);
  });
  it('blocks source change before any retirement write; cancellation or invalid marker is inert',async()=>{
    const f=fixture(),before=await stage(f);f.change(900);
    expect((await activateCutover(f.store,f.port,before.revision,'cancel')).status).toBe('blocked');
    expect(await activateCutover(f.store,f.port,before.revision,'activate')).toEqual({status:'blocked',reason:'source-changed'});
    expect(f.writeMarker).not.toHaveBeenCalled();expect(await f.read()).toEqual(before);
    f.setMarker('old interrupted replacement');
    expect(await observeCutover(f.store,f.port)).toEqual({status:'blocked',reason:'foreign-marker'});
  });
  it('keeps marker on uncertain activation; resumes only after exact re-observation',async()=>{
    const f=fixture(),staged=await stage(f);
    const original=f.store.applyCutoverActivation;
    f.store.applyCutoverActivation=async()=>({status:'unavailable',reason:'storage'});
    expect(await activateCutover(f.store,f.port,staged.revision,'activate')).toEqual({status:'blocked',reason:'activation-unconfirmed'});
    const marker=f.port.readMarker()!;
    expect(readLegacyRetirement(marker)).toMatchObject({format:'bodyforge-legacy-retired',stagedRevision:staged.revision});
    expect(await f.read()).toEqual(staged);
    expect(await observeCutover(f.store,f.port)).toEqual({status:'staged',revision:staged.revision,interrupted:true});
    f.store.applyCutoverActivation=original;
    const active=await activate(f);
    expect(cutoverData(active.entries)).toEqual(cutoverData(staged.entries));
    expect(f.port.readMarker()).toBe(marker);expect(f.writeMarker).toHaveBeenCalledTimes(1);
    expect(await observeCutover(f.store,f.port)).toEqual({status:'active',revision:active.revision,retirement:marker});
    const old=createProfileDraft([...fixtureCapture.local,{key:PROFILE_REPLACEMENT_MARKER_KEY,raw:marker}]);
    expect(loadProfileState(old).status).toBe('unavailable');
    expect(saveProfile({...paid,coins:999},{expectedRaw:fixtureCapture.local.find(r=>r.key===STORAGE_KEY)!.raw},old).status).toBe('unavailable');
  });
  it('retains the staged copy and retirement when legacy data changes during the retirement gap',async()=>{
    const f=fixture(),staged=await stage(f),original=f.port.writeMarker;
    f.port.writeMarker=(raw)=>{const written=original(raw);f.change(900);return written};
    expect(await activateCutover(f.store,f.port,staged.revision,'activate')).toEqual({status:'blocked',reason:'retired-needs-review'});
    expect(readLegacyRetirement(f.port.readMarker()!)).not.toBeNull();
    expect(await f.read()).toEqual(staged);
    expect(await observeCutover(f.store,f.port)).toEqual({status:'staged',revision:staged.revision,interrupted:true});
    expect(await activateCutover(f.store,f.port,staged.revision,'activate')).toEqual({status:'blocked',reason:'source-changed'});
    expect(await f.read()).toEqual(staged);
  });
  it('authorizes only the new wallet, conflicts stale writers, detects legacy divergence and never falls back',async()=>{
    const f=fixture();await stage(f);const active=await activate(f),marker=f.port.readMarker()!;
    const gameplay=cutoverGameplayStore(f.store,f.port,marker);
    expect((await gameplay.read()).status).toBe('ready');
    const write=await saveTransactionalProfile(gameplay,active.revision,{...paid,coins:145});
    expect(write.status).toBe('committed');
    expect((await saveTransactionalProfile(gameplay,active.revision,{...paid,coins:900})).status).toBe('conflict');
    const next=await f.read();
    expect(loadProfileState(createProfileDraft(next.entries,'partitioned')).profile.coins).toBe(145);
    expect((await f.store.transact(next.revision,d=>{d.removeItem(CUTOVER_KEY);return {commit:true,value:null}})).status).toBe('unavailable');
    f.appearance();expect((await observeCutover(f.store,f.port)).status).toBe('active');
    f.change(900);expect(await observeCutover(f.store,f.port)).toEqual({status:'blocked',reason:'legacy-drift'});
    expect(await f.read()).toEqual(next);
    f.setMarker(null);expect(await observeCutover(f.store,f.port)).toEqual({status:'blocked',reason:'retirement-missing'});
    expect((await gameplay.read()).status).toBe('unavailable');
    expect((await saveTransactionalProfile(gameplay,next.revision,{...paid,coins:200})).status).toBe('unavailable');
    expect(await f.read()).toEqual(next);
    f.setMarker(marker);f.lose();
    expect(await observeCutover(f.store,f.port)).toEqual({status:'blocked',reason:'missing-target'});
    expect((await gameplay.read()).status).toBe('unavailable');
  });
  it.each([null,false])('blocks a mounted route when the authority inventory is %s',async observation=>{
    const f=fixture();await stage(f);const active=await activate(f),marker=f.port.readMarker()!;
    const gameplay=cutoverGameplayStore(f.store,f.port,marker);
    expect((await gameplay.read()).status).toBe('ready');
    f.port.inventory=vi.fn(async()=>observation);
    const operation=vi.fn((draft:WorkoutJournalPort)=>{
      draft.setItem(STORAGE_KEY,JSON.stringify({...paid,coins:900}));
      return {commit:true,value:null};
    });
    const attempted=await gameplay.transact(active.revision,operation);
    expect(attempted.status).toBe('unavailable');
    expect(operation).not.toHaveBeenCalled();
    expect((await gameplay.read()).status).toBe('unavailable');
    expect(await f.read()).toEqual(active);
    expect(f.port.readMarker()).toBe(marker);
  });
  it('refuses inventory rejection, cancellation and a changed marker before opening a draft',async()=>{
    const f=fixture();await stage(f);const active=await activate(f),marker=f.port.readMarker()!;
    const gameplay=cutoverGameplayStore(f.store,f.port,marker);
    const operation=vi.fn(()=>({commit:true,value:null}));
    f.port.inventory=vi.fn(async()=>{throw Error('inventory unavailable')});
    expect((await gameplay.transact(active.revision,operation)).status).toBe('unavailable');
    expect((await gameplay.read()).status).toBe('unavailable');
    const controller=new AbortController();
    f.port.inventory=vi.fn(async()=>{controller.abort();return true});
    expect((await gameplay.transact(active.revision,operation,controller.signal)).status).toBe('unavailable');
    f.port.inventory=vi.fn(async()=>{f.setMarker(null);return true});
    expect((await gameplay.transact(active.revision,operation)).status).toBe('unavailable');
    expect(operation).not.toHaveBeenCalled();
    expect(await f.read()).toEqual(active);
    f.setMarker(marker);f.port.inventory=async()=>true;
    expect((await gameplay.read()).status).toBe('ready');
    expect((await saveTransactionalProfile(gameplay,active.revision,{...paid,coins:145})).status).toBe('committed');
  });

  it('does not seed when inventory becomes unavailable during source capture',async()=>{
    const f=fixture();
    f.onCapture(()=>{f.port.inventory=async()=>null});
    expect(await stageCutover(f.store,f.port,'stage')).toEqual({status:'blocked',reason:'inventory'});
    expect(f.seed).not.toHaveBeenCalled();expect(f.writeMarker).not.toHaveBeenCalled();
    expect((await f.store.read()).status).toBe('uninitialized');
  });
  it('does not retire when inventory changes during activation verification',async()=>{
    const f=fixture(),staged=await stage(f);
    f.onCapture(()=>{f.port.inventory=async()=>null});
    expect(await activateCutover(f.store,f.port,staged.revision,'activate')).toEqual({status:'blocked',reason:'inventory'});
    expect(f.writeMarker).not.toHaveBeenCalled();expect(f.port.readMarker()).toBeNull();
    expect(await f.read()).toEqual(staged);
  });
  it('retains the staged copy and retirement when inventory changes after marker write',async()=>{
    const f=fixture(),staged=await stage(f),write=f.port.writeMarker;
    f.port.writeMarker=raw=>{const ok=write(raw);f.port.inventory=async()=>null;return ok};
    expect(await activateCutover(f.store,f.port,staged.revision,'activate')).toEqual({status:'blocked',reason:'retired-needs-review'});
    const marker=f.port.readMarker();expect(marker).not.toBeNull();
    expect(await f.read()).toEqual(staged);
    f.port.inventory=async()=>true;
    expect((await activateCutover(f.store,f.port,staged.revision,'activate')).status).toBe('verified');
    expect(f.port.readMarker()).toBe(marker);expect(f.writeMarker).toHaveBeenCalledTimes(1);
  });
  it('does not announce an active route after inventory becomes unavailable during capture',async()=>{
    const f=fixture();await stage(f);const active=await activate(f);
    f.onCapture(()=>{f.port.inventory=async()=>null});
    expect(await observeCutover(f.store,f.port)).toEqual({status:'blocked',reason:'inventory'});
    expect(await f.read()).toEqual(active);
  });
  it('does not announce a staged route after inventory changes during the target read',async()=>{
    const f=fixture(),staged=await stage(f),read=f.store.read;
    f.store.read=async signal=>{const r=await read(signal);f.port.inventory=async()=>null;return r};
    expect(await observeCutover(f.store,f.port)).toEqual({status:'blocked',reason:'inventory'});
    expect(await f.read()).toEqual(staged);
  });
  it('retains a committed seed but refuses to acknowledge it under changed inventory',async()=>{
    const f=fixture(),initialize=f.store.initializeCutover;
    f.store.initializeCutover=async(plan,signal)=>{const r=await initialize(plan,signal);f.port.inventory=async()=>null;return r};
    expect(await stageCutover(f.store,f.port,'stage')).toEqual({status:'blocked',reason:'stage-unconfirmed'});
    expect(f.port.readMarker()).toBeNull();expect(f.seed).toHaveBeenCalledTimes(1);
    const staged=await f.read();expect(staged.revision).toBe(generation+':0');
    f.port.inventory=async()=>true;
    expect(await observeCutover(f.store,f.port)).toEqual({status:'staged',revision:staged.revision,interrupted:false});
  });
  it('retains a committed activation but refuses to acknowledge it under changed inventory',async()=>{
    const f=fixture(),staged=await stage(f),apply=f.store.applyCutoverActivation;
    f.store.applyCutoverActivation=async plan=>{const r=await apply(plan);f.port.inventory=async()=>null;return r};
    expect(await activateCutover(f.store,f.port,staged.revision,'activate')).toEqual({status:'blocked',reason:'activation-unconfirmed'});
    const marker=f.port.readMarker(),active=await f.read();
    expect(marker).not.toBeNull();expect(active.revision).toBe(generation+':1');
    expect(cutoverData(active.entries)).toEqual(cutoverData(staged.entries));
    f.port.inventory=async()=>true;
    expect(await observeCutover(f.store,f.port)).toEqual({status:'active',revision:active.revision,retirement:marker});
  });

  it('rejects forged seed plans, foreign origins, unstable snapshots and pending replacement',async()=>{
    const f=fixture(),plan=await planCutoverSeed(fixtureCapture,fixtureCapture,origin);
    if(plan.status!=='planned')throw Error('fixture plan');
    expect((await f.store.initializeCutover({...plan.plan})).status).toBe('unavailable');
    expect((await f.store.initialize(plan.plan.entries)).status).toBe('unavailable');
    expect((await planCutoverSeed(fixtureCapture,fixtureCapture,'https://example.com')).status).toBe('blocked');
    const bad={...fixtureCapture,local:[...fixtureCapture.local,{key:PROFILE_REPLACEMENT_MARKER_KEY,raw:'pending'}]};
    expect((await planCutoverSeed(bad,bad,origin)).status).toBe('blocked');
    const pending={...fixtureCapture,durable:fixtureCapture.durable.map(r=>({...r,state:'active' as const}))};
    expect((await planCutoverSeed(pending,pending,origin)).status).toBe('blocked');
    expect(f.seed).not.toHaveBeenCalled();
  });
});
