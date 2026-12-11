"""Research-only mirrored mouth patch correspondence. Never saves a model."""
import bpy,numpy as np,hashlib,json,itertools
from pathlib import Path
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from mathutils.kdtree import KDTree
from collections import defaultdict
root=Path.cwd()/'.bodyforge-qa/reference-canon'
src=root/'reference-garment-hem-finish-run01/BODYFORGE_REFERENCE_GARMENT_HEM_FINISH.blend'
pin='be467131769ebf1b7812c349444fb7d1d9ad3a1e1a15ab9950dffc7d3317e6e9'
assert hashlib.sha256(src.read_bytes()).hexdigest()==pin
out=root/'mouth-mirror-local-actual-20261211.json';assert not out.exists()
d=json.loads((root/'facial-contact-diagnosis-20261211.json').read_text(encoding='utf-8'));assert d['sourceSha256']==pin
mouth=next(c for c in d['clusters'] if c['pairs']==8);ids=set(mouth['vertices'])
bpy.ops.wm.open_mainfile(filepath=str(src),load_ui=False,use_scripts=False)
o=bpy.data.objects['BF_Reference_FullBody_DRAFT'];P=np.array([v.co[:] for v in o.data.shape_keys.key_blocks['Basis'].data],np.float64)
o.data.calc_loop_triangles();F=np.array([t.vertices[:] for t in o.data.loop_triangles]);E=np.array([e.vertices[:] for e in o.data.edges]);adj=defaultdict(set)
for a,b in E:adj[int(a)].add(int(b));adj[int(b)].add(int(a))
def pairs(p,f):
 t=BVHTree.FromPolygons(p.tolist(),f.tolist(),all_triangles=True);return {(a,b) for a,b in t.overlap(t) if a<b and not np.any(f[a,:,None]==f[b,None,:])}
mirror=lambda x:x*np.array([-1.,1.,1.])
kd=KDTree(len(P))
for i,p in enumerate(P):kd.insert(Vector(p),i)
kd.balance()
support=set(ids)
for _ in range(2):support|={j for i in support for j in adj[i]}
# Use mesh graph degrees, actual edges and face consistency; do not treat
# nearest reflection as a verified vertex map. Distances are capped at 0.7 mm.
cands={}
for i in support:
 cands[i]=[(int(j),float(dist)) for loc,j,dist in kd.find_range(Vector(mirror(P[i])),.0007) if P[j,0]<0 and len(adj[i])==len(adj[j])]
 cands[i].sort(key=lambda x:x[1])
if any(not c for c in cands.values()):
 print('MIRROR_NOT_FULL_COVERAGE',sum(not c for c in cands.values()),len(support),flush=True)
# Match induced edges and nonedges in two rings. This is a bounded CSP;
# stop after 100k explored assignments. No mapping inferred if none.
assigned={};used=set();best=None;solutions=0;nodes=0;limit=100000
def possible(i):
 return [(j,d) for j,d in cands[i] if j not in used and all((k in adj[i])==(v in adj[j]) for k,v in assigned.items())]
def dfs(cost):
 global nodes,best,solutions
 if nodes>=limit:return
 nodes+=1
 if best is not None and cost>best[0]+1e-14:return
 if len(assigned)==len(support):
  solutions+=1;best=(cost,dict(assigned));return
 free=[(i,possible(i)) for i in support-assigned.keys()]
 i,opts=min(free,key=lambda x:(len(x[1]),-len(adj[x[0]]),x[0]))
 for j,d in opts:
  assigned[i]=j;used.add(j);dfs(cost+d*d);used.remove(j);del assigned[i]
