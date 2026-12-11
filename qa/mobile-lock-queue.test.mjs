import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {mobileQueueSample,runMobileQueueWorker,beginMobileQueueObservation,summarizeMobileLockQueue} from './mobile-lock-queue.mjs';
const name='bodyforge:pilot:v1:write';
const lock=clientId=>({name,mode:'exclusive',clientId});
const row=(from,to,held=0,pending=0,pair='none')=>({from,to,held,pending,pair});
const raw=rows=>({kind:'result',rows,attempts:rows.length});
const interval={start:100,end:1000};

test('queue snapshot emits bounded counts and relation only, not owner identifiers',()=>{
  const sample=vm.runInNewContext('('+mobileQueueSample.toString()+')');
  const actual=sample({held:[lock('private-one'),{name:'other-secret'}],pending:[lock('private-two')]},100,101);
  assert.deepEqual(JSON.parse(JSON.stringify(actual)),row(100,101,1,1,'other'));
  assert.ok(!JSON.stringify(actual).includes('private'));
  assert.equal(sample({held:[lock('same')],pending:[lock('same')]},1,2).pair,'same');
  assert.equal(sample({held:[lock(undefined)],pending:[lock('different')]},1,2).pair,'unknown');
  assert.equal(sample({held:[lock('a')],pending:Array.from({length:25},()=>lock('b'))},1,2).pending,16);
  assert.equal(sample({},1,2),null);
});
test('only queries fully inside the observed wait contribute to evidence',()=>{
  const value=summarizeMobileLockQueue(raw([
    row(90,110,1,1,'same'),row(200,201,1,1,'same'),
    row(450,451,1,1,'other'),row(700,701,0,1),row(900,901),
    row(990,1010,1,1,'other')
  ]),interval);
  assert.deepEqual(value,{status:'observed',samples:4,heldAndQueued:2,sameClientPair:1,
    otherClientPair:1,queuedWithoutHolder:1,noPending:1,heldWithoutPending:0,empty:1,observedMs:701,maxGapMs:250});
  assert.deepEqual(summarizeMobileLockQueue(raw([row(0,200)]),interval),{status:'no-overlap'});
  assert.deepEqual(summarizeMobileLockQueue(raw([row(0,1300)]),{start:0,end:1400}),{status:'no-overlap'});
});
test('no pending requests cannot hide an already occupied native lock',()=>{
  const held=summarizeMobileLockQueue(raw([row(200,201,1,0),row(450,451,1,0)]),interval);
  const empty=summarizeMobileLockQueue(raw([row(200,201),row(450,451)]),interval);
  assert.equal(held.noPending,empty.noPending);
  assert.equal(held.heldWithoutPending,2);
  assert.equal(held.empty,0);
  assert.equal(empty.heldWithoutPending,0);
  assert.equal(empty.empty,2);
  for(const sample of [held,empty])assert.equal(sample.samples,sample.heldAndQueued+sample.queuedWithoutHolder+sample.heldWithoutPending+sample.empty);
});
test('unavailable, malformed, contradictory or unordered observations cannot prove empty queue',()=>{
  for(const value of [null,raw([row(200,201,1,1,'none')]),raw([row(200,201,0,0,'same')]),
    raw([row(400,401),row(300,301)]),raw([row(200,201,17,1)]),
    {...raw([row(200,201)]),attempts:0},raw(Array.from({length:121},(_,i)=>row(i,i)))])
    assert.deepEqual(summarizeMobileLockQueue(value,interval),{status:'unknown'});
  assert.deepEqual(summarizeMobileLockQueue(raw([]),null),{status:'unknown'});
});
test('worker uses only read-only queue query and stops without exporting client IDs',async()=>{
  let done,queries=0;
  const received=new Promise(resolve=>{done=resolve});
  const self={postMessage(value){if(value.kind==='result')done(value)}};
  const source='('+runMobileQueueWorker.toString()+')('+mobileQueueSample.toString()+')';
  vm.runInNewContext(source,{self,performance:{timeOrigin:1000,now:()=>queries},
    navigator:{locks:{async query(){queries++;return {held:[lock('a')],pending:[lock('b')]}}}},
    setTimeout:fn=>setTimeout(fn,1)});
  await new Promise(resolve=>setTimeout(resolve,12));
  self.onmessage({data:'stop'});
  const value=await received;
  assert.ok(value.rows.length>0&&value.attempts<=120);
  assert.ok(value.rows.every(r=>r.pair==='other'));
  assert.ok(!JSON.stringify(value).includes('clientId'));
  const stopped=queries;await new Promise(resolve=>setTimeout(resolve,5));assert.equal(queries,stopped);
});
test('worker startup failure is observational and returns no queue evidence',async()=>{
  const begin=vm.runInNewContext('('+beginMobileQueueObservation.toString()+')',{URL:{createObjectURL(){throw Error('denied')}},Blob,clearTimeout,setTimeout});
  const observer=await begin('');
  assert.equal(await observer.stop(),null);
  observer.close();
});

test('retain a fresh pre-request lock snapshot without attributing its owner',()=>{
 const value=summarizeMobileLockQueue(raw([row(10,99,1,0),row(200,201,1,0)]),interval);
 assert.equal(value.prior,'held');assert.equal(value.priorAgeMs,1);
 const crossing=summarizeMobileLockQueue(raw([row(90,110,1,0),row(200,201,1,0)]),interval);
 assert.equal(crossing.prior,undefined);
 const stale=summarizeMobileLockQueue(raw([row(0,1,1,0),row(900,901,1,0)]),{start:800,end:1000});
 assert.equal(stale.prior,undefined);
});
test('queue evidence uses only a canonical bounded typed envelope',async()=>{
 const {mobileQueueEvidenceMarker:encode,parseMobileQueueEvidence:decode}=await import('./mobile-lock-queue.mjs');
 assert.equal(typeof encode,'function');assert.equal(typeof decode,'function');
 const sample=summarizeMobileLockQueue(raw([row(10,99,1,0),row(200,201,1,0)]),interval);
 const marker=encode('daily-login',sample);
 assert.equal(marker,'BF_MOBILE_QUEUE_EVIDENCE daily-login observed 1 0 0 0 0 1 1 0 1 799 held 1');
 assert.deepEqual(decode(marker),{stage:'daily-login',...sample});
 for(const value of [marker+' private-canary',marker.replace('daily-login','unknown-stage'),
  marker.replace(' observed 1 ',' observed 121 '),marker.replace('held 1','held 501'),
  marker.replace(' observed 1 0 0 0 0 1 1 0 ',' observed 1 0 0 0 0 1 0 0 '),
  marker.replace(' observed 1 ',' observed 01 '),marker+'x'.repeat(300)])assert.equal(decode(value),null);
 assert.equal(encode('daily-login',{...sample,private:'canary'}),null);
 assert.deepEqual(decode(encode('fighter-create',{status:'no-overlap'})),{stage:'fighter-create',status:'no-overlap'});
 assert.equal(encode('outfit-reload',sample),null);
});
test('daily reward uses the same once-only traced write boundary as a purchase',async()=>{
 const {readFileSync}=await import('node:fs');
 const source=readFileSync(new URL('./mobile-e2e.mjs',import.meta.url),'utf8');
 assert.ok(source.includes("await tracedWalletAction('daily-login','#quests .quest-button',"));
 assert.ok(!source.includes("await waitMobileWallet('daily-login'"));
 assert.ok(!source.includes("await click('#quests .quest-button')"));
});
