import {describe,expect,it} from 'vitest';
import * as THREE from 'three';
import {hairlineOffsetMm,selectHairlineCards,installFoundationHairline} from './regionalFoundationHairline';

function fixture(edges:number[][]){
  const p=new Float32Array(edges.length*36),ix=new Uint16Array(edges.length*30);
  for(let j=0;j<edges.length;j++){
    for(let k=0;k<12;k++)p.set([0,1.626+edges[j][k]/1000,.13],j*36+k*3);
    for(let k=0;k<5;k++){const a=j*12+k*2;ix.set([a,a+1,a+2,a+1,a+3,a+2],j*30+k*6);}
  }
  return {p,ix};
}
const card=(x:number)=>Array(12).fill(x);
describe('V33 measured hairline index subset',()=>{
  it('uses the pinned scalp line in millimetres',()=>{
    expect(hairlineOffsetMm(0,1.626,.13)).toBeCloseTo(0,8);
    expect(hairlineOffsetMm(0,1.630,.13)).toBeCloseTo(4,8);
    expect(()=>hairlineOffsetMm(NaN,1.6,.1)).toThrow('Nonfinite');
  });
  it('removes whole cards, preserves winding and leaves input arrays unchanged',()=>{
    const bad=card(8);bad[11]=-1.5;
    const {p,ix}=fixture([card(8),bad,card(-.9),card(10)]);
    const pp=p.slice(),ii=ix.slice(),r=selectHairlineCards(p,ix);
    expect(r.kept).toBe(2);expect(r.removed).toBe(2);
    expect(Array.from(r.index)).toEqual([...ix.slice(0,30),...ix.slice(90,120)]);
    expect(p).toEqual(pp);expect(ix).toEqual(ii);
    expect(selectHairlineCards(p,ix).index).toEqual(r.index);
  });
  it('retains the fully covered crown and rejects malformed data',()=>{
    const {p,ix}=fixture([card(8),card(12)]);
    expect(selectHairlineCards(p,ix).index).toEqual(ix);
    expect(()=>selectHairlineCards(p.slice(1),ix)).toThrow('layout');
    const invalid=ix.slice();invalid[0]=12;expect(()=>selectHairlineCards(p,invalid)).toThrow('card index');
    const dup=ix.slice();dup[0]=dup[1];expect(()=>selectHairlineCards(p,dup)).toThrow('card index');
    p[1]=Infinity;expect(()=>selectHairlineCards(p,ix)).toThrow('Nonfinite');
    const a=fixture([card(-4)]);expect(()=>selectHairlineCards(a.p,a.ix)).toThrow('Empty');
  });
  it('fails closed on an unexpected scene',()=>{
    const source=new THREE.Group(),g=new THREE.BufferGeometry(),m=new THREE.MeshPhysicalMaterial();
    const mesh=new THREE.Mesh(g,m);mesh.name='BF_Foundation_Hair_buzz';source.add(mesh);
    expect(()=>installFoundationHairline(source)).toThrow('scope');
    expect(g.index).toBeNull();expect(g.userData.foundationHairline).toBeUndefined();
    g.dispose();m.dispose();
  });
});
