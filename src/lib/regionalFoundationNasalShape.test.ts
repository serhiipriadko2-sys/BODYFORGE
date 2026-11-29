import { describe, expect, it } from 'vitest';
import { repairNasalSill } from './regionalFoundationNasalShape';
import { decodeNasalVisibility } from './regionalFoundationNasalVisibility';
import type { SparseFields, SparsePart } from './zoneMorphRuntime';

function fixture() {
  const part: SparsePart = {name:'BF_Foundation_Skin',vertices:41476,positionSha256:'de74cfe31458b17f28b096300d4ce319a294c16f997f297b934e725b7d0668ff',channels:[]};
  const fields: SparseFields = {data:new DataView(new ArrayBuffer(28)),parts:[part]};
  const p=new Float32Array(41476*3),n=p.slice(),bytes=new ArrayBuffer(194*52),v=new DataView(bytes);
  const blink=Uint32Array.from({length:2285},(_,i)=>2000+i),extras=Uint32Array.from({length:48},(_,i)=>5000+i);
  for(let i=0;i<194;i++){
    const id=i+100,j=id*3,off=i*52;
    p.set([.009,1.532,.146],j);n.set([0,0,1],j);
    const row=[id,...p.subarray(j,j+3),...n.subarray(j,j+3),p[j],p[j+1],p[j+2]-.002,0,.1,Math.sqrt(.99)];
    row.forEach((v0,k)=>v.setFloat32(off+4*k,v0,true));
  }
  return{part,fields,p,n,bytes,v,blink,extras};
}
const apply=(x:ReturnType<typeof fixture>)=>repairNasalSill(x.fields,x.part,x.p,x.n,x.bytes,x.blink,x.extras);
const equal=(a:Float32Array,b:Float32Array)=>a.length===b.length&&a.every((v,i)=>v===b[i]);
describe('V32 nasal sill',()=>{
  it('recesses only the pinned posterior coordinates and normals',()=>{
    const x=fixture(),before=x.p.slice(),normal=x.n.slice();
    expect(apply(x)).toBe(194);
    for(let i=0;i<x.part.vertices;i++){
      const changed=i>=100&&i<294,j=i*3;
      expect(x.p[j]).toBe(before[j]);expect(x.p[j+1]).toBe(before[j+1]);
      expect(x.p[j+2]).toBe(changed?Math.fround(before[j+2]-.002):before[j+2]);
      if(!changed)expect(x.n.subarray(j,j+3).every((v,k)=>v===normal[j+k])).toBe(true);
    }
    expect(x.n[301]).toBe(Math.fround(.1));
  });
  it('rejects malformed, unordered, protected or out-of-envelope input before mutation',()=>{
    const mutations=[
      (x:ReturnType<typeof fixture>)=>x.v.setFloat32(193*52,100,true),
      (x:ReturnType<typeof fixture>)=>x.v.setFloat32(193*52+36,NaN,true),
      (x:ReturnType<typeof fixture>)=>x.v.setFloat32(193*52+36,.160,true),
      (x:ReturnType<typeof fixture>)=>x.v.setFloat32(193*52+36,.130,true),
      (x:ReturnType<typeof fixture>)=>x.v.setFloat32(193*52+28,.010,true),
      (x:ReturnType<typeof fixture>)=>x.v.setFloat32(193*52+48,-1,true),
      (x:ReturnType<typeof fixture>)=>x.p[293*3+2]=.147,
      (x:ReturnType<typeof fixture>)=>x.n[293*3+2]=.99,
      (x:ReturnType<typeof fixture>)=>x.blink[0]=293,
      (x:ReturnType<typeof fixture>)=>x.extras[0]=293,
      (x:ReturnType<typeof fixture>)=>{x.fields.data.setUint32(0,293,true);x.part.channels.push({key:'BUILD_LEAN',offset:0,count:1});}
    ];
    for(const mutate of mutations){const x=fixture();mutate(x);const p=x.p.slice(),n=x.n.slice();expect(()=>apply(x)).toThrow();expect(equal(x.p,p)).toBe(true);expect(equal(x.n,n)).toBe(true);}
  });
  it('rejects truncated or replayed fields',()=>{
    const x=fixture();expect(()=>repairNasalSill(x.fields,x.part,x.p,x.n,x.bytes.slice(4),x.blink,x.extras)).toThrow('scope');
    apply(x);const p=x.p.slice(),n=x.n.slice();expect(()=>apply(x)).toThrow('preimage');expect(equal(x.p,p)&&equal(x.n,n)).toBe(true);
  });
});

it('retains the V31 occlusion bound and admits only the explicit V32 measured profile',()=>{
  const x=fixture(),bytes=new ArrayBuffer(628*56),v=new DataView(bytes);
  for(let i=0;i<628;i++){const id=i+100,off=i*56;x.p.set([.009,1.532,.146],id*3);v.setFloat32(off,id,true);for(let k=0;k<3;k++)v.setFloat32(off+4+4*k,x.p[id*3+k],true);v.setFloat32(off+16,.719,true);}
  expect(()=>decodeNasalVisibility(bytes,x.fields,x.part,x.p,x.blink,x.extras)).toThrow('coefficient');
  expect(decodeNasalVisibility(bytes,x.fields,x.part,x.p,x.blink,x.extras,32).ids.length).toBe(628);
  v.setFloat32(16,.731,true);expect(()=>decodeNasalVisibility(bytes,x.fields,x.part,x.p,x.blink,x.extras,32)).toThrow('coefficient');
});
