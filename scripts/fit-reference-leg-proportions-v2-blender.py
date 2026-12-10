"""Reference-driven lower-body proportions, not a likeness or release claim.
Read the immutable complete-body scene, fit the neutral stance, replace only
four lower-body channel pairs, and keep every other channel/base exact.
"""
import bpy,numpy as np,json,hashlib,math
from pathlib import Path
from mathutils import Vector,Quaternion
from mathutils.bvhtree import BVHTree
ROOT=Path.cwd();QA=ROOT/'.bodyforge-qa/reference-canon'
SRC=QA/'authoring-run02/BODYFORGE_REFERENCE_AUTHORING.blend'
OUT=QA/'reference-fit-run02'
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
SOURCE='92a6809cee2ee3364209d372c1314d54ba6c54507e4553d676a7d363c250bdc7'
assert sha(SRC)==SOURCE and not OUT.exists()
bpy.ops.wm.open_mainfile(filepath=str(SRC),load_ui=False,use_scripts=False)
body=bpy.data.objects['BF_Reference_FullBody_DRAFT'];trunks=bpy.data.objects['BF_Reference_ShortTrunks_DRAFT']
rig=bpy.data.objects['BF_Reference_Rig_DRAFT'];ctrl=bpy.data.objects['BF_REFERENCE_LEVELS_0_TO_12'];scene=bpy.context.scene
zones='shoulders biceps triceps forearms chest abs obliques quads hamstrings glutes calves traps lats midback lowerback'.split()
changed=('quads','hamstrings','glutes','calves')
keys=[z.upper()+'_'+t for z in changed for t in ('VOLUME','RELIEF')]
def co(key):
 a=np.empty(len(key.data)*3,np.float32);key.data.foreach_get('co',a);return a.reshape(-1,3)
def evaluated(obj):
 ev=obj.evaluated_get(bpy.context.evaluated_depsgraph_get());m=ev.to_mesh();a=np.empty(len(m.vertices)*3,np.float32);m.vertices.foreach_get('co',a);ev.to_mesh_clear();a=a.reshape(-1,3);assert np.isfinite(a).all();return a
original={o.name:{k.name:co(k) for k in o.data.shape_keys.key_blocks} for o in (body,trunks)}
base=original[body.name]['Basis'];rest_trunks=original[trunks.name]['Basis']
body.data.calc_loop_triangles();tris=np.array([t.vertices[:] for t in body.data.loop_triangles],np.int32)
trunks.data.calc_loop_triangles();clothtris=np.array([t.vertices[:] for t in trunks.data.loop_triangles],np.int32)
edges=np.unique(np.sort(np.concatenate([tris[:,[0,1]],tris[:,[1,2]],tris[:,[2,0]]]),axis=1),axis=0)
def set_frame(f):scene.frame_set(f);bpy.context.view_layer.update()
def stance(degrees):
 for side,sign in [('L',1),('R',-1)]:
  b=rig.pose.bones['thigh_'+side];b.rotation_mode='QUATERNION'
  axis=b.bone.matrix_local.to_quaternion().inverted()@Vector((0,1,0))
  b.rotation_quaternion=Quaternion(axis,math.radians(sign*degrees))
 rig.update_tag();bpy.context.view_layer.update()
