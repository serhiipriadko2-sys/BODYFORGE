// Actual application UI in two independent tabs of one disposable Chrome profile.
// Only synthetic local game data is used. No camera, owner profile or public route.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { waitForOwnedBrowser, newOwnedPage, closeOwnedPage, cleanupOwnedChrome } from './owned-chrome.mjs';

const origin = process.env.BODYFORGE_QA_ORIGIN || 'http://127.0.0.1:5173';
if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(origin)) throw Error('QA requires a loopback HTTP origin');
const prefix = 'bf-appearance-';
const profile = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
const artifactDir = process.env.BODYFORGE_QA_ARTIFACT_DIR || fs.mkdtempSync(path.join(os.tmpdir(), 'bf-appearance-evidence-'));
fs.mkdirSync(artifactDir, { recursive: true });
const key = 'bodyforge:appearance:v1', gameKey = 'bodyforge:pilot:v1';
const chrome = spawn(process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', [
  '--headless=new', '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader',
  '--no-first-run', '--no-default-browser-check', '--remote-allow-origins=*',
  '--remote-debugging-address=127.0.0.1', '--remote-debugging-port=0', '--user-data-dir=' + profile,
  'about:blank',
], { stdio: 'ignore' });
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const clients = new Set(), observations = { screenshots: [], colors: [], layouts: [], nativeFocus: [] };
const query = (selector) => 'document.querySelector(' + JSON.stringify(selector) + ')';
let identity, assertions = 0;
function check(condition, label) {
  if (!condition) throw Error('FAIL ' + label);
  assertions++;
  console.log('PASS', label);
}
async function waitFor(read, label, timeout = 20000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) { if (await read()) return; await sleep(80); }
  throw Error('TIMEOUT ' + label);
}
class Client {
  constructor(target) {
    this.target = target;
    this.socket = new WebSocket(target.webSocketDebuggerUrl);
    this.seq = 0; this.requests = new Map(); this.errors = []; this.loads = 0;
    this.ready = new Promise((resolve, reject) => {
      this.socket.addEventListener('open', resolve, { once: true });
      this.socket.addEventListener('error', reject, { once: true });
    });
    this.socket.addEventListener('message', (event) => {
      const message = JSON.parse(event.data.toString());
      if (this.requests.has(message.id)) {
        this.requests.get(message.id)(message); this.requests.delete(message.id);
      }
      if (message.method === 'Runtime.exceptionThrown') {
        this.errors.push(message.params.exceptionDetails.exception?.description || message.params.exceptionDetails.text);
      }
      if (message.method === 'Page.loadEventFired') this.loads++;
    });
    clients.add(this);
  }
  async cdp(method, params = {}) {
    await this.ready;
    return new Promise((resolve, reject) => {
      const id = ++this.seq;
      const timer = setTimeout(() => { this.requests.delete(id); reject(Error(method + ' timeout')); }, 20000);
      this.requests.set(id, (message) => {
        clearTimeout(timer);
        message.error ? reject(Error(JSON.stringify(message.error))) : resolve(message.result);
      });
      this.socket.send(JSON.stringify({ id, method, params }));
    });
  }
  async js(expression) {
    const result = await this.cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (result.exceptionDetails) throw Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
    return result.result.value;
  }
  async until(expression, label, timeout) { return waitFor(() => this.js(expression), label, timeout); }
  async click(selector) {
    await this.until('(()=>{const e=document.querySelector(' + JSON.stringify(selector) + ');return !!e&&!e.disabled})()',
      'requested control mounted and enabled: ' + selector);
    check(await this.js('(()=>{const e=document.querySelector(' + JSON.stringify(selector) + ');if(!e||e.disabled)return false;e.click();return true})()'), 'click ' + selector);
  }
  async input(selector, value) {
    await this.until('!!document.querySelector(' + JSON.stringify(selector) + ')', 'requested input mounted: ' + selector);
    check(await this.js('(()=>{const e=document.querySelector(' + JSON.stringify(selector) + ');if(!e)return false;Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(e,' + JSON.stringify(value) + ');e.dispatchEvent(new Event("input",{bubbles:true}));e.dispatchEvent(new Event("change",{bubbles:true}));return true})()'), 'input ' + selector);
  }
  async keyboard(key, code, modifiers = 0) {
    await this.cdp('Input.dispatchKeyEvent', { type: 'keyDown', key, code: key, windowsVirtualKeyCode: code, nativeVirtualKeyCode: code, modifiers });
    await this.cdp('Input.dispatchKeyEvent', { type: 'keyUp', key, code: key, windowsVirtualKeyCode: code, nativeVirtualKeyCode: code, modifiers });
  }
  async viewport(width, height = width === 360 ? 800 : 844) {
    await this.cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: true });
    await sleep(180);
  }
  async screenshot(name) {
    await this.cdp('Page.bringToFront');
    const result = await this.cdp('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    const file = path.join(artifactDir, name + '.png');
    fs.writeFileSync(file, Buffer.from(result.data, 'base64'));
    observations.screenshots.push({ file, bytes: fs.statSync(file).size });
    console.log('SHOT', file, fs.statSync(file).size);
  }
  async close() {
    try { await closeOwnedPage(identity, this.target); }
    finally { this.socket.close(); clients.delete(this); }
  }
}
async function newTab() {
  const target = await newOwnedPage(identity);
  const tab = new Client(target);
  await tab.cdp('Runtime.enable'); await tab.cdp('Page.enable');
  await tab.viewport(390);
  await tab.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  return tab;
}
async function app(tab, reload = false) {
  const loads = tab.loads;
  if (reload) await tab.cdp('Page.reload', { ignoreCache: true });
  else await tab.cdp('Page.navigate', { url: origin + '/' });
  await waitFor(async () => tab.loads > loads, 'fresh application document loaded');
  await tab.until('!!document.querySelector(".app-shell")&&!!' + query('button[aria-label="Внешний вид"]'), 'actual application and appearance control');
  await tab.until('document.documentElement.dataset.bfPalette!==undefined', 'appearance applied to document');
  if (await tab.js('!!document.querySelector(".dashboard-player")')) {
    await tab.until('!!document.querySelector(".dashboard-player .profile-training-cta")',
      'created fighter dashboard CTA ready');
  }
}
async function open(tab) {
  await tab.cdp('Page.bringToFront');
  await tab.js(query('button[aria-label="Внешний вид"]') + '.focus();true');
  await tab.click('button[aria-label="Внешний вид"]');
  await tab.until('document.querySelector("dialog.appearance-dialog")?.open===true', 'native appearance dialog opened');
  await tab.until('document.querySelector("dialog.appearance-dialog")?.dataset.appearanceLoad==="ready"', 'appearance editor loaded');
}
async function close(tab) {
  await tab.click('button[aria-label="Закрыть внешний вид"]');
  await tab.until('document.querySelector("dialog.appearance-dialog")?.open===false', 'appearance dialog closed');
}
async function stored(tab) { return tab.js('localStorage.getItem(' + JSON.stringify(key) + ')'); }
async function gameBytes(tab) {
  return tab.js('JSON.stringify(Object.entries(localStorage).filter(([key])=>key.startsWith(' + JSON.stringify(gameKey) + ')).sort(([a],[b])=>a.localeCompare(b)))');
}
async function settings(tab, palette, material = 'glass', contrast = 'standard') {
  await tab.until('document.documentElement.dataset.bfPalette===' + JSON.stringify(palette) +
    '&&document.documentElement.dataset.bfMaterial===' + JSON.stringify(material) +
    '&&document.documentElement.dataset.bfContrast===' + JSON.stringify(contrast), 'theme ' + [palette, material, contrast].join('/'));
}
async function savedSettings(tab, palette, material = 'glass', highContrast = false) {
  await settings(tab, palette, material, highContrast ? 'high' : 'standard');
  await tab.until('(()=>{try{const s=JSON.parse(localStorage.getItem(' + JSON.stringify(key) + '));return s?.version===1&&s.palette===' + JSON.stringify(palette) + '&&s.material===' + JSON.stringify(material) + '&&s.highContrast===' + highContrast + '}catch{return false}})()', 'appearance acknowledged in localStorage');
}
async function layout(tab, label, dialog = false) {
  if (!dialog) await tab.until('!!document.querySelector(".dashboard-player .profile-training-cta")', 'above-fold fighter profile and start button ready', 25000);
  const result = await tab.js('(()=>{const d=document.querySelector("dialog.appearance-dialog"),r=d.getBoundingClientRect(),trigger=' + query('button[aria-label="Внешний вид"]') + '.getBoundingClientRect(),cta=document.querySelector(".dashboard-player .profile-training-cta")?.getBoundingClientRect(),nav=document.querySelector(".mobile-nav")?.getBoundingClientRect(),hint=document.querySelector(".dashboard-player-icon")?.getBoundingClientRect(),power=document.querySelector(".dashboard-player-stats")?.getBoundingClientRect();return {label:' + JSON.stringify(label) + ',width:innerWidth,height:innerHeight,scrollWidth:document.documentElement.scrollWidth,trigger:{width:trigger.width,height:trigger.height,left:trigger.left,right:trigger.right},dialog:{left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:d.clientWidth,scrollWidth:d.scrollWidth,height:d.clientHeight,scrollHeight:d.scrollHeight},hint:hint?{left:hint.left,right:hint.right,top:hint.top,bottom:hint.bottom}:null,power:power?{left:power.left,right:power.right,top:power.top,bottom:power.bottom}:null,cta:!!cta&&!!nav&&cta.top>=0&&cta.bottom<=nav.top}})()');
  observations.layouts.push(result);
  console.log('MOBILE_LAYOUT', JSON.stringify(result));
  if (dialog && result.dialog.scrollWidth > result.dialog.width) {
    const children = await tab.js('(()=>{const d=document.querySelector("dialog.appearance-dialog"),r=d.getBoundingClientRect(),s=getComputedStyle(d),edge=r.right-parseFloat(s.paddingRight)-parseFloat(s.borderRightWidth);return [...d.querySelectorAll("*")].map(e=>{const b=e.getBoundingClientRect();return {tag:e.tagName,class:e.className,text:e.textContent?.trim().slice(0,55),client:e.clientWidth,scroll:e.scrollWidth,left:b.left,right:b.right,contentRight:edge}}).filter(e=>(e.client>0&&e.scroll>e.client)||e.right>edge+.5)})()');
    console.log('DIALOG_OVERFLOW_CHILDREN', JSON.stringify(children));
  }
  check(result.scrollWidth <= result.width, label + ' has no horizontal page overflow');
  check(result.trigger.width >= 44 && result.trigger.height >= 44 && result.trigger.left >= 0 && result.trigger.right <= result.width, label + ' appearance control is a visible 44px touch target');
  if (dialog) {
    check(result.dialog.left >= 0 && result.dialog.right <= result.width && result.dialog.top >= 0 && result.dialog.bottom <= result.height, label + ' dialog stays within mobile viewport');
    check(result.dialog.scrollWidth <= result.dialog.width, label + ' dialog content has no horizontal overflow');
  } else {
    check(result.cta, label + ' training CTA remains above bottom navigation');
    const h = result.hint, p = result.power;
    check(h && p && (h.right <= p.left || p.right <= h.left || h.bottom <= p.top || p.bottom <= h.top), label + ' fighter avatar and primary actions do not overlap');
  }
}
// BF-403/BF-406: actual legacy muscle levels must remain legible for every
// custom accent. This mode is synthetic-only; it never buys an upgrade.
async function muscleProgressContrast(tab, initialGame) {
  const expected = { arms: 1, core: 3, legs: 5, back: 0 };
  await tab.click('.mobile-nav button:nth-child(3)');
  await tab.until('document.querySelector(".app-shell")?.dataset.screen==="forge" && document.querySelectorAll("#forge .muscle-card").length===4', 'four actual muscle cards ready');
  for (const [color, high] of [['#000000',false],['#000000',true],['#1842a5',false],['#ffffff',false]]) {
    await open(tab);
    await tab.input('input[aria-label="HEX акцента"]', color);
    await tab.click('[data-action="apply-custom"]');
    await tab.until('JSON.parse(localStorage.getItem(' + JSON.stringify(key) + '))?.customAccent===' + JSON.stringify(color), 'exact custom accent persisted');
    if (await tab.js('document.querySelector(\'input[name="highContrast"]\').checked') !== high) {
      await tab.click('input[name="highContrast"]');
    }
    await savedSettings(tab,'custom','glass',high);
    await close(tab);
    for (const width of [320,390,428]) {
      await tab.viewport(width);
      const measured=await tab.js(`(() => {
        const cards=[...document.querySelectorAll('#forge .muscle-card')];
        return {width:innerWidth,scroll:document.documentElement.scrollWidth,
          cards:cards.map(card=>{
            const button=card.querySelector('[data-muscle-upgrade]'),pips=card.querySelector('.muscle-pips');
            const filled=pips.querySelector('i.filled'),empty=pips.querySelector('i:not(.filled)');
            const label=card.querySelector('.muscle-level-value'),style=label&&getComputedStyle(label);
            const p=pips.getBoundingClientRect(),l=label?.getBoundingClientRect(),c=card.getBoundingClientRect();
            return {id:button.dataset.muscleUpgrade,count:pips.querySelectorAll('i.filled').length,total:pips.querySelectorAll('i').length,
              filled:filled&&getComputedStyle(filled).backgroundColor,empty:empty&&getComputedStyle(empty).backgroundColor,
              role:pips.getAttribute('role'),value:pips.getAttribute('aria-valuenow'),min:pips.getAttribute('aria-valuemin'),max:pips.getAttribute('aria-valuemax'),
              label:label?.textContent??null,ink:style?.color??null,panel:getComputedStyle(card).backgroundColor,
              visible:!!l&&l.width>0&&l.height>0&&p.width>0&&p.right<=l.left+1&&l.right<=c.right+1&&label.scrollWidth<=label.clientWidth+1};
          })};
      })()`);
      check(measured.cards.length===4,'exactly four muscle indicators');
      const empty=measured.cards.find(c=>c.id==='back')?.empty;
      check(typeof empty==='string'&&empty.startsWith('rgb('),'opaque empty muscle reference');
      for (const c of measured.cards) {
        const level=expected[c.id];
        check(Number.isInteger(level)&&c.count===level&&c.total===5,'actual filled segments match '+c.id+' level '+level);
        if(c.filled) {
          const ratio=measuredContrast(c.filled,empty);
          console.log('BF403_MUSCLE_CONTRAST',JSON.stringify({color,high,width,id:c.id,filled:c.filled,empty,ratio}));
          check(ratio>=3,'filled/empty contrast >=3 for '+color+' '+c.id+' at '+width+' ('+ratio.toFixed(2)+')');
        }
        check(c.role==='progressbar'&&c.value===String(level)&&c.min==='0'&&c.max==='5','programmatic muscle range '+c.id);
        check(c.label===level+' / 5'&&c.visible,'visible numeric level without overlap '+c.id+' at '+width);
        check(c.ink?.startsWith('rgb(')&&c.panel.startsWith('rgb(')&&measuredContrast(c.ink,c.panel)>=4.5,'visible numeric label contrast >=4.5 '+c.id);
      }
      check(measured.scroll<=measured.width+1,'no page overflow at '+width);
      check(await gameBytes(tab)===initialGame,'appearance changes retain exact game bytes');
    }
  }
  await tab.cdp('DOM.enable');
  const {root}=await tab.cdp('DOM.getDocument');
  for (const [id,level] of Object.entries(expected)) {
    const {nodeId}=await tab.cdp('DOM.querySelector',{nodeId:root.nodeId,selector:'#forge .muscle-card:has([data-muscle-upgrade="'+id+'"]) .muscle-pips'});
    const {nodes}=await tab.cdp('Accessibility.getPartialAXTree',{nodeId,fetchRelatives:false});
    const node=nodes[0];
    check(node?.ignored===false&&node.role?.value==='progressbar'&&node.value?.value===level&&!!node.name?.value,'browser accessibility tree exposes muscle level '+id);
  }
  check(tab.errors.length===0,'no uncaught browser errors');
}

