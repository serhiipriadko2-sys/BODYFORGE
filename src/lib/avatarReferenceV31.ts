import * as T from 'three';
import { parseEmbeddedFoundationGltf } from './embeddedFoundationGltf';
import { legacyToZones, ZONE_IDS } from './muscleZones';
import { referenceWeights } from './referenceV31';
import { disposeThreeTree } from './threeResources';
import type { FoundationFigure } from './avatarFoundationReview';

type StaticFigure = Pick<FoundationFigure, 'root' | 'id' | 'apply'>;
export async function loadReferenceV31(signal: AbortSignal, observe: (values: number[][]) => void): Promise<StaticFigure> {
  const response = await fetch('/_bodyforge/review/reference-body-relief31.glb',
    { signal, cache: 'no-store', redirect: 'error' });
  if (!response.ok || response.headers.get('content-length') !== '45065460') throw Error('V31 missing');
  const bytes = await response.arrayBuffer();
  const sha = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)),
    b => b.toString(16).padStart(2, '0')).join('');
  if (sha !== 'f7ac9bdad69654d5075b869028db14ec6960fae9da5acd4981f8c9272d1e35b8') throw Error('Wrong V31');
  signal.throwIfAborted();
  const source = (await parseEmbeddedFoundationGltf(bytes)).scene;
  try {
    signal.throwIfAborted();
    const meshes = ['FullBody', 'ShortTrunks'].map(part => {
      const mesh = source.getObjectByName('BF_Reference_' + part + '_DRAFT');
      if (!(mesh instanceof T.SkinnedMesh) || mesh.morphTargetInfluences?.length !== 30 ||
          !(mesh.material instanceof T.MeshStandardMaterial) || !mesh.material.map ||
          !mesh.material.normalMap || !mesh.material.roughnessMap ||
          mesh.geometry.morphAttributes.normal?.length !== 30 ||
          mesh.geometry.morphAttributes.position?.length !== 30) throw Error('Incomplete V31 ' + part);
      const indices = ZONE_IDS.flatMap(id => ['_VOLUME', '_RELIEF'].map(suffix =>
        mesh.morphTargetDictionary?.[id.toUpperCase() + suffix] ?? -1));
      if (new Set(indices).size !== 30 || indices.some(i => !Number.isInteger(i) || i < 0 || i >= 30))
        throw Error('Invalid V31 channels');
      return { values: mesh.morphTargetInfluences, indices };
    });
    source.traverse(node => {
      if (node instanceof T.Mesh) {
        node.frustumCulled = false;
        node.castShadow = node.receiveShadow = true;
      }
    });
    // Match the static relaxed stance in reference-rig before normalizing for the game camera.
    source.updateMatrixWorld(true);
    for (const [name, degrees] of [['upperarm_L', 11], ['upperarm_R', -11], ['thigh_L', 3], ['thigh_R', -3]] as const) {
      const bone = source.getObjectByName(name);
      if (!(bone instanceof T.Bone)) throw Error('Missing ' + name);
      const axis = new T.Vector3(0, 0, -1).applyQuaternion(bone.getWorldQuaternion(new T.Quaternion()).invert());
      bone.rotateOnAxis(axis, T.MathUtils.degToRad(degrees));
    }
    source.updateMatrixWorld(true);
    const bounds = new T.Box3().setFromObject(source, true);
    const height = bounds.max.y - bounds.min.y;
    if (!(height > 1.5 && height < 2.1)) throw Error('Unexpected V31 scale');
    const center = bounds.getCenter(new T.Vector3()), scale = 4.75 / height;
    const root = new T.Group();
    root.name = 'BF_REFERENCE_V31';
    root.scale.setScalar(scale);
    root.position.set(-center.x * scale, .028 - bounds.min.y * scale, -center.z * scale);
    root.add(source);
    return { root, id: root.name, apply({ muscles, zoneLevels = legacyToZones(muscles) }) {
      const target = ZONE_IDS.flatMap(id => {
        const { volume, relief } = referenceWeights(zoneLevels[id]);
        return [volume, relief];
      });
      for (const { values, indices } of meshes) indices.forEach((index, i) => { values[index] = target[i]; });
      observe(meshes.map(({ values, indices }) => indices.map(index => values[index])));
    } };
  } catch (error) {
    disposeThreeTree(source);
    throw error;
  }
}
