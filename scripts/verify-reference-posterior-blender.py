"""Independent readback: scoped face/hand edits, unchanged muscle fields, GLB parity."""
import bpy,numpy as np,math,json,hashlib,struct,runpy
from pathlib import Path
from mathutils import Quaternion,Vector
from mathutils.bvhtree import BVHTree
from mathutils.kdtree import KDTree
ROOT=Path.cwd()/'.bodyforge-qa/reference-canon'
SRC=ROOT/'reference-axilla-run01/BODYFORGE_REFERENCE_AXILLA.blend';OUT=ROOT/'reference-posterior-run02';FINAL=OUT/'BODYFORGE_REFERENCE_POSTERIOR.blend'
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
assert sha(SRC)=='b89ad511de912773f25af332ea6f0a95e786781822fa350ac4080f41465067fb'
assert sha(FINAL)=='1520340405d39267aa052a9bf0d22103a1c1977e38003702b218217b363c05f2'
assert not (OUT/'READBACK.json').exists()
names=['BF_Reference_FullBody_DRAFT','BF_Reference_ShortTrunks_DRAFT']
zones='shoulders biceps triceps forearms chest abs obliques quads hamstrings glutes calves traps lats midback lowerback'.split()
def arrays(o):
 r={}
 for k in o.data.shape_keys.key_blocks:
  a=np.empty(len(k.data)*3,np.float32);k.data.foreach_get('co',a);assert np.isfinite(a).all();r[k.name]=a.reshape(-1,3)
 return r
def ev(o):
 e=o.evaluated_get(bpy.context.evaluated_depsgraph_get());m=e.to_mesh();a=np.array([v.co[:] for v in m.vertices],np.float32);e.to_mesh_clear();assert np.isfinite(a).all();return a
def topology(o):return [tuple(p.vertices) for p in o.data.polygons]
def uv(o,name):return np.array([v.uv[:] for v in o.data.uv_layers[name].data],np.float32)
def selfpairs(p,f):
 t=BVHTree.FromPolygons(p.tolist(),f.tolist(),all_triangles=True);return {(a,b) for a,b in t.overlap(t) if a<b and not np.any(f[a,:,None]==f[b,None,:])}
def garment(p,f,c,cf):return set(BVHTree.FromPolygons(p.tolist(),f.tolist(),all_triangles=True).overlap(BVHTree.FromPolygons(c.tolist(),cf.tolist(),all_triangles=True)))
def verify_files(folder):
 r=json.loads((folder/'receipt.json').read_text(encoding='utf-8'));assert r['visualAccepted'] is False
 for f in r['files']:
  p=folder/f['file'];assert p.is_file() and p.stat().st_size==f['bytes'] and sha(p)==f['sha256'],str(p)
 return r
stages={}
for key,folder in [('source','reference-axilla-run01'),('posterior1','reference-posterior-run01'),('posterior2','reference-posterior-run02')]:
 r=verify_files(ROOT/folder);stages[key]=dict(status=r['status'],receiptSha256=sha(ROOT/folder/'receipt.json'))
 assert r['status']!='GEOMETRY_REJECTED'
bpy.ops.wm.open_mainfile(filepath=str(SRC),load_ui=False,use_scripts=False)
source={n:arrays(bpy.data.objects[n]) for n in names};top={n:topology(bpy.data.objects[n]) for n in names}
old_accessories={o.name:np.array([v.co[:] for v in o.data.vertices],np.float32) for o in bpy.data.objects if o.type=='MESH' and o.name.startswith('BF_Foundation_')}
old_weights={n:[[(g.group,float(g.weight)) for g in v.groups] for v in bpy.data.objects[n].data.vertices] for n in names}
old_uv={u.name:uv(bpy.data.objects[names[0]],u.name) for u in bpy.data.objects[names[0]].data.uv_layers}
rig=bpy.data.objects['BF_Reference_Rig_DRAFT'];bones={b.name:np.array(b.matrix_local) for b in rig.data.bones}
body=bpy.data.objects[names[0]];trunks=bpy.data.objects[names[1]];body.data.calc_loop_triangles();tris=np.array([f.vertices[:] for f in body.data.loop_triangles]);trunks.data.calc_loop_triangles();ctris=np.array([f.vertices[:] for f in trunks.data.loop_triangles])
before={}
for fr in (1,7,13):
 bpy.context.scene.frame_set(fr);bpy.context.view_layer.update();p=ev(body);c=ev(trunks);before[fr]=dict(body=p,cloth=c,selfpairs=selfpairs(p,tris),garment=garment(p,tris,c,ctris))
