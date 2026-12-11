"""Pose-dependent weight gate probe; no scene save."""
import bpy,numpy as np,hashlib,json,math
from pathlib import Path
from mathutils import Quaternion,Vector
from mathutils.bvhtree import BVHTree
root=Path.cwd()/'.bodyforge-qa/reference-canon'
src=root/'reference-foot-repair-run01/BODYFORGE_REFERENCE_FOOT_REPAIR.blend'
assert hashlib.sha256(src.read_bytes()).hexdigest()=='3c9e0b0ef0db3c140d17d49edddd0c3d5316d7a1b059c987299d4e5eb4cc22fc'
out=root/'garment-pose-gate-probe-20261211';assert not out.exists()
bpy.ops.wm.open_mainfile(filepath=str(src),load_ui=False,use_scripts=False)
o=bpy.data.objects['BF_Reference_ShortTrunks_DRAFT'];rig=bpy.data.objects['BF_Reference_Rig_DRAFT'];body=bpy.data.objects['BF_Reference_FullBody_DRAFT'];ctrl=bpy.data.objects['BF_REFERENCE_LEVELS_0_TO_12'];ctrl.animation_data_clear()
zones='shoulders biceps triceps forearms chest abs obliques quads hamstrings glutes calves traps lats midback lowerback'.split()
def ev(o):
 e=o.evaluated_get(bpy.context.evaluated_depsgraph_get());m=e.to_mesh();a=np.array([v.co[:] for v in m.vertices]);e.to_mesh_clear();return a
def tri(o):
 o.data.calc_loop_triangles();return np.array([t.vertices[:] for t in o.data.loop_triangles])
def tree(p,f):return BVHTree.FromPolygons(p.tolist(),f.tolist(),all_triangles=True)
def pairs(p,f):
 t=tree(p,f);return {(a,b) for a,b in t.overlap(t) if a<b and not np.any(f[a,:,None]==f[b,None,:])}
F=tri(o);BF=tri(body);P=np.array([v.co[:] for v in o.data.shape_keys.key_blocks['Basis'].data],np.float64)
names=[g.name for g in o.vertex_groups];W=np.zeros((len(P),len(names)))
for v in o.data.vertices:
 for g in v.groups:W[v.index,g.group]=g.weight
print('WEIGHT_LAYOUT',len(P),names,'sum',W.sum(1).min(),W.sum(1).max(), 'armature',[(m.name,m.type,getattr(m,'use_deform_preserve_volume',None)) for m in o.modifiers],flush=True)
def state(deg,lv):
 for side,sign in [('L',1),('R',-1)]:
  bone=rig.pose.bones['thigh_'+side];bone.rotation_mode='QUATERNION';axis=bone.bone.matrix_local.to_quaternion().inverted()@Vector((0,1,0));bone.rotation_quaternion=Quaternion(axis,math.radians(sign*deg))
 for z in zones:ctrl[z]=float(lv)
 ctrl.update_tag();bpy.context.view_layer.update()
def norms(p):return np.cross(p[F[:,1]]-p[F[:,0]],p[F[:,2]]-p[F[:,0]])
def quality(n,m):
 d=np.linalg.norm(n,axis=1);v=d>1e-10;ratio=np.linalg.norm(m[v],axis=1)/d[v]
 return int((ratio<.25).sum()),int((n*m).sum(1).__lt__(0).sum()),float(ratio.min())
states=[(deg,lv) for deg in (0,1.5,3,4.5) for lv in (0,6,12)]
old={};union=set()
for k in states:
 state(*k);p=ev(o);b=ev(body);pp=pairs(p,F);g=set(tree(p,F).overlap(tree(b,BF)))
 old[k]=(p,norms(p),pp,g,tree(b,BF));union|=pp
ids=np.array(sorted({int(v) for ab in union for j in ab for v in F[j]}))
E=np.array([e.vertices[:] for e in o.data.edges]);a=np.r_[E[:,0],E[:,1]];b=np.r_[E[:,1],E[:,0]];degree=np.bincount(a,minlength=len(P));ring=np.full(len(P),99);ring[ids]=0
for i in range(1,7):
 sel=(ring[a]==i-1)&(ring[b]==99);ring[b[sel]]=i
active=np.flatnonzero(ring<=6)
print('CONTACTS',len(union),len(ids),'rings',[(i,int((ring==i).sum())) for i in range(7)],'bounds',P[ids].min(0),P[ids].max(0),flush=True)
used=np.flatnonzero(W[active].max(0)>0);print('LOCAL GROUPS',[(names[i],float(W[ids,i].min()),float(W[ids,i].max())) for i in used],flush=True)
def apply(q):
 for i in active:
  for j in used:
   v=float(q[i,j])
   if v>1e-8:o.vertex_groups[int(j)].add([int(i)],v,'REPLACE')
   else:o.vertex_groups[int(j)].remove([int(i)])
 o.data.update();bpy.context.view_layer.update()
