// Mobile QA only. One creation dispatch; independently verify its durable receipt.
import { mobileWalletProbeExpression, inspectMobileWalletFailureContext, mobileWalletFailureMarker } from './mobile-wallet-evidence.mjs';
import { confirmCreatedReceipt } from './receipt-pair.mjs';

export const creationWallet=Object.freeze({coins:0,arms:0,outfit:'base',loginClaimed:false,build:'solid',xp:0,workoutCount:0});
const build='.build-options button:nth-child(2)',create='#onboarding .forge-solid-button';
const target=selector=>'document.querySelector('+JSON.stringify(selector)+')';
const ready="document.visibilityState==='visible'&&!document.querySelector('[data-storage-status]')&&document.querySelector('.app-shell')?.dataset.fighterCreated==='false'&&";
const usable=selector=>{const e=target(selector);return e+'?.disabled===false&&'+e+'.isConnected&&'+e+'.getClientRects().length>0'};
const dispatch=selector=>'(()=>{const e='+target(selector)+";if(!e||!e.isConnected||e.disabled||!e.getClientRects().length||document.visibilityState!=='visible'||document.querySelector('[data-storage-status]')||document.querySelector('.app-shell')?.dataset.fighterCreated!=='false'||(e.matches('#onboarding .forge-solid-button')&&document.querySelector('.build-options button:nth-child(2)')?.getAttribute('aria-pressed')!=='true'))return false;e.click();return true})()";
const created="document.querySelector('.app-shell')?.dataset.fighterCreated==='true'&&!document.querySelector('[data-storage-status]')";
const primary= "JSON.parse(localStorage.getItem('bodyforge:pilot:v1')||'null')?.game?.created===true";

export async function createMobileFighter({cdp,js,until,check,report,confirm=confirmCreatedReceipt,readBoundary=async()=>undefined}){
  let status='creation-dispatch-unconfirmed';
  try{
    await cdp('Page.bringToFront');
    await until(ready+usable(build),'visible uncreated onboarding ready');
    check(await js(dispatch(build)),'synthetic solid build selected once');
    await until(ready+target(build)+"?.getAttribute('aria-pressed')==='true'&&"+usable(create),'solid selection and creation button ready');
    check(await js(dispatch(create)),'synthetic fighter creation dispatched once');
    status='creation-persist-unconfirmed';
    await until(created+'&&'+primary,'fighter creation acknowledged in UI and storage');
    status='probe-unavailable';
    const settled=await confirm(async()=>{
      status='probe-evaluate-unavailable';
      let result;
      try{result=await js(mobileWalletProbeExpression(creationWallet,true));}
      catch(error){
        if(error?.code==='MOBILE_CDP_TIMEOUT'||error?.code==='QA_CDP_TIMEOUT'||error?.code==='QA_CDP_CLOSED'||error?.code==='QA_CDP_SOCKET_ERROR')status='probe-transport-unavailable';
        throw error;
      }
      status=result==='settled'?'creation-receipt-unconfirmed':result;
      if(result==='write-busy')return result;
      if(result!=='settled')return 'unsettled';
      status='creation-view-unconfirmed';
      if(!await js(created))return 'unsettled';
      status='creation-receipt-unconfirmed';
      return 'settled';
    });
    check(settled===true,'created fighter has two exact settled zero-reward receipts');
  }catch(error){
    const context=await js('('+inspectMobileWalletFailureContext.toString()+')('+JSON.stringify(creationWallet)+')').catch(()=>undefined);
    // Observe the failed attempt; never replay creation or replace its original error.
    let boundary;
    try{boundary=await readBoundary();}catch{/* Diagnostic failure is not a storage result. */}
    report(mobileWalletFailureMarker('fighter-create',status,context,boundary));
    throw error;
  }
}
