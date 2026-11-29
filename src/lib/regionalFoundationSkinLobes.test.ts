import * as THREE from 'three';
import {describe,expect,it} from 'vitest';
import {foundationDetailShaders,FOUNDATION_DETAIL_ID} from './regionalFoundationDetail';
import {nasalVisibilityShaders,NASAL_VISIBILITY_ID} from './regionalFoundationNasalVisibility';
import {installFoundationSkinLobes,patchFoundationSkinLobes,SKIN_LOBES_ID} from './regionalFoundationSkinLobes';

const KEY=FOUNDATION_DETAIL_ID+'_'+NASAL_VISIBILITY_ID;
function shaderFixture(){
  const p=foundationDetailShaders(THREE.ShaderLib.physical.vertexShader,THREE.ShaderLib.physical.fragmentShader);
  const n=p&&nasalVisibilityShaders(p.vertex,p.fragment);
  if(!n)throw Error('Missing fixture dependencies');
  return n;
}
function fixture(){
  const root=new THREE.Group(),material=new THREE.MeshPhysicalMaterial({vertexColors:true});
  material.name='BF_DonorSkin_PBR_V2';
  material.normalMap=new THREE.Texture();
  material.map=new THREE.Texture();material.map.name='BF_V11_OriginalPigmentDetail';
  material.roughnessMap=new THREE.Texture();material.roughnessMap.name='BF_V11_OriginalRoughness';
  material.userData.foundationDetail=FOUNDATION_DETAIL_ID;
  material.userData.foundationNasalVisibility=NASAL_VISIBILITY_ID;
  material.customProgramCacheKey=()=>KEY;
  const uniform={value:7};
  material.onBeforeCompile=shader=>{
    const f=shaderFixture();shader.fragmentShader=f.fragment;shader.vertexShader=f.vertex;
    shader.uniforms.bfOriginalProbe=uniform;
  };
  const meshes=[['BF_Foundation_Skin',41476],['BF_Foundation_TorsoSkin',6870]].map(([name,n])=>{
    const g=new THREE.BufferGeometry(),count=Number(n);
    for(const [a,w]of [['position',3],['bfV15Rest',3],['bfV15Normal',3],['bf31OccA',4],['bf31OccB',4],['bf31OccC',2]] as const)
      g.setAttribute(a,new THREE.BufferAttribute(new Float32Array(count*w),w));
    const m=new THREE.SkinnedMesh(g,material);m.name=String(name);root.add(m);return m;
  });
  return {root,material,meshes,uniform,dispose(){for(const m of meshes)m.geometry.dispose();material.map?.dispose();material.normalMap?.dispose();material.roughnessMap?.dispose();material.dispose();}};
}
describe('V38 bounded skin direct-specular lobes',()=>{
  it('patches the complete V15/V31 shader, preserving previous diffuse and attenuation lines',()=>{
    const f=shaderFixture().fragment,p=patchFoundationSkinLobes(f);
    expect(p).toContain(SKIN_LOBES_ID);expect(p).toContain('specularBRDF = mix(specularBRDF,bfV38Specular,bfV38Weight)');
    expect(p).toContain('mix(0.12000,0.46000,bfV38Oil)');
    expect(p).toContain('mix(0.54000,0.35000,bfV38Oil)');
    expect(p).toContain('0.65*bfUnresolved');expect(p).toContain('+geometryRoughness');
    expect(p).toContain('1.0-0.92*max(bfLip,bfLid)');
    expect(p).toContain('reflectedLight.directSpecular += irradiance * specularBRDF * material.multiScatteringCompensation;');
    for(const line of f.split('\n').filter(l=>l.includes('bfDiffuse=')||l.includes('reflectedLight.directDiffuse +=')||l.includes('vec3 irradiance = bf31Vis')||l.includes('reflectedLight.indirectSpecular*=')||l.includes('reflectedLight.indirectDiffuse*=')))expect(p).toContain(line);
  });
  it('rejects duplicate and incomplete shader anchors',()=>{
    const f=shaderFixture().fragment;
    expect(()=>patchFoundationSkinLobes('')).toThrow('contract');
    expect(()=>patchFoundationSkinLobes(f.replace('#include <lights_fragment_begin>',''))).toThrow('contract');
    expect(()=>patchFoundationSkinLobes(f+'\n#include <lights_fragment_begin>')).toThrow('contract');
    expect(()=>patchFoundationSkinLobes(patchFoundationSkinLobes(f))).toThrow('contract');
    expect(()=>patchFoundationSkinLobes(f.replace(NASAL_VISIBILITY_ID,'MISSING'))).toThrow('contract');
  });
  it('composes on the shared material without replacing any original geometry, texture or uniforms',()=>{
    const x=fixture();
    try{
      const {root,material,meshes,uniform}=x,original=meshes.map(m=>Object.values(m.geometry.attributes));
      const textures=[material.map,material.normalMap,material.roughnessMap];
      installFoundationSkinLobes(root);
      expect(material.customProgramCacheKey()).toBe(KEY+'_'+SKIN_LOBES_ID);
      expect(material.userData.foundationSkinLobes).toBe(SKIN_LOBES_ID);
      const shader={uniforms:{},vertexShader:'',fragmentShader:''} as Parameters<THREE.MeshPhysicalMaterial['onBeforeCompile']>[0];
      material.onBeforeCompile(shader,{} as THREE.WebGLRenderer);
      expect(shader.vertexShader).toBe(shaderFixture().vertex);
      expect(shader.fragmentShader).toBe(patchFoundationSkinLobes(shaderFixture().fragment));
      expect(shader.uniforms.bfOriginalProbe).toBe(uniform);
      for(let j=0;j<meshes.length;j++){expect(meshes[j].material).toBe(material);Object.values(meshes[j].geometry.attributes).forEach((a,i)=>expect(a).toBe(original[j][i]));}
      expect([material.map,material.normalMap,material.roughnessMap]).toEqual(textures);
      expect(()=>installFoundationSkinLobes(root)).toThrow('material');
    }finally{x.dispose();}
  });
  it('rejects incompatible material and layout before mutation',()=>{
    const x=fixture();
    try{
      const original=x.material.onBeforeCompile;
      x.material.clearcoat=.2;expect(()=>installFoundationSkinLobes(x.root)).toThrow('material');x.material.clearcoat=0;
      x.meshes[1].geometry.deleteAttribute('bf31OccC');expect(()=>installFoundationSkinLobes(x.root)).toThrow('layout');
      expect(x.material.onBeforeCompile).toBe(original);expect(x.material.customProgramCacheKey()).toBe(KEY);
      expect(x.material.userData.foundationSkinLobes).toBeUndefined();
    }finally{x.dispose();}
  });
  it('rejects material sharing outside the intended two meshes',()=>{
    const x=fixture(),g=new THREE.BufferGeometry(),extra=new THREE.Mesh(g,x.material);x.root.add(extra);
    try{expect(()=>installFoundationSkinLobes(x.root)).toThrow('Shared');expect(x.material.customProgramCacheKey()).toBe(KEY);}
    finally{g.dispose();x.dispose();}
  });
});