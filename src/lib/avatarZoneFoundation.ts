import * as THREE from 'three';
import { parseEmbeddedFoundationGltf } from './embeddedFoundationGltf';
import { DEFAULT_AVATAR_LOOK, lookColors } from './avatarLook';
import { disposeThreeTree } from './threeResources';
import type { FoundationFigure } from './avatarFoundationReview';
import { applyZonePart, decodeZoneFields, geometryFingerprint, zoneWeights, type ZoneWeights } from './zoneMorphRuntime';
import { growthReviewWeights, type GrowthReviewProfile } from './regionalGrowthReview';
import { ZONE_ASSET_PINS, ZONE_ASSET_PINS_V5, ZONE_ASSET_PINS_V6, BLINK_ASSET_PIN, BROW_ASSET_PIN, LASH_ASSET_PIN, HAIR_ASSET_PINS, SKIN_SCAN_PIN, EYE_APERTURE_PIN, LIP_REPAIR_PIN, ZONE_ASSET_PINS_V24, ZONE_ASSET_PINS_V26, ZONE_ASSET_PINS_V27, ZONE_ASSET_PINS_V28, LID_CONTOUR_PIN, NASAL_VISIBILITY_PIN, NASAL_SHAPE_PIN, NASAL_VISIBILITY_PIN_V32, SCALP_PACKED_PIN, SCAN_PIGMENT_PIN } from './zoneAssetPins';
import { createFoundationIdle, regularizeFoundationHead, tuneFoundationMaterials } from './regionalFoundationIdle';
import { createFoundationEyes } from './regionalFoundationEyes';
import { repairFoundationFaceRest } from './regionalFoundationFaceRepair';
import { createFoundationBlink, decodeFoundationBlink } from './regionalFoundationBlink';
import { tuneFoundationSkin } from './regionalFoundationSkin';
import { installFoundationBrows } from './regionalFoundationBrows';
import { installFoundationLashes } from './regionalFoundationLashes';
import { installFoundationHair } from './regionalFoundationHair';
import { installFoundationHairline } from './regionalFoundationHairline';
import { installFoundationFiberCoverage } from './regionalFoundationFiberCoverage';
import { installFoundationScalpUndercoat } from './regionalFoundationScalpUndercoat';
import { decodePackedScalp, installPackedScalpUndercoat } from './regionalFoundationScalpPacked';
import { decodeFoundationScan, installFoundationDetail } from './regionalFoundationDetail';
import { installFoundationEyeContact } from './regionalFoundationEyeContact';
import { installFoundationEyeOptics } from './regionalFoundationOptics';
import { prepareFoundationLidContour, createFoundationLidExtras } from './regionalFoundationLidContour';
import { installNasalVisibility } from './regionalFoundationNasalVisibility';
import { installFoundationSkinLobes } from './regionalFoundationSkinLobes';
import { decodeScanPigment, installFoundationScanPigment } from './regionalFoundationScanPigment';
import { repairNasalSill } from './regionalFoundationNasalShape';
import { repairFoundationLipRest } from './regionalFoundationLipRepair';

export const ZONE_REVIEW_ID = 'BF_CC0_ZONES_V4';
type GeometryProof = { revision: number; meshes: Record<string,{vertices:number;position:string;normal:string}> };
type Observer = (weights: ZoneWeights, proof: GeometryProof) => void;

async function digest(buffer:ArrayBuffer):Promise<string> {
  const b=await crypto.subtle.digest('SHA-256',buffer);
  return [...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,'0')).join('');
}
async function loadPinned(pin:{url:string;bytes:number;sha256:string}):Promise<ArrayBuffer> {
  const r=await fetch(pin.url,{cache:'no-store',credentials:'same-origin',signal:AbortSignal.timeout(30000)});
  if(!r.ok)throw Error('Regional asset unavailable');
  const b=await r.arrayBuffer();
  if(b.byteLength!==pin.bytes||await digest(b)!==pin.sha256)throw Error('Regional asset integrity failure');
  return b;
}

