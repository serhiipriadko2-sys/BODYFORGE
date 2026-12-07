import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {classifyReservedRecoveryBinding} from './profileReservedRecoveryBinding';
import {classifyReservedFinalization,legacyCoreMatches} from './profileReservedRecoveryFinalization';
import {finalizeReservedRecovery} from './profileRecoveryAnchorStore';
import {allowedRecoveryAnchorTransition,readRecoveryAnchor} from './profileRecoveryAnchor';
import {CUTOVER_DATABASE,CUTOVER_KEY,retirementFor,type CutoverMetadata} from './profileCutoverMetadata';
import {exportCutoverRecovery,inspectCutoverRecovery,type RecoveryBinding} from './profileCutoverRecovery';
import {freshGame} from './game';
import {STORAGE_KEY,PROFILE_BACKUP_KEY,PROFILE_REPLACEMENT_MARKER_KEY,type Profile} from './progression';
import {normalizeRawSnapshot} from './profileTransactionSnapshot';
import type {TransactionSnapshot} from './profileTransactionStore';
import type {LegacyTransactionCapture} from './profileTransactionMigration';

const origin='http://127.0.0.1:5189',generation='11111111-1111-4111-8111-111111111111';
const targetGeneration='33333333-3333-4333-8333-333333333333',reservationId='44444444-4444-4444-8444-444444444444';
const profile:Profile={profileId:'synthetic-finalization',creditedWorkoutIds:[],xp:0,coins:100,workouts:[],game:{...freshGame(),created:true}};
const primary=JSON.stringify(profile),backup=JSON.stringify(profile,null,2);
const legacy:LegacyTransactionCapture={schemaVersion:1,local:normalizeRawSnapshot([
  {key:STORAGE_KEY,raw:primary},{key:PROFILE_BACKUP_KEY,raw:backup}])!,
  durable:[],auxiliary:{avatarLook:null,appearance:null,manualSteps:null,dailyPlan:null}};
async function hash(value:unknown){
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(value)))),
    x=>x.toString(16).padStart(2,'0')).join('');
}
async function fixture(){
  const meta:CutoverMetadata={schemaVersion:1,id:'22222222-2222-4222-8222-222222222222',origin,
    sourceSha256:await hash(legacy),coreSha256:await hash({local:legacy.local,durable:legacy.durable}),phase:'active',stagedRevision:generation+':0'};
  const binding:RecoveryBinding={origin,retirement:JSON.stringify(retirementFor(meta,meta.stagedRevision))};
  const snapshot:TransactionSnapshot={revision:generation+':3',entries:normalizeRawSnapshot([
    ...legacy.local,{key:CUTOVER_KEY,raw:JSON.stringify(meta)}],'partitioned')!};
  const file=await exportCutoverRecovery({databaseName:CUTOVER_DATABASE,read:async()=>({status:'ready',snapshot})},
    snapshot.revision,binding,undefined,new Date('2026-12-01T10:00:00Z'));
  if(file.status!=='ready')throw Error(file.reason);
  const checked=await inspectCutoverRecovery(file.json,binding);
  if(checked.status!=='inspected')throw Error(checked.reason);
  const reserved=JSON.stringify({schemaVersion:1,...binding,revision:snapshot.revision,checkpointSha256:checked.summary.sha256,
    state:'reserved',reservationId,targetGeneration});
  const staged={revision:targetGeneration+':0',entries:snapshot.entries};
  const plan=classifyReservedRecoveryBinding(checked,binding,reserved,staged);
  if(plan.status!=='staged')throw Error('fixture');
  return {binding,snapshot,checked,reserved,staged,prepared:plan.after,nextRetirement:plan.nextRetirement,file};
}
const open=vi.fn(()=>{throw Error('unavailable storage')});
const databases=vi.fn(async()=>[]);
const factory={open,databases} as unknown as IDBFactory;
const lock=vi.fn(async(_name:string,_options:unknown,run:()=>unknown)=>await run());
beforeEach(()=>{
  vi.stubGlobal('location',{origin});vi.stubGlobal('indexedDB',factory);
  vi.stubGlobal('navigator',{locks:{request:lock}});open.mockClear();databases.mockClear();lock.mockClear();
});
afterEach(()=>vi.unstubAllGlobals());

