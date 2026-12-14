import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {installCreationRevisionTrace,summarizeCreationRevisionTrace} from './creation-revision-trace.mjs';

const target='bodyforge:legacy-profile-revision:v1';
function fixture(){
  let clock=0, last;
  class Store {
    constructor(transaction,name){this.transaction=transaction;this.name=name;}
    get(key){return {key};}
    put(value,key){return {value,key};}
  }
  class Tx extends EventTarget {
    objectStore(name){return new Store(this,name);}
    abort(){return 17;}
  }
  class DB {
    constructor(store=true){this.objectStoreNames={contains:n=>n==='revision'&&store};}
    transaction(){return new Tx();}
    close(){return 42;}
  }
  class Request extends EventTarget {}
  const factory={open(name){last=new Request();last.result=new DB();last.transaction=new EventTarget();return last;}};
  const deps={indexedDB:factory,IDBDatabase:DB,IDBTransaction:Tx,IDBObjectStore:Store,performance:{now:()=>clock}};
  return {deps,factory,DB,at:n=>{clock=n},request:()=>last};
}
test('trace separates successful but late open and close from transaction start',()=>{
  const f=fixture(),t=vm.runInNewContext('('+installCreationRevisionTrace.toString()+')(deps)',{deps:f.deps,WeakMap,Reflect,Object,Math,Error});
  f.factory.open(target,1);const q=f.request();
  f.at(40);q.dispatchEvent(new Event('upgradeneeded'));
  f.at(5100);q.transaction.dispatchEvent(new Event('complete'));q.dispatchEvent(new Event('success'));
  assert.equal(q.result.close(),42);
  const s=JSON.parse(JSON.stringify(t.snapshot()));
  assert.deepEqual(s.events.map(e=>e.phase),['open-start','upgrade','upgrade-complete','open-success','close']);
  assert.deepEqual(s.events[3],{id:1,phase:'open-success',elapsedMs:5100,store:'present',atOrBeyondBudget:true});
  assert.equal(t.restore(),true);
});
test('early open without expected store is not reported as timeout',()=>{
  const f=fixture(),t=installCreationRevisionTrace(f.deps);
  f.factory.open(target,1);const q=f.request();q.result=new f.DB(false);
  f.at(20);q.dispatchEvent(new Event('success'));q.result.close();
  assert.equal(t.snapshot().events[1].store,'missing');
  assert.equal(t.snapshot().events[1].atOrBeyondBudget,false);
  assert.equal(t.restore(),true);
});
test('successful transaction keeps native result and records only bounded typed observations',()=>{
  const f=fixture(),open=f.factory.open,tx=f.DB.prototype.transaction,close=f.DB.prototype.close;
  const t=installCreationRevisionTrace(f.deps);
  f.factory.open('private-unrelated-store',1);f.request().dispatchEvent(new Event('success'));
  f.request().result.transaction('private-data','readwrite');f.request().result.close();
  assert.equal(t.snapshot().events.length,0);
  f.factory.open(target,1);f.at(5);f.request().dispatchEvent(new Event('success'));
  const r=f.request().result.transaction('private-key','readwrite');
  assert.ok(r instanceof EventTarget);
  f.at(10);r.dispatchEvent(new Event('complete'));
  assert.deepEqual(t.snapshot().events.map(e=>e.phase),['open-start','open-success','transaction-start','transaction-complete']);
  const copy=t.snapshot();copy.events[0].phase='tampered';
  assert.equal(t.snapshot().events[0].phase,'open-start');
  for(let i=0;i<60;i++)f.request().result.close();
  assert.equal(t.snapshot().events.length,40);assert.equal(t.snapshot().dropped,24);
  assert.ok(!JSON.stringify(t.snapshot()).includes('private'));
  assert.equal(t.restore(),true);
  assert.equal(f.factory.open,open);assert.equal(f.DB.prototype.transaction,tx);assert.equal(f.DB.prototype.close,close);
  assert.equal(t.restore(),true);
});
test('original synchronous errors are not swallowed and an external wrapper is not overwritten',()=>{
  const f=fixture(),fault=Error('private exception');
  f.factory.open=()=>{throw fault};
  const t=installCreationRevisionTrace(f.deps);
  assert.throws(()=>f.factory.open(target,1),e=>e===fault);
  assert.deepEqual(t.snapshot().events.map(e=>e.phase),['open-start','open-throw']);
  assert.ok(!JSON.stringify(t.snapshot()).includes('private'));
  const another=()=>{};f.factory.open=another;
  assert.equal(t.restore(),false);assert.equal(f.factory.open,another);
});
test('compact failure evidence distinguishes late acknowledgement, missing store, and completed transactions',()=>{
  const make=(elapsed,store,atOrBeyondBudget)=>({schemaVersion:1,dropped:0,events:[
    {id:1,phase:'open-start',elapsedMs:0},{id:1,phase:'open-success',elapsedMs:elapsed,store,atOrBeyondBudget},
    {id:1,phase:'close',elapsedMs:elapsed}]});
  const late=make(5200,'present',true), missing=make(12,'missing',false);
  assert.deepEqual(summarizeCreationRevisionTrace(late),{revision:'open-ok',openMs:5200,openBudget:'reached',
    openStore:'present',openTransactions:0,openClosed:'yes'});
  assert.deepEqual(summarizeCreationRevisionTrace(missing),{revision:'open-ok',openMs:12,openBudget:'within',
    openStore:'missing',openTransactions:0,openClosed:'yes'});
  late.events.splice(2,0,{id:1,phase:'transaction-start',transactionId:1,mode:'readwrite'},{id:1,phase:'transaction-complete',transactionId:1});
  assert.equal(summarizeCreationRevisionTrace(late).revision,'write-ok');
  assert.equal(summarizeCreationRevisionTrace(late).openTransactions,1);
  assert.deepEqual(summarizeCreationRevisionTrace({...late,dropped:1}),{revision:'unknown'});
  assert.deepEqual(summarizeCreationRevisionTrace(null),{revision:'unknown'});
});

