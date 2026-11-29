import * as THREE from 'three';
import {describe,expect,it} from 'vitest';
import {projectScalpUndercoat,normalizeScalpDensity,bakeScalpChannel,patchScalpUndercoatShader,installFoundationScalpUndercoat} from './regionalFoundationScalpUndercoat';

function fixture(){
  const p=new Float32Array(2*36),ix=new Uint16Array(60);
  for(let j=0;j<2;j++)for(let k=0;k<6;k++){
    const i=12*j+2*k;
    for(let a=0;a<2;a++)p.set([.014+j*.03+(a-.5)*.001,1.66+k*.0006,.045+k*.002],3*(i+a));
    if(k<5)ix.set([i,i+2,i+1,i+1,i+2,i+3],j*30+k*6);
  }
  return {p,ix};
}
describe('V36 scalp undercoat',()=>{
  it('projects the crown continuously and rejects invalid points',()=>{
    expect(projectScalpUndercoat(0,1.68,.04)).toEqual([.5,.5]);
    const a=projectScalpUndercoat(.05,1.63,.04),b=projectScalpUndercoat(-.05,1.63,.04);
    expect(a[0]+b[0]).toBeCloseTo(1,12);expect(a[1]).toBe(.5);expect(b[1]).toBe(.5);
    expect(()=>projectScalpUndercoat(NaN,1.63,.04)).toThrow('coordinate');
    expect(()=>projectScalpUndercoat(.001,1.4,.04)).toThrow('chart');
  });
  it('removes constant density and retains local contrast',()=>{
    const a=new Float32Array(25).fill(.25),b=a.slice();b[12]=.9;
    expect(normalizeScalpDensity(a,5,1).every(x=>x===128)).toBe(true);
    const r=normalizeScalpDensity(b,5,1);expect(r[12]).toBeGreaterThan(220);expect(r[11]).toBeLessThan(128);expect(r[0]).toBe(128);
    expect(()=>normalizeScalpDensity(b,4,1)).toThrow('density');
    b[0]=NaN;expect(()=>normalizeScalpDensity(b,5,1)).toThrow('density');
  });
  it('bakes deterministic root-guided channels without mutating geometry',()=>{
    const {p,ix}=fixture(),pp=p.slice(),ii=ix.slice();
    const a=bakeScalpChannel(p,ix,0,512),b=bakeScalpChannel(p,ix,0,512),c=bakeScalpChannel(p,ix,1,512);
    expect(a.roots).toBe(2);expect(a.strokes).toBe(80);expect(a.bytes.length).toBe(512*512);
    expect(a.bytes.every((v,i)=>v===b.bytes[i])).toBe(true);
    expect(a.bytes.some((v,i)=>v!==c.bytes[i])).toBe(true);
    expect(a.bytes.some(v=>v>128)&&a.bytes.some(v=>v<128)).toBe(true);
    expect(p).toEqual(pp);expect(ix).toEqual(ii);
  });
  it('rejects malformed, unordered and degenerate root guides',()=>{
    const {p,ix}=fixture();
    expect(()=>bakeScalpChannel(p,ix,3,512)).toThrow('field');
    expect(()=>bakeScalpChannel(p,ix,0,256)).toThrow('field');
    const bad=ix.slice();bad.set(ix.subarray(30,60),0);bad.set(ix.subarray(0,30),30);expect(()=>bakeScalpChannel(p,bad,0,512)).toThrow('order');
    const crossed=ix.slice();crossed[1]=12;expect(()=>bakeScalpChannel(p,crossed,0,512)).toThrow('topology');
    const duplicate=ix.slice();duplicate.set(ix.subarray(0,30),30);expect(()=>bakeScalpChannel(p,duplicate,0,512)).toThrow('order');
    const zero=p.slice();zero.set(zero.subarray(0,6),12);
    expect(()=>bakeScalpChannel(zero,ix,0,512)).toThrow('Degenerate');
  });
  it('patches one shader anchor, preserving alpha, and rejects unexpected mesh scope',()=>{
    const f='#include <map_fragment>',r=patchScalpUndercoatShader(f);
    expect(r).toContain('diffuseColor.rgb*=');
    expect(r).not.toContain('diffuseColor.a');
    expect(()=>patchScalpUndercoatShader(f+f)).toThrow('anchor');
    expect(()=>patchScalpUndercoatShader(r)).toThrow('anchor');
    expect(()=>installFoundationScalpUndercoat(new THREE.Group())).toThrow('scope');
  });
});