if all(cands.values()):dfs(0.)
report=dict(status='PROBE_ONLY',sourceSha256=pin,supportVertices=len(support),coveredVertices=sum(bool(x) for x in cands.values()),nodes=nodes,nodeLimit=limit,solutions=solutions,bijectionFound=best is not None,limits=['No scene saved','Local graph match is not a guarantee of artistic symmetry'])
if best:
 mp=best[1];ff={tuple(sorted(f)) for f in F};localFaces=[f for f in F if all(int(v) in support for v in f)];faceExact=all(tuple(sorted(mp[int(v)] for v in f)) in ff for f in localFaces)
 report.update(faceCorrespondenceExact=faceExact,mappedFaces=len(localFaces),maxMirrorMm=max(np.linalg.norm(P[i]-mirror(P[j]))*1000 for i,j in mp.items()))
 poly={tuple(sorted(p.vertices)) for p in o.data.polygons}
 localPolys=[tuple(p.vertices) for p in o.data.polygons if all(int(v) in support for v in p.vertices)]
 polyExact=all(tuple(sorted(mp[int(v)] for v in f)) in poly for f in localPolys)
 report.update(polygonCorrespondenceExact=polyExact,mappedPolygons=len(localPolys))
 # Keep all other facial geometry exact. Evaluate actual rest triangle overlaps.
 if polyExact:
  fm=np.all(P[F,2]>1.45,axis=1);LF=F[fm];raw=pairs(P,LF);N=np.cross(P[F[:,1]]-P[F[:,0]],P[F[:,2]]-P[F[:,0]]);D=np.linalg.norm(N,axis=1);valid=D>1e-10
  mouthPairs={x for x in raw if np.mean(P[LF[list(x)],2])<1.53}
  ring={i:0 for i in ids}
  for k in (1,2):
   for i in list(ring):
    if ring[i]==k-1:
     for j in adj[i]:
      if j not in ring:ring[j]=k
  rows=[]
  for radius in (0,1,2):
   for strength in (.25,.5,.75,1.):
    q=P.copy()
    for i,j in mp.items():
     if ring[i]<=radius:q[i]+=strength*((radius+1-ring[i])/(radius+1))**2*(mirror(P[j])-P[i])
    sp=pairs(q,LF);m=np.cross(q[F[:,1]]-q[F[:,0]],q[F[:,2]]-q[F[:,0]]);ratio=np.linalg.norm(m[valid],axis=1)/D[valid]
    r=dict(radius=radius,strength=strength,remainingMouth=len(sp&mouthPairs),newPairs=len(sp-raw),removedPairs=len(raw-sp),minArea=float(ratio.min()),flips=int(((m*N).sum(1)<0).sum()),maxMm=float(np.linalg.norm(q-P,axis=1).max()*1000))
    rows.append(r)
  report['rows']=rows
assert best and report['polygonCorrespondenceExact']
# Freeze the radius/strength selected by the independent rest-only probe.
q=P.copy()
for i,j in mp.items():
 if ring[i]<=1:q[i]+=.75*((2-ring[i])/2)**2*(mirror(P[j])-P[i])
base=P.astype(np.float32);Q=q.astype(np.float32);changed=np.any(Q!=base,axis=1)
assert np.all(P[changed,2]>1.48) and np.linalg.norm(Q-P,axis=1).max()<.0001
orig={k.name:np.array([v.co[:] for v in k.data],np.float32) for k in o.data.shape_keys.key_blocks}
assert all(np.array_equal(a[changed],base[changed]) for a in orig.values())
new={k:a.copy() for k,a in orig.items()}
for a in new.values():a[changed]=Q[changed]
assert all(np.array_equal(a-base,new[k]-Q) for k,a in orig.items())
rig=bpy.data.objects['BF_Reference_Rig_DRAFT'];cloth=bpy.data.objects['BF_Reference_ShortTrunks_DRAFT']
def ev(x,world=False):
 e=x.evaluated_get(bpy.context.evaluated_depsgraph_get());m=e.to_mesh();a=np.array([(e.matrix_world@v.co if world else v.co)[:] for v in m.vertices]);e.to_mesh_clear();return a
def tri(x):
 x.data.calc_loop_triangles();return np.array([t.vertices[:] for t in x.data.loop_triangles])
