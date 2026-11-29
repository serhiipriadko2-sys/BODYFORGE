import * as THREE from 'three';
import { FOUNDATION_DETAIL_ID, foundationDetailShaders } from './regionalFoundationDetail';
import { NASAL_VISIBILITY_ID, nasalVisibilityShaders } from './regionalFoundationNasalVisibility';

export const SKIN_LOBES_ID='BF_V38_SkinLobes';
const BASE_KEY=FOUNDATION_DETAIL_ID+'_'+NASAL_VISIBILITY_ID;
const SPEC='vec3 specularBRDF = BRDF_GGX( directLight.direction, geometryViewDir, geometryNormal, material );';
const LIGHTS='#include <lights_fragment_begin>';
const DECLARATIONS='float bfV38Weight; float bfV38Tight;\n';
const SETUP=[
  'float bfV38Face=smoothstep(1.465,1.490,bfY)*(1.0-smoothstep(1.635,1.665,bfY))*smoothstep(0.085,0.120,bfZ);',
  'float bfV38Nose=bfV15Bell(bfX,0.0,0.021)*bfV15Bell(bfY,1.546,0.023)*smoothstep(0.120,0.145,bfZ);',
  'float bfV38Forehead=bfV15Bell(bfX,0.0,0.054)*bfV15Bell(bfY,1.611,0.027);',
  'float bfV38Chin=bfV15Bell(bfX,0.0,0.025)*bfV15Bell(bfY,1.479,0.015);',
  'float bfV38Oil=clamp(0.95*bfV38Nose+0.67*bfV38Forehead+0.55*bfV38Chin,0.0,1.0);',
  'bfV38Weight=bfV38Face*(1.0-0.92*max(bfLip,bfLid))*mix(0.12000,0.46000,bfV38Oil);',
  'float bfV38Raw=mix(0.54000,0.35000,bfV38Oil);',
  'bfV38Tight=min(material.roughness,clamp(pow(pow(bfV38Raw,4.0)+0.65*bfUnresolved,0.25)+geometryRoughness,0.30,1.0));',
  LIGHTS
].join('\n');
const MIX=SPEC+'\n'+[
  'if (bfV38Weight > 0.0 && bfV38Tight < material.roughness) {',
  ' PhysicalMaterial bfV38Material = material;',
  ' bfV38Material.roughness = bfV38Tight;',
  ' vec3 bfV38Specular = BRDF_GGX(directLight.direction,geometryViewDir,geometryNormal,bfV38Material);',
  ' specularBRDF = mix(specularBRDF,bfV38Specular,bfV38Weight);',
  '}'
].join('\n');

/** Bounded, face-only mixture of the existing direct GGX lobe and a narrower
 * lobe. Inspired by spatially varying skin reflectance measurements and dual
 * lobe skin shaders; weights are artistic parameters, not measured sebum.
 * Both lobes use the existing normal, F0, visibility and light attenuation.
 * Preserve diffuse, angular diffusion, indirect IBL and existing multiscatter
 * factor. The narrow lobe retains filtered slope variance + macro AA.
 * This is not a spatial BSSRDF or a separately calibrated second BRDF. */
export function patchFoundationSkinLobes(fragment:string):string{
  if(!fragment.includes(FOUNDATION_DETAIL_ID)||!fragment.includes(NASAL_VISIBILITY_ID)||
     fragment.includes(SKIN_LOBES_ID)||fragment.includes('bfV38Weight')||
     ![SPEC,LIGHTS,'float bfUnresolved=','float bfLip=','float bfStrength=','float bf31Vis='].every(a=>fragment.split(a).length===2))
    throw Error('V38 skin lobe shader contract changed');
  return '// '+SKIN_LOBES_ID+'\n'+DECLARATIONS+fragment.replace(SPEC,MIX).replace(LIGHTS,SETUP);
}

/** No new attributes, textures, material instances or geometry writes.
 * Compose after V15 scan gradients and V31/V32 nasal visibility. Both skin
 * meshes deliberately share one material; no other mesh may share it. */
export function installFoundationSkinLobes(source:THREE.Group):void{
  const face=source.getObjectByName('BF_Foundation_Skin'),torso=source.getObjectByName('BF_Foundation_TorsoSkin');
  if(!(face instanceof THREE.SkinnedMesh)||!(torso instanceof THREE.SkinnedMesh)||
     !(face.material instanceof THREE.MeshPhysicalMaterial)||face.material!==torso.material)
    throw Error('Invalid V38 skin scope');
  const material=face.material;
  if(material.name!=='BF_DonorSkin_PBR_V2'||material.customProgramCacheKey()!==BASE_KEY||
     material.userData.foundationDetail!==FOUNDATION_DETAIL_ID||
     material.userData.foundationNasalVisibility!==NASAL_VISIBILITY_ID||
     material.userData.foundationSkinLobes!==undefined||
     material.metalness!==0||material.clearcoat!==0||material.sheen!==0||material.transmission!==0||
     material.anisotropy!==0||material.iridescence!==0||material.transparent||
     material.opacity!==1||!material.vertexColors||!material.normalMap||
     material.map?.name!=='BF_V11_OriginalPigmentDetail'||material.roughnessMap?.name!=='BF_V11_OriginalRoughness')
    throw Error('Invalid V38 skin material');
  for(const [mesh,n] of [[face,41476],[torso,6870]] as const){
    const g=mesh.geometry;
    if(g.getAttribute('position')?.count!==n||
       g.getAttribute('bfV15Rest')?.count!==n||g.getAttribute('bfV15Rest')?.itemSize!==3||
       g.getAttribute('bfV15Normal')?.count!==n||g.getAttribute('bfV15Normal')?.itemSize!==3||
       g.getAttribute('bf31OccA')?.count!==n||g.getAttribute('bf31OccA')?.itemSize!==4||
       g.getAttribute('bf31OccB')?.count!==n||g.getAttribute('bf31OccB')?.itemSize!==4||
       g.getAttribute('bf31OccC')?.count!==n||g.getAttribute('bf31OccC')?.itemSize!==2)
      throw Error('Invalid V38 skin layout');
  }
  let owners=0;
  source.traverse(m=>{
    if(m instanceof THREE.Mesh&&(m.material===material||(Array.isArray(m.material)&&m.material.includes(material)))){
      if(m!==face&&m!==torso)throw Error('Shared V38 skin material');
      owners++;
    }
  });
  if(owners!==2)throw Error('Invalid V38 skin ownership');
  const detail=foundationDetailShaders(THREE.ShaderLib.physical.vertexShader,THREE.ShaderLib.physical.fragmentShader);
  const nasal=detail&&nasalVisibilityShaders(detail.vertex,detail.fragment);
  if(!nasal)throw Error('Invalid V38 shader dependencies');
  patchFoundationSkinLobes(nasal.fragment);
  const original=material.onBeforeCompile;
  material.onBeforeCompile=function(shader,renderer){
    original.call(this,shader,renderer);
    shader.fragmentShader=patchFoundationSkinLobes(shader.fragmentShader);
  };
  material.customProgramCacheKey=()=>BASE_KEY+'_'+SKIN_LOBES_ID;
  material.userData.foundationSkinLobes=SKIN_LOBES_ID;
  material.needsUpdate=true;
}