test('latest open never inherits a delayed transaction result from an earlier connection',()=>{
  const f=fixture(),t=installCreationRevisionTrace(f.deps);
  try{
    f.factory.open(target,1);const first=f.request();
    f.at(5);first.dispatchEvent(new Event('success'));
    const pending=first.result.transaction('revision','readwrite');
    f.at(10);f.factory.open(target,1);const second=f.request();
    f.at(20);second.dispatchEvent(new Event('success'));second.result.close();
    f.at(25);pending.dispatchEvent(new Event('complete'));first.result.close();
    assert.deepEqual(summarizeCreationRevisionTrace(t.snapshot()),{
      revision:'open-ok',openMs:10,openBudget:'within',openStore:'present',openTransactions:0,openClosed:'yes'
    });
  }finally{assert.equal(t.restore(),true);}
});
test('late completion of a prior transaction cannot attest a newer pending transaction on the same connection',()=>{
  const f=fixture(),t=installCreationRevisionTrace(f.deps);
  try{
    f.factory.open(target,1);const q=f.request();
    f.at(5);q.dispatchEvent(new Event('success'));
    const first=q.result.transaction('revision','readwrite');
    const second=q.result.transaction('revision','readonly');
    f.at(10);first.dispatchEvent(new Event('complete'));
    assert.equal(summarizeCreationRevisionTrace(t.snapshot()).revision,'read-started');
    f.at(15);second.dispatchEvent(new Event('abort'));
    assert.equal(summarizeCreationRevisionTrace(t.snapshot()).revision,'read-abort');
    const entries=t.snapshot().events.filter(e=>e.phase.startsWith('transaction-'));
    assert.deepEqual(entries.map(e=>e.transactionId),[1,2,1,2]);
  }finally{assert.equal(t.restore(),true);}
});
test('a later open that has not succeeded remains pending despite an earlier open callback',()=>{
  const f=fixture(),t=installCreationRevisionTrace(f.deps);
  try{
    f.factory.open(target,1);const first=f.request();
    f.at(2);f.factory.open(target,1);
    f.at(3);first.dispatchEvent(new Event('success'));first.result.close();
    assert.deepEqual(summarizeCreationRevisionTrace(t.snapshot()),{revision:'open-started'});
  }finally{assert.equal(t.restore(),true);}
});

