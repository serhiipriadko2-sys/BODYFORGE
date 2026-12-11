import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {createHash} from 'node:crypto';

// Execute the actual serialized browser function in a deterministic clock and
// read-only storage fixture. No Chrome, real profile, or process termination.
const source=fs.readFileSync(new URL('./backup-help-e2e.mjs',import.meta.url),'utf8').replaceAll('\r\n','\n');
const start=source.indexOf('async function verifyCreatedReceipt(){');
const end=source.indexOf('\n// Observe one QA-owned profile lock',start);
assert.ok(start>=0&&end>start);
const expression='('+source.slice(start,end).trim()+')()';
const key='bodyforge:pilot:v1',name='bodyforge:legacy-profile-revision:v1';
const turn=()=>new Promise(resolve=>setImmediate(resolve));
function fixture({busy=false,wrongReceipt=false,digestMode='deferred'}={}){
  const wallet=JSON.stringify({game:{created:true,build:'solid'},coins:0,xp:0,workouts:[]});
  const data=new Map([[key,wallet],[key+':backup',wallet]]);
  const snapshot={primary:wallet,backup:wallet,epoch:null};
  const hash=createHash('sha256').update(JSON.stringify(snapshot)).digest();
  const timers=new Map();let now=0,id=0,held=false,closes=0,reads=0,settled=false,digestCalls=0;
  let begin,resolveDigest,rejectDigest;
  const started=new Promise(resolve=>{begin=resolve});
  const digest=new Promise((resolve,reject)=>{resolveDigest=resolve;rejectDigest=reject});
  const db={
    close(){closes++},
    transaction(store,mode){
      assert.deepEqual([store,mode],['revision','readonly']);
      const tx={oncomplete:null,onabort:null,onerror:null,objectStore(storeName){
        assert.equal(storeName,'revision');
        return {get(receiptKey){assert.equal(receiptKey,'wallet');reads++;
          const request={result:wrongReceipt?'0'.repeat(64):hash.toString('hex')};
          queueMicrotask(()=>tx.oncomplete());return request}};
      }};return tx;
    }
  };
  const ctx={
    navigator:{locks:{async request(lockName,options,callback){
      assert.equal(lockName,key+':write');assert.equal(options.mode,'exclusive');assert.equal(options.ifAvailable,true);
      if(busy)return callback(null);
      assert.equal(held,false);held=true;
      try{return await callback({name:lockName})}finally{held=false}
    }}},
    localStorage:{getItem:k=>data.get(k)??null},
    document:{querySelector:()=>null},
    indexedDB:{
      databases:async()=>[{name,version:1}],
      open(dbName,version){assert.deepEqual([dbName,version],[name,1]);
        const request={result:db,onsuccess:null,onerror:null,onblocked:null,onupgradeneeded:null};
        queueMicrotask(()=>request.onsuccess());return request}
    },
    crypto:{subtle:{digest(algorithm,bytes){
      assert.equal(algorithm,'SHA-256');assert.equal(Buffer.from(bytes).toString(),JSON.stringify(snapshot));
      digestCalls++;begin();return digestMode==='immediate'?Promise.resolve(hash):digest;
    }}},
    TextEncoder,performance:{now:()=>now},
    setTimeout(fn,ms){const n=++id;timers.set(n,{fn,end:now+ms});return n},
    clearTimeout(n){timers.delete(n)},
  };
  const promise=vm.runInNewContext(expression,ctx).then(value=>{settled=true;return value});
  function advance(ms,{fire=true}={}){
    now+=ms;
    if(fire)for(const [n,t] of [...timers])if(t.end<=now){timers.delete(n);t.fn()}
  }
  return {promise,started,advance,resolve:()=>resolveDigest(hash),reject:()=>rejectDigest(Error('digest failed')),
    drift:()=>data.set(key+':epoch','foreign'),state:()=>({held,closes,reads,settled,digestCalls,timers:timers.size})};
}
test('exact receipt settles and releases the read lock without a leftover timer',async()=>{
  const f=fixture({digestMode:'immediate'});assert.equal(await f.promise,'settled');
  assert.deepEqual(f.state(),{held:false,closes:1,reads:1,settled:true,digestCalls:1,timers:0});
});
test('a different digest remains unsettled even when the wallet looks created',async()=>{
  const f=fixture({wrongReceipt:true,digestMode:'immediate'});assert.equal(await f.promise,'unsettled');
  assert.equal(f.state().held,false);assert.equal(f.state().timers,0);
});
test('a busy writer is distinct from an unsettled receipt and does not open the database',async()=>{
  const f=fixture({busy:true});assert.equal(await f.promise,'write-busy');
  assert.deepEqual(f.state(),{held:false,closes:0,reads:0,settled:true,digestCalls:0,timers:0});
});
test('a pending digest releases its lock at the five-second observation deadline',async()=>{
  const f=fixture();
  await f.started;assert.equal(f.state().held,true);
  try{
    f.advance(4999);await turn();assert.equal(f.state().held,true);
    f.advance(1);await turn();
    assert.equal(f.state().settled,true,'digest timeout must settle the read-only callback');
    assert.equal(f.state().held,false,'digest timeout must release the exclusive lock');
  }finally{f.resolve();await f.promise}
  assert.equal(await f.promise,'unsettled');
  assert.equal(f.state().timers,0);
});
test('a digest delivered at the deadline cannot pass before a delayed timer callback',async()=>{
  const f=fixture();await f.started;f.advance(5000,{fire:false});f.resolve();
  assert.equal(await f.promise,'unsettled');assert.equal(f.state().held,false);assert.equal(f.state().timers,0);
});
test('a timely digest cannot authorize an observation after foreign storage drift',async()=>{
  const f=fixture();await f.started;f.drift();f.resolve();assert.equal(await f.promise,'unsettled');
  assert.equal(f.state().held,false);assert.equal(f.state().timers,0);
});
test('a rejected digest leaves no lock or timeout and never counts as success',async()=>{
  const f=fixture();await f.started;f.reject();assert.equal(await f.promise,'unsettled');
  assert.equal(f.state().held,false);assert.equal(f.state().timers,0);
});
