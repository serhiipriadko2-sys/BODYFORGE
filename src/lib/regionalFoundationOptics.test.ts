import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { eyeContactShaders, EYE_CONTACT_ID } from './regionalFoundationEyeContact';
import { eyeAngles, foundationEyeUV } from './regionalFoundationEyes';
import { EYE_OPTICS_ID, eyeOpticsShaders, installFoundationEyeOptics, projectFoundationIris } from './regionalFoundationOptics';
import { disposeThreeTree } from './threeResources';

const centers={L:[.03285256233707197,1.5736949323426284,.12137868255708062],R:[-.032891018510595865,1.5736949772644446,.12137791736987691]} as const;
const shader=(m:THREE.MeshPhysicalMaterial)=>{
  const s={vertexShader:THREE.ShaderLib.physical.vertexShader,fragmentShader:THREE.ShaderLib.physical.fragmentShader,uniforms:{}} as Parameters<typeof m.onBeforeCompile>[0];
  m.onBeforeCompile(s,{} as THREE.WebGLRenderer);return s;
};
function root(shared=true){
  const source=new THREE.Group(),bones=Array.from({length:19},(_,i)=>{const b=new THREE.Bone();b.name=i===12?'head':'joint_'+i;source.add(b);return b;});
  const skeleton=new THREE.Skeleton(bones);
  function material(){
    const m=new THREE.MeshPhysicalMaterial();m.name='BF_Sclera_V2';m.map=new THREE.Texture();m.map.name='BF_V8_OriginalEyePigment';
    m.userData.foundationEyeContact=EYE_CONTACT_ID;m.customProgramCacheKey=()=>EYE_CONTACT_ID;
    m.onBeforeCompile=s=>{const p=eyeContactShaders(s.vertexShader,s.fragmentShader);if(!p)throw Error('fixture shader');s.vertexShader=p.vertex;s.fragmentShader=p.fragment;};
    return m;
  }
  const a=material(),b=shared?a:material(),meshes=(['L','R'] as const).map((side,i)=>{
    const g=new THREE.BufferGeometry(),p=new Float32Array(578*3),uv=new Float32Array(578*2),j=new Uint16Array(578*4),w=new Float32Array(578*4);
    const [pitch,yaw]=eyeAngles(side,0),q=new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1,0,0),THREE.MathUtils.degToRad(pitch)).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0,1,0),THREE.MathUtils.degToRad(yaw)));
    for(let k=0;k<578;k++){
      const theta=.01+(k%17)*.055,phi=k*.21,r=.011735;
      const v=new THREE.Vector3(r*Math.sin(theta)*Math.cos(phi),r*Math.sin(theta)*Math.sin(phi),r*Math.cos(theta));
      uv.set(foundationEyeUV(v.x,v.y,v.z),k*2);p.set(v.applyQuaternion(q).add(new THREE.Vector3(...centers[side])).toArray(),k*3);
      j[4*k]=12;w[4*k]=1;
    }
    g.setAttribute('position',new THREE.BufferAttribute(p,3));g.setAttribute('uv',new THREE.BufferAttribute(uv,2));g.setAttribute('skinIndex',new THREE.BufferAttribute(j,4));g.setAttribute('skinWeight',new THREE.BufferAttribute(w,4));g.setIndex(new THREE.BufferAttribute(new Uint16Array(3264),1));
    const mesh=new THREE.SkinnedMesh(g,i?b:a);mesh.name='BF_Foundation_Eye_'+side;source.add(mesh);mesh.bind(skeleton);return mesh;
  });
  return {source,meshes,materials:[a,b]};
}
describe('V29 bounded virtual eye optics',()=>{
  it('keeps the aligned optical pole and sclera fixed and mirrors oblique rays',()=>{
    expect(projectFoundationIris([0,0,11.73486],[0,0,1])).toEqual([.5,.5]);
    const a=projectFoundationIris([0,0,11.73486],[.6,0,.8]),b=projectFoundationIris([0,0,11.73486],[-.6,0,.8]);
    expect(a[0]).toBeLessThan(.5);expect(b[0]).toBeGreaterThan(.5);expect(a[0]+b[0]).toBeCloseTo(1,12);expect(a[1]).toBe(.5);expect(b[1]).toBe(.5);
    for(const dir of [[0,0,1],[1,0,0],[-1,0,0]] as const)expect(projectFoundationIris([9,0,8],dir,[.61,.62])).toEqual([.61,.62]);
    expect(()=>projectFoundationIris([0,0,0],[0,0,1])).toThrow();
    expect(()=>projectFoundationIris([0,0,12],[0,0,0])).toThrow();
    expect(()=>projectFoundationIris([0,NaN,12],[0,0,1])).toThrow();
  });
  it('is finite, bounded and continuous across the limbus over sampled view angles',()=>{
    const r=11.73486,iris=THREE.MathUtils.degToRad(26.5);
    let samples=0,transitions=0;
    for(let az=-180;az<=180;az+=15)for(let view=-85;view<=85;view+=5){
      const a=THREE.MathUtils.degToRad(az),b=THREE.MathUtils.degToRad(view),v=[Math.sin(b),0,Math.cos(b)] as const;
      let previous: number[]|undefined;
      for(let k=0;k<=180;k++){
        const t=iris*k/150,p=[r*Math.sin(t)*Math.cos(a),r*Math.sin(t)*Math.sin(a),r*Math.cos(t)] as const;
        const uv=projectFoundationIris(p,v);
        // Avoid allocating hundreds of thousands of matcher objects in this
        // dense numerical sweep; preserve every original predicate and bound.
        if(!uv.every(x=>Number.isFinite(x)&&x>=0&&x<=1))
          throw Error(`Invalid iris UV at az=${az}, view=${view}, sample=${k}: ${uv}`);
        samples++;
        if(previous){
          const jump=Math.hypot(uv[0]-previous[0],uv[1]-previous[1]);
          if(!(jump<.005))throw Error(`Iris discontinuity at az=${az}, view=${view}, sample=${k}: ${jump}`);
          transitions++;
        }
        previous=uv;
      }
    }
    expect(samples).toBe(158375);
    expect(transitions).toBe(157500);
  });
  it('patches only the pinned contact shader, preserves shading chunks and fails on anchor drift',()=>{
    const v=THREE.ShaderLib.physical.vertexShader,f=THREE.ShaderLib.physical.fragmentShader,c=eyeContactShaders(v,f)!;
    expect(eyeOpticsShaders(v,f)).toBeUndefined();
    const p=eyeOpticsShaders(c.vertex,c.fragment)!;
    expect(p.vertex).toContain(EYE_OPTICS_ID);expect(p.fragment).toContain('bf29T=refract');expect(p.fragment).toContain('bfV20Aperture');
    expect(p.fragment).toContain('#include <normal_fragment_maps>');expect(p.fragment).toContain('#include <lights_physical_fragment>');
    expect(eyeOpticsShaders(p.vertex,p.fragment)).toBeUndefined();
    expect(eyeOpticsShaders(c.vertex,c.fragment.replace('#include <map_fragment>',''))).toBeUndefined();
    expect(eyeOpticsShaders(c.vertex,c.fragment,'bad chunk')).toBeUndefined();
  });
  it('preserves geometry and contact shader, shares gaze only within one root, clamps and resets',()=>{
    const a=root(false),b=root();
    try{
      const positions=a.meshes.map(m=>m.geometry.getAttribute('position').array),copies=positions.map(p=>p.slice());
      const ar=installFoundationEyeOptics(a.source),br=installFoundationEyeOptics(b.source),as=shader(a.materials[0]),at=shader(a.materials[1]),bs=shader(b.materials[0]);
      expect(as.uniforms.bf29Gaze).toBe(at.uniforms.bf29Gaze);expect(as.uniforms.bf29Gaze).not.toBe(bs.uniforms.bf29Gaze);
      expect(as.fragmentShader).toContain('bfV20Blink');expect(a.materials[0].customProgramCacheKey()).toBe(EYE_CONTACT_ID+'_'+EYE_OPTICS_ID);
      for(const [input,output] of [[.5,.5],[2,1],[-2,-1],[NaN,0]]){ar.pose(input);expect(as.uniforms.bf29Gaze.value).toBe(output);expect(bs.uniforms.bf29Gaze.value).toBe(0);}
      ar.pose(.9);br.pose(-.5);ar.reset();expect(as.uniforms.bf29Gaze.value).toBe(0);expect(bs.uniforms.bf29Gaze.value).toBe(-.5);
      expect(a.meshes.every((m,i)=>m.geometry.getAttribute('position').array===positions[i])).toBe(true);
      expect(positions.every((p,i)=>p.every((x,j)=>x===copies[i][j]))).toBe(true);
      expect(()=>installFoundationEyeOptics(a.source)).toThrow('scope');
    }finally{disposeThreeTree(a.source);disposeThreeTree(b.source);}
  });
  it('rejects shared non-eye materials, wrong neutral registration and nonrigid weights before patching',()=>{
    for(const bad of ['shared','uv','weights']){
      const r=root();try{
        if(bad==='shared')r.source.add(new THREE.Mesh(new THREE.BufferGeometry(),r.materials[0]));
        if(bad==='uv')r.meshes[0].geometry.getAttribute('uv').setX(0,.1);
        if(bad==='weights')r.meshes[0].geometry.getAttribute('skinWeight').setX(0,.5);
        expect(()=>installFoundationEyeOptics(r.source)).toThrow();
        expect(r.materials.every(m=>m.userData.foundationEyeOptics===undefined)).toBe(true);
      }finally{disposeThreeTree(r.source);}
    }
  });
});
