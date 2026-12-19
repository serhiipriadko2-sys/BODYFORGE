import { avatarLookDev } from '../src/lib/avatarLookDev';
import { configureAvatarKey } from '../src/lib/avatarLighting';
import { createAvatarStudio } from '../src/lib/avatarStudio';
import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { MUSCLE_ZONES } from '../src/lib/muscleZones';
import { disposeThreeTree } from '../src/lib/threeResources';

if (!import.meta.env.DEV || !['localhost', '127.0.0.1'].includes(location.hostname)) throw Error('Local studio only');

const pins = {
  v31: ['relief31', 'f7ac9bdad69654d5075b869028db14ec6960fae9da5acd4981f8c9272d1e35b8'],
  v30: ['torso30', '1bbeb93b1443822fe8c6ac1f397df8b26ef8b2ead6efb59c724e45510ef216ee'],
  v29: ['pectoral29', 'f7052bc927f0584ab4622be9aac2aac15814c79039618bf3f84a377f46171fa9'],
  v28: ['quadmedial28', '482c49f5811e5bd359af88d1fd8a34d342121ac0bf256562c2ace2de4ffea684'],
  v21: ['balance21', '26afcd01497c6648cb8d35c8bcd3dc736f662f549e085b5a06efc118beb05e99'],
  v20: ['torso20', '237c0c4a84a1e62574f7d0ddb26b9f7b7eeb941ec4332a0ea4697e98befd06e2'],
  v19: ['portrait19', '2c58b43c9c2080a301bec62bc9e27a3a6fd85a0e8d0ecb5a624c3c1e6f7efbed'],
  v18: ['portrait18', '719f7fb211b2ab32d95fa5bf953694a08a013e573ab9c98e2b774db8e771f458'],
  v17: ['surface17', '6cbca149dd455988585b2ff3c13df44c59d955fb4f88746fc53ecccd5f0c0e38'],
  v16: ['shoulder16', '11a6a025647d172f1f4a244af3ca9c2f6bbf6d3176ed52028282617d83d7a0b9'],
  v15: ['contour15', 'a73050214a73a65a829ec0d22201ae0d45961859fc6ce87bcac6e8d0c02a0d46'],
  v14: ['portrait14', 'a0e54392f07c2dc21a253ad0fa239e3870097765ac3a1de39f3b742e2255960e'],
  v13: ['proportions', '11593c238534269ed7937406a9abd343a1184a95c941c29357e4be0d43918e83'],
  v12: ['silhouette', '7177a8e839df426211d5087d6dab8c1addffdcd087ff3efb7a27587d8af344fb'],
  v11: ['physique-tint', 'efcc34790ead08f1f4704bcbb6d442c1a26d306e0a9ad4768ec1715427263207'],
  v9: ['clearance', '1c979ef02c3470011be5b43c50dd17869ec506d466e796aacd72dec1307e1f42'],
  v8: ['thorax', 'bdfdc68f51bfb9d7d7bb3eb67cd9de1bd6dfeb7bb4473fca448bec0512480bc3'],
  v5: ['garment-hem-reserve', '821a054bf5d3cfbfb0013afcdb43b6abacb6f8b61bc318d1c9edd591dfc092b6'],
  v6: ['face-rig', 'a250f4c64d6023ecd64d54bd326533380109989a25eee348912fe258067c19be'],
  v7: ['neck-hem', 'ff38dd4d3a4f9ae625e46d6eae2f6b400c0082518ca259138544f0e6e8e9e884'],
} as const;
const el = (id: string) => document.getElementById(id)!;
const status = el('status'), version = el('version') as HTMLSelectElement;
const pane = el('viewport');
const renderer = new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
renderer.toneMapping = T.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
pane.appendChild(renderer.domElement);
const scene = new T.Scene();
scene.background = new T.Color('#48515c');
const studioLights = new T.Group();
studioLights.add(new T.HemisphereLight(0xfff6eb, 0x595561, 1.46));
for (const [x, y, z, strength] of [[-3, 3.5, 4, 2.05], [3, 2, -3, 2.8], [2, 1, 3, .88], [-1, .6, -3, .86]] as const) {
  const light = new T.DirectionalLight(0xffffff, strength);
  light.position.set(x, y, z);
  studioLights.add(light);
}
const lighting = el('lighting') as HTMLSelectElement;
const avatarLights = new T.Group();
const look = avatarLookDev(null);
const key = new T.DirectionalLight(look.keyColor, look.key);
const fill = new T.DirectionalLight(look.fillColor, look.fill);
const rim = new T.DirectionalLight(look.rimColor, look.rim);
configureAvatarKey(key, 'full');
fill.position.set(4.2, 5, 5);
fill.target.position.set(0, 3, 0);
rim.position.set(3, 6, -4.5);
rim.target.position.set(0, 3, 0);
avatarLights.add(new T.HemisphereLight(look.sky, look.ground, look.hemisphere),
  key, key.target, fill, fill.target, rim, rim.target);