function measuredContrast(first, second) {
  const luminance = (css) => {
    const channels = css.match(/[0-9.]+/g).slice(0, 3).map(Number).map((v) => {
      const s = v / 255;
      return s <= .04045 ? s / 12.92 : ((s + .055) / 1.055) ** 2.4;
    });
    return channels[0] * .2126 + channels[1] * .7152 + channels[2] * .0722;
  };
  const a = luminance(first), b = luminance(second);
  return (Math.max(a, b) + .05) / (Math.min(a, b) + .05);
}
async function hoverContrast(tab) {
  await close(tab);
  await tab.click('.mobile-nav button:nth-child(2)');
  await tab.until('document.querySelector(".app-shell")?.dataset.screen==="challenge" && document.querySelector("#challenge .primary-button")?.getClientRects().length>0', 'camera start action visible');
  await tab.cdp('DOM.enable'); await tab.cdp('CSS.enable');
  const document = await tab.cdp('DOM.getDocument');
  const node = await tab.cdp('DOM.querySelector', { nodeId: document.root.nodeId, selector: '#challenge .primary-button' });
  await tab.cdp('CSS.forcePseudoState', { nodeId: node.nodeId, forcedPseudoClasses: ['hover'] });
  try {
    const hover = await tab.js('(()=>{const s=getComputedStyle(document.querySelector("#challenge .primary-button"));return {foreground:s.color,background:s.backgroundColor,filter:s.filter}})()');
    observations.hover = { ...hover, ratio: measuredContrast(hover.foreground, hover.background) };
    console.log('CUSTOM_BOUNDARY_HOVER', JSON.stringify(observations.hover));
    check(hover.filter === 'none', 'custom #747474 CTA hover does not apply a brightness filter');
    check(observations.hover.ratio >= 4.5, 'actual custom #747474 hovered CTA text contrast remains >=4.5');
  } finally { await tab.cdp('CSS.forcePseudoState', { nodeId: node.nodeId, forcedPseudoClasses: [] }); }
  await tab.click('.mobile-nav button:nth-child(1)');
  await tab.until('document.querySelector(".app-shell")?.dataset.screen==="dashboard"', 'return to Forge');
  await open(tab);
}
async function reducedTransparency(tab) {
  await tab.cdp('Emulation.setEmulatedMedia', { features: [
    { name: 'prefers-reduced-motion', value: 'reduce' }, { name: 'prefers-reduced-transparency', value: 'reduce' },
  ] });
  const matches = await tab.js('matchMedia("(prefers-reduced-transparency: reduce)").matches');
  if (matches) {
    const materials = await tab.js('[document.querySelector(".topbar"),document.querySelector(".mobile-nav"),document.querySelector("dialog.appearance-dialog")].map(e=>{const s=getComputedStyle(e);return {filter:s.backdropFilter,background:s.backgroundColor}})');
    observations.reducedTransparency = { status: 'OBSERVED', matches, materials };
    console.log('SYSTEM_REDUCED_TRANSPARENCY', JSON.stringify(observations.reducedTransparency));
    check(materials.every((s) => s.filter === 'none'), 'emulated system reduced transparency removes every glass filter');
    check(materials.every((s) => {
      const channels = s.background.match(/[0-9.]+/g).map(Number);
      return channels.length === 3 || channels[3] === 1;
    }), 'emulated system reduced transparency makes navigation and dialog opaque');
    observations.reducedTransparency.status = 'PASS';
  } else {
    observations.reducedTransparency = { status: 'NOT_VERIFIED', matches, reason: 'Current Chrome did not expose the emulated media query.' };
    console.log('NOT_VERIFIED system reduced transparency: current Chrome media-query emulation did not match');
  }
  await tab.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
}
async function colors(tab, label) {
  const result = await tab.js('(()=>{const probe=document.createElement("span");probe.style.position="absolute";probe.style.visibility="hidden";probe.style.setProperty("transition","none","important");document.body.append(probe);const read=(name)=>{probe.style.color="var("+name+")";return getComputedStyle(probe).color};const values=Object.fromEntries(["--bf-accent","--bf-accent-ink","--bf-accent-copy","--bf-copy","--bf-muted","--bf-surface-solid"].map(name=>[name,read(name)]));probe.remove();const glass=getComputedStyle(document.querySelector(".topbar")).backgroundColor.match(/[0-9.]+/g).map(Number),alpha=glass[3]??1;values.glassOnWhite="rgb("+glass.slice(0,3).map(v=>Math.round(v*alpha+255*(1-alpha))).join(",")+")";const luminance=(rgb)=>{const channels=rgb.match(/[0-9.]+/g).slice(0,3).map(Number).map(v=>{const s=v/255;return s<=.04045?s/12.92:((s+.055)/1.055)**2.4});return channels[0]*.2126+channels[1]*.7152+channels[2]*.0722};const ratio=(a,b)=>{a=luminance(values[a]);b=luminance(values[b]);return (Math.max(a,b)+.05)/(Math.min(a,b)+.05)};return {label:' + JSON.stringify(label) + ',values,ratios:{button:ratio("--bf-accent-ink","--bf-accent"),accentCopy:ratio("--bf-accent-copy","--bf-surface-solid"),copy:ratio("--bf-copy","--bf-surface-solid"),muted:ratio("--bf-muted","--bf-surface-solid"),glassCopy:ratio("--bf-copy","glassOnWhite"),glassMuted:ratio("--bf-muted","glassOnWhite")}}})()');
  observations.colors.push(result);
  console.log('OPAQUE_TOKEN_CONTRAST', JSON.stringify(result));
  for (const [pair, ratio] of Object.entries(result.ratios)) check(ratio >= 4.5, label + ' opaque/composited token contrast ' + pair + ' >=4.5 (' + ratio.toFixed(2) + ')');
}
async function mobileGraphics(tab, initialGame) {
  await tab.cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 3, mobile: true });
  // A real phone starts with this DPR. Changing only emulation DPR after load
  // does not necessarily emit resize or request a new on-demand render.
  await app(tab, true);
  const stage = "document.querySelector('.character-card .avatar-stage')";
  const canvas = "document.querySelector('.character-card .avatar-3d-shell canvas')";
  await tab.js(stage + '.scrollIntoView({block:"center",behavior:"instant"});true');
  await tab.until(canvas + '?.dataset.renderScale==="1.5"', 'balanced high-DPI drawing buffer');

  // Force odd logical dimensions at DPR 1.5: Three floors the physical
  // dimensions. Count real canvas attribute writes during five redraws.
  const odd = await tab.js(`(() => {
    const c=${canvas};const prior=c.style.cssText;
    c.style.setProperty('width','301px','important');
    c.style.setProperty('height','303px','important');
    window.__bfOddProbe={canvas:c,prior};
    return true;
  })()`);
  check(odd, 'odd-size canvas fixture installed');
  try {
    await tab.until(canvas+'?.width===451&&'+canvas+'?.height===454', 'odd dimensions use floored physical pixels');
    const sample=await tab.js(`(() => {
      const c=${canvas};
      if(c!==window.__bfOddProbe.canvas)throw Error('canvas replaced');
      const writes={width:0,height:0};
      const dimensions=['width','height'];
      const descriptors=dimensions.map(key=>Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype,key));
      const yaw=()=>Number(c.dataset.avatarYaw);
      let changed=0;
      try{
        dimensions.forEach((key,i)=>Object.defineProperty(c,key,{configurable:true,get(){return descriptors[i].get.call(this)},set(value){writes[key]++;descriptors[i].set.call(this,value)}}));
        const first=yaw()>0?'ArrowLeft':'ArrowRight',second=first==='ArrowLeft'?'ArrowRight':'ArrowLeft';
        for(let i=0;i<5;i++){
          const before=yaw();
          c.dispatchEvent(new KeyboardEvent('keydown',{key:i%2?second:first,bubbles:true,cancelable:true}));
          if(yaw()!==before)changed++;
        }
        // Restore the original yaw while instrumentation is still active.
        const before=yaw();
        c.dispatchEvent(new KeyboardEvent('keydown',{key:second,bubbles:true,cancelable:true}));
        if(yaw()!==before)changed++;
        const gl=c.getContext('webgl2');
        return {writes,changed,width:c.width,height:c.height,gpuWidth:gl.drawingBufferWidth,gpuHeight:gl.drawingBufferHeight};
      }finally{dimensions.forEach(key=>delete c[key]);}
    })()`);
    console.log('GRAPHICS_ODD_REDRAW',JSON.stringify(sample));
    check(sample.changed===6 && sample.width===451 && sample.height===454 &&
      sample.gpuWidth===451 && sample.gpuHeight===454, 'six actual avatar rotations at an unchanged odd-size drawing buffer');
    check(sample.writes.width===0 && sample.writes.height===0, 'unchanged odd-size redraws never rewrite canvas dimensions');
    // Simulate an actual logical resize, not a graphics-mode switch.
    await tab.js(canvas+".style.setProperty('width','303px','important');true");
    await tab.until(canvas+'?.width===454&&'+canvas+'?.height===454','actual odd-size resize updates the drawing buffer');
    observations.oddBuffer=sample;
  } finally {
    await tab.js("(()=>{const probe=window.__bfOddProbe;if(probe){probe.canvas.style.cssText=probe.prior;delete window.__bfOddProbe}return true})()");
  }
  await tab.until(`(()=>{const c=${canvas},r=c?.getBoundingClientRect();return !!r&&c.width===Math.floor(Math.round(r.width)*1.5)&&c.height===Math.floor(Math.round(r.height)*1.5)})()`, 'original layout restored after odd-size fixture');

  const before = await tab.js(`(()=>{const c=${canvas};window.__graphicsCanvas=c;return {width:c.width,height:c.height}})()`);
  // A same-origin document can deliver a real storage event without scrolling
  // the visible stage away. The actual settings controls are exercised below.
  const previous = await stored(tab);
  const defaults = { version: 1, palette: 'mint', customAccent: '#65ead0', material: 'glass', highContrast: false };
  const economy = JSON.stringify({ ...JSON.parse(previous ?? JSON.stringify(defaults)), graphics: 'economy' });
  const writeFromFrame = (raw) => tab.js(`(() => {
    const frame = document.createElement('iframe');
    frame.hidden = true;
    document.body.append(frame);
    try {
      const storage = frame.contentWindow.localStorage;
      if (${JSON.stringify(raw)} === null) storage.removeItem(${JSON.stringify(key)});
      else storage.setItem(${JSON.stringify(key)}, ${JSON.stringify(raw)});
      return true;
    } finally { frame.remove(); }
  })()`);
  // BF-306: a DPR cap alone does not bound the real framebuffer. Exercise a
  // deliberately oversized visible canvas, not a second renderer or fake GL.
  const largeFixture = await tab.js(`(() => {
    const c=${canvas};
    window.__bfBufferProbe={canvas:c,prior:c.style.cssText};
    for(const [key,value] of Object.entries({width:'960px',height:'960px','max-width':'none','max-height':'none','min-width':'0','min-height':'0',flex:'none'}))
      c.style.setProperty(key,value,'important');
    return true;
  })()`);
  check(largeFixture, 'oversized canvas fixture installed');
  const settledLarge = `(() => {
    const c=${canvas},r=c?.getBoundingClientRect(),scale=Number(c?.dataset.renderScale);
    return !!r&&Math.round(r.width)===960&&Math.round(r.height)===960&&scale>0&&
      c.width===Math.floor(960*scale)&&c.height===Math.floor(960*scale)&&c.width!==beforeWidth;
  })()`;
  const measureLarge = () => tab.js(`(() => {
    const c=${canvas},r=c.getBoundingClientRect(),gl=c.getContext('webgl2');
    return {same:c===window.__bfBufferProbe.canvas,cssWidth:Math.round(r.width),cssHeight:Math.round(r.height),
      scale:Number(c.dataset.renderScale),width:c.width,height:c.height,gpuWidth:gl.drawingBufferWidth,
      gpuHeight:gl.drawingBufferHeight,lost:gl.isContextLost()};
  })()`);
  function verifyBudget(sample, max, label) {
    console.log('BF306_BUFFER_BUDGET',JSON.stringify({mode:label,...sample,pixels:sample.width*sample.height,limit:max}));
    check(sample.same&&!sample.lost&&sample.cssWidth===960&&sample.cssHeight===960&&
      sample.width===sample.gpuWidth&&sample.height===sample.gpuHeight&&sample.width>0&&sample.height>0,
      label+' uses the original real GL buffer and logical layout');
    check(sample.width*sample.height<=max&&Math.max(sample.width,sample.height)<=2048,
      label+' absolute framebuffer budget');
  }
  let largeBalanced, largeEconomy, modeChanged=false;
  try {
    await tab.until(settledLarge.replace('beforeWidth',String(before.width)), 'oversized balanced drawing buffer settled');
    largeBalanced=await measureLarge();
    verifyBudget(largeBalanced,1048576,'balanced');
    modeChanged=true;
    await writeFromFrame(economy);
    await tab.until(`document.documentElement.dataset.bfGraphics==='economy'&&(${settledLarge.replace('beforeWidth',String(largeBalanced.width))})`,
      'oversized economy drawing buffer settled');
    largeEconomy=await measureLarge();
    verifyBudget(largeEconomy,524288,'economy');
    check(largeEconomy.width*largeEconomy.height<largeBalanced.width*largeBalanced.height*.51,'economy reduces oversized buffer area by approximately half');
    check(await gameBytes(tab)===initialGame,'oversized graphics changes preserve exact game bytes');
    observations.bufferBudget={balanced:largeBalanced,economy:largeEconomy,physicalDevice:'NOT VERIFIED'};
  } finally {
    await tab.js("(()=>{const probe=window.__bfBufferProbe;if(probe){probe.canvas.style.cssText=probe.prior;delete window.__bfBufferProbe}return true})()");
    if(modeChanged) await writeFromFrame(previous);
  }
  await tab.until(`(()=>{const c=${canvas},r=c?.getBoundingClientRect();return !!r&&c.width===beforeWidth&&c.height===beforeHeight&&
    c.dataset.renderScale==='1.5'&&Math.round(r.width)!==960})()`.replace('beforeWidth',String(before.width)).replace('beforeHeight',String(before.height)),
    'ordinary mobile buffer restored after oversized fixture');
  await writeFromFrame(economy);
  await tab.until(canvas + '?.dataset.renderScale==="1"', 'economy changes the live drawing buffer');
  const after = await tab.js(`(()=>{const c=${canvas},r=c.getBoundingClientRect(),gl=c.getContext('webgl2');return {same:c===window.__graphicsCanvas,width:c.width,height:c.height,cssWidth:r.width,cssHeight:r.height,gpuWidth:gl.drawingBufferWidth,gpuHeight:gl.drawingBufferHeight}})()`);
  console.log('GRAPHICS_BUFFERS', JSON.stringify({before,after}));
  check(after.same && after.width === after.gpuWidth && after.height === after.gpuHeight,
    'budget updates the same real WebGL canvas without replacing the model');
  check(Math.abs(after.width - Math.round(after.cssWidth)) <= 1 && Math.abs(after.height - Math.round(after.cssHeight)) <= 1,
    'economy uses one framebuffer pixel per CSS pixel on a high-DPI screen');
  check(after.width * after.height < before.width * before.height * .46, 'economy reduces drawing-buffer area by more than half');
  observations.mobileGraphics = { emulatedDpr: 3, before, after, physicalDevice: 'NOT VERIFIED' };
  await writeFromFrame(previous);
  await tab.until(canvas + '?.dataset.renderScale==="1.5"', 'balanced drawing buffer restored before settings interaction');
  await open(tab); await tab.click('input[name="graphics"][value="economy"]');
  await tab.until('document.documentElement.dataset.bfGraphics==="economy"', 'economy selected');
  check(JSON.parse(await stored(tab)).graphics === 'economy', 'economy preference is independently read back');
  check(await tab.js('getComputedStyle(document.querySelector(".appearance-dialog")).backdropFilter==="none"'), 'economy actually disables the glass blur');
  await close(tab);
  check(await gameBytes(tab) === initialGame, 'graphics switch preserves primary, backup and result bytes');
  await app(tab, true);
  check(await tab.js('document.documentElement.dataset.bfGraphics==="economy"'), 'economy survives an actual reload');
  const other = await newTab(); await app(other); await open(other);
  await other.click('input[name="graphics"][value="balanced"]');
  await tab.until('document.documentElement.dataset.bfGraphics==="balanced"', 'real storage event updates graphics in another tab');
  check(await gameBytes(other) === initialGame, 'second-tab graphics switch preserves game bytes');
  await close(other);
  await other.close();
  await tab.cdp('Page.bringToFront');
  await tab.js(stage + '.scrollIntoView({block:"center",behavior:"instant"});true');
  await tab.until(canvas + '?.dataset.renderScale==="1.5"', 'balanced drawing buffer restored');
  await tab.viewport(390);
}

