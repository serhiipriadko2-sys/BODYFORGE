import {describe,expect,it,vi} from 'vitest';
import {PROFILE_AUTHORITY_KEY,AUTHORITY_PILOT_DB,handoverOrigin,readProfileAuthority,nextHandoverRevision} from './profileAuthority';
import {planHandoverSeal,sealHandover,exportSealedHandover,inspectSealedHandover,handoverData,prepareHandoverOffer,inspectHandoverOffer,exportHandoverReservation,planHandoverActivation} from './profileHandover';
import {createProfileDraft,normalizeRawSnapshot,sameRawSnapshot,type RawProfileSnapshot} from './profileTransactionSnapshot';
import {wrapPackedProfileStore} from './profilePackedAdapter';
import {addCompletedWorkout,loadProfileState,STORAGE_KEY,PROFILE_BACKUP_KEY,type Profile} from './progression';
import {freshGame} from './game';
import {prepareBoundWorkout,parkBoundWorkout} from './profileTransactionSession';
import {saveTransactionalProfile} from './profileTransactionOperations';
import {exportCandidateCopy} from './profileTransactionCopy';
import {inspectPilotFile,restorePilotFile,observePilot,pilotGameplayStore,type PilotEnvironment} from './profilePilot';
import type {ExperimentalProfileStore,DraftDecision,TransactionResult,TransactionSnapshot} from './profileTransactionStore';
import type {WorkoutJournalPort} from './workoutJournal';

