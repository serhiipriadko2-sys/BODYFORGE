"""Independent reopen / endpoint / driver / exported-morph checks."""
import bpy,json,sys,hashlib,struct
from pathlib import Path
import numpy as np
OUT=Path(bpy.data.filepath).parent
r=json.loads((OUT/'receipt.json').read_text(encoding='utf-8'))
assert r['visualAccepted'] is False
body=bpy.data.objects['BF_Reference_FullBody_DRAFT'];trunks=bpy.data.objects['BF_Reference_ShortTrunks_DRAFT']
rig=bpy.data.objects['BF_Reference_Rig_DRAFT'];ctrl=bpy.data.objects['BF_REFERENCE_LEVELS_0_TO_12']
zones='shoulders biceps triceps forearms chest abs obliques quads hamstrings glutes calves traps lats midback lowerback'.split()
assert len(body.data.vertices)==42342 and len(body.data.shape_keys.key_blocks)==31 and len(rig.data.bones)==19
assert len(trunks.data.shape_keys.key_blocks)==31
ref=bpy.data.images.get('owner-reference.png');assert ref and ref.packed_file and tuple(ref.size)==(1536,1024)
assert hashlib.sha256(bytes(ref.packed_file.data)).hexdigest()==r['referenceSha256']
def pos(obj):
 ev=obj.evaluated_get(bpy.context.evaluated_depsgraph_get());m=ev.to_mesh()
 a=np.empty(len(m.vertices)*3,np.float32);m.vertices.foreach_get('co',a);ev.to_mesh_clear()
 assert np.isfinite(a).all();return a.reshape(-1,3)
results={};samplechecks=0
for frame in (1,7,13,1):
 bpy.context.scene.frame_set(frame);bpy.context.view_layer.update();l=frame-1
 assert abs(sum(ctrl[z] for z in zones)-15*l)<1e-6
 for obj in (body,trunks):
  for z in zones:
   assert abs(obj.data.shape_keys.key_blocks[z.upper()+'_VOLUME'].value-l/12)<1e-6
   assert abs(obj.data.shape_keys.key_blocks[z.upper()+'_RELIEF'].value-(.35*l/12+.65*(l/12)**2))<1e-6
   samplechecks+=2
  a=pos(obj);k=(obj.name,frame)
  if k in results:assert np.array_equal(a,results[k]),'endpoint drift'
  results[k]=a
assert np.max(abs(results[(body.name,13)]-results[(body.name,1)]))>.001
# Explicit independent controls after removing only the in-memory timeline.
ctrl.animation_data_clear()
for z in zones:ctrl[z]=0.
ctrl.update_tag();bpy.context.view_layer.update()
independent=[];zoneDisplacement={};neutral=pos(body)
for z in zones:
 ctrl[z]=12.;ctrl.update_tag();bpy.context.view_layer.update()
 for other in zones:
  expected=1. if z==other else 0.
  for typ in ('VOLUME','RELIEF'):
   assert abs(body.data.shape_keys.key_blocks[other.upper()+'_'+typ].value-expected)<1e-6
 deformed=pos(body);change=float(np.max(np.linalg.norm(deformed-neutral,axis=1)))
 assert change>1e-5,'empty regional morph '+z
 zoneDisplacement[z]=change
 independent.append(z);ctrl[z]=0.;ctrl.update_tag();bpy.context.view_layer.update()
 assert np.array_equal(pos(body),neutral),'isolated zone reset drift'
for f in r['renders']:
 img=bpy.data.images.load(str(OUT/f),check_existing=False);assert tuple(img.size)==(384,896)
 a=np.empty(len(img.pixels),np.float32);img.pixels.foreach_get(a);assert np.isfinite(a).all() and np.std(a[::4])>.03
 bpy.data.images.remove(img)
b=(OUT/'reference-body-draft.glb').read_bytes();assert struct.unpack_from('<3I',b)==(0x46546c67,2,len(b))
jlen=struct.unpack_from('<I',b,12)[0];doc=json.loads(b[20:20+jlen])
for mesh in doc['meshes']:
 if mesh.get('extras',{}).get('targetNames'):
  names=mesh['extras']['targetNames'];assert len(names)==30
  assert set(names)=={z.upper()+'_'+t for z in zones for t in ('VOLUME','RELIEF')}
  for primitive in mesh['primitives']:
   assert len(primitive['targets'])==30
   n=doc['accessors'][primitive['attributes']['POSITION']]['count']
   for target in primitive['targets']:
    for a in target.values():assert doc['accessors'][a]['count']==n
morphmeshes=[m['name'] for m in doc['meshes'] if m.get('extras',{}).get('targetNames')]
assert len(morphmeshes)==2
# Actual reimport checks exporter/loader compatibility, not likeness.
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(OUT/'reference-body-draft.glb'))
imported=[o for o in bpy.data.objects if o.type=='MESH' and o.data.shape_keys]
assert len(imported)==2 and all(len(o.data.shape_keys.key_blocks)==31 for o in imported)
r['readbackVerified']=True
r['readback']={'driverWeightChecks':samplechecks,'independentZones':independent,'zoneMaxDisplacementM':zoneDisplacement,'decodedRenders':6,'gltfMorphMeshes':morphmeshes,'gltfReimportedMorphMeshes':len(imported),'repeatEndpointExact':True,'visualAccepted':False}
r['files']=[{'file':p.name,'bytes':p.stat().st_size,'sha256':hashlib.sha256(p.read_bytes()).hexdigest()} for p in sorted(OUT.iterdir()) if p.is_file() and p.name!='receipt.json']
(OUT/'receipt.json').write_text(json.dumps(r,indent=2,allow_nan=False),encoding='utf-8')
print('REFERENCE_READBACK_PASS',json.dumps(r['readback']),flush=True)
for f in r['files']:
 if f['file'].endswith(('.blend','.glb')):print('ARTIFACT',json.dumps(f))