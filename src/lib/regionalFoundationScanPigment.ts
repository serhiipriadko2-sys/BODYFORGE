import * as THREE from 'three';
import { SKIN_LOBES_ID, patchFoundationSkinLobes } from './regionalFoundationSkinLobes';
import { foundationDetailShaders, FOUNDATION_DETAIL_ID } from './regionalFoundationDetail';
import { nasalVisibilityShaders, NASAL_VISIBILITY_ID } from './regionalFoundationNasalVisibility';

export const SCAN_PIGMENT_ID='BF_V39_ScanPigment';
export const SCAN_PIGMENT_WIDTH=640;
export const SCAN_PIGMENT_HEIGHT=2128;
export const SCAN_PIGMENT_BYTES=SCAN_PIGMENT_WIDTH*SCAN_PIGMENT_HEIGHT*4;
const COMPRESSED_BYTES=2591823;
const RAW_SHA='60f2ce1d650867611fffe565073416fffb2b2ed9d2b21abcfc6ba6fce0f6ee0b';
const BASE_KEY=FOUNDATION_DETAIL_ID+'_'+NASAL_VISIBILITY_ID+'_'+SKIN_LOBES_ID;

/** Local-only scan-derived pigment, not calibrated albedo.
 * Body scan by Artec 3D: https://www.artec3d.com/3d-models/body-scan
 * Archive CC BY 3.0 / source page CC BY 4.0: release review required.
 * No raw donor mesh, iris or facial geometry is substituted at runtime. */
export async function inflateScanPigmentExact(input:ArrayBuffer,expected:number):Promise<Uint8Array<ArrayBuffer>>{
  if(!(input instanceof ArrayBuffer)||!input.byteLength||input.byteLength>SCAN_PIGMENT_BYTES||
     !Number.isSafeInteger(expected)||expected<1||expected>SCAN_PIGMENT_BYTES)
    throw Error('Invalid V39 compressed bounds');
  if(typeof DecompressionStream!=='function')throw Error('V39 decompression unavailable');
  const reader=new Blob([input]).stream().pipeThrough(new DecompressionStream('deflate')).getReader();
  const out=new Uint8Array(expected);
  let offset=0,done=false;
  try{
    while(true){
      const r=await reader.read();
      if(r.done){done=true;break;}
      if(!(r.value instanceof Uint8Array)||r.value.length>expected-offset)throw Error('V39 pigment overflow');
      out.set(r.value,offset);offset+=r.value.length;
    }
    if(offset!==expected)throw Error('V39 pigment length mismatch');
    return out;
  }finally{
    if(!done)await reader.cancel().catch(()=>{});
    reader.releaseLock();
  }
}
export async function decodeScanPigment(input:ArrayBuffer):Promise<Uint8Array<ArrayBuffer>>{
  if(input.byteLength!==COMPRESSED_BYTES)throw Error('Invalid V39 pigment compressed length');
  const data=await inflateScanPigmentExact(input,SCAN_PIGMENT_BYTES);
  const digest=await crypto.subtle.digest('SHA-256',data);
  const hash=Array.from(new Uint8Array(digest),x=>x.toString(16).padStart(2,'0')).join('');
  if(hash!==RAW_SHA)throw Error('V39 pigment integrity failure');
  return data;
}