const A='http://127.0.0.1:5181',B='http://127.0.0.1:5182',C='http://127.0.0.1:5183';
const generation='11111111-1111-4111-8111-111111111111';
const date=new Date('2026-11-25T10:00:00.000Z');
const player:Profile={profileId:'synthetic-handover',creditedWorkoutIds:[],xp:0,coins:100,workouts:[],game:{...freshGame(),created:true}};
const paid=addCompletedWorkout(player,65000,date,{sessionId:'paid-1',mode:'training'});
const original=JSON.stringify(paid,null,2);
const data=normalizeRawSnapshot([{key:STORAGE_KEY,raw:original},{key:PROFILE_BACKUP_KEY,raw:JSON.stringify(player)}],'partitioned')!;
const file=(json:string)=>new Blob([json],{type:'application/json'});
function fixture(origin:string,uuid=generation){
  let physical:RawProfileSnapshot=[],exists=false,sequence=0,afterRead:(()=>void)|null=null;
  const revision=()=>uuid+':'+sequence;
  const seed=vi.fn(async(rows:RawProfileSnapshot):Promise<TransactionResult<null>>=>{
    if(exists)return {status:'conflict',revision:revision()};
    physical=rows;exists=true;
    return {status:'committed',revision:revision(),changed:true,value:null};
  });
  const backing:ExperimentalProfileStore={databaseName:AUTHORITY_PILOT_DB,
    async read(){return exists?{status:'ready',snapshot:{revision:revision(),entries:physical}}:{status:'uninitialized'}},
    async initialize(){throw Error('Use authorized seed')},async initializeMigration(){throw Error('Not used')},
    async transact<T>(expected:string,action:(draft:WorkoutJournalPort)=>DraftDecision<T>):Promise<TransactionResult<T>>{
      const hook=afterRead;afterRead=null;hook?.();
      if(expected!==revision())return {status:'conflict',revision:revision()};
      const draft=createProfileDraft(physical,'partitioned'),out=action(draft);
      if(!out.commit)return {status:'rejected',revision:revision(),value:out.value};
      const next=draft.snapshot(),changed=!sameRawSnapshot(physical,next);
      if(changed){physical=next;sequence++}
      return {status:'committed',revision:revision(),changed,value:out.value};
    }};
  const store=wrapPackedProfileStore(backing,seed,origin);
  const read=async()=>{const r=await store.read();if(r.status!=='ready')throw Error('fixture absent');return r.snapshot};
  const env=():PilotEnvironment=>({compiled:true,secure:true,url:origin+'/pilot',
    storage:{length:0,key:()=>null},databases:async()=>exists?[{name:AUTHORITY_PILOT_DB}]:[],
    workers:async()=>({controlled:false,registrations:0})});
  return {store,read,env,revision,seed,backing,physical:()=>physical,
    race:(fn:()=>void)=>{afterRead=fn},
    drift:(advance=false)=>{physical=physical.map(r=>r.key===STORAGE_KEY?{...r,raw:'r:{"changed":true}'}:r);if(advance)sequence++}};
}
const marker=(s:TransactionSnapshot)=>s.entries.find(r=>r.key===PROFILE_AUTHORITY_KEY)?.raw??'';
const receiverId='22222222-2222-4222-8222-222222222222';
const onwardId='33333333-3333-4333-8333-333333333333';
type Fixture=ReturnType<typeof fixture>;
async function initialized(origin=A,uuid=generation){
  const f=fixture(origin,uuid);
  expect((await f.store.initialize(data)).status).toBe('committed');
  return f;
}
async function offerFor(f:Fixture,from=A,to=B){
  const result=await prepareHandoverOffer(f.store,f.revision(),from,to,undefined,date);
  if(result.status!=='ready')throw Error('offer '+result.reason);
  return result;
}
async function reserve(f:Fixture,g:Fixture,from=A,to=B){
  const offer=await offerFor(f,from,to);
  const inspected=await inspectPilotFile(file(offer.json),undefined,to);
  if(inspected.status!=='planned'||inspected.plan.kind!=='offer')throw Error('offer preview');
  const before=await f.read();
  expect(await restorePilotFile(g.store,g.env(),inspected.plan,'cancel')).toEqual({status:'cancelled'});
  expect(await g.store.read()).toEqual({status:'uninitialized'});
  expect(await restorePilotFile(g.store,g.env(),inspected.plan,'copy')).toEqual({status:'reserved',revision:g.revision()});
  expect(await f.read()).toEqual(before);
  const receipt=await exportHandoverReservation(g.store,g.revision(),to);
  if(receipt.status!=='ready')throw Error('receipt '+receipt.reason);
  return {offer,receipt,plan:inspected.plan};
}
async function finishSeal(f:Fixture,receipt:string,from=A,to=B){
  const result=await sealHandover(f.store,f.revision(),from,to,receipt);
  expect(result.status).toBe('verified');if(result.status!=='verified')throw Error('seal failed '+result.reason);
  const output=await exportSealedHandover(f.store,result.revision,from);
  if(output.status!=='ready')throw Error('export '+output.reason);
  return output;
}
async function sealed(f:Fixture,from=A,to=B){
  const receiver=fixture(to,from===A?receiverId:onwardId);
  const {receipt,offer}=await reserve(f,receiver,from,to);
  const out=await finishSeal(f,receipt.json,from,to);
  return {out,receiver,receipt,offer};
}
async function receive(g:Fixture,json:string,to=B){
  const preview=await inspectPilotFile(file(json),undefined,to);
  if(preview.status!=='planned'||preview.plan.kind!=='handover')throw Error('fixture preview');
  expect(await restorePilotFile(g.store,g.env(),preview.plan,'copy')).toEqual({status:'verified',revision:g.revision()});
  return preview.plan;
}
describe('reserved transactional authority',()=>{
  it('only accepts canonical local destinations and safe sequential revisions',()=>{
    expect(handoverOrigin(A)).toBe(true);
    for(const s of ['http://127.0.0.1','http://127.0.0.1:80','http://127.0.0.1:0','http://localhost:5181',A+'/pilot',A+'/',A+'?x=1',
      'https://127.0.0.1:5181','https://example.com','http://x@127.0.0.1:5181'])expect(handoverOrigin(s)).toBe(false);
    expect(nextHandoverRevision(generation+':0')).toBe(generation+':1');
    expect(nextHandoverRevision(generation+':9007199254740991')).toBeNull();
    expect(nextHandoverRevision(generation+':01')).toBeNull();
  });
  it('requires a receipt, stages every original before sealing, freezes the receiver and reexports its receipt',async()=>{
    const f=await initialized(),g=fixture(B,receiverId),before=await f.read();
    expect(await sealHandover(f.store,before.revision,A,B,'')).toEqual({status:'blocked',reason:'reservation-required'});
    expect(await f.read()).toEqual(before);
    const {offer,receipt,plan}=await reserve(f,g);
    const reserved=await g.read(),a=readProfileAuthority(marker(reserved));
    expect(handoverData(reserved.entries)).toEqual(before.entries);
    expect(a).toMatchObject({phase:'reserved',origin:B,reservation:{offer:{from:A,to:B,sourceRevision:before.revision},offerSha256:offer.sha256}});
    expect(await observePilot(g.store,g.env())).toEqual({status:'reserved',revision:g.revision(),source:A});
    expect((await pilotGameplayStore(g.store,B).read()).status).toBe('unavailable');
    const op=vi.fn(()=>({commit:true,value:null}));
    expect(await g.store.transact(g.revision(),op)).toEqual({status:'unavailable',reason:'invalid-operation'});
    expect(op).not.toHaveBeenCalled();
    expect((await exportCandidateCopy(g.store,g.revision())).status).toBe('blocked');
    expect(await exportHandoverReservation(g.store,g.revision(),B)).toEqual(receipt);
    expect(await restorePilotFile(g.store,g.env(),plan,'copy')).toEqual({status:'blocked'});
    expect((await g.store.initializeHandoverReservation(plan.plan)).status).toBe('conflict');
    expect(await g.read()).toEqual(reserved);
    expect(await f.read()).toEqual(before);
    expect((await inspectSealedHandover(offer.json,B)).status).toBe('blocked');
  });
  it('preserves every data row, freezes both current and stale operations, and survives reload',async()=>{
    const f=await initialized(),before=await f.read();
    const {out,receiver}=await sealed(f),after=await f.read();
    expect(handoverData(after.entries)).toEqual(before.entries);
    expect(handoverData((await receiver.read()).entries)).toEqual(before.entries);
    expect(after.revision).toBe(nextHandoverRevision(before.revision));
    const a=readProfileAuthority(marker(after));
    expect(a).toMatchObject({phase:'sealed',origin:A,outgoing:{to:B,priorRevision:before.revision,reservation:{receiverRevision:receiver.revision()}}});
    expect(readProfileAuthority(' '+marker(after))).toBeNull();
    expect(readProfileAuthority(JSON.stringify({...a,unknown:true}))).toBeNull();
    const operation=vi.fn(()=>({commit:true,value:null}));
    expect(await f.store.transact(before.revision,operation)).toEqual({status:'conflict',revision:after.revision});
    expect(await f.store.transact(after.revision,operation)).toEqual({status:'unavailable',reason:'invalid-operation'});
    expect(operation).not.toHaveBeenCalled();
    expect(await observePilot(f.store,f.env())).toEqual({status:'sealed',revision:after.revision,destination:B});
    expect((await pilotGameplayStore(f.store,A).read()).status).toBe('unavailable');
    expect(await exportSealedHandover(f.store,after.revision,A)).toEqual(out);
    expect((await sealHandover(f.store,after.revision,A,C,'')).status).toBe('blocked');
    expect((await exportCandidateCopy(f.store,after.revision)).status).toBe('blocked');
    expect(await f.read()).toEqual(after);
  });
  it('rejects invalid receipts, changed sources, forged plans, competing seals and exact physical drift',async()=>{
    const f=await initialized(),g=fixture(B,receiverId),before=await f.read(),{receipt}=await reserve(f,g);
    const bad=JSON.stringify({...JSON.parse(receipt.json),sha256:'0'.repeat(64)});
    expect((await planHandoverSeal(before,A,B,bad)).status).toBe('blocked');
    expect((await planHandoverSeal(before,A,C,receipt.json)).status).toBe('blocked');
    const prepared=await planHandoverSeal(before,A,B,receipt.json,undefined,date);
    if(prepared.status!=='planned')throw Error('fixture');
    expect((await f.store.applyHandoverSeal({...prepared.plan})).status).toBe('unavailable');
    const writer=await saveTransactionalProfile(f.store,before.revision,{...paid,coins:145});
    expect(writer.status).toBe('committed');
    const updated=await f.read();
    expect((await f.store.applyHandoverSeal(prepared.plan)).status).toBe('conflict');
    expect((await sealHandover(f.store,updated.revision,A,B,receipt.json)).status).toBe('blocked');
    expect(await f.read()).toEqual(updated);

    const h=fixture(C,onwardId),fresh=await reserve(f,h,A,C),p=await planHandoverSeal(updated,A,C,fresh.receipt.json,undefined,date);
    if(p.status!=='planned')throw Error('fresh fixture');
    const winner=await f.store.applyHandoverSeal(p.plan);
    expect(winner.status).toBe('committed');
    expect((await f.store.applyHandoverSeal(p.plan)).status).toBe('conflict');
    expect((await pilotGameplayStore(g.store,B).read()).status).toBe('unavailable');

    const x=await initialized(),y=fixture(B,receiverId),pair=await reserve(x,y),plan=await planHandoverSeal(await x.read(),A,B,pair.receipt.json,undefined,date);
    if(plan.status!=='planned')throw Error('fixture');
    x.race(()=>x.drift());
    expect(await x.store.applyHandoverSeal(plan.plan)).toEqual({status:'unavailable',reason:'readback'});
    expect(marker(await x.read())).toBe('');
    expect((await x.read()).revision).toBe(generation+':0');
  });
  it('rejects generic authority insertions and forged reservation or transition objects',async()=>{
    const f=await initialized(),g=fixture(B,receiverId),before=await f.read(),{receipt,plan}=await reserve(f,g);
    const p=await planHandoverSeal(before,A,B,receipt.json,undefined,date);
    if(p.status!=='planned')throw Error('fixture');
    const change=(draft:WorkoutJournalPort)=>{draft.setItem(PROFILE_AUTHORITY_KEY,marker(p.plan.after));return {commit:true,value:null}};
    expect((await f.store.transact(before.revision,change)).status).toBe('unavailable');
    const bypass=Reflect.apply(f.store.transact,f.store,[before.revision,change,undefined,p.plan]);
    expect((await bypass).status).toBe('unavailable');
    expect(await f.read()).toEqual(before);
    const empty=fixture(B,receiverId);
    expect((await empty.store.initialize(p.plan.after.entries)).status).toBe('unavailable');
    expect((await empty.store.initializeHandoverReservation({...plan.plan})).status).toBe('unavailable');
    expect((await fixture(C,onwardId).store.initializeHandoverReservation(plan.plan)).status).toBe('unavailable');
    expect(empty.seed).not.toHaveBeenCalled();
  });
  it('rejects open and parked workout preparations and never offers a nonquiet source',async()=>{
    const f=await initialized();
    const started=await prepareBoundWorkout(f.store,f.revision(),'training');
    if(started.status!=='committed'||started.value.status!=='ready')throw Error('fixture prep');
    expect((await prepareHandoverOffer(f.store,f.revision(),A,B)).status).toBe('blocked');
    expect((await parkBoundWorkout(f.store,f.revision(),started.value.preparation)).status).toBe('committed');
    const before=await f.read();
    expect(await prepareHandoverOffer(f.store,before.revision,A,B)).toEqual({status:'blocked',reason:'not-quiet'});
    expect(await f.read()).toEqual(before);
  });
  it('rejects cancelled, foreign, malformed and changed offers and sealed files without a destination write',async()=>{
    const f=await initialized(),{out,offer}=await sealed(f),g=fixture(B,receiverId),abort=new AbortController();abort.abort();
    expect((await inspectHandoverOffer(offer.json,C)).status).toBe('blocked');
    expect((await inspectHandoverOffer(offer.json,B,abort.signal)).status).toBe('blocked');
    expect((await inspectHandoverOffer(JSON.stringify({...JSON.parse(offer.json),sha256:'0'.repeat(64)}),B)).status).toBe('blocked');
    expect((await inspectSealedHandover(out.json,C)).status).toBe('blocked');
    expect((await inspectSealedHandover(out.json,B,abort.signal)).status).toBe('blocked');
    const parsed=JSON.parse(out.json);
    expect((await inspectSealedHandover(JSON.stringify({...parsed,sha256:'0'.repeat(64)}),B)).status).toBe('blocked');
    expect((await inspectSealedHandover(JSON.stringify({...parsed,extra:1}),B)).status).toBe('blocked');
    parsed.snapshot.entries.find((r:{key:string})=>r.key===STORAGE_KEY).raw=JSON.stringify({...paid,coins:999});
    expect((await inspectSealedHandover(JSON.stringify(parsed),B)).status).toBe('blocked');
    expect((await inspectPilotFile(file(out.json),undefined,C)).status).toBe('blocked');
    const preview=await inspectPilotFile(file(out.json),undefined,B);
    if(preview.status!=='planned'||preview.plan.kind!=='handover')throw Error('fixture');
    expect(await restorePilotFile(g.store,g.env(),preview.plan,'copy')).toEqual({status:'blocked'});
    expect((await g.store.initializeHandover(preview.plan.plan)).status).toBe('unavailable');
    expect(g.seed).not.toHaveBeenCalled();
    f.drift();
    expect((await exportSealedHandover(f.store,out.snapshot.revision,A)).status).toBe('blocked');
  });
  it('refuses another receiver with the same address or drifted data, even before activation commit',async()=>{
    const a=await initialized(),{out,receiver,offer}=await sealed(a);
    const g=fixture(B,receiverId),preview=await inspectPilotFile(file(offer.json),undefined,B);
    if(preview.status!=='planned'||preview.plan.kind!=='offer')throw Error('fixture offer');
    expect((await restorePilotFile(g.store,g.env(),preview.plan,'copy')).status).toBe('reserved');
    const incoming=await inspectPilotFile(file(out.json),undefined,B);
    if(incoming.status!=='planned'||incoming.plan.kind!=='handover')throw Error('fixture seal');
    const wrong=await g.read();
    expect(await restorePilotFile(g.store,g.env(),incoming.plan,'copy')).toEqual({status:'blocked'});
    expect(await g.read()).toEqual(wrong);
    const original=await receiver.read(),p=planHandoverActivation(original,incoming.plan.plan,B);
    if(p.status!=='planned')throw Error('fixture activation');
    expect((await receiver.store.applyHandoverActivation({...p.plan})).status).toBe('unavailable');
    receiver.race(()=>receiver.drift());
    expect(await receiver.store.applyHandoverActivation(p.plan)).toEqual({status:'unavailable',reason:'readback'});
    expect((await pilotGameplayStore(receiver.store,B).read()).status).toBe('unavailable');
    expect((await exportHandoverReservation(receiver.store,receiver.revision(),B)).status).toBe('blocked');
    expect(await a.read()).toEqual(out.snapshot);
  });
  it('activates only its matching reservation, refuses replay and preserves latest progress through onward recovery',async()=>{
    const a=await initialized(),{out,receiver:b}=await sealed(a),reserved=await b.read();
    const incoming=await inspectPilotFile(file(out.json),undefined,B);
    if(incoming.status!=='planned'||incoming.plan.kind!=='handover')throw Error('fixture preview');
    expect(await restorePilotFile(b.store,b.env(),incoming.plan,'cancel')).toEqual({status:'cancelled'});
    expect(await b.read()).toEqual(reserved);
    expect(await restorePilotFile(b.store,b.env(),incoming.plan,'copy')).toEqual({status:'verified',revision:b.revision()});
    const received=await b.read(),active=readProfileAuthority(marker(received));
    expect(received.revision).toBe(nextHandoverRevision(reserved.revision));
    expect(handoverData(received.entries)).toEqual(handoverData(out.snapshot.entries));
    expect(active).toMatchObject({phase:'active',origin:B,lineageId:out.authority.lineageId,
      incoming:{id:out.authority.outgoing.id,from:A,revision:out.snapshot.revision,sha256:out.sha256}});
    expect(await observePilot(b.store,b.env())).toEqual({status:'open',revision:b.revision(),managed:true});
    expect((await pilotGameplayStore(b.store,B).read()).status).toBe('ready');
    expect((await pilotGameplayStore(b.store,A).read()).status).toBe('unavailable');
    expect(await restorePilotFile(b.store,b.env(),incoming.plan,'copy')).toEqual({status:'blocked'});
    expect((await b.store.transact(b.revision(),d=>{d.removeItem(PROFILE_AUTHORITY_KEY);return {commit:true,value:null}})).status).toBe('unavailable');
    expect((await exportCandidateCopy(b.store,b.revision())).status).toBe('blocked');
    const write=await saveTransactionalProfile(b.store,b.revision(),{...paid,coins:145});
    expect(write.status).toBe('committed');
    const updated=await b.read();
    expect(marker(updated)).toBe(marker(received));
    expect(loadProfileState(createProfileDraft(updated.entries,'partitioned')).profile.coins).toBe(145);
    const c=fixture(C,onwardId),{receipt}=await reserve(b,c,B,C),onward=await finishSeal(b,receipt.json,B,C);
    await receive(c,onward.json,C);
    const recovered=await c.read();
    expect(handoverData(recovered.entries)).toEqual(handoverData(updated.entries));
    expect(readProfileAuthority(marker(recovered))).toMatchObject({phase:'active',origin:C,lineageId:out.authority.lineageId});
    expect(await a.read()).toEqual(out.snapshot);
    expect(await b.read()).toEqual(onward.snapshot);
    expect((await a.store.transact(a.revision(),()=>({commit:true,value:null}))).status).toBe('unavailable');
    expect((await b.store.transact(b.revision(),()=>({commit:true,value:null}))).status).toBe('unavailable');
  });
  it('can still recover already sealed v1 evidence to an absent isolated receiver',async()=>{
    const a=await initialized(),{out}=await sealed(a);
    const {reservation:_,...outgoing}=out.authority.outgoing;
    const old={...out.authority,outgoing};
    const snapshot={revision:out.snapshot.revision,entries:normalizeRawSnapshot([...handoverData(out.snapshot.entries),
      {key:PROFILE_AUTHORITY_KEY,raw:JSON.stringify(old)}],'partitioned')!};
    const payload={exportFormat:'bodyforge-sealed-handover',schemaVersion:1,candidateOnly:true,snapshot};
    const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(payload))));
    const json=JSON.stringify({...payload,sha256:Array.from(digest,x=>x.toString(16).padStart(2,'0')).join('')});
    const g=fixture(B,receiverId);
    await receive(g,json);
    expect(handoverData((await g.read()).entries)).toEqual(handoverData(out.snapshot.entries));
    expect((await pilotGameplayStore(g.store,B).read()).status).toBe('ready');
  });
});
