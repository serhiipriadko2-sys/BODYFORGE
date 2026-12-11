"""Leg relief review. Preserve basis, rig, clothing and unrelated fields."""
import bpy,numpy as np,math,json,hashlib,sys
from pathlib import Path
from mathutils import Vector,Quaternion
from mathutils.bvhtree import BVHTree
sys.dont_write_bytecode=True;sys.path.insert(0,str(Path(__file__).parent))
from reference_leg_detail_v2_fields import KEYS,leg_delta
ROOT=Path.cwd();QA=ROOT/'.bodyforge-qa/reference-canon'
SRC=QA/'reference-tailoring-run02/BODYFORGE_REFERENCE_TAILORING.blend'
args=sys.argv[sys.argv.index('--')+1:]
assert len(args)==2 and args[0] in ('01','02','03')
strength=float(args[1]);assert 0<strength<=1
OUT=QA/('reference-leg-detail-run'+args[0]);variant=1 if args[0]=='01' else 2
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
SOURCE='ae66476a068880c0f86e30fb38805e06ea32c8577ff0298251443020ea836b21'
assert sha(SRC)==SOURCE and not OUT.exists()
bpy.ops.wm.open_mainfile(filepath=str(SRC),load_ui=False,use_scripts=False)
body=bpy.data.objects['BF_Reference_FullBody_DRAFT'];trunks=bpy.data.objects['BF_Reference_ShortTrunks_DRAFT'];rig=bpy.data.objects['BF_Reference_Rig_DRAFT'];ctrl=bpy.data.objects['BF_REFERENCE_LEVELS_0_TO_12'];scene=bpy.context.scene
zones='shoulders biceps triceps forearms chest abs obliques quads hamstrings glutes calves traps lats midback lowerback'.split()
keys=KEYS
def co(k):
 a=np.empty(len(k.data)*3,np.float32);k.data.foreach_get('co',a);return a.reshape(-1,3)
def ev(o):
 e=o.evaluated_get(bpy.context.evaluated_depsgraph_get());m=e.to_mesh();a=np.array([v.co[:] for v in m.vertices],np.float32);e.to_mesh_clear();assert np.isfinite(a).all();return a
original={o.name:{k.name:co(k) for k in o.data.shape_keys.key_blocks} for o in (body,trunks)}
base=original[body.name]['Basis'];assert len(base)==42342
body.data.calc_loop_triangles();F=np.array([t.vertices[:] for t in body.data.loop_triangles]);trunks.data.calc_loop_triangles();CF=np.array([t.vertices[:] for t in trunks.data.loop_triangles])
x,y,z=base.T;local=(abs(x)>.14)&(abs(x)<.31)&(z>1.10)&(z<1.43)
scene.frame_set(1);bpy.context.view_layer.update();body.data.update()
new={k:a.copy() for k,a in original[body.name].items()};fields=[];active=np.zeros(len(base),bool)
for k in keys:
 old=original[body.name][k];d=old-base
 diff=leg_delta(base,d,k,strength,variant)
 affected=np.any(diff!=0,axis=1)
 new[k][affected]=(old[affected]+diff[affected]).astype(np.float32)
 actual=np.any(new[k]!=old,axis=1);active|=actual
 assert np.array_equal(new[k][~affected],old[~affected]) and actual.any()
 assert np.all(z[actual]>.176) and np.all(z[actual]<.723) and not np.any(actual & (z>=.468)&(z<=.505))
 assert np.max(np.linalg.norm(diff,axis=1))<.025
 fields.append(dict(key=k,actualChangedVertices=int(actual.sum()),maxChangeMm=float(np.linalg.norm(new[k]-old,axis=1).max()*1000),oldPeakMm=float(np.linalg.norm(d,axis=1).max()*1000),peakGrowthMm=float(np.linalg.norm(new[k]-base,axis=1).max()*1000)))
for k,a in new.items():
 if k not in keys:assert np.array_equal(a,original[body.name][k])
def apply(arrays):
 for k,a in arrays.items():body.data.shape_keys.key_blocks[k].data.foreach_set('co',a.ravel())
 body.data.update();bpy.context.view_layer.update()
def update():ctrl.update_tag();bpy.context.view_layer.update()
def levels(selection,level):
 for zone in zones:ctrl[zone]=float(level if selection=='all' or zone in selection else 0)
 update()
def pose(deg):
 for side,sgn in [('L',1),('R',-1)]:
  b=rig.pose.bones['upperarm_'+side];b.rotation_mode='QUATERNION';axis=b.bone.matrix_local.to_quaternion().inverted()@Vector((0,1,0));b.rotation_quaternion=Quaternion(axis,math.radians(sgn*deg))
 bpy.context.view_layer.update()