test('distinguishes a get inside readwrite mode from a put and observes explicit abort without payload',()=>{
  const f=fixture(),t=installCreationRevisionTrace(f.deps);
  try{
    f.factory.open(target,1);const q=f.request();
    f.at(5);q.dispatchEvent(new Event('success'));
    f.at(10);const first=q.result.transaction('revision','readwrite');
    assert.deepEqual(first.objectStore('revision').get('private-key'),{key:'private-key'});
    f.at(5010);assert.equal(first.abort(),17);first.dispatchEvent(new Event('abort'));
    assert.deepEqual(summarizeCreationRevisionTrace(t.snapshot()),{
      revision:'write-abort',openMs:5,openBudget:'within',openStore:'present',
      openTransactions:1,openClosed:'no',txOp:'get',txMs:5000,txAbort:'called'
    });
    f.at(5011);const next=q.result.transaction('revision','readwrite');
    assert.deepEqual(next.objectStore('revision').put('private-value','private-key'),{value:'private-value',key:'private-key'});
    f.at(5021);next.dispatchEvent(new Event('abort'));
    assert.deepEqual(summarizeCreationRevisionTrace(t.snapshot()),{
      revision:'write-abort',openMs:5,openBudget:'within',openStore:'present',
      openTransactions:2,openClosed:'no',txOp:'put',txMs:10,txAbort:'not-seen'
    });
    assert.ok(!JSON.stringify(t.snapshot()).includes('private'));
  }finally{assert.equal(t.restore(),true);}
});

test('independent receipt probes do not replace the last application transaction',()=>{
  const f=fixture(),t=installCreationRevisionTrace(f.deps);
  try{
    f.factory.open(target,1);const app=f.request();
    f.at(5);app.dispatchEvent(new Event('success'));
    const tx=app.result.transaction('revision','readwrite');
    tx.objectStore('revision').put('private-receipt','private-key');
    f.at(15);tx.dispatchEvent(new Event('abort'));app.result.close();
    const before=t.snapshot();
    const probe=t.openReceiptProbe();
    assert.equal(probe,f.request());
    f.at(20);probe.dispatchEvent(new Event('success'));
    const read=probe.result.transaction('revision','readonly');
    read.objectStore('revision').get('private-key');
    f.at(25);read.dispatchEvent(new Event('complete'));probe.result.close();
    assert.deepEqual(t.snapshot(),before);
    const summary=summarizeCreationRevisionTrace(t.snapshot());
    assert.equal(summary.revision,'write-abort');
    assert.equal(summary.txOp,'put');
    f.factory.open(target,1);f.at(30);f.request().dispatchEvent(new Event('success'));
    assert.equal(summarizeCreationRevisionTrace(t.snapshot()).revision,'open-ok');
  }finally{assert.equal(t.restore(),true);}
});

test('single get readiness at first abort is immutable, bounded, and never reads the result',()=>{
  for(const [initial,out,wanted,count] of [['pending',null,'pending',1],['done',null,'ready',1],
    ['done',new Error('private-error'),'error',1],['done',undefined,undefined,1],['pending',null,undefined,2]]){
    let resultReads=0;
    const f=fixture(), request={readyState:initial,error:out,get result(){resultReads++;throw Error('private result')}};
    f.deps.IDBObjectStore.prototype.get=()=>request;
    const t=installCreationRevisionTrace(f.deps);
    try{
      f.factory.open(target,1);const q=f.request();f.at(5);q.dispatchEvent(new Event('success'));
      f.at(7);const tx=q.result.transaction('revision','readwrite');
      for(let i=0;i<count;i++)assert.equal(tx.objectStore('revision').get('private-key'),request);
      f.at(15);assert.equal(tx.abort(),17);
      request.readyState='done';request.error=null;assert.equal(tx.abort(),17);
      f.at(18);tx.dispatchEvent(new Event('abort'));
      const s=summarizeCreationRevisionTrace(t.snapshot());
      assert.equal(s.txGetAtAbort,wanted);
      assert.equal(resultReads,0);
      assert.equal(s.txAbort,'called');
      assert.ok(!JSON.stringify(t.snapshot()).includes('private'));
    }finally{assert.equal(t.restore(),true);}
  }
});

test('ambiguous or unavailable request state never creates abort evidence',()=>{
  for(const kind of ['mixed','multiple-after-abort','native-abort','completed','throw-get','throw-state','throw-error']){
    const f=fixture(), fault=Error('private-canary');
    let reads=0;
    const req={get readyState(){if(kind==='throw-state')throw fault;return 'done';},
      get error(){if(kind==='throw-error')throw fault;return null;},
      get result(){reads++;throw fault;}};
    f.deps.IDBObjectStore.prototype.get=()=>{if(kind==='throw-get')throw fault;return req;};
    const t=installCreationRevisionTrace(f.deps);
    try{
      f.factory.open(target,1);const q=f.request();f.at(5);q.dispatchEvent(new Event('success'));
      f.at(7);const tx=q.result.transaction('revision','readwrite'), store=tx.objectStore('revision');
      if(kind==='throw-get')assert.throws(()=>store.get('private-key'),error=>error===fault);
      else assert.equal(store.get('private-key'),req);
      if(kind==='mixed')store.put('private-value','private-key');
      f.at(15);
      if(kind!=='native-abort')assert.equal(tx.abort(),17);
      if(kind==='multiple-after-abort')assert.equal(store.get('private-key'),req);
      f.at(18);tx.dispatchEvent(new Event(kind==='completed'?'complete':'abort'));
      const s=summarizeCreationRevisionTrace(t.snapshot());
      assert.equal(s.txGetAtAbort,undefined,kind);
      assert.equal(s.revision,kind==='completed'?'write-ok':'write-abort',kind);
      assert.equal(reads,0);
      assert.ok(!JSON.stringify(t.snapshot()).includes('private'));
    }finally{assert.equal(t.restore(),true);}
  }
});

