import {describe,expect,it,vi} from 'vitest';
import {CUTOVER_DATABASE,CUTOVER_KEY,retirementFor,type CutoverMetadata} from './profileCutoverMetadata';
import {exportCutoverRecovery,type RecoveryBinding} from './profileCutoverRecovery';
import {allowedRecoveryAnchorTransition,readRecoveryAnchor,planRecoverySeal,planRecoveryRevocation,
  planRecoveryReservation,takeRecoveryAnchorPlan} from './profileRecoveryAnchor';
import {freshGame} from './game';
import {STORAGE_KEY,PROFILE_BACKUP_KEY,type Profile} from './progression';
import {normalizeRawSnapshot} from './profileTransactionSnapshot';
import type {TransactionSnapshot,TransactionRead} from './profileTransactionStore';

const origin='http://127.0.0.1:5189',generation='11111111-1111-4111-8111-111111111111';
const meta:CutoverMetadata={schemaVersion:1,id:'22222222-2222-4222-8222-222222222222',origin,
  sourceSha256:'a'.repeat(64),coreSha256:'b'.repeat(64),phase:'active',stagedRevision:generation+':0'};
const binding:RecoveryBinding={origin,retirement:JSON.stringify(retirementFor(meta,meta.stagedRevision))};
function fixture(seq=3,coins=100){
  const p:Profile={profileId:'synthetic-anchor',creditedWorkoutIds:[],xp:0,coins,workouts:[],game:{...freshGame(),created:true}};
  const entries=normalizeRawSnapshot([{key:STORAGE_KEY,raw:JSON.stringify(p)},{key:PROFILE_BACKUP_KEY,raw:JSON.stringify(p)},
    {key:CUTOVER_KEY,raw:JSON.stringify(meta)}],'partitioned')!;
  const snapshot:TransactionSnapshot={revision:generation+':'+seq,entries};
  const read=vi.fn(async():Promise<TransactionRead>=>({status:'ready',snapshot}));
  return {snapshot,read,source:{databaseName:CUTOVER_DATABASE,read}};
}
const at=new Date('2026-12-01T10:00:00.000Z');
async function file(f:ReturnType<typeof fixture>){
  const e=await exportCutoverRecovery(f.source,f.snapshot.revision,binding,undefined,at);
  if(e.status!=='ready')throw Error(e.reason);return e.json;
}
async function sealed(f=fixture()){
  const json=await file(f),r=await planRecoverySeal(f.source,json,binding,null,'seal');
  if(r.status!=='planned')throw Error(r.reason);return {json,plan:r.plan,raw:r.plan.after};
}
describe('recovery anchor protocol',()=>{
  it('binds exact live file and revision, issues a frozen single-use plan',async()=>{
    const f=fixture(),{plan,raw}=await sealed(f),value=readRecoveryAnchor(raw)!;
    expect(f.read).toHaveBeenCalledTimes(4);
    expect(value).toMatchObject({state:'sealed',origin,revision:f.snapshot.revision,retirement:binding.retirement});
    expect(Object.isFrozen(plan)).toBe(true);
    expect(takeRecoveryAnchorPlan({...plan})).toBe(false);
    expect(takeRecoveryAnchorPlan(plan)).toBe(true);expect(takeRecoveryAnchorPlan(plan)).toBe(false);
    expect(readRecoveryAnchor(' '+raw)).toBeNull();
    expect(readRecoveryAnchor(raw.replace('"schemaVersion":1','"schemaVersion":1,"schemaVersion":1'))).toBeNull();
    expect(allowedRecoveryAnchorTransition(null,value)).toBe(true);
  });
  it('refuses stale, changed, cancelled, or foreign live observations',async()=>{
    const f=fixture(),json=await file(f),next=fixture(4,110);
    expect(await planRecoverySeal(next.source,json,binding,null,'seal')).toEqual({status:'blocked',reason:'stale-file'});
    f.read.mockReset().mockResolvedValueOnce({status:'ready',snapshot:f.snapshot}).mockResolvedValueOnce({status:'ready',snapshot:next.snapshot});
    expect(await planRecoverySeal(f.source,json,binding,null,'seal')).toEqual({status:'blocked',reason:'source-changed'});
    expect(await planRecoverySeal(f.source,json,binding,null,'cancel')).toEqual({status:'blocked',reason:'cancelled'});
    expect(await planRecoverySeal({...next.source,databaseName:'another'},json,binding,null,'seal')).toEqual({status:'blocked',reason:'source'});
  });
  it('revocation survives replay and only a strictly newer revision can reseal',async()=>{
    const f=fixture(),{json,raw}=await sealed(f),revoked=planRecoveryRevocation(raw,'revoke');
    if(revoked.status!=='planned')throw Error(revoked.reason);
    expect(readRecoveryAnchor(revoked.plan.after)?.state).toBe('revoked');
    expect(await planRecoveryReservation(json,binding,revoked.plan.after,'reserve')).toEqual({status:'blocked',reason:'anchor'});
    expect(await planRecoverySeal(f.source,json,binding,revoked.plan.after,'seal')).toEqual({status:'blocked',reason:'transition'});
    const next=fixture(4,80),newFile=await file(next);
    expect((await planRecoverySeal(next.source,newFile,binding,revoked.plan.after,'seal')).status).toBe('planned');
    expect(planRecoveryRevocation(raw,'cancel')).toEqual({status:'blocked',reason:'cancelled'});
  });
  it('reserves one exact checkpoint with a fresh generation and no target write capability',async()=>{
    const {json,raw}=await sealed(),r=await planRecoveryReservation(json,binding,raw,'reserve');
    if(r.status!=='planned')throw Error(r.reason);
    const anchor=readRecoveryAnchor(r.plan.after);
    if(!anchor||anchor.state!=='reserved')throw Error('Missing reservation');
    expect(anchor.targetGeneration).not.toBe(generation);
    expect(anchor.reservationId).not.toBe(anchor.targetGeneration);
    expect(Object.keys(r.plan).sort()).toEqual(['after','before','kind']);
    expect(await planRecoveryReservation(json,binding,r.plan.after,'reserve')).toEqual({status:'blocked',reason:'anchor'});
    expect(planRecoveryRevocation(r.plan.after,'revoke')).toEqual({status:'blocked',reason:'transition'});
    expect(allowedRecoveryAnchorTransition(anchor,readRecoveryAnchor(raw)!)).toBe(false);
    const older=await file(fixture(2,120));
    expect(await planRecoveryReservation(older,binding,raw,'reserve')).toEqual({status:'blocked',reason:'stale-file'});
    expect(await planRecoveryReservation(json,binding,raw,'cancel')).toEqual({status:'blocked',reason:'cancelled'});
  });
});
