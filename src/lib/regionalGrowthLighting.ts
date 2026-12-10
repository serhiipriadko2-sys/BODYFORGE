import * as THREE from 'three';
import type { AvatarFocus } from '../components/GameAvatar';
import { configureAvatarKey } from './avatarLighting';

export function regionalSideLightAllowed(
  requested: boolean, localDev: boolean, regionalV39: boolean, studio: boolean, view: AvatarFocus,
): boolean {
  return requested && localDev && regionalV39 && studio && (view === 'torso' || view === 'legs');
}

/** One key light, same shadow budget. Optional artistic review preset,
 * not a change to the paid morph weights or the production light rig. */
export function configureRegionalGrowthLight(
  key: THREE.DirectionalLight, fill: THREE.DirectionalLight, rim: THREE.DirectionalLight,
  camera: THREE.PerspectiveCamera, view: AvatarFocus, side: boolean,
  baseline: { readonly fill: number; readonly rim: number },
): void {
  configureAvatarKey(key, view);
  fill.intensity = baseline.fill;
  rim.intensity = baseline.rim;
  if (!side) return;
  const forward = camera.getWorldDirection(new THREE.Vector3());
  const horizontal = new THREE.Vector3(-forward.x, 0, -forward.z);
  if (horizontal.lengthSq() < 1e-8) return;
  horizontal.normalize();
  const target = camera.position.clone().addScaledVector(forward, 2);
  // Center the fitted shadow box on the athlete rather than on the camera.
  // Translating a directional light and its target equally preserves its ray.
  const centre = key.target.position.clone();
  const right = new THREE.Vector3(horizontal.z, 0, -horizontal.x);
  const position = target.clone().addScaledVector(right, -5)
    .addScaledVector(horizontal, 2).add(new THREE.Vector3(0, 1.8, 0));
  key.position.copy(position.sub(target).add(centre));
  fill.intensity = .18;
  rim.intensity = .35;
}
