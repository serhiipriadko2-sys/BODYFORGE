"""Find minimal inner-hem topology cut; no mesh authoring."""
import bpy,numpy as np,hashlib,json,itertools
from pathlib import Path
from collections import defaultdict,deque
root=Path.cwd()/'.bodyforge-qa/reference-canon'
src=root/'reference-foot-repair-run01/BODYFORGE_REFERENCE_FOOT_REPAIR.blend'
pin='3c9e0b0ef0db3c140d17d49edddd0c3d5316d7a1b059c987299d4e5eb4cc22fc';assert hashlib.sha256(src.read_bytes()).hexdigest()==pin
out=root/'garment-seam-cut-v3-20261211';assert not out.exists()
diag=root/'garment-seam-diagnosis-20261211'
data=np.load(diag/'mesh-states.npz',allow_pickle=False);P,F,PI=[data[k] for k in ('rest','triangles','polygonIds')]
D=json.loads((diag/'diagnosis.json').read_text(encoding='utf-8'));assert D['sourceSha256']==pin
bpy.ops.wm.open_mainfile(filepath=str(src),load_ui=False,use_scripts=False);o=bpy.data.objects['BF_Reference_ShortTrunks_DRAFT']
polys=[tuple(p.vertices) for p in o.data.polygons]
edges=lambda f:[tuple(sorted((a,b))) for a,b in zip(f,f[1:]+f[:1])]
ef=defaultdict(list)
for i,f in enumerate(polys):
 for e in edges(f):ef[e].append(i)
boundary={e for e,f in ef.items() if len(f)==1}
adj=defaultdict(set)
for e,ff in ef.items():
 if len(ff)==2:a,b=ff;adj[a].add(b);adj[b].add(a)
hem={ff[0] for e,ff in ef.items() if e in boundary and max(P[list(e),2])<.77}
dist=np.full(len(polys),99);dist[list(hem)]=0
for k in range(1,8):
 for i in np.flatnonzero(dist==k-1):
  for j in adj[i]:
   if dist[j]==99:dist[j]=k
# Pair-level contact graph; all 33 poses, including the problematic 6-degree stance.
conflicts={tuple(sorted((int(PI[a]),int(PI[b])))) for row in D['states'] for a,b in row['selfPairs']}
forced={int(PI[a]) for row in D['states'] for a,b in row['bodyPairs']}
hold=json.loads((root/'garment-seam-cut-holdout-20261211/results.json').read_text(encoding='utf-8'));assert hold['sourceSha256']==pin
conflicts|={tuple(sorted((int(PI[a]),int(PI[b])))) for row in hold['rows'] for a,b in row['retainedSelf']}
forced|={int(PI[a]) for row in hold['rows'] for a,b in row['retainedBody']}
hold2=json.loads((root/'garment-seam-cut-v2-holdout-20261211/results.json').read_text(encoding='utf-8'));assert hold2['sourceSha256']==pin
conflicts|={tuple(sorted((int(PI[a]),int(PI[b])))) for row in hold2['rows'] for a,b in row['retainedSelf']}
forced|={int(PI[a]) for row in hold2['rows'] for a,b in row['retainedBody']}
target=sorted(forced|{i for ab in conflicts for i in ab})
def area(i):
 q=P[F[PI==i]];return float(np.linalg.norm(np.cross(q[:,1]-q[:,0],q[:,2]-q[:,0]),axis=1).sum()*.5)
area_all=sum(area(i) for i in range(len(polys)))
info=[]
for i in target:
 q=P[list(polys[i])];info.append(dict(polygon=i,forced=i in forced,hemDistance=int(dist[i]),bounds=[q.min(0).tolist(),q.max(0).tolist()],areaMm2=area(i)*1e6))
print('CUT_TARGET',json.dumps(info),flush=True)
# Bounded local pattern alteration: allow only polygons wholly inside the
# declared inner hem patch, never cut the waist or outer thigh.
allowed={i for i,f in enumerate(polys) if dist[i]<=2 and np.max(np.abs(P[list(f),0]))<=.045 and np.max(P[list(f),2])<=.785}
print('CUT_ALLOWED',len(allowed),'forcedOut',sorted(forced-allowed),'uncoveredEdges',[x for x in conflicts if not set(x)&allowed],flush=True)
def components(adj):
 pending=set(adj);groups=[]
 while pending:
  k=pending.pop();stack=[k];g={k}
  while stack:
   for j in adj[stack.pop()]:
    if j not in g:g.add(j);pending.discard(j);stack.append(j)
  groups.append(g)
 return groups
def topology(cut):
 # Preserve connected orientable garment with three simple boundary loops.
 count=defaultdict(int);va=defaultdict(set);vfs=defaultdict(list)
 for i,f in enumerate(polys):
  if i in cut:continue
  for a,b in edges(f):count[a,b]+=1;va[a].add(b);va[b].add(a)
  for v in f:vfs[v].append(i)
 if not count or max(count.values())>2:return None
 bd=defaultdict(set)
 for (a,b),c in count.items():
  if c==1:bd[a].add(b);bd[b].add(a)
 if any(len(x)!=2 for x in bd.values()):return None
 loops=components(bd)
 if len(loops)!=3 or len(components(va))!=1:return None
 euler=len(va)-len(count)+(len(polys)-len(cut))
 if euler!=-1:return None
 # At each vertex, the retained incident faces must be one fan.
 for v,ff in vfs.items():
  seen={ff[0]};stack=[ff[0]]
  while stack:
   i=stack.pop()
   for e in edges(polys[i]):
    if v in e:
     for j in ef[e]:
      if j not in cut and j not in seen:seen.add(j);stack.append(j)
  if len(seen)!=len(ff):return None
 return dict(vertices=len(va),polygons=len(polys)-len(cut),boundarySizes=sorted(map(len,loops)),euler=euler,removedVertices=sorted(set(range(len(P)))-set(va)))
best=None;tested=0;valid=0
# Enumerate minimal contact covers, then connect cuts to the existing hems.
# Never add unrelated holes. Candidate area is the ranking objective.
if forced<=allowed:
 optional=sorted(set(target)-forced)
 for mask in range(1<<len(optional)):
  cut=set(forced)|{v for i,v in enumerate(optional) if mask>>i&1}
  if not cut<=allowed or any(not set(ab)&cut for ab in conflicts):continue
  # Add shortest local routes to a hem only if a chosen face is interior.
  for i in list(cut):
   j=i
   while dist[j]>0:
    near=[k for k in adj[j] if k in allowed and dist[k]<dist[j]]
    if not near:break
    j=min(near,key=area);cut.add(j)
  tested+=1
  ar=sum(area(i) for i in cut)
  if best and ar>=best[0]:continue
  top=topology(cut)
  if not top or ar/area_all>.01:continue
  valid+=1;best=(ar,cut,top)
  print('CUT_BEST',len(cut),ar/area_all,top,flush=True)
out.mkdir()
report=dict(status='HEM_CUT_PROBE_ONLY',sourceSha256=pin,contactPolygons=info,forced=sorted(forced),allowed=sorted(allowed),tested=tested,validImproving=valid,best=dict(removedPolygons=sorted(best[1]),areaFraction=best[0]/area_all,topology=best[2]) if best else None,limits=['No geometry or production changes','Polygon deletion alone is not visual acceptance','All covered contact pairs must be verified on rebuilt mesh'])
(out/'results.json').write_text(json.dumps(report,indent=2),encoding='utf-8')
print('CUT_COMPLETE',json.dumps({k:v for k,v in report.items() if k not in ('contactPolygons','allowed')}),flush=True)