export async function loadZoneFoundation(relief:boolean,observe:Observer,version:4|5|6|7|8|9|10|11|12|13|14|15|20|23|24|26|27|28|29|30|31|32|33|34|35|36|37|38|39=4,growthReview?: Readonly<{profile:GrowthReviewProfile;anatomy?: 'combined'|'elbow-corrected'|'arm-volume'|'core-volume'|'abs-relief'}>):Promise<FoundationFigure> {
  if(growthReview&&(!import.meta.env.DEV||version!==39||typeof window==='undefined'||!['127.0.0.1','localhost'].includes(window.location.hostname)))throw Error('Local V39 growth review only');
  const pins=version>=28?ZONE_ASSET_PINS_V28:version===27?ZONE_ASSET_PINS_V27:version===26?ZONE_ASSET_PINS_V26:version===24?ZONE_ASSET_PINS_V24:version>=6?ZONE_ASSET_PINS_V6:version===5?ZONE_ASSET_PINS_V5:ZONE_ASSET_PINS;
  const reviewId=version===39?'BF_CC0_ZONES_V39':version===38?'BF_CC0_ZONES_V38':version===37?'BF_CC0_ZONES_V37':version===36?'BF_CC0_ZONES_V36':version===35?'BF_CC0_ZONES_V35':version===34?'BF_CC0_ZONES_V34':version===33?'BF_CC0_ZONES_V33':version===32?'BF_CC0_ZONES_V32':version===31?'BF_CC0_ZONES_V31':version===30?'BF_CC0_ZONES_V30':version===29?'BF_CC0_ZONES_V29':version===28?'BF_CC0_ZONES_V28':version===27?'BF_CC0_ZONES_V27':version===26?'BF_CC0_ZONES_V26':version===24?'BF_CC0_ZONES_V24':version===23?'BF_CC0_ZONES_V23':version===20?'BF_CC0_ZONES_V20':version===15?'BF_CC0_ZONES_V15':version===14?'BF_CC0_ZONES_V14':version===13?'BF_CC0_ZONES_V13':version===12?'BF_CC0_ZONES_V12':version===11?'BF_CC0_ZONES_V11':version===10?'BF_CC0_ZONES_V10':version===9?'BF_CC0_ZONES_V9':version===8?'BF_CC0_ZONES_V8':version===7?'BF_CC0_ZONES_V7':version===6?'BF_CC0_ZONES_V6':version===5?'BF_CC0_ZONES_V5':ZONE_REVIEW_ID;
  // Pinned local-only artistic comparison. The normal game never selects it.
  const fieldPin=import.meta.env.DEV&&growthReview?.anatomy==='abs-relief'
    ? {url:'/_bodyforge/review/bf310-abs-relief-candidate.bin',bytes:5193028,sha256:'b5845934b0ae05dde171e6e185dc2168ae52210596bbc8b2261dbb0fb7fc5582'}
    : import.meta.env.DEV&&growthReview?.anatomy==='core-volume'
    ? {url:'/_bodyforge/review/bf310-core-volume-candidate.bin',bytes:5195072,sha256:'b3c3d65e7ee84f333d68aff66817672a1356389093df4c8cd72da33adcf4d162'}
    : import.meta.env.DEV&&growthReview?.anatomy==='arm-volume'
    ? {url:'/_bodyforge/review/bf310-arm-volume-candidate.bin',bytes:5126692,sha256:'88952d421546f080c5c4ad1714c2edfa87f1f88645ef59b183e3bdf1c506515e'}
    : import.meta.env.DEV&&growthReview?.anatomy==='elbow-corrected'
    ? {url:'/_bodyforge/review/bf310-elbow-relief-candidate.bin',bytes:4678824,sha256:'7e09895978d6c676a8f2c56e07bd7a46151c6e9ee5cc565bb2a9d96da953ad34'}
    : import.meta.env.DEV&&growthReview?.anatomy==='combined'
    ? {url:'/_bodyforge/review/bf310-anatomy-candidate.bin',bytes:4678824,sha256:'b04e6e8be2093dc0197712d0511b3d3805fb8d771364f0ab073798476558e48d'} : pins.fields;
  const [glb,fieldBytes,blinkBytes,browBytes,lashBytes,hairBytes,scanBytes,apertureBytes,lipBytes,contourBytes,nasalBytes,nasalShapeBytes,packedScalp,scanPigment]=await Promise.all([loadPinned(pins.model),loadPinned(fieldPin),version>=10?loadPinned(BLINK_ASSET_PIN):Promise.resolve(undefined),version>=12?loadPinned(BROW_ASSET_PIN):Promise.resolve(undefined),version>=13?loadPinned(LASH_ASSET_PIN):Promise.resolve(undefined),version>=14?Promise.all(HAIR_ASSET_PINS.map(loadPinned)):Promise.resolve(undefined),version>=15?loadPinned(SKIN_SCAN_PIN):Promise.resolve(undefined),version>=20?loadPinned(EYE_APERTURE_PIN):Promise.resolve(undefined),version>=23?loadPinned(LIP_REPAIR_PIN):Promise.resolve(undefined),version>=30?loadPinned(LID_CONTOUR_PIN):Promise.resolve(undefined),version>=31?loadPinned(version>=32?NASAL_VISIBILITY_PIN_V32:NASAL_VISIBILITY_PIN):Promise.resolve(undefined),version>=32?loadPinned(NASAL_SHAPE_PIN):Promise.resolve(undefined),version>=37?loadPinned(SCALP_PACKED_PIN).then(decodePackedScalp):Promise.resolve(undefined),version===39?loadPinned(SCAN_PIGMENT_PIN).then(decodeScanPigment):Promise.resolve(undefined)]);
  const fields=decodeZoneFields(fieldBytes);
  const {scene:source}=await parseEmbeddedFoundationGltf(glb);
  try {
    const states=await Promise.all(fields.parts.map(async part=>{
      const mesh=source.getObjectByName(part.name);
      if(!(mesh instanceof THREE.SkinnedMesh)||mesh.skeleton.bones.length!==19||
          !(mesh.material instanceof THREE.MeshStandardMaterial)||!mesh.material.normalMap||
          Object.keys(mesh.geometry.morphAttributes).length)throw Error('Invalid regional body mesh '+part.name);
      const p=mesh.geometry.getAttribute('position'),n=mesh.geometry.getAttribute('normal');
      if(!(p instanceof THREE.BufferAttribute)||!(n instanceof THREE.BufferAttribute)||p.itemSize!==3||n.itemSize!==3||
          !(p.array instanceof Float32Array)||!(n.array instanceof Float32Array)||p.count!==part.vertices||n.count!==part.vertices)
        throw Error('Invalid regional geometry buffers');
      const copy=new Uint8Array(p.array.byteLength);copy.set(new Uint8Array(p.array.buffer,p.array.byteOffset,p.array.byteLength));
      if(await digest(copy.buffer)!==part.positionSha256)throw Error('Regional geometry and field order mismatch');
      mesh.frustumCulled=false;mesh.castShadow=true;mesh.receiveShadow=true;
      p.setUsage(THREE.DynamicDrawUsage);n.setUsage(THREE.DynamicDrawUsage);
      return {part,mesh,p,n,restP:new Float32Array(p.array),restN:new Float32Array(n.array),outP:p.array,outN:n.array};
    }));
    const byName=(name:string)=>{const s=states.find(s=>s.part.name===name);if(!s)throw Error('Missing '+name);return s.mesh;};
    const skin=byName('BF_Foundation_Skin'),torso=byName('BF_Foundation_TorsoSkin'),
      shorts=byName('BF_Foundation_Shorts'),shirt=byName('BF_Foundation_Shirt');
    const hairStyles=['buzz','crop','swept'] as const;
    const hair=[...hairStyles.map(s=>'Hair_'+s),'Scalp','Brows'].map(s=>{
      const n=source.getObjectByName('BF_Foundation_'+s);
      if(!(n instanceof THREE.Mesh)||!(n.material instanceof THREE.MeshStandardMaterial))throw Error('Invalid regional detail');
      n.castShadow=true;return n;
    });
    source.updateMatrixWorld(true);
    const bounds=new THREE.Box3().setFromObject(source,true),height=bounds.max.y-bounds.min.y;
    if(!Number.isFinite(height)||height<1.5||height>2)throw Error('Invalid regional height');
    const root=new THREE.Group(),scale=4.75/height,centre=bounds.getCenter(new THREE.Vector3());
    root.name=reviewId;
    source.scale.setScalar(scale);source.position.set(-centre.x*scale,-bounds.min.y*scale+.028,-centre.z*scale);root.add(source);
    if(version>=7) {
      for(const s of states) {
        if(!s.mesh.skeleton.bones.every((b,i)=>b===skin.skeleton.bones[i]))throw Error('Regional skeleton mismatch');
        regularizeFoundationHead(s.mesh);
      }
      tuneFoundationMaterials(source);
    }
    if(version>=9){
      const s=states.find(s=>s.part.name==='BF_Foundation_Skin');
      if(!s)throw Error('Missing face repair mesh');
      repairFoundationFaceRest(fields,s.part,s.restP,s.restN);
    }
    const lipState=version>=23?states.find(s=>s.part.name==='BF_Foundation_Skin'):undefined;
    const lipBlink=lipState&&blinkBytes?decodeFoundationBlink(blinkBytes,fields,lipState.part,lipState.restP,lipState.restN):undefined;
    if(version>=23){
      if(!lipBytes||!lipState||!lipBlink)throw Error('Missing lip repair inputs');
      repairFoundationLipRest(fields,lipState.part,lipState.restP,lipState.restN,lipBytes,lipBlink.ids);
    }
    const contour=version>=30?(()=>{
      if(!contourBytes||!lipState||!lipBlink||!lashBytes)throw Error('Missing lid contour inputs');
      return prepareFoundationLidContour(contourBytes,fields,lipState.part,lipState.restP,lipState.restN,lipBlink,lashBytes);
    })():undefined;
    if(version>=32){
      if(!nasalShapeBytes||!lipState||!contour)throw Error('Missing nasal sill inputs');
      repairNasalSill(fields,lipState.part,lipState.restP,lipState.restN,nasalShapeBytes,contour.blink.ids,contour.extras.ids);
    }
    if(version>=11)tuneFoundationSkin(source);
    if(version>=15){if(!scanBytes)throw Error('Missing skin scan');installFoundationDetail(source,states,await decodeFoundationScan(scanBytes),scale);}
    if(version>=31){
      if(!nasalBytes||!lipState||!contour)throw Error('Missing nasal visibility inputs');
      installNasalVisibility(source,fields,lipState.part,lipState.restP,contour.blink.ids,contour.extras.ids,nasalBytes,version>=32?32:31);
    }
    if(version>=38)installFoundationSkinLobes(source);
    if(version===39){if(!scanPigment)throw Error('Missing V39 pigment atlas');installFoundationScanPigment(source,scanPigment);}
    if(version>=12){if(!browBytes)throw Error('Missing brow asset');installFoundationBrows(source,browBytes);}
    const lashes=version>=13&&lashBytes?installFoundationLashes(source,contour?.lashes??lashBytes,version>=34?'motion34':'base'):undefined;
    if(version>=13&&!lashes)throw Error('Missing lash rig');
    if(lashes)hair.push(lashes.mesh);
    if(version>=14){if(!hairBytes)throw Error('Missing hair assets');installFoundationHair(source,hairBytes);}
    if(version>=33)installFoundationHairline(source);
    const fiberCoverage=version>=35?installFoundationFiberCoverage(source):undefined;
    if(version>=37&&!packedScalp)throw Error('Missing V37 scalp atlas');
    const scalpUndercoat=packedScalp?installPackedScalpUndercoat(source,packedScalp):version===36?installFoundationScalpUndercoat(source):undefined;
    const faceState=states.find(s=>s.part.name==='BF_Foundation_Skin');
    const blink=version>=10&&blinkBytes&&faceState?createFoundationBlink(skin,contour?.blink??lipBlink??decodeFoundationBlink(blinkBytes,fields,faceState.part,faceState.restP,faceState.restN)):undefined;
    if(version>=10&&!blink)throw Error('Missing blink rig');
    const lidExtras=contour?createFoundationLidExtras(skin,contour.extras):undefined;
    const skeletonIdle=version>=7?createFoundationIdle(source,skin):undefined;
    const eyes=version>=8?createFoundationEyes(source):undefined;
    const eyeContact=version>=20&&apertureBytes?installFoundationEyeContact(source,apertureBytes):undefined;
    if(version>=20&&!eyeContact)throw Error('Missing eye contact rig');
    const eyeOptics=version>=29?installFoundationEyeOptics(source):undefined;
    const idle:FoundationFigure['idle']=eyes&&skeletonIdle?{
      pose(p){skeletonIdle.pose(p);eyes.pose(p.gaze);blink?.pose(p.blink);lidExtras?.pose(p.blink);lashes?.pose(p.blink);fiberCoverage?.refresh();eyeContact?.pose(p.blink);eyeOptics?.pose(p.gaze);},
      reset(){skeletonIdle.reset();eyes.reset();blink?.reset();lidExtras?.reset();lashes?.reset();fiberCoverage?.refresh();eyeContact?.reset();eyeOptics?.reset();}
    }:skeletonIdle;
    let revision=0,lastSignature='';
    const apply:FoundationFigure['apply']=({build,zoneLevels,outfit,look=DEFAULT_AVATAR_LOOK})=>{
      if(!zoneLevels)throw Error('Regional levels missing');
      const weights=growthReview?growthReviewWeights(build,zoneLevels,relief,growthReview.profile):zoneWeights(build,zoneLevels,relief),sig=JSON.stringify(weights);
      if(sig!==lastSignature){
        const proof:GeometryProof={revision:++revision,meshes:{}};
        for(const s of states){
          applyZonePart(fields,s.part,s.restP,s.restN,s.outP,s.outN,weights);
          s.p.needsUpdate=true;s.n.needsUpdate=true;s.mesh.geometry.computeBoundingSphere();
          proof.meshes[s.part.name]={vertices:s.part.vertices,position:geometryFingerprint(s.outP),normal:geometryFingerprint(s.outN)};
        }
        lastSignature=sig;observe(weights,proof);
        blink?.reapply();lidExtras?.reapply();
      }
      const colors=lookColors(look);
      for(const m of [skin,torso])(m.material as THREE.MeshStandardMaterial).color.set(colors.skin);
      for(const m of [shorts,shirt])(m.material as THREE.MeshStandardMaterial).color.set(outfit==='ember'?'#47302b':outfit==='steel'?'#324052':'#263344');
      hair.forEach((m,i)=>{m.visible=i>=hairStyles.length||hairStyles[i]===(look.hairStyle??'crop');(m.material as THREE.MeshStandardMaterial).color.set(colors.hair)});
      scalpUndercoat?.select(look.hairStyle??'crop');
      shirt.visible=look.shirt===true;torso.visible=!shirt.visible;shorts.visible=true;
      root.updateMatrixWorld(true);
    };
    return {id:reviewId,root,shirt,torso,apply,idle};
  }catch(e){disposeThreeTree(source);throw e;}
}
