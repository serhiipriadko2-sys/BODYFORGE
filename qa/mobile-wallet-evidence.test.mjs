import test from 'node:test';
import assert from 'node:assert/strict';
import {webcrypto,createHash} from 'node:crypto';
import {inspectMobileWallet,mobileWalletProbeExpression} from './mobile-wallet-evidence.mjs';
const key='bodyforge:pilot:v1',dbName='bodyforge:legacy-profile-revision:v1';
const expected={coins:155,arms:1,outfit:'base'};
const state={primary:JSON.stringify({coins:155,game:{created:true,muscles:{arms:1},outfit:'base',lastLoginDay:'2026-01-02'}}),
  backup:'previous-wallet',epoch:'fixture-generation'};
const digest=wallet=>createHash('sha256').update(JSON.stringify(wallet)).digest('hex');
function fixture({wallet={...state},receipt=digest(wallet),present=true,busy=false,race=false,upgrade=false,blocked=false,empty=false,marker=false,dispatchOpen=queueMicrotask}={}){
  const values=new Map([[key,wallet.primary],[key+':backup',wallet.backup],[key+':epoch',wallet.epoch]]);
  if(marker)values.set(key+':replace-pending:v1','synthetic');
  const calls={locks:0,inventory:0,open:0,read:0,close:0,abort:0,mutate:0};
  const storage={getItem:k=>values.get(k)??null,setItem(){calls.mutate++;throw Error('write forbidden')}};
  const factory={
    async databases(){calls.inventory++;return present?[{name:dbName}]:[]},
    open(name,version){
      assert.equal(name,dbName);assert.equal(version,1);calls.open++;
      const r={};
      dispatchOpen(()=>{
        if(upgrade){r.transaction={abort(){calls.abort++}};r.onupgradeneeded();return}
        if(blocked){r.onblocked();return}
        r.result={
          close(){calls.close++},
          transaction(store,mode){
            assert.equal(store,'revision');assert.equal(mode,'readonly');
            const tx={objectStore:n=>{assert.equal(n,'revision');return {get:k=>{
              assert.equal(k,'wallet');calls.read++;const get={result:empty?undefined:receipt};
              queueMicrotask(()=>{if(race)values.set(key+':backup','changed');tx.oncomplete()});
              return get;
            }}}};
            return tx;
          },
        };r.onsuccess();
      });return r;
    },
  };
  const locks={async request(name,opts,fn){calls.locks++;assert.equal(name,key+':write');assert.deepEqual(opts,{mode:'exclusive',ifAvailable:true});return fn(busy?null:{name})}};
  return {deps:{storage,factory,locks,crypto:webcrypto},calls,values};
}
test('real wallet value is insufficient until exact receipt is present and settled',async()=>{
  for(const [input,want] of [[{},'settled'],[{present:false},'receipt-absent'],[{receipt:null},'receipt-invalid'],
    [{receipt:'a'.repeat(64)},'receipt-mismatch'],[{receipt:'invalid'},'receipt-invalid'],[{empty:true},'receipt-empty'],[{marker:true},'replacement-pending'],[{busy:true},'write-busy'],
    [{race:true},'wallet-changed'],[{upgrade:true},'probe-unavailable'],[{blocked:true},'probe-unavailable']]){
    const f=fixture(input);assert.equal(await inspectMobileWallet(expected,f.deps),want);assert.equal(f.calls.mutate,0);
    if(input.present===false||input.busy||input.marker)assert.equal(f.calls.open,0);
    if(input.upgrade)assert.equal(f.calls.abort,1);
    if(want==='settled')assert.deepEqual(f.calls,{locks:1,inventory:1,open:1,read:1,close:1,abort:0,mutate:0});
  }
});
test('backup and epoch drift cannot authorize the same primary wallet',async()=>{
  for(const wallet of [{...state,backup:'different backup'},{...state,epoch:'different generation'}]){
    const f=fixture({wallet,receipt:digest(state)});
    assert.equal(await inspectMobileWallet(expected,f.deps),'receipt-mismatch');
  }
});
test('wrong purchase, absent fighter, malformed wallet and unavailable platform fail closed',async()=>{
  for(const want of [{...expected,coins:156},{...expected,arms:2},{...expected,outfit:'steel'}]){
    const f=fixture();assert.equal(await inspectMobileWallet(want,f.deps),'wallet-mismatch');assert.equal(f.calls.open,0);
  }
  const f=fixture({wallet:{...state,primary:'not-json'}});assert.equal(await inspectMobileWallet(expected,f.deps),'wallet-mismatch');
  const absent=fixture();delete absent.deps.locks;assert.equal(await inspectMobileWallet(expected,absent.deps),'probe-unavailable');
});
test('browser serialization is standalone and evidence contains no raw profile or digest',async()=>{
  const f=fixture();const serialized=Function('return ('+inspectMobileWallet.toString()+')')();
  assert.equal(await serialized(expected,f.deps),'settled');
});


