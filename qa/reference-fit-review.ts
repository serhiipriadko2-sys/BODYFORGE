import * as THREE from 'three';
import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js';
import {MUSCLE_ZONES,ZONE_IDS,isMuscleZone,emptyZoneLevels} from '../src/lib/muscleZones';
import {disposeThreeTree} from '../src/lib/threeResources';
const el=<T extends HTMLElement>(id:string)=>document.getElementById(id) as T;
const status=el('status'),controls=el<HTMLFieldSetElement>('controls'),zone=el<HTMLSelectElement>('zone'),level=el<HTMLInputElement>('level'),variant=el<HTMLSelectElement>('variant');
for(const z of MUSCLE_ZONES)zone.add(new Option(z.label,z.id));
const pins=[{id:'original',url:'/_bodyforge/review/reference-body-draft.glb',bytes:14554716,sha256:'6b5bfb5e9bf0746b0da70e9d4b8cc6f460dd0d8533df6dfa80721350d751e568',adduction:0},
{id:'fit',url:'/_bodyforge/review/reference-body-fit.glb',bytes:14871792,sha256:'af737e1aba7face8bf14fdf0058979c533c022c6e3b00f6d5ab8e917f538c357',adduction:3}];
const hash=async(b:ArrayBuffer)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',b)),v=>v.toString(16).padStart(2,'0')).join('');
async function main(){
 if(!import.meta.env.DEV||!['localhost','127.0.0.1'].includes(location.hostname))throw Error('Local DEV only');
 const renderer=new THREE.WebGLRenderer({antialias:true,preserveDrawingBuffer:true});renderer.setSize(320,746,false);renderer.setPixelRatio(1);
 renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1.1;
 renderer.debug.onShaderError=(gl,p,vs,fs)=>{throw Error('Shader error '+gl.getProgramInfoLog(p)+' '+gl.getShaderInfoLog(vs)+' '+gl.getShaderInfoLog(fs));};
 const scene=new THREE.Scene();scene.background=new THREE.Color('#535d68');
 scene.add(new THREE.HemisphereLight(0xfff4e3,0x303743,2));
 const key=new THREE.DirectionalLight(0xfff5e8,3.2);key.position.set(-2,3,4);key.target.position.set(0,.9,0);scene.add(key,key.target);
 const fill=new THREE.DirectionalLight(0xdfeaff,.8);fill.position.set(3,2,-3);scene.add(fill);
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
   root.updateMatrixWorld(true);
   for(const [name,degrees] of [['upperarm_L',14],['upperarm_R',-14],['thigh_L',pin.adduction],['thigh_R',-pin.adduction]] as const){
    const bone=root.getObjectByName(name);if(!(bone instanceof THREE.Bone))throw Error('Missing reference bone');
    const inverse=bone.getWorldQuaternion(new THREE.Quaternion()).invert();const axis=new THREE.Vector3(0,0,-1).applyQuaternion(inverse);
    bone.quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(axis,THREE.MathUtils.degToRad(degrees))).normalize();
   }
   root.updateMatrixWorld(true);
  }
  function update(){
   if(gone)return;const value=Number(level.value),selected=zone.value;
   if(!Number.isInteger(value)||value<0||value>12||(selected!=='all'&&!isMuscleZone(selected)))throw Error('Invalid controls');
   const chosen=versions.find(v=>v.pin.id===variant.value);if(!chosen)throw Error('Invalid variant');
   for(const v of versions)v.root.visible=v===chosen;
   const zero=emptyZoneLevels(),developed=emptyZoneLevels();for(const z of ZONE_IDS)if(selected==='all'||selected===z)developed[z]=value;
   const total=Object.values(developed).reduce((a,b)=>a+b,0),proof=[];
   for(let i=0;i<6;i++){
    const levels=i<3?zero:developed;
    for(const m of chosen.meshes){m.morphTargetInfluences!.fill(0);for(const z of ZONE_IDS){const t=levels[z]/12;m.morphTargetInfluences![m.morphTargetDictionary![z.toUpperCase()+'_VOLUME']]=t;m.morphTargetInfluences![m.morphTargetDictionary![z.toUpperCase()+'_RELIEF']]=.35*t+.65*t*t;}}
    chosen.root.updateMatrixWorld(true);const view=i%3;camera.position.set(view===1?-4:0,.86,view===0?4:view===2?-4:0);camera.lookAt(0,.86,0);
    renderer.render(scene,camera);contexts[i]!.drawImage(renderer.domElement,0,0);
    const pixels=contexts[i]!.getImageData(0,0,320,746).data;let nonempty=0;for(let j=0;j<pixels.length;j+=4)if(Math.max(...[0,1,2].map(k=>Math.abs(pixels[j+k]-pixels[k])))>10)nonempty++;
    const box=new THREE.Box3().setFromObject(chosen.root,true),horizontal=view===1?Math.max(Math.abs(box.min.z),Math.abs(box.max.z)):Math.max(Math.abs(box.min.x),Math.abs(box.max.x));
    proof.push({view:['front','side','back'][view],total:i<3?0:total,nonempty,framed:horizontal<w/2&&box.min.y>.86-h/2&&box.max.y<.86+h/2,bounds:[box.min.toArray(),box.max.toArray()],morphWeights:chosen.meshes.map(m=>[...m.morphTargetInfluences!])});
    if(i>=3)el('c'+i).textContent=total+'/180 - '+['\u0441\u043f\u0435\u0440\u0435\u0434\u0438','\u0441\u0431\u043e\u043a\u0443','\u0441\u0437\u0430\u0434\u0438'][view];
   }
   el('levelValue').textContent=value+'/12';
   document.body.dataset.result=JSON.stringify({variant:chosen.pin.id,zone:selected,level:value,total,proof,visualAccepted:false,source:chosen.pin.sha256});document.body.dataset.ready='true';
  }
  const safe=()=>{try{update();}catch(e){status.dataset.error='true';status.textContent=String(e);controls.disabled=true;document.body.dataset.ready='false';cleanup();}};
  controls.addEventListener('input',safe);controls.addEventListener('change',safe);
  el('minimum').onclick=()=>{level.value='0';safe();};el('maximum').onclick=()=>{zone.value='all';level.value='12';safe();};
  controls.disabled=false;status.textContent='\u041e\u0431\u0435 3D-\u0432\u0435\u0440\u0441\u0438\u0438 \u0437\u0430\u0433\u0440\u0443\u0436\u0435\u043d\u044b. \u041f\u043e\u043b\u043d\u043e\u0435 \u0441\u0445\u043e\u0434\u0441\u0442\u0432\u043e \u0441 \u044d\u0442\u0430\u043b\u043e\u043d\u043e\u043c \u0435\u0449\u0451 \u043d\u0435 \u0434\u043e\u0441\u0442\u0438\u0433\u043d\u0443\u0442\u043e.';safe();
 }catch(e){cleanup();throw e;}
}
void main().catch(e=>{status.dataset.error='true';status.textContent=String(e);controls.disabled=true;});