import * as THREE from 'three';
import type { HairStyle } from './avatarLook';
import { projectScalpUndercoat } from './regionalFoundationScalpUndercoat';

export const SCALP_PACKED_ID='BF_V37_ScalpPacked';
const STYLES=['buzz','crop','swept'] as const;
const VERTICES=[27564,27456,27252] as const;
const ROOTS=[2239,2213,2199] as const;
export const SCALP_PLANE_SIZE=1024;
const PLANE=SCALP_PLANE_SIZE*SCALP_PLANE_SIZE;
export const SCALP_PACKED_BYTES=3*PLANE;
const PACKED_SHA='555f6d89756908bd49dd9b6e67341ae1a1f92824f41f315cff0d580677193864';

/** Native zlib/deflate decompression with exact bounded output.
 * The review loader independently pins the compressed input before decoding. */
export async function inflateScalpExact(input:ArrayBuffer,expected:number):Promise<Uint8Array<ArrayBuffer>>{
  if(!(input instanceof ArrayBuffer)||!input.byteLength||input.byteLength>SCALP_PACKED_BYTES||
     !Number.isSafeInteger(expected)||expected<1||expected>SCALP_PACKED_BYTES)
    throw Error('Invalid scalp compressed bounds');
  if(typeof DecompressionStream!=='function')throw Error('Scalp decompression unavailable');
  const reader=new Blob([input]).stream().pipeThrough(new DecompressionStream('deflate')).getReader();
  const out=new Uint8Array(expected);
  let offset=0,done=false;
  try{
    while(true){
      const r=await reader.read();
      if(r.done){done=true;break;}
      if(!(r.value instanceof Uint8Array)||r.value.length>expected-offset)throw Error('Scalp decompression overflow');
      out.set(r.value,offset);offset+=r.value.length;
    }
    if(offset!==expected)throw Error('Scalp decompression length mismatch');
    return out;
  }finally{
    if(!done)await reader.cancel().catch(()=>{});
    reader.releaseLock();
  }
}

export async function decodePackedScalp(input:ArrayBuffer):Promise<Uint8Array<ArrayBuffer>>{
  if(input.byteLength!==1081661)throw Error('Invalid V37 compressed length');
  const data=await inflateScalpExact(input,SCALP_PACKED_BYTES);
  const digest=await crypto.subtle.digest('SHA-256',data);
  const hash=Array.from(new Uint8Array(digest),x=>x.toString(16).padStart(2,'0')).join('');
  if(hash!==PACKED_SHA)throw Error('V37 decoded scalp integrity failure');
  return data;
}

export interface PackedScalpTexture {
  texture:THREE.DataTexture;
  select(style:HairStyle):void;
}

/** All three immutable source planes share the decoded CPU allocation.
 * Only one R8 texture and its mipmaps are allocated per figure on the GPU.
 * Repeated selection of the current haircut does not trigger an upload. */
export function createPackedScalpTexture(data:Uint8Array<ArrayBuffer>):PackedScalpTexture{
  if(!(data instanceof Uint8Array)||data.byteLength!==SCALP_PACKED_BYTES||
     !(data.buffer instanceof ArrayBuffer)||data.byteOffset!==0||data.buffer.byteLength!==SCALP_PACKED_BYTES)
    throw Error('Invalid V37 scalp planes');
  const planes=STYLES.map((_,k)=>data.subarray(k*PLANE,(k+1)*PLANE));
  let selected=1;
  const texture=new THREE.DataTexture(planes[selected],SCALP_PLANE_SIZE,SCALP_PLANE_SIZE,THREE.RedFormat,THREE.UnsignedByteType);
  texture.name=SCALP_PACKED_ID;texture.colorSpace=THREE.NoColorSpace;
  texture.magFilter=THREE.LinearFilter;texture.minFilter=THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps=true;texture.needsUpdate=true;
  return {texture,select(style){
    const k=STYLES.indexOf(style);
    if(k<0)throw Error('Invalid V37 haircut');
    if(k===selected)return;
    texture.image.data=planes[k];selected=k;texture.needsUpdate=true;
  }};
}

