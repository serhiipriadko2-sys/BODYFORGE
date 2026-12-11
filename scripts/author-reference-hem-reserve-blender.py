"""Author bounded V5 hem reserve candidate. Compare triangle metrics to pinned V3; compare preserved V4 asset separately."""
import bpy,numpy as np,hashlib,json,math,struct
from pathlib import Path
from mathutils import Quaternion,Vector
from mathutils.bvhtree import BVHTree
root=Path.cwd()/'.bodyforge-qa/reference-canon'
src=root/'reference-garment-hem-run01/BODYFORGE_REFERENCE_GARMENT_HEM.blend'
pin='0d8d562c92abcc1b82b903a69cbde8f15e53fbb80e25ccc35a7133b5af243b72'
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
assert sha(src)==pin
probe=root/'garment-hem-reserve-local-20261211';r=json.loads((probe/'results.json').read_text(encoding='utf-8'));assert r['sourceSha256']==pin and r['best'] is not None
assert r['passing']>0 and r['best']['minArea']>=.45 and r['best']['minShapeRatio']>=.30
v4path=root/'reference-garment-hem-finish-run01/BODYFORGE_REFERENCE_GARMENT_HEM_FINISH.blend';assert sha(v4path)==r['v4Sha256']=='be467131769ebf1b7812c349444fb7d1d9ad3a1e1a15ab9950dffc7d3317e6e9'
v4delta=np.load(root/'garment-hem-finish-probe-20261211/best-delta.npy',allow_pickle=False)
out=root/'reference-garment-hem-reserve-run01';assert not out.exists()
hold=json.loads((root/'garment-seam-cut-v3-holdout-20261211/results.json').read_text(encoding='utf-8'))
assert hold['failures']==0
delta=np.load(probe/'best-delta.npy',allow_pickle=False);assert delta.shape==(1048,3) and np.isfinite(delta).all() and np.linalg.norm(delta,axis=1).max()<.008
BODY='BF_Reference_FullBody_DRAFT';CLOTH='BF_Reference_ShortTrunks_DRAFT';RIG='BF_Reference_Rig_DRAFT';CTRL='BF_REFERENCE_LEVELS_0_TO_12'
zones='shoulders biceps triceps forearms chest abs obliques quads hamstrings glutes calves traps lats midback lowerback'.split()
def load(p):
 bpy.ops.wm.open_mainfile(filepath=str(p),load_ui=False,use_scripts=False)
 return bpy.context.scene,bpy.data.objects[BODY],bpy.data.objects[CLOTH],bpy.data.objects[RIG],bpy.data.objects[CTRL]
scene,b,c,rig,ctrl=load(src)
def arrays(o):
 return {k.name:np.array([v.co[:] for v in k.data],np.float32) for k in o.data.shape_keys.key_blocks}
def eq(a,b):return a.keys()==b.keys() and all(np.array_equal(a[k],b[k]) for k in a)
def metadata(o):
 data=o.data.shape_keys.animation_data
 dr=sorted((f.data_path,f.array_index,f.driver.type,f.driver.expression,tuple((v.name,v.type,tuple((t.id.name if t.id else None,t.data_path) for t in v.targets)) for v in f.driver.variables)) for f in data.drivers) if data else []
 return dict(topology=[tuple(p.vertices) for p in o.data.polygons],weights=[tuple((g.group,float(g.weight)) for g in v.groups) for v in o.data.vertices],uv={l.name:[tuple(v.uv) for v in l.data] for l in o.data.uv_layers},materials=[m.name for m in o.data.materials],faceMaterials=[(p.material_index,p.use_smooth) for p in o.data.polygons],keymeta=[(k.name,k.relative_key.name,k.slider_min,k.slider_max,k.interpolation,k.vertex_group) for k in o.data.shape_keys.key_blocks],drivers=dr)
def rigmeta():return {x.name:(tuple(tuple(v) for v in x.matrix_local),x.parent.name if x.parent else None) for x in rig.data.bones}
def tex():return {im.name:hashlib.sha256(bytes(im.packed_file.data)).hexdigest() for im in bpy.data.images if im.packed_file}
def acc():return {o.name:np.array([v.co[:] for v in o.data.vertices],np.float32) for o in bpy.data.objects if o.type=='MESH' and o.name.startswith('BF_Foundation_')}
def ev(o):
 e=o.evaluated_get(bpy.context.evaluated_depsgraph_get());m=e.to_mesh();a=np.array([v.co[:] for v in m.vertices],np.float32);e.to_mesh_clear();assert np.isfinite(a).all();return a
def tri(o):
 o.data.calc_loop_triangles();return np.array([t.vertices[:] for t in o.data.loop_triangles])
