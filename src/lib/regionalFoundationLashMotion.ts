/** V34: root-preserving extension and rotation of the pinned V30 lashes.
 * The 285 tiers are selected by offline collision tests. No network asset
 * or additional per-frame work is needed: regenerate the existing 21 knots.
 * Only call after decoding the exact pinned V13/V30 trajectory. */
export const LASH_MOTION_ID='BF_V34_LashMotion';
const TIERS='100110110000111212222222222222222222222222222222222222222222222222222222222222222222222222222202222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222212111111111211012222222222222222222222222222222222222222222222';
const STRANDS=285, SAMPLES=6, N=3420, FRAMES=21, INDICES=8550;
const CENTERS=[
  [.03285256233707197,1.5736949323426284,.12137868255708062],
  [-.032891018510595865,1.5736949772644446,.12137791736987691]
] as const;
const SCALE=[[1,1],[1.6,1.2],[2,1.35]] as const;
const clamp=(x:number,a:number,b:number)=>Math.max(a,Math.min(b,x));
const len=(x:number,y:number,z:number)=>Math.sqrt(x*x+y*y+z*z);
const FAN=.24;

export function buildFoundationLashMotion(base:Float32Array,index:Uint16Array,uv:Float32Array):Float32Array<ArrayBuffer> {
  if(!(base instanceof Float32Array)||!(index instanceof Uint16Array)||!(uv instanceof Float32Array)||
     base.length!==FRAMES*N*6||index.length!==INDICES||uv.length!==N*2||
     !base.every(Number.isFinite)||TIERS.length!==STRANDS||
     [...TIERS].filter(x=>x==='0').length!==9||[...TIERS].filter(x=>x==='1').length!==22||
     [...TIERS].filter(x=>x==='2').length!==254)throw Error('Invalid V34 lash motion scope');
  for(let i=0;i<N;i++){
    if(uv[i*2]!==i%2||Math.abs(uv[i*2+1]-Math.floor(i%12/2)/5)>1e-6)
      throw Error('Invalid V34 lash pair layout');
  }
  for(let i=0;i<INDICES;i+=3){
    const a=index[i],b=index[i+1],c=index[i+2],id=Math.floor(i/30);
    if([a,b,c].some(x=>Math.floor(x/12)!==id)||a===b||a===c||b===c)throw Error('Invalid V34 lash topology');
  }
  const out=base.slice(),extended=new Float64Array(36),center=new Float64Array(18),finalCenter=new Float64Array(18);
  const mid=(arr:Float64Array,k:number,c:number)=>(arr[6*k+c]+arr[6*k+3+c])*.5;
  for(let strand=0;strand<STRANDS;strand++){
    const [sy,sz]=SCALE[Number(TIERS[strand])]!;
    const start=strand*72,rx=(base[start]+base[start+6])*.5,
      ry=(base[start+1]+base[start+7])*.5,rz=(base[start+2]+base[start+8])*.5;
    const c=CENTERS[rx>0?0:1],phi0=Math.atan2(ry-c[1],rz-c[2]),lateral=clamp((rx-c[0])/.010,-1,1);
    for(let f=0;f<FRAMES;f++){
      const off=f*N*6+start,rootY=(base[off+1]+base[off+7])*.5,rootZ=(base[off+2]+base[off+8])*.5;
      const phi=Math.atan2(rootY-c[1],rootZ-c[2]),angle=clamp(phi-phi0,-.9,.9),co=Math.cos(angle),si=Math.sin(angle);
      // Match the offline Float32 extension stage before rotating.
      for(let k=0;k<SAMPLES;k++){
        const a=off+12*k;
        const dy=(((base[a+1]+base[a+7])*.5)-rootY)*(sy-1);
        const dz=(((base[a+2]+base[a+8])*.5)-rootZ)*(sz-1);
        for(let side=0;side<2;side++){
          const j=a+6*side,z=6*k+3*side;
          extended[z]=base[j];extended[z+1]=Math.fround(base[j+1]+dy);extended[z+2]=Math.fround(base[j+2]+dz);
        }
        for(let t=0;t<3;t++)center[k*3+t]=mid(extended,k,t);
      }
      for(let k=0;k<SAMPLES;k++){
        const x=center[k*3]-center[0],y=center[k*3+1]-center[1],z=center[k*3+2]-center[2];
        const dx=FAN*lateral*len(x,y,z)*(k/5),dy=co*y+si*z-y,dz=-si*y+co*z-z;
        const delta=[dx,dy,dz];
        for(let side=0;side<2;side++)for(let t=0;t<3;t++){
          const j=off+12*k+6*side+t;
          out[j]=Math.fround(extended[k*6+3*side+t]+delta[t]);
        }
        for(let t=0;t<3;t++)finalCenter[3*k+t]=(out[off+12*k+t]+out[off+12*k+6+t])*.5;
      }
      for(let k=0;k<SAMPLES;k++){
        const j=off+12*k,a=3*Math.max(0,k-1),b=3*Math.min(SAMPLES-1,k+1);
        const tx=finalCenter[b]-finalCenter[a],ty=finalCenter[b+1]-finalCenter[a+1],tz=finalCenter[b+2]-finalCenter[a+2];
        const ax=out[j+6]-out[j],ay=out[j+7]-out[j+1],az=out[j+8]-out[j+2];
        let nx=ty*az-tz*ay,ny=tz*ax-tx*az,nz=tx*ay-ty*ax;
        const magnitude=len(nx,ny,nz);
        if(!Number.isFinite(magnitude)||magnitude<1e-10)throw Error('Invalid V34 lash frame');
        const dot=nx*(base[j+3]+base[j+9])+ny*(base[j+4]+base[j+10])+nz*(base[j+5]+base[j+11]);
        const sign=dot<0?-1:1;
        nx=nx/magnitude*sign;ny=ny/magnitude*sign;nz=nz/magnitude*sign;
        out.set([nx,ny,nz],j+3);out.set([nx,ny,nz],j+9);
        if(k===0)for(const t of [0,1,2,6,7,8])if(out[j+t]!==base[j+t])throw Error('V34 moved lash root');
        const widthChange=len(ax-(base[j+6]-base[j]),ay-(base[j+7]-base[j+1]),az-(base[j+8]-base[j+2]));
        if(widthChange>3e-7)throw Error('V34 lash width changed');
      }
    }
  }
  for(let f=0;f<FRAMES;f++){
    for(let i=0;i<N;i++){
      const j=(f*N+i)*6,x=out[j],y=out[j+1],z=out[j+2],nx=out[j+3],ny=out[j+4],nz=out[j+5];
      if(![x,y,z,nx,ny,nz].every(Number.isFinite)||Math.abs(x)<.020||Math.abs(x)>.045||
         y<1.562||y>1.587||z<.126||z>.143||len(x-base[j],y-base[j+1],z-base[j+2])>.004301||
         Math.abs(len(nx,ny,nz)-1)>2e-6)throw Error('V34 lash outside measured envelope');
      if(f>0){const prev=j-N*6;if(nx*out[prev+3]+ny*out[prev+4]+nz*out[prev+5]<.95)throw Error('V34 lash normal discontinuity');}
    }
    for(let i=0;i<INDICES;i+=3){
      const a=(f*N+index[i])*6,b=(f*N+index[i+1])*6,c=(f*N+index[i+2])*6;
      const x=out[b]-out[a],y=out[b+1]-out[a+1],z=out[b+2]-out[a+2];
      const u=out[c]-out[a],v=out[c+1]-out[a+1],w=out[c+2]-out[a+2];
      const nx=y*w-z*v,ny=z*u-x*w,nz=x*v-y*u;
      if(len(nx,ny,nz)<1e-10||nx*out[a+3]+ny*out[a+4]+nz*out[a+5]<=0)throw Error('V34 invalid lash winding');
    }
  }
  return out;
}
