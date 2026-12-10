// QA-only navigation for a new owned journal tab or a deliberate reload.
// Repeat read-only freshness probes, never the navigation command.
import {waitForExpectedNavigation} from './owned-chrome.mjs';
const navigationFailure=message=>Object.assign(Error(message),{code:'QA_JOURNAL_NAVIGATION'});
async function fresh(probe,label,timing){
  try{await waitForExpectedNavigation(probe,label,timing)}
  catch(error){
    if(error?.message==='TIMEOUT '+label)throw Object.assign(error,{code:'QA_JOURNAL_READINESS_TIMEOUT'});
    throw error;
  }
}

export async function navigateJournalDocument(tab, url, timing) {
  if(await tab.js("location.href==='about:blank'")!==true)
    throw navigationFailure('Journal initial tab is not blank');
  const response=await tab.cdp('Page.navigate',{url});
  if(!response||typeof response.frameId!=='string'||!response.frameId||response.errorText||response.isDownload)
    throw navigationFailure('Journal initial navigation failed');
  // Do not wait for app mount here: seeded crash tests intentionally arm
  // their debugger at a storage boundary while the application is loading.
  await fresh(()=>tab.js('location.href==='+JSON.stringify(url)),
    'new journal document',timing);
}

export async function reloadJournalDocument(tab, origin, timing) {
  const before=await tab.js('({href:location.href,marker:window.__journalDocument=(window.__journalDocument||0)+1})');
  if(!before||typeof before.href!=='string'||new URL(before.href).origin!==origin||
      !Number.isSafeInteger(before.marker)||before.marker<1)
    throw navigationFailure('Journal reload source unconfirmed');
  await tab.cdp('Page.reload',{ignoreCache:true});
  await fresh(()=>tab.js('window.__journalDocument===undefined && location.href==='+JSON.stringify(before.href)),
    'new journal document after reload',timing);
  return before.marker;
}
