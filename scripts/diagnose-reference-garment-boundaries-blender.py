"""Read-only seam boundary and polygon incidence diagnosis."""
import bpy,numpy as np,hashlib,json
from pathlib import Path
from collections import defaultdict,Counter
root=Path.cwd()/'.bodyforge-qa/reference-canon'
src=root/'reference-foot-repair-run01/BODYFORGE_REFERENCE_FOOT_REPAIR.blend'
pin='3c9e0b0ef0db3c140d17d49edddd0c3d5316d7a1b059c987299d4e5eb4cc22fc';assert hashlib.sha256(src.read_bytes()).hexdigest()==pin
out=root/'garment-seam-diagnosis-20261211';assert not (out/'boundaries.json').exists()
bpy.ops.wm.open_mainfile(filepath=str(src),load_ui=False,use_scripts=False)
o=bpy.data.objects['BF_Reference_ShortTrunks_DRAFT']
P=np.array([v.co[:] for v in o.data.shape_keys.key_blocks['Basis'].data],np.float64)
E=[tuple(e.vertices) for e in o.data.edges];polys=[tuple(p.vertices) for p in o.data.polygons]
alladj=defaultdict(set);edgefaces=defaultdict(list)
for u,v in E:alladj[u].add(v);alladj[v].add(u)
for i,f in enumerate(polys):
 for a,b in zip(f,f[1:]+f[:1]):edgefaces[tuple(sorted((a,b)))].append(i)
def components(adj):
 pending=set(adj);groups=[]
 while pending:
  k=pending.pop();stack=[k];g={k}
  while stack:
   for j in adj[stack.pop()]:
    if j not in g:g.add(j);pending.discard(j);stack.append(j)
  groups.append(sorted(g))
 return sorted(groups,key=lambda g:-len(g))
badj=defaultdict(set)
for (a,b),f in edgefaces.items():
 if len(f)==1:badj[a].add(b);badj[b].add(a)
groups=components(alladj);bound=components(badj)
info=lambda g:dict(count=len(g),bounds=[P[g].min(0).tolist(),P[g].max(0).tolist()])
print('COMPONENTS',json.dumps([info(g) for g in groups]),flush=True)
rows=[]
for g in bound:
 r=dict(**info(g),degrees=dict(Counter(len(badj[i]) for i in g)),center=P[g].mean(0).tolist(),innerCount=int(sum(abs(P[i,0])<.025 and .71<P[i,2]<.76 for i in g)))
 rows.append(r);print('BOUNDARY',json.dumps(r),flush=True)
diag=json.loads((out/'diagnosis.json').read_text(encoding='utf-8'));ids=diag['contactVertices']
for g in groups:
 print('CONTACT_IN_COMPONENT',len(set(g)&set(ids)),flush=True)
local=sorted({i for i in badj if abs(P[i,0])<.025 and .71<P[i,2]<.76})
print('LOCAL_BOUNDARY',len(local),flush=True)
near=[]
for i in local:
 d=np.linalg.norm(P-P[i],axis=1);d[i]=np.inf
 for j in alladj[i]:d[j]=np.inf
 j=int(np.argmin(d))
 near.append(dict(i=i,p=P[i].tolist(),nearestNonEdge=j,q=P[j].tolist(),distanceMm=float(d[j]*1000),otherBoundary=j in badj,neighbors=sorted(badj[i])))
print('LOCAL_BOUNDARY_NEIGHBORS',json.dumps(near),flush=True)
# Weight and morph differences on the closest cross-seam pairs are critical for welding.
W=np.zeros((len(P),len(o.vertex_groups)))
for v in o.data.vertices:
 for g in v.groups:W[v.index,g.group]=g.weight
deltas=np.array([[v.co[:] for v in k.data] for k in o.data.shape_keys.key_blocks])[1:]-P[None,:,:]
for x in near:
 i,j=x['i'],x['nearestNonEdge'];x['maxWeightDiff']=float(abs(W[i]-W[j]).max());x['maxMorphDiffMm']=float(np.linalg.norm(deltas[:,i]-deltas[:,j],axis=1).max()*1000)
(out/'boundaries.json').write_text(json.dumps(dict(status='READ_ONLY',sourceSha256=pin,components=[info(g) for g in groups],boundaryLoops=rows,localBoundary=near,nonmanifoldEdges=sum(len(v)>2 for v in edgefaces.values())),indent=2),encoding='utf-8')
