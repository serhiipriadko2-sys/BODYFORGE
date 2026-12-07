import {describe,expect,it} from 'vitest';
import {retirementFor,type CutoverMetadata} from './profileCutoverMetadata';
import {readRecoveryAnchor,allowedRecoveryAnchorTransition,planRecoveryRevocation,planRecoveryReservation} from './profileRecoveryAnchor';
import {readInitialProtectionIntent,initialProtectionIntent,initialProtectionPhase,initialProtectionSeal,allowedInitialProtectionTransition} from './profileInitialProtectionIntent';
const origin='http://127.0.0.1:5189',generation='11111111-1111-4111-8111-111111111111';
const meta:CutoverMetadata={schemaVersion:1,id:'22222222-2222-4222-8222-222222222222',origin,
  sourceSha256:'a'.repeat(64),coreSha256:'b'.repeat(64),phase:'active',stagedRevision:generation+':0'};
const binding={origin,retirement:JSON.stringify(retirementFor(meta,meta.stagedRevision))};
const make=(seq=3,sha='c',b=binding)=>initialProtectionIntent(b,{revision:generation+':'+seq,sha256:sha.repeat(64)})!;
const raw=(seq=3,sha='c')=>JSON.stringify(make(seq,sha));
describe('initial protected migration intent',()=>{
  it('is canonical immutable evidence, never a seal or generic restoration permission',async()=>{
    const r=raw(),intent=readInitialProtectionIntent(r)!;
    expect(intent).toEqual(make());expect(Object.isFrozen(intent)).toBe(true);
    expect(readRecoveryAnchor(r)).toBeNull();
    expect(planRecoveryRevocation(r,'revoke')).toEqual({status:'blocked',reason:'transition'});
    expect(await planRecoveryReservation('{}',binding,r,'reserve')).toEqual({status:'blocked',reason:'anchor'});
    for(const bad of [' '+r,r+' ',r.replace('"schemaVersion":1','"schemaVersion":1,"schemaVersion":1'),
      JSON.stringify({...intent,foreign:true}),JSON.stringify({...intent,revision:generation+':0'}),
      JSON.stringify({...intent,checkpointSha256:'bad'}),JSON.stringify({...intent,activationSha256:'d'.repeat(64)})])
      expect(readInitialProtectionIntent(bad)).toBeNull();
    const retired=retirementFor({...meta,recoveryReservationId:'33333333-3333-4333-8333-333333333333'},meta.stagedRevision);
    expect(initialProtectionIntent({origin,retirement:JSON.stringify(retired)},{revision:generation+':3',sha256:'c'.repeat(64)})).toBeNull();
  });
  it('distinguishes unfinished first migration from lost anchor on an already fenced wallet',()=>{
    expect(initialProtectionPhase(1,null,make())).toBe('begin');
    expect(initialProtectionPhase(2,null,make())).toBeNull();
    expect(initialProtectionPhase(1,raw(),make())).toBe('fence');
    expect(initialProtectionPhase(2,raw(),make())).toBe('seal');
    expect(initialProtectionPhase(1,raw(),make(4,'d'))).toBe('refresh');
    for(const v of [1,2] as const){
      expect(initialProtectionPhase(v,raw(),make(2))).toBeNull();
      expect(initialProtectionPhase(v,raw(),make(3,'d'))).toBeNull();
      expect(initialProtectionPhase(v,'invalid',make())).toBeNull();
      expect(initialProtectionPhase(v,initialProtectionSeal(make()),make())).toBeNull();
    }
    expect(initialProtectionPhase(2,raw(),make(4))).toBeNull();
  });
  it('allows only the exact private CAS and a strictly newer pre-fence refresh',()=>{
    const initial=make(),later=make(4,'d'),sealed=readRecoveryAnchor(initialProtectionSeal(initial))!;
    expect(allowedInitialProtectionTransition(null,initial,'initial-begin')).toBe(true);
    expect(allowedInitialProtectionTransition(initial,later,'initial-refresh')).toBe(true);
    expect(allowedInitialProtectionTransition(initial,sealed,'initial-seal')).toBe(true);
    expect(allowedInitialProtectionTransition(null,sealed,'initial-begin')).toBe(false);
    expect(allowedInitialProtectionTransition(initial,make(3,'d'),'initial-refresh')).toBe(false);
    expect(allowedInitialProtectionTransition(initial,make(2),'initial-refresh')).toBe(false);
    expect(allowedInitialProtectionTransition(later,sealed,'initial-seal')).toBe(false);
    expect(allowedInitialProtectionTransition(sealed,initial,'initial-begin')).toBe(false);
    expect(allowedRecoveryAnchorTransition(null,sealed)).toBe(false); // private migration only
    expect(sealed).toMatchObject({initialProtection:'v1-to-v2'});
    const revoked=planRecoveryRevocation(initialProtectionSeal(initial),'revoke');
    if(revoked.status!=='planned')throw Error(revoked.reason);
    expect(readRecoveryAnchor(revoked.plan.after)).toMatchObject({state:'revoked',initialProtection:'v1-to-v2'});
    const stripped=readRecoveryAnchor(JSON.stringify({...JSON.parse(revoked.plan.after),initialProtection:undefined}))!;
    expect(allowedRecoveryAnchorTransition(sealed,stripped)).toBe(false);
  });
});
