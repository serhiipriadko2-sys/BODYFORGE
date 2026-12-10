import * as THREE from 'three';
import { loadZoneFoundation } from '../src/lib/avatarZoneFoundation';
import { DEFAULT_AVATAR_LOOK } from '../src/lib/avatarLook';
import { avatarLookDev } from '../src/lib/avatarLookDev';
import { configureAvatarKey } from '../src/lib/avatarLighting';
import { disposeThreeTree } from '../src/lib/threeResources';
import { emptyZoneLevels, MUSCLE_ZONES, ZONE_IDS, isMuscleZone } from '../src/lib/muscleZones';
import type { BodyBuild } from '../src/lib/game';
import {attachCoreDetail,type CoreDetailMode} from './core-definition-detail';

const el = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const controls = el<HTMLFieldSetElement>('controls'), status = el('status');
const zoneSelect = el<HTMLSelectElement>('zone'), levelInput = el<HTMLInputElement>('level');
const core = ['abs','obliques'] as const;
for (const zone of MUSCLE_ZONES) zoneSelect.add(new Option(zone.label,zone.id));
const builds = ['lean','solid','full'];
const canvases = [el<HTMLCanvasElement>('baseline'),el<HTMLCanvasElement>('candidate')];

async function run(){
  if(!import.meta.env.DEV || !['127.0.0.1','localhost'].includes(location.hostname)) throw Error('Local DEV only');
  const contexts=canvases.map(c=>c.getContext('2d',{willReadFrequently:true}));
  if(contexts.some(c=>!c))throw Error('Canvas 2D unavailable');
  const renderer=new THREE.WebGLRenderer({antialias:true,preserveDrawingBuffer:true});
  renderer.debug.onShaderError=(_gl,_program,vs,fs)=>{throw Error('Core detail shader error: '+_gl.getShaderInfoLog(vs)+' '+_gl.getShaderInfoLog(fs));};
  renderer.setSize(canvases[0].width,canvases[0].height,false);renderer.setPixelRatio(1);
  renderer.outputColorSpace=THREE.SRGBColorSpace;
  const lighting=avatarLookDev(null);
  renderer.toneMapping=lighting.toneMapping;renderer.toneMappingExposure=lighting.exposure;
  const scene=new THREE.Scene();scene.background=new THREE.Color('#202730');
  const camera=new THREE.PerspectiveCamera(35,canvases[0].width/canvases[0].height,.1,60);
  scene.add(new THREE.HemisphereLight(lighting.sky,lighting.ground,lighting.hemisphere));
  const key=new THREE.DirectionalLight(lighting.keyColor,lighting.key);scene.add(key,key.target);
  const fill=new THREE.DirectionalLight(lighting.fillColor,lighting.fill);
  fill.position.set(4.2,5,5);fill.target.position.set(0,3,0);scene.add(fill,fill.target);
  const rim=new THREE.DirectionalLight(lighting.rimColor,lighting.rim);
  rim.position.set(3,6,-4.5);rim.target.position.set(0,3,0);scene.add(rim,rim.target);
  const clay=new THREE.MeshStandardMaterial({color:0xb9afa1,roughness:.88,metalness:0});
  type Figure=Awaited<ReturnType<typeof loadZoneFoundation>>;
  const figures:Figure[]=[], materials:{mesh:THREE.SkinnedMesh;original:THREE.Material}[][]=[];
  const proofs:string[]=['',''];
  let disposed=false,frame=0;
  function cleanup(){
    if(disposed)return;disposed=true;cancelAnimationFrame(frame);
    for(const entries of materials)for(const {mesh,original} of entries)mesh.material=original;
    for(const fig of figures)disposeThreeTree(fig.root);
    clay.dispose();renderer.dispose();
  }
  window.addEventListener('pagehide',cleanup,{once:true});
  renderer.domElement.addEventListener('webglcontextlost',event=>{
    event.preventDefault();status.dataset.error='true';status.textContent='WebGL context lost';controls.disabled=true;
    document.body.dataset.ready='false';cleanup();
  },{once:true});
  try{
    for(let i=0;i<2;i++){
      const fig=await loadZoneFoundation(true,(_w,p)=>{proofs[i]=JSON.stringify(p.meshes);},39,
        {profile:'baseline',anatomy:'abs-relief'});
      if(disposed){disposeThreeTree(fig.root);return;}
      figures.push(fig);scene.add(fig.root);fig.root.visible=false;fig.idle?.reset();
      const entries:{mesh:THREE.SkinnedMesh;original:THREE.Material}[]=[];
      for(const name of ['BF_Foundation_Skin','BF_Foundation_TorsoSkin']){
        const mesh=fig.root.getObjectByName(name);
        if(!(mesh instanceof THREE.SkinnedMesh)||Array.isArray(mesh.material))throw Error('Invalid diagnostic material scope');
        entries.push({mesh,original:mesh.material});
      }
      materials.push(entries);
    }
    const applyDetail=attachCoreDetail(figures[1].root);
    function update(){
      if(disposed)return;
      const zone=zoneSelect.value,level=Number(levelInput.value),build=el<HTMLSelectElement>('build').value as BodyBuild;
      const angle=Number(el<HTMLSelectElement>('angle').value),shirt=el<HTMLInputElement>('shirt').checked;
      const surface=el<HTMLSelectElement>('surface').value,light=el<HTMLSelectElement>('light').value;
      const focus=el<HTMLSelectElement>('focus').value;
      const reference=el<HTMLSelectElement>('reference').value;
      const variant=el<HTMLSelectElement>('variant').value as CoreDetailMode;
      if(!['off','detail','detail-scan','scan-only'].includes(variant))throw Error('Invalid detail mode');
      if(!['arm','torso','full','core'].includes(focus)||!['matched','zero'].includes(reference))throw Error('Invalid framing');
      if(!builds.includes(build)||!Number.isInteger(level)||level<0||level>12||
         ![0,35,90,145,180].includes(angle)||!['skin','clay'].includes(surface)||!['studio','side'].includes(light))throw Error('Invalid review controls');
      const levels=emptyZoneLevels();
      if(zone==='core'){for(const z of core)levels[z]=level;}
      else if(zone==='all'){for(const z of ZONE_IDS)levels[z]=level;}
      else if(isMuscleZone(zone))levels[zone]=level;
      else throw Error('Invalid review zone');
      const [y,dist]=focus==='full'?[2.38,8.35]:focus==='core'?[2.86,2.1]:[2.85,3.8],az=THREE.MathUtils.degToRad(angle);
      const target=new THREE.Vector3(0,y,0);
      let distance=dist;
      if(focus==='arm'){
        const shoulder=figures[0].root.getObjectByName('upperarm_L');
        const hand=figures[0].root.getObjectByName('hand_L');
        if(!shoulder||!hand)throw Error('Missing arm frame joints');
        const a=shoulder.getWorldPosition(new THREE.Vector3()),b=hand.getWorldPosition(new THREE.Vector3());
        target.copy(a).lerp(b,.57);distance=Math.max(3.35,a.distanceTo(b)*2.5);
      }
      camera.position.copy(target).add(new THREE.Vector3(Math.sin(az)*distance,0,Math.cos(az)*distance));camera.lookAt(target);
      configureAvatarKey(key,focus==='full'?'full':'torso');
      if(light==='side'){
        key.target.position.set(0,y,0);key.position.set(-5*Math.cos(az)+2*Math.sin(az),y+1.8,5*Math.sin(az)+2*Math.cos(az));
        fill.intensity=.18;rim.intensity=.35;
      }else{fill.intensity=lighting.fill;rim.intensity=lighting.rim;}
      applyDetail(levels.abs,levels.obliques,build,variant);
      for(let i=0;i<2;i++){
        for(const [j,fig] of figures.entries())fig.root.visible=j===i;
        for(const {mesh,original} of materials[i])mesh.material=original;
        figures[i].apply({build,muscles:{},outfit:'base',zoneLevels:i===0&&reference==='zero'?emptyZoneLevels():levels,look:{...DEFAULT_AVATAR_LOOK,shirt}});
        for(const {mesh,original} of materials[i])mesh.material=surface==='clay'?clay:original;
        renderer.render(scene,camera);contexts[i]!.drawImage(renderer.domElement,0,0);
      }
      const a=contexts[0]!.getImageData(0,0,canvases[0].width,canvases[0].height).data;
      const b=contexts[1]!.getImageData(0,0,canvases[1].width,canvases[1].height).data;
      let changed=0,rawChanged=0,foregroundA=0,foregroundB=0,roiPixels=0,roiChanged=0;
      for(let i=0;i<a.length;i+=4){
        const delta=Math.max(...[0,1,2].map(j=>Math.abs(a[i+j]-b[i+j])));
        if(delta>8)changed++;if(delta>0)rawChanged++;
        // Fixed diagnostic crop, not a semantic anatomical segmentation.
        const px=(i/4)%canvases[0].width,py=Math.floor(i/4/canvases[0].width);
        if(focus==='core'&&px>=canvases[0].width*.10&&px<canvases[0].width*.90&&py>=canvases[0].height*.10&&py<canvases[0].height*.69){
          roiPixels++;if(delta>8)roiChanged++;
        }
        if(Math.max(...[0,1,2].map(j=>Math.abs(a[i+j]-a[j])))>8)foregroundA++;
        if(Math.max(...[0,1,2].map(j=>Math.abs(b[i+j]-b[j])))>8)foregroundB++;
      }
      el('levelValue').textContent=level+' / 12';
      el('result').textContent='Различие пикселей (порог 8/255): '+(100*changed/(a.length/4)).toFixed(2)+'%.';
      document.body.dataset.result=JSON.stringify({zone,level,build,angle,shirt,surface,light,focus,reference,variant,proofs:[...proofs],changed,rawChanged,foregroundA,foregroundB,roiPixels,roiChanged,pixels:a.length/4});
      document.body.dataset.ready='true';
    }
    function safe(){frame=0;try{update();}catch(e){status.dataset.error='true';status.textContent=String(e);controls.disabled=true;document.body.dataset.ready='false';cleanup();}}
    const schedule=()=>{if(!frame)frame=requestAnimationFrame(safe);};
    controls.addEventListener('input',schedule);controls.addEventListener('change',schedule);
    controls.disabled=false;status.textContent='V39 загружен. Сравнение не изменяет игровые сохранения.';safe();
  }catch(e){cleanup();throw e;}
}
void run().catch(e=>{controls.disabled=true;status.dataset.error='true';status.textContent=String(e);});
