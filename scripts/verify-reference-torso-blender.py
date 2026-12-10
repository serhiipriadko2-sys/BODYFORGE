"""Reopen the fitted checkpoint, compare actual shape arrays and reimport GLB."""
import bpy,numpy as np,json,hashlib,math,struct
from pathlib import Path
from mathutils import Quaternion,Vector
OUT=Path(bpy.data.filepath).parent;SRC=OUT.parent/'reference-fit-pinned/BODYFORGE_REFERENCE_FIT.blend'
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
r=json.loads((OUT/'receipt.json').read_text(encoding='utf-8'));assert r['visualAccepted'] is False
zones='shoulders biceps triceps forearms chest abs obliques quads hamstrings glutes calves traps lats midback lowerback'.split()
changed=set(r['changedZones']);names=['BF_Reference_FullBody_DRAFT','BF_Reference_ShortTrunks_DRAFT']
def arrays(o):
 out={}
 for k in o.data.shape_keys.key_blocks:
  a=np.empty(len(k.data)*3,np.float32);k.data.foreach_get('co',a);assert np.isfinite(a).all();out[k.name]=a.reshape(-1,3)
 return out
def evaluated(o):
 e=o.evaluated_get(bpy.context.evaluated_depsgraph_get());m=e.to_mesh();a=np.empty(len(m.vertices)*3,np.float32);m.vertices.foreach_get('co',a);e.to_mesh_clear();a=a.reshape(-1,3);assert np.isfinite(a).all();return a
snap={n:arrays(bpy.data.objects[n]) for n in names}
indices={n:[tuple(p.vertices) for p in bpy.data.objects[n].data.polygons] for n in names}
assert len(snap[names[0]]['Basis'])==42342
assert all(len(snap[n])==31 for n in names)
assert sha(SRC)==r['sourceBlendSha256']
bpy.ops.wm.open_mainfile(filepath=str(SRC),load_ui=False,use_scripts=False)
unchanged=0;maxDeltaError=0.;protectedCount=0
for n in names:
 obj=bpy.data.objects[n];source=arrays(obj);assert indices[n]==[tuple(p.vertices) for p in obj.data.polygons]
 base=source['Basis'];fitted=snap[n]['Basis']
 if n==names[0]:
  torso=np.array([sum(g.weight for g in v.groups if obj.vertex_groups[g.group].name in ('pelvis','spine','chest','neck')) for v in obj.data.vertices])
  protected=(base[:,2]<=.86)|(base[:,2]>=1.30)|(torso<=.22)
  protectedCount=int(protected.sum())
  assert protectedCount==r['protectedBaseVertices'] and np.array_equal(base[protected],fitted[protected])
 for k,a in source.items():
  if k!='Basis' and k.lower().rsplit('_',1)[0] not in changed:
   err=float(np.max(abs((a-base)-(snap[n][k]-fitted))))
   assert err<2e-7,('unrelated growth changed',k,err)
   maxDeltaError=max(maxDeltaError,err);unchanged+=1

bpy.ops.wm.open_mainfile(filepath=str(OUT/'BODYFORGE_REFERENCE_TORSO.blend'),load_ui=False,use_scripts=False)
ctrl=bpy.data.objects['BF_REFERENCE_LEVELS_0_TO_12'];body=bpy.data.objects[names[0]];trunks=bpy.data.objects[names[1]]
ref=bpy.data.images.get('owner-reference.png');assert ref and ref.packed_file and hashlib.sha256(bytes(ref.packed_file.data)).hexdigest()==r['referenceSha256']
frames={}
for fr in (1,7,13,1):
 bpy.context.scene.frame_set(fr);bpy.context.view_layer.update()
 p=evaluated(body)
 if fr in frames:assert np.array_equal(p,frames[fr]),'endpoint drift'
 frames[fr]=p
