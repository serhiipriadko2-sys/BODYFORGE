"""Bounded hem fairing search on V3; exact source and immutable scene.
Fast linear-blend proxy is independently calibrated against Blender.
All candidates are in-memory; no scene or GLB is saved.
"""
import bpy,numpy as np,hashlib,json,math
from pathlib import Path
from mathutils import Quaternion,Vector
from mathutils.bvhtree import BVHTree
from collections import defaultdict
root=Path.cwd()/'.bodyforge-qa/reference-canon'
src=root/'reference-garment-hem-run01/BODYFORGE_REFERENCE_GARMENT_HEM.blend'
pin='0d8d562c92abcc1b82b903a69cbde8f15e53fbb80e25ccc35a7133b5af243b72'
sha=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
assert sha(src)==pin
out=root/'garment-hem-reserve-local-20261211';assert not out.exists()
diag=json.loads((root/'garment-hem-finish-diagnosis-20261211.json').read_text(encoding='utf-8'));assert diag['sourceSha256']==pin
hold=json.loads((root/'garment-seam-cut-v3-holdout-20261211/results.json').read_text(encoding='utf-8'));assert hold['failures']==0
bpy.ops.wm.open_mainfile(filepath=str(src),load_ui=False,use_scripts=False)
o=bpy.data.objects['BF_Reference_ShortTrunks_DRAFT'];rig=bpy.data.objects['BF_Reference_Rig_DRAFT'];body=bpy.data.objects['BF_Reference_FullBody_DRAFT'];ctrl=bpy.data.objects['BF_REFERENCE_LEVELS_0_TO_12'];ctrl.animation_data_clear()
zones='shoulders biceps triceps forearms chest abs obliques quads hamstrings glutes calves traps lats midback lowerback'.split()
def ev(o):
 e=o.evaluated_get(bpy.context.evaluated_depsgraph_get());m=e.to_mesh();a=np.array([v.co[:] for v in m.vertices],np.float64);e.to_mesh_clear();return a
def tri(o):
 o.data.calc_loop_triangles();return np.array([t.vertices[:] for t in o.data.loop_triangles])
def tree(p,f):return BVHTree.FromPolygons(p.tolist(),f.tolist(),all_triangles=True)
def pairs(p,f):
 t=tree(p,f);return {(a,b) for a,b in t.overlap(t) if a<b and not np.any(f[a,:,None]==f[b,None,:])}
F=tri(o);BF=tri(body);orig={k.name:np.array([v.co[:] for v in k.data],np.float32) for k in o.data.shape_keys.key_blocks};P=orig['Basis'].astype(np.float64)
def state(c):
 left,right,flexL,flexR=c['pose']
 for side,sign,ang,flex in [('L',1,left,flexL),('R',-1,right,flexR)]:
  bone=rig.pose.bones['thigh_'+side];bone.rotation_mode='QUATERNION';rot=bone.bone.matrix_local.to_quaternion().inverted()
  bone.rotation_quaternion=Quaternion(rot@Vector((0,1,0)),math.radians(sign*ang))@Quaternion(rot@Vector((1,0,0)),math.radians(flex))
 for z,v in zip(zones,c['levels']):ctrl[z]=float(v)
 ctrl.update_tag();bpy.context.view_layer.update()
mod=next(m for m in o.modifiers if m.type=='ARMATURE')
assert not mod.use_deform_preserve_volume and mod.use_vertex_groups and not mod.use_bone_envelopes
assert len(o.modifiers)==1
names=[g.name for g in o.vertex_groups]
W=np.zeros((len(P),len(names)))
for v in o.data.vertices:
 for g in v.groups:W[v.index,g.group]=g.weight
assert np.max(abs(W.sum(1)-1))<1e-5
W/=W.sum(1)[:,None]
def rotmaps():
 T=rig.matrix_world.inverted()@o.matrix_world
 mats=[]
 for name in names:
  b=rig.pose.bones.get(name)
  assert b is not None
  mats.append(np.array((T.inverted()@b.matrix@b.bone.matrix_local.inverted()@T).to_3x3()))
 return np.einsum('vg,gij->vij',W,np.array(mats))
def apply(delta):
 for k,v in orig.items():o.data.shape_keys.key_blocks[k].data.foreach_set('co',(v+delta).ravel())
 o.data.update();bpy.context.view_layer.update()
