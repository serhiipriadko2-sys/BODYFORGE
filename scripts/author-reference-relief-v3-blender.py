"""Reference anatomy sprint: broad anatomical fields over the calibrated base.
All growth remains independently driven. No shader-painted muscular shadows.
"""
import bpy,numpy as np,math,json,hashlib
from pathlib import Path
from mathutils import Vector
from mathutils.bvhtree import BVHTree
ROOT=Path.cwd();QA=ROOT/'.bodyforge-qa/reference-canon'
SRC=QA/'reference-eye-lids-run02/BODYFORGE_REFERENCE_EYE_LIDS.blend';OUT=QA/'reference-relief-run03'
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
SOURCE='2e00deb77483a9ec7d48d96146375255f24dc93a523e68203576d1fe1a6caecd'
assert sha(SRC)==SOURCE and not OUT.exists()
bpy.ops.wm.open_mainfile(filepath=str(SRC),load_ui=False,use_scripts=False)
body=bpy.data.objects['BF_Reference_FullBody_DRAFT'];trunks=bpy.data.objects['BF_Reference_ShortTrunks_DRAFT']
rig=bpy.data.objects['BF_Reference_Rig_DRAFT'];ctrl=bpy.data.objects['BF_REFERENCE_LEVELS_0_TO_12'];scene=bpy.context.scene
zones='shoulders biceps triceps forearms chest abs obliques quads hamstrings glutes calves traps lats midback lowerback'.split()
def co(k):
 a=np.empty(len(k.data)*3,np.float32);k.data.foreach_get('co',a);return a.reshape(-1,3)
def ev(o):
 e=o.evaluated_get(bpy.context.evaluated_depsgraph_get());m=e.to_mesh();a=np.empty(len(m.vertices)*3,np.float32);m.vertices.foreach_get('co',a);e.to_mesh_clear();a=a.reshape(-1,3);assert np.isfinite(a).all();return a
def refresh():ctrl.update_tag();bpy.context.view_layer.update()
def frame(f):scene.frame_set(f);bpy.context.view_layer.update()
def smooth(x):
 t=np.clip(x,0,1);return t*t*(3-2*t)
def bell(x,lo,hi,power=1.35):
 u=np.clip((x-lo)/(hi-lo),0,1);return np.sin(np.pi*u)**power*(x>lo)*(x<hi)
def gauss(x,c,w):return np.exp(-((x-c)/w)**2)
def unit(v):return v/np.maximum(np.linalg.norm(v,axis=1,keepdims=True),1e-10)
def weights(names):
 return np.array([sum(g.weight for g in v.groups if body.vertex_groups[g.group].name in names) for v in body.data.vertices])
original={o.name:{k.name:co(k) for k in o.data.shape_keys.key_blocks} for o in (body,trunks)}
base=original[body.name]['Basis'];cl=original[trunks.name]['Basis'];P=base.astype(np.float64);x,y,z=P.T;ax=abs(x)
frame(1);body.data.update()
N=np.array([v.normal[:] for v in body.data.vertices],np.float64)
body.data.calc_loop_triangles();tris=np.array([t.vertices[:] for t in body.data.loop_triangles],np.int32)
trunks.data.calc_loop_triangles();ctris=np.array([t.vertices[:] for t in trunks.data.loop_triangles],np.int32)
edges=np.unique(np.sort(np.concatenate([tris[:,[0,1]],tris[:,[1,2]],tris[:,[2,0]]]),axis=1),axis=0)
i,j=np.concatenate((edges[:,0],edges[:,1])),np.concatenate((edges[:,1],edges[:,0]))
edge_weight=1/np.maximum(np.linalg.norm(P[i]-P[j],axis=1),.001)
degree=np.zeros(len(P));np.add.at(degree,i,edge_weight)
def soften(d,steps=2):
 d=d.copy();active=np.linalg.norm(d,axis=1)>1e-10
 for _ in range(steps):
  a=np.zeros_like(d);np.add.at(a,i,d[j]*edge_weight[:,None]);d=(.73*d+.27*a/np.maximum(degree[:,None],1e-10))*active[:,None]
 return d
