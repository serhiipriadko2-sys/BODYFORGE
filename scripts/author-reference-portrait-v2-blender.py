"""Write-once portrait contour candidate; visual acceptance remains open."""
import sys,json,hashlib
from pathlib import Path
sys.dont_write_bytecode=True
sys.path.insert(0,str(Path(__file__).parent))
import bpy,numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from reference_portrait_fields import portrait_delta
QA=Path.cwd()/'.bodyforge-qa/reference-canon'
SRC=QA/'reference-identity-surface-run01/BODYFORGE_REFERENCE_IDENTITY.blend';OUT=QA/'reference-portrait-run02'
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
SOURCE='76c8316248e49279ae301938acec9bf495a7f5e6bec51c52fdcc4608feaf4f0f'
assert sha(SRC)==SOURCE and not OUT.exists()
bpy.ops.wm.open_mainfile(filepath=str(SRC),load_ui=False,use_scripts=False)
body=bpy.data.objects['BF_Reference_FullBody_DRAFT'];trunks=bpy.data.objects['BF_Reference_ShortTrunks_DRAFT'];rig=bpy.data.objects['BF_Reference_Rig_DRAFT'];brows=bpy.data.objects['BF_Foundation_Brows'];scene=bpy.context.scene

def co(k):
 a=np.empty(len(k.data)*3,np.float32);k.data.foreach_get('co',a);return a.reshape(-1,3)
def coords(o):return np.array([v.co[:] for v in o.data.vertices],np.float32)
def world(o):
 e=o.evaluated_get(bpy.context.evaluated_depsgraph_get());m=e.to_mesh();a=np.array([e.matrix_world@v.co for v in m.vertices],np.float32);e.to_mesh_clear();return a
scene.frame_set(1);bpy.context.view_layer.update();assert np.max(abs(np.array(body.matrix_world)-np.eye(4)))<1e-6
original={k.name:co(k) for k in body.data.shape_keys.key_blocks};base=original['Basis'];oldbrows=coords(brows)
body.data.calc_loop_triangles();tris=np.array([t.vertices[:] for t in body.data.loop_triangles]);trunks.data.calc_loop_triangles();ctris=np.array([t.vertices[:] for t in trunks.data.loop_triangles])
delta=portrait_delta(base,.55).astype(np.float32);delta[np.linalg.norm(delta,axis=1)<1e-8]=0
new={k:(a+delta).astype(np.float32) for k,a in original.items()};mask=np.any(new['Basis']!=base,axis=1)
# The realized offset, not a thresholded reporting mask, defines protection.
delta=new['Basis']-base;new={k:(a+delta).astype(np.float32) for k,a in original.items()}
assert 500<int(mask.sum())<10000 and np.linalg.norm(delta,axis=1).max()<.012
for k in new:
 assert np.array_equal(new[k][~mask],original[k][~mask])
 assert np.max(abs((new[k]-new['Basis'])-(original[k]-base)))<2e-7
bw=np.array([brows.matrix_world@v.co for v in brows.data.vertices],np.float64)
bd=portrait_delta(bw,.55);inv=brows.matrix_world.inverted();newbrows=np.array([inv@Vector(v) for v in bw+bd],np.float32)

def apply(a,b):
 for k,p in a.items():body.data.shape_keys.key_blocks[k].data.foreach_set('co',p.ravel())
 brows.data.vertices.foreach_set('co',b.ravel());body.data.update();brows.data.update();bpy.context.view_layer.update()
def tree(p,f):return BVHTree.FromPolygons(p.tolist(),f.tolist(),all_triangles=True)
def pairs(p):
 t=tree(p,tris);return {(a,b) for a,b in t.overlap(t) if a<b and not np.any(tris[a,:,None]==tris[b,None,:])}
def area(p):return np.cross(p[tris[:,1]]-p[tris[:,0]],p[tris[:,2]]-p[tris[:,0]])
eyes={}
for n in ('BF_Foundation_Eye_L','BF_Foundation_Eye_R','BF_Foundation_Iris_L','BF_Foundation_Iris_R'):
 o=bpy.data.objects[n];o.data.calc_loop_triangles();eyes[n]=(o,np.array([t.vertices[:] for t in o.data.loop_triangles]))