avatarLights.visible = false;
scene.add(studioLights, avatarLights);
// Reuse the game's fallback lighting. Shadows, skin wrap and measured HDR stay outside this comparison.
let environment: T.WebGLRenderTarget | undefined;
lighting.value = 'studio';
lighting.onchange = () => {
  if (disposed) return;
  const game = lighting.value === 'avatar';
  if (game) {
    try {
      environment ??= createAvatarStudio(renderer);
    } catch (error) {
      lighting.value = 'studio';
      lighting.options[1].disabled = true;
      lighting.options[1].textContent = 'Свет аватара недоступен';
      console.warn('Avatar lighting unavailable', error);
      return;
    }
  }
  studioLights.visible = !game;
  avatarLights.visible = game;
  scene.environment = game ? environment!.texture : null;
  scene.environmentIntensity = game ? look.fallbackIbl : 1;
  renderer.toneMapping = game ? look.toneMapping : T.ACESFilmicToneMapping;
  renderer.toneMappingExposure = game ? look.exposure : 1.05;
  delete document.body.dataset.result;
  schedule();
};
const camera = new T.OrthographicCamera(-1, 1, 1, -1, .02, 40);
const controls = new OrbitControls(camera, renderer.domElement);
controls.minZoom = .5;
controls.maxZoom = 10;
controls.target.y = .86;
let distance = 4.7, direction = 0;
const target = el('target'), reference = target.querySelector('img')!;
function matchReference(total: number) {
  if (target.hidden) return;
  const high = total >= 90;
  const index = direction === 0 ? 0 : direction < 0 ? 1 : 2;
  const center = (high ? [924, 1148, 1383] : [153, 378, 611])[index];
  reference.style.transform = 'translateX(-' + center / 1536 * 100 + '%)';
  target.querySelector('b')!.textContent = 'ЭТАЛОН · ' + (high ? 180 : 0) + ' / 180';
  const clip = reference.parentElement!;
  const height = Math.min(pane.clientHeight, pane.clientWidth / .42);
  clip.style.height = height + 'px';
  clip.style.width = height * (index === 1 ? .189 : .372) + 'px';
}
el('compare').onclick = () => {
  target.hidden = !target.hidden;
  el('compare').setAttribute('aria-pressed', String(!target.hidden));
  distance = 4.7; controls.target.set(0, .86, 0); view(direction);
};
function view(angle: number) {
  direction = angle;
  camera.zoom = 4.7 / distance;
  camera.updateProjectionMatrix();
  camera.position.copy(controls.target).add(new T.Vector3(Math.sin(angle), 0, Math.cos(angle)).multiplyScalar(distance));
  controls.update();
  schedule();
}
for (const [id, angle] of [['front', 0], ['side', -Math.PI / 2], ['back', Math.PI]] as const)
  el(id).onclick = () => view(angle);
for (const [id, height, depth] of [['body', .86, 4.7], ['face', 1.56, 1.1], ['hem', .84, 1.6]] as const)
  el(id).onclick = () => { distance = depth; controls.target.set(0, height, 0); view(0); };