export function patchPackedScalpShader(fragment:string):string{
  const anchor='#include <map_fragment>';
  if(fragment.split(anchor).length!==2||fragment.includes('bfPackedCoat'))throw Error('V37 scalp shader anchor changed');
  return fragment.replace(anchor,
    'float bfPackedCoat=texture2D(map,vMapUv).r; diffuseColor.rgb*=max(0.20,1.30-1.10*bfPackedCoat);');
}

/** Install only into the validated V33/V35 donor scalp and pinned guides.
 * V36 remains unchanged. V37 consumes the independently verified V36 pixels;
 * no change to physical coordinates, alpha, normals, topology or rig. */
export function installPackedScalpUndercoat(source:THREE.Group,data:Uint8Array<ArrayBuffer>):Pick<PackedScalpTexture,'select'>{
  const cap=source.getObjectByName('BF_Foundation_Scalp');
  if(!(cap instanceof THREE.SkinnedMesh)||!(cap.material instanceof THREE.MeshPhysicalMaterial)||
     cap.material.name!=='BF_V14_ScalpCoverage'||cap.material.map||!cap.material.transparent||
     cap.material.depthWrite||!cap.material.vertexColors||!cap.material.forceSinglePass||
     cap.material.onBeforeCompile!==THREE.Material.prototype.onBeforeCompile||
     cap.material.customProgramCacheKey!==THREE.Material.prototype.customProgramCacheKey||
     cap.geometry.getAttribute('uv')||cap.skeleton.bones.length!==19||cap.skeleton.bones[12]?.name!=='head')
    throw Error('Invalid V37 scalp scope');
  const g=cap.geometry,p=g.getAttribute('position'),color=g.getAttribute('color'),material=cap.material;
  if(!(p instanceof THREE.BufferAttribute)||!(p.array instanceof Float32Array)||p.count!==2719||p.itemSize!==3||
     color?.count!==p.count||color.itemSize!==4||g.index?.count!==14967)
    throw Error('Invalid V37 scalp layout');
  let owners=0,materials=0;
  source.traverse(m=>{if(m instanceof THREE.Mesh){
    if(m.geometry===g)owners++;
    if(m.material===material||(Array.isArray(m.material)&&m.material.includes(material)))materials++;
  }});
  if(owners!==1||materials!==1)throw Error('Shared V37 scalp resource');
  STYLES.forEach((style,k)=>{
    const m=source.getObjectByName('BF_Foundation_Hair_'+style);
    if(!(m instanceof THREE.SkinnedMesh)||!(m.material instanceof THREE.MeshPhysicalMaterial)||
       m.material.name!=='BF_V14_HairCards'||m.skeleton!==cap.skeleton||
       m.geometry.userData.foundationHairline!=='BF_V33_Hairline')throw Error('Invalid V37 guide scope');
    const p=m.geometry.getAttribute('position'),ix=m.geometry.index;
    if(!(p instanceof THREE.BufferAttribute)||!(p.array instanceof Float32Array)||p.count!==VERTICES[k]||
       p.itemSize!==3||!ix||!(ix.array instanceof Uint16Array)||ix.count!==ROOTS[k]*30)
      throw Error('Invalid V37 guide layout');
  });
  const uv=new Float32Array(p.count*2);
  for(let i=0;i<p.count;i++)uv.set(projectScalpUndercoat(p.getX(i),p.getY(i),p.getZ(i)),2*i);
  const {texture,select}=createPackedScalpTexture(data);
  g.setAttribute('uv',new THREE.BufferAttribute(uv,2));
  material.map=texture;
  material.onBeforeCompile=shader=>{shader.fragmentShader=patchPackedScalpShader(shader.fragmentShader);};
  material.customProgramCacheKey=()=>SCALP_PACKED_ID;
  material.userData.foundationScalpUndercoat=SCALP_PACKED_ID;
  material.needsUpdate=true;
  return {select};
}
