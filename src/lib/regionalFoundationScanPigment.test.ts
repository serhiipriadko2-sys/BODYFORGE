import * as THREE from 'three';
import {deflateSync} from 'node:zlib';
import {describe,expect,it} from 'vitest';
import {foundationDetailShaders,FOUNDATION_DETAIL_ID} from './regionalFoundationDetail';
import {nasalVisibilityShaders,NASAL_VISIBILITY_ID} from './regionalFoundationNasalVisibility';
import {patchFoundationSkinLobes,SKIN_LOBES_ID} from './regionalFoundationSkinLobes';
import {SCAN_PIGMENT_ID,SCAN_PIGMENT_BYTES,inflateScanPigmentExact,decodeScanPigment,createScanPigmentTexture,patchFoundationScanPigment,installFoundationScanPigment} from './regionalFoundationScanPigment';

const baseKey=FOUNDATION_DETAIL_ID+'_'+NASAL_VISIBILITY_ID+'_'+SKIN_LOBES_ID;
function shaderFixture(){
  const p=foundationDetailShaders(THREE.ShaderLib.physical.vertexShader,THREE.ShaderLib.physical.fragmentShader);
  const n=p&&nasalVisibilityShaders(p.vertex,p.fragment);
  if(!n)throw Error('Missing fixture dependencies');
  return {vertex:n.vertex,fragment:patchFoundationSkinLobes(n.fragment)};
}
function fixture(){
  const root=new THREE.Group(),material=new THREE.MeshPhysicalMaterial();
  material.name='BF_DonorSkin_PBR_V2';material.customProgramCacheKey=()=>baseKey;
  material.userData.foundationDetail=FOUNDATION_DETAIL_ID;material.userData.foundationNasalVisibility=NASAL_VISIBILITY_ID;
  material.userData.foundationSkinLobes=SKIN_LOBES_ID;
  const oldUniform={value:7};
  material.onBeforeCompile=shader=>{const f=shaderFixture();shader.fragmentShader=f.fragment;shader.vertexShader=f.vertex;shader.uniforms.old=oldUniform;};
  const meshes=[['BF_Foundation_Skin',41476],['BF_Foundation_TorsoSkin',6870]].map(([name,n])=>{
    const g=new THREE.BufferGeometry();
    for(const k of ['position','bfV15Rest','bfV15Normal'])g.setAttribute(k,new THREE.BufferAttribute(new Float32Array(Number(n)*3),3));
    const mesh=new THREE.SkinnedMesh(g,material);mesh.name=String(name);root.add(mesh);return mesh;
  });
  return {root,material,meshes,oldUniform};
}
describe('V39 scan-derived pigment',()=>{
  it('decodes bounded deflate and rejects corrupt, short or overflowing data',async()=>{
    const bytes=Uint8Array.from({length:4096},(_,i)=>(i*31)%251);
    const z=new Uint8Array(deflateSync(bytes)).buffer;
    expect(await inflateScanPigmentExact(z,4096)).toEqual(bytes);
    await expect(inflateScanPigmentExact(z,4095)).rejects.toThrow('overflow');
    await expect(inflateScanPigmentExact(z,4097)).rejects.toThrow('length mismatch');
    await expect(inflateScanPigmentExact(z,0)).rejects.toThrow('bounds');
    await expect(inflateScanPigmentExact(new Uint8Array([0,1,2]).buffer,4096)).rejects.toThrow();
    await expect(decodeScanPigment(z)).rejects.toThrow('compressed length');
  });
  it('creates one linear RGBA atlas and rejects wrong allocations',()=>{
    const data=new Uint8Array(SCAN_PIGMENT_BYTES),t=createScanPigmentTexture(data);
    try{
      expect(t.image.data).toBe(data);expect(t.image.width).toBe(640);expect(t.image.height).toBe(2128);
      expect(t.colorSpace).toBe(THREE.NoColorSpace);expect(t.format).toBe(THREE.RGBAFormat);
      expect(t.generateMipmaps).toBe(true);expect(t.wrapS).toBe(THREE.ClampToEdgeWrapping);
      expect(()=>createScanPigmentTexture(new Uint8Array(32))).toThrow('pixels');
      expect(()=>createScanPigmentTexture(new Uint8Array(SCAN_PIGMENT_BYTES+1).subarray(1))).toThrow('pixels');
    }finally{t.dispose();}
  });
  it('modifies only diffuse colour after prior skin shaders, with bounded rest-space scope',()=>{
    const f=shaderFixture().fragment,p=patchFoundationScanPigment(f);
    expect(p).toContain(SCAN_PIGMENT_ID);expect(p).toContain('vBfV15Rest');
    expect(p).toContain('textureGrad(bf39Atlas');expect(p).toContain('diffuseColor.rgb*=');
    expect(p).not.toContain('diffuseColor.a*=');
    for(const l of f.split('\n').filter(l=>l.includes('specularBRDF')||l.includes('bf31Vis')||l.includes('bfV38Weight')))expect(p).toContain(l);
    expect(()=>patchFoundationScanPigment(p)).toThrow('contract');
    expect(()=>patchFoundationScanPigment(f.replace(SKIN_LOBES_ID,'MISSING'))).toThrow('contract');
    expect(()=>patchFoundationScanPigment(f+'\n#include <color_fragment>')).toThrow('contract');
  });
  it('preserves geometry and earlier uniforms, disposing its one atlas exactly once',()=>{
    const {root,material,meshes,oldUniform}=fixture(),data=new Uint8Array(SCAN_PIGMENT_BYTES);
    const attributes=meshes.map(m=>Object.values(m.geometry.attributes));
    installFoundationScanPigment(root,data);
    const shader={uniforms:{},vertexShader:'',fragmentShader:''} as Parameters<THREE.MeshPhysicalMaterial['onBeforeCompile']>[0];
    material.onBeforeCompile(shader,{} as THREE.WebGLRenderer);
    expect(shader.vertexShader).toBe(shaderFixture().vertex);
    expect(shader.uniforms.old).toBe(oldUniform);
    const tex=shader.uniforms.bf39Atlas.value as THREE.DataTexture;
    expect(tex.image.data).toBe(data);expect(material.customProgramCacheKey()).toBe(baseKey+'_'+SCAN_PIGMENT_ID);
    for(let i=0;i<meshes.length;i++)Object.values(meshes[i].geometry.attributes).forEach((a,j)=>expect(a).toBe(attributes[i][j]));
    let disposals=0;tex.addEventListener('dispose',()=>disposals++);
    material.dispose();material.dispose();expect(disposals).toBe(1);
    meshes.forEach(m=>m.geometry.dispose());
  });
  it('rejects foreign sharing and incomplete geometry before mutation',()=>{
    const {root,material,meshes}=fixture(),g=new THREE.BufferGeometry(),extra=new THREE.Mesh(g,material);
    const data=new Uint8Array(SCAN_PIGMENT_BYTES);root.add(extra);
    try{
      expect(()=>installFoundationScanPigment(root,data)).toThrow('Shared');
      root.remove(extra);meshes[1].geometry.deleteAttribute('bfV15Rest');
      expect(()=>installFoundationScanPigment(root,data)).toThrow('layout');
      expect(material.customProgramCacheKey()).toBe(baseKey);
    }finally{material.dispose();g.dispose();meshes.forEach(m=>m.geometry.dispose());}
  });
});