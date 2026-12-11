import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { disposeThreeTree } from './threeResources';

describe('Three.js resources of a removed avatar tree', () => {
  it('releases shared geometry, materials, textures, and skeleton once', () => {
    const texture = new THREE.Texture();
    const material = new THREE.MeshStandardMaterial({ map: texture });
    const geometry = new THREE.BoxGeometry(1, 1, 1);
    const skeleton = new THREE.Skeleton([new THREE.Bone()]);
    const first = new THREE.SkinnedMesh(geometry, material);
    const second = new THREE.SkinnedMesh(geometry, material);
    first.bind(skeleton);
    second.bind(skeleton);
    const root = new THREE.Group();
    root.add(first, second);
    const textureDisposal = vi.spyOn(texture, 'dispose');
    const materialDisposal = vi.spyOn(material, 'dispose');
    const geometryDisposal = vi.spyOn(geometry, 'dispose');
    const skeletonDisposal = vi.spyOn(skeleton, 'dispose');
    disposeThreeTree(root);
    expect(textureDisposal).toHaveBeenCalledTimes(1);
    expect(materialDisposal).toHaveBeenCalledTimes(1);
    expect(geometryDisposal).toHaveBeenCalledTimes(1);
    expect(skeletonDisposal).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['line', (g: THREE.BufferGeometry, m: THREE.LineBasicMaterial) => new THREE.Line(g, m)],
    ['line segments', (g: THREE.BufferGeometry, m: THREE.LineBasicMaterial) => new THREE.LineSegments(g, m)],
    ['line loop', (g: THREE.BufferGeometry, m: THREE.LineBasicMaterial) => new THREE.LineLoop(g, m)],
  ] as const)('releases owned %s resources once', (_kind, create) => {
    const geometry = new THREE.BufferGeometry();
    const material = new THREE.LineBasicMaterial();
    const root = new THREE.Group();
    root.add(create(geometry, material), create(geometry, material));
    const geometryDisposal = vi.spyOn(geometry, 'dispose');
    const materialDisposal = vi.spyOn(material, 'dispose');
    disposeThreeTree(root);
    expect(geometryDisposal).toHaveBeenCalledOnce();
    expect(materialDisposal).toHaveBeenCalledOnce();
  });

  it('releases shared point geometry, material and texture once', () => {
    const geometry = new THREE.BufferGeometry();
    const texture = new THREE.Texture();
    const material = new THREE.PointsMaterial({ map: texture });
    const root = new THREE.Group();
    root.add(new THREE.Points(geometry, material), new THREE.Points(geometry, material));
    const geometryDisposal = vi.spyOn(geometry, 'dispose');
    const materialDisposal = vi.spyOn(material, 'dispose');
    const textureDisposal = vi.spyOn(texture, 'dispose');
    disposeThreeTree(root);
    expect(geometryDisposal).toHaveBeenCalledOnce();
    expect(materialDisposal).toHaveBeenCalledOnce();
    expect(textureDisposal).toHaveBeenCalledOnce();
  });

  it('disposes instanced object resources separately from shared geometry and material', () => {
    const geometry = new THREE.BoxGeometry();
    const material = new THREE.MeshBasicMaterial();
    const instance = new THREE.InstancedMesh(geometry, material, 2);
    const morph = new THREE.DataTexture();
    instance.morphTexture = morph;
    const root = new THREE.Group();
    root.add(instance, new THREE.Mesh(geometry, material));
    const instanceDisposal = vi.spyOn(instance, 'dispose');
    const morphDisposal = vi.spyOn(morph, 'dispose');
    const geometryDisposal = vi.spyOn(geometry, 'dispose');
    const materialDisposal = vi.spyOn(material, 'dispose');
    disposeThreeTree(root);
    expect(instanceDisposal).toHaveBeenCalledOnce();
    expect(morphDisposal).toHaveBeenCalledOnce();
    expect(instance.morphTexture).toBeNull();
    expect(geometryDisposal).toHaveBeenCalledOnce();
    expect(materialDisposal).toHaveBeenCalledOnce();
  });

  it('does not dispose resources belonging to a different scene', () => {
    const inside = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
    const outside = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
    const outsideDispose = vi.spyOn(outside.geometry, 'dispose');
    const ownDispose = vi.spyOn(inside.geometry, 'dispose');
    const root = new THREE.Group();
    root.add(inside);
    disposeThreeTree(root);
    expect(ownDispose).toHaveBeenCalledOnce();
    expect(outsideDispose).not.toHaveBeenCalled();
    outside.geometry.dispose();
    (outside.material as THREE.Material).dispose();
  });
});
