"""Local isolated foot topology correction. No changes to game or source scene."""
import bpy,numpy as np,hashlib,json,sys,struct
from pathlib import Path
from collections import defaultdict
from mathutils.bvhtree import BVHTree
from mathutils import Quaternion,Vector
ROOT=Path.cwd()/'.bodyforge-qa/reference-canon'
SRC=ROOT/'reference-leg-detail-run02/BODYFORGE_REFERENCE_LEG_DETAIL.blend'
PIN='33335ce5afe9fe47d822bb9e16a5ddfd47159ce18c11729bece119edcc5e0f0b'
run=sys.argv[sys.argv.index('--')+1] if '--' in sys.argv else '01'
assert run in ('01','02','03')
OUT=ROOT/('reference-foot-repair-run'+run)
BODY='BF_Reference_FullBody_DRAFT';CLOTH='BF_Reference_ShortTrunks_DRAFT';RIG='BF_Reference_Rig_DRAFT';CTRL='BF_REFERENCE_LEVELS_0_TO_12'
ZONES='shoulders biceps triceps forearms chest abs obliques quads hamstrings glutes calves traps lats midback lowerback'.split()
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
assert sha(SRC)==PIN and not OUT.exists()
def load(path):
 bpy.ops.wm.open_mainfile(filepath=str(path),load_ui=False,use_scripts=False)
 return bpy.context.scene,bpy.data.objects[BODY],bpy.data.objects[CLOTH],bpy.data.objects[RIG]
def arrays(o):
 r={}
 for k in o.data.shape_keys.key_blocks:
  a=np.empty(len(k.data)*3,np.float32);k.data.foreach_get('co',a);assert np.isfinite(a).all();r[k.name]=a.reshape(-1,3)
 return r
def eq(a,b):return a.keys()==b.keys() and all(np.array_equal(a[k],b[k]) for k in a)
def topo(o):
 o.data.calc_loop_triangles();return np.array([t.vertices[:] for t in o.data.loop_triangles],np.int64)
def meta(o):
 return dict(polygons=[tuple(p.vertices) for p in o.data.polygons],groups=[g.name for g in o.vertex_groups],weights=[tuple((g.group,float(g.weight)) for g in v.groups) for v in o.data.vertices],uv={l.name:[tuple(v.uv) for v in l.data] for l in o.data.uv_layers},materials=[m.name for m in o.data.materials])
def rigmeta(r):
 return {b.name:(tuple(tuple(x) for x in b.matrix_local),b.parent.name if b.parent else None) for b in r.data.bones}
def tex():
 return {im.name:hashlib.sha256(bytes(im.packed_file.data)).hexdigest() for im in bpy.data.images if im.packed_file}
def acc():
 return {o.name:np.array([v.co[:] for v in o.data.vertices],np.float32) for o in bpy.data.objects if o.type=='MESH' and o.name.startswith('BF_Foundation_')}
def ev(o,world=False):
 e=o.evaluated_get(bpy.context.evaluated_depsgraph_get());m=e.to_mesh()
 p=np.array([(e.matrix_world@v.co if world else v.co)[:] for v in m.vertices]);e.to_mesh_clear();assert np.isfinite(p).all();return p
def tree(p,f):return BVHTree.FromPolygons(p.tolist(),f.tolist(),all_triangles=True)
def pairs(p,f):
 t=tree(p,f);return {(a,b) for a,b in t.overlap(t) if a<b and not np.any(f[a,:,None]==f[b,None,:])}
def normals(p,f):
 n=np.cross(p[f[:,1]]-p[f[:,0]],p[f[:,2]]-p[f[:,0]]);a=np.linalg.norm(n,axis=1);return n,a,n/np.maximum(a[:,None],1e-20)
def fairing(base,E,ids,mask):
 a=np.r_[E[:,0],E[:,1]];b=np.r_[E[:,1],E[:,0]];degree=np.bincount(a,minlength=len(base));ring=np.full(len(base),99);ring[ids]=0
 for i in range(1,4):
  sel=(ring[a]==i-1)&(ring[b]==99);ring[b[sel]]=i
 w=np.clip((4-ring)/4,0,1)**2;w[~mask|(degree==0)]=0
 q=base.copy()
 for _ in range(3):
  accum=np.stack([np.bincount(a,weights=q[b,j],minlength=len(q)) for j in range(3)],axis=1)
  q=q+.5*w[:,None]*(accum/np.maximum(degree[:,None],1)-q)
 return q
