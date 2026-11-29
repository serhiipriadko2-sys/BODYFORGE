import * as THREE from 'three';
import { EYE_PITCH_DEG, EYE_GAZE_DEG, EYE_IRIS_DEG, eyeAngles, foundationEyeUV } from './regionalFoundationEyes';
import { EYE_CONTACT_ID, eyeContactShaders } from './regionalFoundationEyeContact';

export const EYE_OPTICS_ID = 'BF_V29_EyeOptics';
// Fitted pivots from the pinned V8 donor. Units: metres in geometry,
// millimetres in the virtual optical model. No vertex displacement.
const CENTERS = {
  L: [0.03285256233707197, 1.5736949323426284, 0.12137868255708062],
  R: [-0.032891018510595865, 1.5736949772644446, 0.12137791736987691],
} as const;
const RADIUS = 11.73486;
const CORNEA_RADIUS = 7.8;
const CHAMBER_DEPTH = 3.10;
const ETA = 1 / 1.336;
const IRIS = THREE.MathUtils.degToRad(EYE_IRIS_DEG);
const UV_SCALE = .49 / THREE.MathUtils.degToRad(110);
const decimal = (n: number) => n.toFixed(12);
const clampGaze = (gaze: number) => Number.isFinite(gaze) ? THREE.MathUtils.clamp(gaze, -1, 1) : 0;
const smooth = (a: number, b: number, v: number) => THREE.MathUtils.smoothstep(v, a, b);
type Triple = readonly [number, number, number];
type UV = [number, number];

function refractVector(incident: THREE.Vector3, normal: THREE.Vector3): THREE.Vector3 {
  const d = normal.dot(incident);
  const k = 1 - ETA * ETA * (1 - d * d);
  if (k < 0) return new THREE.Vector3();
  return incident.clone().multiplyScalar(ETA).addScaledVector(normal, -(ETA * d + Math.sqrt(k)));
}
const rim = RADIUS * Math.sin(IRIS);
const rimCap = Math.sqrt(CORNEA_RADIUS ** 2 - rim ** 2);
const rimRay = refractVector(new THREE.Vector3(0, 0, -1), new THREE.Vector3(rim, 0, rimCap).normalize());
const REFERENCE = rim + rimRay.x * (CHAMBER_DEPTH - CORNEA_RADIUS + rimCap) / -rimRay.z;

/** CPU reference for the virtual single-interface optical approximation.
 * The iris plane and optical rim are not real geometry. The original
 * angular texture and limbus stay authoritative, with refraction faded
 * towards the rim. Camera-to-surface direction is evaluated in eye space.
 * This is not a physiological eye model or measured patient optics. */
export function projectFoundationIris(pointMm: Triple, toCamera: Triple, baseUv?: UV): UV {
  const p = new THREE.Vector3(...pointMm), v = new THREE.Vector3(...toCamera);
  if (![...pointMm, ...toCamera].every(Number.isFinite) || p.lengthSq() < 1e-8 || v.lengthSq() < 1e-8)
    throw Error('Invalid virtual eye ray');
  const base = baseUv ?? foundationEyeUV(p.x, p.y, p.z);
  if (base.some(x => !Number.isFinite(x) || x < 0 || x > 1)) throw Error('Invalid eye base UV');
  const rad = Math.hypot(p.x, p.y), theta = Math.atan2(rad, p.z), ratio = theta / IRIS;
  if (p.z <= 0 || ratio >= 1.12) return [...base];
  const uv = new THREE.Vector2(...base).lerp(
    new THREE.Vector2(p.x, p.y).multiplyScalar(UV_SCALE * theta / Math.max(rad, .00001)).addScalar(.5),
    1 - smooth(1.03, 1.12, ratio),
  );
  if (rad < 6 && ratio < 1.04) {
    const cap = Math.sqrt(Math.max(0, CORNEA_RADIUS ** 2 - rad ** 2));
    const normal = new THREE.Vector3(p.x, p.y, cap).normalize();
    const towards = v.normalize(), facing = normal.dot(towards);
    const t = refractVector(towards.clone().negate(), normal);
    const depth = Math.max(0, CHAMBER_DEPTH - CORNEA_RADIUS + cap);
    const hit = new THREE.Vector2(p.x, p.y).addScaledVector(new THREE.Vector2(t.x, t.y), depth / Math.max(.25, -t.z));
    const len = hit.length(), hitNorm = Math.min(.975, len / REFERENCE);
    const refracted = hit.multiplyScalar(UV_SCALE * IRIS * hitNorm / Math.max(len, .00001)).addScalar(.5);
    const weight = (1 - smooth(.70, .98, ratio)) * smooth(.05, .32, facing) * smooth(.25, .55, -t.z);
    uv.lerp(refracted, weight);
  }
  return uv.toArray();
}