bpy.ops.wm.open_mainfile(filepath=str(FINAL),load_ui=False,use_scripts=False)
current={n:arrays(bpy.data.objects[n]) for n in names};body=bpy.data.objects[names[0]];trunks=bpy.data.objects[names[1]];rig=bpy.data.objects['BF_Reference_Rig_DRAFT']
assert all(top[n]==topology(bpy.data.objects[n]) for n in names)
assert all(old_weights[n]==[[(g.group,float(g.weight)) for g in v.groups] for v in bpy.data.objects[n].data.vertices] for n in names)
assert len(current[names[0]]['Basis'])==42342 and all(len(current[n])==31 for n in names)
assert bones.keys()=={b.name for b in rig.data.bones}
for b in rig.data.bones:assert np.array_equal(bones[b.name],np.array(b.matrix_local))
for name,a in old_uv.items():assert np.array_equal(a,uv(body,name)),name
x,y,z=source[names[0]]['Basis'].T
protected=(abs(x)<=.008)|(abs(x)>=.296)|(y<=.025)|(z<=1.014)|(z>=1.422)|((abs(x)>=.144)&(abs(x)<=.220)&(z>=1.118)&(z<=1.262))
changed={'TRAPS_RELIEF','MIDBACK_RELIEF','LATS_RELIEF','LOWERBACK_RELIEF','SHOULDERS_RELIEF'}
changed_body={k for k in source[names[0]] if not np.array_equal(source[names[0]][k],current[names[0]][k])}
assert changed_body==changed,changed_body
max_delta=0.
for n in names:
 assert np.array_equal(source[n]['Basis'],current[n]['Basis'])
 for k,a in source[n].items():
  b=current[n][k]
  if k not in changed or n==names[1]:assert np.array_equal(a,b),(n,k)
  if n==names[0]:assert np.array_equal(a[protected],b[protected]),k
  if k not in changed:max_delta=max(max_delta,float(np.max(abs(a-b))))
actual=np.any(np.stack([np.any(source[names[0]][k]!=current[names[0]][k],axis=1) for k in changed]),axis=0)
assert int((~actual).sum())==41646
protected=int((~actual).sum())
head=rig.pose.bones['head'];accessories=['BF_Foundation_Brows','BF_Foundation_Eye_L','BF_Foundation_Eye_R','BF_Foundation_Hair_reference_swept','BF_Foundation_Lashes_reference']
for n in accessories:
 o=bpy.data.objects[n];assert o.parent==rig and o.parent_type=='BONE' and o.parent_bone=='head',n
surface=json.loads((OUT/'receipt.json').read_text(encoding='utf-8'))
assert surface['status']=='GEOMETRY_PASS_ART_PENDING'
assert set(surface['changedKeys'])==changed and len(surface['growthSamples'])==53
assert len(surface['poseSamples'])==12
for sample in surface['growthSamples']:
 assert all(sample[k]==0 for k in ('candidateAxillaPairs','newSelfPairs','newGarmentPairs','collapseEvents','orientationReversals'))
for sample in surface['poseSamples']:assert sample['candidateAxillaPairs']==sample['newSelfPairs']==0

assert sha(ROOT/'owner-reference.png')=='915394f0be5cb046cc304fa0816b25460e3c13d47798b228db8ac76954d5a119'
expected_skin={'8f6fb5fcd88a1242de09084dbd9b3920f024256bae646480d8c9bdb95bf4dc08','f1c7056bc7841f74c940996cdbb5b7d32d21c2a765c732dcb3c8397cbbc0ce65','602503b41db7754bcfe08a14094db69c6e2d5e8e431a3ef9c85ac4d071bfd4ab'}
actual_skin={hashlib.sha256(bytes(n.image.packed_file.data)).hexdigest() for n in body.data.materials[0].node_tree.nodes if n.type=='TEX_IMAGE'}
assert actual_skin==expected_skin
for name,a in old_accessories.items():assert np.array_equal(a,np.array([v.co[:] for v in bpy.data.objects[name].data.vertices],np.float32)),name

assert not any(bpy.data.objects.get('BF_Foundation_Iris_'+side) for side in ('L','R'))
eye_image_hash='6f527d0610023b6a0b0618b9d3ac058b0f73c3bb3790174e1edded51b8d3b9ca'
for side in ('L','R'):
 eye=bpy.data.objects['BF_Foundation_Eye_'+side]
 im=next(n.image for n in eye.data.materials[0].node_tree.nodes if n.type=='TEX_IMAGE')
 assert tuple(im.size)==(2048,1024) and im.packed_file and hashlib.sha256(bytes(im.packed_file.data)).hexdigest()==eye_image_hash