def tree(p,f):return BVHTree.FromPolygons(p.tolist(),f.tolist(),all_triangles=True)
def pairs(p,f):
 t=tree(p,f);return {(a,b) for a,b in t.overlap(t) if a<b and not np.any(f[a,:,None]==f[b,None,:])}
def normals(p):return np.cross(p[F[:,1]]-p[F[:,0]],p[F[:,2]]-p[F[:,0]])
def quality(p,q):
 n=normals(p);m=normals(q);d=np.linalg.norm(n,axis=1);v=d>1e-10;ratio=np.linalg.norm(m[v],axis=1)/d[v]
 return dict(minArea=float(ratio.min()),collapse=int((ratio<.25).sum()),flips=int(((n*m).sum(1)<0).sum()))
def shape_ratio(p,q):
 def mean_ratio(x):
  e=x[F[:,1]]-x[F[:,0]];f=x[F[:,2]]-x[F[:,0]]
  return 2*math.sqrt(3)*np.linalg.norm(np.cross(e,f),axis=1)/np.maximum((e*e).sum(1)+(f*f).sum(1)+((e-f)**2).sum(1),1e-20)
 a=mean_ratio(p);b=mean_ratio(q);v=a>1e-10
 return float((b[v]/a[v]).min())
def state(row):
 l,r,f,g=row['pose']
 for side,sign,ang,flex in [('L',1,l,f),('R',-1,r,g)]:
  bone=rig.pose.bones['thigh_'+side];bone.rotation_mode='QUATERNION';rot=bone.bone.matrix_local.to_quaternion().inverted()
  bone.rotation_quaternion=Quaternion(rot@Vector((0,1,0)),math.radians(sign*ang))@Quaternion(rot@Vector((1,0,0)),math.radians(flex))
 for z,v in zip(zones,row['levels']):ctrl[z]=float(v)
 ctrl.update_tag();bpy.context.view_layer.update()
old=arrays(c);oldb=arrays(b);F=tri(c);BF=tri(b);meta=(metadata(b),metadata(c),rigmeta(),tex(),acc())
changed=np.any(delta!=0,axis=1)
new={k:v+delta for k,v in old.items()}
assert all(np.array_equal(v[~changed],new[k][~changed]) for k,v in old.items())
morphError=max(float(np.max(abs((v-old['Basis'])-(new[k]-new['Basis'])))) for k,v in old.items())
assert morphError<=1.2e-7
q=quality(old['Basis'],new['Basis']);assert q['collapse']==q['flips']==0 and q['minArea']>=.45 and not pairs(new['Basis'],F)
def apply():
 for k,v in new.items():c.data.shape_keys.key_blocks[k].data.foreach_set('co',v.ravel())
 c.data.update();bpy.context.view_layer.update()
def checkmeta():
 assert eq(arrays(b),oldb) and eq(arrays(c),new)
 assert (metadata(b),metadata(c),rigmeta(),tex())==meta[:4] and eq(acc(),meta[4])
 assert np.array_equal(tri(c),F) and np.array_equal(tri(b),BF)
cases=[dict(pose=x['pose'],levels=x['levels'],kind=x['kind']) for x in hold['rows']]
rng=np.random.default_rng(921763)
for _ in range(64):cases.append(dict(pose=[float(rng.uniform(0,6)),float(rng.uniform(0,6)),float(rng.uniform(-10,30)),float(rng.uniform(-10,30))],levels=rng.integers(0,13,15).tolist(),kind='new_finish_holdout'))
cases+=r['expandedCases']
rng=np.random.default_rng(197561)
for _ in range(32):cases.append(dict(pose=[float(rng.uniform(-3,8)),float(rng.uniform(-3,8)),float(rng.uniform(-15,45)),float(rng.uniform(-15,45))],levels=rng.integers(0,13,15).tolist(),kind='reserve_new_holdout'))
assert len(cases)==567
ctrl.animation_data_clear();baseline=[]
for row in cases:
 state(row);p=ev(c);bp=ev(b);bt=tree(bp,BF)
 baseline.append((p,hashlib.sha256(bp.tobytes()).hexdigest(),pairs(p,F),set(tree(p,F).overlap(bt))))
