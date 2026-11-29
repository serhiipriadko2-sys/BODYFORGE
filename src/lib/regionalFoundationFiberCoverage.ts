import * as THREE from 'three';

/** Screen-space coverage correction for the original pinned head-bound ribbons.
 * This changes clip-space rasterization and opacity only, not physical geometry,
 * shading coordinates, skinning, animation, or shadow-map geometry. */
export const FIBER_COVERAGE_ID='BF_V35_FiberCoverage';
export const FIBER_ACROSS_ATTRIBUTE='bfFiberAcross';
const MAX_EXPANSION=12;
const NAMES=['BF_Foundation_Brows','BF_Foundation_Lashes'] as const;
const COUNTS=[12480,3420] as const;

export function fiberMinimumWidth(samples:number):number {
  return Number.isFinite(samples)&&samples>=4?.8:1.25;
}

/** Opposite point of each of the paired ribbon vertices in bind space. */
export function writeFiberAcross(position:Float32Array,out:Float32Array):void {
  if(!(position instanceof Float32Array)||!(out instanceof Float32Array)||
     position===out||position.buffer===out.buffer||position.length!==out.length||
     position.length===0||position.length%6!==0)throw Error('Invalid fiber pair arrays');
  for(let i=0;i<position.length;i+=6){
    const x=position[i+3]-position[i],y=position[i+4]-position[i+1],z=position[i+5]-position[i+2];
    const d=x*x+y*y+z*z;
    if(!Number.isFinite(d)||d<1e-14||d>6.25e-8)throw Error('Invalid fiber pair width');
    out[i]=x;out[i+1]=y;out[i+2]=z;
    out[i+3]=-x;out[i+4]=-y;out[i+5]=-z;
  }
}

const sampleCache=new WeakMap<THREE.WebGLRenderer,number>();
function sampleCount(renderer:THREE.WebGLRenderer):number{
  const target=renderer.getRenderTarget();
  if(target)return target.samples;
  const cached=sampleCache.get(renderer);
  if(cached!==undefined)return cached;
  const gl=renderer.getContext(),samples=Number(gl.getParameter(gl.SAMPLES));
  const result=Number.isFinite(samples)&&samples>=0?samples:0;
  sampleCache.set(renderer,result);return result;
}
const VERTEX_ANCHOR='#include <project_vertex>';
const FRAGMENT_ANCHOR='#include <alphatest_fragment>';
const VERTEX_HEAD='attribute vec3 bfFiberAcross; uniform vec2 bfFiberViewport; uniform float bfFiberMinWidth; varying float bfFiberCoverage;\n';
const VERTEX_BODY=VERTEX_ANCHOR+'\n'+[
  'bfFiberCoverage=1.0;',
  'vec4 bfFiberOther=bindMatrixInverse * boneMatX * bindMatrix * vec4(position+bfFiberAcross,1.0);',
  'vec4 bfFiberClip=projectionMatrix*modelViewMatrix*bfFiberOther;',
  'if(gl_Position.w>0.00001 && bfFiberClip.w>0.00001){',
  ' vec2 bfFiberD=gl_Position.xy/gl_Position.w-bfFiberClip.xy/bfFiberClip.w;',
  ' float bfFiberW=length(bfFiberD*bfFiberViewport*0.5);',
  ' float bfFiberS=clamp(bfFiberMinWidth/max(bfFiberW,0.001),1.0,'+MAX_EXPANSION.toFixed(1)+');',
  ' gl_Position.xy+=bfFiberD*(0.5*(bfFiberS-1.0))*gl_Position.w;',
  ' bfFiberCoverage=1.0/bfFiberS;',
  '}'
].join('\n');

export function patchFiberCoverageShader(vertex:string,fragment:string):{vertex:string;fragment:string}{
  if(vertex.split(VERTEX_ANCHOR).length!==2||fragment.split(FRAGMENT_ANCHOR).length!==2||
     vertex.includes('bfFiberCoverage')||fragment.includes('bfFiberCoverage'))
    throw Error('V35 fiber shader anchors changed');
  return {
    vertex:VERTEX_HEAD+vertex.replace(VERTEX_ANCHOR,VERTEX_BODY),
    fragment:'varying float bfFiberCoverage;\n'+fragment.replace(FRAGMENT_ANCHOR,
      FRAGMENT_ANCHOR+'\ndiffuseColor.a *= clamp(bfFiberCoverage,0.0,1.0);')
  };
}

export interface FiberCoverageRig {refresh():void}