scene,body,cloth,rig=load(SRC);orig=arrays(body);oldcloth=arrays(cloth)
expected={'Basis'}|{z.upper()+'_'+t for z in ZONES for t in ('VOLUME','RELIEF')}
assert set(orig)==set(oldcloth)==expected and len(orig['Basis'])==42342 and body.data.shape_keys.use_relative
base=orig['Basis'].astype(np.float64);F=topo(body);CF=topo(cloth);foot=base[:,2]<.13;ft=np.any(foot[F],axis=1);ff=F[ft]
raw=pairs(base,ff);ids=np.array(sorted({int(v) for ab in raw for j in ab for v in ff[j]}))
assert len(raw)==222 and len(ids)==218 and all(np.array_equal(a[foot],orig['Basis'][foot]) for a in orig.values())
E=np.array([e.vertices[:] for e in body.data.edges]);q=fairing(base,E,ids,foot)
probe=ROOT/'foot-probe-v2-20261211/best.npy'
probeMatch=bool(probe.exists() and np.array_equal(q,np.load(probe,allow_pickle=False)))
assert probeMatch,'Reproduction mismatch'
Q=q.astype(np.float32);changed=np.any(Q!=orig['Basis'],axis=1);mm=float(np.linalg.norm(Q-base,axis=1).max()*1000)
assert changed.any() and np.all(foot[changed]) and mm<1 and not pairs(Q,ff)
n,a,u=normals(base,F);m,b,v=normals(Q.astype(np.float64),F);ratio=b[a>1e-10]/a[a>1e-10]
adj=defaultdict(list)
for i in np.flatnonzero(ft):
 f=F[i]
 for j,k in ((0,1),(1,2),(2,0)):adj[tuple(sorted((int(f[j]),int(f[k]))))].append(int(i))
i,j=np.array([x for x in adj.values() if len(x)==2]).T
d0=(u[i]*u[j]).sum(1);d1=(v[i]*v[j]).sum(1);flips=np.flatnonzero((n*m).sum(1)<0)
assert ratio.min()>=.25 and not np.any(d1<-.3)
for k in flips:
 near=(i==k)|(j==k);assert np.all(foot[F[k]]) and np.any(d0[near]<-.3) and np.all(d1[near]>=-.3)
quality=dict(minAreaRatio=float(ratio.min()),oldSharpFolds=int((d0<-.3).sum()),newSharpFolds=int((d1<-.3).sum()),reorientedPreviouslyFoldedTriangles=flips.tolist())
print('REST_PASS',int(changed.sum()),mm,quality,flush=True)
metadata=(meta(body),meta(cloth),rigmeta(rig),tex(),acc())
def frame(f):
 scene.frame_set(f);bpy.context.view_layer.update()
def snap():
 p=ev(body);c=ev(cloth);return p,c,pairs(p,F),set(tree(ev(body,True),F).overlap(tree(ev(cloth,True),CF)))
def fp(p):return {ab for ab in p if ft[ab[0]] or ft[ab[1]]}
before={}
for fr in range(1,14):
 frame(fr);before[fr]=snap();assert len(fp(before[fr][2]))==222
def apply(a):
 for k,p in a.items():body.data.shape_keys.key_blocks[k].data.foreach_set('co',p.ravel())
 body.data.update();bpy.context.view_layer.update()
new={k:a.copy() for k,a in orig.items()}
for a in new.values():a[changed]=Q[changed]
assert all(np.array_equal(a-orig['Basis'],new[k]-Q) for k,a in orig.items())
apply(new)
def verify_frames():
 rows=[]
 for fr in range(1,14):
  frame(fr);p,c,sp,gp=snap();op,oc,osp,ogp=before[fr]
  assert not fp(sp) and sp==osp-fp(osp) and gp==ogp,(fr,len(sp),len(fp(sp)),len(sp-osp))
  assert np.array_equal(p[~changed],op[~changed]) and np.array_equal(c,oc)
  rows.append(dict(frame=fr,baselineFootPairs=len(fp(osp)),candidateFootPairs=len(fp(sp)),baselineBodyPairs=len(osp),candidateBodyPairs=len(sp),newBodyPairs=len(sp-osp),bodyClothPairs=len(gp)))
 return rows
