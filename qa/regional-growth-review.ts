import * as THREE from 'three';
import { DETAIL_FRAMES } from './regional-growth-detail-camera';
import { loadZoneFoundation } from '../src/lib/avatarZoneFoundation';
import { DEFAULT_AVATAR_LOOK } from '../src/lib/avatarLook';
import { avatarLookDev } from '../src/lib/avatarLookDev';
import { configureAvatarKey } from '../src/lib/avatarLighting';
import { disposeThreeTree } from '../src/lib/threeResources';
import { emptyZoneLevels, MUSCLE_ZONES, isMuscleZone } from '../src/lib/muscleZones';
import type { BodyBuild } from '../src/lib/game';
import type { GrowthReviewProfile } from '../src/lib/regionalGrowthReview';
import type { ZoneWeights } from '../src/lib/zoneMorphRuntime';

function element<T extends HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw Error('Missing review control: ' + id);
  return node as T;
}
const controls = element<HTMLFieldSetElement>('controls'), status = element('status');
const buildSelect = element<HTMLSelectElement>('build'), zoneSelect = element<HTMLSelectElement>('zone');
const levelInput = element<HTMLInputElement>('level'), angleSelect = element<HTMLSelectElement>('angle');
const focusSelect = element<HTMLSelectElement>('focus'), shirtInput = element<HTMLInputElement>('shirt');
const baseline = element<HTMLCanvasElement>('baseline'), early = element<HTMLCanvasElement>('early');
const surfaceSelect = element<HTMLSelectElement>('surface'), lightSelect = element<HTMLSelectElement>('light');
for (const zone of MUSCLE_ZONES) {
  const option = new Option(zone.label, zone.id);
  zoneSelect.add(option);
}
zoneSelect.value = 'shoulders';

