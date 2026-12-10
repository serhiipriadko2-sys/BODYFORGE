"""Independent readback of local material, groom and anatomy review artifacts."""
import bpy,numpy as np,json,hashlib,math,struct
from pathlib import Path
from mathutils import Quaternion,Vector
ROOT=Path.cwd()/'.bodyforge-qa/reference-canon'
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
pins={
'torso':('reference-torso-run02/BODYFORGE_REFERENCE_TORSO.blend','319280b29aead16464ae61c5ee8d528fe2047ffa3e10e054fac25f2a506c2191'),
'material':('reference-material-run02/BODYFORGE_REFERENCE_MATERIAL.blend','e969a4f742c9ca0c452d52d908347ee7168e2f73337c1acecf6f441573bfdfd3'),
'groom':('reference-groom-run02/BODYFORGE_REFERENCE_GROOM.blend','168bbd742c5f7c831efc31a113217424a413234c0135c7d57d1b1558e1adbd4d'),
'anatomy':('reference-anatomy-run02/BODYFORGE_REFERENCE_ANATOMY.blend','a064bc4bc354ea89dd2c294cf0190668143248d45087ef0aae5f4ed62aa7826a')}
names=['BF_Reference_FullBody_DRAFT','BF_Reference_ShortTrunks_DRAFT']
zones='shoulders biceps triceps forearms chest abs obliques quads hamstrings glutes calves traps lats midback lowerback'.split()
expected_keys={z.upper()+'_'+t for z in zones for t in ('VOLUME','RELIEF')}
def arr(block):
 a=np.empty(len(block.data)*3,np.float32);block.data.foreach_get('co',a);assert np.isfinite(a).all();return a.reshape(-1,3)
def arrays(o):return {k.name:arr(k) for k in o.data.shape_keys.key_blocks}
def mesh(o):return np.array([v.co[:] for v in o.data.vertices],np.float32)
def evaluated(o):
 e=o.evaluated_get(bpy.context.evaluated_depsgraph_get());m=e.to_mesh();a=np.empty(len(m.vertices)*3,np.float32);m.vertices.foreach_get('co',a);e.to_mesh_clear();a=a.reshape(-1,3);assert np.isfinite(a).all();return a
def open_stage(stage):
 rel,h=pins[stage];p=ROOT/rel;assert sha(p)==h,(stage,'pin');bpy.ops.wm.open_mainfile(filepath=str(p),load_ui=False,use_scripts=False);return p.parent
def snap():
 return {n:arrays(bpy.data.objects[n]) for n in names}
def indices():
 return {n:[tuple(p.vertices) for p in bpy.data.objects[n].data.polygons] for n in names}
def uv(o,layer):
 return np.array([d.uv[:] for d in o.data.uv_layers[layer].data],np.float32)
def verify_files(d):
 r=json.loads((d/'receipt.json').read_text(encoding='utf-8'));assert r['visualAccepted'] is False
 for f in r['files']:
  p=d/f['file'];assert p.is_file() and p.stat().st_size==f['bytes'] and sha(p)==f['sha256'],str(p)
 return r
def compare_exact(a,b):
 for n in names:
  assert a[n].keys()==b[n].keys()
  for k in a[n]:assert np.array_equal(a[n][k],b[n][k]),(n,k)
open_stage('torso');baseline=snap();topology=indices();body=bpy.data.objects[names[0]];old_layer=body.data.uv_layers.active.name;old_uv=uv(body,old_layer)
assert len(baseline[names[0]]['Basis'])==42342
print('READBACK_TORSO',flush=True)
d=open_stage('material');mr=verify_files(d);material=snap();compare_exact(baseline,material);assert indices()==topology
body=bpy.data.objects[names[0]];assert np.array_equal(old_uv,uv(body,old_layer));atlas=uv(body,'BF_Reference_Skin_Atlas');assert np.isfinite(atlas).all() and atlas.min()>=0 and atlas.max()<=1
print('READBACK_MATERIAL',flush=True)
d=open_stage('groom');gr=verify_files(d);groom=snap();compare_exact(material,groom);assert indices()==topology
assert np.array_equal(atlas,uv(bpy.data.objects[names[0]],'BF_Reference_Skin_Atlas'))
accessory_names=list(gr['rigidHeadFollowError']);assert len(accessory_names)==6
hair=bpy.data.objects['BF_Foundation_Hair_reference_swept'];assert len(hair.data.vertices)==gr['vertices'];hair_mesh=mesh(hair)
for n in accessory_names:
 o=bpy.data.objects[n];assert o.parent_type=='BONE' and o.parent_bone=='head',n
print('READBACK_GROOM',flush=True)
d=open_stage('anatomy');ar=verify_files(d);candidate=snap();assert indices()==topology
assert ar['status']=='GEOMETRY_PASS_ART_PENDING';assert ar['summary']['states']==40 and all(ar['summary'][k]==0 for k in ('newGarmentPairs','collapseEvents','orientationReversals','newSelfPairs'))
changed={k for k in candidate[names[0]] if not np.array_equal(groom[names[0]][k],candidate[names[0]][k])}
assert changed==set(ar['changedKeys']) and len(changed)==17
for n in names:
 assert set(candidate[n])==expected_keys|{'Basis'}
 for k in candidate[n]:
  if k not in changed:assert np.array_equal(candidate[n][k],groom[n][k]),(n,k)