/** Validate the two exclusive materials and head-bound pair layouts first.
 * Only these meshes acquire the additional attribute and transparent color pass.
 * The caller refreshes immediately after lash pose/reset, before WebGL uploads. */
export function installFoundationFiberCoverage(source:THREE.Group):FiberCoverageRig{
  const pending=NAMES.map((name,j)=>{
    const mesh=source.getObjectByName(name);
    if(!(mesh instanceof THREE.SkinnedMesh)||!(mesh.material instanceof THREE.MeshPhysicalMaterial)||
       mesh.skeleton.bones.length!==19||mesh.skeleton.bones[12]?.name!=='head'||
       mesh.material.transparent||mesh.material.opacity!==1||mesh.material.alphaTest!==0||
       mesh.material.alphaToCoverage||mesh.material.alphaMap||mesh.material.map||
       !mesh.material.vertexColors||mesh.material.onBeforeCompile!==THREE.Material.prototype.onBeforeCompile||
       mesh.material.customProgramCacheKey!==THREE.Material.prototype.customProgramCacheKey||
       mesh.geometry.getAttribute(FIBER_ACROSS_ATTRIBUTE))
      throw Error('Invalid V35 fiber mesh scope');
    const g=mesh.geometry,p=g.getAttribute('position'),uv=g.getAttribute('uv'),si=g.getAttribute('skinIndex'),sw=g.getAttribute('skinWeight');
    if(!(p instanceof THREE.BufferAttribute)||!(p.array instanceof Float32Array)||p.itemSize!==3||
       p.count!==COUNTS[j]||p.normalized||!uv||uv.count!==p.count||uv.itemSize!==2||
       !si||!sw||si.itemSize!==4||sw.itemSize!==4||si.count!==p.count||sw.count!==p.count||
       g.index?.count!==p.count/12*30)
      throw Error('Invalid V35 fiber layout');
    for(let i=0;i<p.count;i++){
      if(si.getX(i)!==12||sw.getX(i)!==1||sw.getY(i)!==0||sw.getZ(i)!==0||sw.getW(i)!==0||
         uv.getX(i)!==i%2||Math.abs(uv.getY(i)-Math.floor(i%12/2)/5)>1e-6)
        throw Error('Invalid V35 fiber binding');
    }
    let geometries=0,materials=0;
    source.traverse(o=>{if(o instanceof THREE.Mesh){
      if(o.geometry===g)geometries++;
      if(o.material===mesh.material||(Array.isArray(o.material)&&o.material.includes(mesh.material as THREE.Material)))materials++;
    }});
    if(geometries!==1||materials!==1)throw Error('Shared V35 fiber resource');
    const array=new Float32Array(p.array.length),attribute=new THREE.BufferAttribute(array,3);
    attribute.setUsage(j===1?THREE.DynamicDrawUsage:THREE.StaticDrawUsage);
    writeFiberAcross(p.array,array);
    return{mesh,g,p,array,attribute,version:p.version,material:mesh.material};
  });
  const updates=pending.map(x=>{
    const {mesh,g,p,array,attribute,material}=x;
    const viewport={value:new THREE.Vector2(1,1)},minimumWidth={value:1.25},rect=new THREE.Vector4();
    const before=mesh.onBeforeRender;
    g.setAttribute(FIBER_ACROSS_ATTRIBUTE,attribute);
    material.transparent=true;material.depthWrite=false;material.forceSinglePass=true;
    material.onBeforeCompile=shader=>{
      const s=patchFiberCoverageShader(shader.vertexShader,shader.fragmentShader);
      shader.vertexShader=s.vertex;shader.fragmentShader=s.fragment;
      shader.uniforms.bfFiberViewport=viewport;shader.uniforms.bfFiberMinWidth=minimumWidth;
    };
    material.customProgramCacheKey=()=>FIBER_COVERAGE_ID;
    material.userData.foundationFiberCoverage=FIBER_COVERAGE_ID;
    material.needsUpdate=true;
    mesh.onBeforeRender=function(renderer,...args){
      before.call(this,renderer,...args);
      renderer.getCurrentViewport(rect);
      viewport.value.set(Math.max(1,rect.z),Math.max(1,rect.w));
      minimumWidth.value=fiberMinimumWidth(sampleCount(renderer));
    };
    let previous=x.version;
    return ()=>{
      if(previous===p.version)return;
      writeFiberAcross(p.array as Float32Array,array);
      attribute.needsUpdate=true;previous=p.version;
    };
  });
  return{refresh(){for(const update of updates)update();}};
}