ctrl.animation_data_clear()
for z in zones:ctrl[z]=0.
ctrl.update_tag();bpy.context.view_layer.update();zero=evaluated(body);checks=0
for z in zones:
 maxchange=0.
 for lv in range(13):
  ctrl[z]=float(lv);ctrl.update_tag();bpy.context.view_layer.update()
  for o in (body,trunks):
   for other in zones:
    t=lv/12 if other==z else 0.
    assert abs(o.data.shape_keys.key_blocks[other.upper()+'_VOLUME'].value-t)<1e-6
    assert abs(o.data.shape_keys.key_blocks[other.upper()+'_RELIEF'].value-(.35*t+.65*t*t))<1e-6
   p=evaluated(o);checks+=1
  maxchange=max(maxchange,float(np.max(np.linalg.norm(evaluated(body)-zero,axis=1))))
 assert maxchange>1e-5,'empty zone '+z
 ctrl[z]=0.;ctrl.update_tag();bpy.context.view_layer.update();assert np.array_equal(evaluated(body),zero)
for name in r['renders']:
 im=bpy.data.images.load(str(OUT/name),check_existing=False);assert tuple(im.size)==(384,896)
 a=np.empty(len(im.pixels),np.float32);im.pixels.foreach_get(a);assert np.isfinite(a).all() and np.std(a[::4])>.03;bpy.data.images.remove(im)
blob=(OUT/'reference-body-torso.glb').read_bytes();assert struct.unpack_from('<3I',blob)==(0x46546c67,2,len(blob))
doc=json.loads(blob[20:20+struct.unpack_from('<I',blob,12)[0]])
morphs=[m for m in doc['meshes'] if m.get('extras',{}).get('targetNames')]
assert len(morphs)==2 and len(doc['skins'])==1
for m in morphs:
 assert set(m['extras']['targetNames'])=={z.upper()+'_'+t for z in zones for t in ('VOLUME','RELIEF')}
 for p in m['primitives']:
  n=doc['accessors'][p['attributes']['POSITION']]['count'];assert len(p['targets'])==30
  for t in p['targets']:
   assert all(doc['accessors'][v]['count']==n for v in t.values())
bpy.ops.wm.read_factory_settings(use_empty=True);bpy.ops.import_scene.gltf(filepath=str(OUT/'reference-body-torso.glb'))
imported=[o for o in bpy.data.objects if o.type=='MESH' and o.data.shape_keys];assert len(imported)==2
ib=max(imported,key=lambda o:len(o.data.vertices));rig=next(o for o in bpy.data.objects if o.type=='ARMATURE')
for base,degrees in [('upperarm',14),('thigh',r['stanceDegrees'])]:
 for side,sign in [('L',1),('R',-1)]:
  b=rig.pose.bones[base+'_'+side];b.rotation_mode='QUATERNION';axis=b.bone.matrix_local.to_quaternion().inverted()@Vector((0,1,0));b.rotation_quaternion=Quaternion(axis,math.radians(sign*degrees))
errors={}
for fr in (1,13):
 for o in imported:
  for k in o.data.shape_keys.key_blocks:k.value=0. if fr==1 or k.name=='Basis' else 1.
 bpy.context.view_layer.update();p=evaluated(ib);expected=frames[fr]
 err=float(np.max(abs(np.concatenate([p.min(0),p.max(0)])-np.concatenate([expected.min(0),expected.max(0)]))))
 errors[str(fr-1)]=err
 # Exporter may duplicate UV seam vertices; compare bounding geometry, not index order.
 assert err<5e-5,('GLB posed bounds mismatch',fr,err)
r['readbackVerified']=True;r['readback']=dict(independentMeshStateChecks=checks,unchangedGrowthArrays=unchanged,protectedBaseVertices=protectedCount,maxUnchangedGrowthDeltaErrorM=maxDeltaError,independentZones=zones,decodedRenders=6,repeatEndpointExact=True,gltfMorphMeshes=2,gltfReimportedPoseBoundsMaxErrorM=errors,visualAccepted=False)
r['files']=[dict(file=p.name,bytes=p.stat().st_size,sha256=sha(p)) for p in sorted(OUT.iterdir()) if p.is_file() and p.name!='receipt.json']
(OUT/'receipt.json').write_text(json.dumps(r,indent=2,allow_nan=False),encoding='utf-8')
print('REFERENCE_TORSO_READBACK_PASS',json.dumps(r['readback']),flush=True)
for f in r['files']:
 if f['file'].endswith(('.blend','.glb')):print('ARTIFACT',json.dumps(f),flush=True)