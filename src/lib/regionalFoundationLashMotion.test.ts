import {describe,expect,it} from 'vitest';
import {buildFoundationLashMotion} from './regionalFoundationLashMotion';

const N=3420,FRAMES=21,STRANDS=285;
function fixture(){
  const base=new Float32Array(FRAMES*N*6),uv=new Float32Array(N*2),index=new Uint16Array(8550);
  for(let strand=0;strand<STRANDS;strand++){
    const side=strand%2===0?1:-1,sign=strand%3===0?-1:1;
    const rx=side*(.0329+(strand%17-8)*.0004);
    for(let k=0;k<6;k++){
      const t=k/5;
      for(let a=0;a<2;a++)uv.set([a,t],(strand*12+k*2+a)*2);
      if(k<5){const a=strand*12+k*2;index.set([a,a+1,a+2,a+1,a+3,a+2],strand*30+k*6);}
      for(let f=0;f<FRAMES;f++){
        const ry=1.5737+sign*(.003-(f/20)*(sign>0?.0028:.0012)),rz=.133;
        const y=ry+sign*.0026*t,z=rz+.0023*t,width=.00004*(1-.8*t);
        const ny=-.0023,nz=sign*.0026,m=Math.hypot(ny,nz);
        for(let a=0;a<2;a++)base.set([rx+(a*2-1)*width,y,z,0,ny/m,nz/m],(f*N+strand*12+k*2+a)*6);
      }
    }
  }
  return{base,index,uv};
}
function equal(a:Float32Array,b:Float32Array){const x=new Uint8Array(a.buffer,a.byteOffset,a.byteLength),y=new Uint8Array(b.buffer,b.byteOffset,b.byteLength);return x.length===y.length&&x.every((v,i)=>v===y[i]);}
describe('V34 root-bound lash motion',()=>{
  it('is deterministic, retains both root positions and does not mutate the source',()=>{
    const {base,index,uv}=fixture(),original=base.slice(),a=buildFoundationLashMotion(base,index,uv),b=buildFoundationLashMotion(base,index,uv);
    expect(a).not.toBe(base);expect(equal(a,b)).toBe(true);
    expect(equal(base,original)).toBe(true);
    let roots=0,changed=0,maxWidth=0;
    for(let f=0;f<FRAMES;f++)for(let s=0;s<STRANDS;s++){
      const i=(f*N+s*12)*6;
      for(const k of [0,1,2,6,7,8]){if(a[i+k]===base[i+k])roots++;}
      for(let k=0;k<6;k++){
        const j=i+k*12;
        maxWidth=Math.max(maxWidth,Math.hypot(...[0,1,2].map(t=>(a[j+6+t]-a[j+t])-(base[j+6+t]-base[j+t]))));
        if([0,1,2].some(t=>a[j+t]!==base[j+t]))changed++;
      }
    }
    expect(roots).toBe(FRAMES*STRANDS*6);expect(changed).toBeGreaterThan(20000);expect(maxWidth).toBeLessThan(3e-7);
  });
  it('turns the upper lash trajectory as its root descends during closure',()=>{
    const {base,index,uv}=fixture(),out=buildFoundationLashMotion(base,index,uv),s=100;
    const angle=(a:Float32Array,f:number)=>{const j=(f*N+s*12)*6;return Math.atan2(a[j+60+1]-a[j+1],a[j+60+2]-a[j+2]);};
    expect(angle(out,20)).toBeLessThan(angle(out,0)-.12);
    expect(Math.abs(angle(base,20)-angle(base,0))).toBeLessThan(.001);
  });
  it('rejects invalid frame, UV or index layouts without modifying the input',()=>{
    const {base,index,uv}=fixture(),original=base.slice();
    expect(()=>buildFoundationLashMotion(base.slice(6),index,uv)).toThrow('scope');
    const bad=uv.slice();bad[0]=.2;expect(()=>buildFoundationLashMotion(base,index,bad)).toThrow('pair layout');
    const ix=index.slice();ix[0]=12;expect(()=>buildFoundationLashMotion(base,ix,uv)).toThrow('topology');
    ix[0]=ix[1];expect(()=>buildFoundationLashMotion(base,ix,uv)).toThrow('topology');
    const nf=base.slice();nf[0]=NaN;expect(()=>buildFoundationLashMotion(nf,index,uv)).toThrow('scope');
    const malformed=base.slice();for(let i=0;i<malformed.length;i+=6)malformed[i+2]=.2;
    expect(()=>buildFoundationLashMotion(malformed,index,uv)).toThrow();
    expect(equal(base,original)).toBe(true);
  });
});