for (const [id, x, y, z, depth, angle] of [
  ['abdomen', 0, 1.09, 0, 1.35, 0],
  ['thorax', 0, 1.23, 0, 1.82, 0],
  ['dorsal', 0, 1.19, 0, 1.78, Math.PI],
  ['flank', 0, 1.143, 0, 1.87, -.62],
  ['eyes', 0, 1.568, .125, .53, 0],
  ['hairline', 0, 1.64, .095, .64, -.48],
  ['temple', .052, 1.596, .065, .54, 1.12],
  ['lips', 0, 1.491, .123, .45, .24],
  ['jaw', -.033, 1.498, .092, .55, -.85],
  ['portrait', 0, 1.55, .08, 1.02, -.53],
  ['hand', .29, .795, .098, .82, 1.37],
  ['knees', 0, .493, 0, 1.32, 0],
  ['skin', 0, 1.19, 0, 1.67, 0],
] as const) {
  el(id).onclick = () => {
    distance = depth * Math.max(1, pane.clientHeight / pane.clientWidth);
    controls.target.set(x, y, z);
    view(angle);
  };
}

function slider(parent: string, name: string, id: string, min: number, max: number) {
  const label = document.createElement('label'), input = document.createElement('input');
  const output = document.createElement('output');
  label.htmlFor = input.id = id;
  input.type = 'range'; input.min = String(min); input.max = String(max); input.value = '0';
  label.append(name, output, input); el(parent).append(label);
  input.oninput = () => { output.value = input.value; delete document.body.dataset.result; schedule(); };
  output.value = '0';
  return input;
}
const sliders = MUSCLE_ZONES.map(z => slider('zones', z.label, z.id, 0, 12));
// Independent visual comparison for V31 only. Volume, clothing and total level stay fixed.
const cover = el('cover') as HTMLInputElement;
const zonesWithCover = new Set(['CHEST','ABS','OBLIQUES']);
cover.oninput = () => {
  delete document.body.dataset.result;
  schedule();
};
const current = sliders.map(() => 0);
const all = el('all') as HTMLInputElement;
all.oninput = () => sliders.forEach(s => set(s, all.valueAsNumber));
const angles = [slider('angles', 'Поворот', 'yaw', -30, 30), slider('angles', 'Наклон', 'pitch', -20, 20),
  slider('angles', 'Вбок', 'roll', -15, 15)];
function set(slider: HTMLInputElement, value: number) {
  slider.value = String(value); slider.dispatchEvent(new Event('input'));
}
for (const button of document.querySelectorAll<HTMLButtonElement>('[data-grow]'))
  button.onclick = () => sliders.forEach(s => set(s, Number(button.dataset.grow)));

