// Screen ownership regression: disposable browser only, never camera or real player data.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {recoveryFailureCode} from './release-gate-diagnostics.mjs';
import {navigateInitialScreen} from './screen-initial-navigation.mjs';
import {requireDevOrigin,requirePreviewOrigin,waitForOwnedBrowser,newOwnedPage,cleanupOwnedChrome} from './owned-chrome.mjs';

const origin=process.env.BODYFORGE_QA_ORIGIN;
const dev=process.argv.length===3&&process.argv[2]==='--dev';
const prefix='bf-screen-ownership-';
let profile,chrome,identity,ws,seq=0,checks=0,stage='preflight',viewportWidth=0;
const pending=new Map(),errors=[];
const pause=ms=>new Promise(r=>setTimeout(r,ms));
function check(value,label){assert.ok(value,label);checks++;console.log('PASS',label);}
function cdpFailure(kind,method){
  const error=Error(kind==='timeout'?'CDP timeout: '+method:'CDP '+kind+' failed');
  error.screenCdp={kind,method};
  return error;
}
function cdp(method,params={}){
  return new Promise((resolve,reject)=>{
    const id=++seq,timer=setTimeout(()=>{pending.delete(id);reject(cdpFailure('timeout',method));},12000);
    pending.set(id,{resolve,reject,timer,method});
    try{ws.send(JSON.stringify({id,method,params}));}
    catch{clearTimeout(timer);pending.delete(id);reject(cdpFailure('send',method));}
  });
}
async function js(expression,awaitPromise=false){
  const r=await cdp('Runtime.evaluate',{expression,returnByValue:true,awaitPromise});
  if(r.exceptionDetails)throw Error('page evaluation failed');
  return r.result.value;
}
async function until(expression,label){
  const end=Date.now()+30000;
  while(Date.now()<end){if(await js(expression))return;await pause(150);}
  const error=Error('TIMEOUT '+label);error.screenWait=true;throw error;
}
const visible=s=>'[...document.querySelectorAll('+JSON.stringify(s)+')].filter(e=>e.getClientRects().length>0).length';
async function viewport(width,documentLoaded=true){
  viewportWidth=width;
  await cdp('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:width<=740});
  if(documentLoaded)await until('matchMedia('+JSON.stringify('(width: '+width+'px)')+').matches','viewport '+width);
}
async function go(index,screen){
  check(await js('(()=>{const b=[document.querySelectorAll(".mobile-nav button")['+index+'],document.querySelectorAll(".nav-items button")['+index+']].find(e=>e&&e.getClientRects().length>0&&!e.disabled);if(!b)return false;b.click();return true})()'),'navigation '+screen);
  await until('document.querySelector(".app-shell")?.dataset.screen==='+JSON.stringify(screen),'screen '+screen);
}
const keyboardLabels={dashboard:'Горн',challenge:'Камера',forge:'Герой',tower:'Башня',online:'Онлайн',settings:'Настройки и FAQ'};
async function pressKey(key,shift=false){
  const n=key==='Enter'?13:9, fields={key,code:key,windowsVirtualKeyCode:n,nativeVirtualKeyCode:n,modifiers:shift?8:0};
  await cdp('Input.dispatchKeyEvent',{type:'keyDown',...fields,...(key==='Enter'?{text:'\r',unmodifiedText:'\r'}:{})});
  await cdp('Input.dispatchKeyEvent',{type:'keyUp',...fields});
}
async function keyboardNav(index,screen,width,changed=true){
  const selector=width<=740?'.mobile-nav button':'.nav-items button';
  const expr='document.querySelectorAll('+JSON.stringify(selector)+')['+index+']';
  check(await js('(()=>{const b='+expr+';if(!b||b.disabled||!b.getClientRects().length)return false;b.focus({preventScroll:true});return document.activeElement===b})()'),'keyboard reaches '+screen+' '+width);
  await pressKey('Enter');
  await until('document.querySelector(".app-shell")?.dataset.screen==='+JSON.stringify(screen),'keyboard screen '+screen);
  check(await js(changed?'document.activeElement===document.querySelector("#main-content")':'document.activeElement==='+expr),
    (changed?'keyboard route focus ':'same-screen focus preserved ')+screen+' '+width);
  check(await js('document.querySelector("#main-content")?.getAttribute("aria-label")==='+JSON.stringify(keyboardLabels[screen])),'main landmark named '+screen+' '+width);
  check(await js('(()=>{const b=[...document.querySelectorAll('+JSON.stringify(selector)+')].filter(e=>e.getClientRects().length);return b.length===6&&b.filter(e=>e.getAttribute("aria-current")==="page").length===1&&b['+index+'].getAttribute("aria-current")==="page"})()'),'one current keyboard tab '+screen+' '+width);
}
async function navigationAccessibility(width){
  const selector=width<=740?'.mobile-nav button':'.nav-items button';
  const expected=width<=740
    ? ['горн','камера','герой','башня','онлайн','настройки и faq']
    : ['горн','тренировка','персонаж','башня','онлайн','настройки / faq'];
  const {root}=await cdp('DOM.getDocument',{depth:0});
  const {nodeIds}=await cdp('DOM.querySelectorAll',{nodeId:root.nodeId,selector});
  assert.equal(nodeIds.length,expected.length,'six navigation buttons '+width);
  const names=[];
  for(const nodeId of nodeIds){
    const {nodes}=await cdp('Accessibility.getPartialAXTree',{nodeId,fetchRelatives:false});
    const node=nodes[0];
    assert.ok(node&&!node.ignored&&node.role?.value==='button','exposed navigation button '+width);
    names.push(String(node.name?.value??'').trim().toLowerCase());
  }
  console.log('BF_NAV_AX',JSON.stringify({width,names}));
  check(JSON.stringify(names)===JSON.stringify(expected),'navigation accessible names '+width);
}
async function shortRailKeyboard(){
  // Desktop CSS viewport stress, not browser zoom or physical-device evidence.
  // The navigation rail must scroll locally, never displace gameplay content.
  await cdp('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
  for(const [width,height] of [[741,320],[990,360],[1280,400],[1280,600]]){
    viewportWidth=width;
    await cdp('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
    await until('innerWidth==='+width+'&&innerHeight==='+height,'short desktop viewport');
    await go(0,'dashboard');
    await until(visible('.dashboard-player .pulse-xp-card')+'===1','short desktop home');
    for(const start of [0,300]){
      const before=await js('(()=>{window.scrollTo({top:'+start+',behavior:"instant"});const rail=document.querySelector(".sidebar");rail.scrollTop=0;return scrollY})()');
      check(Math.abs(before-start)<=1,'short rail scroll fixture '+width+'x'+height+' start '+start);
      await js('document.querySelector(".nav-items button").focus()');
      for(let index=0;index<6;index++){
        if(index>0)await pressKey('Tab');
        const result=await js('(()=>{const e=document.querySelectorAll(".nav-items button")['+index+'];const r=e.getBoundingClientRect();return {focused:document.activeElement===e,hit:e.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)),rect:[r.left,r.top,r.right,r.bottom,r.width,r.height],scrollY}})()');
        const [l,t,r,b,w,h]=result.rect;
        const pass=result.focused&&result.hit&&l>=-1&&t>=-1&&r<=width+1&&b<=height+1&&w>=44&&h>=44&&Math.abs(result.scrollY-before)<=1;
        if(!pass)console.log('BF_SHORT_RAIL_FAIL',JSON.stringify({width,height,start,index,before,result}));
        check(pass,'short rail retains page scroll and visible keyboard focus '+width+'x'+height+' start '+start+' button '+index);
      }
    }
  }
  await viewport(1280);
}
async function dateStripKeyboard(){
  // Native Tab/Shift+Tab; no synthetic click or focus correction on dates.
  // Local scroll only; moving focus must never select a date or write progress.
  await cdp('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
  for(const [width,height] of [[320,568],[390,844],[428,900]]){
    viewportWidth=width;
    await cdp('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:true});
    await until('innerWidth==='+width+'&&innerHeight==='+height,'date strip viewport');
    await go(1,'challenge');await camera('date strip '+width);
    await js('document.fonts.ready.then(()=>true)',true);
    for(const period of [7,30]){
      await js('(()=>{const e=document.querySelector("#pulse-activity-range");e.value="'+period+'";e.dispatchEvent(new Event("change",{bubbles:true}));return true})()');
      await until('document.querySelectorAll(".pulse-date-strip .pulse-date-button").length==='+period,'date count '+period);
      const before=await js('(()=>{const s=document.querySelector(".pulse-date-strip");const selected=s.querySelector("[aria-pressed=true]")?.dataset.pulseDate;s.focus();s.scrollIntoView({block:"center",behavior:"instant"});return selected})()');
      check(typeof before==='string','date selection fixture '+width+' '+period);
      async function inspect(index,direction){
        await js('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))',true);
        const expression='(()=>{const s=document.querySelector(".pulse-date-strip"),e=s.querySelectorAll(".pulse-date-button")['+index+'],r=e.getBoundingClientRect(),rail=s.getBoundingClientRect(),left=rail.left+s.clientLeft,right=left+s.clientWidth,dock=document.querySelector(".mobile-nav").getBoundingClientRect(),style=getComputedStyle(e);const hits=[.1,.5,.9].every(f=>e.contains(document.elementFromPoint(r.left+r.width*f,r.top+r.height/2)));return {focused:document.activeElement===e,focusVisible:e.matches(":focus-visible"),outline:style.outlineStyle,hit:hits,rect:[r.left,r.top,r.right,r.bottom,r.width,r.height],rail:[left,right],dockTop:dock.top,scrollLeft:s.scrollLeft}})()';
        const valid=o=>o.focused&&o.focusVisible&&o.outline!=='none'&&o.hit&&o.rect[0]>=o.rail[0]-1&&o.rect[2]<=o.rail[1]+1&&o.rect[0]>=-1&&o.rect[2]<=width+1&&o.rect[1]>=-1&&o.rect[3]<=o.dockTop+1&&o.rect[4]>=44&&o.rect[5]>=44;
        let result=await js(expression);
        if(!valid(result)){await pause(220);result=await js(expression);}
        if(!valid(result))console.log('BF_DATE_FOCUS_FAIL',JSON.stringify({width,height,period,index,direction,result}));
        check(valid(result),'calendar date fully reachable '+width+' '+period+' '+direction+' '+index);
      }
      for(let index=0;index<period;index++){
        await pressKey('Tab');await inspect(index,'forward');
      }
      for(let index=period-2;index>=0;index--){
        await pressKey('Tab',true);await inspect(index,'backward');
      }
      check(await js('document.querySelector(".pulse-date-strip [aria-pressed=true]")?.dataset.pulseDate')===before,'calendar focus does not change selection '+width+' '+period);
      // Reset the period via the ordinary UI change event for the next fixture.
      await js('(()=>{const e=document.querySelector("#pulse-activity-range");e.value="7";e.dispatchEvent(new Event("change",{bubbles:true}));return true})()');
      await until('document.querySelectorAll(".pulse-date-strip .pulse-date-button").length===7','reset date period');
    }
  }
  await viewport(1280);await go(0,'dashboard');
}
async function snapshot(name){
  const dir=process.env.BODYFORGE_QA_ARTIFACT_DIR;
  if(!dir)return;
  await cdp('Page.bringToFront');
  const r=await cdp('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
  fs.writeFileSync(path.join(dir,name),Buffer.from(r.data,'base64'),{flag:'wx'});
}
async function quickDeck(width){
  await until(visible('#forge-quick-deck [data-quick-action]:not([disabled])')+'===4','four enabled quick cards');
  check(await js('(()=>{const grid=document.querySelector("#forge-quick-deck .forge-quick-grid");const tiles=[...grid.querySelectorAll("button[data-quick-action]")];return document.querySelectorAll("#forge-quick-deck").length===1&&getComputedStyle(grid).display==="grid"&&tiles.map(t=>t.dataset.quickAction).join(",")==="training,hero,tower,daily"&&tiles.every(t=>{const r=t.getBoundingClientRect();return !t.disabled&&r.width>=100&&r.height>=180&&r.left>=-1&&r.right<=document.documentElement.clientWidth+1&&t.getAttribute("aria-label")})})()'),'four large accessible quick cards '+width);
}
async function quickClick(id){
  const selector='[data-quick-action="'+id+'"]';
  await js('document.querySelector('+JSON.stringify(selector)+').scrollIntoView({block:"center",behavior:"instant"})');
  await pause(180);
  const target=await js('(()=>{const b=document.querySelector('+JSON.stringify(selector)+'),r=b.getBoundingClientRect();const x=r.left+r.width/2,y=r.top+r.height/2;return {x,y,hit:!b.disabled&&b.contains(document.elementFromPoint(x,y))}})()');
  check(target.hit,'quick card hit target '+id);
  await cdp('Input.dispatchMouseEvent',{type:'mousePressed',x:target.x,y:target.y,button:'left',clickCount:1});
  await cdp('Input.dispatchMouseEvent',{type:'mouseReleased',x:target.x,y:target.y,button:'left',clickCount:1});
}
async function home(width){
  await until(visible('.dashboard-player .pulse-xp-card')+'===1&&'+visible('#pulse-progress .pulse-ring-card')+'===1&&'+visible('#forge-quick-deck [data-quick-action]')+'===4','home complete');
  await quickDeck(width);
  check(await js(visible('.character-card .avatar-stage')+'===1&&'+visible('#forge .studio-preview')+'===0&&'+visible('#challenge')+'===0&&'+visible('#tower')+'===0&&'+visible('#online')+'===0&&'+visible('#step-log')+'===0&&'+visible('.pulse-trend-card')+'===0'),'home owns only its avatar and panels '+width);
  check(await js('(()=>{const b=s=>document.querySelector(s).getBoundingClientRect();const p=b(".dashboard-player"),a=b(".character-card"),r=b("#pulse-progress"),d=b("#forge-quick-deck"),q=b("#quests");return a.top>=p.bottom&&a.top-p.bottom<=40&&r.top>=a.bottom&&d.top>=r.bottom&&q.top>=d.bottom&&document.documentElement.scrollWidth<=document.documentElement.clientWidth+1})()'),'home XP, avatar, progress, shortcuts, missions ordered '+width);
}
async function camera(width){
  await until(visible('#challenge')+'===1&&'+visible('#step-log .bf-steps-trigger')+'===1&&'+visible('#pulse-progress .pulse-trend-card')+'===1','camera complete');
  check(await js(visible('.character-card')+'===0&&'+visible('#forge')+'===0&&'+visible('.dashboard-player')+'===0&&'+visible('#forge-quick-deck')+'===0&&'+visible('#quests')+'===0&&'+visible('.pulse-ring-card')+'===0&&'+visible('#step-log')+'===1&&'+visible('.pulse-trend-card')+'===1'),'camera owns steps and activity '+width);
  check(await js('(()=>{const b=s=>document.querySelector(s).getBoundingClientRect();return b("#step-log").top>=b("#challenge").bottom&&b("#pulse-progress").top>=b("#step-log").bottom&&document.documentElement.scrollWidth<=document.documentElement.clientWidth+1})()'),'camera steps and statistics follow controls '+width);
}
try{
  let verifiedEntry;
  if(dev)await requireDevOrigin(origin);
  else if(process.argv.length===2)verifiedEntry=(await requirePreviewOrigin(origin,process.env.BODYFORGE_QA_EXPECT_ENTRY_SHA256)).entry;
  else throw Error('expected --dev or production preview');
  const dir=process.env.BODYFORGE_QA_ARTIFACT_DIR;
  if(dir)fs.mkdirSync(dir,{recursive:false});
  stage='browser';
  profile=fs.mkdtempSync(path.join(os.tmpdir(),prefix));
  // The keyboard and layout gate needs real DOM and input handling. Keep
  // SwiftShader for screenshots; the pose gate independently requires a GPU draw.
  const graphics=dir ? ['--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader']
    : ['--disable-gpu','--disable-webgl'];
  chrome=spawn(process.env.CHROME_PATH||'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',[
    '--headless=new','--no-first-run','--no-default-browser-check','--disable-background-networking',
    '--disable-component-update','--no-proxy-server',...graphics,
    '--remote-debugging-address=127.0.0.1','--remote-debugging-port=0',
    '--user-data-dir='+profile,'about:blank'
  ],{stdio:'ignore',windowsHide:true});
  identity=await waitForOwnedBrowser(profile,chrome);const tab=await newOwnedPage(identity);ws=new WebSocket(tab.webSocketDebuggerUrl);
  await new Promise((resolve,reject)=>{const t=setTimeout(()=>reject(Error('CDP open timeout')),5000);
    ws.addEventListener('open',()=>{clearTimeout(t);resolve();},{once:true});
    ws.addEventListener('error',()=>{clearTimeout(t);reject(Error('CDP open failed'));},{once:true});});
  ws.addEventListener('message',e=>{
    const m=JSON.parse(e.data),p=pending.get(m.id);
    if(p){pending.delete(m.id);clearTimeout(p.timer);m.error?p.reject(cdpFailure('protocol',p.method)):p.resolve(m.result);}
    else if(m.method==='Runtime.exceptionThrown')errors.push('runtime-exception');
  });
  await cdp('Page.enable');await cdp('Runtime.enable');
  await cdp('Page.bringToFront');
  await cdp('Network.enable');await cdp('Network.setCacheDisabled',{cacheDisabled:true});
  // Explicit synthetic denial makes this test incapable of opening a real camera.
  await cdp('Page.addScriptToEvaluateOnNewDocument',{source:'window.__bfQuickDeckCameraAttempts=0;if(navigator.mediaDevices)Object.defineProperty(navigator.mediaDevices,"getUserMedia",{configurable:true,value:()=>{window.__bfQuickDeckCameraAttempts++;return Promise.reject(new DOMException("QA camera disabled","NotAllowedError"))}})'});
  await viewport(390,false);
  stage='fresh';
  assert.equal(await js("location.href==='about:blank'"),true,'owned initial tab must be blank');
  const target=origin+'/', entry=dev?'/@vite/client':verifiedEntry;
  const fresh='location.href==='+JSON.stringify(target)+'&&document.readyState!=="loading"&&'+
    'Array.from(document.scripts).some(s=>s.getAttribute("src")==='+JSON.stringify(entry)+')&&'+
    'document.querySelector(".app-shell")?.dataset.fighterCreated==="false"&&!!document.querySelector("#onboarding")';
  const navigation=await navigateInitialScreen(()=>cdp('Page.navigate',{url:target}),async()=>{
    await until(fresh,'fresh onboarding');return true;
  });
  if(navigation==='read-back')console.log('BF_SCREEN_INITIAL_NAVIGATION_READBACK');
  await viewport(390);
  check(await js(visible('#onboarding .setup-avatar-preview')+'===1&&'+visible('.character-card')+'===0&&'+visible('#forge .studio-preview')+'===0'),'uncreated profile has exactly one visible character setup');
  // On the initial page there must be no focus steal. Native skip-link
  // navigation and intentional screen changes are separate focus paths.
  check(await js('document.activeElement===document.body'),'initial page does not steal focus');
  await pressKey('Tab');
  check(await js('document.activeElement===document.querySelector(".skip-to-content")'),'first Tab reaches skip link');
  await pressKey('Enter');
  check(await js('document.activeElement===document.querySelector("#main-content")'),'skip link reaches main content');
  const beforeKeyboard=await js('localStorage.getItem("bodyforge:pilot:v1")');
  await keyboardNav(5,'settings',390);
  await until('!!document.querySelector("#settings .bf-faq-item summary")','settings disclosure');
  await pressKey('Tab');
  check(await js('document.activeElement===document.querySelector("#settings .bf-faq-item summary")'),'Tab enters newly opened settings');
  await pressKey('Enter');
  check(await js('document.querySelector("#settings .bf-faq-item").open===true'),'FAQ opens with Enter');
  await pressKey('Enter');
  check(await js('document.querySelector("#settings .bf-faq-item").open===false'),'FAQ closes with Enter');
  await keyboardNav(0,'dashboard',390);
  check(await js('localStorage.getItem("bodyforge:pilot:v1")')===beforeKeyboard,'keyboard navigation before creation does not write profile');
  await quickDeck('before creation');
  const freshSaved=await js('localStorage.getItem("bodyforge:pilot:v1")');
  await quickClick('training');await until('document.querySelector(".app-shell")?.dataset.screen==="challenge"','fresh quick training');
  await camera('before creation');
  check(await js('window.__bfQuickDeckCameraAttempts===0&&!document.querySelector(".camera-error")'),'fresh training shortcut opens Camera without requesting a camera');
  await go(0,'dashboard');
  await quickClick('hero');await until('document.querySelector(".app-shell")?.dataset.screen==="forge"','fresh hero shortcut');
  check(await js(visible('#forge .studio-preview')+'===1&&'+visible('#forge-quick-deck')+'===0'),'fresh hero shortcut opens editor');
  await go(0,'dashboard');
  await quickClick('tower');await until('document.querySelector(".app-shell")?.dataset.screen==="tower"','fresh tower shortcut');
  check(await js(visible('#tower')+'===1&&'+visible('#forge-quick-deck')+'===0'),'fresh tower shortcut opens tower');
  await go(0,'dashboard');
  await quickClick('daily');
  check(await js('document.querySelector(".app-shell")?.dataset.screen==="dashboard"&&'+visible('#quests')+'===1'),'fresh missions shortcut remains on Forge');
  check(await js('localStorage.getItem("bodyforge:pilot:v1")')===freshSaved,'fresh shortcuts do not write player profile');
  await go(1,'challenge');await camera('before creation after shortcuts');
  check(await js('document.querySelector(".app-shell")?.dataset.fighterCreated==="false"'),'camera panels do not create or reset a fighter');
  await go(0,'dashboard');
  stage='create';
  await js('document.querySelector(".build-options button:nth-child(2)").click()');
  await js('document.querySelector("#onboarding .forge-solid-button").click()');
  await until('document.querySelector(".app-shell")?.dataset.fighterCreated==="true"&&JSON.parse(localStorage.getItem("bodyforge:pilot:v1")||"null")?.game?.created===true','disposable created fighter persisted');
  await home(390);
  const saved=await js('localStorage.getItem("bodyforge:pilot:v1")');
  const storedState=await js('JSON.stringify(Object.entries(localStorage).filter(([k])=>k.startsWith("bodyforge:pilot:v1")||k==="bodyforge:manual-steps:v1").sort(([a],[b])=>a.localeCompare(b)))');
  const look=await js('localStorage.getItem("bodyforge:avatar-look:v1")');
  stage='responsive';
  for(const width of [320,390,740,741,1080,1280]){
    await viewport(width);await go(0,'dashboard');await home(width);
    if(dir&&(width===390||width===1280)){
      await js('window.scrollTo(0,0)');await snapshot('forge-'+width+'.png');
      await js('document.querySelector("#pulse-progress").scrollIntoView({block:"start",behavior:"instant"})');await snapshot('forge-progress-'+width+'.png');
    }
    await go(1,'challenge');await camera(width);
    if(dir&&(width===390||width===1280)){
      await js('document.querySelector("#step-log").scrollIntoView({block:"start",behavior:"instant"})');await snapshot('camera-steps-'+width+'.png');
    }
  }
  // Inspect browser-computed accessible names, not merely DOM text. Compact
  // desktop navigation hides its labels with CSS; keep the six controls named.
  stage='responsive-ax';
  for(const width of [390,640,741,990,1280]){
    await viewport(width);
    await navigationAccessibility(width);
  }
  // All six actual screens on two narrow viewports, a larger phone and desktop.
  // This is a keyboard route regression, not a whole-page WCAG audit.
  stage='responsive-keyboard';
  for(const width of [320,390,428,1280]){
    await viewport(width);
    if(width<=740)check(await js('(()=>{const b=[...document.querySelectorAll(".mobile-nav button")];return b.length===6&&b.every(e=>{const r=e.getBoundingClientRect();return r.width>=44&&r.height>=44&&r.left>=0&&r.right<=innerWidth})})()'),'44px project mobile nav targets '+width);
    await go(0,'dashboard');
    for(const [index,screen] of [[1,'challenge'],[2,'forge'],[3,'tower'],[4,'online'],[5,'settings'],[0,'dashboard']]){
      await keyboardNav(index,screen,width);
    }
    await keyboardNav(0,'dashboard',width,false);
  }
  stage='short-rail';
  await shortRailKeyboard();
  stage='date-keyboard';
  await dateStripKeyboard();
  stage='shortcuts';
  await go(0,'dashboard');await home(1280);
  await quickClick('hero');
  await until('document.querySelector(".app-shell")?.dataset.screen==="forge"','hero shortcut');
  check(await js(visible('#forge .studio-preview')+'===1&&'+visible('.character-card')+'===0&&'+visible('#pulse-progress')+'===0&&'+visible('#step-log')+'===0'),'hero shortcut opens only editor');
  await go(0,'dashboard');
  await quickClick('tower');
  await until('document.querySelector(".app-shell")?.dataset.screen==="tower"','tower shortcut');
  check(await js(visible('#tower')+'===1&&'+visible('#forge')+'===0&&'+visible('.character-card')+'===0'),'tower shortcut opens only tower');
  await go(0,'dashboard');
  await quickClick('daily');
  check(await js('document.querySelector(".app-shell")?.dataset.screen==="dashboard"&&'+visible('#quests')+'===1'),'missions shortcut stays on Forge');
  await js('document.querySelector("[data-quick-action=daily]").focus()');
  const enter = {key:'Enter', code:'Enter', windowsVirtualKeyCode:13, nativeVirtualKeyCode:13};
  await cdp('Input.dispatchKeyEvent', {type:'keyDown', ...enter, text:'\r', unmodifiedText:'\r'});
  await cdp('Input.dispatchKeyEvent', {type:'keyUp', ...enter});
  check(await js('document.activeElement === document.querySelector("#quests")'), 'Enter focuses the named missions region');
  const tabKey = {key:'Tab', code:'Tab', windowsVirtualKeyCode:9, nativeVirtualKeyCode:9};
  await cdp('Input.dispatchKeyEvent', {type:'keyDown', ...tabKey});
  await cdp('Input.dispatchKeyEvent', {type:'keyUp', ...tabKey});
  check(await js('document.activeElement === document.querySelector("#quests button:not(:disabled)")'), 'Tab reaches the first available mission action');
  await go(1,'challenge');await camera(1280);
  await js('(()=>{const e=document.querySelector("#pulse-activity-range");e.value="30";e.dispatchEvent(new Event("change",{bubbles:true}));})()');
  await until('document.querySelector("[data-activity-period]")?.dataset.activityPeriod==="30"','statistics period');
  await go(0,'dashboard');await go(1,'challenge');await camera(1280);
  check(await js('document.querySelector("#pulse-activity-range")?.value==="30"'),'statistics range preserved');
  check(await js('localStorage.getItem("bodyforge:pilot:v1")')===saved,'all saved player bytes unchanged by navigation');
  check(await js('localStorage.getItem("bodyforge:avatar-look:v1")')===look,'all saved appearance bytes unchanged by navigation');
  check(await js('JSON.stringify(Object.entries(localStorage).filter(([k])=>k.startsWith("bodyforge:pilot:v1")||k==="bodyforge:manual-steps:v1").sort(([a],[b])=>a.localeCompare(b)))')===storedState,'saved primary, backup and step bytes unchanged');
  await go(0,'dashboard');
  await quickClick('training');
  await until('document.querySelector(".app-shell")?.dataset.screen==="challenge"&&!!document.querySelector("#challenge .camera-error")&&window.__bfQuickDeckCameraAttempts===1','created squat quick start denied synthetic camera');
  await until('!!document.querySelector("#challenge .bf-catalog-trigger:not([disabled])")','catalog available after denied camera');
  await js('(()=>{const b=document.querySelector("#challenge .bf-catalog-trigger");if(b.getAttribute("aria-expanded")!=="true")b.click()})()');
  await until('document.querySelector("#challenge [data-exercise=squat]")?.getAttribute("aria-pressed")==="true"','squat selected');
  check(await js('document.querySelector("#challenge [data-exercise=squat]")?.getAttribute("aria-pressed")==="true"'),'created training shortcut starts the original squat path');
  check(await js('(()=>{const p=JSON.parse(localStorage.getItem("bodyforge:pilot:v1"));const b='+JSON.stringify(saved)+';const old=JSON.parse(b);return p.xp===old.xp&&p.coins===old.coins&&JSON.stringify(p.workouts)===JSON.stringify(old.workouts)&&JSON.stringify(p.game)===JSON.stringify(old.game)})()'),'denied synthetic camera awards no progress');
  check(errors.length===0,'no uncaught page exceptions');
  stage='complete';
}catch(error){
  const code=error?.screenWait?'readiness-timeout':recoveryFailureCode(error);
  const cdp=error?.screenCdp;
  if(code==='cdp-transport'&&cdp)
    console.error('BF_SCREEN_OWNERSHIP_DIAGNOSTIC',stage,code,cdp.kind,cdp.method,viewportWidth,checks);
  else console.error('BF_SCREEN_OWNERSHIP_DIAGNOSTIC',stage,code);
  console.error('BF_SCREEN_OWNERSHIP_FAIL',stage,String(error.message).slice(0,180));process.exitCode=16;
}finally{
  ws?.close();
  for(const p of pending.values()){clearTimeout(p.timer);p.reject(Error('CDP closed'));}pending.clear();
  if(chrome)try{await cleanupOwnedChrome(profile,prefix,chrome,identity);}
  catch{console.error('BF_SCREEN_OWNERSHIP_CLEANUP_UNVERIFIED');process.exitCode=17;}
}
if(stage==='complete'&&!process.exitCode)console.log('BF_SCREEN_OWNERSHIP_PASS',JSON.stringify({checks,mode:dev?'dev':'production-preview',widths:[320,390,740,741,1080,1280],playerBytesUnchanged:true}));