async function palette(tab, value) {
  await tab.click('.appearance-palette button[data-palette="' + value + '"]');
  await savedSettings(tab, value);
  check(await tab.js(query('.appearance-palette [data-palette="' + value + '"]') + '.getAttribute("aria-pressed")==="true"'), value + ' selected state exposed to assistive technology');
  await colors(tab, value);
}

// This function is serialized into the browser; all measurements come from
// the actual styled application elements, not from the theme implementation.
function integrationStyleSnapshot(specs) {
  const probe = document.createElement('span');
  probe.style.setProperty('transition', 'none', 'important');
  probe.style.visibility = 'hidden';
  document.body.append(probe);
  const token = (name) => {
    probe.style.color = 'var(' + name + ')';
    return getComputedStyle(probe).color;
  };
  const effectiveBackground = (element) => {
    for (let node = element; node; node = node.parentElement) {
      const value = getComputedStyle(node).backgroundColor;
      const channels = value.match(/[0-9.]+/g)?.map(Number) ?? [];
      if (channels.length === 3 || channels[3] === 1) return value;
      // A content panel should be opaque; partial alpha remains explicit and
      // fails the solid-surface contract rather than being guessed here.
      if (channels[3] > 0) return value;
    }
    return 'transparent';
  };
  const records = specs.map(({ selector, property, expected, pseudo }) => {
    const element = document.querySelector(selector);
    if (!element) return { selector, property, missing: true };
    const style = getComputedStyle(element, pseudo);
    return { selector, property, pseudo: pseudo ?? null,
      actual: property === 'effectiveBackground' ? effectiveBackground(element) : style[property],
      expected: token(expected), opacity: style.opacity, filter: style.backdropFilter,
      background: property === 'color' ? effectiveBackground(element) : style.backgroundColor,
      visible: !!element.getClientRects().length,
    };
  });
  probe.remove();
  return records;
}
async function integrationRecords(tab, specs) {
  await tab.until('(' + JSON.stringify(specs.map(spec => spec.selector)) + ').every(selector=>document.querySelector(selector)?.getClientRects().length>0)',
    'theme targets are committed and visible before measurement');
  return tab.js('(' + integrationStyleSnapshot.toString() + ')(' + JSON.stringify(specs) + ')');
}
async function integrationBounds(tab, selectors, label) {
  await tab.until('(' + JSON.stringify(selectors) + ').every(selector=>document.querySelector(selector)?.getClientRects().length>0)',
    label + ' requested panels committed and visible');
  const bounds = await tab.js('(()=>{const selectors=' + JSON.stringify(selectors) + ';return {width:innerWidth,scroll:document.documentElement.scrollWidth,panels:selectors.map(selector=>{const e=document.querySelector(selector),r=e?.getBoundingClientRect();return {selector,present:!!e,client:e?.clientWidth,scroll:e?.scrollWidth,left:r?.left,right:r?.right,visible:!!e?.getClientRects().length}})}})()');
  observations.integrationBounds ??= [];
  observations.integrationBounds.push({ label, ...bounds });
  console.log('INTEGRATION_BOUNDS', JSON.stringify({ label, ...bounds }));
  check(bounds.scroll <= bounds.width, label + ' page has no horizontal overflow');
  for (const panel of bounds.panels) {
    check(panel.present && panel.visible && panel.left >= 0 && panel.right <= bounds.width && panel.scroll <= panel.client, label + ' new panel content stays within its mobile bounds ' + panel.selector);
  }
}
async function openCameraPanels(tab) {
  // The home exercise picker shares these classes. Only operate the visible
  // Camera screen, otherwise a hidden catalog can produce a false QA result.
  for (const [trigger, panel] of [['#challenge .bf-catalog-trigger', '#challenge .bf-catalog-grid'], ['#challenge .bf-guide-trigger', '#challenge .bf-guide']]) {
    await tab.until('!!document.querySelector(' + JSON.stringify(trigger) + ')', 'camera panel toggle mounted');
    if (!await tab.js('!!document.querySelector(' + JSON.stringify(panel) + ')')) await tab.click(trigger);
    await tab.until('!!document.querySelector(' + JSON.stringify(panel) + ')', 'camera panel expanded');
  }
}
async function trainingScreen(tab) {
  await tab.click('.mobile-nav button:nth-child(2)');
  await tab.until('document.querySelector(".app-shell")?.dataset.screen==="challenge"&&document.querySelector("#step-log")?.getClientRects().length>0&&document.querySelector("#quests")?.getClientRects().length===0&&!document.querySelector("#daily-plan")',
    'Camera screen shows steps without Forge missions or retired daily-plan editor');
  if (!await tab.js('document.querySelector("#step-log details")?.open')) await tab.click('#step-log summary');
  await tab.until('document.querySelector("#bf-steps-today")?.getClientRects().length>0', 'manual step fallback visible after opening compact control');
}
async function preferenceDraftRaces(a, initialGame) {
  // The daily-plan editor was deliberately removed from the app, but its
  // localStorage key must remain untouched. Cross-tab manual steps still work.
  const b = await newTab();
  try {
    await app(b);
    await trainingScreen(a);
    await trainingScreen(b);
    check(await a.js('!document.querySelector("#daily-plan") && !!document.querySelector("#quests")'),
      'removed daily-plan editor stays absent while missions remain available');
    const legacyRaw = await a.js('localStorage.getItem("bodyforge:daily-plan:v1")');
    await a.input('#bf-steps-today', '7777');
    await b.input('#bf-steps-today', '8888');
    await b.click('#step-log .bf-step-input-row button');
    await a.until('document.querySelector("[data-manual-steps]")?.dataset.manualSteps==="8888"',
      'first tab receives newly saved manual steps from another tab');
    const steps = await a.js('(()=>{const e=document.querySelector("#bf-steps-today");return {saved:Number(document.querySelector("[data-manual-steps]")?.dataset.manualSteps),draft:e?.value,warning:[...document.querySelectorAll("#step-log [role=status]")].some(el=>/ввод/i.test(el.innerText)),durable:JSON.parse(localStorage.getItem("bodyforge:manual-steps:v1"))?.count}})()');
    check(await gameBytes(a) === initialGame, 'cross-tab manual steps never alter game save bytes');
    await app(a, true);
    await trainingScreen(a);
    steps.afterReload = await a.js('({saved:Number(document.querySelector("[data-manual-steps]")?.dataset.manualSteps),input:document.querySelector("#bf-steps-today")?.value})');
    observations.preferenceDrafts = { removedDailyPlan: true, steps };
    console.log('PREFERENCE_DRAFT_OBSERVATIONS', JSON.stringify(observations.preferenceDrafts));
    check(steps.saved === 8888 && steps.draft === '7777' && steps.durable === 8888,
      'remote manual-step save does not replace the unsaved local input');
    check(steps.warning, 'cross-tab manual-step update explains that input was preserved');
    check(steps.afterReload.saved === 8888 && steps.afterReload.input === '8888',
      'reload shows the durable manual steps rather than abandoned draft');
    check(await a.js('localStorage.getItem("bodyforge:daily-plan:v1")') === legacyRaw,
      'removed daily-plan preference bytes are not rewritten');
    check(await gameBytes(a) === initialGame,
      'cross-tab steps and reload preserve the entire game progress');
  } finally { await b.close(); }
}
async function integrationExperience(tab, initialGame) {
  const goalKey = 'bodyforge:daily-plan:v1', stepsKey = 'bodyforge:manual-steps:v1';
  const appearanceBefore = await stored(tab);
  const legacyRaw = JSON.stringify({ version: 99, opaque: 'qa-preserve-retired-editor' });
  // A legacy preference is retained after the UI editor is removed.
  await tab.js('localStorage.setItem(' + JSON.stringify(goalKey) + ',' + JSON.stringify(legacyRaw) + ');true');
  await trainingScreen(tab);
  check(await tab.js('!document.querySelector("#daily-plan") && !!document.querySelector("#quests")'),
    'Camera keeps the shared mission DOM hidden and omits the retired personal-plan editor');
  await tab.input('#bf-steps-today', '4321');
  await tab.click('#step-log .bf-step-input-row button');
  await tab.until('document.querySelector("[data-manual-steps]")?.dataset.manualSteps==="4321"',
    'manual steps acknowledged in the actual Camera panel');
  check(await tab.js('(()=>{const s=JSON.parse(localStorage.getItem(' + JSON.stringify(stepsKey) + '));return s?.count===4321&&s.source==="manual"})()'),
    'manual steps persist with explicit manual provenance');
  check(await gameBytes(tab) === initialGame,
    'manual steps award no XP or coins and preserve the game');
  check(await stored(tab) === appearanceBefore,
    'manual steps do not silently rewrite appearance preferences');
  await app(tab, true);
  await trainingScreen(tab);
  check(await tab.js('document.querySelector("[data-manual-steps]")?.dataset.manualSteps==="4321"'),
    'manual steps survive a full application reload');
  check(await tab.js('localStorage.getItem(' + JSON.stringify(goalKey) + ')') === legacyRaw,
    'removed editor does not erase the legacy daily-plan storage key');
  check(await gameBytes(tab) === initialGame,
    'reload of manual steps preserves game primary and backup bytes');

  const stepSpecs = [
    ['#step-log', 'effectiveBackground', '--bf-surface-solid'],
    ['#step-log .bf-steps-metric:nth-child(2) strong', 'color', '--bf-copy'],
    ['#step-log .bf-panel-description', 'color', '--bf-muted'],
    ['#step-log .bf-steps-metric:first-child strong', 'color', '--bf-accent-copy'],
    ['#step-log .bf-step-summary strong', 'color', '--bf-accent-copy'],
    ['#step-log .bf-step-input-row button', 'backgroundColor', '--bf-accent'],
    ['#step-log .bf-step-input-row button', 'color', '--bf-accent-ink'],
  ].map(([selector, property, expected]) => ({ selector, property, expected }));
  const cameraSpecs = [
    ['.bf-catalog', 'effectiveBackground', '--bf-surface-solid'],
    ['.bf-guide', 'effectiveBackground', '--bf-surface-solid'],
    ['.bf-catalog-trigger strong', 'color', '--bf-copy'],
    ['.bf-catalog-trigger small', 'color', '--bf-muted'],
    ['.bf-catalog-trigger-icon', 'color', '--bf-accent-copy'],
    ['.bf-catalog-expand', 'color', '--bf-accent-copy'],
    ['.bf-catalog-item.selected', 'borderTopColor', '--bf-accent-copy'],
    ['.bf-catalog-item.selected', 'color', '--bf-accent-copy'],
    ['.bf-guide-phone', 'color', '--bf-accent-copy'],
    ['.bf-guide-pose strong', 'color', '--bf-copy'],
    ['.bf-guide-steps li', 'color', '--bf-copy'],
    ['.bf-guide-privacy', 'color', '--bf-muted'],
  ].map(([selector, property, expected]) => ({ selector, property, expected }));
  cameraSpecs.push({ selector: '.bf-guide-steps li', pseudo: '::before',
    property: 'backgroundColor', expected: '--bf-accent' });
  cameraSpecs.push({ selector: '.bf-guide-steps li', pseudo: '::before',
    property: 'color', expected: '--bf-accent-ink' });
  const cameraTargets = cameraSpecs.map(spec => ({ ...spec, selector: '#challenge ' + spec.selector }));
  observations.integration = [];
  for (const variant of ['mint', 'violet', 'custom-dark', 'high-contrast']) {
    await open(tab);
    if (variant === 'custom-dark') {
      await tab.input('input[aria-label="HEX акцента"]', '#1842a5');
      await tab.click('[data-action="apply-custom"]'); await savedSettings(tab, 'custom');
    } else if (variant === 'high-contrast') {
      await tab.click('input[name="highContrast"]'); await savedSettings(tab, 'custom', 'glass', true);
    } else {
      await tab.click('.appearance-palette [data-palette="' + variant + '"]');
      await savedSettings(tab, variant);
    }
    await close(tab);
    await trainingScreen(tab);
    check(await tab.js('!document.querySelector("#daily-plan") && !!document.querySelector("#quests")'),
      variant + ' omits the removed editor and keeps the mission panel');
    const steps = await integrationRecords(tab, stepSpecs);
    await openCameraPanels(tab);
    // A palette event can update the root token before Chrome recomputes ::before.
    // Wait at most 2 seconds for the *actual* pseudo-element color to match.
    // If it never matches, the E2E still fails; no assertion is skipped.
    await tab.until('(()=>{const e=document.querySelector("#challenge .bf-guide-steps li");if(!e)return false;const probe=document.createElement("span");probe.style.color="var(--bf-accent)";document.body.append(probe);const expected=getComputedStyle(probe).color;probe.remove();return getComputedStyle(e,"::before").backgroundColor===expected})()',
      variant + ' camera guide pseudo-element color settled', 2000);
    const camera = await integrationRecords(tab, cameraTargets);
    const records = [...steps, ...camera];
    observations.integration.push({ variant, records });
    console.log('INTEGRATION_THEME', JSON.stringify({ variant, records }));
    for (const record of records) {
      check(!record.missing && record.visible,
        variant + ' actual control is visible ' + record.selector);
      check(record.actual === record.expected,
        variant + ' actual style follows theme token ' + record.selector + (record.pseudo ?? '') + ' ' + record.property);
      if (record.property === 'color' && !record.pseudo) {
        check(measuredContrast(record.actual, record.background) >= 4.5,
          variant + ' actual foreground text contrast >=4.5 ' + record.selector);
      }
      if (variant === 'high-contrast' && record.property === 'effectiveBackground') {
        check(record.opacity === '1' && record.filter === 'none' && !record.actual.startsWith('rgba'),
          'high-contrast panels have opaque backgrounds and no glass blur ' + record.selector);
      }
    }
    check(await gameBytes(tab) === initialGame,
      variant + ' theme changes preserve exact primary and backup game bytes');
    check(await tab.js('localStorage.getItem(' + JSON.stringify(goalKey) + ')') === legacyRaw,
      variant + ' theme changes preserve retired-editor storage bytes');
    check(await tab.js('JSON.parse(localStorage.getItem(' + JSON.stringify(stepsKey) + '))?.count===4321'),
      variant + ' theme changes preserve verified manual steps');
    for (const width of [390, 360, 320]) {
      await tab.viewport(width, width === 390 ? 844 : 800);
      await trainingScreen(tab);
      const current = await tab.js(`(() => {
        const active = document.querySelector('.mobile-nav button.active');
        return {
          count: document.querySelectorAll('.mobile-nav button[aria-current="page"]').length,
          announced: active.getAttribute('aria-current') === 'page',
          ink: getComputedStyle(active.querySelector('span')).color,
          background: getComputedStyle(active).backgroundColor,
        };
      })()`);
      const contrast = measuredContrast(current.ink, current.background);
      check(current.announced && current.count === 1, variant + ' ' + width + ' one current page announced');
      check(contrast >= 4.5, variant + ' ' + width + ' active navigation text contrast >=4.5 (' + contrast.toFixed(2) + ')');
      await integrationBounds(tab, ['#step-log', '.bf-step-input-row'],
        variant + ' ' + width + ' Camera steps');
      if (width === 390) {
        await tab.js('document.querySelector("#step-log").scrollIntoView({block:"start",behavior:"instant"});true');
        await tab.screenshot('integration-' + variant + '-manual-steps');
      }
      await tab.click('.mobile-nav button:nth-child(1)');
      await tab.until('document.querySelector("#quests")?.getClientRects().length>0','Forge missions visible');
      await integrationBounds(tab, ['#quests'], variant + ' ' + width + ' Forge missions');
      if (width === 390) {
        await tab.js('document.querySelector("#quests").scrollIntoView({block:"start",behavior:"instant"});true');
        await tab.screenshot('integration-' + variant + '-missions');
      }
      await trainingScreen(tab);
      await openCameraPanels(tab);
      await integrationBounds(tab, [
        '#challenge .bf-catalog', '#challenge .bf-catalog-grid',
        '#challenge .bf-guide', '#challenge .bf-guide-visual'
      ], variant + ' ' + width + ' camera guide');
      if (width === 390) {
        await tab.js('document.querySelector("#challenge .bf-catalog").scrollIntoView({block:"start",behavior:"instant"});true');
        await tab.screenshot('integration-' + variant + '-catalog-guide');
      }
    }
    await tab.viewport(390);
  }
  await open(tab);
  await tab.click('[data-action="reset-appearance"]'); await savedSettings(tab, 'mint');
  await close(tab);
  await tab.click('.mobile-nav button:nth-child(1)');
  await tab.js('scrollTo({top:0,behavior:"instant"});true');
  check(await gameBytes(tab) === initialGame,
    'integrated theme, manual steps and missions never rewrite game progression');
}