stance(0);set_frame(1)
neutral=evaluated(body);ground=float(neutral[:,2].min())
hair=bpy.data.objects['BF_Foundation_Hair_crop'];height=float(max(v.co.z for v in hair.data.vertices))-ground
assert 1.65<height<1.8
# Direct raster-coordinate observations of the supplied 1536x1024 reference.
# Average both legs to avoid confusing a small image translation with stance.
rows=[590,630,660,700,740,780,820]
target_zero=[[75,139,167,229],[81,132,173,225],[78,124,180,225],[69,121,184,234],[71,115,188,233],[77,106,198,227],[76,105,198,227]]
target_max=[[73,146,171,245],[83,137,179,233],[82,128,188,234],[70,129,188,245],[75,122,194,241],[81,112,204,235],[80,111,205,235]]
def landmarks(points,end):
 target=target_zero if end=='zero' else target_max;cx=153.5 if end=='zero' else 162.
 results=[]
 for yp,(l0,l1,r0,r1) in zip(rows,target):
  z=ground+(871-yp)/766*height
  a,b=points[edges[:,0]],points[edges[:,1]];mask=((a[:,2]<=z)&(b[:,2]>z))|((b[:,2]<=z)&(a[:,2]>z))
  a,b=a[mask],b[mask];t=(z-a[:,2])/(b[:,2]-a[:,2]);x=a[:,0]+t*(b[:,0]-a[:,0])
  left=x[(x<0)&(x>-.25)];right=x[(x>0)&(x<.25)];assert len(left)>2 and len(right)>2
  actual=np.array([(-left.max()+right.min())/2,(-left.min()+right.max())/2])*766/height
  expected=np.array([(cx-l1+r0-cx)/2,(cx-l0+r1-cx)/2])
  results.append(dict(yPixel=yp,targetInnerOuterPx=expected.tolist(),actualInnerOuterPx=actual.tolist(),absoluteErrorPx=abs(actual-expected).tolist()))
 return dict(meanAbsErrorPx=float(np.mean([r['absoluteErrorPx'] for r in results])),rows=results)
before={}
for f,label in [(1,'zero'),(13,'max')]:set_frame(f);before[label]=landmarks(evaluated(body),label)
set_frame(1);pose_trials=[]
for deg in np.arange(0,5.01,.25):
 stance(float(deg));pose_trials.append((landmarks(evaluated(body),'zero')['meanAbsErrorPx'],float(deg)))
_,angle=min(pose_trials);stance(angle)
assert 0<angle<=5
# Broad radial envelopes following actual rest skeletal segments. Parameters
# are art decisions constrained by the reference, not measured muscle tissue.
def smooth(x):
 t=np.clip(x,0,1);return t*t*(3-2*t)
def bell(t,lo,hi,power=1.35):
 u=np.clip((t-lo)/(hi-lo),0,1);return np.sin(np.pi*u)**power*(t>lo)*(t<hi)
def radial(p,a,b):
 ax=(b-a)/np.linalg.norm(b-a);t=(p-a)@ax/np.linalg.norm(b-a);r=p-a-t[:,None]*(b-a);length=np.linalg.norm(r,axis=1);direction=r/np.maximum(length[:,None],1e-10)
 front=np.array([0.,-1.,0.]);front-=ax*np.dot(front,ax);front/=np.linalg.norm(front)
 return t,length,direction,direction@front
j={b.name:np.array(b.head_local,dtype=np.float64) for b in rig.data.bones}
new={k:np.zeros_like(base) for k in keys}
for side,sign in [('L',1),('R',-1)]:
 p=base.astype(np.float64);a,e,w=(j[k+'_'+side] for k in ('thigh','shin','foot'))
 for zone in changed:
  if zone=='glutes':
   x=sign*p[:,0];h=bell(p[:,2],.715,.970,1.3);lat=smooth((x-.012)/.035)*(1-smooth((x-.155)/.080));back=smooth((p[:,1]-.010)/.060)
   radial_dir=np.column_stack([sign*np.full(len(p),.42),np.ones(len(p)),np.zeros(len(p))]);radial_dir/=np.linalg.norm(radial_dir,axis=1,keepdims=True)
   v=radial_dir*(.021*h*lat*back)[:,None];r=v*.12
  else:
   t,rr,d,face=radial(p,*((e,w) if zone=='calves' else (a,e)))
   gate=smooth((sign*p[:,0]-.008)/.026)*(1-smooth((rr-(.080 if zone=='calves' else .115))/.045))*smooth((rr-.013)/.015)
   gate*=smooth((p[:,2]-.120)/.045)*(1-smooth((p[:,2]-.852)/.055))
   if zone=='calves':
    env=np.exp(-((t-.30)/.20)**2)*smooth((t-.04)/.10)*(1-smooth((t-.72)/.18));circ=.60+.40*smooth((-face+.20)/1.20);amp=.0185
   else:
    env=bell(t,.035,.985,1.18);circ=smooth(((face if zone=='quads' else -face)+.60)/1.35);amp=.021 if zone=='quads' else .020
   # Keep a generous lateral thigh but avoid closing the medial gap.
   # This changes the broad cross-section, not a local skin bulge.
   if zone in ('quads','hamstrings'):
    d=d.copy();d[:,0]*=.30+.70*smooth((sign*d[:,0]+.15)/.70)
   v=d*(amp*env*circ*gate)[:,None]
   r=d*((.0028 if zone=='quads' else .0024 if zone=='hamstrings' else .0020)*env**1.25*circ**1.3*gate)[:,None]
  new[zone.upper()+'_VOLUME']+=v.astype(np.float32);new[zone.upper()+'_RELIEF']+=r.astype(np.float32)