lash=bpy.data.objects['BF_Foundation_Lashes_reference']
roots=json.loads(lash['root_points']);assert len(roots)==int(lash['strand_count'])==132
def worldtree(o):
 e=o.evaluated_get(bpy.context.evaluated_depsgraph_get());m=e.to_mesh();m.calc_loop_triangles()
 p=[e.matrix_world@v.co for v in m.vertices];f=[t.vertices[:] for t in m.loop_triangles];e.to_mesh_clear()
 return BVHTree.FromPolygons(p,f,all_triangles=True)
bpy.context.scene.frame_set(1);bpy.context.view_layer.update()
bt=worldtree(body);lt=worldtree(lash)
assert not bt.overlap(lt)
assert max(bt.find_nearest(Vector(v))[3] for v in roots)<.00025
for side in ('L','R'):assert not lt.overlap(worldtree(bpy.data.objects['BF_Foundation_Eye_'+side]))
frames={};collisions=[]
for fr in (1,7,13,1):
 bpy.context.scene.frame_set(fr);bpy.context.view_layer.update();p=ev(body);c=ev(trunks)
 if fr in frames:assert np.array_equal(p,frames[fr]),'reset drift';continue
 frames[fr]=p;sp=selfpairs(p,tris);gp=garment(p,tris,c,ctris)
 row=dict(frame=fr,baselineSelfPairs=len(before[fr]['selfpairs']),candidateSelfPairs=len(sp),newSelfPairs=len(sp-before[fr]['selfpairs']),newGarmentPairs=len(gp-before[fr]['garment']))
 assert row['newSelfPairs']==row['newGarmentPairs']==0,row
 local=(abs(x)>.14)&(abs(x)<.31)&(z>1.10)&(z<1.43)
 ax={(a,b) for a,b in sp if np.any(local[np.concatenate([tris[a],tris[b]])])}
 row['candidateAxillaPairs']=len(ax);assert not ax;assert len(sp)==245
 collisions.append(row)
assert np.array_equal(frames[1],before[1]['body'])
face_mask=(current[names[0]]['Basis'][:,2]>1.45)
assert np.array_equal(frames[1][face_mask],frames[13][face_mask]),'face identity changes with muscle level'
ctrl=bpy.data.objects['BF_REFERENCE_LEVELS_0_TO_12'];ctrl.animation_data_clear()
for zz in zones:ctrl[zz]=0.
ctrl.update_tag();bpy.context.view_layer.update();zero=ev(body);checks=0
for zz in zones:
 maxchange=0.
 for lv in range(13):
  ctrl[zz]=float(lv);ctrl.update_tag();bpy.context.view_layer.update()
  for o in (body,trunks):
   for other in zones:
    t=lv/12 if other==zz else 0.
    assert abs(o.data.shape_keys.key_blocks[other.upper()+'_VOLUME'].value-t)<1e-6
    assert abs(o.data.shape_keys.key_blocks[other.upper()+'_RELIEF'].value-(.35*t+.65*t*t))<1e-6
   ev(o);checks+=1
  maxchange=max(maxchange,float(np.linalg.norm(ev(body)-zero,axis=1).max()))
 assert maxchange>1e-5,zz
 ctrl[zz]=0.;ctrl.update_tag();bpy.context.view_layer.update();assert np.array_equal(ev(body),zero)
 print('POSTERIOR_ZONE',zz,flush=True)
for name in surface['renders']:
 im=bpy.data.images.load(str(OUT/name),check_existing=False);assert tuple(im.size) in ((720,720),(384,896));a=np.empty(len(im.pixels),np.float32);im.pixels.foreach_get(a);assert np.isfinite(a).all() and np.std(a[::4])>.03;bpy.data.images.remove(im)
glb=OUT/'reference-body-posterior.glb';assert sha(glb)=='117e9ae87ba0fe6d5753cf855eac804e6f79eb42e1883c956fb2a7081c7a060f'
b=glb.read_bytes();assert struct.unpack_from('<3I',b)==(0x46546c67,2,len(b));doc=json.loads(b[20:20+struct.unpack_from('<I',b,12)[0]])
morphs=[m for m in doc['meshes'] if m.get('extras',{}).get('targetNames')];assert len(morphs)==2 and len(doc['skins'])==1
expected={zz.upper()+'_'+t for zz in zones for t in ('VOLUME','RELIEF')}
for m in morphs:
 assert set(m['extras']['targetNames'])==expected
 for p in m['primitives']:
  count=doc['accessors'][p['attributes']['POSITION']]['count'];assert len(p['targets'])==30
  for t in p['targets']:assert all(doc['accessors'][v]['count']==count for v in t.values())