export function eyeOpticsShaders(vertex: string, fragment: string, mapChunk = THREE.ShaderChunk.map_fragment):
  { vertex: string; fragment: string } | undefined {
  const project = '#include <project_vertex>', map = '#include <map_fragment>';
  if (vertex.includes(EYE_OPTICS_ID) || fragment.includes(EYE_OPTICS_ID) ||
      !vertex.includes(EYE_CONTACT_ID) || !fragment.includes(EYE_CONTACT_ID) ||
      vertex.split(project).length !== 2 || fragment.split(map).length !== 2 ||
      vertex.split('#include <skinnormal_vertex>').length !== 2 || mapChunk.split('vMapUv').length !== 2) return;
  const shared = 'varying vec3 vBf29EyeP;\nvarying mat3 vBf29EyeFrame;\n';
  const center = (side: 'L'|'R') => 'vec3(' + CENTERS[side].map(decimal).join(',') + ')';
  const vert = [
    'float bf29Side=step(position.x,0.0);',
    'vec3 bf29Center=mix(' + center('L') + ',' + center('R') + ',bf29Side);',
    'float bf29Yaw=radians(mix(-1.0,1.0,bf29Side)+' + decimal(EYE_GAZE_DEG) + '*clamp(bf29Gaze,-1.0,1.0));',
    'float bf29Pitch=radians(' + decimal(EYE_PITCH_DEG) + ');',
    'float bf29CY=cos(bf29Yaw),bf29SY=sin(bf29Yaw),bf29CP=cos(bf29Pitch),bf29SP=sin(bf29Pitch);',
    'mat3 bf29Q=mat3(1.0,0.0,0.0,0.0,bf29CP,bf29SP,0.0,-bf29SP,bf29CP)*mat3(bf29CY,0.0,-bf29SY,0.0,1.0,0.0,bf29SY,0.0,bf29CY);',
    'vBf29EyeP=transpose(bf29Q)*(position-bf29Center)*1000.0;',
    'mat3 bf29Frame=mat3(modelViewMatrix*skinMatrix)*bf29Q;',
    'vBf29EyeFrame=mat3(normalize(bf29Frame[0]),normalize(bf29Frame[1]),normalize(bf29Frame[2]));',
  ].join('\n');
  const frag = [
    'vec2 bf29Uv=vMapUv;',
    'float bf29Rad=length(vBf29EyeP.xy);',
    'float bf29Theta=atan(bf29Rad,vBf29EyeP.z);',
    'const float bf29Iris='+decimal(IRIS)+';',
    'const float bf29UvScale='+decimal(UV_SCALE)+';',
    'if(vBf29EyeP.z>0.0 && bf29Theta<bf29Iris*1.12){',
    '  float bf29Ratio=bf29Theta/bf29Iris;',
    '  vec2 bf29Analytic=vec2(0.5)+bf29UvScale*bf29Theta*vBf29EyeP.xy/max(bf29Rad,0.00001);',
    '  bf29Uv=mix(bf29Uv,bf29Analytic,1.0-smoothstep(1.03,1.12,bf29Ratio));',
    '  if(bf29Rad<6.0 && bf29Ratio<1.04){',
    '    const float bf29Rc='+decimal(CORNEA_RADIUS)+';',
    '    const float bf29Eta='+decimal(ETA)+';',
    '    float bf29Cap=sqrt(max(0.0,bf29Rc*bf29Rc-bf29Rad*bf29Rad));',
    '    vec3 bf29CorneaN=normalize(vec3(vBf29EyeP.xy,bf29Cap));',
    '    vec3 bf29ToCamera=normalize(transpose(vBf29EyeFrame)*(isOrthographic?vec3(0.0,0.0,1.0):vViewPosition));',
    '    float bf29Facing=dot(bf29CorneaN,bf29ToCamera);',
    '    vec3 bf29T=refract(-bf29ToCamera,bf29CorneaN,bf29Eta);',
    '    float bf29Depth=max(0.0,'+decimal(CHAMBER_DEPTH)+'-bf29Rc+bf29Cap);',
    '    vec2 bf29Hit=vBf29EyeP.xy+bf29Depth*bf29T.xy/max(0.25,-bf29T.z);',
    '    float bf29HitLen=length(bf29Hit);',
    '    float bf29HitNorm=min(0.975,bf29HitLen/'+decimal(REFERENCE)+');',
    '    vec2 bf29Refracted=vec2(0.5)+bf29UvScale*bf29Iris*bf29HitNorm*bf29Hit/max(bf29HitLen,0.00001);',
    '    float bf29Weight=(1.0-smoothstep(0.70,0.98,bf29Ratio))*smoothstep(0.05,0.32,bf29Facing)*smoothstep(0.25,0.55,-bf29T.z);',
    '    bf29Uv=mix(bf29Uv,bf29Refracted,bf29Weight);',
    '  }',
    '}',
  ].join('\n');
  return {
    vertex: '// '+EYE_OPTICS_ID+'\n'+shared+'uniform float bf29Gaze;\n'+vertex.replace(project, project+'\n'+vert),
    fragment: '// '+EYE_OPTICS_ID+'\n'+shared+fragment.replace(map, frag+'\n'+mapChunk.replace('vMapUv','bf29Uv')),
  };
}

