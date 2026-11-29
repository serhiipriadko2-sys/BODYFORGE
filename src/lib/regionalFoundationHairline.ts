import * as THREE from 'three';

export const FOUNDATION_HAIRLINE_ID = 'BF_V33_Hairline';
const STYLES = ['buzz','crop','swept'] as const;
const COUNTS = [2297,2288,2271] as const;
const REMOVED = [58,75,72] as const;
const smooth = (a:number,b:number,x:number) => {
  const t = Math.max(0,Math.min(1,(x-a)/(b-a)));
  return t*t*t*(10+t*(-15+6*t));
};

/** Signed vertical offset (mm) from the existing V14 scalp coverage line.
 * This is not a distance to the skin surface or an anatomical hairline fit. */
export function hairlineOffsetMm(x:number,y:number,z:number):number {
  if (![x,y,z].every(Number.isFinite)) throw Error('Nonfinite hairline coordinate');
  return 1000*(y-(1.548+.078*smooth(.020,.130,z)+.013*smooth(.055,.084,Math.abs(x))));
}
function stableSample(card:number):number {
  let x=(card+1)>>>0;
  x=Math.imul(x^(x>>>16),0x7feb352d);
  x=Math.imul(x^(x>>>15),0x846ca68b);
  return ((x^(x>>>16))>>>0)/4294967296;
}

export interface HairlineSubset {
  index:Uint16Array;
  kept:number;
  removed:number;
}

/** Whole-card, deterministic density taper. Positions and all other
 * vertex attributes are untouched; each retained card has its exact
 * original ten triangles, including the original winding. */
export function selectHairlineCards(p:Float32Array,index:Uint16Array):HairlineSubset {
  if (!(p instanceof Float32Array)||!(index instanceof Uint16Array)||
      !p.length||p.length%36!==0||p.length/3>65536||
      index.length!==p.length/36*30)
    throw Error('Invalid hairline layout');
  const cards=p.length/36,keep:number[]=[];
  for(let j=0;j<cards;j++){
    const a=36*j;let min=Infinity;
    for(let k=0;k<12;k++)min=Math.min(min,hairlineOffsetMm(p[a+3*k],p[a+3*k+1],p[a+3*k+2]));
    const root=hairlineOffsetMm((p[a]+p[a+3])*.5,(p[a+1]+p[a+4])*.5,(p[a+2]+p[a+5])*.5);
    for(let k=0;k<30;k+=3){
      const i=30*j+k,a0=index[i],b=index[i+1],c=index[i+2];
      if([a0,b,c].some(v=>Math.floor(v/12)!==j)||a0===b||a0===c||b===c)
        throw Error('Invalid hairline card index');
    }
    if(min>=-1&&stableSample(j)<smooth(-1,5,root))keep.push(j);
  }
  if(!keep.length)throw Error('Empty hairline subset');
  const out=new Uint16Array(keep.length*30);
  keep.forEach((card,i)=>out.set(index.subarray(card*30,card*30+30),i*30));
  return {index:out,kept:keep.length,removed:cards-keep.length};
}

/** Apply only to the independently pinned V14b hair geometry after its
 * original decoder and rigid-bind validation. No new asset or shader. */
export function installFoundationHairline(source:THREE.Group):void {
  const owned=new Set<THREE.BufferGeometry>();
  const pending=STYLES.map((style,i)=>{
    const mesh=source.getObjectByName('BF_Foundation_Hair_'+style);
    if(!(mesh instanceof THREE.SkinnedMesh)||!(mesh.material instanceof THREE.MeshPhysicalMaterial)||
       mesh.material.name!=='BF_V14_HairCards'||mesh.skeleton.bones.length!==19||
       mesh.skeleton.bones[12]?.name!=='head'||mesh.geometry.userData.foundationHairline!==undefined||
       owned.has(mesh.geometry))throw Error('Invalid hairline mesh scope');
    const g=mesh.geometry,p=g.getAttribute('position'),index=g.index;
    if(!(p instanceof THREE.BufferAttribute)||p.itemSize!==3||p.normalized||
       p.count!==COUNTS[i]*12||!index||index.itemSize!==1||index.normalized||
       !(p.array instanceof Float32Array)||!(index.array instanceof Uint16Array))
      throw Error('Invalid hairline source');
    const subset=selectHairlineCards(p.array,index.array);
    if(subset.removed!==REMOVED[i]||subset.kept!==COUNTS[i]-REMOVED[i])
      throw Error('Hairline measured count mismatch');
    owned.add(g);
    return {mesh,g,index:new THREE.BufferAttribute(subset.index,1)};
  });
  if(!pending.every(x=>x.mesh.material===pending[0].mesh.material))throw Error('Hairline material mismatch');
  source.traverse(m=>{
    if(m instanceof THREE.Mesh&&owned.has(m.geometry)&&!pending.some(p=>p.mesh===m))
      throw Error('Shared hairline geometry');
  });
  for(const x of pending){
    x.g.setIndex(x.index);
    x.g.userData.foundationHairline=FOUNDATION_HAIRLINE_ID;
  }
}
