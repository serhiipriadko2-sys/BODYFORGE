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
out=root/'garment-hem-finish-probe-20261211';assert not out.exists()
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
baseMetric=metrics(P);print('BASE_ANGLE',baseMetric,'localVertices',len(ids),flush=True)
cases=hold['rows']
# Freeze a broad, high-risk search subset of old samples. Hold remaining
# cases out of selection, then verify every actual pose on authored mesh.
indices=[i for i,c in enumerate(cases) if c['kind'] in ('exploratory','new_trajectory','final_random','unseen_random') and (i%4==0)]
indices+= [i for i,c in enumerate(cases) if c['kind']=='growth' and c['levels'][0] in (0,6,12)]
indices+= [i for i,c in enumerate(cases) if c['kind']=='dense' and i%19==0]
indices=sorted(set(indices));baseline=[]
for i in indices:
 state(cases[i]);p=ev(o);bp=ev(body);assert not pairs(p,F) and not tree(p,F).overlap(tree(bp,BF))
 baseline.append((i,p,nrm(p),rotmaps(),tree(bp,BF)))
# Direct calibration with a deterministic nonzero delta.
rng=np.random.default_rng(42);test=np.zeros_like(orig['Basis']);test[ids]=rng.normal(0,.0007,(len(ids),3)).astype(np.float32)
err=0.
for i,p,n,R,bt in baseline[::max(1,len(baseline)//8)]:
 state(cases[i]);apply(test);pred=p+np.einsum('vij,vj->vi',R,test)
 err=max(err,float(np.max(abs(ev(o)-pred))))
 apply(np.zeros_like(test))
assert err<5e-6,err
print('PROXY_CALIBRATED',err,len(indices),flush=True)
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
N=nrm(P);rows=[];valid=[]
for mode in ('mid','arc','up','xy'):
 for it in (1,2,4,8):
  for strength in (.2,.4,.6):
   for support in (0,1,2):
    delta=candidate(strength,it,mode,support);q=P+delta;met=metrics(q)
    mm=float(np.linalg.norm(delta,axis=1).max()*1000);co,fl,ar=quality(N,nrm(q))
    row=dict(mode=mode,iterations=it,strength=strength,support=support,maxMm=mm,restMinArea=ar,restCollapse=co,restFlips=fl,**met,checks=[])
    rows.append(row)
    if mm>8 or co or fl or pairs(q,F) or met['minAngle']<=baseMetric['minAngle']+3 or met['turnEnergy']>=baseMetric['turnEnergy']*.9:
     row['status']='REST_REJECT';continue
    for i,p,n,R,bt in baseline:
     pred=p+np.einsum('vij,vj->vi',R,delta);co,fl,ar=quality(n,nrm(pred))
     sp=pairs(pred,F);gp=tree(pred,F).overlap(bt)
     row['checks'].append(dict(index=i,selfPairs=len(sp),bodyPairs=len(gp),collapse=co,flips=fl,minArea=ar))
     if sp or gp or co or fl:break
    passed=len(row['checks'])==len(baseline) and not any(x['selfPairs'] or x['bodyPairs'] or x['collapse'] or x['flips'] for x in row['checks'])
    row['status']='SEARCH_PASS' if passed else 'POSE_REJECT'
    if passed:valid.append((met['turnEnergy'], -met['minAngle'], mm, len(rows)-1,delta.copy()))
print('SEARCH_COMPLETE',len(rows),len(valid),flush=True)
valid.sort(key=lambda x:x[:4]);final=[];best=None
for _,_,_,idx,delta in valid[:5]:
 apply(delta);checks=[]
 for i,c in enumerate(cases):
  state(c);p=ev(o);bp=ev(body);sp=pairs(p,F);gp=tree(p,F).overlap(tree(bp,BF))
  checks.append(dict(index=i,selfPairs=len(sp),bodyPairs=len(gp)))
  if sp or gp:break
 passed=len(checks)==len(cases) and not any(x['selfPairs'] or x['bodyPairs'] for x in checks)
 final.append(dict(row=idx,passed=passed,checks=checks));print('FINAL',idx,passed,len(checks),flush=True)
 if passed:
  best=(idx,delta);break
apply(np.zeros_like(orig['Basis']));out.mkdir()
if best:np.save(out/'best-delta.npy',best[1])
report=dict(status='PROBE_ONLY',sourceSha256=pin,baseline=baseMetric,calibrationMaxErrorM=err,searchCases=indices,configurations=len(rows),passingSearch=len(valid),bestRow=best[0] if best else None,best={k:v for k,v in rows[best[0]].items() if k!='checks'} if best else None,rows=rows,final=final,limits=['Angle improvement is geometric proxy, not visual acceptance','Calibrated linear skinning proxy is only a search filter','Full actual mesh checks do not certify continuous motion'])
(out/'results.json').write_text(json.dumps(report,indent=2,allow_nan=False),encoding='utf-8')
print('HEM_FINISH_PROBE',json.dumps({k:v for k,v in report.items() if k not in ('rows','final','searchCases')}),flush=True)
