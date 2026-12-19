// Real WebGL lifecycle checks in a disposable browser profile. No camera or owner saves.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { requireDevOrigin, waitForOwnedBrowser, newOwnedPage, closeOwnedPage, cleanupOwnedChrome } from './owned-chrome.mjs';


const origin = process.env.BODYFORGE_QA_ORIGIN || 'http://127.0.0.1:5173';
const prefix = 'bf-v31-';
const zoneAdmission = process.argv.includes('--zone-admission');
const renderAdmission = zoneAdmission || process.argv.includes('--render-admission');
await requireDevOrigin(origin);
const profile = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const chrome = spawn(process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', [
  '--headless=new', '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader',
  '--no-first-run', '--no-default-browser-check', '--disable-background-networking',
  '--disable-component-update', '--no-proxy-server',
  '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',
  '--remote-debugging-address=127.0.0.1', '--remote-debugging-port=0', '--user-data-dir=' + profile,
  'about:blank',
], { stdio: 'ignore', windowsHide: true });
let socket, identity, target, seq = 0, assertions = 0;
const pending = new Map(), errors = [];
function check(ok, message) {
  if (!ok) throw Error('FAIL ' + message);
  assertions++;
  console.log('PASS', message);
}
function cdp(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = ++seq;
    const timer = setTimeout(() => { pending.delete(id); reject(Error(method + ' timeout')); }, 30000);
    pending.set(id, (message) => {
      clearTimeout(timer);
      message.error ? reject(Error(JSON.stringify(message.error))) : resolve(message.result);
    });
    socket.send(JSON.stringify({ id, method, params }));
  });
}
async function js(expression, awaitPromise = false) {
  const r = await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise });
  if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result.value;
}
async function until(expression, label, timeoutMs = 20000) {
  const expires = Date.now() + timeoutMs;
  while (Date.now() < expires) {
    if (await js(expression)) return;
    await sleep(100);
  }
  throw Error('TIMEOUT ' + label);
}
const output = fs.mkdtempSync(path.resolve('.bodyforge-qa','v31-game-qa-'));
console.log(output);
const player = { profileId:'qa-v31-profile', xp:500, coins:245, workouts:[], creditedWorkoutIds:[],
  game:{created:true,nickname:'QA V31',build:'solid',outfit:'ember',ownedOutfits:['base','ember'],
    muscles:{arms:1,core:3,legs:5,back:0}} };
const key='bodyforge:pilot:v1';
const read = () => js('["bodyforge:pilot:v1","bodyforge:pilot:v1:backup"].map(k=>localStorage.getItem(k))');
const canvas = "document.querySelector('#forge canvas')";
const snap = async name => {
  const shot=await cdp('Page.captureScreenshot',{format:'png'});
  fs.writeFileSync(path.join(output,name+'.png'),Buffer.from(shot.data,'base64'));
};
const zones=['shoulders','biceps','triceps','forearms','chest','abs','obliques','quads','hamstrings','glutes','calves','traps','lats','midback','lowerback'];
const data = async () => js('JSON.parse('+canvas+'.dataset.v31Weights)');
function verify(actual,levels) {
  if(actual.length!==2 || actual.some(arr=>arr.length!==30 || arr.some((n,i)=>{
    const t=levels[Math.floor(i/2)]/12;
    return !Number.isFinite(n)||Math.abs(n-(i%2?t*(.35+.65*t):t))>1e-10;
  }))) throw Error('Morph mismatch: '+JSON.stringify({actual,levels}));
}
const totals = n=>zones.map((_,i)=>Math.floor(n/15)+Number(i<n%15));
const live = zoneAdmission ? zones.map((_, i) => i % 13) : [2,2,2,2,7,7,7,12,12,12,12,0,0,0,0];
if (zoneAdmission) {
  player.game.zoneProgress = { version:1, levels:Object.fromEntries(zones.map((id,i)=>[id,live[i]])) };
}
const saved = [JSON.stringify(player), JSON.stringify({...player,coins:210})];
const ready = selector => until("document.querySelector('"+selector+" canvas')?.dataset.foundationReview==='BF_REFERENCE_V31' && window.draws.get(document.querySelector('"+selector+" canvas'))>0",selector+' V31',35000);
const click = selector => js('document.querySelector('+JSON.stringify(selector)+').click();true');
async function input(selector,value,levels) {
  const state = await js(`(async()=>{
    const el=document.querySelector(${JSON.stringify(selector)}),canvas=${canvas};
    const before=window.draws.get(canvas), changed=Number(el.value)!==${value};
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,${value});
    el.dispatchEvent(new Event('input',{bubbles:true}));
    for(let i=0;i<80;i++){
      await new Promise(resolve=>requestAnimationFrame(resolve));
      if(!changed || window.draws.get(canvas)>before) break;
    }
    return {drawn:!changed||window.draws.get(canvas)>before,weights:JSON.parse(canvas.dataset.v31Weights),
      total:document.querySelector('#forge output').textContent};
  })()`,true);
  if(!state.drawn || state.total!==levels.reduce((a,b)=>a+b,0)+' / 180') throw Error('Frame mismatch '+selector+' '+value+' '+JSON.stringify(state));
  verify(state.weights,levels);
}
const range='#forge .v31-panel input[type=range]';

