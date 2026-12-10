"""Reference fit: waist, anterior abdomen and continuous torso growth.
A bounded sculpting candidate on the complete-body checkpoint; no likeness claim.
"""
import bpy,numpy as np,json,hashlib,math
from pathlib import Path
from mathutils import Vector
from mathutils.bvhtree import BVHTree
ROOT=Path.cwd();QA=ROOT/'.bodyforge-qa/reference-canon'
SRC=QA/'reference-fit-run02/BODYFORGE_REFERENCE_FIT.blend';OUT=QA/'reference-torso-run01'
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
SOURCE='b89530fbea5337ef854c511b6a1cf044deec77e5bff9e28d4df9affd54efa3a3'
# A subsequent UI save must never be overwritten or silently accepted.
if sha(SRC)!=SOURCE:
 SRC=SRC.with_suffix('.blend1')
assert sha(SRC)==SOURCE and not OUT.exists()
bpy.ops.wm.open_mainfile(filepath=str(SRC),load_ui=False,use_scripts=False)
body=bpy.data.objects['BF_Reference_FullBody_DRAFT'];trunks=bpy.data.objects['BF_Reference_ShortTrunks_DRAFT']
rig=bpy.data.objects['BF_Reference_Rig_DRAFT'];ctrl=bpy.data.objects['BF_REFERENCE_LEVELS_0_TO_12'];scene=bpy.context.scene
zones='shoulders biceps triceps forearms chest abs obliques quads hamstrings glutes calves traps lats midback lowerback'.split()
changed=('chest','abs','obliques')
keys=[z.upper()+'_'+t for z in changed for t in ('VOLUME','RELIEF')]
def co(k):
 a=np.empty(len(k.data)*3,np.float32);k.data.foreach_get('co',a);return a.reshape(-1,3)
def ev(o):
 e=o.evaluated_get(bpy.context.evaluated_depsgraph_get());m=e.to_mesh();a=np.empty(len(m.vertices)*3,np.float32);m.vertices.foreach_get('co',a);e.to_mesh_clear();a=a.reshape(-1,3);assert np.isfinite(a).all();return a
def refresh():
 ctrl.update_tag();bpy.context.view_layer.update()
def frame(f):
 scene.frame_set(f);bpy.context.view_layer.update()
def smooth(x):
 t=np.clip(x,0,1);return t*t*(3-2*t)
def bell(x,lo,hi,power=1.35):
 u=np.clip((x-lo)/(hi-lo),0,1);return np.sin(np.pi*u)**power*(x>lo)*(x<hi)
def curve(x,knots):
 result=np.full_like(x,knots[0][1],dtype=np.float64)
 for (a,v),(b,w) in zip(knots,knots[1:]):result+= (w-v)*smooth((x-a)/(b-a))
 return result
