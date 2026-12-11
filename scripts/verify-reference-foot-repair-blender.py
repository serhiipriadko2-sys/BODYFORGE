"""Independent reopened-scene, GLB reimport, and matching foot renders."""
import bpy,numpy as np,hashlib,json,math,struct
from pathlib import Path
from mathutils import Quaternion,Vector
from mathutils.kdtree import KDTree
from mathutils.bvhtree import BVHTree
ROOT=Path.cwd()/'.bodyforge-qa/reference-canon'
SRC=ROOT/'reference-leg-detail-run02/BODYFORGE_REFERENCE_LEG_DETAIL.blend'
OUT=ROOT/'reference-foot-repair-run01'
FINAL=OUT/'BODYFORGE_REFERENCE_FOOT_REPAIR.blend'
GLB=OUT/'reference-body-foot-repair.glb'
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
r=json.loads((OUT/'receipt.json').read_text(encoding='utf-8'));assert sha(SRC)==r['sourceSha256']
for f in r['files']:
 p=OUT/f['name'];assert p.stat().st_size==f['bytes'] and sha(p)==f['sha256']
assert not (OUT/'READBACK.json').exists()
names=['BF_Reference_FullBody_DRAFT','BF_Reference_ShortTrunks_DRAFT']
zones='shoulders biceps triceps forearms chest abs obliques quads hamstrings glutes calves traps lats midback lowerback'.split()
def ev(o):
 e=o.evaluated_get(bpy.context.evaluated_depsgraph_get());m=e.to_mesh();a=np.array([v.co[:] for v in m.vertices],np.float32);e.to_mesh_clear();assert np.isfinite(a).all();return a
def frame(fr):
 bpy.context.scene.frame_set(fr);bpy.context.view_layer.update()
def coords(o):
 return {k.name:np.array([v.co[:] for v in k.data],np.float32) for k in o.data.shape_keys.key_blocks}
def triangles(o):
 o.data.calc_loop_triangles();return np.array([t.vertices[:] for t in o.data.loop_triangles])
def selfpairs(p,f):
 t=BVHTree.FromPolygons(p.tolist(),f.tolist(),all_triangles=True);return {(a,b) for a,b in t.overlap(t) if a<b and not np.any(f[a,:,None]==f[b,None,:])}
def capture(o):
 return dict(weights=[tuple((g.group,float(g.weight)) for g in v.groups) for v in o.data.vertices],polygons=[tuple(p.vertices) for p in o.data.polygons],uv={l.name:[tuple(v.uv) for v in l.data] for l in o.data.uv_layers})
def open_scene(p):
 bpy.ops.wm.open_mainfile(filepath=str(p),load_ui=False,use_scripts=False)
 return [bpy.data.objects[n] for n in names]
renders=[]
def render(prefix,body):
 frame(1);sc=bpy.context.scene
 cam=bpy.data.objects['Reference_appearance_close'];sc.camera=cam
 # Left foot close-up, viewed from above-front and an outer oblique.
 for view,offset in [('front',(0,-.8,.24)),('quarter',(.55,-.55,.37)),('side',(.8,0,.25))]:
  target=Vector((.18,-.045,.055));cam.location=target+Vector(offset);cam.rotation_euler=(target-cam.location).to_track_quat('-Z','Y').to_euler();cam.data.ortho_scale=.265
  sc.render.resolution_x=720;sc.render.resolution_y=720;sc.render.resolution_percentage=100
  p=OUT/(prefix+'-foot-'+view+'.png');sc.render.filepath=str(p);bpy.ops.render.render(write_still=True);assert p.is_file();renders.append(p)
b,c=open_scene(SRC);old=coords(b);oldc=coords(c);fm=old['Basis'][:,2]<.13;meta=[capture(o) for o in (b,c)];F=triangles(b);CF=triangles(c)
base_frames={}
for fr in (1,7,13):
 frame(fr);base_frames[fr]=(ev(b),ev(c),selfpairs(ev(b),F))
render('prior',b)
b,c=open_scene(FINAL);new=coords(b);newc=coords(c);assert old.keys()==new.keys() and oldc.keys()==newc.keys()
changed=np.any(old['Basis']!=new['Basis'],axis=1);assert changed.sum()==1038 and np.all(fm[changed])
assert [capture(o) for o in (b,c)]==meta and np.array_equal(triangles(b),F) and np.array_equal(triangles(c),CF)
for k,a in old.items():assert np.array_equal(a-old['Basis'],new[k]-new['Basis']) and np.array_equal(a[~changed],new[k][~changed])
assert all(np.array_equal(oldc[k],newc[k]) for k in oldc)
frames={};cf={};ft=np.any(fm[F],axis=1)
for fr in (1,7,13):
 frame(fr);p=ev(b);cp=ev(c);op,oc,sp=base_frames[fr]
 assert np.array_equal(p[~changed],op[~changed]) and np.array_equal(cp,oc)
 assert selfpairs(p,F)=={ab for ab in sp if not (ft[ab[0]] or ft[ab[1]])}
 frames[fr]=p;cf[fr]=cp