def leg_pose(deg):
 for side,sgn in [('L',1),('R',-1)]:
  b=rig.pose.bones['thigh_'+side];b.rotation_mode='QUATERNION';axis=b.bone.matrix_local.to_quaternion().inverted()@Vector((0,1,0));b.rotation_quaternion=Quaternion(axis,math.radians(sgn*deg))
 bpy.context.view_layer.update()
def normal(p):return np.cross(p[F[:,1]]-p[F[:,0]],p[F[:,2]]-p[F[:,0]])
def tree(p,faces):return BVHTree.FromPolygons(p.tolist(),faces.tolist(),all_triangles=True)
def selfpairs(p):
 t=tree(p,F);pairs=set();ax=set()
 for a,b in t.overlap(t):
  if a>=b or np.any(F[a,:,None]==F[b,None,:]):continue
  pairs.add((a,b))
  if np.any(local[np.concatenate([F[a],F[b]])]):ax.add((a,b))
 return pairs,ax
action=ctrl.animation_data.action;slot=ctrl.animation_data.action_slot;ctrl.animation_data_clear()
# All 13 all-zone levels, all 13 arm-pair levels, 15 individual zone maxima,
# and 12 deterministic mixed configurations. Full body overlap, not just axilla.
selections=[('all',v) for v in range(13)]+[(('quads','hamstrings','calves'),v) for v in range(13)]+[((s,),12) for s in zones]
mixtures=[];rng=np.random.default_rng(20261211)
for _ in range(12):mixtures.append({s:int(v) for s,v in zip(zones,rng.integers(0,13,len(zones)))})
audit=[]
def check_case(label):
 apply(original[body.name]);a=ev(body);c=ev(trunks);old,oldax=selfpairs(a);oldg=set(tree(a,F).overlap(tree(c,CF)))
 apply(new);p=ev(body);current,ax=selfpairs(p);cg=set(tree(p,F).overlap(tree(c,CF)))
 na=normal(a);nb=normal(p);den=np.linalg.norm(na,axis=1);valid=den>1e-10;ratio=np.linalg.norm(nb[valid],axis=1)/den[valid]
 row=dict(selection=label,baselineSelfPairs=len(old),candidateSelfPairs=len(current),baselineAxillaPairs=len(oldax),candidateAxillaPairs=len(ax),newSelfPairs=len(current-old),newGarmentPairs=len(cg-oldg),minAreaRatio=float(ratio.min()),collapseEvents=int((ratio<.25).sum()),orientationReversals=int((np.sum(na[valid]*nb[valid],axis=1)<0).sum()))
 audit.append(row)
 assert not any(row[k] for k in ('candidateAxillaPairs','newSelfPairs','newGarmentPairs','collapseEvents','orientationReversals')),row
pose(14);leg_pose(3)
for sel,lv in selections:levels(sel,lv);check_case(dict(zones=sel,level=lv))
for values in mixtures:
 for s,v in values.items():ctrl[s]=float(v)
 update();check_case(values)
print('LEG_DETAIL_GROWTH_CHECK',json.dumps(dict(states=len(audit),worstArea=min(r['minAreaRatio'] for r in audit),maxAxilla=max(r['candidateAxillaPairs'] for r in audit))),flush=True)
# Nearby pose check is separate; no claim of unrestricted animation safety.
pose_checks=[]
for deg in (0,1.5,3,4.5):
 leg_pose(deg)
 for lv in (0,6,12):
  levels('all',lv);apply(original[body.name]);a=ev(body);c=ev(trunks);old,oldax=selfpairs(a);oldg=set(tree(a,F).overlap(tree(c,CF)))
  apply(new);p=ev(body);current,ax=selfpairs(p);cg=set(tree(p,F).overlap(tree(c,CF)))
  r=dict(thighDegrees=deg,level=lv,baselineSelfPairs=len(old),candidateSelfPairs=len(current),candidateAxillaPairs=len(ax),newSelfPairs=len(current-old),newGarmentPairs=len(cg-oldg))
  assert r['candidateAxillaPairs']==r['newSelfPairs']==r['newGarmentPairs']==0,r
  pose_checks.append(r)
