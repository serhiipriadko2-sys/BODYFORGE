import {describe,expect,it,vi} from 'vitest';
import {inspectFinalizedAdmission} from './profileFinalizedRecoveryAdmission';
import {classifyReservedRecoveryBinding} from './profileReservedRecoveryBinding';
import {classifyReservedFinalization} from './profileReservedRecoveryFinalization';
import {allowedRecoveryAnchorTransition,readRecoveryAnchor,planRecoverySeal,planRecoveryRevocation,planRecoveryReservation} from './profileRecoveryAnchor';
import {activateFinalizedRecovery} from './profileRecoveryAnchorStore';
import {CUTOVER_DATABASE,CUTOVER_KEY,retirementFor,readLegacyRetirement,cutoverAllowsGameplay,type CutoverMetadata} from './profileCutoverMetadata';
import {exportCutoverRecovery,inspectCutoverRecovery,type RecoveryBinding} from './profileCutoverRecovery';
import {freshGame} from './game';
import {STORAGE_KEY,PROFILE_BACKUP_KEY,type Profile} from './progression';
import {normalizeRawSnapshot} from './profileTransactionSnapshot';
import type {TransactionSnapshot} from './profileTransactionStore';

const origin='http://127.0.0.1:5189',generation='11111111-1111-4111-8111-111111111111';
const targetGeneration='33333333-3333-4333-8333-333333333333',reservationId='44444444-4444-4444-8444-444444444444';
const profile:Profile={profileId:'synthetic-admission',creditedWorkoutIds:[],xp:0,coins:100,workouts:[],game:{...freshGame(),created:true}};
const meta:Extract<CutoverMetadata,{phase:'active'}>={schemaVersion:1,id:'22222222-2222-4222-8222-222222222222',origin,
  sourceSha256:'a'.repeat(64),coreSha256:'b'.repeat(64),phase:'active',stagedRevision:generation+':0'};