audit=[]
for fr in (1,7,13):
 scene.frame_set(fr);apply(original,oldbrows);a=world(body);oldpairs=pairs(a);cloth=world(trunks)
 oldcloth=set(tree(a,tris).overlap(tree(cloth,ctris)))
 apply(new,newbrows);b=world(body);newpairs=pairs(b);newcloth=set(tree(b,tris).overlap(tree(cloth,ctris)))
 na=area(a);nb=area(b);norm=np.linalg.norm(na,axis=1);valid=norm>1e-10;ratio=np.linalg.norm(nb[valid],axis=1)/norm[valid]
 ocular={}
 for n,(o,f) in eyes.items():
  t=tree(world(o),f);before=set(tree(a,tris).overlap(t));after=set(tree(b,tris).overlap(t));ocular[n]=dict(before=len(before),after=len(after),new=len(after-before))
 audit.append(dict(frame=fr,baselineSelfPairs=len(oldpairs),candidateSelfPairs=len(newpairs),newSelfPairs=len(newpairs-oldpairs),removedSelfPairs=len(oldpairs-newpairs),newGarmentPairs=len(newcloth-oldcloth),minAreaRatio=float(ratio.min()),collapseEvents=int((ratio<.25).sum()),orientationReversals=int((np.sum(na[valid]*nb[valid],axis=1)<0).sum()),ocular=ocular))
summary={k:sum(r[k] for r in audit) for k in ('newSelfPairs','newGarmentPairs','orientationReversals','collapseEvents')};summary['newOcularPairs']=sum(v['new'] for r in audit for v in r['ocular'].values())
passed=all(v==0 for v in summary.values());print('PORTRAIT_GEOMETRY',json.dumps(summary),flush=True)
OUT.mkdir(exist_ok=False);cam=bpy.data.objects['Reference_appearance_close'];renders=[]
def render(name,fr,kind):
 scene.frame_set(fr);bpy.context.view_layer.update()
 if kind.startswith('head'):
  at=Vector((0,-.035,1.565));cam.location=at+Vector({'head-front':(0,-4,0),'head-side':(-4,0,0),'head-quarter':(-2.828,-2.828,0)}[kind]);cam.rotation_euler=(at-cam.location).to_track_quat('-Z','Y').to_euler();cam.data.ortho_scale=.34;scene.camera=cam;scene.render.resolution_x=720;scene.render.resolution_y=720
 else:scene.camera=bpy.data.objects['Reference_'+kind];scene.render.resolution_x=384;scene.render.resolution_y=896
 scene.render.filepath=str(OUT/(name+'.png'));bpy.ops.render.render(write_still=True);renders.append(name+'.png')
for kind in ('head-front','head-side','head-quarter'):
 apply(original,oldbrows);render('prior-'+kind,1,kind);apply(new,newbrows);render(kind,1,kind)
for fr in (1,13):
 for kind in ('front','side','back'):render(str((fr-1)*15)+'-'+kind,fr,kind)
scene.frame_set(1);bpy.ops.object.select_all(action='DESELECT')
for o in [body,rig,trunks]+[o for o in bpy.data.objects if o.type=='MESH' and o.name.startswith('BF_Foundation_')]:o.select_set(True)
bpy.context.view_layer.objects.active=body
bpy.ops.export_scene.gltf(filepath=str(OUT/'reference-body-portrait.glb'),export_format='GLB',use_selection=True,export_animations=False,export_morph=True,export_normals=True,export_yup=True)
scene.frame_set(13);scene.camera=bpy.data.objects['Reference_front'];scene['visual_acceptance']='NOT_ACCEPTED; portrait contour candidate, likeness still pending'
bpy.ops.wm.save_as_mainfile(filepath=str(OUT/'BODYFORGE_REFERENCE_PORTRAIT.blend'))
r=dict(status='GEOMETRY_PASS_ART_PENDING' if passed else 'GEOMETRY_REJECTED',visualAccepted=False,sourceSha256=SOURCE,scriptSha256=sha(__file__),fieldModuleSha256=sha(Path(__file__).parent/'reference_portrait_fields.py'),changedVertices=int(mask.sum()),protectedVertices=int((~mask).sum()),maxShiftMm=float(np.linalg.norm(delta,axis=1).max()*1000),browMaxShiftMm=float(np.linalg.norm(bd,axis=1).max()*1000),fieldStrength=.55,allMuscleDeltasPreserved=True,summary=summary,states=audit,renders=renders,limits=['Art-selected contour, not an exact identity reconstruction','Existing eye aperture, lip contact shell and body contacts unchanged','No material changes in the paired comparison','No new facial rig or animation qualification'])
r['files']=[dict(file=p.name,bytes=p.stat().st_size,sha256=sha(p)) for p in sorted(OUT.iterdir()) if p.is_file()]
(OUT/'receipt.json').write_text(json.dumps(r,indent=2,allow_nan=False),encoding='utf-8');print('PORTRAIT_CANDIDATE',r['status'],str(OUT),flush=True)