torso=smooth((weights(('pelvis','spine','chest','neck'))-.20)/.50)
hand=weights(('hand_L','hand_R'));foot=weights(('foot_L','foot_R'))
protected=(z>=1.425)|(z<=.12)|(hand>.58)|(foot>.58)
front=smooth((-y-.043)/.064)*smooth((-N[:,1]-.12)/.65)*torso
back=smooth((y-.009)/.049)*smooth((N[:,1]-.10)/.60)*torso
changes={}
def assign(k,d,replace=False):
 assert k not in changes
 d=np.asarray(d,np.float64);d[protected]=0
 d=soften(d);d[protected]=0
 previous=original[body.name][k]-base
 if replace:
  proposed=np.where(protected[:,None],previous,d)
 else:proposed=previous+d
 # The recorded new self-overlaps were all in the medial upper-arm /
 # axillary junction. Freeze prior fields in that contact reserve and
 # fade into the new sculpture outside it, symmetrically in rest space.
 contact=(1-smooth((abs(ax-.182)-.027)/.026))*(1-smooth((abs(z-1.202)-.030)/.026))*(1-smooth((abs(y-.026)-.052)/.027))
 result=(previous+(proposed-previous)*(1-contact)[:,None]).astype(np.float32)
 assert np.isfinite(result).all() and np.max(np.linalg.norm(result,axis=1))<.075
 changes[k]=result
def anterior(s):return np.column_stack((np.zeros(len(P)),-s,np.zeros(len(P))))
# Relief sculpt over the already approved base volume, independent of
# progression. Broad muscle lobes, low-order tendon bands, no texture shadow.
center=.044+.006*smooth((z-1.055)/.15)
columns=gauss(ax,center,.034)*smooth((ax-.005)/.020)*(1-smooth((ax-.078)/.025))
env=bell(z,.990,1.225,.82)
asym=np.where(x>0,.0018,-.0018)
g1=gauss(z,1.164+asym+.09*(ax-.047),.011)
g2=gauss(z,1.114-asym+.12*(ax-.047),.012)
g3=gauss(z,1.064+asym+.08*(ax-.047),.013)
navel=1-.78*gauss(x,0,.020)*gauss(z,1.047,.023)
ab=columns*env*front*navel
# Preserve the old volume; shape a shallow valley between rounded bellies.
profile=1-.84*g1-.80*g2-.68*g3
# Bound correction relative to the prior continuous sagittal envelope.
# Sculpt the separations rather than making the abdomen project farther.
previous=original[body.name]['ABS_RELIEF']-base
target=anterior(.0295*ab*profile)
diff=target-previous
diff[:,1]=.0045*np.tanh(diff[:,1]/.0045)
# Preserve non-anterior components and use a smooth falloff across the
# rectus columns. Zero outside the actual abdominal support.
diff[:,0]=0.;diff[:,2]=0.
gate=smooth((ab-.002)/.035)
assign('ABS_RELIEF',diff*gate[:,None])
# Fan-shaped upper lateral abdominal relief, not widening the whole waist.
v=z-.72*(ax-.118)
side=bell(v,.974,1.233,1.20)*smooth((ax-.069)/.031)*(1-smooth((ax-.154)/.047))*smooth((-y-.004)/.045)*torso
rad=unit(np.column_stack((x*.32,y,np.zeros(len(P)))))
line1=gauss(v,1.103,.059)
line2=gauss(v,1.177,.023)*gauss(ax,.119,.039)
assign('OBLIQUES_RELIEF',rad*(.0160*side*(.32+.68*line1+.45*line2))[:,None],True)
# Sculpt independent thigh lobes along the actual femur axis, with
# tapered transitions into the existing knee and hip silhouettes.
bones={b.name:np.array(b.head_local,dtype=np.float64) for b in rig.data.bones}
def limb(a,b,sgn):
 axis=(b-a)/np.linalg.norm(b-a);t=(P-a)@axis/np.linalg.norm(b-a)
 rad=P-a-t[:,None]*(b-a);r=np.linalg.norm(rad,axis=1);d=unit(rad)
 fr=np.array([0.,-1.,0.]);fr-=axis*np.dot(fr,axis);fr/=np.linalg.norm(fr)
 la=np.array([sgn,0.,0.]);la-=axis*np.dot(la,axis);la/=np.linalg.norm(la)
 return t,r,d,d@fr,d@la
quad=np.zeros_like(P)
for side,sgn in [('L',1),('R',-1)]:
 a,e=(bones[k+'_'+side] for k in ('thigh','shin'))
 t,r,d,f,lat=limb(a,e,sgn)
 wg=smooth((weights(('thigh_'+side,))-.18)/.47)*smooth((r-.018)/.025)*(1-smooth((r-.115)/.045))
 phi=np.arctan2(lat,f)
 rectus=gauss(phi,.02+.12*(t-.5),.30)*bell(t,.13,.86,1.10)
 lateral=gauss(phi,.77-.16*(t-.5),.38)*bell(t,.08,.79,1.12)
 medial=gauss(phi,-.72+.14*(t-.5),.32)*bell(t,.43,.965,1.15)
 dd=d.copy();dd[:,0]*=.30
  # Low-amplitude furrows separate broad bellies. Do not cut below the
 # already sculpted relief; these fields act only at paid quad growth.
 groove=gauss(phi,.39,.18)*bell(t,.15,.85,1.3)+gauss(phi,-.36,.18)*bell(t,.37,.93,1.3)
 shape=.0090*rectus+.0190*lateral+.0170*medial-.0035*groove
 quad+=dd*(wg*shape)[:,None]