original={o.name:{k.name:co(k) for k in o.data.shape_keys.key_blocks} for o in (body,trunks)}
base=original[body.name]['Basis'];cl=original[trunks.name]['Basis']
assert len(base)==42342 and all(len(s)==31 for s in original.values())
body.data.calc_loop_triangles();tris=np.array([t.vertices[:] for t in body.data.loop_triangles],np.int32)
trunks.data.calc_loop_triangles();ctris=np.array([t.vertices[:] for t in trunks.data.loop_triangles],np.int32)
edges=np.unique(np.sort(np.concatenate([tris[:,[0,1]],tris[:,[1,2]],tris[:,[2,0]]]),axis=1),axis=0)
torso=np.array([sum(g.weight for g in v.groups if body.vertex_groups[g.group].name in ('pelvis','spine','chest','neck')) for v in body.data.vertices])
mask=smooth((torso-.22)/.42)
frame(1);p=ev(body);ground=float(p[:,2].min());hair=bpy.data.objects['BF_Foundation_Hair_crop'];height=float(max(v.co.z for v in hair.data.vertices))-ground
assert 1.65<height<1.8
# Skin runs from the supplied image. Fixed image rows; central visible skin
# only, exclude arms. Pixel threshold measurements are a narrow proxy.
rows=[340,360,380,400,420];target={'zero':[64.5,60.,59.5,62.5,62.],'max':[64.5,62.,61.5,64.5,63.5]}
def measures(points,label):
 records=[]
 for yp,tgt in zip(rows,target[label]):
  z=ground+(871-yp)/766*height
  a,b=points[edges[:,0]],points[edges[:,1]]
  take=((a[:,2]<=z)&(b[:,2]>z))|((b[:,2]<=z)&(a[:,2]>z))
  take&=(torso[edges[:,0]]>.60)&(torso[edges[:,1]]>.60)
  a,b=a[take],b[take];t=(z-a[:,2])/(b[:,2]-a[:,2]);s=a+t[:,None]*(b-a)
  assert len(s)>20
  width=float((s[:,0].max()-s[:,0].min())*.5*766/height)
  records.append(dict(row=yp,targetHalfWidthPx=tgt,actualHalfWidthPx=width,errorPx=abs(width-tgt),anteriorM=float(-s[:,1].min())))
 return dict(rows=records,meanAbsErrorPx=float(np.mean([r['errorPx'] for r in records])))
before={}
for fr,label in [(1,'zero'),(13,'max')]:frame(fr);before[label]=measures(ev(body),label)
x,y,z=base.astype(np.float64).T;ax=abs(x)
# A smooth waist adjustment. Zero outside the torso band; do not change
# stature, face, arm rest positions, skeletal rig or lower body.
scale=curve(z,[(.938,0),(.980,.145),(1.04,.138),(1.086,.15),(1.130,.150),(1.175,.090),(1.23,0)])
depth=curve(z,[(.938,0),(.985,.019),(1.04,.021),(1.086,.022),(1.13,.017),(1.175,.009),(1.23,0)])
delta=np.zeros_like(base)
delta[:,0]=(-x*scale*mask).astype(np.float32)
delta[:,1]=(depth*mask*smooth((-y-.020)/.085)).astype(np.float32)
protected=(z<=.938)|(z>=1.23)|(torso<=.22)
assert np.all(delta[protected]==0)
fitted=base+delta
x,y,z=fitted.astype(np.float64).T;ax=abs(x)
# Region-local masks and broad positive fields; no detached point bulges.
front=smooth((-y-.040)/.060)
cols=np.exp(-((ax-(.049+.004*smooth((z-1.04)/.16)))/.038)**2)*smooth((ax-.005)/.020)*(1-smooth((ax-.080)/.033))
navel=1-.80*np.exp(-(x/.019)**2-((z-1.026)/.022)**2)
new={}
def put(key,vec):
 v=np.asarray(vec,np.float32);assert v.shape==base.shape and np.isfinite(v).all();assert np.max(np.linalg.norm(v,axis=1))<.035
 assert not np.any(v[(z<.938)|(z>=1.425)])
 new[key]=v
def anterior(s):
 return np.column_stack((np.zeros(len(base)),-s,np.zeros(len(base))))