body=bpy.data.objects[names[0]];trunks=bpy.data.objects[names[1]]
assert np.array_equal(old_uv,uv(body,old_layer)) and np.array_equal(atlas,uv(body,'BF_Reference_Skin_Atlas'))
assert np.array_equal(mesh(bpy.data.objects[hair.name if False else 'BF_Foundation_Hair_reference_swept']),hair_mesh)
packed={}
for file in ('skin-albedo.png','skin-normal.png','skin-roughness.png'):
 expected=next(f['sha256'] for f in mr['files'] if f['file']==file)
 hits=[i for i in bpy.data.images if i.packed_file and hashlib.sha256(bytes(i.packed_file.data)).hexdigest()==expected]
 assert len(hits)>=1,file
 assert tuple(hits[0].size)==(3072,2048),file
 packed[file]=expected
for n in accessory_names:
 o=bpy.data.objects[n];assert o.parent_type=='BONE' and o.parent_bone=='head'
print('READBACK_ANATOMY',flush=True)
ctrl=bpy.data.objects['BF_REFERENCE_LEVELS_0_TO_12']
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
   evaluated(o);checks+=1
  maxchange=max(maxchange,float(np.max(np.linalg.norm(evaluated(body)-zero,axis=1))))
 assert maxchange>1e-5,'empty zone '+z
 ctrl[z]=0.;ctrl.update_tag();bpy.context.view_layer.update();assert np.array_equal(evaluated(body),zero)
 print('ZONE',z,flush=True)
for name in ar['renders']:
 im=bpy.data.images.load(str(d/name),check_existing=False);assert tuple(im.size) in ((384,896),(720,720))
 a=np.empty(len(im.pixels),np.float32);im.pixels.foreach_get(a);assert np.isfinite(a).all() and np.std(a[::4])>.03;bpy.data.images.remove(im)
glb=d/'reference-body-anatomy.glb';blob=glb.read_bytes();assert struct.unpack_from('<3I',blob)==(0x46546c67,2,len(blob))
doc=json.loads(blob[20:20+struct.unpack_from('<I',blob,12)[0]])
morphs=[m for m in doc['meshes'] if m.get('extras',{}).get('targetNames')]
assert len(morphs)==2 and len(doc['skins'])==1
for m in morphs:
 assert set(m['extras']['targetNames'])==expected_keys
 for p in m['primitives']:
  count=doc['accessors'][p['attributes']['POSITION']]['count'];assert len(p['targets'])==30
  for t in p['targets']:assert all(doc['accessors'][v]['count']==count for v in t.values())
body_prim=next(p for m in morphs for p in m['primitives'] if 'TEXCOORD_1' in p['attributes'])
mat=doc['materials'][body_prim['material']]
assert mat['pbrMetallicRoughness']['baseColorTexture']['texCoord']==1 and mat['normalTexture']['texCoord']==1 and mat['pbrMetallicRoughness']['metallicRoughnessTexture']['texCoord']==1
nodes=doc['nodes'];head=next(n for n in nodes if n.get('name')=='head')
children={nodes[i].get('name') for i in head['children']}
assert set(accessory_names)<=children,children
assert not any('owner-reference' in i.get('name','') for i in doc.get('images',[]))
print('READBACK_GLB_STRUCTURE',flush=True)
bpy.ops.wm.read_factory_settings(use_empty=True);bpy.ops.import_scene.gltf(filepath=str(glb))
imported=[o for o in bpy.data.objects if o.type=='MESH' and o.data.shape_keys];assert len(imported)==2
ib=max(imported,key=lambda o:len(o.data.vertices));rig=next(o for o in bpy.data.objects if o.type=='ARMATURE')
for base,degrees in [('upperarm',14),('thigh',3)]:
 for side,sign in [('L',1),('R',-1)]:
  b=rig.pose.bones[base+'_'+side];b.rotation_mode='QUATERNION';axis=b.bone.matrix_local.to_quaternion().inverted()@Vector((0,1,0));b.rotation_quaternion=Quaternion(axis,math.radians(sign*degrees))
errors={}
for fr in (1,13):
 for o in imported:
  for k in o.data.shape_keys.key_blocks:k.value=0. if fr==1 or k.name=='Basis' else 1.
 bpy.context.view_layer.update();p=evaluated(ib);expected=frames[fr]
 err=float(np.max(abs(np.concatenate([p.min(0),p.max(0)])-np.concatenate([expected.min(0),expected.max(0)]))))
 errors[str(fr-1)]=err;assert err<5e-5,('GLB posed bounds mismatch',fr,err)
r=dict(status='TECHNICAL_READBACK_PASS_VISUAL_PENDING',visualAccepted=False,stagePins=pins,exactMaterialGeometry=True,exactGroomBodyGeometry=True,exactAnatomyBasis=True,changedKeys=sorted(changed),independentMeshStateChecks=checks,independentZones=zones,decodedRenders=len(ar['renders']),packedSkinImages=packed,originalUVExact=True,headAccessories=accessory_names,gltfMorphMeshes=2,gltfReimportedPoseBoundsMaxErrorM=errors,repeatEndpointExact=True,limitations=['Art acceptance pending','Only fixed review pose, sampled collision checks; baseline overlaps remain','GLB not integrated into production'])
out=d/'READBACK.json';assert not out.exists();out.write_text(json.dumps(r,indent=2,allow_nan=False),encoding='utf-8')
print('REFERENCE_COMPLEX_READBACK_PASS',json.dumps(r),flush=True)