assign('QUADS_RELIEF',quad)
assert len(changes)==3

# Same source surface barycentric transfer as previous torso stage.
tree=BVHTree.FromPolygons(base.tolist(),tris.tolist(),all_triangles=True);weights_cl=[];distances=[]
for p in cl:
 loc,n,k,dist=tree.find_nearest(Vector(p));assert loc is not None and dist<.025
 ids=tris[k];a,b,c=base[ids].astype(np.float64);u=b-a;v=c-a;w0=np.array(loc)-a
 uv=np.array([[np.dot(u,u),np.dot(u,v)],[np.dot(u,v),np.dot(v,v)]])
 st=np.linalg.solve(uv,np.array([np.dot(u,w0),np.dot(v,w0)]));ww=np.clip(np.array([1-st.sum(),st[0],st[1]]),0,1);ww/=ww.sum()
 weights_cl.append((ids,ww));distances.append(float(dist))
def transfer(v):return np.array([np.sum(v[ids]*ww[:,None],axis=0) for ids,ww in weights_cl],np.float32)
new={n:{k:a.copy() for k,a in v.items()} for n,v in original.items()}
fields=[]
for k,d in changes.items():
 previous=original[body.name][k]-base;diff=d-previous
 assert np.max(abs(diff[protected]))<1e-7
 new[body.name][k]=(base+d).astype(np.float32)
 new[trunks.name][k]=(original[trunks.name][k]+transfer(diff)).astype(np.float32)
 fields.append(dict(key=k,changedVertices=int((np.linalg.norm(diff,axis=1)>1e-6).sum()),oldPeakMm=float(np.linalg.norm(previous,axis=1).max()*1000),newPeakMm=float(np.linalg.norm(d,axis=1).max()*1000),maxChangeMm=float(np.linalg.norm(diff,axis=1).max()*1000)))
for n in new:
 for k in original[n]:
  assert np.isfinite(new[n][k]).all()
  if k not in changes:assert np.array_equal(new[n][k],original[n][k])
def apply(arrays):
 for o in (body,trunks):
  for k,a in arrays[o.name].items():o.data.shape_keys.key_blocks[k].data.foreach_set('co',a.ravel())
  o.data.update()
 bpy.context.view_layer.update()
def area_norm(p,f):return np.cross(p[f[:,1]]-p[f[:,0]],p[f[:,2]]-p[f[:,0]])
def pairs(p,c):return set(BVHTree.FromPolygons(p.tolist(),tris.tolist(),all_triangles=True).overlap(BVHTree.FromPolygons(c.tolist(),ctris.tolist(),all_triangles=True)))
def selfpairs(p):
 t=BVHTree.FromPolygons(p.tolist(),tris.tolist(),all_triangles=True)
 result=set()
 for a,b in t.overlap(t):
  if a>=b:continue
  if not np.any(tris[a,:,None]==tris[b,None,:]):result.add((a,b))
 return result
animation=ctrl.animation_data.action;slot=ctrl.animation_data.action_slot;ctrl.animation_data_clear()
def levels(sel,lv):
 for zz in zones:ctrl[zz]=float(lv if sel=='all' or zz in sel else 0)
 refresh()
audit=[]
selections=[('all',v) for v in (0,1,6,12)]+[(('chest','abs','obliques'),v) for v in (1,6,12)]+[((s,),v) for s in zones for v in (6,12)]+[(('shoulders','biceps','triceps','forearms'),12),(('quads','hamstrings','calves'),12),(('traps','lats','midback','lowerback'),12)]
for sel,lv in selections:
 levels(sel,lv);apply(original);pa=ev(body);ca=ev(trunks)
 apply(new);pb=ev(body);cb=ev(trunks)
 op=pairs(pa,ca);npair=pairs(pb,cb);na=area_norm(pa,tris);nb=area_norm(pb,tris)
 va=np.linalg.norm(na,axis=1);vb=np.linalg.norm(nb,axis=1);valid=va>1e-10;ratio=vb[valid]/va[valid]
 row=dict(selection=sel,level=lv,newGarmentPairs=len(npair-op),baselinePairs=len(op),candidatePairs=len(npair),minAreaRatio=float(ratio.min()),collapseEvents=int((ratio<.25).sum()),orientationReversals=int((np.sum(na[valid]*nb[valid],axis=1)<0).sum()))
 if True:
  old=selfpairs(pa);current=selfpairs(pb);row.update(baselineSelfPairs=len(old),candidateSelfPairs=len(current),newSelfPairs=len(current-old))
 audit.append(row)