# Freeze groups outside the local support. Keep the sum of weights normalized.
pel=names.index('pelvis');li=names.index('thigh_L');ri=names.index('thigh_R')
assert set(used)<={pel,li,ri,names.index('spine')},[names[i] for i in used]
used=np.array([pel,li,ri])
local=W[:,used].copy();total=local.sum(1)
def candidate(radius,mode,strength,it):
 w=np.clip((radius+1-ring)/(radius+1),0,1)**2*strength
 q=local.copy()
 if mode=='pelvis':
  q*=1-w[:,None];q[:,0]+=w*total
 elif mode=='smooth':
  for _ in range(it):
   acc=np.stack([np.bincount(a,weights=q[b,j],minlength=len(q)) for j in range(3)],axis=1)
   q+=w[:,None]*(acc/np.maximum(degree[:,None],1)-q)
 elif mode=='balanced':
  target=local.copy();target[:,1]=target[:,2]=(local[:,1]+local[:,2])/2
  q+=(target-q)*w[:,None]
 else:raise ValueError(mode)
 sel=w>0;q[sel]*=(total[sel]/np.maximum(q[sel].sum(1),1e-20))[:,None];q[~sel]=local[~sel]
 res=W.copy();res[:,used]=q
 assert np.max(abs(res.sum(1)-W.sum(1)))<1e-10
 return res
# Independent qualification grid extends the 12-case search grid.
def set_pose(left,right,flexL=0,flexR=0):
 for side,sign,ang,flex in [('L',1,left,flexL),('R',-1,right,flexR)]:
  bone=rig.pose.bones['thigh_'+side];bone.rotation_mode='QUATERNION'
  rot=bone.bone.matrix_local.to_quaternion().inverted()
  bone.rotation_quaternion=Quaternion(rot@Vector((0,1,0)),math.radians(sign*ang))@Quaternion(rot@Vector((1,0,0)),math.radians(flex))
 bpy.context.view_layer.update()
def levels(vals):
 for z,v in zip(zones,vals):ctrl[z]=float(v)
 ctrl.update_tag();bpy.context.view_layer.update()
def set_case(c):
 set_pose(*c['pose']);levels(c['levels'])
def snap():
 p=ev(o);b=ev(body);bt=tree(b,BF);return p,norms(p),pairs(p,F),set(tree(p,F).overlap(bt)),bt
cases=[]
def add(p,v,kind):
 c=dict(pose=p,levels=v,kind=kind)
 if not any(x['pose']==p and x['levels']==v for x in cases):cases.append(c)
for lv in range(13):add([3,3,0,0],[lv]*15,'growth')
for deg in (0,.75,1.5,2.25,3,3.75,4.5):
 for lv in (0,6,12):add([deg,deg,0,0],[lv]*15,'symmetric')
for l in (0,1.5,3,4.5):
 for r in (0,1.5,3,4.5):
  if l!=r:
   for lv in (0,6,12):add([l,r,0,0],[lv]*15,'asymmetric')
for i in range(15):
 for lv in (6,12):
  v=[0]*15;v[i]=lv;add([3,3,0,0],v,'single')
rng=np.random.default_rng(20261211)
for _ in range(12):add([3,3,0,0],rng.integers(0,13,15).tolist(),'mixed')
# Exploratory cases outside the certified adduction grid. Record; never
# infer qualification from the nominal result.
extra=[]
for l,r,f,g in [(-3,-3,0,0),(6,6,0,0),(3,3,10,10),(3,3,20,20),(3,3,10,-10),(3,3,30,0),(3,3,0,30)]:
 for lv in (0,6,12):extra.append(dict(pose=[l,r,f,g],levels=[lv]*15,kind='exploratory'))
def compare(c,old):
 p=ev(o);op,on,osp,ogp,bt=old;sp=pairs(p,F);gp=set(tree(p,F).overlap(bt));co,fl,ar=quality(on,norms(p))
 return dict(kind=c['kind'],pose=c['pose'],levels=c['levels'],oldSelf=len(osp),selfPairs=len(sp),addedSelf=len(sp-osp),oldBodyCloth=len(ogp),bodyCloth=len(gp),addedBody=len(gp-ogp),collapse=co,flips=fl,minArea=ar,maxDisplacementMm=float(np.linalg.norm(p-op,axis=1).max()*1000))
# Experimental continuous pose gate; no runtime or scene activation.
# The factors depend on the *measured* bone pose rather than time.
def smooth01(x):
 x=min(1.,max(0.,float(x)));return x*x*(3-2*x)
