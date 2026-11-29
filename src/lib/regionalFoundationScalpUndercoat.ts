import * as THREE from 'three';
import type { HairStyle } from './avatarLook';

export const SCALP_UNDERCOAT_ID='BF_V36_ScalpUndercoat';
const STYLES=['buzz','crop','swept'] as const;
const VERTICES=[27564,27456,27252] as const;
const ROOTS=[2239,2213,2199] as const;
const SIZE=1024, STROKES=40;
const clamp=(x:number,a:number,b:number)=>Math.max(a,Math.min(b,x));

/** Seam-free azimuthal chart for the pinned, head-bound scalp.
 * Coordinates are in the donor bind space (metres), not world space. */
export function projectScalpUndercoat(x:number,y:number,z:number):[number,number]{
  if(![x,y,z].every(Number.isFinite))throw Error('Invalid scalp projection coordinate');
  const px=x,py=y-1.58,pz=z-.04,r=Math.hypot(px,pz),theta=Math.atan2(r,py);
  const scale=r>1e-8?.44*theta/(2.20*r):0;
  const u=.5+px*scale,v=.5+pz*scale;
  if(u<=0||u>=1||v<=0||v>=1||theta>2.20)throw Error('Scalp projection outside chart');
  return [u,v];
}

/** Remove broad density variations while retaining fine directional strokes.
 * The separable box mean uses clamped edges, not wrapping at the chart border. */
export function normalizeScalpDensity(raw:Float32Array,size:number,radius:number):Uint8Array{
  if(!Number.isInteger(size)||size<2||size>1024||raw.length!==size*size||
     !Number.isInteger(radius)||radius<1||radius>32||
     !raw.every(x=>Number.isFinite(x)&&x>=0&&x<=1))throw Error('Invalid scalp density field');
  const span=2*radius+1,tmp=new Float32Array(raw.length),smooth=new Float32Array(raw.length);
  for(let y=0;y<size;y++){
    let sum=0;for(let x=-radius;x<=radius;x++)sum+=raw[y*size+clamp(x,0,size-1)];
    for(let x=0;x<size;x++){
      tmp[y*size+x]=sum/span;
      sum+=raw[y*size+Math.min(size-1,x+radius+1)]-raw[y*size+Math.max(0,x-radius)];
    }
  }
  for(let x=0;x<size;x++){
    let sum=0;for(let y=-radius;y<=radius;y++)sum+=tmp[clamp(y,0,size-1)*size+x];
    for(let y=0;y<size;y++){
      smooth[y*size+x]=sum/span;
      sum+=tmp[Math.min(size-1,y+radius+1)*size+x]-tmp[Math.max(0,y-radius)*size+x];
    }
  }
  const bytes=new Uint8Array(raw.length);
  for(let i=0;i<raw.length;i++)bytes[i]=Math.round(255*clamp(.50+1.05*(raw[i]-smooth[i]),0,1));
  return bytes;
}

export interface ScalpChannel {bytes:Uint8Array;roots:number;strokes:number}

/** Original root-guided pigment proxy, not individual physical hair geometry.
 * Each retained V33 card supplies the first and third pair centres.
 * The pseudo-random stroke sequence and neighbourhood mean are deterministic. */