leg_pose(3)
pose(14);ctrl.animation_data_create().action=action;ctrl.animation_data.action_slot=slot
apply(new);scene.frame_set(13);bpy.context.view_layer.update();assert all(abs(ctrl[s]-12)<1e-6 for s in zones)
# Trunks and all skinning are unmodified; no post-deformation smoothing used.
for k,a in original[trunks.name].items():assert np.array_equal(a,co(trunks.data.shape_keys.key_blocks[k]))
def profile(points):
 # widths and sagittal depths of the right leg at fixed height sections.
 # This is a geometric proxy, not a medical circumference or likeness score.
 edges=np.unique(np.sort(np.concatenate([F[:,[0,1]],F[:,[1,2]],F[:,[2,0]]]),axis=1),axis=0)
 rows=[]
 for zz in (.68,.64,.60,.56,.52,.44,.40,.36,.32,.28,.24,.20):
  a,b=points[edges[:,0]],points[edges[:,1]]
  mask=((a[:,2]<=zz)&(b[:,2]>zz))|((b[:,2]<=zz)&(a[:,2]>zz))
  a,b=a[mask],b[mask];t=(zz-a[:,2])/(b[:,2]-a[:,2]);q=a+t[:,None]*(b-a)
  q=q[q[:,0]>.005];assert len(q)>8
  rows.append(dict(z=zz,xMin=float(q[:,0].min()),xMax=float(q[:,0].max()),front=float(q[:,1].min()),back=float(q[:,1].max())))
 return rows
scene.frame_set(13);apply(original[body.name]);before_profile=profile(ev(body));apply(new);after_profile=profile(ev(body))
OUT.mkdir(exist_ok=False);cam=bpy.data.objects['Reference_appearance_close'];renders=[]
def render(name,frame,view):
 scene.frame_set(frame);bpy.context.view_layer.update()
 if view.startswith('detail'):
  at=Vector((0,0,.445));offset={'detail-front':(0,-4,0),'detail-quarter':(-2.828,-2.828,0),'detail-back':(0,4,0),'detail-side':(-4,0,0),'detail-backquarter':(-2.828,2.828,0)}[view]
  cam.location=at+Vector(offset);cam.rotation_euler=(at-cam.location).to_track_quat('-Z','Y').to_euler();cam.data.ortho_scale=.78;scene.camera=cam;scene.render.resolution_x=720;scene.render.resolution_y=720
 else:scene.camera=bpy.data.objects['Reference_'+view];scene.render.resolution_x=384;scene.render.resolution_y=896
 scene.render.filepath=str(OUT/(name+'.png'));bpy.ops.render.render(write_still=True);renders.append(name+'.png')
apply(original[body.name])
for view in ('detail-front','detail-quarter','detail-back','detail-side','detail-backquarter'):render('prior-'+view,13,view)
apply(new)
for frame in (1,13):
 for view in ('front','side','back'):render(str((frame-1)*15)+'-'+view,frame,view)
for view in ('detail-front','detail-quarter','detail-back','detail-side','detail-backquarter'):render(view,13,view)
scene.frame_set(1);bpy.ops.object.select_all(action='DESELECT')
for o in [body,rig,trunks]+[o for o in bpy.data.objects if o.type=='MESH' and o.name.startswith('BF_Foundation_')]:o.select_set(True)
bpy.context.view_layer.objects.active=body
bpy.ops.export_scene.gltf(filepath=str(OUT/'reference-body-leg-detail.glb'),export_format='GLB',use_selection=True,export_animations=False,export_morph=True,export_normals=True,export_yup=True)
scene.frame_set(13);scene.camera=bpy.data.objects['Reference_front'];scene.render.resolution_x=384;scene.render.resolution_y=896
scene['reference_fit_scope']='Leg relief in three channels; no base, clothing or skin-weight edits'
scene['visual_acceptance']='NOT_ACCEPTED; full reference likeness not achieved'
bpy.ops.wm.save_as_mainfile(filepath=str(OUT/'BODYFORGE_REFERENCE_LEG_DETAIL.blend'))
r=dict(status='GEOMETRY_PASS_ART_PENDING',visualAccepted=False,sourceBlendSha256=SOURCE,scriptSha256=sha(__file__),fieldModuleSha256=sha(Path(__file__).parent/'reference_leg_detail_v2_fields.py'),strength=strength,variant=variant,zoneCount=15,shapeCount=31,changedKeys=list(keys),baseExact=True,skinWeightsUnchanged=True,trunksAllKeysExact=True,protectedBodyVertices=int((~active).sum()),fields=fields,profileBefore=before_profile,profileAfter=after_profile,growthSamples=audit,poseSamples=pose_checks,renders=renders,limits=['Only selected static poses and sampled growth combinations','Existing foot and mouth self-contacts remain','Arm angle 20 degrees already intersects at zero growth and is outside this correction scope','No owner acceptance, production integration or full animation qualification'])
r['files']=[dict(file=p.name,bytes=p.stat().st_size,sha256=sha(p)) for p in sorted(OUT.iterdir()) if p.is_file()]
(OUT/'receipt.json').write_text(json.dumps(r,indent=2,allow_nan=False),encoding='utf-8');print('LEG_DETAIL_CANDIDATE_CREATED',str(OUT),flush=True)
