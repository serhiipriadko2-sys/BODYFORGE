// Real WebGL lifecycle checks in a disposable browser profile. No camera or owner saves.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { requireDevOrigin, waitForOwnedBrowser, newOwnedPage, closeOwnedPage, cleanupOwnedChrome } from './owned-chrome.mjs';

const origin = process.env.BODYFORGE_QA_ORIGIN || 'http://127.0.0.1:5173';
const prefix = 'bf-avatar-lifecycle-';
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
const pending = new Map(), errors = [], observations = {};
function check(ok, message) {
  if (!ok) throw Error('FAIL ' + message);
  assertions++;
  console.log('PASS', message);
}
function cdp(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = ++seq;
    const timer = setTimeout(() => { pending.delete(id); reject(Error(method + ' timeout')); }, 15000);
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
const canvas = "document.querySelector('#onboarding canvas')";
const loop = canvas + '?.dataset.renderLoop';
const draws = "window.__avatarDraws.get(window.__avatarCanvas) || 0";
const go = index => js("document.querySelector('.mobile-nav button:nth-child(" + index + ")').click();true");
const progressFixture = [
  ['bodyforge:pilot:v1', JSON.stringify({ xp: 80, coins: 35, workouts: [] })],
  ['bodyforge:pilot:v1:backup', JSON.stringify({ xp: 40, coins: 15, workouts: [] })],
];
const progressKeys = progressFixture.map(([key]) => key);
const expectedProgress = JSON.stringify(progressFixture.map(([, raw]) => raw));
const readProgress = () => js(`JSON.stringify(${JSON.stringify(progressKeys)}.map(key=>localStorage.getItem(key)))`);
const avatarStats = () => js("(async()=> (await import('/src/lib/runtimeDiagnostics.ts')).runtimeDiagnostics.snapshot().avatar)()", true);
async function verifyPointerRotation() {
  const point = await js(`(() => {
    const element = window.__avatarCanvas;
    element.scrollIntoView({ block: 'center', behavior: 'instant' });
    const bounds = element.getBoundingClientRect();
    const x = Math.round(bounds.left + bounds.width / 2);
    const y = Math.round(bounds.top + bounds.height / 2);
    element.addEventListener('contextmenu', event => event.preventDefault());
    element.addEventListener('pointerdown', event => {
      if (event.isTrusted && event.button === 0) window.__avatarMouseId = event.pointerId;
    });
    return { x, y, hitsCanvas: document.elementFromPoint(x, y) === element };
  })()`);
  check(point.hitsCanvas, 'pointer probe starts on the real avatar canvas');
  const mouse = (type, dx, button, buttons) => cdp('Input.dispatchMouseEvent',
    { type, x: point.x + dx, y: point.y, button, buttons, clickCount: type === 'mouseMoved' ? 0 : 1 });
  const yaw = () => js('Number(window.__avatarCanvas.dataset.avatarYaw)');
  const initial = await yaw();
  await mouse('mousePressed', 0, 'right', 2);
  await mouse('mouseMoved', 30, 'right', 2);
  await mouse('mouseReleased', 30, 'right', 0);
  check(await yaw() === initial, 'secondary mouse button does not rotate the avatar');

  await mouse('mousePressed', 0, 'left', 1);
  await mouse('mouseMoved', 30, 'left', 1);
  const first = await yaw();
  check(Math.abs(first - initial - .33) < .001, 'primary mouse drag rotates by the requested distance');
  await js(`window.__avatarCanvas.dispatchEvent(new PointerEvent('pointerdown', {
    pointerId: 999, pointerType: 'touch', isPrimary: false, button: 0, buttons: 1
  }));true`);
  await mouse('mouseMoved', 50, 'left', 1);
  const second = await yaw();
  check(Math.abs(second - first - .22) < .001, 'an additional pointer leaves the active drag in control');
  check(await js('window.__avatarCanvas.hasPointerCapture(window.__avatarMouseId)'), 'primary drag captured the pointer');
  await js('window.__avatarCanvas.releasePointerCapture(window.__avatarMouseId);true');
  await mouse('mouseMoved', 70, 'left', 1);
  check(await yaw() === second, 'losing pointer capture ends rotation immediately');
  await mouse('mouseReleased', 70, 'left', 0);

  await mouse('mousePressed', 0, 'left', 1);
  await mouse('mouseMoved', -30, 'left', 1);
  await mouse('mouseReleased', -30, 'left', 0);
  check(Math.abs(await yaw() - second + .33) < .001, 'another drag works after capture loss');

  await mouse('mousePressed', 0, 'left', 1);
  await mouse('mouseMoved', 30, 'left', 1);
  const beforeChordRelease = await yaw();
  await mouse('mousePressed', 30, 'right', 3);
  await mouse('mouseReleased', 30, 'left', 2);
  await mouse('mouseMoved', 60, 'right', 2);
  await mouse('mouseReleased', 60, 'right', 0);
  check(await yaw() === beforeChordRelease, 'releasing the primary button ends a chorded drag');
}
async function memorySample() {
  // GLB publication precedes asynchronous material and donor installation.
  // Require the same complete preferred athlete before comparing GPU counts.
  // This is a material-readiness condition, never a resource-count target.
  const ready="(()=>{const c=document.querySelector('#onboarding canvas'),s=c?.closest('[data-avatar-source]');if(!s||!c)return false;const d=c.dataset;return s.dataset.avatarSource==='cc0'&&s.dataset.avatarAsset==='athlete'&&s.dataset.avatarRevision==='detail-v2'&&s.dataset.skinMap==='ready'&&s.dataset.detailMaps==='3'&&d.groomGeometry==='strands'&&d.fabricMaps==='2'&&d.ocularDetail==='fitted-pbr'&&d.trainerDetail==='fitted-geometry'&&d.studioIbl==='measured-hdr'&&d.browDetail==='fitted-strands'&&d.scanDetail==='scan-microrelief'&&(d.dermalRegions!=='regional-v3'||d.lipResponse==='microgrooves-v1')&&d.renderLoop==='on-demand'})()";
  await until(ready,'equivalent complete athlete materials before GPU sample',35000);
  await js('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))',true);
  if(!await js(ready))throw Error('Equivalent scene changed before resource sample');
  // Sample equivalent live scenes after collection. These are V8 byte counts
  // and per-renderer resource counts, not a measure of total GPU memory.
  await cdp('HeapProfiler.collectGarbage');
  const { usedSize } = await cdp('Runtime.getHeapUsage');
  const { geometries, textures } = await avatarStats();
  if (!Number.isFinite(usedSize) || !Number.isInteger(geometries) || geometries <= 0 ||
      !Number.isInteger(textures) || textures < 0) throw Error('Incomplete avatar memory sample');
  return { usedHeapBytes: usedSize, geometries, textures };
}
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
  await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await cdp('Page.addScriptToEvaluateOnNewDocument', { source: `
    if (location.origin === ${JSON.stringify(origin)}) {
      for (const [key, raw] of ${JSON.stringify(progressFixture)}) localStorage.setItem(key, raw);
    }
    window.__avatarDraws = new WeakMap();
    for (const type of [window.WebGLRenderingContext, window.WebGL2RenderingContext]) {
      if (!type) continue;
      for (const name of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced']) {
        const original = type.prototype[name];
        if (!original) continue;
        type.prototype[name] = function(...args) {
          window.__avatarDraws.set(this.canvas, (window.__avatarDraws.get(this.canvas) || 0) + 1);
          return original.apply(this, args);
        };
      }
    }
  ` });
  await cdp('Page.navigate', { url: origin + '/' });
  await cdp('Page.bringToFront');
  await until("document.querySelector('#onboarding [data-avatar-source]')?.dataset.avatarSource==='cc0'", 'real GLB load');
  await until(loop + "==='on-demand'", 'visible scene uses event-driven rendering');
  await js('window.__avatarCanvas=' + canvas + ';true');
  const initialProgress = await readProgress();
  check(initialProgress === expectedProgress, 'isolated profile contains distinct synthetic primary and backup bytes');
  await until(draws + '>0', 'first actual avatar frame');
  check(await js(draws + '>0'), 'anatomical GLB renders actual WebGL draw calls');
  check((await avatarStats()).frames > 0 && (await avatarStats()).drawCalls > 0,
    'diagnostics record real GPU calls for the static avatar');
  check(!(await avatarStats()).animating && (await avatarStats()).observedFps === null,
    'static avatar does not claim continuous FPS');
  const firstRenderStats = await avatarStats();
  const actualBuffer = await js("(()=>{const gl=window.__avatarCanvas.getContext('webgl2');return gl.drawingBufferWidth*gl.drawingBufferHeight})()");
  check(firstRenderStats.drawingBufferPixels === actualBuffer && actualBuffer > 0 &&
    Number.isSafeInteger(firstRenderStats.triangles) && firstRenderStats.triangles > 0,
    'diagnostics report real GL buffer area and rendered triangles');
  check(firstRenderStats.renderCpuSampleCount > 0 && firstRenderStats.renderCpuSampleCount <= 120 &&
    Number.isFinite(firstRenderStats.renderCpuMaxMs) && firstRenderStats.renderCpuMaxMs >= 0 &&
    firstRenderStats.animationIntervalCount === 0 && firstRenderStats.animationP95Ms === null,
    'static draws record CPU call duration without fabricating animation intervals');
  observations.firstRenderStats = firstRenderStats;

  // The old renderer painted identical pixels ~24 times each second. A
  // settled, fully loaded character must now make zero *additional* GPU calls.
  await sleep(400);
  const idle = await js(draws);
  await sleep(350);
  observations.idleDraws = (await js(draws)) - idle;
  check(observations.idleDraws === 0, 'fully loaded, visible 3D makes zero idle GPU draw calls');

  // The actual renderer, not merely a queued callback, must paint a burst
  // of synchronous resize/graphics invalidations in a single next frame.
  observations.redrawBurst=await js("(async()=>{const {runtimeDiagnostics}=await import('/src/lib/runtimeDiagnostics.ts');const frames=()=>runtimeDiagnostics.snapshot().avatar.frames;const before=frames();for(let i=0;i<4;i++){window.dispatchEvent(new Event('resize'));window.dispatchEvent(new Event('bodyforge:graphics-change'));}const immediate=frames()-before;await new Promise(r=>requestAnimationFrame(r));return {immediate,after:frames()-before}})()",true);
  console.log('BF_AVATAR_REDRAW_BURST',JSON.stringify(observations.redrawBurst));
  check(observations.redrawBurst.immediate===0&&observations.redrawBurst.after===1, 'eight synchronous invalidations coalesce into one real frame');
  // OS reduced motion must not be required to save power. Both preferences
  // keep the static figure on demand, with no animated FPS.
  await cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  await until("matchMedia('(prefers-reduced-motion: reduce)').matches", 'reduced motion preference applied');
  observations.reducedMotionLoop = await js(loop);
  check(observations.reducedMotionLoop === 'on-demand', 'reduced motion preserves event-driven 3D');
  const still = await js(draws);
  await sleep(250);
  check(await js(draws) === still, 'reduced motion keeps static 3D without recurring draws');
  await cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
  await until("!matchMedia('(prefers-reduced-motion: reduce)').matches", 'normal motion preference applied');
  const resumed = await js(draws);
  await sleep(200);
  check(await js(draws) === resumed, 'normal preference also makes zero idle GPU draw calls');

  // document.hidden is controlled only in this isolated page. Resize/model
  // updates must respect visibility even without an idle RAF.
  await js("Object.defineProperty(document,'hidden',{configurable:true,get:()=>true});document.dispatchEvent(new Event('visibilitychange'))");
  await until(loop + "==='paused'", 'background pause');
  const hidden = await js(draws);
  const hiddenFrames = (await avatarStats()).frames;
  await js(canvas + ".style.width='96%'");
  await sleep(350);
  observations.backgroundDraws = (await js(draws)) - hidden;
  check(observations.backgroundDraws === 0, 'background resize performs zero GPU draw calls');
  await js("document.querySelector('.build-options button:nth-child(2)').click()");
  await until("document.querySelector('.build-options button:nth-child(2)')?.getAttribute('aria-pressed')==='true'", 'hidden build selection committed');
  await sleep(250);
  check(await js(draws) === hidden, 'background body-build update performs zero GPU draw calls');
  check((await avatarStats()).frames === hiddenFrames, 'background attempts do not fabricate rendered frames');
  await js("Object.defineProperty(document,'hidden',{configurable:true,get:()=>false});document.dispatchEvent(new Event('visibilitychange'))");
  await until(loop + "==='on-demand'", 'foreground redraw enabled');
  await sleep(200);
  check(await js(draws) > hidden, 'returning foreground draws the updated 3D character');
  await js(canvas + ".style.removeProperty('width')");

  // Explicit interactions still render once under reduced motion.
  await cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  await until(loop + "==='on-demand'", 'event-driven render under reduced motion');
  // Drain earlier resize invalidations before measuring a distinct state change.
  await js('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))',true);
  const beforeUpdate = await js(draws);
  const recordedBeforeUpdate = (await avatarStats()).frames;
  const updateAt = Date.now();
  await js("document.querySelector('.build-options button:first-child').click()");
  await until("document.querySelector('.build-options button:first-child')?.getAttribute('aria-pressed')==='true' && ("+draws+")>"+beforeUpdate, 'committed build selection and new actual GPU draw',3000);
  observations.manualUpdateMs=Date.now()-updateAt;
  check(await js(draws) > beforeUpdate, 'visible body-build change redraws in reduced motion');
  check((await avatarStats()).frames > recordedBeforeUpdate, 'diagnostics count real manual renders with reduced motion');
  check((await avatarStats()).observedFps === null, 'manual draws do not fabricate continuous FPS');
  check(await js(loop) === 'on-demand', 'manual update does not start an idle animation loop');
  // Establish a visible, focused canvas before sampling keyboard rendering.
  // Focus-induced scrolling is a separate invalidation, not keyboard evidence.
  await js(canvas+".scrollIntoView({block:'center',behavior:'instant'});"+canvas+".focus({preventScroll:true});true");
  await until(canvas+"===window.__avatarCanvas && document.activeElement===window.__avatarCanvas && "+loop+"==='on-demand'", 'visible same canvas owns keyboard focus');
  await js('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))',true);
  const beforeKeyboard = await js(draws);
  const framesBeforeKeyboard = (await avatarStats()).frames;
  const yawBeforeKeyboard=await js('Number(window.__avatarCanvas.dataset.avatarYaw)');
  await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39 });
  await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39 });
  await until(canvas+"===window.__avatarCanvas && "+loop+"==='on-demand' && ("+draws+")>"+beforeKeyboard+" && Math.abs(Number(window.__avatarCanvas.dataset.avatarYaw)-("+yawBeforeKeyboard+")-.12)<.001", 'actual keyboard rotation and visible GPU draw',3000);
  observations.keyboard={yawBefore:yawBeforeKeyboard,yawAfter:await js('Number(window.__avatarCanvas.dataset.avatarYaw)'),loop:await js(loop),drawDelta:await js(draws)-beforeKeyboard};
  check(observations.keyboard.drawDelta>0&&observations.keyboard.loop==='on-demand'&&Math.abs(observations.keyboard.yawAfter-yawBeforeKeyboard-.12)<.001,
    'keyboard arrow rotates the 3D hero without starting perpetual RAF');
  check((await avatarStats()).frames > framesBeforeKeyboard, 'diagnostics include the keyboard render');
  await verifyPointerRotation();
  await js("document.querySelector('.mobile-nav button:nth-child(2)').click()");
  await until("!document.querySelector('#onboarding canvas')", 'avatar unmount');
  const stopped = await js(draws);
  await sleep(250);
  check(await js(draws) === stopped, 'unmounted GLB avatar stops drawing');
  await js("window.dispatchEvent(new Event('bodyforge:graphics-change'));window.dispatchEvent(new Event('resize'));true");
  await sleep(100);
  check(await js(draws) === stopped, 'graphics-budget and resize events never draw the disposed avatar');
  check(!(await avatarStats()).active && !(await avatarStats()).animating && (await avatarStats()).observedFps === null,
    'disposed scene retains no live FPS or animation state');
  await until("!!document.querySelector('#challenge .perf-toggle')", 'real device diagnostics toggle mounted');
  await js("document.querySelector('#challenge .perf-toggle').click();true");
  await until("!!document.querySelector('#challenge #perf-report')", 'diagnostics report is visible');
  const panel = await js("(()=>{const e=document.querySelector('#challenge #perf-report');const p=JSON.parse(e.value);const visible=n=>document.querySelector('#challenge '+n)?.textContent;return {schema:p.schema,camera:p.camera,avatar:p.avatar,cpu:visible('[data-avatar-cpu-samples]'),pixels:visible('[data-avatar-buffer-pixels]'),triangles:visible('[data-avatar-triangles]')}})()");
  check(panel.schema === 'bodyforge.runtime-diagnostics.v1' && panel.camera.frames === 0 &&
    panel.avatar.active === false && panel.avatar.observedFps === null &&
    panel.avatar.renderCpuSampleCount > 0 && panel.cpu === String(panel.avatar.renderCpuSampleCount) &&
    panel.pixels === String(panel.avatar.drawingBufferPixels) && panel.triangles === String(panel.avatar.triangles),
    'real visible diagnostics and exported numeric data agree after scene disposal, without camera');
  observations.diagnosticsPanel = panel;
  await js("document.querySelector('.mobile-nav button:first-child').click()");
  await until("document.querySelector('#onboarding [data-avatar-source]')?.dataset.avatarSource==='cc0' && (window.__avatarDraws.get("+canvas+")||0)>0", 'GLB remount and actual draw');
  check(await js(loop) === 'on-demand', 'remounted GLB uses event-driven draws under reduced motion');
  check((await avatarStats()).frames > 0 && (await avatarStats()).drawCalls > 0 && (await avatarStats()).observedFps === null,
    'static GLB load has measured renders and GPU counters without claiming FPS');
  await js('window.__avatarCanvas=null;true');
  const memoryBefore = await memorySample();
  // Only the current canvas is strongly referenced by the probe. Retaining
  // twenty retired canvases would prevent normal browser context reclamation.
  const events = "window.dispatchEvent(new Event('bodyforge:graphics-change'));window.dispatchEvent(new Event('resize'));true";
  let completedCycles = 0;
  const memory = [{ cycle: 0, ...memoryBefore }];
  for (let cycle = 1; cycle <= 20; cycle++) {
    await js('window.__avatarCanvas=' + canvas + ';true');
    await until(draws + '>0', 'real draw before cycle ' + cycle);
    await go(2);
    await until("!document.querySelector('#onboarding canvas') && window.__avatarCanvas.dataset.renderLoop==='stopped'",
      'canvas detached and renderer stopped in cycle ' + cycle);
    const lastDraw = await js(draws);
    await js(events);
    await sleep(140);
    check(await js(draws) === lastDraw && !(await avatarStats()).active,
      'cycle ' + cycle + ' retires canvas and diagnostics with zero detached draws');
    await go(1);
    await until("document.querySelector('#onboarding [data-avatar-source]')?.dataset.avatarSource==='cc0' && " +
      canvas + '!==window.__avatarCanvas && (window.__avatarDraws.get(' + canvas + ')||0)>0',
      'fresh GLB actually draws in cycle ' + cycle);
    await js('window.__avatarCanvas=null;true');
    completedCycles++;
    if (completedCycles % 5 === 0) {
      memory.push({ cycle: completedCycles, ...await memorySample() });
      console.log('BF_AVATAR_LIFECYCLE_CYCLES', completedCycles);
    }
  }
  observations.completedCycles = completedCycles;
  observations.memory = memory;
  check(memory.every(sample => sample.geometries === memoryBefore.geometries && sample.textures === memoryBefore.textures),
    'equivalent scenes retain the same renderer geometry and texture counts across 20 cycles');

  await js('window.__avatarCanvas=' + canvas + ';true');
  check(await js("(()=>{const gl=window.__avatarCanvas.getContext('webgl2');const loss=gl?.getExtension('WEBGL_lose_context');if(!loss)return false;loss.loseContext();return true})()"),
    'Chrome triggers a real WebGL context loss');
  await until("!!document.querySelector('#onboarding [data-3d-status=fallback]') && window.__avatarCanvas.dataset.renderLoop==='stopped'",
    'context loss disposes renderer and shows fallback');
  const lostDraws = await js(draws);
  await js(events);
  await sleep(140);
  check(await js(draws) === lostDraws && !(await avatarStats()).active, 'lost context performs zero further draws');
  await go(2);
  await until("!document.querySelector('#onboarding [data-3d-status=fallback]')", 'fallback unmounts on navigation');
  await go(1);
  await until("document.querySelector('#onboarding [data-avatar-source]')?.dataset.avatarSource==='cc0' && " +
    canvas + '!==window.__avatarCanvas && (window.__avatarDraws.get(' + canvas + ')||0)>0', 'remount after loss draws real GLB');
  check(await readProgress() === initialProgress, 'all lifecycle cycles preserve primary and backup profile bytes');
  check(errors.length === 0, 'no uncaught browser runtime exceptions');
  console.log('BODYFORGE_AVATAR_LIFECYCLE_PASS', JSON.stringify({ assertions, observations, errors }));
} catch (error) {
  console.error('BODYFORGE_AVATAR_LIFECYCLE_FAIL', error.stack || String(error));
  console.log('READBACK', JSON.stringify({ assertions, observations, errors }));
  process.exitCode = 12;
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
