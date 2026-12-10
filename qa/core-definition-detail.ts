import * as THREE from 'three';

/** Local art diagnostic: apparent surface height in original rest-space units.
 * No baked-in shadow lines, geometry changes or production imports. */
export type CoreDetailMode='off'|'detail'|'detail-scan'|'scan-only';
export function coreDetailStrength(level:number, build:'lean'|'solid'|'full'):number {
  if (!Number.isInteger(level)||level<0||level>12) throw Error('Invalid core level');
  const t=level/12;
  return t*(1.35-.35*t)*({lean:1,solid:.92,full:.42}[build]);
}
const declarations=String.raw`
uniform float bfCoreAbs;
uniform float bfCoreOblique;
uniform float bfCoreScanAbs;
uniform float bfCoreScanOblique;
float bfCoreBell(float x,float c,float w){float v=(x-c)/w;return exp(-v*v);}
float bfCoreRect(float x,float y,float cy,float hx,float hy){
  vec2 q=abs(vec2((x-0.047)/hx,(y-cy)/hy));
  float r=pow(pow(q.x,2.6)+pow(q.y,2.6),1.0/2.6);
  return 1.0-smoothstep(0.20,1.0,r);
}
float bfCoreFront(vec3 p){return smoothstep(0.060,0.105,p.z);}
float bfCoreAbMask(vec3 p){
  return smoothstep(0.928,0.970,p.y)*(1.0-smoothstep(1.153,1.192,p.y))*bfCoreFront(p)*(1.0-smoothstep(.087,.113,abs(p.x)));
}
float bfCoreSideMask(vec3 p){
  float x=abs(p.x);
  return smoothstep(.079,.111,x)*(1.0-smoothstep(.170,.204,x))*smoothstep(.012,.065,p.z)
    *smoothstep(.925,.977,p.y)*(1.0-smoothstep(1.16,1.213,p.y));
}
float bfCoreHeight(vec3 p){
  float x=abs(p.x),y=p.y;
  // Three rounded segments over an already continuous abdominal volume.
  // Gentle individual offsets prevent a perfectly stamped six-pack.
  float shift=0.0025*smoothstep(-.02,.02,p.x);
  float a=bfCoreRect(x,y,0.994+shift,.043,.039);
  float b=bfCoreRect(x,y,1.060-shift,.044,.038);
  float c=bfCoreRect(x,y,1.126+shift,.043,.037);
  float ab=1.0-(1.0-a)*(1.0-b)*(1.0-c);
  float mid=bfCoreBell(x,.006,.010);
  float seam=bfCoreBell(y,1.027+shift,.012)+bfCoreBell(y,1.093-shift,.012);
  float col=smoothstep(.012,.028,x)*(1.0-smoothstep(.072,.096,x));
  float hAbs=bfCoreAbMask(p)*(0.0105*ab-0.0022*seam*col-0.0022*mid);
  // External oblique: broad inferomedial sweep, not narrow horizontal ridges.
  float v=y-.78*(x-.122);
  float fan=bfCoreBell(v,1.045,.079);
  float upper=bfCoreBell(v,1.103,.039);
  float border=bfCoreBell(x,.102,.018)*bfCoreBell(y,1.063,.089);
  float hOb=bfCoreSideMask(p)*(0.0140*fan+0.0050*upper)-0.0025*border*bfCoreAbMask(p);
  return bfCoreAbs*hAbs+bfCoreOblique*hOb;
}
`;
const layer=String.raw`
vec3 bfCoreMacro=nonPerturbedNormal;
// The rest-space height field has a smooth central-difference gradient.
// Interpolate skinned axes, rather than estimating a piecewise per-triangle
// surface Jacobian. This is a local, near-rigid torso approximation.
const float bfCoreStep=.001;
vec3 bfCoreP=vBfV15Rest;
vec3 bfCoreGradRest=vec3(
 bfCoreHeight(bfCoreP+vec3(bfCoreStep,0.0,0.0))-bfCoreHeight(bfCoreP-vec3(bfCoreStep,0.0,0.0)),
 bfCoreHeight(bfCoreP+vec3(0.0,bfCoreStep,0.0))-bfCoreHeight(bfCoreP-vec3(0.0,bfCoreStep,0.0)),
 bfCoreHeight(bfCoreP+vec3(0.0,0.0,bfCoreStep))-bfCoreHeight(bfCoreP-vec3(0.0,0.0,bfCoreStep))
)/(2.0*bfCoreStep);
vec3 bfCoreRestNormal=normalize(vBfV15Normal);
bfCoreGradRest-=bfCoreRestNormal*dot(bfCoreGradRest,bfCoreRestNormal);
vec3 bfCoreGrad=mat3(vBfCoreX,vBfCoreY,vBfCoreZ)*bfCoreGradRest;
bfCoreGrad-=nonPerturbedNormal*dot(bfCoreGrad,nonPerturbedNormal);
bfCoreGrad*=min(1.0,.62/max(1e-8,length(bfCoreGrad)));
if(dot(bfCoreGrad,bfCoreGrad)>0.0){
 normal=normalize(normal-bfCoreGrad);
 bfCoreMacro=normalize(nonPerturbedNormal-bfCoreGrad);
}
`;
const basisVaryings='varying vec3 vBfCoreX;\nvarying vec3 vBfCoreY;\nvarying vec3 vBfCoreZ;\n';
export function patchCoreVertex(vertex:string):string {
  const marker='#include <skinnormal_vertex>';
  if(vertex.includes('vBfCoreX')||vertex.split(marker).length!==2||!vertex.includes('BF_V15_ScanGradient'))
    throw Error('Core vertex shader contract changed');
  return basisVaryings+vertex.replace(marker,marker+String.raw`
#ifdef USE_SKINNING
mat3 bfCoreBasis=normalMatrix*mat3(skinMatrix);
#else
mat3 bfCoreBasis=normalMatrix;
#endif
vBfCoreX=normalize(bfCoreBasis[0]);
vBfCoreY=normalize(bfCoreBasis[1]);
vBfCoreZ=normalize(bfCoreBasis[2]);
`);
}