function deferredOpen(){
  let notify,deliver;
  const started=new Promise(resolve=>{notify=resolve});
  return {
    started,
    enqueue(callback){deliver=callback;notify()},
    deliver(){deliver()},
  };
}

test('a 3515 ms open can prove the exact wallet within its total read budget',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const open=deferredOpen();
  const f=fixture({dispatchOpen:open.enqueue});
  let elapsed=0;
  f.deps.now=()=>elapsed;
  const result=inspectMobileWallet(expected,f.deps);
  await open.started;
  elapsed=3515;
  t.mock.timers.tick(elapsed);
  open.deliver();
  assert.equal(await result,'settled');
  assert.equal(f.calls.read,1);
  assert.equal(f.calls.close,1);
  assert.equal(f.calls.mutate,0);
});

test('a late open cannot read the receipt even when the deadline timer has not run',async()=>{
  const open=deferredOpen();
  const f=fixture({dispatchOpen:open.enqueue});
  let elapsed=0;
  f.deps.now=()=>elapsed;
  const inventory=f.deps.factory.databases;
  f.deps.factory.databases=()=>{elapsed=1800;return inventory()};
  const result=inspectMobileWallet(expected,f.deps);
  await open.started;
  elapsed=5000;
  open.deliver();
  assert.equal(await result,'probe-unavailable');
  assert.equal(f.calls.read,0);
  assert.equal(f.calls.close,1);
  assert.equal(f.calls.mutate,0);
});

test('stalled diagnostic digest releases the wallet lock and ignores a late result',async t=>{
  const f=fixture();
  t.mock.timers.enable({apis:['setTimeout']});
  let entered,resolveDigest,bytes,finished,held=false;
  const started=new Promise(resolve=>{entered=resolve});
  const digestResult=new Promise(resolve=>{resolveDigest=resolve});
  f.deps.crypto={subtle:{digest(_algorithm,input){
    bytes=Uint8Array.from(createHash('sha256').update(input).digest()).buffer;
    entered();return digestResult;
  }}};
  const request=f.deps.locks.request;
  f.deps.locks.request=async(name,options,callback)=>request(name,options,async lock=>{
    held=true;
    try{return await callback(lock)}finally{held=false}
  });
  const result=inspectMobileWallet(expected,f.deps).then(value=>{finished=value;return value});
  await started;
  try{
    assert.equal(held,true);
    t.mock.timers.tick(2501);
    for(let i=0;i<20;i++)await Promise.resolve();
    assert.equal(finished,'probe-unavailable','a stalled hash must not retain the diagnostic wallet lock');
    assert.equal(held,false);
    assert.equal(f.calls.close,1);
    assert.equal(f.calls.mutate,0);
  }finally{resolveDigest(bytes);await result}
  assert.equal(await result,'probe-unavailable');
  assert.equal(f.calls.mutate,0);
  assert.equal(held,false);
});
test('rejected diagnostic digest fails closed without retaining a wallet lock',async()=>{
  const f=fixture();
  f.deps.crypto={subtle:{digest:async()=>{throw Error('synthetic crypto failure')}}};
  assert.equal(await inspectMobileWallet(expected,f.deps),'probe-unavailable');
  assert.equal(f.calls.close,1);
  assert.equal(f.calls.mutate,0);
});

test('creation evidence requires an unclaimed login, not a fabricated daily reward',async()=>{
  for(const [login,claimed,want] of [[null,false,'settled'],[null,true,'wallet-mismatch'],
    ['2026-01-02',false,'wallet-mismatch'],['2026-01-02',true,'settled'],['',true,'wallet-mismatch'],
    [undefined,false,'wallet-mismatch'],[true,true,'wallet-mismatch']]){
    const p=JSON.parse(state.primary);p.game.lastLoginDay=login;
    const wallet={...state,primary:JSON.stringify(p)},f=fixture({wallet,receipt:digest(wallet)});
    assert.equal(await inspectMobileWallet({...expected,loginClaimed:claimed},f.deps),want);
    assert.equal(f.calls.mutate,0);
  }
});


test('creation-specific fields are checked inside the exact receipt lock',async()=>{
  const want={...expected,build:'solid',xp:0,workoutCount:0,loginClaimed:false};
  const p=JSON.parse(state.primary);p.game.build='solid';p.game.lastLoginDay=null;p.xp=0;p.workouts=[];
  for(const [change,result] of [
    [()=>{},'settled'],[p=>{p.game.build='lean'},'wallet-mismatch'],
    [p=>{p.xp=1},'wallet-mismatch'],[p=>{p.workouts=[{}]},'wallet-mismatch'],
    [p=>{delete p.workouts},'wallet-mismatch']
  ]){
    const value=structuredClone(p);change(value);
    const wallet={...state,primary:JSON.stringify(value)},f=fixture({wallet,receipt:digest(wallet)});
    assert.equal(await inspectMobileWallet(want,f.deps),result);
    assert.equal(f.calls.mutate,0);
    if(result==='wallet-mismatch')assert.equal(f.calls.open,0);
  }
});

