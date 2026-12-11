"""Author isolated garment contact repair after the verified foot repair."""
import bpy,numpy as np,hashlib,json,math,struct
from pathlib import Path
from mathutils.bvhtree import BVHTree
from mathutils import Quaternion,Vector
root=Path.cwd()/'.bodyforge-qa/reference-canon'
src=root/'reference-foot-repair-run01/BODYFORGE_REFERENCE_FOOT_REPAIR.blend'
out=root/'reference-garment-contact-run01'
pin='3c9e0b0ef0db3c140d17d49edddd0c3d5316d7a1b059c987299d4e5eb4cc22fc'
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
assert sha(src)==pin and not out.exists()
def load(p):
 bpy.ops.wm.open_mainfile(filepath=str(p),load_ui=False,use_scripts=False)
 return (bpy.context.scene,bpy.data.objects['BF_Reference_FullBody_DRAFT'],bpy.data.objects['BF_Reference_ShortTrunks_DRAFT'],bpy.data.objects['BF_Reference_Rig_DRAFT'],bpy.data.objects['BF_REFERENCE_LEVELS_0_TO_12'])
scene,body,cloth,rig,ctrl=load(src)
zones='shoulders biceps triceps forearms chest abs obliques quads hamstrings glutes calves traps lats midback lowerback'.split()
def arrays(o):
 r={}
 for k in o.data.shape_keys.key_blocks:
  a=np.empty(len(k.data)*3,np.float32);k.data.foreach_get('co',a);r[k.name]=a.reshape(-1,3)
 return r
def equal(a,b):return a.keys()==b.keys() and all(np.array_equal(a[k],b[k]) for k in a)
def metadata(o):
 return dict(topology=[tuple(p.vertices) for p in o.data.polygons],weights=[tuple((g.group,float(g.weight)) for g in v.groups) for v in o.data.vertices],uv={l.name:[tuple(v.uv) for v in l.data] for l in o.data.uv_layers},materials=[m.name for m in o.data.materials])
def tex():return {im.name:hashlib.sha256(bytes(im.packed_file.data)).hexdigest() for im in bpy.data.images if im.packed_file}
def bones():return {b.name:tuple(tuple(v) for v in b.matrix_local) for b in rig.data.bones}
def acc():return {o.name:np.array([v.co[:] for v in o.data.vertices],np.float32) for o in bpy.data.objects if o.type=='MESH' and o.name.startswith('BF_Foundation_')}
def ev(o):
 e=o.evaluated_get(bpy.context.evaluated_depsgraph_get());m=e.to_mesh();a=np.array([v.co[:] for v in m.vertices]);e.to_mesh_clear();assert np.isfinite(a).all();return a
def tri(o):
 o.data.calc_loop_triangles();return np.array([t.vertices[:] for t in o.data.loop_triangles])
def tree(p,f):return BVHTree.FromPolygons(p.tolist(),f.tolist(),all_triangles=True)
def pairs(p,f):
 t=tree(p,f);return {(a,b) for a,b in t.overlap(t) if a<b and not np.any(f[a,:,None]==f[b,None,:])}
def snap():
 p=ev(cloth);b=ev(body);return p,b,pairs(p,F),set(tree(p,F).overlap(tree(b,BF)))
def frame(fr):
 scene.frame_set(fr);bpy.context.view_layer.update()
def apply(arr):
 for k,p in arr.items():cloth.data.shape_keys.key_blocks[k].data.foreach_set('co',p.ravel())
 cloth.data.update();bpy.context.view_layer.update()
F=tri(cloth);BF=tri(body);orig=arrays(cloth);oldbody=arrays(body);P=orig['Basis'].astype(np.float64);assert not pairs(P,F)
meta=(metadata(body),metadata(cloth),tex(),bones(),acc())
before={};union=set()
for fr in range(1,14):
 frame(fr);before[fr]=snap();assert len(before[fr][2])==12 and not before[fr][3];union|=before[fr][2]
ids=np.array(sorted({int(v) for ab in union for j in ab for v in F[j]}));assert len(union)==13 and len(ids)==17
E=np.array([e.vertices[:] for e in cloth.data.edges]);a=np.r_[E[:,0],E[:,1]];b=np.r_[E[:,1],E[:,0]];degree=np.bincount(a,minlength=len(P));ring=np.full(len(P),99);ring[ids]=0
s=(ring[a]==0)&(ring[b]==99);ring[b[s]]=1
w=np.clip((2-ring)/2,0,1)**2;q=P.copy()
for _ in range(3):
 accum=np.stack([np.bincount(a,weights=q[b,j],minlength=len(q)) for j in range(3)],axis=1);q=q+.35*w[:,None]*(accum/np.maximum(degree[:,None],1)-q)
delta=(q-P).astype(np.float32);changed=np.any(delta!=0,axis=1)
assert np.all(ring[changed]<=1) and np.linalg.norm(delta,axis=1).max()<.004 and not pairs(q,F)
new={k:v+delta for k,v in orig.items()}
assert all(np.array_equal(v[~changed],new[k][~changed]) for k,v in orig.items())
maxMorphError=max(float(np.max(abs((v-orig['Basis'])-(new[k]-new['Basis'])))) for k,v in orig.items())
assert maxMorphError<=1.2e-7
def quality(p,q):
 n=np.cross(p[F[:,1]]-p[F[:,0]],p[F[:,2]]-p[F[:,0]]);m=np.cross(q[F[:,1]]-q[F[:,0]],q[F[:,2]]-q[F[:,0]])
 d=np.linalg.norm(n,axis=1);valid=d>1e-10;ratio=np.linalg.norm(m[valid],axis=1)/d[valid]
 return dict(minAreaRatio=float(ratio.min()),collapse=int((ratio<.25).sum()),flips=int((n*m).sum(1).__lt__(0).sum()))
