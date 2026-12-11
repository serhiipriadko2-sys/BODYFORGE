import test from 'node:test';
import assert from 'node:assert/strict';
import { createMobileFighter, creationWallet } from './mobile-fighter-creation.mjs';
import { parseMobileWalletFailure } from './mobile-wallet-evidence.mjs';
import { confirmCreatedReceipt } from './receipt-pair.mjs';

function rig({answers=['settled','settled'],persistError,receiptError,view=true,dispatch=false,readBoundary}={}){
  const events=[],reports=[];let calls=0,time=0;
  const confirm=probe=>confirmCreatedReceipt(probe,{
    timeoutMs:1000,intervalMs:50,now:()=>time,sleep:async ms=>{time+=ms}
  });
  const deps={
    cdp:async method=>events.push(method),
    until:async (expr,label)=>{events.push(label);assert.equal(typeof expr,'string');
      if(label==='fighter creation acknowledged in UI and storage'&&persistError)throw persistError;},
    js:async expr=>{
      if(expr.includes('function inspectMobileWalletFailureContext('))return {wallet:'absent',view:'ready',issue:'none'};
      if(expr.includes('async function inspectMobileWallet(')){
        calls++;time++;
        assert.ok(expr.includes(JSON.stringify(creationWallet)));
        if(receiptError)throw receiptError;
        return answers[calls-1]??'write-busy';
      }
      if(expr.includes('e.click();return true')){
        const create=expr.includes('document.querySelector("#onboarding .forge-solid-button")');
        events.push(create?'create-click':'build-click');
        if(create){assert.ok(expr.includes("getAttribute('aria-pressed')!=='true'"));return !dispatch}
        return true;
      }
      events.push('view-read');return view;
    },
    check:(ok,label)=>{assert.equal(ok,true,label);events.push(label)},
    report:marker=>reports.push(parseMobileWalletFailure(marker)),
    confirm,readBoundary
  };
  return {run:()=>createMobileFighter(deps),events,reports,calls:()=>calls};
}
test('creation dispatches once, verifies persisted state, then confirms two independent receipts',async()=>{
  const r=rig({answers:['write-busy','settled','write-busy','settled']});
  await r.run();
  assert.equal(r.calls(),4);
  assert.equal(r.events.filter(e=>e==='create-click').length,1);
  assert.equal(r.events.filter(e=>e==='build-click').length,1);
  assert.equal(r.events.filter(e=>e==='view-read').length,2);
  assert.ok(r.events.indexOf('fighter creation acknowledged in UI and storage')<r.events.indexOf('view-read'));
  assert.ok(r.events.includes('created fighter has two exact settled zero-reward receipts'));
  assert.deepEqual(r.reports,[]);
});
test('failed creation dispatch or persistence emits a bounded semantic failure and does not retry the click',async()=>{
  for(const [options,status] of [[{dispatch:true},'creation-dispatch-unconfirmed'],[{persistError:Error('synthetic timeout')},'creation-persist-unconfirmed']]){
    const r=rig(options);await assert.rejects(r.run());
    assert.equal(r.calls(),0);
    assert.equal(r.events.filter(e=>e==='create-click').length,1);
    assert.deepEqual(r.reports,[{stage:'fighter-create',status,wallet:'absent',view:'ready',issue:'none'}]);
  }
});
test('mismatch after a first settled receipt is not retried into success',async()=>{
  const r=rig({answers:['settled','receipt-mismatch','settled']});
  await assert.rejects(r.run());
  assert.equal(r.calls(),2);
  assert.equal(r.reports[0].status,'receipt-mismatch');
});
test('CDP failure during receipt confirmation is retained as semantic failure',async()=>{
  const error=Object.assign(Error('synthetic transport'),{code:'MOBILE_CDP_TIMEOUT'});
  const r=rig({receiptError:error});
  await assert.rejects(r.run(),err=>err===error);
  assert.equal(r.reports[0].status,'probe-transport-unavailable');
});
test('a settled wallet without created UI cannot authorize the next operation',async()=>{
  const r=rig({view:false,answers:['settled','settled']});
  await assert.rejects(r.run());
  assert.ok(r.calls()>=2);
  assert.equal(r.reports[0].stage,'fighter-create');
  assert.ok(!r.events.includes('created fighter has two exact settled zero-reward receipts'));
});

test('creation failure includes bounded native revision evidence without replaying creation',async()=>{
  const failure=Error('synthetic persistence timeout');
  let observed=0;
  const r=rig({persistError:failure,readBoundary:async()=>{
    observed++;return {revision:'read-abort',openMs:10,openBudget:'within',
      openStore:'present',openTransactions:1,openClosed:'yes'};
  }});
  await assert.rejects(r.run(),err=>err===failure);
  assert.equal(observed,1);
  assert.equal(r.events.filter(e=>e==='create-click').length,1);
  assert.deepEqual(r.reports,[{stage:'fighter-create',status:'creation-persist-unconfirmed',
    wallet:'absent',view:'ready',issue:'none',revision:'read-abort',openMs:10,
    openBudget:'within',openStore:'present',openTransactions:1,openClosed:'yes'}]);
});
test('failed revision observation does not mask the original creation failure',async()=>{
  const failure=Error('synthetic persistence timeout');
  const r=rig({persistError:failure,readBoundary:async()=>{throw Error('private diagnostic error')}});
  await assert.rejects(r.run(),err=>err===failure);
  assert.equal(r.events.filter(e=>e==='create-click').length,1);
  assert.deepEqual(r.reports,[{stage:'fighter-create',status:'creation-persist-unconfirmed',
    wallet:'absent',view:'ready',issue:'none'}]);
});

test('receipt-inventory, read, and digest diagnostics remain failures and never replay creation',async()=>{
  for(const status of ['probe-inventory-unavailable','probe-receipt-unavailable','probe-digest-unavailable']){
    const r=rig({answers:['settled',status,'settled']});await assert.rejects(r.run());
    assert.equal(r.calls(),2);
    assert.equal(r.reports[0].status,status);
    assert.equal(r.events.filter(e=>e==='create-click').length,1);
  }
});

test('evaluation failure is not misattributed to transport when no timeout code was observed',async()=>{
  const error=Error('private runtime error');
  const r=rig({receiptError:error});
  await assert.rejects(r.run(),err=>err===error);
  assert.equal(r.reports[0].status,'probe-evaluate-unavailable');
  assert.equal(r.events.filter(e=>e==='create-click').length,1);
});