for k,v in new.items():
 assert np.isfinite(v).all() and np.max(np.linalg.norm(v,axis=1))<.06
 assert not np.any(v[base[:,2]<.12])
 body.data.shape_keys.key_blocks[k].data.foreach_set('co',(base+v).astype(np.float32).ravel())
# Transfer the same new surface offsets onto the existing short trunks.
tree=BVHTree.FromPolygons(base.tolist(),tris.tolist(),all_triangles=True);weights=[];distances=[]
for p in rest_trunks:
 loc,n,idx,dist=tree.find_nearest(Vector(p));assert loc is not None and dist<.025
 ids=tris[idx];a,b,c=base[ids].astype(np.float64);u=b-a;v=c-a;w0=np.array(loc)-a
 uv=np.array([[np.dot(u,u),np.dot(u,v)],[np.dot(u,v),np.dot(v,v)]])
 st=np.linalg.solve(uv,np.array([np.dot(u,w0),np.dot(v,w0)]));ww=np.array([1-st.sum(),st[0],st[1]]);ww=np.clip(ww,0,1);ww/=ww.sum()
 weights.append((ids,ww));distances.append(float(dist))
for k,v in new.items():
 delta=np.array([np.sum(v[ids]*ww[:,None],axis=0) for ids,ww in weights],np.float32)
 trunks.data.shape_keys.key_blocks[k].data.foreach_set('co',(rest_trunks+delta).ravel())
for o in (body,trunks):
 o.data.update()
 for k in o.data.shape_keys.key_blocks:
  assert np.isfinite(co(k)).all()
  if k.name not in keys:assert np.array_equal(co(k),original[o.name][k.name]),'unrelated shape modified'
set_frame(1);after={}
for f,label in [(1,'zero'),(13,'max')]:set_frame(f);after[label]=landmarks(evaluated(body),label)
print('REFERENCE_FIT_LANDMARKS',json.dumps(dict(angle=angle,before={k:v['meanAbsErrorPx'] for k,v in before.items()},after={k:v['meanAbsErrorPx'] for k,v in after.items()})),flush=True)
# Quantitative geometry comparison at the SAME fitted pose; original and new
# outputs are compared using triangle identities, not arbitrary screenshot counts.
def area(p,f):return np.linalg.norm(np.cross(p[f[:,1]]-p[f[:,0]],p[f[:,2]]-p[f[:,0]]),axis=1)
def overlap(p,c):return set(BVHTree.FromPolygons(p.tolist(),tris.tolist(),all_triangles=True).overlap(BVHTree.FromPolygons(c.tolist(),clothtris.tolist(),all_triangles=True)))
def restore_original():
 for o in (body,trunks):
  for k in keys:o.data.shape_keys.key_blocks[k].data.foreach_set('co',original[o.name][k].ravel())
  o.data.update()
updated={o.name:{k:co(o.data.shape_keys.key_blocks[k]) for k in keys} for o in (body,trunks)}
def restore_new():
 for o in (body,trunks):
  for k in keys:o.data.shape_keys.key_blocks[k].data.foreach_set('co',updated[o.name][k].ravel())
  o.data.update()
