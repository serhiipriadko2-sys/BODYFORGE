import * as THREE from 'three';
import { foundationDetailShaders, FOUNDATION_DETAIL_ID, DETAIL_REST } from './regionalFoundationDetail';
import type { SparseFields, SparsePart } from './zoneMorphRuntime';

export const NASAL_VISIBILITY_ID = 'BF_V31_NasalVisibility';
const ATTRS = ['bf31OccA', 'bf31OccB', 'bf31OccC'] as const;
const WIDTHS = [4, 4, 2] as const;
const COUNT = 628, STRIDE = 56, VERTICES = 41476;
const POSITION_PIN = 'de74cfe31458b17f28b096300d4ce319a294c16f997f297b934e725b7d0668ff';

export interface NasalVisibility { ids: Uint32Array; values: Float32Array }

/** Sparse, measured 20 mm local occlusion from the pinned V30 rest surface.
 * Loader verifies asset SHA-256 before this structural/preimage check.
 * Ten floats: cosine-weighted occlusion + nine directional fit coefficients.
 * No position, normal, UV, rig or paid field is modified. */
export function decodeNasalVisibility(bytes: ArrayBuffer, fields: SparseFields, part: SparsePart,
  rest: Float32Array, blink: Uint32Array, extras: Uint32Array, profile: 31|32 = 31): NasalVisibility {
  if(profile!==31&&profile!==32)throw Error('Invalid nasal visibility profile');
  const maxOcclusion = profile===32 ? .73 : .70;
  if (bytes.byteLength !== COUNT * STRIDE || part.name !== 'BF_Foundation_Skin' ||
      part.vertices !== VERTICES || part.positionSha256 !== POSITION_PIN || !fields.parts.includes(part) ||
      rest.length !== VERTICES * 3 || blink.length !== 2285 || extras.length !== 48)
    throw Error('Invalid nasal visibility scope');
  const view = new DataView(bytes), ids = new Uint32Array(COUNT), values = new Float32Array(COUNT * 10);
  const protectedIds = new Set([...blink, ...extras]);
  let last = -1;
  for (let i = 0; i < COUNT; i++) {
    const off = i * STRIDE, id = view.getFloat32(off, true);
    if (!Number.isInteger(id) || id <= last || id >= VERTICES || protectedIds.has(id))
      throw Error('Invalid nasal visibility vertex');
    last = id; ids[i] = id;
    const x = view.getFloat32(off + 4, true), y = view.getFloat32(off + 8, true), z = view.getFloat32(off + 12, true);
    if (![x, y, z].every(Number.isFinite) || Math.abs(x) >= .027 || y <= 1.520 || y >= 1.557 || z <= .123 || z >= .165 ||
        x !== rest[id * 3] || y !== rest[id * 3 + 1] || z !== rest[id * 3 + 2])
      throw Error('Nasal visibility preimage mismatch');
    for (let k = 0; k < 10; k++) {
      const v = view.getFloat32(off + 16 + k * 4, true);
      if (!Number.isFinite(v) || (k === 0 ? v <= 0 || v > maxOcclusion : Math.abs(v) > 2))
        throw Error('Nasal visibility coefficient outside envelope');
      values[i * 10 + k] = v;
    }
  }
  const touched = new Set(ids);
  for (const ch of part.channels) for (let i = 0; i < ch.count; i++)
    if (touched.has(fields.data.getUint32(ch.offset + i * 28, true))) throw Error('Nasal visibility intersects paid field');
  return { ids, values };
}

/** The directional fit is bounded, not exact ray transport. A hemisphere
 * measured at rest is valid only on the rigid, protected nose region. */