test('a separate native receipt opener preserves verification and never runs before admission',async()=>{
  for(const [input,want,opens] of [[{},'settled',1],[{present:false},'receipt-absent',0],
    [{busy:true},'write-busy',0],[{marker:true},'replacement-pending',0],
    [{upgrade:true},'probe-unavailable',1],[{receipt:'a'.repeat(64)},'receipt-mismatch',1]]){
    const f=fixture(input),native=f.deps.factory.open.bind(f.deps.factory);
    let used=0;
    f.deps.factory.open=()=>{throw Error('instrumented opener should not be used')};
    assert.equal(await inspectMobileWallet(expected,f.deps,()=>{used++;return native(dbName,1)}),want);
    assert.equal(used,opens);
    assert.equal(f.calls.open,opens);
    assert.equal(f.calls.mutate,0);
  }
  const f=fixture();
  assert.equal(await inspectMobileWallet(expected,f.deps,()=>{throw Error('synthetic opener failure')}),'probe-unavailable');
});

test('mobile browser expression selects the separate receipt probe only while the observer is installed',async()=>{
  for(const enabled of [false,true]){
    const f=fixture(),native=f.deps.factory.open.bind(f.deps.factory);
    let used=0;
    const globals={localStorage:f.deps.storage,indexedDB:f.deps.factory,
      navigator:{locks:f.deps.locks},crypto:f.deps.crypto};
    if(enabled){
      globals.__bfMobileWalletTrace={openReceiptProbe:()=>{used++;return native(dbName,1)}};
      f.deps.factory.open=()=>{throw Error('ordinary trace opener is not for independent probes')};
    }
    const expression=mobileWalletProbeExpression(expected);
    assert.equal(await Function('globalThis','return '+expression)(globals),'settled');
    assert.equal(used,enabled?1:0);
    assert.equal(f.calls.open,1);
    assert.equal(f.calls.mutate,0);
  }
});

test('creation diagnostics identify failed boundaries without changing legacy caller statuses',async()=>{
  const cases=[
    ['platform',f=>delete f.deps.locks],
    ['lock',f=>{f.deps.locks.request=async()=>{throw Error('private lock')}}],
    ['storage',f=>{f.deps.storage.getItem=()=>{throw Error('private storage')}}],
    ['inventory',f=>{f.deps.factory.databases=async()=>{throw Error('private inventory')}}],
    ['receipt',f=>{f.deps.factory.open=()=>{throw Error('private open')}}],
    ['digest',f=>{f.deps.crypto={subtle:{digest:async()=>{throw Error('private digest')}}}}],
  ];
  for(const [stage,configure] of cases){
    for(const detailed of [false,true]){
      const f=fixture();configure(f);
      assert.equal(await inspectMobileWallet(expected,f.deps,undefined,detailed),
        detailed?'probe-'+stage+'-unavailable':'probe-unavailable');
      assert.equal(f.calls.mutate,0);
    }
  }
  const f=fixture();
  assert.equal(await inspectMobileWallet(expected,f.deps,undefined,true),'settled');
  assert.equal(f.calls.close,1);
});

test('detailed late receipt opening cannot authorize a read or extend the total deadline',async()=>{
  const open=deferredOpen(),f=fixture({dispatchOpen:open.enqueue});
  let elapsed=0;f.deps.now=()=>elapsed;
  const native=f.deps.factory.open.bind(f.deps.factory);let used=0;
  const result=inspectMobileWallet(expected,f.deps,()=>{used++;return native(dbName,1)},true);
  await open.started;elapsed=5000;open.deliver();
  assert.equal(await result,'probe-receipt-unavailable');
  assert.equal(used,1);assert.equal(f.calls.read,0);assert.equal(f.calls.close,1);assert.equal(f.calls.mutate,0);
});
test('serialized detailed probe retains the independent opener and reports only a known failure',async()=>{
  const f=fixture(),globals={localStorage:f.deps.storage,indexedDB:f.deps.factory,navigator:{locks:f.deps.locks},crypto:f.deps.crypto};
  let used=0;globals.__bfMobileWalletTrace={openReceiptProbe:()=>{used++;throw Error('private-canary')}};
  const result=await Function('globalThis','return '+mobileWalletProbeExpression(expected,true))(globals);
  assert.equal(result,'probe-receipt-unavailable');assert.equal(used,1);assert.equal(f.calls.mutate,0);
});
