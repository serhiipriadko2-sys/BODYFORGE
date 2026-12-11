import * as THREE from 'three';
import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js';
import {MUSCLE_ZONES,ZONE_IDS,isMuscleZone,emptyZoneLevels} from '../src/lib/muscleZones';
import {disposeThreeTree} from '../src/lib/threeResources';
const el=<T extends HTMLElement>(id:string)=>document.getElementById(id) as T;
const status=el('status'),controls=el<HTMLFieldSetElement>('controls'),zone=el<HTMLSelectElement>('zone'),level=el<HTMLInputElement>('level'),variant=el<HTMLSelectElement>('variant');
for(const z of MUSCLE_ZONES)zone.add(new Option(z.label,z.id));
const pins=[
{id:'legdetail',url:'/_bodyforge/review/reference-body-leg-detail.glb',bytes:27105240,sha256:'e9b4686812454196a959a1a1d989be0bff49763a260bd5cdf151f14527206ad8',adduction:3},
{id:'footrepair',url:'/_bodyforge/review/reference-body-foot-repair.glb',bytes:27135000,sha256:'b82f5a8a8358e46faeebb6c5c4f1a40db047a96d9f2e4cd5e2a93955e505a837',adduction:3}];

const hash=async(b:ArrayBuffer)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',b)),v=>v.toString(16).padStart(2,'0')).join('');
async function main(){
 if(!import.meta.env.DEV||!['localhost','127.0.0.1'].includes(location.hostname))throw Error('Local DEV only');
 const renderer=new THREE.WebGLRenderer({antialias:true,preserveDrawingBuffer:true});renderer.setSize(320,746,false);renderer.setPixelRatio(1);
 renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=.92;
 renderer.debug.onShaderError=(gl,p,vs,fs)=>{throw Error('Shader error '+gl.getProgramInfoLog(p)+' '+gl.getShaderInfoLog(vs)+' '+gl.getShaderInfoLog(fs));};
 const scene=new THREE.Scene();scene.background=new THREE.Color('#535d68');
 const ambient=new THREE.HemisphereLight(0xfff4e3,0x303743,1.05);scene.add(ambient);
 const key=new THREE.DirectionalLight(0xfff5e8,2.4);key.position.set(-2,3,4);key.target.position.set(0,.9,0);scene.add(key,key.target);
 const fill=new THREE.DirectionalLight(0xdfeaff,1.15);fill.position.set(3,2,-3);scene.add(fill);
 const focus=el<HTMLSelectElement>('focus'),pair=el<HTMLSelectElement>('pair'),lighting=el<HTMLSelectElement>('lighting');
 const h=1.93,w=h*320/746,camera=new THREE.OrthographicCamera(-w/2,w/2,h/2,-h/2,.01,20);
 const canvases=Array.from({length:6},(_,i)=>el<HTMLCanvasElement>('v'+i)),contexts=canvases.map(c=>c.getContext('2d',{willReadFrequently:true}));
 if(contexts.some(c=>!c))throw Error('Canvas unavailable');
 const versions:{root:THREE.Group;meshes:THREE.Mesh[];pin:typeof pins[number]}[]=[];
 let gone=false;const cleanup=()=>{if(gone)return;gone=true;for(const v of versions)disposeThreeTree(v.root);renderer.dispose();};
 window.addEventListener('pagehide',cleanup,{once:true});
 renderer.domElement.addEventListener('webglcontextlost',e=>{e.preventDefault();status.dataset.error='true';status.textContent='WebGL context lost';document.body.dataset.ready='false';controls.disabled=true;cleanup();},{once:true});
 try{
  for(const pin of pins){
   const r=await fetch(pin.url,{cache:'no-store'});if(!r.ok)throw Error('Model unavailable: '+pin.id);
   const b=await r.arrayBuffer();if(b.byteLength!==pin.bytes||await hash(b)!==pin.sha256)throw Error('Asset pin mismatch');
   const parsed=await new GLTFLoader().parseAsync(b,'');const root=parsed.scene;
   if(gone){disposeThreeTree(root);return;}
   const meshes:THREE.Mesh[]=[];root.traverse(o=>{if(o instanceof THREE.Mesh){o.frustumCulled=false;if(o.morphTargetDictionary)meshes.push(o);}});
   versions.push({root,meshes,pin});scene.add(root);root.visible=false;
   if(meshes.length!==2)throw Error('Body and trunks morph meshes required');
   for(const m of meshes)for(const z of ZONE_IDS)for(const t of ['VOLUME','RELIEF'])if(m.morphTargetDictionary?.[z.toUpperCase()+'_'+t]===undefined)throw Error('Missing zone');
   if(['legdetail','footrepair'].includes(pin.id)){
    const skin=meshes.find(m=>m.name==='BF_Reference_FullBody_DRAFT');
    if(!skin)throw Error('Missing anatomy skin mesh');
    const material=skin.material;
    if(Array.isArray(material)||!(material instanceof THREE.MeshStandardMaterial)||!material.map||!material.normalMap||!material.roughnessMap)throw Error('Missing PBR skin maps');
    for(const texture of [material.map,material.normalMap,material.roughnessMap])if(!(texture.image instanceof ImageBitmap || texture.image instanceof HTMLImageElement)||texture.image.width!==3072||texture.image.height!==2048)throw Error('Skin map dimensions');
    const head=root.getObjectByName('head');
    if(!head||!['BF_Foundation_Brows','BF_Foundation_Eye_L','BF_Foundation_Eye_R','BF_Foundation_Hair_reference_swept','BF_Foundation_Lashes_reference'].every(name=>head.getObjectByName(name)))throw Error('Head accessories missing');
    for(const side of ['L','R']){
     const iris=head.getObjectByName('BF_Foundation_Iris_'+side);
     if(['legdetail','footrepair'].includes(pin.id)){
      if(iris)throw Error('Unexpected iris overlay');
      const globe=head.getObjectByName('BF_Foundation_Eye_'+side);
      if(!(globe instanceof THREE.Mesh)||Array.isArray(globe.material)||!(globe.material instanceof THREE.MeshStandardMaterial)||!globe.material.map)throw Error('Continuous eye material missing');
      const im=globe.material.map.image;
      if(!(im instanceof ImageBitmap||im instanceof HTMLImageElement)||im.width!==2048||im.height!==1024)throw Error('Eye texture dimensions');
     }
    }
   }
   if(pin.id==='footrepair'&&!root.getObjectByName('head')?.getObjectByName('BF_Foundation_Lashes_reference'))throw Error('Missing attached lashes');
   if(['legdetail','footrepair'].includes(pin.id)){
    const cloth=meshes.find(m=>m.name==='BF_Reference_ShortTrunks_DRAFT');
    if(!cloth||Array.isArray(cloth.material)||!(cloth.material instanceof THREE.MeshStandardMaterial)||!cloth.material.map||!cloth.material.normalMap||!cloth.material.roughnessMap)throw Error('Missing tailored textile maps');
    for(const texture of [cloth.material.map,cloth.material.normalMap,cloth.material.roughnessMap]){
      const im=texture.image;if(!(im instanceof ImageBitmap||im instanceof HTMLImageElement)||im.width!==2048||im.height!==1024)throw Error('Tailoring map dimensions');
      if(texture.channel!==1)throw Error('Wrong tailoring UV channel');
    }
   }
   root.updateMatrixWorld(true);
   for(const [name,degrees] of [['upperarm_L',14],['upperarm_R',-14],['thigh_L',pin.adduction],['thigh_R',-pin.adduction]] as const){
    const bone=root.getObjectByName(name);if(!(bone instanceof THREE.Bone))throw Error('Missing reference bone');
    const inverse=bone.getWorldQuaternion(new THREE.Quaternion()).invert();const axis=new THREE.Vector3(0,0,-1).applyQuaternion(inverse);
    bone.quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(axis,THREE.MathUtils.degToRad(degrees))).normalize();
   }
   root.updateMatrixWorld(true);
  }
  for(const name of ['BF_Reference_FullBody_DRAFT','BF_Reference_ShortTrunks_DRAFT']){
    const [old,next]=versions.map(v=>v.meshes.find(m=>m.name===name));
    if(!old||!next)throw Error('Missing morph mesh');
    const compare=(a:THREE.BufferAttribute|THREE.InterleavedBufferAttribute,b:THREE.BufferAttribute|THREE.InterleavedBufferAttribute)=>{
      if(!(a instanceof THREE.BufferAttribute)||!(b instanceof THREE.BufferAttribute)||a.array.length!==b.array.length)return false;
      for(let j=0;j<a.array.length;j++)if(a.array[j]!==b.array[j])return false;
      return true;
    };
    for(const mesh of [old,next]){
      const pos=mesh.geometry.getAttribute('position'),morphs=mesh.geometry.morphAttributes.position!;
      if(Object.keys(mesh.morphTargetDictionary!).length!==30||morphs.length!==30||morphs.some(m=>m.count!==pos.count))throw Error('Morph layout');
      if(!morphs.every(m=>m instanceof THREE.BufferAttribute&&m.array.every(Number.isFinite)))throw Error('Nonfinite morph positions');
    }
    if(name==='BF_Reference_ShortTrunks_DRAFT'){
      for(const attr of ['position','skinIndex','skinWeight','uv','uv1']){
        if(!compare(old.geometry.getAttribute(attr),next.geometry.getAttribute(attr)))throw Error('Clothing buffer changed '+attr);
      }
      for(const k of Object.keys(old.morphTargetDictionary!))if(!compare(old.geometry.morphAttributes.position![old.morphTargetDictionary![k]],next.geometry.morphAttributes.position![next.morphTargetDictionary![k]]))throw Error('Clothing morph changed '+k);
    }
  }
  function update(){
   if(gone)return;const value=Number(level.value),selected=zone.value;
   if(!Number.isInteger(value)||value<0||value>12||(selected!=='all'&&!isMuscleZone(selected)))throw Error('Invalid controls');
   const lightMode=lighting.value;
   const lightPresets:Record<string,{key:number;fill:number;ambient:number;exposure:number;kx:number;ky:number;kz:number}>={
    studio:{key:2.4,fill:1.15,ambient:1.05,exposure:.92,kx:-2,ky:3,kz:4},
    raking:{key:3.0,fill:.45,ambient:.60,exposure:1.0,kx:-3,ky:2,kz:2},
    reverse:{key:3.0,fill:.45,ambient:.60,exposure:1.0,kx:3,ky:2,kz:2}
   };
   const illumination=lightPresets[lightMode];if(!illumination)throw Error('Invalid diagnostic lighting');
   key.intensity=illumination.key;fill.intensity=illumination.fill;ambient.intensity=illumination.ambient;
   key.position.set(illumination.kx,illumination.ky,illumination.kz);renderer.toneMappingExposure=illumination.exposure;
   const comparison=pair.value;if(!['growth','versions'].includes(comparison))throw Error('Invalid comparison');
   const chosen=versions.find(v=>v.pin.id===(comparison==='versions'?'footrepair':variant.value)),previous=versions.find(v=>v.pin.id==='legdetail');if(!chosen||!previous)throw Error('Invalid variant');
   variant.disabled=comparison==='versions';
   const zero=emptyZoneLevels(),developed=emptyZoneLevels();for(const z of ZONE_IDS)if(selected==='all'||selected===z)developed[z]=value;
   const presets:Record<string,{height:number;center:number}>={full:{height:1.93,center:.86},head:{height:.74,center:1.55},torso:{height:1.36,center:1.15},legs:{height:1.32,center:.53},hands:{height:.47,center:.80},clothing:{height:1.04,center:.83},feet:{height:.66,center:.07}};
   const preset=presets[focus.value];if(!preset)throw Error('Invalid focus');
   const ph=preset.height,pw=ph*320/746,cy=preset.center;
   camera.left=-pw/2;camera.right=pw/2;camera.top=ph/2;camera.bottom=-ph/2;camera.updateProjectionMatrix();
   const total=Object.values(developed).reduce((a,b)=>a+b,0),proof=[];
   for(let i=0;i<6;i++){
    const figure=comparison==='versions'&&i<3?previous:chosen;for(const v of versions)v.root.visible=v===figure;
    const levels=comparison==='growth'&&i<3?zero:developed;
    for(const m of figure.meshes){m.morphTargetInfluences!.fill(0);for(const z of ZONE_IDS){const t=levels[z]/12;m.morphTargetInfluences![m.morphTargetDictionary![z.toUpperCase()+'_VOLUME']]=t;m.morphTargetInfluences![m.morphTargetDictionary![z.toUpperCase()+'_RELIEF']]=.35*t+.65*t*t;}}
    figure.root.updateMatrixWorld(true);const view=i%3;const handFocus=focus.value==='hands',tx=handFocus?(view===1?-.265:.265):0,tz=handFocus?.105:focus.value==='head'&&view===1?.045:0;if(focus.value==='feet'){const fz=.005;camera.position.set(view===1?4.18:.18,cy+(view===2?1.5:.85),view===0?fz+4:view===2?fz-4:fz);camera.lookAt(.18,cy,fz);}else{camera.position.set(view===1?tx-4:tx,cy,view===0?tz+4:view===2?tz-4:tz);camera.lookAt(tx,cy,tz);}
    renderer.render(scene,camera);contexts[i]!.drawImage(renderer.domElement,0,0);
    const pixels=contexts[i]!.getImageData(0,0,320,746).data;let nonempty=0,raster=2166136261;for(let j=0;j<pixels.length;j+=4){if(Math.max(...[0,1,2].map(k=>Math.abs(pixels[j+k]-pixels[k])))>10)nonempty++;raster=Math.imul(raster^pixels[j],16777619);raster=Math.imul(raster^pixels[j+1],16777619);raster=Math.imul(raster^pixels[j+2],16777619);}
    const box=new THREE.Box3().setFromObject(figure.root,true),horizontal=view===1?Math.max(Math.abs(box.min.z),Math.abs(box.max.z)):Math.max(Math.abs(box.min.x),Math.abs(box.max.x));
    let headEdgePixels=0;if(focus.value==='head'){for(let row=0;row<746;row++){if(cy+ph/2-row/746*ph<1.45)break;for(const col of [0,1,318,319]){const j=(row*320+col)*4;if(Math.max(...[0,1,2].map(k=>Math.abs(pixels[j+k]-pixels[k])))>10)headEdgePixels++;}}} proof.push({headEdgePixels,view:['front','side','back'][view],source:figure.pin.id,total:comparison==='growth'&&i<3?0:total,nonempty,raster:(raster>>>0),framed:horizontal<w/2&&box.min.y>.86-h/2&&box.max.y<.86+h/2,bounds:[box.min.toArray(),box.max.toArray()],morphWeights:figure.meshes.map(m=>[...m.morphTargetInfluences!])});
    el('c'+i).textContent=(comparison==='versions'?(i<3?'До':'После')+' '+total:(i<3?0:total))+'/180 — '+['спереди','сбоку','сзади'][view];
   }
   el('levelValue').textContent=value+'/12';
   document.body.dataset.result=JSON.stringify({comparison,variant:chosen.pin.id,zone:selected,level:value,focus:focus.value,lighting:lightMode,total,proof,visualAccepted:false,source:chosen.pin.sha256});document.body.dataset.ready='true';
  }
  const safe=()=>{try{update();}catch(e){status.dataset.error='true';status.textContent=String(e);controls.disabled=true;document.body.dataset.ready='false';cleanup();}};
  controls.addEventListener('input',safe);controls.addEventListener('change',safe);
  el('minimum').onclick=()=>{level.value='0';safe();};el('maximum').onclick=()=>{zone.value='all';level.value='12';safe();};
  controls.disabled=false;status.textContent='\u041e\u0431\u0435 3D-\u0432\u0435\u0440\u0441\u0438\u0438 \u0437\u0430\u0433\u0440\u0443\u0436\u0435\u043d\u044b. \u041f\u043e\u043b\u043d\u043e\u0435 \u0441\u0445\u043e\u0434\u0441\u0442\u0432\u043e \u0441 \u044d\u0442\u0430\u043b\u043e\u043d\u043e\u043c \u0435\u0449\u0451 \u043d\u0435 \u0434\u043e\u0441\u0442\u0438\u0433\u043d\u0443\u0442\u043e.';safe();
 }catch(e){cleanup();throw e;}
}
void main().catch(e=>{status.dataset.error='true';status.textContent=String(e);controls.disabled=true;});