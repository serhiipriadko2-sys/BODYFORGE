import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { configureAvatarKey } from './avatarLighting';
import { configureRegionalGrowthLight, regionalSideLightAllowed } from './regionalGrowthLighting';

describe('local V39 muscle review light', () => {
  it('requires all local, V39, studio and close-view gates', () => {
    for (const view of ['torso','legs','portrait','full'] as const) {
      expect(regionalSideLightAllowed(true,true,true,true,view)).toBe(view === 'torso' || view === 'legs');
      for (let bit = 0; bit < 4; bit++) {
        const flags = [true,true,true,true];
        flags[bit] = false;
        expect(regionalSideLightAllowed(flags[0],flags[1],flags[2],flags[3],view)).toBe(false);
      }
    }
  });
  it('uses the same bounded camera-relative ray from front and rear and preserves shadow crop', () => {
    const key = new THREE.DirectionalLight(), fill = new THREE.DirectionalLight(), rim = new THREE.DirectionalLight();
    const camera = new THREE.PerspectiveCamera();
    const profile = {fill:.6,rim:1.6};
    for (const z of [4.6,-4.6]) {
      camera.position.set(0,3.23,z); camera.lookAt(0,3.23,0);
      configureRegionalGrowthLight(key,fill,rim,camera,'torso',true,profile);
      const sign = Math.sign(z);
      expect(key.position.clone().sub(key.target.position).distanceTo(new THREE.Vector3(-5*sign,1.8,2*sign))).toBeLessThan(1e-8);
      expect(key.target.position.toArray()).toEqual([0,3.10,0]);
      expect([fill.intensity,rim.intensity]).toEqual([.18,.35]);
      expect(key.shadow.mapSize.toArray()).toEqual([1024,1024]);
    }
    const original = new THREE.DirectionalLight();
    configureAvatarKey(original,'portrait');
    configureRegionalGrowthLight(key,fill,rim,camera,'portrait',false,profile);
    expect(key.position.toArray()).toEqual(original.position.toArray());
    expect(key.target.position.toArray()).toEqual(original.target.position.toArray());
    expect([fill.intensity,rim.intensity]).toEqual([.6,1.6]);
    for (const light of [key,fill,rim,original]) light.dispose();
  });
});