export function patchCoreDetail(fragment:string):string {
  const marker='bfV15Meso = normal;', pigment='float bf39A=0.95*bf39S.a*smoothstep(0.06,0.40,abs(bf39N.z));';
  if(!fragment.includes('BF_V39_ScanPigment')||fragment.includes('bfCoreHeight')||
    fragment.split(marker).length!==2||fragment.split(pigment).length!==2)
    throw Error('Core detail shader contract changed');
  // Scan attenuation is a separately selectable diagnostic of baked pigment,
  // not a painted crease or change to the original scan texture.
  const scan='float bf39A=0.95*bf39S.a*smoothstep(0.06,0.40,abs(bf39N.z))*(1.0-clamp(bfCoreScanAbs*bfCoreAbMask(bf39P)+bfCoreScanOblique*bfCoreSideMask(bf39P),0.0,.45));';
  const diffuse='bfV15DiffuseNormal=normalize(mix(bfV15Meso,nonPerturbedNormal,0.62));';
  if(fragment.split(diffuse).length!==2)throw Error('Core diffuse contract changed');
  return basisVaryings+declarations+'\n'+fragment.replace(marker,layer+'\n'+marker).replace(pigment,scan)
    .replace(diffuse,'bfV15DiffuseNormal=normalize(mix(bfV15Meso,bfCoreMacro,0.62));');
}
export function attachCoreDetail(root:THREE.Object3D){
  const skin=root.getObjectByName('BF_Foundation_Skin'),torso=root.getObjectByName('BF_Foundation_TorsoSkin');
  if(!(skin instanceof THREE.SkinnedMesh)||!(torso instanceof THREE.SkinnedMesh)||
    !(skin.material instanceof THREE.MeshPhysicalMaterial)||skin.material!==torso.material||
    !skin.geometry.hasAttribute('bfV15Rest')||!torso.geometry.hasAttribute('bfV15Rest'))throw Error('Invalid core detail scope');
  const m=skin.material;
  const original=m.onBeforeCompile,key=m.customProgramCacheKey();
  if(!key.includes('BF_V39_ScanPigment'))throw Error('Core detail needs V39');
  const abs={value:0},oblique={value:0},scanAbs={value:0},scanOblique={value:0};
  m.onBeforeCompile=function(shader,renderer){
    original.call(this,shader,renderer);
    shader.vertexShader=patchCoreVertex(shader.vertexShader);
    shader.fragmentShader=patchCoreDetail(shader.fragmentShader);
    shader.uniforms.bfCoreAbs=abs;shader.uniforms.bfCoreOblique=oblique;shader.uniforms.bfCoreScanAbs=scanAbs;shader.uniforms.bfCoreScanOblique=scanOblique;
  };
  m.customProgramCacheKey=()=>key+'_BF310CoreDetailV3';
  m.needsUpdate=true;
  return (a:number,o:number,build:'lean'|'solid'|'full',mode:CoreDetailMode)=>{
    const x=coreDetailStrength(a,build),y=coreDetailStrength(o,build);
    abs.value=mode==='detail'||mode==='detail-scan'?x:0;
    oblique.value=mode==='detail'||mode==='detail-scan'?y:0;
    scanAbs.value=mode==='scan-only'||mode==='detail-scan'?.45*x:0;
    scanOblique.value=mode==='scan-only'||mode==='detail-scan'?.45*y:0;
  };
}