async function run() {
  if (!import.meta.env.DEV || !['127.0.0.1','localhost'].includes(location.hostname))
    throw Error('Local development review only');
  const a = baseline.getContext('2d', { willReadFrequently: true }), b = early.getContext('2d', { willReadFrequently: true });
  if (!a || !b) throw Error('Canvas 2D unavailable');
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.setSize(baseline.width, baseline.height, false);
  renderer.setPixelRatio(1);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  const lighting = avatarLookDev(null);
  renderer.toneMapping = lighting.toneMapping;
  renderer.toneMappingExposure = lighting.exposure;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#202730');
  const camera = new THREE.PerspectiveCamera(35, baseline.width / baseline.height, .1, 60);
  scene.add(new THREE.HemisphereLight(lighting.sky, lighting.ground, lighting.hemisphere));
  const key = new THREE.DirectionalLight(lighting.keyColor, lighting.key);
  scene.add(key, key.target);
  const fill = new THREE.DirectionalLight(lighting.fillColor, lighting.fill);
  fill.position.set(4.2, 5, 5); fill.target.position.set(0, 3, 0); scene.add(fill, fill.target);
  const rim = new THREE.DirectionalLight(lighting.rimColor, lighting.rim);
  rim.position.set(3, 6, -4.5); rim.target.position.set(0, 3, 0); scene.add(rim, rim.target);
  const experiment: { profile: GrowthReviewProfile } = { profile: 'baseline' };
  let weights: ZoneWeights = {}, geometry = '';
  let figure: Awaited<ReturnType<typeof loadZoneFoundation>> | undefined;
  const clay = new THREE.MeshStandardMaterial({ color: 0xb9afa1, roughness: .88, metalness: 0 });
  const skins: { mesh: THREE.SkinnedMesh; original: THREE.Material }[] = [];
  let disposed = false, frame = 0;
  const cleanup = () => {
    if (disposed) return;
    disposed = true; cancelAnimationFrame(frame);
    for (const {mesh, original} of skins) mesh.material = original;
    if (figure) disposeThreeTree(figure.root);
    clay.dispose();
    renderer.dispose();
  };
  window.addEventListener('pagehide', cleanup, { once: true });
  renderer.domElement.addEventListener('webglcontextlost', event => {
    event.preventDefault(); controls.disabled = true; status.dataset.error = 'true';
    status.textContent = 'Контекст WebGL потерян. Перезагрузите страницу.';
    document.body.dataset.growthReady = 'false'; cleanup();
  }, { once: true });
  try {
    figure = await loadZoneFoundation(true, (w, proof) => { weights = w; geometry = JSON.stringify(proof.meshes); }, 39, experiment);
    if (disposed) { disposeThreeTree(figure.root); return; }
    scene.add(figure.root);
    for (const name of ['BF_Foundation_Skin','BF_Foundation_TorsoSkin']) {
      const mesh = figure.root.getObjectByName(name);
      if (!(mesh instanceof THREE.SkinnedMesh) || Array.isArray(mesh.material)) throw Error('Invalid diagnostic material scope');
      skins.push({mesh, original: mesh.material});
    }
    figure.idle?.reset();
    const update = () => {
      if (disposed || !figure) return;
      const zone = zoneSelect.value, level = Number(levelInput.value), build = buildSelect.value as BodyBuild;
      if (!isMuscleZone(zone) || !Number.isInteger(level) || level < 0 || level > 12) throw Error('Invalid review input');
      const focus = focusSelect.value === 'torso' ? 'torso' : focusSelect.value === 'legs' ? 'legs' : 'full';
      const [y, distance] = focus === 'torso' ? [3.23, 4.6] : focus === 'legs' ? [1.32, 4.8] : [2.38, 8.35];
      const azimuth = THREE.MathUtils.degToRad(Number(angleSelect.value));
      if (focusSelect.value === 'detail') {
        const [x, localY, range] = DETAIL_FRAMES[zone];
        const source = figure.root.children[0];
        if (!source) throw Error('Missing normalized figure');
        const target = source.localToWorld(new THREE.Vector3(x, localY, 0));
        camera.position.set(target.x + Math.sin(azimuth) * range, target.y, target.z + Math.cos(azimuth) * range);
        camera.lookAt(target);
      } else {
        camera.position.set(Math.sin(azimuth) * distance, y, Math.cos(azimuth) * distance);
        camera.lookAt(0, y, 0);
      }
      configureAvatarKey(key, focus);
      const surface = surfaceSelect.value, light = lightSelect.value;
      if (!['skin','clay'].includes(surface) || !['studio','side'].includes(light)) throw Error('Invalid review presentation');
      // Identical light and material for both morphs. Side-light only changes
      // illumination, not geometry; the studio setting remains the baseline.
      if (light === 'side') {
        const target = new THREE.Vector3();
        camera.getWorldDirection(target);
        target.multiplyScalar(2).add(camera.position);
        const side = new THREE.Vector3(Math.cos(azimuth), 0, -Math.sin(azimuth));
        key.target.position.copy(target);
        key.position.copy(target).addScaledVector(side, -5).add(new THREE.Vector3(2 * Math.sin(azimuth), 1.8, 2 * Math.cos(azimuth)));
        fill.intensity = .18; rim.intensity = .35;
      } else {
        fill.intensity = lighting.fill; rim.intensity = lighting.rim;
      }
      const settings = { build, muscles: {}, outfit: 'base' as const, zoneLevels: { ...emptyZoneLevels(), [zone]: level },
        look: { ...DEFAULT_AVATAR_LOOK, shirt: shirtInput.checked } };
      const render = (profile: GrowthReviewProfile, ctx: CanvasRenderingContext2D) => {
        for (const {mesh, original} of skins) mesh.material = original;
        experiment.profile = profile; figure!.apply(settings);
        for (const {mesh, original} of skins) mesh.material = surface === 'clay' ? clay : original;
        renderer.render(scene, camera);
        ctx.drawImage(renderer.domElement, 0, 0);
        return { volume: weights[zone.toUpperCase() + '_VOLUME'], geometry };
      };
      const current = render('baseline', a), candidate = render('early', b);
      const pixelsA = a.getImageData(0, 0, baseline.width, baseline.height).data;
      const pixelsB = b.getImageData(0, 0, early.width, early.height).data;
      let changed = 0, rawChanged = 0, maxDelta = 0, foregroundA = 0, foregroundB = 0;
      for (let i = 0; i < pixelsA.length; i += 4) {
        const delta = Math.max(Math.abs(pixelsA[i] - pixelsB[i]), Math.abs(pixelsA[i+1] - pixelsB[i+1]), Math.abs(pixelsA[i+2] - pixelsB[i+2]));
        if (delta > 8) changed++;
        if (delta > 0) rawChanged++;
        maxDelta = Math.max(maxDelta, delta);
        if (Math.max(Math.abs(pixelsA[i] - pixelsA[0]), Math.abs(pixelsA[i+1] - pixelsA[1]), Math.abs(pixelsA[i+2] - pixelsA[2])) > 8) foregroundA++;
        if (Math.max(Math.abs(pixelsB[i] - pixelsB[0]), Math.abs(pixelsB[i+1] - pixelsB[1]), Math.abs(pixelsB[i+2] - pixelsB[2])) > 8) foregroundB++;
      }
      const percent = 100 * changed / (baseline.width * baseline.height);
      element('levelValue').textContent = level + ' / 12';
      element('baseWeight').textContent = (100 * current.volume).toFixed(1) + '% объёма поля';
      element('earlyWeight').textContent = (100 * candidate.volume).toFixed(1) + '% объёма поля';
      element('result').textContent = 'Различие пикселей (порог 8/255): ' + percent.toFixed(2) + '%.';
      document.body.dataset.growthResult = JSON.stringify({ build, zone, level, focus: focusSelect.value === 'detail' ? 'detail' : focus, angle: Number(angleSelect.value),
        shirt: shirtInput.checked, surface, light, current, candidate, changed, rawChanged, maxDelta, foregroundA, foregroundB, pixels: baseline.width * baseline.height });
      document.body.dataset.growthReady = 'true';
    };
    const safeUpdate = () => {
      frame = 0;
      try { update(); }
      catch (error) {
        document.body.dataset.growthReady = 'false'; controls.disabled = true;
        status.dataset.error = 'true'; status.textContent = 'Ошибка сравнения: ' + (error instanceof Error ? error.message : 'неизвестно');
        cleanup();
      }
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(safeUpdate); };
    controls.addEventListener('input', schedule);
    controls.addEventListener('change', schedule);
    for (const button of controls.querySelectorAll<HTMLButtonElement>('[data-level]'))
      button.addEventListener('click', () => { levelInput.value = button.dataset.level!; schedule(); });
    controls.disabled = false;
    status.textContent = 'V39 загружена. Сравнение без записи игрового профиля.';
    safeUpdate();
  } catch (error) { cleanup(); throw error; }
}
void run().catch(error => {
  controls.disabled = true; status.dataset.error = 'true';
  status.textContent = 'Не удалось загрузить V39: ' + (error instanceof Error ? error.message : 'неизвестно');
});