audit=[]
for fr in (1,7,13):
 restore_original();set_frame(fr);pa=evaluated(body);ca=evaluated(trunks)
 restore_new();set_frame(fr);pb=evaluated(body);cb=evaluated(trunks)
 oldpairs=overlap(pa,ca);newpairs=overlap(pb,cb)
 av=area(pa,tris);bv=area(pb,tris);valid=av>1e-10;ratio=bv[valid]/av[valid]
 no=np.cross(pa[tris[:,1]]-pa[tris[:,0]],pa[tris[:,2]]-pa[tris[:,0]])
 nn=np.cross(pb[tris[:,1]]-pb[tris[:,0]],pb[tris[:,2]]-pb[tris[:,0]])
 audit.append(dict(level=fr-1,newGarmentPairs=len(newpairs-oldpairs),removedGarmentPairs=len(oldpairs-newpairs),baselinePairs=len(oldpairs),candidatePairs=len(newpairs),minAreaRatio=float(ratio.min()),collapseEvents=int((ratio<.25).sum()),orientationReversals=int((np.sum(no[valid]*nn[valid],axis=1)<0).sum())))
restore_new();set_frame(13)
# Keep old scene, old fixed cameras and all materials intact.
OUT.mkdir(parents=True,exist_ok=False)
scene['reference_fit_scope']='Lower-body stance and four regional growth channels only; not a target likeness'
scene['reference_thigh_adduction_degrees']=angle
renders=[]
for f in (1,13):
 set_frame(f)
 for view in ('front','side','back'):
  scene.camera=bpy.data.objects['Reference_'+view];name=str((f-1)*15)+'-'+view+'.png'
  scene.render.filepath=str(OUT/name);bpy.ops.render.render(write_still=True);renders.append(name)
# Export only the same owned character objects, no reference billboards.
# Explicit parenting avoids an exporter armature-discovery warning.
for o in (body,trunks):
 if o.parent!=rig:
  world=o.matrix_world.copy();o.parent=rig;o.matrix_world=world
set_frame(1);bpy.ops.object.select_all(action='DESELECT')
selected=[body,rig,trunks]+[o for o in bpy.data.objects if o.type=='MESH' and o.name.startswith('BF_Foundation_')]
for o in selected:o.select_set(True)
bpy.context.view_layer.objects.active=body
bpy.ops.export_scene.gltf(filepath=str(OUT/'reference-body-fit.glb'),export_format='GLB',use_selection=True,export_animations=False,export_morph=True,export_normals=True,export_yup=True)
set_frame(13);scene.camera=bpy.data.objects['Reference_front'];bpy.ops.wm.save_as_mainfile(filepath=str(OUT/'BODYFORGE_REFERENCE_FIT.blend'))
report=dict(status='REFERENCE_PROPORTION_CANDIDATE_ART_PENDING',visualAccepted=False,sourceBlendSha256=SOURCE,scriptSha256=sha(__file__),referenceSha256='915394f0be5cb046cc304fa0816b25460e3c13d47798b228db8ac76954d5a119',zoneCount=15,shapeCount=31,unchangedOtherZones=11,zeroRestExact=True,changedZones=list(changed),stanceDegrees=angle,stanceTrials=pose_trials,referenceNormalization=dict(headPixel=105,groundPixel=871,heightM=height,groundM=ground,interpretation='manual two-dimensional silhouette landmarks, not anatomy ground truth'),landmarks=dict(before=before,after=after),trunksTransferDistanceQuantilesM=np.quantile(distances,[.5,.9,1]).tolist(),sampledGeometry=audit,fullBodyVertices=len(base),shortsVertices=len(rest_trunks),renders=renders,readbackVerified=False,limits=['Only lower-body form and reference pose adjusted','No target identity, photoreal material or full-body match claim','Three shared neutral-pose geometry states, not full animation or all mixed states','Silhouette widths are sparse 2D observations; no medical anatomical validation'])
(OUT/'receipt.json').write_text(json.dumps(report,indent=2,allow_nan=False),encoding='utf-8')
print('REFERENCE_FIT_CREATED',str(OUT),json.dumps(audit),flush=True)