rows=verify_frames();print('GROWTH_PASS',json.dumps(rows),flush=True)
# Nearby foot articulation: change only ankle bones, compare baseline and candidate under identical poses.
pose_rows=[]
foot_bones=[b for b in rig.pose.bones if b.name in ('foot_L','foot_R')]
assert len(foot_bones)==2,[b.name for b in rig.pose.bones]
saved={b.name:(b.rotation_mode,b.matrix_basis.copy()) for b in foot_bones}
for ang in (-10,-5,0,5,10):
 for fr in (1,7,13):
  frame(fr)
  for b in foot_bones:
   b.matrix_basis=saved[b.name][1];b.rotation_mode='QUATERNION'
   axis=b.bone.matrix_local.to_quaternion().inverted()@Vector((1,0,0))
   b.rotation_quaternion=b.rotation_quaternion@Quaternion(axis,np.deg2rad(ang))
  bpy.context.view_layer.update();apply(orig);p,c,sp,gp=snap();apply(new);p2,c2,sp2,gp2=snap()
  assert not fp(sp2) and sp2==sp-fp(sp) and gp2==gp,(ang,fr,len(fp(sp2)),len(sp2-sp))
  assert np.array_equal(p2[~changed],p[~changed]) and np.array_equal(c,c2)
  pose_rows.append(dict(ankleDegrees=ang,frame=fr,baselineFootPairs=len(fp(sp)),candidateFootPairs=len(fp(sp2)),newBodyPairs=len(sp2-sp),bodyClothPairs=len(gp2)))
for b in foot_bones:b.rotation_mode=saved[b.name][0];b.matrix_basis=saved[b.name][1]
# Restore original representation exactly by reopening source before final authoring.
scene,body,cloth,rig=load(SRC);apply(new);assert verify_frames()==rows
assert eq(arrays(body),new) and eq(arrays(cloth),oldcloth)
assert (meta(body),meta(cloth),rigmeta(rig),tex())==metadata[:4] and eq(acc(),metadata[4])
print('ANKLE_PASS',json.dumps(pose_rows),flush=True)
OUT.mkdir(exist_ok=False);candidate=OUT/'BODYFORGE_REFERENCE_FOOT_REPAIR.blend'
frame(13);scene['visual_acceptance']='NOT_ACCEPTED; local foot topology repair only'
bpy.ops.wm.save_as_mainfile(filepath=str(candidate))
scene,body,cloth,rig=load(candidate)
assert eq(arrays(body),new) and eq(arrays(cloth),oldcloth) and eq(acc(),metadata[4])
assert (meta(body),meta(cloth),rigmeta(rig),tex())==metadata[:4]
assert np.array_equal(topo(body),F) and np.array_equal(topo(cloth),CF)
assert verify_frames()==rows and sha(SRC)==PIN
frame(1);bpy.ops.object.select_all(action='DESELECT')
for o in [body,rig,cloth]+[o for o in bpy.data.objects if o.type=='MESH' and o.name.startswith('BF_Foundation_')]:o.select_set(True)
bpy.context.view_layer.objects.active=body
glb=OUT/'reference-body-foot-repair.glb'
bpy.ops.export_scene.gltf(filepath=str(glb),export_format='GLB',use_selection=True,export_animations=False,export_morph=True,export_normals=True,export_yup=True)
b=glb.read_bytes();assert struct.unpack_from('<3I',b)==(0x46546c67,2,len(b))
doc=json.loads(b[20:20+struct.unpack_from('<I',b,12)[0]])
morphs=[m for m in doc['meshes'] if m.get('extras',{}).get('targetNames')]
assert len(morphs)==2 and len(doc['skins'])==1 and all(set(m['extras']['targetNames'])==expected-{'Basis'} for m in morphs)
assert all(len(p['targets'])==30 for m in morphs for p in m['primitives']) and all('uri' not in im for im in doc.get('images',[]))
receipt=dict(status='SCENE_GROWTH_POSE_READBACK_PASS_GLB_STRUCTURE_ONLY',visualAccepted=False,sourceSha256=PIN,scriptSha256=sha(__file__),reproducedProbeExactly=probeMatch,parameters=dict(radius=3,exponent=2,iterations=3),changedVertices=int(changed.sum()),protectedVertices=int((~changed).sum()),maxChangeMm=mm,geometryQuality=quality,morphDeltasExact=True,topologyWeightsUVRigTexturesAccessoriesExact=True,growthFrames=rows,reopenedGrowthFrames=rows,poseSamples=pose_rows,files=[dict(name=p.name,bytes=p.stat().st_size,sha256=sha(p)) for p in (candidate,glb)],limits=['No arbitrary animation, GLB reimport or browser validation in this script','23 head and 12 garment self-contacts not addressed','No visual acceptance or game activation'])
(OUT/'receipt.json').write_text(json.dumps(receipt,indent=2,allow_nan=False),encoding='utf-8')
print('FOOT_REPAIR_PASS',json.dumps({k:v for k,v in receipt.items() if k not in ('growthFrames','reopenedGrowthFrames','poseSamples')}),flush=True)