def measured_pose():
 vals=[]
 for side,sign in [('L',1),('R',-1)]:
  bone=rig.pose.bones['thigh_'+side];rot=bone.bone.matrix_local.to_quaternion()
  world=rot@bone.rotation_quaternion@rot.inverted()
  m=world.to_matrix()
  # Ry(adduction) @ Rx(flexion). First column is independent of flex.
  ad=math.atan2(-m[2][0],m[0][0]);flex=math.atan2(-m[1][2],m[1][1])
  expected=Quaternion(Vector((0,1,0)),ad)@Quaternion(Vector((1,0,0)),flex)
  residual=abs(expected.rotation_difference(world).angle)
  residual=min(residual,abs(2*math.pi-residual))
  vals.append((sign*math.degrees(ad),math.degrees(flex),math.degrees(residual)))
 return vals
def factor(pose,adfade,flexfade):
 l,r=pose
 if max(l[2],r[2])>.01:return 0.
 a=max(l[0],r[0]);lo=min(l[0],r[0]);f=max(abs(l[1]),abs(r[1]))
 # 1 inside nominal adduction range and zero flex; C1 taper outside.
 return smooth01((a-0.)/.5)*smooth01((4.5+adfade-a)/adfade)*smooth01((lo+adfade)/adfade)*smooth01((flexfade-f)/flexfade)
# Reuse nominal and stress grid, add transition and coupled asymmetric samples.
# Do not test just the integer endpoints of a smoothstep.
transition=[]
def extra_case(l,r,f,g,lv):
 c=dict(pose=[l,r,f,g],levels=[lv]*15,kind='transition')
 if not any(x['pose']==c['pose'] and x['levels']==c['levels'] for x in cases+extra+transition):transition.append(c)
for l,r in [(3,3),(4.5,4.5),(3,4.5),(0,4.5)]:
 for f,g in [(1,0),(2,0),(3,0),(4,0),(5,0),(1,-1),(2,-2),(3,-3),(2,2),(4,4)]:
  for lv in (0,12):extra_case(l,r,f,g,lv)
for deg in (4.625,4.75,5,5.25,5.5,5.75,-.25,-.5,-.75):
 for lv in (0,12):extra_case(deg,deg,0,0,lv)
grid=cases+extra+transition
apply(W);baseline=[];measured=[]
for c in grid:
 set_case(c);baseline.append(snap());m=measured_pose()
 assert max(abs(m[0][0]-c['pose'][0]),abs(m[1][0]-c['pose'][1]),abs(m[0][1]-c['pose'][2]),abs(m[1][1]-c['pose'][3]))<.001,(m,c)
 assert max(m[0][2],m[1][2])<.1
 measured.append(m)
print('GATE_GRID',len(cases),len(extra),len(transition),flush=True)
q=candidate(1,'balanced',.75,1)
rows=[];best=None
for adfade in (.125,.25,.5,1.0):
 for flexfade in (.25,.5,1.,2.,4.,6.):
  rr=[]
  for i,c in enumerate(grid):
   # factor 0 uses exactly original stored weights. The tested pure
   # interpolation is normalized and retains the original weight sum.
   t=factor(measured[i],adfade,flexfade)
   if t<1e-8:t=0.
   if t>1-1e-8:t=1.
   apply(W+t*(q-W));set_case(c);r=compare(c,baseline[i]);r['factor']=t;rr.append(r)
  nominal=rr[:len(cases)]
  bad=[r for r in rr if r['addedSelf'] or r['addedBody'] or r['collapse'] or r['flips']]
  nominal_bad=[r for r in nominal if r['selfPairs'] or r['bodyCloth']]
  # A nonzero correction must be evaluated where it actually acts.
  row=dict(adfade=adfade,flexfade=flexfade,nominalFailures=len(nominal_bad),regressions=len(bad),active=sum(r['factor']>0 for r in rr),partial=sum(0<r['factor']<1 for r in rr),checks=rr)
  rows.append(row);print('GATE',json.dumps({k:v for k,v in row.items() if k!='checks'}),flush=True)
  score=(row['regressions'],row['nominalFailures'],-row['partial'],adfade,flexfade)
  if best is None or score<best[0]:best=(score,row)
apply(W);out.mkdir(exist_ok=False)
(out/'results.json').write_text(json.dumps(dict(status='PROBE_ONLY',sourceSha256=hashlib.sha256(src.read_bytes()).hexdigest(),nominalCaseCount=len(cases),exploratoryCaseCount=len(extra),transitionCaseCount=len(transition),tested=len(rows),passing=sum(not r['regressions'] and not r['nominalFailures'] for r in rows),best={k:v for k,v in best[1].items() if k!='checks'},rows=rows),indent=2,allow_nan=False),encoding='utf-8')
print('GATE_COMPLETE',json.dumps(dict(tested=len(rows),passing=sum(not r['regressions'] and not r['nominalFailures'] for r in rows),best={k:v for k,v in best[1].items() if k!='checks'})),flush=True)