function bind(root: T.Group) {
  const meshes: T.SkinnedMesh[] = [];
  let tintedEyes = 0;
  root.traverse(n => {
    if (n instanceof T.Mesh && n.name.startsWith('BF_Foundation_Eye_') &&
        n.material.vertexColors && n.geometry.hasAttribute('color')) tintedEyes++;
    if (n instanceof T.Mesh) n.frustumCulled = false;
    if (n instanceof T.SkinnedMesh && n.morphTargetDictionary) meshes.push(n);
  });
  if (['v14','v15','v16','v17','v18','v19','v20','v21','v28','v29','v30','v31'].includes(version.value) && tintedEyes !== 2) throw Error('Missing eye tint');
  if (meshes.length !== 2) throw Error('Body and garment required');
  for (const mesh of meshes) {
    const material = mesh.material;
    if (!(material instanceof T.MeshStandardMaterial && material.map && material.normalMap && material.roughnessMap))
      throw Error('PBR maps required');
    if (['v11','v12','v13','v14','v15','v16','v17','v18','v19','v20','v21','v28','v29','v30','v31'].includes(version.value) && mesh.name === 'BF_Reference_FullBody_DRAFT' &&
        !(material.vertexColors && mesh.geometry.hasAttribute('color'))) throw Error('Missing skin tint');
    if (['v17','v18','v19','v20','v21','v28','v29','v30','v31'].includes(version.value) && mesh.name === 'BF_Reference_FullBody_DRAFT' &&
        Math.abs(material.roughness - .925) > 1e-5) throw Error('Skin roughness mismatch');
    if (mesh.morphTargetInfluences?.length !== 30) throw Error('Morph count');
    for (const z of MUSCLE_ZONES) for (const kind of ['_VOLUME', '_RELIEF'])
      if (mesh.morphTargetDictionary![z.id.toUpperCase() + kind] === undefined) throw Error('Morph missing');
  }
  root.updateMatrixWorld(true);
  const arms = ['v11','v12','v13','v14','v15','v16','v17','v18','v19','v20','v21','v28','v29','v30','v31'].includes(version.value) ? 11 : 14;
  for (const [name, degrees] of [['upperarm_L',arms],['upperarm_R',-arms],['thigh_L',3],['thigh_R',-3]] as const) {
    const bone = root.getObjectByName(name)!;
    const axis = new T.Vector3(0,0,-1).applyQuaternion(bone.getWorldQuaternion(new T.Quaternion()).invert());
    bone.rotateOnAxis(axis, T.MathUtils.degToRad(degrees));
  }
  const head = root.getObjectByName('head');
  if (!(head instanceof T.Bone) || !head.getObjectByName('BF_Foundation_Eye_L') ||
    !head.getObjectByName('BF_Foundation_Eye_R') || !head.getObjectByName('BF_Foundation_Lashes_reference'))
    throw Error('Head rig incomplete');
  const basis = head.quaternion.clone(), inv = head.getWorldQuaternion(new T.Quaternion()).invert();
  // Blender Z, X, Y in glTF Y-up space, expressed in the rest bone frame.
  const axes = [new T.Vector3(0,1,0),new T.Vector3(1,0,0),new T.Vector3(0,0,-1)].map(a => a.applyQuaternion(inv));
  return { root, head, basis, axes, meshes };
}

