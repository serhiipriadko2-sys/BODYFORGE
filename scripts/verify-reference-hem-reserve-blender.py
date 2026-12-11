"""Independent export, protected-buffer and visual readback for the hem candidate."""
import bpy,numpy as np,hashlib,json,math,struct
from pathlib import Path
from mathutils import Quaternion,Vector
from mathutils.kdtree import KDTree
from mathutils.bvhtree import BVHTree
ROOT=Path.cwd()/'.bodyforge-qa/reference-canon'
SRC=ROOT/'reference-garment-hem-run01/BODYFORGE_REFERENCE_GARMENT_HEM.blend'
OUT=ROOT/'reference-garment-hem-reserve-run01'
FINAL=OUT/'BODYFORGE_REFERENCE_GARMENT_HEM_RESERVE.blend'
GLB=OUT/'reference-body-garment-hem-reserve.glb'
PREV=ROOT/'reference-garment-hem-run01/reference-body-garment-hem.glb'
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
r=json.loads((OUT/'receipt.json').read_text(encoding='utf-8'));assert sha(SRC)==r['sourceSha256']
for f in r['files']:
 p=OUT/f['name'];assert p.stat().st_size==f['bytes'] and sha(p)==f['sha256']
assert not (OUT/'READBACK.json').exists()
names=['BF_Reference_FullBody_DRAFT','BF_Reference_ShortTrunks_DRAFT']
zones='shoulders biceps triceps forearms chest abs obliques quads hamstrings glutes calves traps lats midback lowerback'.split()
delta=np.load(ROOT/'garment-hem-reserve-local-20261211/best-delta.npy',allow_pickle=False);assert sha(ROOT/'garment-hem-reserve-local-20261211/best-delta.npy')==r['deltaSha256'];changed=np.any(delta!=0,axis=1)
def ev(o):
 e=o.evaluated_get(bpy.context.evaluated_depsgraph_get());m=e.to_mesh();a=np.array([v.co[:] for v in m.vertices],np.float32);e.to_mesh_clear();assert np.isfinite(a).all();return a
def frame(fr):
 bpy.context.scene.frame_set(fr);bpy.context.view_layer.update()
def coords(o):
 return {k.name:np.array([v.co[:] for v in k.data],np.float32) for k in o.data.shape_keys.key_blocks}
def triangles(o):
 o.data.calc_loop_triangles();return np.array([t.vertices[:] for t in o.data.loop_triangles])
def tree(p,f):return BVHTree.FromPolygons(p.tolist(),f.tolist(),all_triangles=True)
def selfpairs(p,f,ids=None):
 t=tree(p,f);logical=f if ids is None else ids[f]
 return {(a,b) for a,b in t.overlap(t) if a<b and not np.any(logical[a,:,None]==logical[b,None,:])}
def open_scene(p):
 bpy.ops.wm.open_mainfile(filepath=str(p),load_ui=False,use_scripts=False)
 return [bpy.data.objects[n] for n in names]
renders=[]
def render(prefix):
 sc=bpy.context.scene;cam=bpy.data.objects['Reference_appearance_close'];sc.camera=cam
 for fr in (1,13):
  frame(fr)
  for view,offset in [('front',(0,-3,0)),('side',(3,0,0)),('back',(0,3,0)),('low-quarter',(2.5,-3,-.6))]:
   target=Vector((0,-.015,.82));cam.location=target+Vector(offset);cam.rotation_euler=(target-cam.location).to_track_quat('-Z','Y').to_euler();cam.data.ortho_scale=.55
   sc.render.resolution_x=720;sc.render.resolution_y=720;sc.render.resolution_percentage=100
   p=OUT/(prefix+'-hem-'+str(fr)+'-'+view+'.png');sc.render.filepath=str(p);bpy.ops.render.render(write_still=True);assert p.is_file();renders.append(p)
b,c=open_scene(SRC);old=coords(b);oldc=coords(c);oldF=triangles(c)
old_frames={}
for fr in (1,7,13):
 frame(fr);old_frames[fr]=(ev(b),ev(c))