try {
  identity = await waitForOwnedBrowser(profile, chrome);
  target = await newOwnedPage(identity);
  socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error('Owned Chrome CDP open timeout')), 5000);
    socket.addEventListener('open', () => { clearTimeout(timer); resolve(); }, { once: true });
    socket.addEventListener('error', () => { clearTimeout(timer); reject(Error('Owned Chrome CDP open failed')); }, { once: true });
  });
  socket.addEventListener('message', (event) => {
    const message = JSON.parse(event.data.toString());
    if (pending.has(message.id)) { pending.get(message.id)(message); pending.delete(message.id); }
    if (message.method === 'Runtime.exceptionThrown') errors.push(message.params.exceptionDetails.text);
  });
  await cdp('Runtime.enable');
  await cdp('Page.enable');
  socket.addEventListener('message', event=>{
    const {method,params}=JSON.parse(event.data.toString());
    if(method==='Runtime.consoleAPICalled' && params.type==='error') {
      errors.push(params.args.map(a=>a.description||a.value).join(' ').slice(0,500));
    }
  });
  const resize=(width,height)=>cdp('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<600});
  await resize(1360,960);
  await cdp('Page.addScriptToEvaluateOnNewDocument',{source:`
    if(location.origin===${JSON.stringify(origin)} && !sessionStorage.getItem('seed')){
      sessionStorage.setItem('seed','1');
      localStorage.setItem('${key}',${JSON.stringify(saved[0])});
      localStorage.setItem('${key}:backup',${JSON.stringify(saved[1])});
    }
    window.draws=new WeakMap();
    window.bfRejectRender=${JSON.stringify(renderAdmission)} && !sessionStorage.getItem('bf-v31-resume');
    const p=WebGL2RenderingContext.prototype, draw=p.drawElements;
    p.drawElements=function(...args){
      if(window.bfRejectRender && this.canvas.closest('#forge') &&
        this.canvas.dataset.foundationReview==='BF_REFERENCE_V31'){
        window.bfRenderRejected=true;
        throw Error('Synthetic V31 render failure');
      }
      window.draws.set(this.canvas,(window.draws.get(this.canvas)||0)+1);
      return draw.apply(this,args);
    };
  `});
  await cdp('Page.navigate',{url:origin+'/#forge'});
  await cdp('Page.bringToFront');
  if (renderAdmission) {
    const buy=zoneAdmission ? '#forge [data-zone-upgrade=biceps]' : '#forge [data-muscle-upgrade=arms]';
    const button='document.querySelector('+JSON.stringify(buy)+')';
    const failed=async label=>{
      await until("window.bfRenderRejected===true && !!document.querySelector('#forge [data-3d-status=fallback]')",label,35000);
      check(await js(button+'?.disabled===true'),label+' blocks purchase');
      await click(buy);
      check(JSON.stringify(await read())===JSON.stringify(saved),label+' preserves primary and backup');
    };
    const reloadHealthy=async()=>{
      await js("sessionStorage.setItem('bf-v31-resume','1');true");
      await cdp('Page.reload',{ignoreCache:true});
      await ready('#forge');
      await until(button+'?.disabled===false','purchase enabled after healthy V31 draw',30000);
    };
    await failed('first V31 frame failed');
    await reloadHealthy();
    verify(await data(),live);
    await js("window.bfRejectRender=true;window.dispatchEvent(new Event('resize'));true");
    await failed('V31 frame failed after ready');
    await reloadHealthy();
    if (zoneAdmission) {
      await click('#forge [data-v31-stage="180"]');
      await until("!document.querySelector('[data-zone-upgrade]')",'preview hides real purchases');
      await click('[data-v31-reset]');
      await until(button+'?.disabled===false','saved zone purchase restored');
      check(JSON.stringify(await read())===JSON.stringify(saved),'no writes during zoned preview');
    }
    await click(buy);
    const changed=zoneAdmission ?
      "(()=>{const p=JSON.parse(localStorage.getItem('bodyforge:pilot:v1'));return p.coins===220&&p.game.zoneProgress.levels.biceps===2})()" :
      "(()=>{const p=JSON.parse(localStorage.getItem('bodyforge:pilot:v1'));return p.coins===195&&p.game.muscles.arms===2})()";
    await until(changed,'one allowed upgrade after recovery',30000);
    await until(button+'?.disabled===false','allowed upgrade settled',30000);
    const [post]=await read();
    const before=JSON.parse(saved[0]),after=JSON.parse(post);
    if (zoneAdmission) {
      const expected=live.map((level,i)=>level+Number(zones[i]==='biceps'));
      check(zones.every((id,i)=>after.game.zoneProgress.levels[id]===expected[i]) &&
        after.xp===before.xp && after.game.outfit===before.game.outfit &&
        JSON.stringify(after.game.ownedOutfits)===JSON.stringify(before.game.ownedOutfits) &&
        after.workouts.length===before.workouts.length, 'one 25-coin purchase affects only biceps');
      await until("document.querySelector('[data-zone=biceps]')?.dataset.zoneLevel==='2' && "+
        "JSON.parse("+canvas+".dataset.v31Weights).every(row=>row[2]===2/12)",
        'updated biceps on both meshes');
      verify(await data(),expected);
    } else check(after.xp===before.xp&&after.game.muscles.core===before.game.muscles.core&&
      after.game.muscles.legs===before.game.muscles.legs&&after.game.muscles.back===before.game.muscles.back&&
      after.game.outfit===before.game.outfit&&after.workouts.length===before.workouts.length,
      'one 50-coin legacy debit keeps unrelated progression');
    await reloadHealthy();
    if (zoneAdmission) verify(await data(),zones.map(id=>after.game.zoneProgress.levels[id]));
    check((await read())[0]===post,'verified purchase survives reload without a second debit');
    check(!errors.length,'no unexpected errors during render admission');
    fs.writeFileSync(path.join(output,'receipt.json'),JSON.stringify({assertions,zoneAdmission,firstFrameFailure:true,laterFrameFailure:true,recoveryAndReload:true}));
    console.log('BODYFORGE_V31_RENDER_ADMISSION_PASS',assertions);
  } else {
  await ready('#forge');
  await snap('live');
  verify(await data(),live);
  check(JSON.stringify(await read())===JSON.stringify(saved),'legacy profile and backup unchanged on load');
  check(await js("document.querySelectorAll('[data-v31-zone]').length===15 && !document.querySelector('[data-studio-panel=wardrobe]')"),'15 zone controls, no unsupported wardrobe purchases');
  await click('#forge [data-v31-stage="90"]');
  await until(canvas+'.dataset.v31Weights && JSON.parse('+canvas+'.dataset.v31Weights)[0][0]===.5','90');
  check(await js("!document.querySelector('#forge [data-muscle-upgrade]')"),'no paid actions during preview');
  for(let n=0;n<=180;n+=process.argv.includes('--quick') ? 90 : 1){
    await input(range,n,totals(n));
    if(n%15===0){await snap('stage-'+n);console.log('stage',n);}
  }
  check(true,'balanced stages, 60 actual morph weights and WebGL redraws');
  for(const id of process.argv.includes('--quick') ? [] : zones) {
    await input(range,0,totals(0));
    for(let n=0;n<=12;n++) await input('[data-v31-zone="'+id+'"]',n,zones.map(z=>z===id?n:0));
    console.log(id,'0..12');
  }
  if(!process.argv.includes('--quick')) check(true,'195 isolated zone levels');
  await click('[data-v31-reset]');
  await until("!!document.querySelector('#forge [data-muscle-upgrade]')",'restore');
  verify(await data(),live);
  await resize(390,844);
  await until("document.documentElement.scrollWidth<=innerWidth && "+canvas+".clientWidth<390",'mobile layout');
  await snap('mobile');
  for(const label of ['Сбоку','Сзади','Спереди','Торс','Лицо','Ноги','Весь рост']){
    await js(`[...document.querySelectorAll('#forge .v31-row button')].find(el=>el.textContent===${JSON.stringify(label)}).click();true`);
    await js('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))',true);
    await snap('mobile-'+label);
  }
  await click('#forge [data-v31-stage="180"]');
  await click('.mobile-nav button:nth-child(1)');
  await ready('.avatar-stage');
  verify(await js("JSON.parse(document.querySelector('.avatar-stage canvas').dataset.v31Weights)"),live);
  await click('.mobile-nav button:nth-child(3)');
  await ready('#forge');
  verify(await data(),live);
  check(JSON.stringify(await read())===JSON.stringify(saved),'primary and backup byte identical after previews, reset, navigation');
  const zoned={...player,game:{...player.game,zoneProgress:{version:1,levels:Object.fromEntries(zones.map((id,i)=>[id,i%13]))}}};
  await js("localStorage.setItem('"+key+"',"+JSON.stringify(JSON.stringify(zoned))+");true");
  await cdp('Page.reload',{ignoreCache:true});
  await until("!!document.querySelector('[data-regional-muscles]')",'regional save');
  await ready('#forge');
  verify(await data(),zones.map((_,i)=>i%13));
  check(JSON.stringify(await read())===JSON.stringify([JSON.stringify(zoned),saved[1]]),'regional save and backup byte identical');
  check(await js("!performance.getEntriesByType('resource').some(r=>r.name.includes('bodyforge-athlete'))"),'no historic athlete loaded');
  await js("localStorage.removeItem('"+key+"');localStorage.removeItem('"+key+":backup');true");
  await cdp('Page.navigate',{url:origin+'/?fresh=1'});
  await until("!!document.querySelector('.app-shell[data-screen=dashboard] #onboarding')",'fresh onboarding');
  await ready('#onboarding');
  verify(await js("JSON.parse(document.querySelector('#onboarding canvas').dataset.v31Weights)"),totals(0));
  check(!errors.length,'new fighter V31, no browser exceptions or console errors');
  console.log('PASS',output);
  fs.writeFileSync(path.join(output,'receipt.json'),JSON.stringify({assertions,errors,totals:process.argv.includes('--quick')?3:181,isolated:process.argv.includes('--quick')?0:195,sha:'f7ac9bdad69654d5075b869028db14ec6960fae9da5acd4981f8c9272d1e35b8'}));
  }
} catch(error) {
  console.error(error,errors);
  try { await snap('failure'); } catch { /* browser failed before navigation */ }
  process.exitCode=1;

} finally {
  socket?.close();
  try {
    if (target && identity) await closeOwnedPage(identity, target);
  } catch (error) {
    console.error('QA_OWNED_PAGE_CLOSE', error.message);
    process.exitCode ||= 13;
  } finally {
    try { await cleanupOwnedChrome(profile, prefix, chrome, identity); }
    catch (error) { console.error('QA_CLEANUP_ERROR', error.message); process.exitCode ||= 13; }
  }
}
