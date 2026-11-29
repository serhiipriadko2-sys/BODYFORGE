import * as THREE from 'three';
import {describe,expect,it} from 'vitest';
import {fiberMinimumWidth,writeFiberAcross,patchFiberCoverageShader,installFoundationFiberCoverage,FIBER_COVERAGE_ID,FIBER_ACROSS_ATTRIBUTE} from './regionalFoundationFiberCoverage';

function fixture(){
  const source=new THREE.Group(),bones=Array.from({length:19},(_,i)=>{const b=new THREE.Bone();b.name=i===12?'head':'b'+i;return b;});
  const skeleton=new THREE.Skeleton(bones);
  const meshes=['Brows','Lashes'].map((name,k)=>{
    const count=k===0?12480:3420,g=new THREE.BufferGeometry(),p=new Float32Array(count*3),uv=new Float32Array(count*2),si=new Uint16Array(count*4),sw=new Float32Array(count*4);
    for(let i=0;i<count;i++){
      p.set([.03+(i%2)*.00008,1.58+Math.floor(i%12/2)*.0008,.13],i*3);
      uv.set([i%2,Math.floor(i%12/2)/5],i*2);si[i*4]=12;sw[i*4]=1;
    }
    const index=new Uint16Array(count/12*30);
    for(let j=0;j<count/12;j++)for(let k=0;k<5;k++){const a=j*12+k*2;index.set([a,a+1,a+2,a+1,a+3,a+2],j*30+k*6);}
    g.setAttribute('position',new THREE.BufferAttribute(p,3));
    g.setAttribute('uv',new THREE.BufferAttribute(uv,2));
    g.setAttribute('skinIndex',new THREE.BufferAttribute(si,4));
    g.setAttribute('skinWeight',new THREE.BufferAttribute(sw,4));g.setIndex(new THREE.BufferAttribute(index,1));
    const mesh=new THREE.SkinnedMesh(g,new THREE.MeshPhysicalMaterial({vertexColors:true,side:THREE.DoubleSide}));
    mesh.name='BF_Foundation_'+name;source.add(mesh);mesh.bind(skeleton,new THREE.Matrix4());return mesh;
  });
  return {source,meshes,dispose(){for(const m of meshes){m.geometry.dispose();(m.material as THREE.Material).dispose()}skeleton.dispose()}};
}
describe('V35 fiber coverage',()=>{
  it('uses the measured sample-dependent width',()=>{
    expect(fiberMinimumWidth(4)).toBe(.8);expect(fiberMinimumWidth(8)).toBe(.8);
    for(const n of [0,1,2,NaN,Infinity,-1])expect(fiberMinimumWidth(n)).toBe(1.25);
  });
  it('writes opposite vectors and rejects invalid widths or aliases',()=>{
    const p=new Float32Array([0,0,0,.0001,.00002,0]),o=new Float32Array(6),original=p.slice();
    writeFiberAcross(p,o);
    expect(o[0]).toBe(p[3]);expect(o[1]).toBe(p[4]);expect(o[3]).toBe(-o[0]);expect(o[4]).toBe(-o[1]);expect(p).toEqual(original);
    expect(()=>writeFiberAcross(p,p)).toThrow('arrays');expect(()=>writeFiberAcross(p,new Float32Array(3))).toThrow('arrays');
    expect(()=>writeFiberAcross(new Float32Array(6),o)).toThrow('width');
    expect(()=>writeFiberAcross(new Float32Array([0,0,0,.001,0,0]),o)).toThrow('width');
  });
  it('patches exactly one vertex and fragment anchor',()=>{
    const v='#include <project_vertex>',f='#include <alphatest_fragment>',s=patchFiberCoverageShader(v,f);
    expect(s.vertex).toContain('bfFiberOther');expect(s.vertex).toContain('12.0');expect(s.fragment).toContain('diffuseColor.a *=');
    expect(()=>patchFiberCoverageShader(v+v,f)).toThrow('anchors');expect(()=>patchFiberCoverageShader(v,'')).toThrow('anchors');
    expect(()=>patchFiberCoverageShader(s.vertex,s.fragment)).toThrow('anchors');
  });
  it('preserves physical geometry and refreshes changed pairs before rendering',()=>{
    const {source,meshes,dispose}=fixture();
    try{
      const positions=meshes.map(m=>m.geometry.getAttribute('position').array.slice()),indices=meshes.map(m=>m.geometry.index!.array.slice());
      const rig=installFoundationFiberCoverage(source);
      for(let j=0;j<2;j++){
        const m=meshes[j],g=m.geometry,a=g.getAttribute(FIBER_ACROSS_ATTRIBUTE),mat=m.material as THREE.MeshPhysicalMaterial;
        expect(g.getAttribute('position').array).toEqual(positions[j]);expect(g.index!.array).toEqual(indices[j]);
        expect(a.count).toBe(g.getAttribute('position').count);expect(mat.transparent).toBe(true);expect(mat.depthWrite).toBe(false);expect(mat.forceSinglePass).toBe(true);
        expect(mat.customProgramCacheKey()).toBe(FIBER_COVERAGE_ID);
      }
      const g=meshes[1].geometry,p=g.getAttribute('position') as THREE.BufferAttribute,a=g.getAttribute(FIBER_ACROSS_ATTRIBUTE) as THREE.BufferAttribute;
      const before=a.version;rig.refresh();expect(a.version).toBe(before);
      p.setX(1,p.getX(1)+.00001);p.needsUpdate=true;rig.refresh();
      expect(a.version).toBe(before+1);expect(a.getX(0)).toBeCloseTo(p.getX(1)-p.getX(0),9);expect(a.getX(1)).toBe(-a.getX(0));
      rig.refresh();expect(a.version).toBe(before+1);
    }finally{dispose();}
  });
  it('fails before changing either mesh if a second mesh is incompatible',()=>{
    const {source,meshes,dispose}=fixture();
    try{
      const m=meshes[1],g=m.geometry,sw=g.getAttribute('skinWeight');sw.setX(0,.5);
      expect(()=>installFoundationFiberCoverage(source)).toThrow('binding');
      for(const mesh of meshes){expect(mesh.geometry.getAttribute(FIBER_ACROSS_ATTRIBUTE)).toBeUndefined();expect((mesh.material as THREE.Material).transparent).toBe(false);}
    }finally{dispose();}
  });
});