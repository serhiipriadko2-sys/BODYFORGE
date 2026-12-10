// Real saved values and avatar readiness on the verified production preview.
// All writes are synthetic and confined to a disposable Chrome profile.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {requirePreviewOrigin,waitForOwnedBrowser,newOwnedPage,cleanupOwnedChrome} from './owned-chrome.mjs';
import {MAX_RECOVERY_DIAGNOSTIC_LENGTH,screenContentFailureCode} from './release-gate-diagnostics.mjs';
import {installCreationRevisionTrace,summarizeCreationRevisionTrace} from './creation-revision-trace.mjs';
import {observeBackupCreationEvidence,formatBackupCreationEvidence} from './backup-create-evidence.mjs';
import {inspectMobileWallet} from './mobile-wallet-evidence.mjs';
import {confirmCreatedReceipt} from './receipt-pair.mjs';

const origin=process.env.BODYFORGE_QA_ORIGIN;
const prefix='bf-screen-content-';
let profile,chrome,identity,ws,creationTrace,seq=0,checks=0,stage='preflight',visual='not-requested';
const pending=new Map(),errors=[];
const pause=ms=>new Promise(r=>setTimeout(r,ms));
function check(value,label){assert.ok(value,label);checks++;console.log('PASS',label);}
function cdp(method,params={},timeout=15000){
  return new Promise((resolve,reject)=>{
    const id=++seq,timer=setTimeout(()=>{pending.delete(id);reject(Object.assign(Error('CDP timeout: '+method),{code:'QA_CDP_TIMEOUT'}));},timeout);
    pending.set(id,{resolve,reject,timer});
    try{ws.send(JSON.stringify({id,method,params}));}
    catch{pending.delete(id);clearTimeout(timer);reject(Object.assign(Error('CDP send failed'),{code:'QA_CDP_SEND'}));}
  });
}
async function js(expression,awaitPromise=false){
  const r=await cdp('Runtime.evaluate',{expression,returnByValue:true,awaitPromise});
  if(r.exceptionDetails)throw Object.assign(Error('page evaluation failed'),{code:'QA_SCREEN_EVALUATION'});
  return r.result.value;
}
async function until(expression,label,timeout=30000){
  const end=Date.now()+timeout;
  while(Date.now()<end){if(await js(expression))return;await pause(150);}
  throw Object.assign(Error('TIMEOUT '+label),{code:'QA_SCREEN_READINESS_TIMEOUT'});
}
async function go(index,screen){
  await js('document.querySelectorAll(".mobile-nav button")['+index+'].click()');
  await until('document.querySelector(".app-shell")?.dataset.screen==='+JSON.stringify(screen),'screen '+screen);
}
async function pressKey(key, virtualKey, text) {
  const params = {key, code: key, windowsVirtualKeyCode: virtualKey, nativeVirtualKeyCode: virtualKey};
  await cdp('Input.dispatchKeyEvent', {type: 'keyDown', ...params, ...(text && {text, unmodifiedText: text})});
  await cdp('Input.dispatchKeyEvent', {type: 'keyUp', ...params});
}
async function checkKeyboardBypass(width, mobile) {
  await cdp('Emulation.setDeviceMetricsOverride', {width, height: 900, deviceScaleFactor: 1, mobile});
  const navigation = await cdp('Page.navigate', {url: origin + '/?keyboard=' + width});
  assert.ok(!navigation.errorText);
  await until(`location.search === '?keyboard=${width}' && !!document.querySelector('#onboarding')`, 'onboarding at ' + width);
  const before = await js(savedBytes);
  await pressKey('Tab', 9);
  const firstFocus = await js('document.activeElement?.textContent?.trim()');
  check(firstFocus === 'К основному содержимому', 'first Tab offers content bypass at ' + width + ' CSS px (received: ' + firstFocus + ')');
  check(await js(`(() => {
    const e = document.activeElement, r = e.getBoundingClientRect();
    return e.matches('a[href="#main-content"]:focus-visible') && r.width >= 44 && r.height >= 44 &&
      r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight &&
      e.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)) &&
      document.documentElement.scrollWidth <= document.documentElement.clientWidth;
  })()`), 'focused link is visible, unobscured and at least 44 px at ' + width);
  await pressKey('Enter', 13, '\r');
  await until("document.activeElement === document.querySelector('main#main-content')", 'focus moved to main at ' + width);
  await pressKey('Tab', 9);
  check(await js("document.activeElement.closest('main#main-content') !== null"),
    'next Tab stays inside the page content at ' + width);
  check(await js(savedBytes) === before, 'keyboard bypass leaves saved progress bytes unchanged at ' + width);
}
async function accessibleName(selector, role, expected, label) {
  const {root}=await cdp('DOM.getDocument',{depth:0});
  const {nodeIds}=await cdp('DOM.querySelectorAll',{nodeId:root.nodeId,selector});
  assert.equal(nodeIds.length,1,'unique AX fixture '+label);
  const {nodes}=await cdp('Accessibility.getPartialAXTree',{nodeId:nodeIds[0],fetchRelatives:false});
  const node=nodes[0];
  check(node&&!node.ignored&&node.role?.value===role&&node.name?.value===expected,'activity AX '+label);
}
async function checkActivityCopy(limited) {
  const day=await js('document.querySelector(".pulse-date-button:last-child").dataset.pulseDate');
  const olderDay=await js('document.querySelector(".pulse-date-button:first-child").dataset.pulseDate');
  const formatDay=key=>new Intl.DateTimeFormat('ru-RU',{dateStyle:'full',calendar:'gregory',timeZone:'UTC'}).format(new Date(key+'T12:00:00Z'));
  const date=formatDay(day),older=formatDay(olderDay);
  await accessibleName('.pulse-chart-summary','group',limited
    ? 'Полные подходы: не менее 1. Повторы: не менее 20'
    : '1 полный подход. 20 повторений',limited?'partial summary':'exact summary');
  await accessibleName('.pulse-date-button:last-child','button',date+': '+(limited
    ? 'Завершённые подходы: не менее 1' : '1 завершённый подход'),limited?'partial dated set':'exact dated set');
  await accessibleName('.pulse-date-button:first-child','button',older+': '+(limited
    ? 'нет доступных данных' : '0 завершённых подходов'),limited?'unknown dated set':'known zero dated set');
  await js('document.querySelector(".pulse-date-button:first-child").click()');
  check(await js('document.querySelector(".pulse-day-detail [class=sr-only]").textContent')===
    older+': '+(limited?'Нет данных за день':'0 подходов. 0 повторений'),limited?'activity status reports unknown day':'activity status reports known zero');
  await js('document.querySelector(".pulse-date-button:last-child").click()');
  check(await js('document.querySelector(".pulse-day-detail time")?.getAttribute("datetime")')===day,
    'activity selected date retains its machine-readable calendar key');
  check(await js('document.querySelector(".pulse-day-detail [class=sr-only]").textContent')===
    date+': '+(limited?'Подходы: не менее 1. Повторы: не менее 20':'1 подход. 20 повторений'),limited?'activity status reports lower bound':'activity status reports exact day');
}
async function checkActivityLanguage(limited) {
  const change=async(id,value)=>{
    await js('(()=>{const e=document.getElementById('+JSON.stringify(id)+');e.value='+JSON.stringify(value)+';e.dispatchEvent(new Event("change",{bubbles:true}));return true})()');
  };
  const measure='JSON.stringify({range:document.querySelector("#pulse-activity-range").value,selected:document.querySelector(".pulse-day-detail").dataset.selectedDay,dates:[...document.querySelectorAll(".pulse-date-button")].map(e=>[e.dataset.pulseDate,e.getAttribute("aria-pressed")]),sets:document.querySelector("[data-period-sessions]").dataset.periodSessions,reps:document.querySelector("[data-period-reps]").dataset.periodReps,days:document.querySelector("[data-period-active-days]").dataset.periodActiveDays,delta:document.querySelector("[data-pulse-delta]").dataset.pulseDelta,points:[...document.querySelectorAll(".pulse-linechart circle")].map(e=>[e.getAttribute("cx"),e.getAttribute("cy"),e.getAttribute("r")])})';
  const stored=await js(savedBytes);
  const marker=limited?'partial':'complete';
  check(await js('document.querySelector(".pulse-trend-card").lang==="ru"&&document.querySelector("#pulse-activity-language").value==="ru"'),'activity locale Russian default '+marker);
  for(const period of ['7','30']){
    await change('pulse-activity-range',period);
    await until('document.querySelectorAll(".pulse-date-button").length==='+period,'locale period fixture');
    await js('document.querySelector(".pulse-date-button:last-child").click()');
    const exact=await js(measure);
    const day=JSON.parse(exact).selected;
    const date=new Intl.DateTimeFormat('en-US',{dateStyle:'full',calendar:'gregory',timeZone:'UTC'}).format(new Date(day+'T12:00:00Z'));
    await change('pulse-activity-language','en');
    await until('document.querySelector(".pulse-trend-card").lang==="en"','English locale applied');
    check(await js(measure)===exact,'activity locale preserves values, dates and graph '+marker+' '+period);
    await accessibleName('.pulse-chart-summary','group',limited?'Full sets: at least 1. Repetitions: at least 20':'1 full set. 20 repetitions','English summary '+marker+' '+period);
    await accessibleName('.pulse-date-button:last-child','button',date+': '+(limited?'Completed sets: at least 1':'1 completed set'),'English selected date '+marker+' '+period);
    check(await js('document.querySelector(".pulse-day-detail .sr-only").textContent')===date+': '+(limited?'Sets: at least 1. Repetitions: at least 20':'1 set. 20 repetitions'),'activity English selected detail '+marker+' '+period);
    check(await js('document.querySelector(".pulse-trend-card").getAttribute("aria-label")==="Workout activity"&&document.querySelector("#pulse-activity-language").getAttribute("aria-label")==="Statistics language"&&document.querySelector("#pulse-activity-range").getAttribute("aria-label")==="Activity period"&&document.querySelector("#pulse-activity-range option:checked").textContent==="Last '+period+' days"&&document.querySelector(".pulse-metric-action button").textContent.trim()==="Workout"'),'activity English controls '+marker+' '+period);
    check(await js('document.querySelector(".pulse-linechart").getAttribute("aria-label")')===(limited?'Activity over '+period+' days from available records. Gaps indicate days with no data.':'Activity over '+period+' days. Total: 1 completed set. Select a date below the chart for details.'),'activity English chart explanation '+marker+' '+period);
    await js('document.querySelector(".pulse-date-button:first-child").click()');
    const unknown=await js(measure);
    const older=JSON.parse(unknown).selected;
    const oldDate=new Intl.DateTimeFormat('en-US',{dateStyle:'full',calendar:'gregory',timeZone:'UTC'}).format(new Date(older+'T12:00:00Z'));
    await accessibleName('.pulse-date-button:first-child','button',oldDate+': '+(limited?'no available data':'0 completed sets'),'English older date '+marker+' '+period);
    check(await js('document.querySelector(".pulse-day-detail .sr-only").textContent')===oldDate+': '+(limited?'No data for this day':'0 sets. 0 repetitions'),'activity English zero versus missing '+marker+' '+period);
    if(!limited){
      for(const width of [320,390,428,1280]){
        await cdp('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:width<740});
        await until('innerWidth==='+width,'language viewport');
        const result=await js('(()=>{const card=document.querySelector(".pulse-trend-card"),cr=card.getBoundingClientRect();const controls=[document.querySelector("#pulse-activity-language"),document.querySelector("#pulse-activity-range")];return {fit:controls.every(e=>{e.scrollIntoView({block:"center",inline:"nearest",behavior:"instant"});const r=e.getBoundingClientRect(),dock=document.querySelector(".mobile-nav").getBoundingClientRect();return r.width>=44&&r.height>=44&&r.left>=Math.max(0,cr.left)-1&&r.right<=Math.min(innerWidth,cr.right)+1&&r.top>=-1&&r.bottom<=(dock.height?dock.top:innerHeight)+1&&e.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));}),width:innerWidth,scrollWidth:document.documentElement.scrollWidth}})()');
        if(!result.fit||result.scrollWidth>width+1)console.log('BF_ACTIVITY_LOCALE_LAYOUT_FAIL',JSON.stringify({width,period,result}));
        check(result.fit&&result.scrollWidth<=width+1,'activity locale layout '+width+' '+period);
      }
      await cdp('Emulation.setDeviceMetricsOverride',{width:390,height:900,deviceScaleFactor:1,mobile:true});
    }
    await change('pulse-activity-language','ru');
    await until('document.querySelector(".pulse-trend-card").lang==="ru"','Russian locale restored');
    check(await js(measure)===unknown,'activity locale restores Russian without resetting selection '+marker+' '+period);
  }
  await change('pulse-activity-range','7');
  await until('document.querySelectorAll(".pulse-date-button").length===7','locale period reset');
  await js('document.querySelector(".pulse-date-button:last-child").click()');
  check(await js(savedBytes)===stored,'activity locale switch preserves profile and backup '+marker);
}
async function checkActivityLanguageStorage() {
  const key='bodyforge:activity-language:v1', quoted=JSON.stringify(key);
  const preference=(language,status)=>'document.querySelector(".pulse-trend-card")?.lang==='+JSON.stringify(language)+'&&document.querySelector(".pulse-trend-card")?.dataset.languageStorage==='+JSON.stringify(status)+'&&document.querySelector("#pulse-activity-language")?.value==='+JSON.stringify(language);
  const raw='localStorage.getItem('+quoted+')';
  const switchTo=async(language)=>{
    await js('(()=>{const e=document.querySelector("#pulse-activity-language");e.value='+JSON.stringify(language)+';e.dispatchEvent(new Event("change",{bubbles:true}));return true})()');
  };
  const protectedBytes='JSON.stringify(Object.entries(localStorage).filter(([k])=>k!=='+quoted+').sort(([a],[b])=>a.localeCompare(b)))';
  // Snapshot only the disposable fixture, including progress, backup, avatar, steps and settings.
  const before=await js(protectedBytes);
  check(await js(raw)==='ru','activity preference Russian choice persisted');
  await switchTo('en');
  await until(preference('en','ready'),'English preference ready');
  check(await js(raw)==='en','activity preference explicit English write read-back');
  await go(0,'dashboard');await go(1,'challenge');
  await until(preference('en','ready'),'English preference after navigation');
  check(await js(raw)==='en','activity preference navigation retains English');
  await cdp('Page.reload',{ignoreCache:true});
  await until('document.querySelector(".app-shell")?.dataset.fighterCreated==="true"','language storage reload');
  await go(1,'challenge');
  await until(preference('en','ready')+'&&document.querySelector("[data-period-sessions]")?.dataset.periodSessions==="1"','English preference after reload');
  check(await js(raw)==='en','activity preference reload retains English');
  await accessibleName('.pulse-chart-summary','group','1 full set. 20 repetitions','persisted English summary');
  await js('(()=>{const e=document.querySelector("#pulse-activity-range");e.value="30";e.dispatchEvent(new Event("change",{bubbles:true}));return true})()');
  await until('document.querySelectorAll(".pulse-date-button").length===30','preference test period');
  await js('document.querySelector(".pulse-date-button:first-child").click()');
  const selected='JSON.stringify([document.querySelector("#pulse-activity-range").value,document.querySelector(".pulse-day-detail").dataset.selectedDay,document.querySelector("[data-period-reps]").dataset.periodReps])';
  const selection=await js(selected);
  // A real second same-origin document generates actual StorageEvents, without
  // loading another copy of the game or writing any real player data.
  await js('(()=>{const frame=document.createElement("iframe");frame.id="qa-language-storage-frame";frame.hidden=true;window.__bfLanguageStorageEvents=[];window.__bfLanguageStorageObserver=e=>{if(e.key==='+quoted+')window.__bfLanguageStorageEvents.push(e.storageArea===localStorage?"local":e.storageArea===sessionStorage?"session":"other")};window.addEventListener("storage",window.__bfLanguageStorageObserver);document.body.append(frame);return true})()');
  const frame='document.getElementById("qa-language-storage-frame").contentWindow';
  try {
    await js(frame+'.localStorage.setItem('+quoted+',"bad-fixture")');
    await until(preference('ru','invalid'),'invalid preference from second document');
    check(await js(raw)==='bad-fixture','activity preference corrupt bytes preserved');
    check(await js('document.querySelector("[data-language-storage-note]")?.textContent.includes("повреждена")'),'activity preference invalid state is explained');
    await js(frame+'.localStorage.setItem('+quoted+',"en")');
    await until(preference('en','ready'),'external valid preference');
    check(await js('window.__bfLanguageStorageEvents.filter(x=>x==="local").length>=2'),'activity preference genuine other-document events received');
    check(await js(selected)===selection,'activity preference external changes preserve selection and period');
    await js(frame+'.sessionStorage.setItem('+quoted+',"ru")');
    await until('window.__bfLanguageStorageEvents.includes("session")','unrelated sessionStorage event');
    check(await js(preference('en','ready'))&&await js(raw)==='en','activity preference ignores session-storage events');
    await js(frame+'.sessionStorage.removeItem('+quoted+')');
    await js(frame+'.localStorage.removeItem('+quoted+')');
    await until(preference('ru','ready'),'external preference removed');
    check(await js(raw)===null,'activity preference removal falls back without rewriting');
    await js('(()=>{const desc=Object.getOwnPropertyDescriptor(Storage.prototype,"setItem");window.__bfLanguageStorageOriginal=desc;Object.defineProperty(Storage.prototype,"setItem",{...desc,value:function(k,v){if(k==='+quoted+')throw new DOMException("fixture denied","QuotaExceededError");return desc.value.call(this,k,v)}});return true})()');
    try {
      await switchTo('en');
      await until(preference('en','session-only'),'language remains usable after failed write');
      check(await js(raw)===null,'activity preference denied write does not create persisted data');
      check(await js('document.querySelector("[data-language-storage-note]")?.textContent.includes("could not be saved")'),'activity preference denied write explained in selected language');
      check(await js(selected)===selection,'activity preference failed write preserves selection and period');
    } finally {
      await js('(()=>{if(window.__bfLanguageStorageOriginal){Object.defineProperty(Storage.prototype,"setItem",window.__bfLanguageStorageOriginal);delete window.__bfLanguageStorageOriginal;}return true})()');
    }
    await switchTo('ru');
    await until(preference('ru','ready'),'explicit language recovery');
    check(await js(raw)==='ru'&&await js('!document.querySelector("[data-language-storage-note]")'),'activity preference recovery verifies saved value and clears warning');
    check(await js(protectedBytes)===before,'activity preference preserves every other stored byte');
  } finally {
    await js('(()=>{window.removeEventListener("storage",window.__bfLanguageStorageObserver);document.getElementById("qa-language-storage-frame")?.remove();delete window.__bfLanguageStorageEvents;delete window.__bfLanguageStorageObserver;return true})()');
  }
  await js('(()=>{const e=document.querySelector("#pulse-activity-range");e.value="7";e.dispatchEvent(new Event("change",{bubbles:true}));return true})()');
  await until('document.querySelectorAll(".pulse-date-button").length===7','preference period reset');
  await js('document.querySelector(".pulse-date-button:last-child").click()');
}
async function checkCameraHelp() {
  const ids=['squat','lunge','pushup','jumping-jack','high-knees','crunch','leg-raise','plank'];
  const names=['Приседания','Выпады','Отжимания','Прыжки с разведением','Высокие колени','Подъёмы корпуса','Подъёмы ног','Планка'];
  const landscape=new Set(['pushup','crunch','leg-raise','plank']);
  const storage='JSON.stringify(Object.entries(localStorage).sort(([a],[b])=>a.localeCompare(b)))';
  const original=await js(storage);
  // No physical camera can be accessed by this disposable help probe.
  await js('(()=>{const m=navigator.mediaDevices;if(!m||typeof m.getUserMedia!=="function")throw Error("camera API fixture unavailable");window.__bfHelpOwnMedia=Object.getOwnPropertyDescriptor(m,"getUserMedia")||null;window.__bfHelpAttempts=0;Object.defineProperty(m,"getUserMedia",{configurable:true,value:()=>{window.__bfHelpAttempts++;return Promise.reject(new DOMException("fixture denied","NotAllowedError"))}});return true})()');
  try {
    await go(5,'settings');
    await until('!!document.querySelector("#settings #bf-help-exercise")&&!!document.querySelector("#progress-backup")','help ready');
    const selector='#bf-help-exercise';
    check(await js('JSON.stringify([...document.querySelector("#bf-help-exercise").options].map(e=>[e.value,e.textContent]))')===JSON.stringify(ids.map((id,i)=>[id,names[i]])),'camera help eight ordered catalog options');
    const {root}=await cdp('DOM.getDocument',{depth:0});
    const {nodeIds}=await cdp('DOM.querySelectorAll',{nodeId:root.nodeId,selector});
    assert.equal(nodeIds.length,1);
    const {nodes}=await cdp('Accessibility.getPartialAXTree',{nodeId:nodeIds[0],fetchRelatives:false});
    check(nodes[0]&&!nodes[0].ignored&&nodes[0].role?.value==='combobox'&&nodes[0].name?.value==='Упражнение для справки','camera help accessible native selector');
    const detail='document.querySelector("#bf-help-exercise-details")';
    const rendered=[];
    for(const [index,id] of ids.entries()){
      await js('(()=>{const e=document.querySelector("#bf-help-exercise");e.value='+JSON.stringify(id)+';e.dispatchEvent(new Event("change",{bubbles:true}));return true})()');
      await until(detail+'.dataset.helpExercise==='+JSON.stringify(id),'help '+id);
      const data=await js('(()=>{const e='+detail+';return {id:e.dataset.helpExercise,layout:e.dataset.helpLayout,recognition:e.dataset.helpRecognition,target:e.dataset.helpTarget,unit:e.dataset.helpUnit,steps:[...e.querySelectorAll(".tip-row span")].map(x=>x.textContent),status:e.querySelector("[role=status]").textContent}})()');
      check(data.id===id&&data.layout===(landscape.has(id)?'landscape':'portrait')&&data.recognition===(id==='squat'?'camera-tested':'camera-experimental')&&data.target===(id==='plank'?'30':'20')&&data.unit===(id==='plank'?'seconds':'reps')&&data.steps.length===3&&data.steps.every(s=>s.length>10)&&data.status.includes(names[index])&&data.status.includes('Независимая полевая проверка'),'camera help catalog contract '+id);
      rendered.push(JSON.stringify(data.steps));
    }
    check(new Set(rendered).size===ids.length,'camera help eight distinct placement instructions');
    for(const width of [320,390,428,1280]){
      await cdp('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:width<740});
      await until('innerWidth==='+width,'help viewport');
      await js('document.querySelector("#bf-help-exercise").scrollIntoView({block:"center",behavior:"instant"})');
      const result=await js('(()=>{const e=document.querySelector("#bf-help-exercise"),r=e.getBoundingClientRect(),card=e.closest(".tips-card").getBoundingClientRect(),s=document.documentElement;return {fit:r.width>=44&&r.height>=44&&r.left>=Math.max(0,card.left)-1&&r.right<=Math.min(innerWidth,card.right)+1&&r.top>=-1&&r.bottom<=innerHeight+1&&e.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)),scroll:s.scrollWidth,width:s.clientWidth}})()');
      if(!result.fit||result.scroll>result.width+1)console.log('BF_CAMERA_HELP_LAYOUT_FAIL',JSON.stringify({width,result}));
      check(result.fit&&result.scroll<=result.width+1,'camera help selector fit '+width);
    }
    await js('document.querySelector("#bf-help-exercise").focus()');
    await pressKey('Home',36);
    await until(detail+'.dataset.helpExercise==="squat"','native Home selects first exercise');
    await pressKey('End',35);
    await until(detail+'.dataset.helpExercise==="plank"','native End selects last exercise');
    check(await js('document.activeElement===document.querySelector("#bf-help-exercise")&&document.activeElement.matches(":focus-visible")'),'camera help native keyboard selection preserves focus');
    check(await js('window.__bfHelpAttempts')===0,'camera help does not request camera');
    check(await js(storage)===original,'camera help preserves all localStorage bytes');
  } finally {
    await js('(()=>{const m=navigator.mediaDevices,d=window.__bfHelpOwnMedia;if(d)Object.defineProperty(m,"getUserMedia",d);else delete m.getUserMedia;delete window.__bfHelpOwnMedia;delete window.__bfHelpAttempts;return true})()');
    await cdp('Emulation.setDeviceMetricsOverride',{width:390,height:900,deviceScaleFactor:1,mobile:true});
  }
}
async function checkManualStepPresence() {
  const key='bodyforge:manual-steps:v1', quoted=JSON.stringify(key);
  const raw='localStorage.getItem('+quoted+')';
  const state='document.querySelector("[data-manual-step-state]")';
  const input='document.querySelector("#bf-steps-today")';
  const gameBefore=await js(savedBytes);
  const missing=state+'.dataset.manualStepState==="missing"&&!document.querySelector("[data-manual-steps]")&&'+input+'.value===""';
  const status='document.querySelector("#step-log [role=status]")?.textContent||""';
  const change=async(value)=>{
    await js('(()=>{const e='+input+';Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(e,'+JSON.stringify(value)+');e.dispatchEvent(new Event("input",{bubbles:true}));return true})()');
    await until(input+'.value==='+JSON.stringify(value),'step presence draft');
  };
  const save=()=>js('document.querySelector("#step-log .bf-step-input-row button").click()');
  await until(missing,'missing step note');
  check(await js(raw)===null&&await js(state+'.textContent.trim()===(document.querySelector("#step-log").lang==="en"?"Not logged":"Нет записи")'),'step presence missing note is not a numeric zero');
  await save();
  check(await js(raw)===null&&await js('('+status+').length>0'),'step presence empty save is rejected without a record');
  await change('0');await save();
  await until(state+'.dataset.manualStepState==="recorded"&&'+state+'.dataset.manualSteps==="0"','explicit zero read-back');
  const zero=await js(raw);
  check(JSON.parse(zero).count===0&&await js(state+'.textContent.trim()===(document.querySelector("#step-log").lang==="en"?"0 steps":"0 шагов")'),'step presence explicit zero is a recorded value');
  await cdp('Page.reload',{ignoreCache:true});
  await until('document.querySelector(".app-shell")?.dataset.fighterCreated==="true"','step zero profile reload');
  await go(1,'challenge');
  await until('!!document.querySelector("#step-log summary")','step zero reload panel');
  await js('document.querySelector("#step-log summary").click()');
  await until(state+'.dataset.manualStepState==="recorded"&&'+state+'.dataset.manualSteps==="0"&&'+input+'.value==="0"','step zero restored');
  check(await js(raw)===zero,'step presence explicit zero survives reload');
  await change('7777');
  const beforeStatus=await js(status);
  // A real same-origin iframe shares localStorage and sessionStorage with the
  // document. The application must react only to the localStorage step key.
  await js('(()=>{const f=document.createElement("iframe");f.id="qa-step-presence-frame";f.hidden=true;window.__bfStepPresenceEvents=[];window.__bfStepPresenceObserver=e=>{if(e.key==='+quoted+')window.__bfStepPresenceEvents.push(e.storageArea===localStorage?"local":e.storageArea===sessionStorage?"session":"other")};window.addEventListener("storage",window.__bfStepPresenceObserver);document.body.append(f);return true})()');
  const frame='document.getElementById("qa-step-presence-frame").contentWindow';
  try {
    await js(frame+'.sessionStorage.setItem('+quoted+',"unrelated")');
    await until('window.__bfStepPresenceEvents.includes("session")','genuine sessionStorage event');
    check(await js(status)===beforeStatus&&await js(input+'.value')==='7777'&&await js(raw)===zero,'step presence ignores unrelated temporary storage');
    await js(frame+'.sessionStorage.removeItem('+quoted+')');
    await js(frame+'.localStorage.setItem('+quoted+',"bad-fixture")');
    await until(state+'.dataset.manualStepState==="invalid"','invalid manual note');
    check(await js(raw)==='bad-fixture'&&await js('!document.querySelector("[data-manual-steps]")&&!!document.querySelector("#step-log [role=alert]")')&&await js(input+'.value')==='7777','step presence invalid bytes are preserved and never shown as zero');
    await js(frame+'.localStorage.setItem('+quoted+','+JSON.stringify(zero)+')');
    await until(state+'.dataset.manualStepState==="recorded"&&'+state+'.dataset.manualSteps==="0"','valid zero restored externally');
    check(await js(input+'.value')==='7777'&&await js('window.__bfStepPresenceEvents.filter(x=>x==="local").length>=2'),'step presence real local changes retain the unsaved draft');
    await js(frame+'.localStorage.removeItem('+quoted+')');
    await until(state+'.dataset.manualStepState==="missing"','manual note removed externally');
    check(await js(raw)===null&&await js('!document.querySelector("[data-manual-steps]")')&&await js(input+'.value')==='7777','step presence missing external note retains draft without rewriting');
    await change('');
    await save();
    check(await js(raw)===null&&await js(missing),'step presence empty draft remains missing after explicit save attempt');
  } finally {
    await js('(()=>{window.removeEventListener("storage",window.__bfStepPresenceObserver);document.getElementById("qa-step-presence-frame")?.remove();delete window.__bfStepPresenceEvents;delete window.__bfStepPresenceObserver;return true})()');
  }
  check(await js(savedBytes)===gameBefore,'step presence scenarios preserve all player and backup bytes');
}
const savedBytes='JSON.stringify(Object.entries(localStorage).filter(([k])=>k.startsWith("bodyforge:pilot:v1")).sort(([a],[b])=>a.localeCompare(b)))';
try{
  const verified=await requirePreviewOrigin(origin,process.env.BODYFORGE_QA_EXPECT_ENTRY_SHA256);
  if(process.argv.length!==2)throw Error('unexpected arguments');
  const output=process.env.BODYFORGE_QA_ARTIFACT_DIR;
  if(output)fs.mkdirSync(output,{recursive:false});
  stage='browser';
  profile=fs.mkdtempSync(path.join(os.tmpdir(),prefix));
  chrome=spawn(process.env.CHROME_PATH||'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',[
    '--headless=new','--no-first-run','--no-default-browser-check','--disable-background-networking',
    '--disable-component-update','--no-proxy-server','--enable-unsafe-swiftshader','--use-gl=angle',
    '--use-angle=swiftshader','--remote-debugging-address=127.0.0.1','--remote-debugging-port=0',
    '--user-data-dir='+profile,'about:blank'
  ],{stdio:'ignore',windowsHide:true});
  identity=await waitForOwnedBrowser(profile,chrome);const tab=await newOwnedPage(identity);ws=new WebSocket(tab.webSocketDebuggerUrl);
  await new Promise((resolve,reject)=>{const t=setTimeout(()=>reject(Object.assign(Error('CDP open timeout'),{code:'QA_CDP_OPEN'})),5000);
    ws.addEventListener('open',()=>{clearTimeout(t);resolve();},{once:true});
    ws.addEventListener('error',()=>{clearTimeout(t);reject(Object.assign(Error('CDP open failed'),{code:'QA_CDP_OPEN'}));},{once:true});});
  ws.addEventListener('message',e=>{
    const m=JSON.parse(e.data),p=pending.get(m.id);
    if(p){pending.delete(m.id);clearTimeout(p.timer);m.error?p.reject(Object.assign(Error('CDP command failed'),{code:'QA_CDP_PROTOCOL'})):p.resolve(m.result);}
    else if(m.method==='Runtime.exceptionThrown')errors.push('runtime-exception');
  });
  await cdp('Page.enable');await cdp('Runtime.enable');
  await cdp('Network.enable');await cdp('Network.setCacheDisabled',{cacheDisabled:true});
  await cdp('Network.setBypassServiceWorker',{bypass:true});
  stage='keyboard-bypass';
  await cdp('Page.bringToFront');
  for (const width of [320, 360, 390, 428, 1280]) {
    await checkKeyboardBypass(width, width < 740);
  }
  await cdp('Emulation.setDeviceMetricsOverride',{width:390,height:900,deviceScaleFactor:1,mobile:true});
  stage='fixture';
  const navigation=await cdp('Page.navigate',{url:origin+'/'});assert.ok(!navigation.errorText);
  await until('document.querySelector(".app-shell")?.dataset.fighterCreated==="false"&&!!document.querySelector("#onboarding")','fresh onboarding');
  const digest=await js('(async()=>{const p='+JSON.stringify(verified.entry)+';if(!document.querySelector("script[src="+JSON.stringify(p)+"]"))return null;const r=await fetch(p,{redirect:"error",cache:"no-store"});if(!r.ok)return null;return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",await r.arrayBuffer())),b=>b.toString(16).padStart(2,"0")).join("")})()',true);
  check(digest===verified.sha256,'browser received measured production entry');
  // A mounted onboarding screen and an optimistic created bit are not a
  // durable save. Dispatch exactly once on the ready, visible document and
  // require independent receipt observations before altering the QA fixture.
  stage='fixture-create-dispatch';
  await cdp('Page.bringToFront');
  const create='#onboarding .forge-solid-button';
  await until('document.visibilityState==="visible"&&!document.querySelector("[data-storage-status]")&&document.querySelector('+JSON.stringify(create)+')?.disabled===false','fighter creation ready');
  await accessibleName('#onboarding input','textbox','ИМЯ БОЙЦА','fighter name matches the visible label');
  const beforeOnboarding=await js(savedBytes);
  await js('(()=>{const input=document.querySelector("#onboarding input");input.focus();input.select()})()');
  await cdp('Input.insertText',{text:' А '});
  await until('document.querySelector("#onboarding input")?.value===" А "','short fighter name entered');
  check(await js('(()=>{const input=document.querySelector("#onboarding input");const hint=document.getElementById(input.getAttribute("aria-describedby"));return input.getAttribute("aria-invalid")==="true"&&hint?.getClientRects().length>0&&hint.textContent.includes("2")&&document.querySelector("#onboarding .forge-solid-button").disabled})()'),
    'trimmed short name exposes a visible, associated error and disables submission');
  await pressKey('Enter',13,'\r');
  check(await js(savedBytes)===beforeOnboarding&&await js('!!document.querySelector("#onboarding")'),
    'Enter with an invalid fighter name leaves save bytes intact');
  await js('document.querySelector("#onboarding input").select()');
  await cdp('Input.insertText',{text:' ТЕСТ БОЕЦ '});
  await until('document.querySelector("#onboarding input")?.value===" ТЕСТ БОЕЦ "&&document.querySelector("#onboarding input")?.getAttribute("aria-invalid")!=="true"&&document.querySelector("#onboarding .forge-solid-button")?.disabled===false',
    'corrected name clears its error and enables submission');
  await until('document.visibilityState==="visible"&&!document.querySelector("[data-storage-status]")&&document.activeElement?.matches("#onboarding input")&&document.querySelector("#onboarding .forge-solid-button")?.disabled===false&&document.querySelector("#onboarding .forge-solid-button")?.getClientRects().length>0','corrected keyboard creation ready');
  assert.equal(await js('(()=>{if(window.__bfScreenCreationTrace)return false;window.__bfScreenCreationTrace=('+installCreationRevisionTrace.toString()+')();return true})()'),true,'isolated creation revision trace installed');
  try {
    await pressKey('Enter',13,'\r');
    stage='fixture-create-persist';
    await until('(()=>{const game=JSON.parse(localStorage.getItem("bodyforge:pilot:v1")||"null")?.game;return document.querySelector(".app-shell")?.dataset.fighterCreated==="true"&&game?.created===true&&game.nickname==="ТЕСТ БОЕЦ"})()','keyboard creation persists the trimmed name');
  }finally{
    // Stop tracing before the independent QA receipt reads can open IndexedDB.
    creationTrace=await js('(()=>{const trace=window.__bfScreenCreationTrace;if(!trace)return null;const snapshot=trace.snapshot();const restored=trace.restore();delete window.__bfScreenCreationTrace;return {...snapshot,restored}})()').catch(()=>null);
  }
  assert.equal(creationTrace?.restored,true,'isolated creation revision trace restored');
  check(await js('location.pathname==="/"&&!location.search&&!document.querySelector("#onboarding")'),
    'Enter creates the fighter without navigating or reopening onboarding');
  stage='fixture-create-receipt';
  const zeroWallet={coins:0,arms:0,outfit:'base',loginClaimed:false};
  const settled=await confirmCreatedReceipt(async()=>{
    const result=await js('('+inspectMobileWallet.toString()+')('+JSON.stringify(zeroWallet)+')',true);
    if(result==='write-busy')return result;
    if(result!=='settled')return 'unsettled';
    return await js('(()=>{const p=JSON.parse(localStorage.getItem("bodyforge:pilot:v1")||"null");return p?.xp===0&&Array.isArray(p.workouts)&&p.workouts.length===0&&!document.querySelector("[data-storage-status]")})()')?'settled':'unsettled';
  });
  check(settled,'fighter has a verified zero-reward receipt before synthetic history seeding');
  stage='fixture';
  const fixture=await js('(async()=>navigator.locks.request("bodyforge:pilot:v1:write",()=>{const key="bodyforge:pilot:v1",p=JSON.parse(localStorage.getItem(key));const id="qa-screen-content-workout";p.xp=320;p.coins=43;p.workouts=[{id,finishedAt:new Date().toISOString(),durationMs:65000,repetitions:20,xp:120,mode:"training",exerciseId:"squat"}];p.creditedWorkoutIds=[id];p.totals={workouts:1,repetitions:20,bestDurationMs:65000};p.game.muscles={arms:1,core:1,legs:2,back:0};const raw=JSON.stringify(p);localStorage.setItem(key,raw);localStorage.setItem(key+":backup",raw);return raw}))()',true);
  check(typeof fixture==='string'&&JSON.parse(fixture).workouts.length===1,'one explicit synthetic saved workout seeded');
  await cdp('Page.reload',{ignoreCache:true});
  await until('document.querySelector(".app-shell")?.dataset.fighterCreated==="true"&&document.querySelector(".pulse-xp-track")?.getAttribute("aria-valuenow")==="70"','saved XP hydrated');
  await until('document.querySelector("[data-pulse-percent]")?.dataset.pulsePercent==="20"','saved muscle upgrades hydrated');
  check(await js('document.querySelector(".pulse-xp-heading strong")?.textContent.includes("2")&&document.querySelector(".pulse-xp-heading span")?.textContent.includes("70 / 250 XP")'),'saved XP 320 maps to level 2 and 70/250');
  check(await js('document.querySelector("[data-pulse-percent]")?.dataset.pulsePercent==="20"'),'four saved upgrades display 20 percent');
  const before=await js(savedBytes),look=await js('localStorage.getItem("bodyforge:avatar-look:v1")');
  check(await js('localStorage.getItem("bodyforge:pilot:v1")')===fixture,'mount did not rewrite saved profile');
  stage='avatar';
  await js('document.querySelector(".character-card .avatar-stage").scrollIntoView({block:"center",behavior:"instant"})');
  await until('(()=>{const root=document.querySelector(".character-card [data-avatar-source=cc0][data-avatar-asset=athlete]");const c=root?.querySelector("canvas");return !!c&&c.getClientRects().length>0&&c.width>1&&c.height>1&&Number(c.dataset.renderScale)>0})()','real GLB and rendered canvas',45000);
  check(await js('document.querySelectorAll(".character-card canvas").length===1&&document.querySelector("#forge")?.getClientRects().length===0'),'one loaded GLB canvas on Forge, editor hidden');
  if(output){
    // Snapshot is separate from the functional assertion. Preserve a typed failure
    // rather than declaring a missing screenshot to be a successful visual review.
    try{
      const shot=await cdp('Page.captureScreenshot',{format:'png',captureBeyondViewport:false},22000);
      fs.writeFileSync(path.join(output,'forge-loaded-avatar-390.png'),Buffer.from(shot.data,'base64'),{flag:'wx'});
      visual='captured';
    }catch{visual='capture-failed';console.error('BF_SCREEN_CONTENT_VISUAL_BLOCKED');}
  }
  // A saved wallet of 43 coins can buy the initial back level, but not
  // the other three existing levels. The accessible name must identify
  // the exact muscle and current price even for disabled controls.
  await go(2,'forge');
  await until('document.querySelectorAll("#forge [data-muscle-upgrade]").length===4&&document.querySelector("#forge [data-muscle-upgrade=back]")?.disabled===false','saved muscle controls ready');
  for(const [id,label,price,disabled] of [['arms','Руки',50,true],['core','Корпус',50,true],['legs','Ноги',75,true],['back','Спина',25,false]]){
    const selector='#forge [data-muscle-upgrade='+id+']';
    await accessibleName(selector,'button',price+' · УЛУЧШИТЬ — '+label+', стоимость в монетах','muscle purchase '+id);
    check(await js('document.querySelector('+JSON.stringify(selector)+').disabled')===disabled,'muscle price matches availability '+id);
  }
  check(await js(savedBytes)===before,'inspecting muscle purchase controls preserves saved progress');
  stage='camera';
  await go(1,'challenge');
  await until('document.querySelector(".pulse-trend-card:not([hidden])")?.getClientRects().length>0&&document.querySelector("[data-period-sessions]")?.dataset.periodSessions==="1"&&document.querySelector("[data-period-reps]")?.dataset.periodReps==="20"&&document.querySelector("[data-period-active-days]")?.dataset.periodActiveDays==="1"','nonzero saved history');
  check(await js('document.querySelector(".pulse-trend-card")?.dataset.historyLimited==="false"'),'saved 1 workout, 20 reps and 1 active day are not invented or partial');
  stage='activity-copy-exact';
  await checkActivityCopy(false);
  stage='activity-language-exact';
  await checkActivityLanguage(false);
  await until('document.querySelector("#step-log summary")?.getClientRects().length>0','web steps');
  check(await js('document.querySelector("#step-log summary")?.dataset.syncState==="unavailable"&&[...document.querySelectorAll("#step-log [data-step-auto]")].every(e=>e.textContent==="\\u2014")'),'web does not invent automatic step readings');
  await js('document.querySelector("#step-log summary").click()');
  await until('document.querySelector("#bf-steps-today")?.getClientRects().length>0','manual step editor');
  stage='step-presence';
  await checkManualStepPresence();
  stage='camera-steps-save';
  await js('(()=>{const e=document.querySelector("#bf-steps-today");Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(e,"4321");e.dispatchEvent(new Event("input",{bubbles:true}));e.dispatchEvent(new Event("change",{bubbles:true}));})()');
  await js('document.querySelector("#step-log .bf-step-input-row button").click()');
  await until('JSON.parse(localStorage.getItem("bodyforge:manual-steps:v1")||"null")?.count===4321&&document.querySelector("[data-manual-steps]")?.dataset.manualSteps==="4321"','explicit manual step saved');
  const steps=await js('localStorage.getItem("bodyforge:manual-steps:v1")');
  check(JSON.parse(steps).source==='manual','step source recorded honestly');
  check(await js(savedBytes)===before,'manual steps did not award XP or rewrite game data');
  stage='activity-language-storage';
  await checkActivityLanguageStorage();
  stage='camera-reopen';
  await go(0,'dashboard');await go(1,'challenge');
  check(await js('document.querySelector("[data-period-reps]")?.dataset.periodReps==="20"'),'nonzero workout history survives navigation');
  await cdp('Page.reload',{ignoreCache:true});
  await until('document.querySelector(".app-shell")?.dataset.fighterCreated==="true"','saved profile reopened');
  await go(1,'challenge');
  await until('document.querySelector("[data-manual-steps]")?.dataset.manualSteps==="4321"&&document.querySelector("[data-period-reps]")?.dataset.periodReps==="20"','saved steps and activity after reload');
  check(await js('localStorage.getItem("bodyforge:manual-steps:v1")')===steps,'manual step bytes survive reload');
  check(await js(savedBytes)===before,'all saved player and backup bytes remain identical');
  check(await js('localStorage.getItem("bodyforge:avatar-look:v1")')===look,'appearance bytes unchanged');
  stage='camera-help';
  await checkCameraHelp();
  // Only the disposable browser receives the incomplete-history fixture.
  // Missing paid IDs have no dates; do not turn those missing records into zero activity.
  stage='activity-copy-partial';
  const partial=await js('(async()=>navigator.locks.request("bodyforge:pilot:v1:write",()=>{const key="bodyforge:pilot:v1",p=JSON.parse(localStorage.getItem(key));p.creditedWorkoutIds=[...p.creditedWorkoutIds,"qa-copy-missing-1","qa-copy-missing-2"];p.totals={...p.totals,workouts:3,repetitions:60};const raw=JSON.stringify(p);localStorage.setItem(key,raw);localStorage.setItem(key+":backup",raw);return raw}))()',true);
  await cdp('Page.reload',{ignoreCache:true});
  await until('document.querySelector(".app-shell")?.dataset.fighterCreated==="true"','partial fixture reopened');
  await go(1,'challenge');
  await until('document.querySelector(".pulse-trend-card:not([hidden])")?.dataset.historyLimited==="true"&&document.querySelector("[data-period-sessions]")?.dataset.periodSessions==="1"','partial history visible');
  const partialBefore=await js(savedBytes);
  check(await js('localStorage.getItem("bodyforge:pilot:v1")')===partial,'partial fixture hydrated unchanged');
  await checkActivityCopy(true);
  stage='activity-language-partial';
  await checkActivityLanguage(true);
  check(await js(savedBytes)===partialBefore,'activity copy inspection preserves incomplete profile and backup');
  check(await js('localStorage.getItem("bodyforge:manual-steps:v1")')===steps,'incomplete history inspection preserves manual steps');
  check(errors.length===0,'no uncaught page exceptions');
  stage='complete';
}catch(error){
  if (error?.code === 'QA_CDP_TIMEOUT') console.error('QA_BROWSER_TRANSPORT_TIMEOUT');
  const failure='BF_SCREEN_CONTENT_FAIL '+stage+' '+screenContentFailureCode(error)+' '+checks;
  let suffix='';
  if(['fixture-create-dispatch','fixture-create-persist','fixture-create-receipt'].includes(stage)){
    let observation;
    if(ws?.readyState===1)try{observation=await js('('+observeBackupCreationEvidence.toString()+')()')}catch{/* bounded diagnostic only */}
    suffix=' '+formatBackupCreationEvidence(observation);
    if(creationTrace?.restored===true){
      const trace=summarizeCreationRevisionTrace(creationTrace);
      const detail=' '+formatBackupCreationEvidence({...observation,...trace});
      // Allow the collector's trailing CR and retain the failure if detail is too long.
      suffix=failure.length+detail.length<MAX_RECOVERY_DIAGNOSTIC_LENGTH?detail:
        ' '+formatBackupCreationEvidence({...observation,revision:trace.revision});
    }
  }
  console.error(failure+suffix);process.exitCode=16;
}finally{
  ws?.close();
  for(const p of pending.values()){clearTimeout(p.timer);p.reject(Error('CDP closed'));}pending.clear();
  if(chrome)try{await cleanupOwnedChrome(profile,prefix,chrome,identity);}
  catch{console.error('BF_SCREEN_CONTENT_CLEANUP_UNVERIFIED');process.exitCode=17;}
}
if(stage==='complete'&&!process.exitCode)console.log('BF_SCREEN_CONTENT_PASS',JSON.stringify({checks,visual,profileBytesUnchanged:true,manualSteps:4321,savedReps:20,avatar:'cc0'}));
