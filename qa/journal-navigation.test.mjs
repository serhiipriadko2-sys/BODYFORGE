import test from 'node:test';
import assert from 'node:assert/strict';
import {runInNewContext} from 'node:vm';
import {navigateJournalDocument,reloadJournalDocument} from './journal-navigation.mjs';

const origin='http://127.0.0.1:4191', url=origin+'/';
const contextError=message=>Error(JSON.stringify({code:-32000,message}));
function clock(){
  let time=0;
  return {now:()=>time,pause:async ms=>{time+=ms},pollMs:5,timeoutMs:20};
}
function fixture({initial={location:{href:'about:blank'},window:{}},frames=[],response={frameId:'owned'},dispatchError}={}){
  const commands=[],reads=[];
  let dispatched=false;
  return {commands,reads,tab:{
    async cdp(method,params){
      commands.push({method,params});
      if(dispatchError)throw dispatchError;
      dispatched=true;return response;
    },
    async js(expression){
      reads.push(expression);
      const frame=dispatched?frames.shift()??initial:initial;
      if(frame instanceof Error)throw frame;
      const result=runInNewContext(expression,frame);
      // CDP returns JSON values by value, not VM objects.
      return typeof result==='object'&&result!==null?JSON.parse(JSON.stringify(result)):result;
    },
  }};
}
const page=(href=url,marker)=>({location:{href},window:marker===undefined?{}:{__journalDocument:marker}});
test('initial journal navigation retries only recognized context transitions and rejects a different same-origin URL',async()=>{
  const f=fixture({frames:[contextError('Execution context was destroyed'),page(origin+'/wrong'),page()]});
  await navigateJournalDocument(f.tab,url,clock());
  assert.deepEqual(f.commands,[{method:'Page.navigate',params:{url}}]);
  assert.equal(f.reads.length,4);
});
test('refuses a nonblank target, failed acknowledgement and an unexpected download',async()=>{
  for(const options of [{initial:page()},{response:{}},{response:{frameId:'owned',errorText:'net::ERR_ABORTED'}},{response:{frameId:'owned',isDownload:true}}]){
    const f=fixture(options);
    await assert.rejects(navigateJournalDocument(f.tab,url,clock()),/Journal initial/);
    assert.ok(f.commands.length<=1);
  }
});
test('navigation timeout or unrelated protocol failure never replays an action',async()=>{
  const loss=Error('Page.navigate timeout');
  const f=fixture({dispatchError:loss});
  await assert.rejects(navigateJournalDocument(f.tab,url,clock()),e=>e===loss);
  assert.equal(f.commands.length,1);assert.equal(f.reads.length,1);
  const unrelated=Error('Execution context was destroyed');
  const other=fixture({frames:[unrelated,page()]});
  await assert.rejects(navigateJournalDocument(other.tab,url,clock()),e=>e===unrelated);
  assert.equal(other.commands.length,1);
});
test('reload must observe a new document at the exact old URL, not a stale or different same-origin page',async()=>{
  const f=fixture({initial:page(),frames:[page(url,1),contextError('Cannot find context with specified id'),page(origin+'/wrong'),page()]});
  assert.equal(await reloadJournalDocument(f.tab,origin,clock()),1);
  assert.deepEqual(f.commands,[{method:'Page.reload',params:{ignoreCache:true}}]);
  assert.equal(f.reads.length,5);
});
test('reload refuses foreign origin and persistent stale document; never sends another reload',async()=>{
  const foreign=fixture({initial:page('http://127.0.0.1:4192/')});
  await assert.rejects(reloadJournalDocument(foreign.tab,origin,clock()),/source unconfirmed/);
  assert.equal(foreign.commands.length,0);
  const stale=fixture({initial:page()});
  await assert.rejects(reloadJournalDocument(stale.tab,origin,clock()),/TIMEOUT new journal document after reload/);
  assert.equal(stale.commands.length,1);
});