chains=[np.array(x['extended'],int) for x in diag['chains']]
edges=np.array([e.vertices[:] for e in o.data.edges]);a=np.r_[edges[:,0],edges[:,1]];b=np.r_[edges[:,1],edges[:,0]];degree=np.bincount(a,minlength=len(P))
ids=np.unique(np.concatenate([g[1:-1] for g in chains]));ring=np.full(len(P),99);ring[ids]=0
for i in range(1,4):
 m=(ring[a]==i-1)&(ring[b]==99);ring[b[m]]=i
def nrm(p):return np.cross(p[F[:,1]]-p[F[:,0]],p[F[:,2]]-p[F[:,0]])
def quality(n,m):
 d=np.linalg.norm(n,axis=1);v=d>1e-10;ratio=np.linalg.norm(m[v],axis=1)/d[v]
 return int((ratio<.25).sum()),int(((n*m).sum(1)<0).sum()),float(ratio.min())
def angles(p):
 vals=[]
 for g in chains:
  u=p[g[:-2]]-p[g[1:-1]];v=p[g[2:]]-p[g[1:-1]]
  vals.extend(np.degrees(np.arccos(np.clip((u*v).sum(1)/np.maximum(np.linalg.norm(u,axis=1)*np.linalg.norm(v,axis=1),1e-20),-1,1))))
 return np.array(vals)
def metrics(p):
 ang=angles(p)
 return dict(minAngle=float(ang.min()),meanAngle=float(ang.mean()),turnEnergy=float(np.sum((180-ang)**2)),sharpCount=int((ang<100).sum()))
def candidate(strength,it,mode,support):
 q=P.copy()
 for _ in range(it):
  prev=q.copy()
  for g in chains:
   x=g[1:-1];u=prev[g[:-2]];v=prev[g[2:]]
   if mode=='arc':
    l=np.linalg.norm(u-prev[x],axis=1);r=np.linalg.norm(v-prev[x],axis=1)
    target=(r[:,None]*u+l[:,None]*v)/np.maximum((l+r)[:,None],1e-20)
   else:target=(u+v)*.5
   q[x]=prev[x]+strength*(target-prev[x])
   if mode=='up':q[x,2]=np.maximum(q[x,2],P[x,2])
   if mode=='xy':q[x,0]=P[x,0]
 delta=q-P
 # Harmonic extension of the boundary displacement into the adjacent cloth
 # with a fixed outer boundary and fixed original chain anchors.
 if support:
  interior=(ring>0)&(ring<=support)
  anchors=np.concatenate([g[[0,-1]] for g in chains]);interior[anchors]=False
  for _ in range(12):
   acc=np.stack([np.bincount(a,weights=delta[b,j],minlength=len(P)) for j in range(3)],axis=1)
   delta[interior]=.5*delta[interior]+.5*(acc/np.maximum(degree[:,None],1))[interior]
 return delta.astype(np.float32)
# Research: maximize deformation reserve relative to V3, not merely
# the already compressed V4 triangles. Expanded pose trajectories are
# a separate regression gate, not a claim of full locomotion support.
v4path=root/'reference-garment-hem-finish-run01/BODYFORGE_REFERENCE_GARMENT_HEM_FINISH.blend'
assert sha(v4path)=='be467131769ebf1b7812c349444fb7d1d9ad3a1e1a15ab9950dffc7d3317e6e9'
v4deltaPath=root/'garment-hem-finish-probe-20261211/best-delta.npy'
assert sha(v4deltaPath)=='058824a7f451cac39f76180e4b6bfca902f89393ddcf39b25772cd3f1834d201'
d4=np.load(v4deltaPath,allow_pickle=False)
prev=json.loads((root/'hem-finish-author-grid-20261211.json').read_text(encoding='utf-8'));assert prev['status']=='PASS'
cases=[dict(pose=x['pose'],levels=x['levels'],kind=x['kind']) for x in hold['rows']]
rng=np.random.default_rng(921763)
for _ in range(64):cases.append(dict(pose=[float(rng.uniform(0,6)),float(rng.uniform(0,6)),float(rng.uniform(-10,30)),float(rng.uniform(-10,30))],levels=rng.integers(0,13,15).tolist(),kind='prior_finish_holdout'))
assert len(cases)==483
# Select worst area samples plus deterministic coverage of prior trajectories.
indices=set(sorted(range(483),key=lambda i:prev['rows'][i]['minArea'])[:24])
indices.update(range(0,483,13))
indices.update([0,6,12])
# Separate expanded poses: deliberate interpolation paths, sampled only.
extra=[]
for t in np.linspace(0,1,13):
 for lv in (0,12):
  extra.append(dict(pose=[3.,3.,float(45*t),float(-15*t)],levels=[lv]*15,kind='expanded_flex'))
  extra.append(dict(pose=[float(3-6*t),float(3+5*t),float(25*t),float(40*t)],levels=[lv]*15,kind='expanded_asymmetric'))