try {
  identity = await waitForOwnedBrowser(profile, chrome);
  const a = await newTab();
  await app(a);
  await settings(a, 'mint');
  check(await stored(a) === null, 'first view does not write optional appearance preferences');
  const fixture = {
    profileId: 'qa-appearance-profile', xp: 500, coins: 245, workouts: [], creditedWorkoutIds: [],
    game: { created: true, nickname: 'QA ATLAS', build: 'solid',
      ...(process.argv.includes('--muscle-progress-only') ? { muscles: { arms: 1, core: 3, legs: 5, back: 0 } } : {}) },
  };
  await a.js(`(() => {
    localStorage.setItem(${JSON.stringify(gameKey)}, ${JSON.stringify(JSON.stringify(fixture))});
    localStorage.setItem(${JSON.stringify(gameKey + ':backup')}, ${JSON.stringify(JSON.stringify({ ...fixture, coins: 200 }))});
    return true;
  })()`);
  const initialGame = await gameBytes(a);
  await app(a, true);
  await a.until('document.querySelector(".dashboard-player")?.textContent.includes("QA ATLAS")', 'synthetic saved fighter displayed');
  // The larger neon dashboard intentionally places the 3D card below the
  // fold; make its viewport visible before requiring WebGL/GLB readiness.
  await a.js('document.querySelector(".character-card .avatar-stage")?.scrollIntoView({block:"center",behavior:"instant"});true');
  await a.until('document.querySelector(".character-card [data-avatar-source]")?.dataset.avatarSource==="cc0"', 'real human avatar loaded for screenshots', 25000);
  check(await gameBytes(a) === initialGame, 'loading preferences preserves exact primary and backup game bytes');
  if (process.argv.includes('--muscle-progress-only')) {
    await muscleProgressContrast(a, initialGame);
    console.log('BODYFORGE_MUSCLE_PROGRESS_CONTRAST_PASS assertions=' + assertions);
  } else if (process.argv.includes('--graphics-only')) {
    await mobileGraphics(a, initialGame);
    console.log('BODYFORGE_MOBILE_GRAPHICS_PASS assertions=' + assertions, JSON.stringify(observations.mobileGraphics));
  } else if (process.argv.includes('--preferences-only')) {
    await preferenceDraftRaces(a, initialGame);
    console.log('BODYFORGE_PREFERENCE_DRAFT_E2E_PASS assertions=' + assertions);
  } else {
  await mobileGraphics(a, initialGame);
  await integrationExperience(a, initialGame);
  await preferenceDraftRaces(a, initialGame);
  if (process.argv.includes('--inspect-320')) {
    await a.viewport(320, 800); await open(a); await layout(a, '320 isolated inspection', true);
    await close(a); await a.viewport(390);
  }
  await layout(a, '390 mint dashboard'); await colors(a, 'mint');
  await a.screenshot('appearance-390-mint-dashboard');
  await open(a);
  await layout(a, '390 mint dialog', true);
  check(await a.js('document.querySelector("dialog.appearance-dialog").contains(document.activeElement)'), 'native dialog moves keyboard focus inside');
  await a.screenshot('appearance-390-mint-dialog');
  const escaped = await a.js('document.querySelector("dialog.appearance-dialog").matches(":modal")');
  check(escaped, 'appearance uses native modal top layer');
  for (let i = 0; i < 18; i++) {
    await a.keyboard('Tab', 9);
    const focus = await a.js('({inside:document.querySelector("dialog.appearance-dialog").contains(document.activeElement),activeTag:document.activeElement.tagName,activeFocused:document.activeElement.matches(":focus"),documentFocused:document.hasFocus(),focusedSelector:document.querySelector(":focus")?.outerHTML.slice(0,160)??null})');
    observations.nativeFocus.push(focus);
    console.log('NATIVE_MODAL_FOCUS', i + 1, JSON.stringify(focus));
    // Headless native focus traversal can have no focused DOM node between
    // the last and first controls. activeElement then reports BODY, while
    // BODY does not match :focus. No background control may receive focus.
    check(focus.inside || (focus.activeTag === 'BODY' && !focus.activeFocused && focus.focusedSelector === null), 'Tab never focuses background controls behind native modal ' + (i + 1));
  }
  check(await a.js('(()=>{document.querySelector(".mobile-nav button").focus();const d=document.querySelector("dialog.appearance-dialog");return d.contains(document.activeElement)||(document.activeElement===document.body&&!document.body.matches(":focus"))})()'), 'native modality rejects programmatic focus on background navigation');
  await a.js('document.querySelector(".appearance-close").focus();true');
  await a.keyboard('Escape', 27);
  await a.until('!document.querySelector("dialog.appearance-dialog").open', 'Escape closes native modal');
  check(await a.js('document.activeElement===' + query('button[aria-label="Внешний вид"]')), 'Escape returns focus to appearance opener');
  await open(a);
  for (const value of ['copper', 'violet', 'lime']) {
    await palette(a, value);
    if (value !== 'lime') { await close(a); await a.screenshot('appearance-390-' + value + '-dashboard'); await open(a); }
  }
  const beforeInvalid = await stored(a);
  await a.input('input[aria-label="HEX акцента"]', '#zzzzzz');
  check(await a.js(query('input[aria-label="HEX акцента"]') + '.getAttribute("aria-invalid")==="true"&&document.querySelector("[data-action=apply-custom]").disabled'), 'invalid HEX draft is identified and cannot be applied');
  check(await stored(a) === beforeInvalid, 'invalid HEX draft never overwrites saved preferences');
  for (const value of ['#000000', '#ffffff', '#1842a5', '#747474']) {
    await a.input('input[aria-label="HEX акцента"]', value);
    await a.click('[data-action="apply-custom"]');
    await savedSettings(a, 'custom');
    check(JSON.parse(await stored(a)).customAccent === value, 'custom color ' + value + ' is saved exactly');
    await colors(a, 'custom ' + value);
  }
  await hoverContrast(a);
  await a.input('input[type="color"][aria-label="Свой акцент"]', '#ea65c9');
  await savedSettings(a, 'custom');
  await a.until('JSON.parse(localStorage.getItem(' + JSON.stringify(key) + ')).customAccent==="#ea65c9"', 'native color control persists its real value');
  await colors(a, 'native custom #ea65c9');
  await a.click('input[name="material"][value="solid"]');
  await savedSettings(a, 'custom', 'solid');
  check(await a.js('[document.querySelector(".topbar"),document.querySelector(".mobile-nav"),document.querySelector("dialog.appearance-dialog")].every(e=>{const s=getComputedStyle(e);return s.backdropFilter==="none"&&s.webkitBackdropFilter!=="blur(18px)"})'), 'solid material removes backdrop filtering from navigation and dialog');
  await a.click('input[name="material"][value="glass"]');
  await savedSettings(a, 'custom');
  await reducedTransparency(a);
  await a.click('input[name="highContrast"]');
  await savedSettings(a, 'custom', 'glass', true);
  check(await a.js('[document.querySelector(".topbar"),document.querySelector(".mobile-nav"),document.querySelector("dialog.appearance-dialog")].every(e=>getComputedStyle(e).backdropFilter==="none")'), 'high contrast removes glass backdrop filtering');
  await colors(a, 'custom high contrast');
  await a.click('input[name="highContrast"]');
  await savedSettings(a, 'custom');
  const beforeReload = await stored(a);
  await app(a, true);
  await settings(a, 'custom');
  check(await stored(a) === beforeReload, 'reload restores exact acknowledged appearance without rewriting it');
  check(await gameBytes(a) === initialGame, 'all single-tab appearance changes preserve exact primary and backup game bytes');

  const b = await newTab();
  await app(b);
  check(a.target.id !== b.target.id, 'cross-tab test uses separate actual application page targets');
  await settings(b, 'custom');
  await open(b); await palette(b, 'violet');
  await settings(a, 'violet');
  check(await gameBytes(b) === initialGame, 'second-tab appearance update preserves game storage bytes');
  await close(b);
  await open(a);
  check(await a.js('document.querySelector(".appearance-palette [data-palette=violet]").getAttribute("aria-pressed")==="true"'), 'storage event updates actual first-tab settings controls');

  const beforeBlocked = await stored(a);
  await a.js('(()=>{window.__appearanceNativeSet=Storage.prototype.setItem;Storage.prototype.setItem=function(k,v){if(k===' + JSON.stringify(key) + ')throw new DOMException("Appearance QA storage denied","QuotaExceededError");return window.__appearanceNativeSet.call(this,k,v)};return true})()');
  await a.click('.appearance-palette [data-palette="copper"]');
  await settings(a, 'copper');
  check(await stored(a) === beforeBlocked, 'blocked appearance write does not claim a durable preference');
  check(await a.js('document.querySelector(".appearance-dialog [role=status]")?.textContent.includes("не подтвердил сохранение")===true'), 'blocked preference write has an explicit visible persistence warning');
  check(await gameBytes(a) === initialGame, 'appearance quota failure leaves game primary and backup untouched');
  await a.js('Storage.prototype.setItem=window.__appearanceNativeSet;true');
  await close(a); await app(a, true); await settings(a, 'violet');
  check(await stored(a) === beforeBlocked, 'reload after denied write restores last durable style');
  const denyRead = await a.cdp('Page.addScriptToEvaluateOnNewDocument', { source: '(()=>{const native=Storage.prototype.getItem;Storage.prototype.getItem=function(k){if(k===' + JSON.stringify(key) + ')throw new DOMException("Appearance QA blocked read","SecurityError");return native.call(this,k)}})()' });
  await app(a, true); await settings(a, 'mint');
  await open(a);
  check(await a.js('document.querySelector(".appearance-dialog [role=status]")?.textContent.includes("Хранилище недоступно")===true'), 'blocked optional appearance read falls back and reports the limitation');
  check(await gameBytes(a) === initialGame, 'blocked optional appearance read does not block or rewrite game saves');
  await a.cdp('Page.removeScriptToEvaluateOnNewDocument', { identifier: denyRead.identifier });
  await app(a, true); await settings(a, 'violet');
  await open(a);
  await a.click('[data-action="reset-appearance"]');
  await savedSettings(a, 'mint'); await settings(b, 'mint');
  check(await gameBytes(a) === initialGame, 'reset appearance preserves every game storage byte');
  await close(a); await a.viewport(360);
  await layout(a, '360 mint dashboard');
  await a.screenshot('appearance-360-mint-dashboard');
  await open(a); await layout(a, '360 mint dialog', true);
  await a.screenshot('appearance-360-mint-dialog');
  await close(a);
  await a.viewport(320, 800);
  await layout(a, '320 mint dashboard');
  await a.screenshot('appearance-320-mint-dashboard');
  await open(a); await layout(a, '320 mint dialog', true);
  await a.screenshot('appearance-320-mint-dialog');
  await close(a);

  // Unknown future or malformed preference documents stay recoverable in storage.
  for (const raw of ['{broken-json', JSON.stringify({ version: 99, palette: 'future' })]) {
    await a.js('localStorage.setItem(' + JSON.stringify(key) + ',' + JSON.stringify(raw) + ');true');
    await app(a, true); await settings(a, 'mint');
    check(await stored(a) === raw, 'invalid or future preference is not silently overwritten');
    await open(a);
    check(await a.js('document.querySelector(".appearance-dialog [role=status]")?.textContent.includes("исходная запись не изменена")===true'), 'invalid preference fallback is explained honestly');
    await close(a);
  }
  check(await gameBytes(a) === initialGame, 'all scenarios preserve exact game primary, backup and result-key state');
  check([...clients].every((tab) => tab.errors.length === 0), 'no uncaught browser exceptions in either application tab');
  console.log('APPEARANCE_OBSERVATIONS', JSON.stringify(observations));
  console.log('BODYFORGE_APPEARANCE_E2E_PASS assertions=' + assertions);
  }
} catch (error) {
  console.error('BODYFORGE_APPEARANCE_E2E_FAIL', error.stack || String(error));
  process.exitCode = 18;
  for (const client of clients) {
    try { console.log('FAILURE_STATE', await client.js('JSON.stringify({url:location.href,screen:document.querySelector(".app-shell")?.dataset.screen,theme:document.documentElement.dataset,dialog:document.querySelector("dialog.appearance-dialog")?.open,focus:{tag:document.activeElement.tagName,focused:document.hasFocus()},body:document.body.innerText.slice(0,400)})')); } catch {}
  }
} finally {
  for (const client of clients) client.socket.close();
  try { await cleanupOwnedChrome(profile, prefix, chrome, identity); }
  catch { process.exitCode = 18; }
}