pect=bell(z,1.162,1.365,1.15)*np.exp(-((ax-.102)/.078)**2)*smooth((ax-.004)/.024)*(1-smooth((ax-.165)/.045))*front*mask
put('CHEST_VOLUME',anterior(.020*pect))
put('CHEST_RELIEF',anterior(.0035*pect*bell(z,1.164,1.336,1.1)))
ab=bell(z,.974,1.226,1.05)*cols*front*mask*navel
put('ABS_VOLUME',anterior(.0105*ab))
shift=np.where(x>0,.002,-.002)
lobes=np.maximum.reduce([np.exp(-((z-c-shift)/w)**2) for c,w in ((1.205,.025),(1.152,.025),(1.098,.029),(1.041,.033))])
put('ABS_RELIEF',anterior(.0072*ab*(.32+.68*lobes)))
v=z-.72*(ax-.120);side=smooth((z-.938)/.03)*bell(v,.962,1.220,1.4)*smooth((ax-.066)/.036)*(1-smooth((ax-.154)/.050))*smooth((-y-.005)/.048)*mask
rad=np.column_stack((x,y,np.zeros(len(base))));rad/=np.maximum(np.linalg.norm(rad,axis=1,keepdims=True),1e-10)
put('OBLIQUES_VOLUME',rad*(.0065*side)[:,None])
put('OBLIQUES_RELIEF',rad*(.0045*side*np.exp(-((v-1.090)/.082)**2))[:,None])
# Preserve all unchanged shape deltas exactly up to float32 roundoff.
# Transfer modified base and regional fields to existing garment using the
# source surface and barycentric correspondence, without replacing topology.
tree=BVHTree.FromPolygons(base.tolist(),tris.tolist(),all_triangles=True);weights=[];distances=[]
for p in cl:
 loc,n,i,dist=tree.find_nearest(Vector(p));assert loc is not None and dist<.025
 ids=tris[i];a,b,c=base[ids].astype(np.float64);u=b-a;v=c-a;w0=np.array(loc)-a
 uv=np.array([[np.dot(u,u),np.dot(u,v)],[np.dot(u,v),np.dot(v,v)]])
 st=np.linalg.solve(uv,np.array([np.dot(u,w0),np.dot(v,w0)]));ww=np.clip(np.array([1-st.sum(),st[0],st[1]]),0,1);ww/=ww.sum()
 weights.append((ids,ww));distances.append(float(dist))
def transfer(v):
 return np.array([np.sum(v[ids]*ww[:,None],axis=0) for ids,ww in weights],np.float32)
clothbase=cl+transfer(delta)
newarrays={}
for obj,b,nb in [(body,base,fitted),(trunks,cl,clothbase)]:
 o=original[obj.name];arrays={'Basis':nb}
 for k,old in o.items():
  if k=='Basis':continue
  if k in new:
   d=new[k] if obj==body else transfer(new[k])
   arrays[k]=nb+d
  else:
   arrays[k]=old+(nb-b)
   assert np.max(abs((arrays[k]-nb)-(old-b)))<2e-7
  assert np.isfinite(arrays[k]).all()
 newarrays[obj.name]=arrays
def apply(arrays):
 for o in (body,trunks):
  for k,a in arrays[o.name].items():o.data.shape_keys.key_blocks[k].data.foreach_set('co',a.astype(np.float32).ravel())
  o.data.update()
 bpy.context.view_layer.update()
apply(newarrays);after={}
for fr,label in [(1,'zero'),(13,'max')]:frame(fr);after[label]=measures(ev(body),label)
print('TORSO_LANDMARKS',json.dumps(dict(before=before,after=after)),flush=True)
# Compare same controller levels and posed triangle identities.
animation=ctrl.animation_data.action if ctrl.animation_data else None
slot=ctrl.animation_data.action_slot if ctrl.animation_data else None
ctrl.animation_data_clear()
def levels(sel,lv):
 for z in zones:ctrl[z]=float(lv if sel=='all' or z in sel else 0)
 refresh()
def area_norm(p,f):return np.cross(p[f[:,1]]-p[f[:,0]],p[f[:,2]]-p[f[:,0]])
def pairs(p,c):return set(BVHTree.FromPolygons(p.tolist(),tris.tolist(),all_triangles=True).overlap(BVHTree.FromPolygons(c.tolist(),ctris.tolist(),all_triangles=True)))
audit=[]
for sel in ['all',changed]+[(z,) for z in changed]:
 for lv in (0,1,6,12):
  levels(sel,lv);apply(original);pa=ev(body);ca=ev(trunks)
  apply(newarrays);pb=ev(body);cb=ev(trunks)
  op=pairs(pa,ca);npair=pairs(pb,cb);na=area_norm(pa,tris);nb=area_norm(pb,tris)
  va=np.linalg.norm(na,axis=1);vb=np.linalg.norm(nb,axis=1);valid=va>1e-10;ratio=vb[valid]/va[valid]
  row=dict(selection=sel,level=lv,newGarmentPairs=len(npair-op),baselinePairs=len(op),candidatePairs=len(npair),minAreaRatio=float(ratio.min()),collapseEvents=int((ratio<.25).sum()),orientationReversals=int((np.sum(na[valid]*nb[valid],axis=1)<0).sum()))
  audit.append(row)
