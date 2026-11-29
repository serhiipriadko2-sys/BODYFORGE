import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { decodeNasalVisibility, installNasalVisibility, nasalVisibilityShaders, NASAL_VISIBILITY_ID } from './regionalFoundationNasalVisibility';
import { foundationDetailShaders, FOUNDATION_DETAIL_ID, DETAIL_REST } from './regionalFoundationDetail';
import type { SparseFields, SparsePart } from './zoneMorphRuntime';

function fixture() {
  const part: SparsePart = {name:'BF_Foundation_Skin',vertices:41476,positionSha256:'de74cfe31458b17f28b096300d4ce319a294c16f997f297b934e725b7d0668ff',channels:[]};
  const fields: SparseFields = {data:new DataView(new ArrayBuffer(28)),parts:[part]};
  const bytes=new ArrayBuffer(628*56), v=new DataView(bytes), rest=new Float32Array(41476*3);
  const blink=Uint32Array.from({length:2285},(_,i)=>2000+i), extras=Uint32Array.from({length:48},(_,i)=>5000+i);
  for(let i=0;i<628;i++) {
    const id=i+100,off=i*56;
    rest.set([.01,1.535,.15],id*3);
    v.setFloat32(off,id,true);
    for(let k=0;k<3;k++)v.setFloat32(off+4+4*k,rest[id*3+k],true);
    for(let k=0;k<10;k++)v.setFloat32(off+16+4*k,k===0?.45:(k-4)*.1,true);
  }
  return {part,fields,bytes,v,rest,blink,extras};
}
const decode=(x:ReturnType<typeof fixture>)=>decodeNasalVisibility(x.bytes,x.fields,x.part,x.rest,x.blink,x.extras);
function scene(x:ReturnType<typeof fixture>) {
  const root=new THREE.Group(), material=new THREE.MeshPhysicalMaterial();
  material.name='BF_DonorSkin_PBR_V2';material.userData.foundationDetail=FOUNDATION_DETAIL_ID;
  const bones=Array.from({length:19},(_,i)=>{const b=new THREE.Bone();b.name=i===12?'head':'joint'+i;return b;});
  const skeleton=new THREE.Skeleton(bones);
  for(const [name,count]of [['BF_Foundation_Skin',41476],['BF_Foundation_TorsoSkin',6870]] as const) {
    const g=new THREE.BufferGeometry(),p=name==='BF_Foundation_Skin'?x.rest.slice():new Float32Array(count*3);
    g.setAttribute('position',new THREE.BufferAttribute(p,3));g.setAttribute(DETAIL_REST,new THREE.BufferAttribute(p.slice(),3));
    const j=new Uint16Array(count*4),w=new Float32Array(count*4);
    for(let i=0;i<count;i++){j[i*4]=12;w[i*4]=1;}
    g.setAttribute('skinIndex',new THREE.BufferAttribute(j,4));g.setAttribute('skinWeight',new THREE.BufferAttribute(w,4));
    const m=new THREE.SkinnedMesh(g,material);m.name=name;m.bind(skeleton,new THREE.Matrix4());root.add(m);
  }
  const install=()=>installNasalVisibility(root,x.fields,x.part,x.rest,x.blink,x.extras,x.bytes);
  const skin=root.children[0] as THREE.SkinnedMesh,torso=root.children[1] as THREE.SkinnedMesh;
  return {root,skin,torso,material,install};
}
describe('V31 nasal visibility',()=>{
  it('decodes the exact sparse scope and leaves immutable inputs untouched',()=>{
    const x=fixture(),before=x.rest.slice(),copy=x.bytes.slice(0),d=decode(x);
    expect(d.ids.length).toBe(628);expect(d.ids[0]).toBe(100);expect(d.ids[627]).toBe(727);
    expect(d.values.length).toBe(6280);expect(d.values[0]).toBe(Math.fround(.45));
    expect(before.every((v,i)=>v===x.rest[i])).toBe(true);
    expect(new Uint8Array(copy).every((v,i)=>v===new Uint8Array(x.bytes)[i])).toBe(true);
  });
  it('rejects malformed, unordered, protected or out-of-envelope input',()=>{
    const mutations=[
      (x:ReturnType<typeof fixture>)=>x.v.setFloat32(0,100.5,true),
      (x:ReturnType<typeof fixture>)=>x.v.setFloat32(56,100,true),
      (x:ReturnType<typeof fixture>)=>x.v.setFloat32(16,NaN,true),
      (x:ReturnType<typeof fixture>)=>x.v.setFloat32(16,.71,true),
      (x:ReturnType<typeof fixture>)=>x.v.setFloat32(20,2.1,true),
      (x:ReturnType<typeof fixture>)=>x.rest[301]=1.530,
      (x:ReturnType<typeof fixture>)=>x.blink[0]=100,
      (x:ReturnType<typeof fixture>)=>x.extras[0]=100,
      (x:ReturnType<typeof fixture>)=>{x.fields.data.setUint32(0,100,true);x.part.channels.push({key:'BUILD_LEAN',offset:0,count:1});}
    ];
    for(const mutate of mutations){const x=fixture();mutate(x);expect(()=>decode(x)).toThrow();}
    const x=fixture();expect(()=>decodeNasalVisibility(x.bytes.slice(4),x.fields,x.part,x.rest,x.blink,x.extras)).toThrow('scope');
  });
  it('patches both diffuse branches and ambient without duplicate or shifted anchors',()=>{
    const base=foundationDetailShaders(THREE.ShaderLib.physical.vertexShader,THREE.ShaderLib.physical.fragmentShader)!;
    const patch=nasalVisibilityShaders(base.vertex,base.fragment)!;
    expect(patch.vertex).toContain(NASAL_VISIBILITY_ID);expect(patch.fragment).toContain('bfDiffuse=bf31Vis*directLight.color');
    expect(patch.fragment).toContain('irradiance = bf31Vis * dotNL * directLight.color');
    expect(patch.fragment).toContain('reflectedLight.indirectDiffuse*=bf31Ambient');
    expect(patch.fragment).toContain('1.0-0.85*occ');
    expect(nasalVisibilityShaders(patch.vertex,patch.fragment)).toBeUndefined();
    expect(nasalVisibilityShaders(base.vertex,base.fragment.replace('vec3 bfDiffuse=','vec3 other='))).toBeUndefined();
    expect(nasalVisibilityShaders(base.vertex.replace('#include <project_vertex>',''),base.fragment)).toBeUndefined();
  });
  it('installs only on the rigid shared scope, retains all original attributes and zero torso coefficients',()=>{
    const x=fixture(),s=scene(x),g=s.skin.geometry;
    const before=Object.fromEntries(Object.entries(g.attributes).map(([k,a])=>[k,a.array.slice()]));
    try{
      s.install();
      expect(s.material.userData.foundationNasalVisibility).toBe(NASAL_VISIBILITY_ID);
      for(const [k,a]of Object.entries(before))expect(a.every((v,i)=>v===g.getAttribute(k).array[i])).toBe(true);
      const a=g.getAttribute('bf31OccA');expect(a.getX(100)).toBe(Math.fround(.45));expect(a.getX(99)).toBe(0);
      for(const k of ['bf31OccA','bf31OccB','bf31OccC'])expect(s.torso.geometry.getAttribute(k).array.every(v=>v===0)).toBe(true);
      expect(()=>s.install()).toThrow('scope');
    }finally{s.skin.geometry.dispose();s.torso.geometry.dispose();s.material.dispose();}
  });
  it('rejects nonrigid or unexpectedly shared material before mutation',()=>{
    const x=fixture(),s=scene(x);
    s.skin.geometry.getAttribute('skinIndex').setX(100,11);
    expect(()=>s.install()).toThrow('Nonrigid');expect(s.skin.geometry.hasAttribute('bf31OccA')).toBe(false);
    s.skin.geometry.getAttribute('skinIndex').setX(100,12);
    const extra=new THREE.Mesh(new THREE.BufferGeometry(),s.material);s.root.add(extra);
    expect(()=>s.install()).toThrow('outside scope');expect(s.torso.geometry.hasAttribute('bf31OccA')).toBe(false);
    extra.geometry.dispose();s.skin.geometry.dispose();s.torso.geometry.dispose();s.material.dispose();
  });
});