export function bakeScalpChannel(p:Float32Array,ix:Uint16Array,style:number,size=SIZE):ScalpChannel{
  if(!(p instanceof Float32Array)||!(ix instanceof Uint16Array)||p.length===0||p.length%36!==0||
     p.length/3>65536||ix.length===0||ix.length%30!==0||ix.length/30>p.length/36||
     !p.every(Number.isFinite)||!Number.isInteger(style)||style<0||style>2||
     ![512,1024].includes(size))throw Error('Invalid scalp root field');
  const depth=new Float32Array(size*size),n=ix.length/30,ratio=size/1024;
  let seed=(0x36b0d1+style*123457)>>>0;
  const random=()=>{seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;return(seed>>>0)/4294967296};
  function center(j:number,k:number){
    const a=36*j+6*k,b=a+3;
    return projectScalpUndercoat((p[a]+p[b])*.5,(p[a+1]+p[b+1])*.5,(p[a+2]+p[b+2])*.5);
  }
  let total=0,last=-1;
  for(let i=0;i<n;i++){
    const j=Math.floor(ix[i*30]/12);
    if(j<=last||j>=p.length/36)throw Error('Invalid scalp root order');
    last=j;
    for(let k=0;k<30;k+=3){
      const a=ix[i*30+k],b=ix[i*30+k+1],c=ix[i*30+k+2];
      if([a,b,c].some(x=>Math.floor(x/12)!==j)||a===b||a===c||b===c)throw Error('Invalid scalp root topology');
    }
    const a=center(j,0),b=center(j,2);
    let dx=b[0]-a[0],dy=b[1]-a[1],l=Math.hypot(dx,dy);
    if(l<1e-5)throw Error('Degenerate scalp guide');
    dx/=l;dy/=l;
    for(let k=0;k<STROKES;k++){
      const angle=random()*Math.PI*2,rad=Math.sqrt(random())*11.5*ratio;
      const x=a[0]*size+Math.cos(angle)*rad,y=a[1]*size+Math.sin(angle)*rad;
      const turn=(random()-.5)*.8,c=Math.cos(turn),s=Math.sin(turn),vx=dx*c-dy*s,vy=dx*s+dy*c;
      const length=((style===0?2.7:4.2)+(style===0?4.5:7.3)*random())*ratio;
      const width=Math.max(.36,(.45+.30*random())*ratio),density=(.45+.75*random())*ratio;
      const ex=x+vx*length,ey=y+vy*length;
      for(let yy=Math.max(0,Math.floor(Math.min(y,ey)-2));yy<=Math.min(size-1,Math.ceil(Math.max(y,ey)+2));yy++)
        for(let xx=Math.max(0,Math.floor(Math.min(x,ex)-2));xx<=Math.min(size-1,Math.ceil(Math.max(x,ex)+2));xx++){
          const along=clamp((xx+.5-x)*vx+(yy+.5-y)*vy,0,length);
          const offX=xx+.5-x-vx*along,offY=yy+.5-y-vy*along,r2=(offX*offX+offY*offY)/(width*width);
          const t=along/length,weight=.60+.40*Math.sin(Math.PI*t);
          if(r2<6)depth[yy*size+xx]+=density*Math.exp(-r2)*weight;
        }
      total++;
    }
  }
  const raw=new Float32Array(depth.length);
  for(let i=0;i<raw.length;i++)raw[i]=1-Math.exp(-depth[i]);
  return {bytes:normalizeScalpDensity(raw,size,Math.round(12*ratio)),roots:n,strokes:total};
}

const MAP_ANCHOR='#include <map_fragment>';
export function patchScalpUndercoatShader(fragment:string):string{
  if(fragment.split(MAP_ANCHOR).length!==2||fragment.includes('bfCoatChannel'))
    throw Error('V36 scalp shader anchor changed');
  return 'uniform vec3 bfCoatChannel; uniform vec2 bfCoatShade;\n'+fragment.replace(MAP_ANCHOR,
    'float bfCoat=dot(texture2D(map,vMapUv).rgb,bfCoatChannel); diffuseColor.rgb*=max(0.20,bfCoatShade.x-bfCoatShade.y*bfCoat);');
}
export interface ScalpUndercoatRig {select(style:HairStyle):void}

/** One packed RGB atlas for all three styles, independently owned by
 * the cap material. Existing scalp alpha, physical geometry, hair cards,
 * skinning, shading normals, and the original hairline are unchanged. */