let actor: ReturnType<typeof bind> | undefined;
// Marker sampling is available only in the isolated development lab.
if (location.search === '?measure') {
  Object.assign(window, { sampleRig(points: number[][]) {
    if (!actor || !['v13','v14','v15','v16','v17','v18','v19','v20','v21','v28','v29','v30','v31'].includes(version.value) || points.length > 32) throw Error('Invalid measurement');
    const body = actor.meshes.find(m => m.name === 'BF_Reference_FullBody_DRAFT')!;
    const attr = body.geometry.getAttribute('position');
    const position = new T.Vector3();
    body.updateWorldMatrix(true, false);
    return points.map(values => {
      const target = new T.Vector3().fromArray(values);
      let distance = Infinity, index = -1;
      for (let i = 0; i < attr.count; ++i) {
        const d = position.fromBufferAttribute(attr,i).distanceToSquared(target);
        if (d < distance) { index = i; distance = d; }
      }
      if (distance > 1e-10) throw Error('Anchor outside tolerance');
      return body.getVertexPosition(index, position).applyMatrix4(body.matrixWorld).toArray();
    });
  } });
}
let frame = 0, last = 0, moving = false, disposed = false;
function schedule() {
  if (!frame && !disposed && !document.hidden) frame = requestAnimationFrame(draw);
}
function draw(now: number) {
  frame = 0;
  if (!actor || disposed) return;
  const { meshes, head, basis, axes } = actor;
  const rate = matchMedia('(prefers-reduced-motion: reduce)').matches ? 1 : 1 - Math.exp(-Math.min(80, now - last) / 85);
  last = now;
  let pending = false;
  sliders.forEach((s, i) => {
    const target = s.valueAsNumber / 12;
    const delta = target - current[i];
    current[i] = Math.abs(delta) < .001 ? target : current[i] + delta * rate;
    if (current[i] !== target) pending = true;
    const t = current[i], name = MUSCLE_ZONES[i].id.toUpperCase();
    for (const m of meshes) {
      m.morphTargetInfluences![m.morphTargetDictionary![name + '_VOLUME']] = t;
      const softened = version.value === 'v31' && m.name === 'BF_Reference_FullBody_DRAFT' && zonesWithCover.has(name);
      const visibility = softened ? 1 - .3 * cover.valueAsNumber / 100 : 1;
      m.morphTargetInfluences![m.morphTargetDictionary![name + '_RELIEF']] = (.35*t + .65*t*t) * visibility;
    }
  });
  const values = moving ? [18*Math.sin(now/900), 8*Math.sin(now/650), 5*Math.sin(now/1100)] : angles.map(s => s.valueAsNumber);
  head.quaternion.copy(basis);
  axes.forEach((axis, i) => head.rotateOnAxis(axis, T.MathUtils.degToRad(values[i])));
  renderer.render(scene, camera);
  const total = sliders.reduce((n, s) => n+s.valueAsNumber, 0);
  all.value = String(Math.round(total / sliders.length));
  el('level').textContent = sliders.every(s => s.value === all.value) ? all.value + ' / 12' : 'Индивидуально';
  if (!target.hidden) matchReference(total);
  el('total').textContent = total + ' / 180';
  document.body.dataset.result = JSON.stringify({ version: version.value, cover: cover.valueAsNumber, light: scene.environment ? 'avatar' : 'studio', total, pending, moving, values,
    weights: meshes.map(m => m.morphTargetInfluences), head: head.quaternion.toArray(),
    triangles: renderer.info.render.triangles, calls: renderer.info.render.calls, geometries: renderer.info.memory.geometries });
  document.body.dataset.ready = 'true';
  if (moving || pending) schedule();
}
function motion(on: boolean) {
  moving = on; delete document.body.dataset.result; el('move').textContent = on ? 'Остановить' : 'Движение'; schedule();
}
el('move').onclick = () => motion(!moving);
el('reset').onclick = () => { motion(false); angles.forEach(s => set(s, 0)); };
controls.addEventListener('change', schedule);
const resize = new ResizeObserver(() => {
  const w = pane.clientWidth, h = pane.clientHeight;
  if (!w || !h) return;
  const halfHeight = .92 * Math.max(1, .42 * h / w);
  camera.top = halfHeight; camera.bottom = -halfHeight;
  camera.right = halfHeight * w / h; camera.left = -camera.right;
  camera.updateProjectionMatrix(); renderer.setSize(w, h, false); schedule();
});
resize.observe(pane);
document.addEventListener('visibilitychange', schedule);
let loadId = 0;
function release() {
  if (actor) { scene.remove(actor.root); disposeThreeTree(actor.root); actor = undefined; }
  renderer.clear();
}
async function select() {
  cover.value = '0';
  el('coverBox').hidden = version.value !== 'v31';
  const id = ++loadId, pin = pins[version.value as keyof typeof pins];
  document.body.dataset.ready = 'false'; delete document.body.dataset.result;
  status.textContent = 'Проверка модели…'; delete status.dataset.error;
  release();
  let root: T.Group | undefined;
  try {
    const response = await fetch('/_bodyforge/review/reference-body-' + pin[0] + '.glb', { cache: 'no-store' });
    if (!response.ok) throw Error('Локальная модель недоступна');
    const bytes = await response.arrayBuffer();
    const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), b => b.toString(16).padStart(2, '0')).join('');
    if (hash !== pin[1]) throw Error('Контрольная сумма не совпадает');
    if (disposed || id !== loadId) return;
    root = (await new GLTFLoader().parseAsync(bytes, '')).scene;
    if (disposed || id !== loadId) return;
    actor = bind(root); scene.add(root); root = undefined;
    status.textContent = 'Локальная модель · сохранения отключены';
    schedule();
  } catch (error) {
    if (id === loadId) { status.dataset.error = 'true'; status.textContent = String(error); }
  } finally { if (root) disposeThreeTree(root); }
}
version.onchange = select;
function cleanup() {
  if (disposed) return;
  disposed = true; ++loadId; cancelAnimationFrame(frame); resize.disconnect(); controls.dispose(); release();
  scene.environment = null; environment?.dispose(); renderer.dispose();
  document.body.dataset.ready = 'false';
}
window.addEventListener('pagehide', cleanup, { once: true });
renderer.domElement.addEventListener('webglcontextlost', cleanup, { once: true });
view(0);
void select();