# Restore the original animation and final candidate before writing output.
ctrl.animation_data_create().action=animation
if slot is not None:ctrl.animation_data.action_slot=slot
apply(newarrays);frame(13)
assert all(abs(ctrl[z]-12)<1e-6 for z in zones), 'animation restoration'
assert len(audit)==20
summary=dict(states=len(audit),newGarmentPairs=sum(r['newGarmentPairs'] for r in audit),collapseEvents=sum(r['collapseEvents'] for r in audit),orientationReversals=sum(r['orientationReversals'] for r in audit),minAreaRatio=min(r['minAreaRatio'] for r in audit))
print('TORSO_GEOMETRY',json.dumps(summary),flush=True)
# Rejected candidates remain inspectable, never published as accepted.
passed=not any(summary[k] for k in ('newGarmentPairs','collapseEvents','orientationReversals')) and all(after[k]['meanAbsErrorPx']<before[k]['meanAbsErrorPx'] for k in before)
OUT.mkdir(parents=True,exist_ok=False)
scene['reference_fit_scope']='Torso width, abdomen depth and three growth zones; art approval pending'
scene['visual_acceptance']='NOT_ACCEPTED; complete likeness not established'
renders=[]
for fr in (1,13):
 frame(fr)
 for view in ('front','side','back'):
  scene.camera=bpy.data.objects['Reference_'+view];name=str((fr-1)*15)+'-'+view+'.png';scene.render.filepath=str(OUT/name);bpy.ops.render.render(write_still=True);renders.append(name)
frame(1);bpy.ops.object.select_all(action='DESELECT')
for o in [body,rig,trunks]+[o for o in bpy.data.objects if o.type=='MESH' and o.name.startswith('BF_Foundation_')]:o.select_set(True)
bpy.context.view_layer.objects.active=body
bpy.ops.export_scene.gltf(filepath=str(OUT/'reference-body-torso.glb'),export_format='GLB',use_selection=True,export_animations=False,export_morph=True,export_normals=True,export_yup=True)
frame(13);scene.camera=bpy.data.objects['Reference_front'];bpy.ops.wm.save_as_mainfile(filepath=str(OUT/'BODYFORGE_REFERENCE_TORSO.blend'))
report=dict(status='GEOMETRY_PASS_ART_PENDING' if passed else 'GEOMETRY_REJECTED',visualAccepted=False,sourceBlendSha256=SOURCE,scriptSha256=sha(__file__),referenceSha256='915394f0be5cb046cc304fa0816b25460e3c13d47798b228db8ac76954d5a119',zoneCount=15,shapeCount=31,changedZones=list(changed),unchangedGrowthZones=12,stanceDegrees=3.,bodyVertices=len(base),maxBaseShiftM=float(np.max(np.linalg.norm(delta,axis=1))),protectedBaseVertices=int(protected.sum()),protectedBaseExact=bool(np.array_equal(fitted[protected],base[protected])),landmarks=dict(before=before,after=after),summary=summary,sampledGeometry=audit,clothingTransferDistanceM=np.quantile(distances,[.5,.9,1]).tolist(),renders=renders,readbackVerified=False,limits=['Torso silhouette cross sections only; not full likeness','Only default body and fixed shared pose; not animation','No new material, identity, hair or hand changes','No production or save integration'])
(OUT/'receipt.json').write_text(json.dumps(report,indent=2,allow_nan=False),encoding='utf-8')
print('REFERENCE_TORSO_CREATED',report['status'],str(OUT),flush=True)
