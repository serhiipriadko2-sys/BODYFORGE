import * as THREE from 'three';
import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js';
import {MUSCLE_ZONES,ZONE_IDS,isMuscleZone,emptyZoneLevels} from '../src/lib/muscleZones';
import {disposeThreeTree} from '../src/lib/threeResources';
const el=<T extends HTMLElement>(id:string)=>document.getElementById(id) as T;
const status=el('status'),controls=el<HTMLFieldSetElement>('controls'),zone=el<HTMLSelectElement>('zone'),level=el<HTMLInputElement>('level');
for(const z of MUSCLE_ZONES)zone.add(new Option(z.label,z.id));
const hash=async (b:ArrayBuffer)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',b)),x=>x.toString(16).padStart(2,'0')).join('');
const pin={url:'/_bodyforge/review/reference-body-draft.glb',bytes:14554716,sha256:'6b5bfb5e9bf0746b0da70e9d4b8cc6f460dd0d8533df6dfa80721350d751e568'};
async function main(){
 if(!import.meta.env.DEV||!['localhost','127.0.0.1'].includes(location.hostname))throw Error('Local DEV only');
 const r=await fetch(pin.url,{cache:'no-store'});if(!r.ok)throw Error('Draft unavailable');
 const bytes=await r.arrayBuffer();if(bytes.byteLength!==pin.bytes||await hash(bytes)!==pin.sha256)throw Error('Draft pin mismatch');
 const parsed=await new GLTFLoader().parseAsync(bytes,'');const root=parsed.scene;
 const meshes:THREE.Mesh[]=[];root.traverse(o=>{if(o instanceof THREE.Mesh){o.frustumCulled=false;if(o.morphTargetDictionary)meshes.push(o);}});
 if(meshes.length!==2)throw Error('Expected full body and trunks morph meshes');
 for(const m of meshes)for(const z of ZONE_IDS)for(const suffix of ['VOLUME','RELIEF'])if(m.morphTargetDictionary?.[z.toUpperCase()+'_'+suffix]===undefined)throw Error('Missing regional morph');
 // glTF exports the authored bind pose; use the same fixed arm orientation as
 // the Blender reference cameras, not the wide source arm stance.
 root.updateMatrixWorld(true);
 for(const [name,degrees] of [['upperarm_L',14],['upperarm_R',-14]] as const){
  const bone=root.getObjectByName(name);if(!(bone instanceof THREE.Bone))throw Error('Missing reference arm bone');
  const inverse=bone.getWorldQuaternion(new THREE.Quaternion()).invert();
  const axis=new THREE.Vector3(0,0,-1).applyQuaternion(inverse);
  bone.quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(axis,THREE.MathUtils.degToRad(degrees))).normalize();
 }
 root.updateMatrixWorld(true);
 const renderer=new THREE.WebGLRenderer({antialias:true,preserveDrawingBuffer:true});renderer.setSize(320,746,false);renderer.setPixelRatio(1);
 renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1.1;
 renderer.debug.onShaderError=(gl,p,vs,fs)=>{throw Error('Shader error '+gl.getProgramInfoLog(p)+' '+gl.getShaderInfoLog(vs)+' '+gl.getShaderInfoLog(fs));};
 const scene=new THREE.Scene();scene.background=new THREE.Color('#535d68');scene.add(root);
 scene.add(new THREE.HemisphereLight(0xfff4e3,0x303743,2));
 const key=new THREE.DirectionalLight(0xfff5e8,3.2);key.position.set(-2,3,4);key.target.position.set(0,.9,0);scene.add(key,key.target);
 const fill=new THREE.DirectionalLight(0xdfeaff,.8);fill.position.set(3,2,-3);scene.add(fill);
 const h=1.93,w=h*320/746;const camera=new THREE.OrthographicCamera(-w/2,w/2,h/2,-h/2,.01,20);
 const canvases=Array.from({length:6},(_,i)=>el<HTMLCanvasElement>('v'+i));const contexts=canvases.map(c=>c.getContext('2d',{willReadFrequently:true}));
 if(contexts.some(c=>!c))throw Error('2D canvas unavailable');
 let gone=false;const cleanup=()=>{if(gone)return;gone=true;disposeThreeTree(root);renderer.dispose();};window.addEventListener('pagehide',cleanup,{once:true});
 const weights=(l:ReturnType<typeof emptyZoneLevels>)=>{
  for(const m of meshes){m.morphTargetInfluences!.fill(0);for(const z of ZONE_IDS){const t=l[z]/12;for(const suffix of ['VOLUME','RELIEF'])m.morphTargetInfluences![m.morphTargetDictionary![z.toUpperCase()+'_'+suffix]]=suffix==='VOLUME'?t:.35*t+.65*t*t;}}
  root.updateMatrixWorld(true);
 };
 function update(){
  if(gone)return;
  const value=Number(level.value);if(!Number.isInteger(value)||value<0||value>12)throw Error('Level range');
  const selected=zone.value;if(selected!=='all'&&!isMuscleZone(selected))throw Error('Zone range');
  const zero=emptyZoneLevels(),developed=emptyZoneLevels();for(const z of ZONE_IDS)if(selected==='all'||selected===z)developed[z]=value;
  const total=Object.values(developed).reduce((a,b)=>a+b,0);const proof=[];
  for(let i=0;i<6;i++){
   weights(i<3?zero:developed);const view=i%3;
   camera.position.set(view===1?-4:0,.86,view===0?4:view===2?-4:0);camera.lookAt(0,.86,0);
   renderer.render(scene,camera);contexts[i]!.drawImage(renderer.domElement,0,0);
   const pixels=contexts[i]!.getImageData(0,0,320,746).data;let nonempty=0;for(let j=0;j<pixels.length;j+=4)if(Math.max(...[0,1,2].map(k=>Math.abs(pixels[j+k]-pixels[k])))>10)nonempty++;
   const box=new THREE.Box3().setFromObject(root,true);
   const horizontal=view===1?Math.max(Math.abs(box.min.z),Math.abs(box.max.z)):Math.max(Math.abs(box.min.x),Math.abs(box.max.x));
   const framed=horizontal<w/2&&box.min.y>.86-h/2&&box.max.y<.86+h/2;
   proof.push({view:['front','side','back'][view],total:i<3?0:total,nonempty,framed,morphWeights:meshes.map(m=>[...m.morphTargetInfluences!])});
   if(i>=3)el('c'+i).textContent=total+'/180 · '+['спереди','сбоку','сзади'][view];
  }
  el('levelValue').textContent=value+'/12';
  document.body.dataset.result=JSON.stringify({zone:selected,level:value,total,proof,visualAccepted:false,source:pin.sha256});document.body.dataset.ready='true';
 }
 const safe=()=>{try{update();}catch(e){status.dataset.error='true';status.textContent=String(e);controls.disabled=true;cleanup();}};
 controls.addEventListener('input',safe);controls.addEventListener('change',safe);
 el('minimum').onclick=()=>{level.value='0';safe();};el('maximum').onclick=()=>{zone.value='all';level.value='12';safe();};
 controls.disabled=false;status.textContent='Рабочая модель загружена. Внешнее сходство с эталоном ещё не достигнуто.';safe();
}
void main().catch(e=>{status.dataset.error='true';status.textContent=String(e);controls.disabled=true;});