CF=tri(cloth);acc=[x for x in bpy.data.objects if x.type=='MESH' and x.name.startswith('BF_Foundation_')]
AF={x.name:tri(x) for x in acc}
def tree(p,f):return BVHTree.FromPolygons(p.tolist(),f.tolist(),all_triangles=True)
def apply(vals):
 for k,a in vals.items():o.data.shape_keys.key_blocks[k].data.foreach_set('co',a.ravel())
 o.data.update();bpy.context.view_layer.update()
def snap():
 p=ev(o);c=ev(cloth);head=F[np.all(P[F,2]>1.45,axis=1)]
 t=tree(ev(o,True),head)
 return p,c,pairs(p,F),set(tree(p,F).overlap(tree(c,CF))),{x.name:set(t.overlap(tree(ev(x,True),AF[x.name]))) for x in acc}
from mathutils import Quaternion
head=rig.pose.bones['head'];rest=head.matrix_basis.copy();mode=head.rotation_mode
def state(fr,degrees):
 bpy.context.scene.frame_set(fr);head.matrix_basis=rest;head.rotation_mode='QUATERNION'
 axis=head.bone.matrix_local.to_quaternion().inverted()@Vector((0,0,1))
 head.rotation_quaternion=head.rotation_quaternion@Quaternion(axis,np.deg2rad(degrees));bpy.context.view_layer.update()
cases=[(fr,0) for fr in range(1,14)]+[(fr,ang) for fr in (1,7,13) for ang in (-10,10)]
# Explicit geometric support is the diagnostic two-ring mouth patch,
# not a height half-space which also includes neck and torso.
mouth_faces=np.any(np.isin(F,list(support)),axis=1)
assert np.all(P[F[mouth_faces],2]>.148+1.3) and np.all(P[F[mouth_faces],2]<1.53)
raw=pairs(P,F)
assert sum(mouth_faces[a] or mouth_faces[b] for a,b in raw)==8
rows=[]
for fr,ang in cases:
 state(fr,ang);apply(orig);p,c,sp,gp,ap=snap()
 # Head rotation can change the measured baseline contact count.
 # Require zero contacts in the mouth region and exact preservation of
 # every non-mouth pair; never force the baseline count to equal rest.
 mpairs={x for x in sp if mouth_faces[x[0]] or mouth_faces[x[1]]}
 apply(new);p2,c2,s2,g2,a2=snap()
 remaining={x for x in s2 if mouth_faces[x[0]] or mouth_faces[x[1]]}
 ok=not remaining and s2==sp-mpairs and gp==g2 and ap==a2 and np.array_equal(p2[~changed],p[~changed]) and np.array_equal(c,c2)
 print('MOUTH_STATE',fr,ang,len(sp),len(mpairs),len(s2),len(remaining),bool(ok),flush=True)
 rows.append(dict(frame=fr,headYaw=ang,oldBodyPairs=len(sp),newBodyPairs=len(s2),oldMouthPairs=len(mpairs),newMouthPairs=len(remaining),newPairIds=len(s2-sp),clothPairsExact=gp==g2,accessoryPairsExact=ap==a2,protectedCoordinatesExact=np.array_equal(p2[~changed],p[~changed]),passed=bool(ok)))
apply(orig);head.rotation_mode=mode;head.matrix_basis=rest
report=dict(status='ACTUAL_PROBE_ONLY',sourceSha256=pin,polygonCorrespondenceExact=True,localMouthScopeTriangles=int(mouth_faces.sum()),changedVertices=int(changed.sum()),maxMm=float(np.linalg.norm(Q-P,axis=1).max()*1000),morphDeltasExact=True,cases=len(rows),passing=sum(x['passed'] for x in rows),rows=rows,limits=['No scene saved','Head yaw only; no facial expression animation','Mouth correction requires visual and export readback'])
out.write_text(json.dumps(report,indent=2,allow_nan=False),encoding='utf-8')
if report['passing']==len(rows):
 deltaPath=root/'mouth-mirror-local-actual-delta-20261211.npy';assert not deltaPath.exists();np.save(deltaPath,(Q-base))
print('MOUTH_ACTUAL',json.dumps({k:v for k,v in report.items() if k!='rows'}),flush=True)