export function nasalVisibilityShaders(vertex: string, fragment: string):
  { vertex: string; fragment: string } | undefined {
  const project = '#include <project_vertex>', ao = '#include <aomap_fragment>';
  const fn = 'void RE_Direct_Physical( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight ) {';
  const irradiance = 'vec3 irradiance = dotNL * directLight.color;';
  const diffuse = 'vec3 bfDiffuse=directLight.color*mix(vec3(max(0.0,dot(bfV15Meso,directLight.direction))),bfAngular,0.58);';
  if (!vertex.includes(FOUNDATION_DETAIL_ID) || !fragment.includes(FOUNDATION_DETAIL_ID) ||
      vertex.includes(NASAL_VISIBILITY_ID) || fragment.includes(NASAL_VISIBILITY_ID) ||
      vertex.split(project).length !== 2 || vertex.split('#include <skinnormal_vertex>').length !== 2 ||
      [fn, irradiance, diffuse, ao].some(a => fragment.split(a).length !== 2)) return;
  const shared = 'varying vec4 vBf31A;\nvarying vec4 vBf31B;\nvarying vec2 vBf31C;\nvarying mat3 vBf31Frame;\n';
  const attrs = 'attribute vec4 bf31OccA;\nattribute vec4 bf31OccB;\nattribute vec2 bf31OccC;\n';
  const prep = [
    'vBf31A=bf31OccA;vBf31B=bf31OccB;vBf31C=bf31OccC;',
    'mat3 bf31M=mat3(modelViewMatrix*skinMatrix);',
    'vBf31Frame=mat3(normalize(bf31M[0]),normalize(bf31M[1]),normalize(bf31M[2]));',
  ].join('\n');
  const fns = [
    'float bf31Visibility(vec3 lightDir, vec3 n){',
    ' if(vBf31A.x<=0.0)return 1.0;',
    ' vec3 d=normalize(transpose(vBf31Frame)*lightDir);',
    ' float x=d.x,y=d.y,z=d.z;',
    ' float occ=clamp(dot(vBf31A.yzw,vec3(1.0,x,y))+dot(vBf31B,vec4(z,x*y,y*z,z*x))+dot(vBf31C,vec2(x*x-y*y,3.0*z*z-1.0)),0.0,1.0);',
    ' occ=mix(vBf31A.x,occ,smoothstep(0.0,0.30,dot(n,lightDir)));',
    ' return 1.0-0.85*occ;',
    '}',
  ].join('\n');
  const indirect = [
    'if(vBf31A.x>0.0){',
    ' float bf31Ambient=1.0-0.85*clamp(vBf31A.x,0.0,1.0);',
    ' reflectedLight.indirectDiffuse*=bf31Ambient;',
    ' reflectedLight.indirectSpecular*=bf31Ambient;',
    '}',
  ].join('\n');
  return {
    vertex: '// '+NASAL_VISIBILITY_ID+'\n'+attrs+shared+vertex.replace(project, project+'\n'+prep),
    fragment: '// '+NASAL_VISIBILITY_ID+'\n'+shared+fragment.replace(fn, fns+'\n'+fn)
      .replace(irradiance, 'float bf31Vis=bf31Visibility(directLight.direction,geometryNormal);\nvec3 irradiance = bf31Vis * dotNL * directLight.color;')
      .replace(diffuse, diffuse.replace('bfDiffuse=', 'bfDiffuse=bf31Vis*'))
      .replace(ao, ao+'\n'+indirect),
  };
}

/** Local review only. Both meshes share the existing V15 material. Keep
 * the torso coefficients zero, and validate rigid head binding for all
 * nonzero rows before committing the new attributes. */