async function file(snapshot:TransactionSnapshot,binding:RecoveryBinding,at='2026-12-01T10:00:00Z'){
  const result=await exportCutoverRecovery({databaseName:CUTOVER_DATABASE,read:async()=>({status:'ready',snapshot})},
    snapshot.revision,binding,undefined,new Date(at));
  if(result.status!=='ready')throw Error(result.reason);
  return result;
}
async function fixture(){
  const oldBinding={origin,retirement:JSON.stringify(retirementFor(meta,meta.stagedRevision))};
  const source:TransactionSnapshot={revision:generation+':3',entries:normalizeRawSnapshot([
    {key:STORAGE_KEY,raw:JSON.stringify(profile)},{key:PROFILE_BACKUP_KEY,raw:JSON.stringify(profile,null,2)},
    {key:CUTOVER_KEY,raw:JSON.stringify(meta)}],'partitioned')!};
  const original=await file(source,oldBinding);
  const old=await inspectCutoverRecovery(original.json,oldBinding);
  if(old.status!=='inspected')throw Error(old.reason);
  const reserved=JSON.stringify({schemaVersion:1,...oldBinding,revision:source.revision,checkpointSha256:old.summary.sha256,
    state:'reserved',reservationId,targetGeneration});
  const prepared=classifyReservedRecoveryBinding(old,oldBinding,reserved,{revision:targetGeneration+':0',entries:source.entries});
  if(prepared.status!=='staged')throw Error('fixture binding');
  const target=prepared.after;
  const final=await classifyReservedFinalization(old,oldBinding,reserved,target);
  if(final.status!=='prepared')throw Error('fixture finalization');
  const binding={origin,retirement:final.nextRetirement};
  const current=await file(target,binding);
  return {oldBinding,source,original,reserved,target,receipt:final.afterRaw,binding,current};
}
function drift(snapshot:TransactionSnapshot){
  return {...snapshot,entries:snapshot.entries.map(r=>r.key===STORAGE_KEY?{...r,raw:JSON.stringify({...profile,coins:999})}:r)};
}
describe('finalized recovery admission evidence',()=>{
  it('matches both exact files and pins the new lineage without granting a generic transition',async()=>{
    const f=await fixture(),r=await inspectFinalizedAdmission(f.original.json,f.current.json,f.receipt,f.binding,f.target);
    expect(r).toEqual({status:'matched',finalizedRaw:f.receipt,reservationId,binding:f.binding,snapshot:f.target,
      checkpointSha256:f.current.summary.sha256});
    if(r.status!=='matched')throw Error(r.reason);
    expect(Object.isFrozen(r)).toBe(true);
    expect(Object.isFrozen(r.snapshot)).toBe(true);
    expect(Object.isFrozen(r.snapshot.entries)).toBe(true);
    expect(Object.isFrozen(r.snapshot.entries[0])).toBe(true);
    expect(Object.isFrozen(r.binding)).toBe(true);
    const candidate=readRecoveryAnchor(JSON.stringify({schemaVersion:1,...r.binding,revision:r.snapshot.revision,
      checkpointSha256:r.checkpointSha256,activationSha256:'d'.repeat(64),state:'sealed'}));
    expect(candidate?.state).toBe('sealed');
    expect(allowedRecoveryAnchorTransition(readRecoveryAnchor(f.receipt),candidate!)).toBe(false);
  });

  it('requires a tagged recovered lineage and carries the activation digest through every ordinary anchor transition',async()=>{
    const f=await fixture(),marker=readLegacyRetirement(f.binding.retirement);
    expect(marker?.recoveryReservationId).toBe(reservationId);
    const plain={schemaVersion:1,...f.binding,revision:f.target.revision,checkpointSha256:f.current.summary.sha256};
    expect(readRecoveryAnchor(JSON.stringify({...plain,state:'sealed'}))).toBeNull();
    const activationSha256='d'.repeat(64),raw=JSON.stringify({...plain,activationSha256,state:'sealed'});
    const active=readRecoveryAnchor(raw);
    expect(active).toMatchObject({state:'sealed',activationSha256});
    expect(allowedRecoveryAnchorTransition(null,active!)).toBe(false);
    expect(allowedRecoveryAnchorTransition(readRecoveryAnchor(f.receipt),active!)).toBe(false);
    expect(await planRecoverySeal({databaseName:CUTOVER_DATABASE,read:async()=>({status:'ready',snapshot:f.target})},
      f.current.json,f.binding,null,'seal')).toEqual({status:'blocked',reason:'transition'});
    const revoked=planRecoveryRevocation(raw,'revoke');
    if(revoked.status!=='planned')throw Error(revoked.reason);
    expect(readRecoveryAnchor(revoked.plan.after)).toMatchObject({state:'revoked',activationSha256});
    const snapshot={...f.target,revision:targetGeneration+':2'};
    const fresh=await file(snapshot,f.binding);
    const next=await planRecoverySeal({databaseName:CUTOVER_DATABASE,read:async()=>({status:'ready',snapshot})},
      fresh.json,f.binding,revoked.plan.after,'seal');
    if(next.status!=='planned')throw Error(next.reason);
    expect(readRecoveryAnchor(next.plan.after)).toMatchObject({state:'sealed',activationSha256,revision:snapshot.revision});
    expect(allowedRecoveryAnchorTransition(readRecoveryAnchor(revoked.plan.after),
      readRecoveryAnchor(JSON.stringify({...JSON.parse(next.plan.after),activationSha256:'e'.repeat(64)}))!)).toBe(false);
    const reserved=await planRecoveryReservation(fresh.json,f.binding,next.plan.after,'reserve');
    if(reserved.status!=='planned')throw Error(reserved.reason);
    expect(readRecoveryAnchor(reserved.plan.after)).toMatchObject({state:'reserved',activationSha256});
    expect(readRecoveryAnchor(JSON.stringify({...JSON.parse(f.reserved),activationSha256}))).toBeNull();
  });
  it('does not allow a historical untagged packed adapter to write a recovered generation',async()=>{
    const f=await fixture(),raw=f.target.entries.find(r=>r.key===CUTOVER_KEY)!.raw;
    expect(cutoverAllowsGameplay(raw,CUTOVER_DATABASE,origin)).toBe(false);
    expect(cutoverAllowsGameplay(raw,CUTOVER_DATABASE,origin,true)).toBe(true);
    expect(cutoverAllowsGameplay(JSON.stringify(meta),CUTOVER_DATABASE,origin)).toBe(true);
  });
  it('rejects cancelled activation and a forged receipt before touching storage',async()=>{
    const f=await fixture(),open=vi.fn(()=>{throw Error('must not open storage')});
    const factory={open} as unknown as IDBFactory;
    vi.stubGlobal('indexedDB',factory);vi.stubGlobal('location',{origin});
    try{
      expect(await activateFinalizedRecovery(factory,f.original.json,f.current.json,f.receipt,f.binding,'cancel'))
        .toEqual({status:'blocked',reason:'cancelled'});
      const abort=new AbortController();abort.abort();
      expect(await activateFinalizedRecovery(factory,f.original.json,f.current.json,f.receipt,f.binding,'activate',abort.signal))
        .toEqual({status:'blocked',reason:'cancelled'});
      expect(await activateFinalizedRecovery(factory,f.original.json,f.current.json,f.reserved,f.binding,'activate'))
        .toEqual({status:'blocked',reason:'binding'});
      expect(open).not.toHaveBeenCalled();
    }finally{vi.unstubAllGlobals()}
  });

  it('refuses old files even when their content represents the same wallet',async()=>{
    const f=await fixture();
    expect(await inspectFinalizedAdmission(f.original.json,f.original.json,f.receipt,f.binding,f.target))
      .toEqual({status:'blocked',reason:'current-binding'});
    const differentOriginal=await file(f.source,f.oldBinding,'2026-12-01T10:01:00Z');
    expect(await inspectFinalizedAdmission(differentOriginal.json,f.current.json,f.receipt,f.binding,f.target))
      .toEqual({status:'blocked',reason:'finalization-conflict'});
  });
  it('does not use wall clock ordering to establish checkpoint freshness',async()=>{
    const f=await fixture(),early=await file(f.target,f.binding,'2025-01-01T00:00:00Z');
    expect(await inspectFinalizedAdmission(f.original.json,early.json,f.receipt,f.binding,f.target))
      .toMatchObject({status:'matched',checkpointSha256:early.summary.sha256});
  });
  it('refuses a reserved, malformed or wrong-lineage receipt',async()=>{
    const f=await fixture();
    for(const raw of [f.reserved,f.receipt+' ',JSON.stringify({...JSON.parse(f.receipt),targetSha256:'x'})])
      expect(await inspectFinalizedAdmission(f.original.json,f.current.json,raw,f.binding,f.target))
        .toEqual({status:'blocked',reason:'finalization'});
    expect(await inspectFinalizedAdmission(f.original.json,f.current.json,f.receipt,f.oldBinding,f.target))
      .toEqual({status:'blocked',reason:'finalization'});
    const forged=JSON.stringify({...JSON.parse(f.receipt),targetSha256:'f'.repeat(64)});
    expect(await inspectFinalizedAdmission(f.original.json,f.current.json,forged,f.binding,f.target))
      .toEqual({status:'blocked',reason:'finalization-conflict'});
  });
  it('refuses a different generation, revision, or same-revision byte drift',async()=>{
    const f=await fixture();
    for(const revision of [f.source.revision,targetGeneration+':0',targetGeneration+':2'])
      expect(await inspectFinalizedAdmission(f.original.json,f.current.json,f.receipt,f.binding,{...f.target,revision}))
        .toEqual({status:'blocked',reason:'target'});
    expect(await inspectFinalizedAdmission(f.original.json,f.current.json,f.receipt,f.binding,drift(f.target)))
      .toEqual({status:'blocked',reason:'finalization-conflict'});
    expect(await inspectFinalizedAdmission(f.original.json,f.current.json,f.receipt,f.binding,{...f.target,entries:[...f.target.entries].reverse()}))
      .toEqual({status:'blocked',reason:'target'});
  });
  it('refuses a valid new-lineage file whose bytes do not match the finalized target',async()=>{
    const f=await fixture(),different=await file(drift(f.target),f.binding);
    expect(await inspectFinalizedAdmission(f.original.json,different.json,f.receipt,f.binding,f.target))
      .toEqual({status:'blocked',reason:'current-conflict'});
  });
  it('rejects mutable binding and target drift during asynchronous hashing',async()=>{
    const f=await fixture(),binding={...f.binding},target={...f.target};
    const digest=crypto.subtle.digest.bind(crypto.subtle);
    const spy=vi.spyOn(crypto.subtle,'digest').mockImplementationOnce((algorithm,data)=>{
      binding.retirement=f.oldBinding.retirement;target.entries=drift(f.target).entries;
      return digest(algorithm,data);
    });
    try{
      expect(await inspectFinalizedAdmission(f.original.json,f.current.json,f.receipt,binding,target))
        .toEqual({status:'blocked',reason:'observation-changed'});
      expect(spy).toHaveBeenCalled();
    }finally{spy.mockRestore()}
  });
  it('refuses pre-cancellation and cancellation during hashing',async()=>{
    const f=await fixture(),a=new AbortController();a.abort();
    expect(await inspectFinalizedAdmission(f.original.json,f.current.json,f.receipt,f.binding,f.target,a.signal))
      .toEqual({status:'blocked',reason:'cancelled'});
    const b=new AbortController(),digest=crypto.subtle.digest.bind(crypto.subtle);
    const spy=vi.spyOn(crypto.subtle,'digest').mockImplementationOnce((algorithm,data)=>{
      b.abort();return digest(algorithm,data);
    });
    try{
      expect(await inspectFinalizedAdmission(f.original.json,f.current.json,f.receipt,f.binding,f.target,b.signal))
        .toEqual({status:'blocked',reason:'cancelled'});
    }finally{spy.mockRestore()}
  });
});