export function installFoundationScalpUndercoat(source:THREE.Group):ScalpUndercoatRig{
  const cap=source.getObjectByName('BF_Foundation_Scalp');
  if(!(cap instanceof THREE.SkinnedMesh)||!(cap.material instanceof THREE.MeshPhysicalMaterial)||
     cap.material.name!=='BF_V14_ScalpCoverage'||cap.material.map||!cap.material.transparent||
     cap.material.depthWrite||!cap.material.vertexColors||!cap.material.forceSinglePass||
     cap.material.onBeforeCompile!==THREE.Material.prototype.onBeforeCompile||
     cap.material.customProgramCacheKey!==THREE.Material.prototype.customProgramCacheKey||
     cap.geometry.getAttribute('uv')||cap.skeleton.bones.length!==19||cap.skeleton.bones[12]?.name!=='head')
    throw Error('Invalid V36 scalp scope');
  const g=cap.geometry,p=g.getAttribute('position'),color=g.getAttribute('color'),material=cap.material;
  if(!(p instanceof THREE.BufferAttribute)||!(p.array instanceof Float32Array)||p.count!==2719||p.itemSize!==3||
     color?.count!==p.count||color.itemSize!==4||g.index?.count!==14967)
    throw Error('Invalid V36 scalp layout');
  let owners=0,materials=0;
  source.traverse(m=>{if(m instanceof THREE.Mesh){
    if(m.geometry===g)owners++;
    if(m.material===material||(Array.isArray(m.material)&&m.material.includes(material)))materials++;
  }});
  if(owners!==1||materials!==1)throw Error('Shared V36 scalp resource');
  const hair=STYLES.map((style,k)=>{
    const m=source.getObjectByName('BF_Foundation_Hair_'+style);
    if(!(m instanceof THREE.SkinnedMesh)||!(m.material instanceof THREE.MeshPhysicalMaterial)||
       m.material.name!=='BF_V14_HairCards'||m.skeleton!==cap.skeleton||
       m.geometry.userData.foundationHairline!=='BF_V33_Hairline')throw Error('Invalid V36 guide scope');
    const p=m.geometry.getAttribute('position'),ix=m.geometry.index;
    if(!(p instanceof THREE.BufferAttribute)||!(p.array instanceof Float32Array)||p.count!==VERTICES[k]||
       p.itemSize!==3||!ix||!(ix.array instanceof Uint16Array)||ix.count!==ROOTS[k]*30)
      throw Error('Invalid V36 guide layout');
    return {p:p.array,ix:ix.array};
  });
  const uv=new Float32Array(p.count*2),data=new Uint8Array(SIZE*SIZE*4);
  for(let i=0;i<p.count;i++)uv.set(projectScalpUndercoat(p.getX(i),p.getY(i),p.getZ(i)),2*i);
  for(let i=3;i<data.length;i+=4)data[i]=255;
  for(let k=0;k<3;k++){
    const field=bakeScalpChannel(hair[k].p,hair[k].ix,k);
    if(field.roots!==ROOTS[k]||field.strokes!==ROOTS[k]*STROKES)throw Error('V36 root count mismatch');
    for(let i=0;i<field.bytes.length;i++)data[4*i+k]=field.bytes[i];
  }
  const texture=new THREE.DataTexture(data,SIZE,SIZE,THREE.RGBAFormat,THREE.UnsignedByteType);
  texture.name=SCALP_UNDERCOAT_ID;texture.colorSpace=THREE.NoColorSpace;
  texture.magFilter=THREE.LinearFilter;texture.minFilter=THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps=true;texture.needsUpdate=true;
  const channel={value:new THREE.Vector3(0,1,0)},shade={value:new THREE.Vector2(1.30,1.10)};
  g.setAttribute('uv',new THREE.BufferAttribute(uv,2));
  material.map=texture;
  material.onBeforeCompile=shader=>{
    shader.fragmentShader=patchScalpUndercoatShader(shader.fragmentShader);
    shader.uniforms.bfCoatChannel=channel;shader.uniforms.bfCoatShade=shade;
  };
  material.customProgramCacheKey=()=>SCALP_UNDERCOAT_ID;
  material.userData.foundationScalpUndercoat=SCALP_UNDERCOAT_ID;
  material.needsUpdate=true;
  return {select(style){
    const k=STYLES.indexOf(style);
    if(k<0)throw Error('Invalid V36 haircut');
    channel.value.set(k===0?1:0,k===1?1:0,k===2?1:0);
  }};
}