ctrl.animation_data_create().action=animation;ctrl.animation_data.action_slot=slot
apply(new);frame(13);assert all(abs(ctrl[s]-12)<1e-6 for s in zones)
summary=dict(states=len(audit),newGarmentPairs=sum(r['newGarmentPairs'] for r in audit),collapseEvents=sum(r['collapseEvents'] for r in audit),orientationReversals=sum(r['orientationReversals'] for r in audit),newSelfPairs=sum(r.get('newSelfPairs',0) for r in audit),minAreaRatio=min(r['minAreaRatio'] for r in audit))
print('ANATOMY_GEOMETRY',json.dumps(summary),flush=True)
passed=not any(summary[k] for k in ('newGarmentPairs','collapseEvents','orientationReversals','newSelfPairs'))
OUT.mkdir(exist_ok=False);close=bpy.data.objects['Reference_appearance_close'];renders=[]
def render(name,f,view):
 frame(f)
 if view.startswith('detail'):
  at={'detail-core':(0,0,1.16),'detail-legs':(0,0,.49),'detail-back':(0,0,1.18),'detail-arms':(0,0,1.12)}[view]
  sign=1 if view=='detail-back' else -1
  close.location=(0,sign*4,at[2]);close.rotation_euler=(Vector(at)-close.location).to_track_quat('-Z','Y').to_euler();close.data.ortho_scale=.71 if view!='detail-legs' else .96
  scene.camera=close;scene.render.resolution_x=720;scene.render.resolution_y=720
 else:
  scene.camera=bpy.data.objects['Reference_'+view];scene.render.resolution_x=384;scene.render.resolution_y=896
 scene.render.filepath=str(OUT/(name+'.png'));bpy.ops.render.render(write_still=True);renders.append(name+'.png')
apply(original)
for view in ('detail-core','detail-legs'):render('prior-'+view,13,view)
apply(new)
for f in (1,13):
 for view in ('front','side','back'):render(str((f-1)*15)+'-'+view,f,view)
render('90-front',7,'front')
for view in ('detail-core','detail-legs','detail-back','detail-arms'):render(view,13,view)
frame(1);bpy.ops.object.select_all(action='DESELECT')
for o in [body,rig,trunks]+[o for o in bpy.data.objects if o.type=='MESH' and o.name.startswith('BF_Foundation_')]:o.select_set(True)
bpy.context.view_layer.objects.active=body
bpy.ops.export_scene.gltf(filepath=str(OUT/'reference-body-relief.glb'),export_format='GLB',use_selection=True,export_animations=False,export_morph=True,export_normals=True,export_yup=True)
frame(13);scene.camera=bpy.data.objects['Reference_front'];scene.render.resolution_x=384;scene.render.resolution_y=896
scene['reference_fit_scope']='Reference abdominal, oblique and quadriceps relief; art approval pending'
scene['visual_acceptance']='NOT_ACCEPTED; complete likeness not established'
bpy.ops.wm.save_as_mainfile(filepath=str(OUT/'BODYFORGE_REFERENCE_RELIEF.blend'))
report=dict(status='GEOMETRY_PASS_ART_PENDING' if passed else 'GEOMETRY_REJECTED',visualAccepted=False,sourceBlendSha256=SOURCE,scriptSha256=sha(__file__),zoneCount=15,shapeCount=31,changedKeys=sorted(changes),baseExact=True,protectedVertices=int(protected.sum()),fields=fields,summary=summary,sampledGeometry=audit,clothingTransferDistanceM=np.quantile(distances,[.5,.9,1]).tolist(),renders=renders,readbackVerified=False,limits=['Artist-selected muscle envelope shapes; not measured anatomy or perfect image likeness','Fixed reference pose with sampled single and mixed zone states','Self-overlap comparison for all 40 fixed-pose samples, not full animation','No production or save integration'])
report['files']=[dict(file=p.name,bytes=p.stat().st_size,sha256=sha(p)) for p in sorted(OUT.iterdir()) if p.is_file()]
(OUT/'receipt.json').write_text(json.dumps(report,indent=2,allow_nan=False),encoding='utf-8')
print('REFERENCE_RELIEF_CREATED',report['status'],str(OUT),flush=True)