render('v3')
v4=ROOT/'reference-garment-hem-finish-run01/BODYFORGE_REFERENCE_GARMENT_HEM_FINISH.blend'
assert sha(v4)==r['v4Sha256']
b4,c4=open_scene(v4)
assert all(np.array_equal(old[k],coords(b4)[k]) for k in old)
render('v4')
b,c=open_scene(FINAL);new=coords(b);newc=coords(c);F=triangles(b);CF=triangles(c)
assert old.keys()==new.keys() and oldc.keys()==newc.keys()
assert all(np.array_equal(old[k],new[k]) for k in old)
assert all(np.array_equal(oldc[k]+delta,newc[k]) and np.array_equal(oldc[k][~changed],newc[k][~changed]) for k in oldc)
assert np.array_equal(oldF,CF)
frames={};cf={}
for fr in (1,7,13):
 frame(fr);p=ev(b);cp=ev(c);op,oc=old_frames[fr]
 assert np.array_equal(p,op) and np.array_equal(cp[~changed],oc[~changed])
 assert not selfpairs(cp,CF) and not tree(cp,CF).overlap(tree(p,F))
 frames[fr]=p;cf[fr]=cp
render('candidate')
for p in renders:
 im=bpy.data.images.load(str(p),check_existing=False);assert tuple(im.size)==(720,720);a=np.empty(len(im.pixels),np.float32);im.pixels.foreach_get(a);assert np.isfinite(a).all() and np.std(a[::4])>.025;bpy.data.images.remove(im)
# Decode actual binary accessors, comparing all unaffected mesh arrays and
# embedded texture bytes independently of buffer offsets.
def decode(p):
 b=p.read_bytes();assert struct.unpack_from('<3I',b)==(0x46546c67,2,len(b))
 n=struct.unpack_from('<I',b,12)[0];doc=json.loads(b[20:20+n]);start=28+n
 return doc,b[start:]
def view(d,b,i):
 v=d['bufferViews'][i];s=v.get('byteOffset',0);return b[s:s+v['byteLength']]
def accessor(d,b,i):
 a=d['accessors'][i];kind=a['type'];ct=a['componentType']
 sz={5120:1,5121:1,5122:2,5123:2,5125:4,5126:4}[ct]*{'SCALAR':1,'VEC2':2,'VEC3':3,'VEC4':4,'MAT4':16}[kind]
 if 'bufferView' in a:
  bv=d['bufferViews'][a['bufferView']];raw=view(d,b,a['bufferView']);off=a.get('byteOffset',0);stride=bv.get('byteStride',sz)
  ar=bytearray(b''.join(raw[off+j*stride:off+j*stride+sz] for j in range(a['count'])))
 else:ar=bytearray(a['count']*sz)
 if 'sparse' in a:
  sp=a['sparse'];idx=sp['indices'];val=sp['values'];ir=view(d,b,idx['bufferView']);vr=view(d,b,val['bufferView'])
  k={5121:1,5123:2,5125:4}[idx['componentType']];io=idx.get('byteOffset',0);vo=val.get('byteOffset',0)
  for j in range(sp['count']):
   n=int.from_bytes(ir[io+j*k:io+(j+1)*k],'little');ar[n*sz:(n+1)*sz]=vr[vo+j*sz:vo+(j+1)*sz]
 return (kind,ct,a['count'],bool(a.get('normalized',False)),hashlib.sha256(ar).hexdigest())
def signatures(d,b,m):
 return [(p.get('mode',4),accessor(d,b,p['indices']) if 'indices' in p else None,{k:accessor(d,b,i) for k,i in p['attributes'].items()},[{k:accessor(d,b,i) for k,i in t.items()} for t in p.get('targets',[])]) for p in m['primitives']]
d0,b0=decode(PREV);d1,b1=decode(GLB)
m0={m['name']:m for m in d0['meshes']};m1={m['name']:m for m in d1['meshes']};assert m0.keys()==m1.keys()
protected=[];clothkey=next(k for k in m0 if 'Trunks' in k)
for k in m0:
 if k==clothkey:continue
 assert signatures(d0,b0,m0[k])==signatures(d1,b1,m1[k]),k
 protected.append(k)