grid=[cases[i] for i in sorted(indices)]+extra
nold=len(indices)
# Cache reference poses and actual V4 baseline at selected states, with
# same coordinate frame as the prior BVH checks.
def snap():
 p=ev(o);bp=ev(body);bt=tree(bp,BF)
 return p,nrm(p),rotmaps(),bt
baseline=[]
for i,c in enumerate(grid):
 state(c);p,n,R,bt=snap()
 # V4 shape delta stored in float32; calibrate using actual evaluation.
 q=p+np.einsum('vij,vj->vi',R,d4)
 sp=pairs(q,F);gp=set(tree(q,F).overlap(bt))
 baseline.append((p,n,R,bt,sp,gp,q))
 print('GRID_CAPTURE',i,flush=True) if i%40==0 else None
cal=0.
for i in range(0,len(grid),max(1,len(grid)//12)):
 state(grid[i]);apply(d4);p=ev(o);cal=max(cal,float(np.max(abs(p-baseline[i][6]))));apply(np.zeros_like(d4))
assert cal<5e-6
# Verify V4's previous nominal no-contact result in this proxy; expanded
# overlap identities are only used for search. Actual check follows.
assert all(not x[4] and not x[5] for x in baseline[:nold])
# Vectorized triangle-area and orientation computation on affected faces.
Ps=np.stack([x[0] for x in baseline]);Rs=np.stack([x[2] for x in baseline])
N=np.stack([x[1] for x in baseline]);D=np.linalg.norm(N,axis=2)
v4Metric=metrics(P+d4)
def fastquality(delta):
 qs=Ps+np.einsum('svij,vj->svi',Rs,delta)
 m=np.cross(qs[:,F[:,1]]-qs[:,F[:,0]],qs[:,F[:,2]]-qs[:,F[:,0]])
 rat=np.linalg.norm(m,axis=2)/np.maximum(D,1e-20)
 rat[D<1e-10]=1.
 dots=np.sum(m*N,axis=2)
 return qs,rat,dots
_,r4,dt4=fastquality(d4)
print('V4_RESERVE',json.dumps(dict(oldSamples=nold,expanded=len(extra),oldMin=float(r4[:nold].min()),expandedMin=float(r4[nold:].min()),expandedContactCases=sum(bool(x[4] or x[5]) for x in baseline[nold:]),worstTriangle=int(np.unravel_index(np.argmin(r4[:nold]),r4[:nold].shape)[1]),calibrationMaxErrorM=cal)),flush=True)
# Constrained local coordinate search, with a predeclared 0.45 reserve gate.
# Test both unmodified V3 and V4 as distinct comparators.
N0=nrm(P)
support=np.flatnonzero(ring<=2)
ff=np.flatnonzero(np.any(np.isin(F,support),axis=1));LF=F[ff]
LP=np.concatenate((P[None,:,:],Ps));LR=np.concatenate((np.broadcast_to(np.eye(3),(1,len(P),3,3)),Rs))
LN=np.cross(LP[:,LF[:,1]]-LP[:,LF[:,0]],LP[:,LF[:,2]]-LP[:,LF[:,0]])
LD=np.linalg.norm(LN,axis=2);assert LD.min()>1e-10
LE=(np.sum((LP[:,LF[:,1]]-LP[:,LF[:,0]])**2,axis=2)+np.sum((LP[:,LF[:,2]]-LP[:,LF[:,1]])**2,axis=2)+np.sum((LP[:,LF[:,0]]-LP[:,LF[:,2]])**2,axis=2))
LQ=2*math.sqrt(3)*LD/LE
outer=np.ones(len(P),bool);outer[support]=False
def assess(d):
 q=LP+np.einsum('svij,vj->svi',LR,d)
 e=q[:,LF[:,1]]-q[:,LF[:,0]];f=q[:,LF[:,2]]-q[:,LF[:,0]];m=np.cross(e,f)
 D1=np.linalg.norm(m,axis=2);rat=D1/LD;dots=(m*LN).sum(2)
 qual=2*math.sqrt(3)*D1/np.maximum(np.sum(e*e,2)+np.sum(f*f,2)+np.sum((e-f)**2,2),1e-20)
 met=metrics(P+d);mm=float(np.linalg.norm(d,axis=1).max()*1000)
 floor=float(rat.min());shape=float((qual/np.maximum(LQ,1e-20)).min())
 feasible=bool(mm<=8 and met['minAngle']>=100 and met['turnEnergy']<=94537.10042490411*.4 and np.all(dots>0))
 return dict(**met,maxMm=mm,minArea=floor,minShapeRatio=shape,feasible=feasible),rat
def objective(m):
 return (m['minArea'],m['minShapeRatio'],-m['turnEnergy'])
def coll(d):
 qs,rat,dots=fastquality(d)
 if pairs(P+d,F):return None
 rows=[]
 for i,(_,_,_,bt,osp,ogp,_) in enumerate(baseline):
  sp=pairs(qs[i],F);gp=set(tree(qs[i],F).overlap(bt))
  rows.append(dict(index=i,selfPairs=len(sp),bodyPairs=len(gp),addedSelf=len(sp-osp),addedBody=len(gp-ogp)))
  if sp-osp or gp-ogp or (i<nold and (sp or gp)):break
 return rows
# Start from distinct acceptable shapes; never alter vertices outside two rings.
starts=[('xy4',candidate(.12,4,'xy',0)),('up5',candidate(.12,5,'up',0)),('v4',d4.copy()),('blend85',(d4*.85).astype(np.float32))]
print('LOCAL_SUPPORT',len(support),len(ff),flush=True)
rows=[];passing=[];evals=0
for name,d0 in starts:
 d=d0.copy();m,rat=assess(d);assert m['feasible'];initial=m.copy();trace=[]
 for step in (.00055,.00030,.00015,.000075):
  for sweep in range(10):
   # Focus on the actual weak triangles, plus their immediate neighbors.
   weakest=np.unique(np.argsort(rat.min(0))[:5]);verts=np.unique(LF[weakest]);verts=np.intersect1d(verts,support)
   best=objective(m);chosen=None
   for v in verts:
    for ax in range(3):
     for sign in (-1,1):
      t=d.copy();t[v,ax]+=step*sign;mt,rt=assess(t);evals+=1
      if mt['feasible'] and objective(mt)>best:best=objective(mt);chosen=(t,mt,rt,int(v),ax,sign)
   if chosen is None:break
   d,m,rat,v,ax,sgn=chosen;trace.append(dict(step=step,v=v,axis=ax,sign=sgn,**m))
   # Retain collision-safe improvements, not merely the final maximum.
   if m['minArea']>=.45 and m['minShapeRatio']>=.30:
    rr=coll(d)
    if rr and len(rr)==len(grid) and not any(x['addedSelf'] or x['addedBody'] or (x['index']<nold and (x['selfPairs'] or x['bodyPairs'])) for x in rr):
     passing.append((objective(m),name,d.copy(),m.copy(),rr))
  print('LOCAL_STEP',name,step,m['minArea'],m['minAngle'],len(passing),flush=True)
 rows.append(dict(start=name,initial=initial,final=m,trace=trace))
assert evals>0
passing.sort(key=lambda x:x[0],reverse=True)
out.mkdir()
if passing:np.save(out/'best-delta.npy',passing[0][2])
report=dict(status='PROBE_ONLY',sourceSha256=pin,v4Sha256=sha(v4path),oldSampleIndices=sorted(indices),expandedCases=extra,calibrationMaxErrorM=cal,searchSupport=len(support),affectedFaces=len(ff),evaluations=evals,passing=len(passing),best=dict(start=passing[0][1],**passing[0][3]) if passing else None,bestChecks=passing[0][4] if passing else [],rows=rows,limits=['Discrete linear skinning proxy only','Shape ratio compares triangle mean ratio against V3','Actual author grid and independent export required'])
(out/'results.json').write_text(json.dumps(report,indent=2,allow_nan=False),encoding='utf-8')
print('LOCAL_RESERVE',json.dumps({k:v for k,v in report.items() if k not in ('rows','expandedCases','oldSampleIndices','bestChecks')}),flush=True)