describe('reserved recovery finalization evidence',()=>{
  it('finalizes only the exact prepared generation, retaining the consumed reservation',async()=>{
    const f=await fixture(),plan=await classifyReservedFinalization(f.checked,f.binding,f.reserved,f.prepared);
    if(plan.status!=='prepared')throw Error(plan.status==='blocked'?plan.reason:plan.status);
    const anchor=readRecoveryAnchor(plan.afterRaw);
    expect(anchor).toEqual({schemaVersion:1,origin,retirement:f.nextRetirement,revision:f.prepared.revision,
      state:'finalized',reservation:f.reserved,targetSha256:await hash(f.prepared)});
    expect(plan.reservationId).toBe(reservationId);
    expect(await classifyReservedFinalization(f.checked,f.binding,plan.afterRaw,f.prepared)).toEqual({...plan,status:'finalized'});
    expect(allowedRecoveryAnchorTransition(readRecoveryAnchor(f.reserved),anchor!)).toBe(false);
    expect(allowedRecoveryAnchorTransition(anchor!,readRecoveryAnchor(f.reserved)!)).toBe(false);
  });
  it('refuses staged, divergent, wrong-revision and wrong-digest targets',async()=>{
    const f=await fixture();
    expect(await classifyReservedFinalization(f.checked,f.binding,f.reserved,f.staged)).toEqual({status:'blocked',reason:'target-not-prepared'});
    const plan=await classifyReservedFinalization(f.checked,f.binding,f.reserved,f.prepared);
    if(plan.status!=='prepared')throw Error(plan.status==='blocked'?plan.reason:plan.status);
    const drift={...f.prepared,entries:f.prepared.entries.map(r=>r.key===STORAGE_KEY?{...r,raw:JSON.stringify({...profile,coins:101})}:r)};
    expect((await classifyReservedFinalization(f.checked,f.binding,f.reserved,drift)).status).toBe('blocked');
    expect((await classifyReservedFinalization(f.checked,f.binding,plan.afterRaw,{...f.prepared,revision:targetGeneration+':2'})).status).toBe('blocked');
    const forged=JSON.stringify({...JSON.parse(plan.afterRaw),targetSha256:'f'.repeat(64)});
    expect(await classifyReservedFinalization(f.checked,f.binding,forged,f.prepared)).toEqual({status:'blocked',reason:'finalization-conflict'});
  });
  it('rejects malformed, cross-lineage and recursive finalized records',async()=>{
    const f=await fixture(),plan=await classifyReservedFinalization(f.checked,f.binding,f.reserved,f.prepared);
    if(plan.status!=='prepared')throw Error(plan.status==='blocked'?plan.reason:plan.status);
    const value=JSON.parse(plan.afterRaw);
    for(const bad of [{...value,revision:generation+':1'},{...value,retirement:f.binding.retirement},
      {...value,reservation:plan.afterRaw},{...value,reservation:f.reserved+' '},{...value,targetSha256:'invalid'},
      {...value,unexpected:true}])expect(readRecoveryAnchor(JSON.stringify(bad))).toBeNull();
    expect(readRecoveryAnchor(plan.afterRaw+' ')).toBeNull();
  });
  it('checks exact legacy core while ignoring auxiliary settings only',async()=>{
    const f=await fixture();
    expect(await legacyCoreMatches(legacy,f.binding.retirement)).toBe(true);
    expect(await legacyCoreMatches({...legacy,auxiliary:{...legacy.auxiliary,appearance:'new-settings'}},f.binding.retirement)).toBe(true);
    expect(await legacyCoreMatches({...legacy,local:legacy.local.map(r=>r.key===STORAGE_KEY?{...r,raw:primary+' '}:r)},f.binding.retirement)).toBe(false);
    expect(await legacyCoreMatches({...legacy,local:[...legacy.local,{key:PROFILE_REPLACEMENT_MARKER_KEY,raw:f.binding.retirement}]},f.binding.retirement)).toBe(false);
    const aborted=new AbortController();aborted.abort();
    expect(await legacyCoreMatches(legacy,f.binding.retirement,aborted.signal)).toBe(false);
  });
  it('rejects cancelled, foreign-factory, malformed and foreign-origin requests before touching storage',async()=>{
    const f=await fixture(),a=new AbortController();a.abort();
    expect(await finalizeReservedRecovery(factory,f.file.json,f.binding,'cancel')).toEqual({status:'blocked',reason:'cancelled'});
    expect(await finalizeReservedRecovery(factory,f.file.json,f.binding,'finalize',a.signal)).toEqual({status:'blocked',reason:'cancelled'});
    expect(await finalizeReservedRecovery({} as IDBFactory,f.file.json,f.binding,'finalize')).toEqual({status:'blocked',reason:'binding'});
    expect((await finalizeReservedRecovery(factory,'{}',f.binding,'finalize')).status).toBe('blocked');
    expect(await finalizeReservedRecovery(factory,f.file.json,{...f.binding,origin:'http://127.0.0.1:5190'},'finalize')).toEqual({status:'blocked',reason:'binding'});
    expect(open).not.toHaveBeenCalled();expect(databases).not.toHaveBeenCalled();expect(lock).not.toHaveBeenCalled();
  });
});