test('a cancelable request error may bubble before a transaction commits',()=>{
  const f=fixture(),t=installCreationRevisionTrace(f.deps);
  try{
    f.factory.open(target,1);const q=f.request();
    f.at(5);q.dispatchEvent(new Event('success'));
    f.at(10);const tx=q.result.transaction('revision','readwrite');
    tx.objectStore('revision').put('synthetic','key');
    f.at(25);tx.dispatchEvent(new Event('error',{bubbles:true,cancelable:true}));
    assert.deepEqual(summarizeCreationRevisionTrace(t.snapshot()),{
      revision:'write-error',openMs:5,openBudget:'within',openStore:'present',
      openTransactions:1,openClosed:'no',
    });
    f.at(35);tx.dispatchEvent(new Event('complete'));
    assert.deepEqual(summarizeCreationRevisionTrace(t.snapshot()),{
      revision:'write-ok',openMs:5,openBudget:'within',openStore:'present',
      openTransactions:1,openClosed:'no',txOp:'put',txMs:25,txAbort:'not-seen',
    });
  }finally{assert.equal(t.restore(),true);}
});

test('pre-open inventory timing preserves native promise and records no names or payload',async()=>{
  const f=fixture();let settle;const pending=new Promise(resolve=>{settle=resolve});
  const native=f.factory.databases=function(){assert.equal(this,f.factory);return pending};
  const t=installCreationRevisionTrace(f.deps,true);
  assert.deepEqual(t.snapshot().inventory,{state:'not-started'});
  assert.equal(f.factory.databases(),pending);
  f.at(4000);assert.deepEqual(t.snapshot().inventory,{state:'pending',elapsedMs:4000});
  f.at(4500);settle([{name:'private-canary',version:7}]);await pending;
  assert.deepEqual(t.snapshot().inventory,{state:'fulfilled',elapsedMs:4500});
  f.factory.open(target,1);f.at(6000);await f.factory.databases();
  assert.deepEqual(t.snapshot().inventory,{state:'fulfilled',elapsedMs:4500});
  assert.ok(!JSON.stringify(t.snapshot()).includes('private-canary'));
  assert.equal(t.restore(),true);assert.equal(f.factory.databases,native);
});
test('pre-open inventory timing keeps multiple or unavailable evidence conservative',async()=>{
  const f=fixture(),fault=Error('private-canary');
  f.factory.databases=()=>Promise.reject(fault);
  const t=installCreationRevisionTrace(f.deps,true);
  const p=f.factory.databases();f.at(3);await assert.rejects(p,e=>e===fault);
  assert.deepEqual(t.snapshot().inventory,{state:'rejected',elapsedMs:3});
  await assert.rejects(f.factory.databases(),e=>e===fault);
  assert.deepEqual(t.snapshot().inventory,{state:'multiple'});
  const foreign=()=>{};f.factory.databases=foreign;assert.equal(t.restore(),false);assert.equal(f.factory.databases,foreign);
  const g=fixture(),u=installCreationRevisionTrace(g.deps,true);
  assert.deepEqual(u.snapshot().inventory,{state:'unknown'});assert.equal(u.restore(),true);
  const h=fixture();h.factory.databases=()=>{throw fault};const v=installCreationRevisionTrace(h.deps,true);
  assert.throws(()=>h.factory.databases(),e=>e===fault);assert.deepEqual(v.snapshot().inventory,{state:'threw',elapsedMs:0});assert.equal(v.restore(),true);
  const j=fixture();const native=j.factory.databases=()=>Promise.resolve([]);const w=installCreationRevisionTrace(j.deps);
  assert.equal(j.factory.databases,native);assert.equal(w.snapshot().inventory,undefined);assert.equal(w.restore(),true);
});
