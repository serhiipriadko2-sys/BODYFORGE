"""Read-only diagnosis of the V3 hem boundary chains."""
import bpy,numpy as np,hashlib,json
from pathlib import Path
from collections import defaultdict
root=Path.cwd()/'.bodyforge-qa/reference-canon'
src=root/'reference-garment-hem-run01/BODYFORGE_REFERENCE_GARMENT_HEM.blend'
old=root/'reference-foot-repair-run01/BODYFORGE_REFERENCE_FOOT_REPAIR.blend'
pin='0d8d562c92abcc1b82b903a69cbde8f15e53fbb80e25ccc35a7133b5af243b72'
sha=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
assert sha(src)==pin
r=json.loads((src.parent/'receipt.json').read_text(encoding='utf-8'));assert sha(old)==r['sourceSha256']
vi=np.array(r['vertexOldIds'])
def load(p):
 bpy.ops.wm.open_mainfile(filepath=str(p),load_ui=False,use_scripts=False)
 return bpy.data.objects['BF_Reference_ShortTrunks_DRAFT']
def boundary(o):
 counts=defaultdict(int)
 for p in o.data.polygons:
  v=tuple(p.vertices)
  for a,b in zip(v,v[1:]+v[:1]):counts[tuple(sorted((a,b)))]+=1
 return {e for e,n in counts.items() if n==1}
o=load(old);orig=boundary(o)
o=load(src);P=np.array([v.co[:] for v in o.data.shape_keys.key_blocks['Basis'].data],np.float64)
bd=boundary(o);new={e for e in bd if tuple(sorted(vi[list(e)])) not in orig}
adj=defaultdict(set)
for a,b in bd:adj[a].add(b);adj[b].add(a)
assert all(len(x)==2 for x in adj.values())
chains=defaultdict(set)
for a,b in new:chains[a].add(b);chains[b].add(a)
pending=set(chains);groups=[]
while pending:
 a=pending.pop();stack=[a];g={a}
 while stack:
  for j in chains[stack.pop()]:
   if j not in g:g.add(j);pending.discard(j);stack.append(j)
 end=sorted(i for i in g if len(chains[i])==1);assert len(end)==2
 path=[end[0]]
 while path[-1]!=end[1]:path.append(next(j for j in chains[path[-1]] if j not in path))
 groups.append(path)
def angle(i):
 a,b=sorted(adj[i]);u=P[a]-P[i];v=P[b]-P[i]
 return float(np.degrees(np.arccos(np.clip(np.dot(u,v)/np.linalg.norm(u)/np.linalg.norm(v),-1,1))))
rows=[]
for g in groups:
 path=[next(j for j in adj[g[0]] if j!=g[1])]+g+[next(j for j in adj[g[-1]] if j!=g[-2])]
 row=dict(chain=g,extended=path,vertices=[dict(id=i,oldId=int(vi[i]),xyz=P[i].tolist(),angle=angle(i)) for i in path]);rows.append(row)
 print('CHAIN',json.dumps(row),flush=True)
out=root/'garment-hem-finish-diagnosis-20261211.json';assert not out.exists()
out.write_text(json.dumps(dict(status='READ_ONLY',sourceSha256=pin,chains=rows,newEdges=len(new)),indent=2),encoding='utf-8')
print('BOUNDARY_CHAIN_PASS',len(new),flush=True)