export function installNasalVisibility(source: THREE.Group, fields: SparseFields, part: SparsePart,
  rest: Float32Array, blink: Uint32Array, extras: Uint32Array, bytes: ArrayBuffer, profile: 31|32 = 31): void {
  const probe = foundationDetailShaders(THREE.ShaderLib.physical.vertexShader, THREE.ShaderLib.physical.fragmentShader);
  if (!probe || !nasalVisibilityShaders(probe.vertex, probe.fragment)) throw Error('Nasal visibility shader contract changed');
  const field = decodeNasalVisibility(bytes, fields, part, rest, blink, extras, profile);
  const meshes = ['BF_Foundation_Skin', 'BF_Foundation_TorsoSkin'].map((name, i) => {
    const m = source.getObjectByName(name), count = i === 0 ? VERTICES : 6870;
    if (!(m instanceof THREE.SkinnedMesh) || !(m.material instanceof THREE.MeshPhysicalMaterial) ||
        m.material.name !== 'BF_DonorSkin_PBR_V2' || m.material.userData.foundationDetail !== FOUNDATION_DETAIL_ID ||
        m.material.userData.foundationNasalVisibility !== undefined || m.material.clearcoat !== 0 ||
        m.geometry.getAttribute('position')?.count !== count || m.geometry.getAttribute(DETAIL_REST)?.count !== count ||
        ATTRS.some(k => m.geometry.hasAttribute(k)) || m.skeleton.bones.length !== 19 ||
        m.skeleton.bones[12]?.name !== 'head') throw Error('Invalid nasal visibility material scope');
    return { mesh: m, material: m.material, count };
  });
  const [skin, torso] = meshes;
  if (skin.material !== torso.material) throw Error('Nasal visibility material sharing');
  source.traverse(m => {
    if (m instanceof THREE.Mesh && m.material === skin.material && !meshes.some(p => p.mesh === m))
      throw Error('Nasal visibility shared material outside scope');
  });
  const g = skin.mesh.geometry, p = g.getAttribute(DETAIL_REST), j = g.getAttribute('skinIndex'), w = g.getAttribute('skinWeight');
  if (!j || !w || j.count !== VERTICES || w.count !== VERTICES || j.itemSize !== 4 || w.itemSize !== 4)
    throw Error('Invalid nasal visibility rig');
  for (const id of field.ids) {
    if (p.getX(id) !== rest[id * 3] || p.getY(id) !== rest[id * 3 + 1] || p.getZ(id) !== rest[id * 3 + 2])
      throw Error('Nasal visibility shader rest mismatch');
    let total = 0, head = 0;
    for (let k = 0; k < 4; k++) {
      const joint = j.getComponent(id, k), weight = w.getComponent(id, k);
      if (!Number.isInteger(joint) || joint < 0 || joint >= 19 || !Number.isFinite(weight) || weight < 0)
        throw Error('Invalid nasal visibility weights');
      total += weight; if (joint === 12) head += weight;
    }
    if (Math.abs(total - 1) > 1e-6 || Math.abs(head - 1) > 1e-6) throw Error('Nonrigid nasal visibility vertex');
  }
  const pending = meshes.map(({mesh,count}, i) => {
    const arrays = WIDTHS.map(n => new Float32Array(count*n));
    if (i === 0) for (let k = 0; k < COUNT; k++) {
      const id = field.ids[k], off = 10*k;
      arrays[0].set(field.values.subarray(off,off+4),id*4);
      arrays[1].set(field.values.subarray(off+4,off+8),id*4);
      arrays[2].set(field.values.subarray(off+8,off+10),id*2);
    }
    return {mesh, arrays};
  });
  const material = skin.material, original = material.onBeforeCompile, key = material.customProgramCacheKey.call(material);
  for (const row of pending) ATTRS.forEach((name,i) => row.mesh.geometry.setAttribute(name,new THREE.BufferAttribute(row.arrays[i],WIDTHS[i])));
  material.onBeforeCompile = function(shader,renderer) {
    original.call(this,shader,renderer);
    const patch = nasalVisibilityShaders(shader.vertexShader,shader.fragmentShader);
    if (!patch) throw Error('Nasal visibility shader anchor changed');
    shader.vertexShader=patch.vertex;shader.fragmentShader=patch.fragment;
  };
  material.customProgramCacheKey = () => key+'_'+NASAL_VISIBILITY_ID;
  material.userData.foundationNasalVisibility=NASAL_VISIBILITY_ID;
  material.needsUpdate=true;
}
