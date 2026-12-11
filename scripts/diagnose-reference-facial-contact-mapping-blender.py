"""Read-only facial contact mapping, including mirrored-neighbor evidence.
Nearest mirrored points are diagnostic only; not an authority to edit likeness.
"""
import bpy,numpy as np,hashlib,json
from pathlib import Path
from collections import defaultdict,Counter
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from mathutils.kdtree import KDTree
root=Path.cwd()/'.bodyforge-qa/reference-canon'
src=root/'reference-garment-hem-finish-run01/BODYFORGE_REFERENCE_GARMENT_HEM_FINISH.blend'
pin='be467131769ebf1b7812c349444fb7d1d9ad3a1e1a15ab9950dffc7d3317e6e9'
assert hashlib.sha256(src.read_bytes()).hexdigest()==pin
out=root/'facial-contact-diagnosis-20261211.json';assert not out.exists()
bpy.ops.wm.open_mainfile(filepath=str(src),load_ui=False,use_scripts=False)
o=bpy.data.objects['BF_Reference_FullBody_DRAFT']
P=np.array([v.co[:] for v in o.data.shape_keys.key_blocks['Basis'].data],np.float64)
o.data.calc_loop_triangles();F=np.array([t.vertices[:] for t in o.data.loop_triangles])
T=BVHTree.FromPolygons(P.tolist(),F.tolist(),all_triangles=True)
contacts={(a,b) for a,b in T.overlap(T) if a<b and not np.any(F[a,:,None]==F[b,None,:])}
assert len(contacts)==23 and all(P[F[list(ab)],2].min()>1.48 for ab in contacts)
adj=defaultdict(set)
for a,b in contacts:adj[a].add(b);adj[b].add(a)
pending=set(adj);groups=[]
while pending:
 a=pending.pop();stack=[a];g={a}
 while stack:
  for j in adj[stack.pop()]:
   if j not in g:g.add(j);pending.discard(j);stack.append(j)
 groups.append(sorted(g))
E=np.array([e.vertices[:] for e in o.data.edges]);graph=defaultdict(set)
for a,b in E:graph[int(a)].add(int(b));graph[int(b)].add(int(a))
N=np.cross(P[F[:,1]]-P[F[:,0]],P[F[:,2]]-P[F[:,0]]);D=np.linalg.norm(N,axis=1);U=N/np.maximum(D[:,None],1e-20)
ee=(np.sum((P[F[:,1]]-P[F[:,0]])**2,1)+np.sum((P[F[:,2]]-P[F[:,1]])**2,1)+np.sum((P[F[:,0]]-P[F[:,2]])**2,1))
Q=2*np.sqrt(3)*D/np.maximum(ee,1e-20)
edgefaces=defaultdict(list)
for i,f in enumerate(F):
 for j in range(3):edgefaces[tuple(sorted((int(f[j]),int(f[(j+1)%3]))))].append(i)
def mirror(p):return p*np.array([-1.,1.,1.])
kd=KDTree(len(P))
for i,p in enumerate(P):kd.insert(Vector(p),i)
kd.balance()
def m(i):
 v,j,d=kd.find(Vector(mirror(P[i])));return int(j),float(d)
def matched(i):
 j,d=m(i);return j,d,m(j)[0]==i
rows=[]
for g in sorted(groups,key=lambda g:-len(g)):
 ids=sorted({int(v) for i in g for v in F[i]});support=set(ids)
 for _ in range(2):support|={j for i in support for j in graph[i]}
 fs=np.flatnonzero(np.any(np.isin(F,list(support)),axis=1))
 matched_rows=[(i,*matched(i)) for i in ids]
 fold=[]
 for edge,ff in edgefaces.items():
  if len(ff)==2 and any(i in g for i in ff):
   dot=float(U[ff[0]]@U[ff[1]])
   if dot<-.3:fold.append(dict(edge=edge,faces=ff,dot=dot))
 local=set(support);deltas={}
 for k in o.data.shape_keys.key_blocks:
  a=np.array([v.co[:] for v in k.data],np.float64)
  deltas[k.name]=float(np.linalg.norm(a[list(local)]-P[list(local)],axis=1).max()*1000)
 rr=dict(triangleIds=g,pairs=sum(len(adj[i]) for i in g)//2,vertices=ids,center=P[ids].mean(0).tolist(),bounds=[P[ids].min(0).tolist(),P[ids].max(0).tolist()],minTriangleShape=float(Q[g].min()),localMinTriangleShape=float(Q[fs].min()),sharpAdjacentEdges=fold,mirrorMutualCount=sum(x[3] for x in matched_rows),mirrorDistanceMm=[float(x[2]*1000) for x in matched_rows],mirrorRows=[dict(vertex=i,opposite=j,distanceMm=d*1000,mutual=mu) for i,j,d,mu in matched_rows],localMaxMorphMm=max(deltas.values()))
 rows.append(rr);print('FACE_CLUSTER',json.dumps({k:v for k,v in rr.items() if k not in ('vertices','triangleIds','mirrorRows','sharpAdjacentEdges','mirrorDistanceMm')}),flush=True)
acc=[]
for a in bpy.data.objects:
 if a.type=='MESH' and a.name.startswith('BF_Foundation_'):
  p=np.array([(o.matrix_world.inverted()@a.matrix_world@v.co)[:] for v in a.data.vertices])
  acc.append(dict(name=a.name,bounds=[p.min(0).tolist(),p.max(0).tolist()]))
report=dict(status='READ_ONLY',sourceSha256=pin,contactPairs=len(contacts),clusters=rows,accessoryBounds=acc,limits=['Mirror nearest-neighbor is not topological correspondence','No changes to facial geometry or scene','Sharp fold and triangle shape are geometric proxies, not artistic judgement'])
out.write_text(json.dumps(report,indent=2,allow_nan=False),encoding='utf-8')
assert hashlib.sha256(src.read_bytes()).hexdigest()==pin
print('FACE_DIAG_PASS',len(rows),flush=True)