export const SCAN_PIGMENT_FRAGMENT=String.raw`
vec3 bf39P=vBfV15Rest;
vec3 bf39N=normalize(vBfV15Normal);
vec2 bf39Face=vec2((bf39P.x+0.105)/0.210,(1.695-bf39P.y)/0.285);
vec2 bf39Torso=vec2((bf39P.x+0.29)/0.58,(1.44-bf39P.y)/0.54);
vec2 bf39Fdx=dFdx(bf39Face)*vec2(1.0,800.0/2128.0),bf39Fdy=dFdy(bf39Face)*vec2(1.0,800.0/2128.0);
vec2 bf39Tdx=dFdx(bf39Torso)*vec2(1.0,640.0/2128.0),bf39Tdy=dFdy(bf39Torso)*vec2(1.0,640.0/2128.0);
if(bf39P.y>1.410 && bf39P.y<1.695 && abs(bf39P.x)<0.105 && bf39N.z>0.04){
  vec4 bf39S=textureGrad(bf39Atlas,vec2(bf39Face.x,(8.0+800.0*bf39Face.y)/2128.0),bf39Fdx,bf39Fdy);
  float bf39A=0.86*bf39S.a*smoothstep(0.04,0.40,bf39N.z);
  diffuseColor.rgb*=mix(vec3(1.0),1.65*bf39S.rgb,bf39A);
}
if(bf39P.y>0.90 && bf39P.y<1.44 && abs(bf39P.x)<0.29 && abs(bf39N.z)>0.06){
  float bf39Offset=bf39N.z>0.0?824.0:1480.0;
  vec4 bf39S=textureGrad(bf39Atlas,vec2(bf39Torso.x,(bf39Offset+640.0*bf39Torso.y)/2128.0),bf39Tdx,bf39Tdy);
  float bf39A=0.95*bf39S.a*smoothstep(0.06,0.40,abs(bf39N.z));
  diffuseColor.rgb*=mix(vec3(1.0),1.65*bf39S.rgb,bf39A);
}`.trim();
export function patchFoundationScanPigment(fragment:string):string{
  const anchor='#include <color_fragment>';
  if(![FOUNDATION_DETAIL_ID,NASAL_VISIBILITY_ID,SKIN_LOBES_ID].every(k=>fragment.includes(k))||
     fragment.includes(SCAN_PIGMENT_ID)||fragment.includes('bf39Atlas')||fragment.split(anchor).length!==2)
    throw Error('V39 pigment shader contract changed');
  return '// '+SCAN_PIGMENT_ID+'\nuniform sampler2D bf39Atlas;\n'+fragment.replace(anchor,anchor+'\n'+SCAN_PIGMENT_FRAGMENT);
}
export function createScanPigmentTexture(data:Uint8Array<ArrayBuffer>):THREE.DataTexture{
  if(!(data instanceof Uint8Array)||!(data.buffer instanceof ArrayBuffer)||data.byteOffset!==0||
     data.byteLength!==SCAN_PIGMENT_BYTES||data.buffer.byteLength!==SCAN_PIGMENT_BYTES)
    throw Error('Invalid V39 pigment pixels');
  const texture=new THREE.DataTexture(data,SCAN_PIGMENT_WIDTH,SCAN_PIGMENT_HEIGHT,THREE.RGBAFormat,THREE.UnsignedByteType);
  texture.name=SCAN_PIGMENT_ID;texture.colorSpace=THREE.NoColorSpace;
  texture.wrapS=texture.wrapT=THREE.ClampToEdgeWrapping;texture.magFilter=THREE.LinearFilter;
  texture.minFilter=THREE.LinearMipmapLinearFilter;texture.generateMipmaps=true;
  texture.premultiplyAlpha=false;texture.needsUpdate=true;
  return texture;
}
/** Apply only to the V38 shared skin material. Preserve all geometry, rig,
 * previous shaders, normal maps and all saved appearance/progression fields. */
export function installFoundationScanPigment(source:THREE.Group,data:Uint8Array<ArrayBuffer>):void{
  const face=source.getObjectByName('BF_Foundation_Skin'),torso=source.getObjectByName('BF_Foundation_TorsoSkin');
  if(!(face instanceof THREE.SkinnedMesh)||!(torso instanceof THREE.SkinnedMesh)||
     !(face.material instanceof THREE.MeshPhysicalMaterial)||face.material!==torso.material)
    throw Error('Invalid V39 pigment scope');
  const m=face.material;
  if(m.name!=='BF_DonorSkin_PBR_V2'||m.customProgramCacheKey()!==BASE_KEY||
     m.userData.foundationDetail!==FOUNDATION_DETAIL_ID||m.userData.foundationNasalVisibility!==NASAL_VISIBILITY_ID||
     m.userData.foundationSkinLobes!==SKIN_LOBES_ID||m.userData.foundationScanPigment!==undefined)
    throw Error('Invalid V39 pigment material');
  for(const [mesh,n] of [[face,41476],[torso,6870]] as const){
    const g=mesh.geometry;
    if(g.getAttribute('position')?.count!==n||
       g.getAttribute('bfV15Rest')?.count!==n||g.getAttribute('bfV15Rest')?.itemSize!==3||
       g.getAttribute('bfV15Normal')?.count!==n||g.getAttribute('bfV15Normal')?.itemSize!==3)
      throw Error('Invalid V39 pigment layout');
  }
  let owners=0;
  source.traverse(o=>{if(o instanceof THREE.Mesh&&(o.material===m||(Array.isArray(o.material)&&o.material.includes(m)))){
    if(o!==face&&o!==torso)throw Error('Shared V39 pigment material');
    owners++;
  }});
  if(owners!==2)throw Error('Invalid V39 pigment ownership');
  const detail=foundationDetailShaders(THREE.ShaderLib.physical.vertexShader,THREE.ShaderLib.physical.fragmentShader);
  const nasal=detail&&nasalVisibilityShaders(detail.vertex,detail.fragment);
  if(!nasal)throw Error('Invalid V39 pigment dependencies');
  patchFoundationScanPigment(patchFoundationSkinLobes(nasal.fragment));
  const texture=createScanPigmentTexture(data),original=m.onBeforeCompile;
  const release=()=>{m.removeEventListener('dispose',release);texture.dispose();};
  m.addEventListener('dispose',release);
  m.onBeforeCompile=function(shader,renderer){
    original.call(this,shader,renderer);
    shader.fragmentShader=patchFoundationScanPigment(shader.fragmentShader);
    shader.uniforms.bf39Atlas={value:texture};
  };
  m.customProgramCacheKey=()=>BASE_KEY+'_'+SCAN_PIGMENT_ID;
  m.userData.foundationScanPigment=SCAN_PIGMENT_ID;m.needsUpdate=true;
}