assert all(not sp and not gp for p,h,sp,gp in baseline[:419])
print('V3_BASELINE_CONTACT_CASES',sum(bool(sp or gp) for p,h,sp,gp in baseline),flush=True)
print('BASELINE_CAPTURED',len(baseline),flush=True)
apply();checkmeta();rows=[]
for i,row in enumerate(cases):
 state(row);p=ev(c);bp=ev(b);op,bhash,osp,ogp=baseline[i]
 assert np.array_equal(p[~changed],op[~changed]) and hashlib.sha256(bp.tobytes()).hexdigest()==bhash
 sp=pairs(p,F);gp=set(tree(p,F).overlap(tree(bp,BF)));qr=quality(op,p)
 r1=dict(index=i,kind=row['kind'],oldSelf=len(osp),oldBody=len(ogp),selfPairs=len(sp),bodyPairs=len(gp),addedSelf=len(sp-osp),addedBody=len(gp-ogp),maxEvaluatedDeltaMm=float(np.linalg.norm(p-op,axis=1).max()*1000),minShapeRatio=shape_ratio(op,p),**qr)
 rows.append(r1)
fail=[x for x in rows if x['collapse'] or x['flips'] or x['addedSelf'] or x['addedBody'] or x['selfPairs'] or x['bodyPairs'] or x['minArea']<.45 or x['minShapeRatio']<.30]
ver=root/'hem-reserve-author-grid-20261211.json';assert not ver.exists()
ver.write_text(json.dumps(dict(status='PASS' if not fail else 'REJECTED',sourceSha256=pin,cases=len(cases),failures=fail,rows=rows),indent=2,allow_nan=False),encoding='utf-8')
assert not fail,fail[:3]
print('ACTUAL_GRID_PASS',len(rows),flush=True)
# Reload original controller and pose; apply correction without altering animation.
scene,b,c,rig,ctrl=load(src);apply();checkmeta()
out.mkdir(exist_ok=False);blend=out/'BODYFORGE_REFERENCE_GARMENT_HEM_RESERVE.blend';scene.frame_set(13);scene['visual_acceptance']='NOT_ACCEPTED; locally optimized hem reserve candidate'
bpy.ops.wm.save_as_mainfile(filepath=str(blend))
scene,b,c,rig,ctrl=load(blend);checkmeta()
for fr in range(1,14):
 scene.frame_set(fr);bpy.context.view_layer.update()
 p=ev(c);bp=ev(b)
 assert not pairs(p,F) and not tree(p,F).overlap(tree(bp,BF))
 assert all(abs(c.data.shape_keys.key_blocks[z.upper()+'_VOLUME'].value-(fr-1)/12)<1e-6 for z in zones)
scene.frame_set(1);bpy.ops.object.select_all(action='DESELECT')
for o in [b,c,rig]+[o for o in bpy.data.objects if o.type=='MESH' and o.name.startswith('BF_Foundation_')]:o.select_set(True)
bpy.context.view_layer.objects.active=b
glb=out/'reference-body-garment-hem-reserve.glb';bpy.ops.export_scene.gltf(filepath=str(glb),export_format='GLB',use_selection=True,export_animations=False,export_morph=True,export_normals=True,export_yup=True)
bb=glb.read_bytes();assert struct.unpack_from('<3I',bb)==(0x46546c67,2,len(bb))
doc=json.loads(bb[20:20+struct.unpack_from('<I',bb,12)[0]]);mm=[m for m in doc['meshes'] if m.get('extras',{}).get('targetNames')]
assert len(mm)==2 and len(doc['skins'])==1 and all(len(m['extras']['targetNames'])==30 for m in mm)
assert sha(src)==pin
receipt=dict(status='HEM_RESERVE_ACTUAL_GRID_PASS_GLB_STRUCTURE_ONLY',visualAccepted=False,sourceSha256=pin,scriptSha256=sha(__file__),deltaSha256=sha(probe/'best-delta.npy'),searchBest=r['best'],v4Sha256=r['v4Sha256'],baselineAngle=dict(minAngle=66.82994926863346,turnEnergy=94537.10042490411),changedVertices=int(changed.sum()),protectedClothVertices=int((~changed).sum()),maxMorphDeltaErrorM=morphError,restQuality=q,actualGridCount=len(rows),newRandomCases=32,expandedTrajectoryCases=52,priorCases=483,minimumShapeRatio=min(x['minShapeRatio'] for x in rows),actualGridSha256=sha(ver),minimumPosedArea=min(x['minArea'] for x in rows),maxPosedDeltaMm=max(x['maxEvaluatedDeltaMm'] for x in rows),reopenedGrowthFrames=13,bodyTopologyWeightsUVRigTexturesAccessoriesExact=True,clothTopologyWeightsUVDriversExact=True,files=[dict(name=p.name,bytes=p.stat().st_size,sha256=sha(p)) for p in (blend,glb)],limits=['No arbitrary-motion guarantee','No owner acceptance','No browser or independent GLB reimport yet','No game activation'])
(out/'receipt.json').write_text(json.dumps(receipt,indent=2,allow_nan=False),encoding='utf-8')
print('HEM_RESERVE_AUTHOR_PASS',json.dumps(receipt),flush=True)