rest=quality(P,q);assert rest['collapse']==rest['flips']==0
def check_case(label,baseline,require_zero=True):
 p,b,sp,gp=snap();op,ob,osp,ogp=baseline
 assert np.array_equal(b,ob) and np.array_equal(p[~changed],op[~changed])
 r=dict(case=label,oldSelfPairs=len(osp),newSelfPairs=len(sp),addedSelfPairs=len(sp-osp),addedBodyClothPairs=len(gp-ogp),bodyClothPairs=len(gp),**quality(op,p))
 assert r['addedSelfPairs']==r['addedBodyClothPairs']==r['collapse']==r['flips']==0,r
 if require_zero:assert r['newSelfPairs']==r['bodyClothPairs']==0,r
 return r
apply(new);growth=[]
for fr in range(1,14):
 frame(fr);growth.append(check_case(fr,before[fr]))
print('GARMENT_13_LEVEL_PASS',flush=True)
ctrl.animation_data_clear()
def levels(sel,lv):
 for z in zones:ctrl[z]=float(lv if sel=='all' or z in sel else 0)
 ctrl.update_tag();bpy.context.view_layer.update()
def compare(label,require_zero=True):
 apply(orig);baseline=snap();apply(new);return check_case(label,baseline,require_zero)
samples=[]
for z in zones:
 for lv in (6,12):
  levels((z,),lv);samples.append(compare([z,lv]))
rng=np.random.default_rng(20261211)
for _ in range(12):
 values={z:int(v) for z,v in zip(zones,rng.integers(0,13,len(zones)))}
 for z,v in values.items():ctrl[z]=float(v)
 ctrl.update_tag();bpy.context.view_layer.update();samples.append(compare(values))
print('GARMENT_MIXED_PASS',len(samples),flush=True)
# Nearby adduction is separately qualified; no unrestricted motion claim.
pose=[]
for deg in (0,1.5,3,4.5):
 for side,sign in [('L',1),('R',-1)]:
  bone=rig.pose.bones['thigh_'+side];bone.rotation_mode='QUATERNION';axis=bone.bone.matrix_local.to_quaternion().inverted()@Vector((0,1,0));bone.rotation_quaternion=Quaternion(axis,math.radians(sign*deg))
 bpy.context.view_layer.update()
 for lv in (0,6,12):
  levels('all',lv);pose.append(compare(dict(degrees=deg,level=lv),False))
print('GARMENT_POSE_PASS',json.dumps(pose),flush=True)
# Restore exact original controller/pose by reopening source.
scene,body,cloth,rig,ctrl=load(src);apply(new);assert equal(arrays(body),oldbody)
assert (metadata(body),metadata(cloth),tex(),bones())==meta[:4] and equal(acc(),meta[4])
for fr in range(1,14):
 frame(fr);assert check_case(fr,before[fr])==growth[fr-1]
out.mkdir(exist_ok=False);blend=out/'BODYFORGE_REFERENCE_GARMENT_CONTACT.blend';frame(13);scene['visual_acceptance']='NOT_ACCEPTED; local garment contact candidate'
bpy.ops.wm.save_as_mainfile(filepath=str(blend))
scene,body,cloth,rig,ctrl=load(blend);assert equal(arrays(body),oldbody) and equal(arrays(cloth),new)
assert (metadata(body),metadata(cloth),tex(),bones())==meta[:4] and equal(acc(),meta[4])
for fr in range(1,14):
 frame(fr);assert check_case(fr,before[fr])==growth[fr-1]
frame(1);bpy.ops.object.select_all(action='DESELECT')
for o in [body,rig,cloth]+[o for o in bpy.data.objects if o.type=='MESH' and o.name.startswith('BF_Foundation_')]:o.select_set(True)
bpy.context.view_layer.objects.active=body
glb=out/'reference-body-garment-contact.glb';bpy.ops.export_scene.gltf(filepath=str(glb),export_format='GLB',use_selection=True,export_animations=False,export_morph=True,export_normals=True,export_yup=True)
bb=glb.read_bytes();assert struct.unpack_from('<3I',bb)==(0x46546c67,2,len(bb))
doc=json.loads(bb[20:20+struct.unpack_from('<I',bb,12)[0]]);mm=[m for m in doc['meshes'] if m.get('extras',{}).get('targetNames')]
assert len(mm)==2 and len(doc['skins'])==1 and all(len(m['extras']['targetNames'])==30 for m in mm)
receipt=dict(status='SCENE_GROWTH_READBACK_PASS_GLB_STRUCTURE_ONLY',visualAccepted=False,sourceSha256=pin,scriptSha256=sha(__file__),parameters=dict(radius=1,exponent=2,iterations=3,strength=.35),contactVertices=len(ids),changedVertices=int(changed.sum()),totalClothVertices=len(P),maxChangeMm=float(np.linalg.norm(delta,axis=1).max()*1000),maxMorphDeltaErrorM=maxMorphError,restQuality=rest,bodyAllShapeKeysExact=True,topologyWeightsUVRigTexturesAccessoriesExact=True,growthFrames=growth,independentAndMixedSamples=samples,nearbyPoseSamples=pose,files=[dict(name=p.name,bytes=p.stat().st_size,sha256=sha(p)) for p in (blend,glb)],limits=['No arbitrary animation or physical mobile verification','GLB structure only; independent reimport and visual inspection pending','No production or game save changes'])
(out/'receipt.json').write_text(json.dumps(receipt,indent=2,allow_nan=False),encoding='utf-8')
assert sha(src)==pin
print('GARMENT_CONTACT_PASS',json.dumps({k:v for k,v in receipt.items() if k not in ('growthFrames','independentAndMixedSamples','nearbyPoseSamples')}),flush=True)