render('corrected',b)
for p in renders:
 im=bpy.data.images.load(str(p),check_existing=False);assert tuple(im.size)==(720,720);a=np.empty(len(im.pixels),np.float32);im.pixels.foreach_get(a);assert np.isfinite(a).all() and np.std(a[::4])>.025;bpy.data.images.remove(im)
ctrl=bpy.data.objects['BF_REFERENCE_LEVELS_0_TO_12'];ctrl.animation_data_clear()
for z in zones:ctrl[z]=0.
ctrl.update_tag();bpy.context.view_layer.update();zero=ev(b);checks=0
for z in zones:
 for lv in range(13):
  ctrl[z]=float(lv);ctrl.update_tag();bpy.context.view_layer.update()
  for o in (b,c):
   for other in zones:
    t=lv/12 if other==z else 0
    assert abs(o.data.shape_keys.key_blocks[other.upper()+'_VOLUME'].value-t)<1e-6
    assert abs(o.data.shape_keys.key_blocks[other.upper()+'_RELIEF'].value-(.35*t+.65*t*t))<1e-6
   p=ev(o);checks+=1
   if o==b:assert np.array_equal(p[fm],zero[fm])
 ctrl[z]=0.;ctrl.update_tag();bpy.context.view_layer.update()
 assert np.array_equal(ev(b),zero)
print('ZONE_PASS',checks,flush=True)
bpy.ops.wm.read_factory_settings(use_empty=True);bpy.ops.import_scene.gltf(filepath=str(GLB))
meshes=[o for o in bpy.data.objects if o.type=='MESH' and o.data.shape_keys];assert len(meshes)==2
ib=max(meshes,key=lambda o:len(o.data.vertices));ic=min(meshes,key=lambda o:len(o.data.vertices));rig=next(o for o in bpy.data.objects if o.type=='ARMATURE')
for prefix,degree in [('upperarm',14),('thigh',3)]:
 for side,sign in [('L',1),('R',-1)]:
  bone=rig.pose.bones[prefix+'_'+side];bone.rotation_mode='QUATERNION';axis=bone.bone.matrix_local.to_quaternion().inverted()@Vector((0,1,0));bone.rotation_quaternion=Quaternion(axis,math.radians(sign*degree))
def nearest(a,b):
 t=KDTree(len(b))
 for i,v in enumerate(b):t.insert(Vector(v),i)
 t.balance();return max(float(t.find(Vector(v))[2]) for v in a)
errors=[]
for fr in (1,7,13):
 t=(fr-1)/12
 for o in meshes:
  for k in o.data.shape_keys.key_blocks:k.value=0. if k.name=='Basis' else t if k.name.endswith('_VOLUME') else .35*t+.65*t*t
 bpy.context.view_layer.update();p=ev(ib);c=ev(ic)
 row=dict(frame=fr,bodyMaxErrorM=max(nearest(p,frames[fr]),nearest(frames[fr],p)),clothMaxErrorM=max(nearest(c,cf[fr]),nearest(cf[fr],c)))
 assert max(row['bodyMaxErrorM'],row['clothMaxErrorM'])<5e-5,row
 errors.append(row);print('GLB_PARITY',row,flush=True)
# Mesh-level transfer proof: all embedded image bytes have the same hashes as prior GLB.
def image_hashes(p):
 b=p.read_bytes();n=struct.unpack_from('<I',b,12)[0];doc=json.loads(b[20:20+n]);start=28+n
 return sorted(hashlib.sha256(b[start+doc['bufferViews'][im['bufferView']].get('byteOffset',0):start+doc['bufferViews'][im['bufferView']].get('byteOffset',0)+doc['bufferViews'][im['bufferView']]['byteLength']]).hexdigest() for im in doc['images'])
assert image_hashes(GLB)==image_hashes(ROOT/'reference-leg-detail-run02/reference-body-leg-detail.glb')
report=dict(status='INDEPENDENT_SCENE_AND_EXPORT_PASS_VISUAL_PENDING',visualAccepted=False,sourceSha256=sha(SRC),candidateSha256=sha(FINAL),glbSha256=sha(GLB),scriptSha256=sha(__file__),protectedVertices=int((~changed).sum()),morphDeltasExact=True,independentMeshStateChecks=checks,gltfReimportErrors=errors,gltfImageBytesExact=True,renders=[dict(name=p.name,bytes=p.stat().st_size,sha256=sha(p)) for p in renders],limits=['Nearest-vertex parity is not an all-motion guarantee','No browser or physical mobile validation in this script','No owner acceptance'])
(OUT/'READBACK.json').write_text(json.dumps(report,indent=2,allow_nan=False),encoding='utf-8');print('READBACK_PASS',json.dumps(report),flush=True)