assert all('uri' not in image for image in doc.get('images',[]))
for side in ('L','R'):
 node=next(n for n in doc['nodes'] if n.get('name')=='BF_Foundation_Eye_'+side)
 mat=doc['materials'][doc['meshes'][node['mesh']]['primitives'][0]['material']]
 tex=doc['textures'][mat['pbrMetallicRoughness']['baseColorTexture']['index']]
 view=doc['bufferViews'][doc['images'][tex['source']]['bufferView']]
 binstart=28+struct.unpack_from('<I',b,12)[0]
 data=b[binstart+view.get('byteOffset',0):binstart+view.get('byteOffset',0)+view['byteLength']]
 assert hashlib.sha256(data).hexdigest()==eye_image_hash,side

assert not any('owner-reference' in image.get('name','') for image in doc.get('images',[]))
headnode=next(n for n in doc['nodes'] if n.get('name')=='head');assert set(accessories)<={doc['nodes'][i]['name'] for i in headnode['children']}
bpy.ops.wm.read_factory_settings(use_empty=True);bpy.ops.import_scene.gltf(filepath=str(glb))
imported=[o for o in bpy.data.objects if o.type=='MESH' and o.data.shape_keys];assert len(imported)==2
ib=max(imported,key=lambda o:len(o.data.vertices));rig=next(o for o in bpy.data.objects if o.type=='ARMATURE')
for prefix,degree in [('upperarm',14),('thigh',3)]:
 for side,sign in [('L',1),('R',-1)]:
  bone=rig.pose.bones[prefix+'_'+side];bone.rotation_mode='QUATERNION';axis=bone.bone.matrix_local.to_quaternion().inverted()@Vector((0,1,0));bone.rotation_quaternion=Quaternion(axis,math.radians(sign*degree))
errors={}
for fr in (1,7,13):
 t=(fr-1)/12
 for o in imported:
  for k in o.data.shape_keys.key_blocks:k.value=0. if k.name=='Basis' else t if k.name.endswith('_VOLUME') else .35*t+.65*t*t
 bpy.context.view_layer.update();p=ev(ib);expected=frames[fr];kd=KDTree(len(expected))
 for i,v in enumerate(expected):kd.insert(Vector(v),i)
 kd.balance();forward=max(float(kd.find(Vector(v))[2]) for v in p)
 reverse_tree=KDTree(len(p))
 for i,v in enumerate(p):reverse_tree.insert(Vector(v),i)
 reverse_tree.balance();reverse=max(float(reverse_tree.find(Vector(v))[2]) for v in expected)
 error=max(forward,reverse);errors[str(fr)]=dict(exportToSource=forward,sourceToExport=reverse);assert error<5e-5,(fr,error)
r=dict(status='TECHNICAL_READBACK_PASS_VISUAL_PENDING',visualAccepted=False,sourceSha256=sha(SRC),candidateSha256=sha(FINAL),stages=stages,protectedBodyVertices=protected,baseBodyAndClothExact=True,trunksAllKeysExact=True,skinWeightsExact=True,unchanged25MuscleKeysExact=True,changedKeys=sorted(changed),topologyExact=True,originalUVExact=True,rigRestMatricesExact=True,unchanged25MuscleDeltasMaxErrorM=max_delta,faceExactAtBothGrowthEndpoints=True,independentMeshStateChecks=checks,collisionSamples=collisions,gltfMorphMeshes=2,gltfNearestVertexMaxErrorM=errors,decodedRenders=len(surface['renders']),hasArticulatedFingerRig=False,referencePixelsSourceVerified=True,headAccessoryGeometryExact=True,skinImageHashes=sorted(actual_skin),lashCount=len(roots),headAccessoryCount=len(accessories),limits=['Only five posterior relief fields changed; all volume fields, basis, other 25 fields, skin weights and textures exact','Existing baseline foot and mouth contacts remain; sampled axilla contacts removed','Visual likeness and mobile performance not qualified'])
(OUT/'READBACK.json').write_text(json.dumps(r,indent=2,allow_nan=False),encoding='utf-8');print('POSTERIOR_READBACK_PASS',json.dumps(r),flush=True)
