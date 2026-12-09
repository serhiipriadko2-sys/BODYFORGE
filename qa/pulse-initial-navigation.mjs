import assert from 'node:assert/strict';
import {navigateInitialScreen} from './screen-initial-navigation.mjs';

// Only the first navigation of an owned, initially blank, disposable tab.
// Never replay Page.navigate: read back the actual document on a typed timeout.
export async function navigateInitialPulse({cdp, js, until, target, entry, seed}) {
  await cdp('Page.bringToFront');
  assert.equal(await js("location.href==='about:blank'"),true,'owned initial pulse tab must be blank');
  const fresh='location.href==='+JSON.stringify(target)+'&&document.readyState!=="loading"&&'+
    'document.visibilityState==="visible"&&Array.from(document.scripts).some(s=>s.getAttribute("src")==='+JSON.stringify(entry)+')&&'+
    'document.querySelector(".app-shell")?.dataset.fighterCreated==="true"&&'+
    'localStorage.getItem("bodyforge:pilot:v1")==='+JSON.stringify(seed);
  return navigateInitialScreen(()=>cdp('Page.navigate',{url:target}),
    async()=>await until(fresh,'fresh synthetic pulse document')===true);
}