export interface FoundationEyeOpticsRig { pose(gaze: number): void; reset(): void }

/** Attach only after the existing rigid-eye gaze and measured aperture rig.
 * No new textures, meshes, material instances, geometry attributes or paid
 * progression fields. One isolated gaze uniform per avatar root. */
export function installFoundationEyeOptics(source: THREE.Group): FoundationEyeOpticsRig {
  const probe = eyeContactShaders(THREE.ShaderLib.physical.vertexShader, THREE.ShaderLib.physical.fragmentShader);
  if (!probe || !eyeOpticsShaders(probe.vertex, probe.fragment)) throw Error('Eye optics shader contract changed');
  const axes = [new THREE.Vector3(1,0,0), new THREE.Vector3(0,1,0)] as const;
  const eyes = (['L','R'] as const).map(side => {
    const mesh = source.getObjectByName('BF_Foundation_Eye_'+side);
    if (!(mesh instanceof THREE.SkinnedMesh) || !(mesh.material instanceof THREE.MeshPhysicalMaterial) ||
        mesh.material.name !== 'BF_Sclera_V2' || mesh.material.map?.name !== 'BF_V8_OriginalEyePigment' ||
        mesh.material.userData.foundationEyeContact !== EYE_CONTACT_ID || mesh.material.userData.foundationEyeOptics !== undefined ||
        mesh.skeleton.bones.length !== 19 || mesh.skeleton.bones[12]?.name !== 'head' ||
        mesh.geometry.index?.count !== 3264) throw Error('Invalid eye optics scope');
    const g=mesh.geometry, p=g.getAttribute('position'), uv=g.getAttribute('uv'), j=g.getAttribute('skinIndex'), w=g.getAttribute('skinWeight');
    if (!p || !uv || !j || !w || p.count!==578 || p.itemSize!==3 || uv.count!==578 || uv.itemSize!==2 ||
        j.count!==578 || w.count!==578 || j.itemSize!==4 || w.itemSize!==4) throw Error('Invalid eye optics attributes');
    const c=new THREE.Vector3(...CENTERS[side]), [pitch,yaw]=eyeAngles(side,0);
    const inverse=new THREE.Quaternion().setFromAxisAngle(axes[0],THREE.MathUtils.degToRad(pitch))
      .multiply(new THREE.Quaternion().setFromAxisAngle(axes[1],THREE.MathUtils.degToRad(yaw))).invert();
    for(let i=0;i<p.count;i++){
      let total=0,bound=0;
      for(let k=0;k<4;k++){
        const a=w.getComponent(i,k),id=j.getComponent(i,k);
        if(!Number.isFinite(a)||a<0||!Number.isInteger(id)||id<0||id>=19)throw Error('Invalid eye optics weight');
        total+=a;if(id===12)bound+=a;
      }
      if(Math.abs(total-1)>1e-6||Math.abs(bound-1)>1e-6)throw Error('Nonrigid eye optics binding');
      const q=new THREE.Vector3(p.getX(i),p.getY(i),p.getZ(i)).sub(c).applyQuaternion(inverse);
      const r=q.length(), actualX=uv.getX(i), actualY=uv.getY(i);
      if(!Number.isFinite(r)||r<.0112||r>.0126||!Number.isFinite(actualX)||!Number.isFinite(actualY)||
         actualX<0||actualX>1||actualY<0||actualY>1)throw Error('Eye optics pivot mismatch');
      // Back pole has an intentionally arbitrary azimuth; only the visible
      // front hemisphere needs exact UV-to-gaze registration.
      if(q.z>0){
        const expected=foundationEyeUV(q.x,q.y,q.z);
        if(Math.hypot(actualX-expected[0],actualY-expected[1])>2e-5)throw Error('Eye optics neutral registration mismatch');
      }
    }
    return mesh;
  });
  const materials = new Set(eyes.map(m=>m.material as THREE.MeshPhysicalMaterial));
  source.traverse(m=>{if(m instanceof THREE.Mesh&&materials.has(m.material as THREE.MeshPhysicalMaterial)&&
    !eyes.includes(m as THREE.SkinnedMesh))throw Error('Shared eye optics material');});
  const gaze={value:0};
  for(const material of materials){
    const previous=material.onBeforeCompile, key=material.customProgramCacheKey.call(material);
    material.onBeforeCompile=function(shader,renderer){
      previous.call(this,shader,renderer);
      const patch=eyeOpticsShaders(shader.vertexShader,shader.fragmentShader);
      if(!patch)throw Error('Eye optics shader anchor changed');
      shader.vertexShader=patch.vertex;shader.fragmentShader=patch.fragment;shader.uniforms.bf29Gaze=gaze;
    };
    material.customProgramCacheKey=()=>key+'_'+EYE_OPTICS_ID;
    material.userData.foundationEyeOptics=EYE_OPTICS_ID;material.needsUpdate=true;
  }
  const pose=(g:number)=>{gaze.value=clampGaze(g);};
  return {pose,reset:()=>pose(0)};
}