assert sorted(hashlib.sha256(view(d0,b0,im['bufferView'])).hexdigest() for im in d0['images'])==sorted(hashlib.sha256(view(d1,b1,im['bufferView'])).hexdigest() for im in d1['images'])
print('PROTECTED_GLB_BUFFERS_PASS',protected,flush=True)
# Exporter normals can change vertex splits. The new imported mesh is checked
# against author coordinates and original UV/weight/driver metadata is checked
# in the author script, not inferred from equal vertex counts.
# Reimport and test mesh topology using mapping to the Blender basis. Export
# may duplicate seam vertices for UVs; logical adjacency must not treat a
# split copy as an independent geometric vertex.
bpy.ops.wm.read_factory_settings(use_empty=True);bpy.ops.import_scene.gltf(filepath=str(GLB))
meshes=[o for o in bpy.data.objects if o.type=='MESH' and o.data.shape_keys];assert len(meshes)==2
ib=max(meshes,key=lambda o:len(o.data.vertices));ic=min(meshes,key=lambda o:len(o.data.vertices));rig=next(o for o in bpy.data.objects if o.type=='ARMATURE')
def nearest_map(a,b):
 t=KDTree(len(b))
 for i,v in enumerate(b):t.insert(Vector(v),i)
 t.balance();rows=[t.find(Vector(v)) for v in a];return np.array([x[1] for x in rows]),max(float(x[2]) for x in rows)
# Imported base mesh and Blender original Basis are expressed in the same local axes.
cmap,err=nearest_map(coords(ic)['Basis'],newc['Basis']);assert err<5e-5 and len(set(cmap))==len(newc['Basis']),err
IF=triangles(ib);ICF=triangles(ic)
def canonical(f):
 f=tuple(map(int,f));return min(f[i:]+f[:i] for i in range(len(f)))
assert {canonical(cmap[f]) for f in ICF}=={canonical(f) for f in CF}
assert len(ICF)==len(CF)
for prefix,degree in [('upperarm',14),('thigh',3)]:
 for side,sign in [('L',1),('R',-1)]:
  bone=rig.pose.bones[prefix+'_'+side];bone.rotation_mode='QUATERNION';axis=bone.bone.matrix_local.to_quaternion().inverted()@Vector((0,1,0));bone.rotation_quaternion=Quaternion(axis,math.radians(sign*degree))
errors=[]
for fr in (1,7,13):
 t=(fr-1)/12
 for o in meshes:
  for k in o.data.shape_keys.key_blocks:k.value=0. if k.name=='Basis' else t if k.name.endswith('_VOLUME') else .35*t+.65*t*t
 bpy.context.view_layer.update();p=ev(ib);c=ev(ic)
 row=dict(frame=fr,bodyMaxErrorM=max(nearest_map(p,frames[fr])[1],nearest_map(frames[fr],p)[1]),clothMaxErrorM=max(nearest_map(c,cf[fr])[1],nearest_map(cf[fr],c)[1]),selfPairs=len(selfpairs(c,ICF,cmap)),bodyPairs=len(tree(c,ICF).overlap(tree(p,IF))))
 assert max(row['bodyMaxErrorM'],row['clothMaxErrorM'])<5e-5 and row['selfPairs']==row['bodyPairs']==0,row
 errors.append(row);print('GLB_PARITY',row,flush=True)
report=dict(status='INDEPENDENT_HEM_RESERVE_EXPORT_AND_RENDER_PASS_VISUAL_PENDING',visualAccepted=False,sourceSha256=sha(SRC),candidateSha256=sha(FINAL),glbSha256=sha(GLB),scriptSha256=sha(__file__),protectedGLBMeshes=protected,embeddedImageBytesExact=True,clothTriangleTopologyExact=True,gltfReimportErrors=errors,renders=[dict(name=p.name,bytes=p.stat().st_size,sha256=sha(p)) for p in renders],limits=['Only discrete tested poses','Visual/coverage acceptance is separate','No game activation'])
(OUT/'READBACK.json').write_text(json.dumps(report,indent=2,allow_nan=False),encoding='utf-8');print('HEM_READBACK_PASS',json.dumps({k:v for k,v in report.items() if k!='renders'}),flush=True)
