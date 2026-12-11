"""Test local polygon triangulations across pinned garment pose samples. No mesh save."""
import bpy,numpy as np,hashlib,json,itertools
from pathlib import Path
from collections import defaultdict
from mathutils.bvhtree import BVHTree
root=Path.cwd()/'.bodyforge-qa/reference-canon'
src=root/'reference-foot-repair-run01/BODYFORGE_REFERENCE_FOOT_REPAIR.blend'
pin='3c9e0b0ef0db3c140d17d49edddd0c3d5316d7a1b059c987299d4e5eb4cc22fc';assert hashlib.sha256(src.read_bytes()).hexdigest()==pin
out=root/'garment-seam-triangulation-20261211';assert not out.exists()
diag=root/'garment-seam-diagnosis-20261211'
data=np.load(diag/'mesh-states.npz',allow_pickle=False)
P,F,PI,poses,Bposes,BF=[data[k] for k in ('rest','triangles','polygonIds','clothStates','bodyStates','bodyTriangles')]
D=json.loads((diag/'diagnosis.json').read_text(encoding='utf-8'));assert D['sourceSha256']==pin
bpy.ops.wm.open_mainfile(filepath=str(src),load_ui=False,use_scripts=False)
o=bpy.data.objects['BF_Reference_ShortTrunks_DRAFT']
polys=[tuple(p.vertices) for p in o.data.polygons]
def tree(p,f):return BVHTree.FromPolygons(p.tolist(),f.tolist(),all_triangles=True)
def selfpairs(p,f):
 t=tree(p,f);return {(a,b) for a,b in t.overlap(t) if a<b and not np.any(f[a,:,None]==f[b,None,:])}
bt=[tree(b,BF) for b in Bposes]
def nrm(p,f):return np.cross(p[f[:,1]]-p[f[:,0]],p[f[:,2]]-p[f[:,0]])
contacts={x['polygon'] for x in D['contactFaces']}
contacts|={int(PI[x[0]]) for row in D['states'] for x in row['bodyPairs']}
# Include all local faces sharing a vertex with contact polygons.
verts={v for i in contacts for v in polys[i]}
scope=sorted({i for i,f in enumerate(polys) if set(f)&verts})
# Enumerate all noncrossing polygon triangulations (only quads/pentagons).
def triangulations(v):
 if len(v)==3:return [[v]]
 if len(v)<3:return [[]]
 result=[]
 for i in range(1,len(v)-1):
  for left in triangulations(v[:i+1]):
   for right in triangulations(v[i:]):
    result.append(left+[(v[0],v[i],v[-1])]+right)
 return result
options={};original={};index={}
for i in scope:
 idx=np.flatnonzero(PI==i);old=F[idx];index[i]=idx;original[i]=old.copy()
 n=nrm(P,old).sum(0);nn=np.linalg.norm(n);opts=[old.copy()]
 for t in triangulations(polys[i]):
  f=np.array(t,dtype=F.dtype);norm=nrm(P,f)
  if len(f)!=len(old) or np.any(np.linalg.norm(norm,axis=1)<1e-8) or np.any(norm@n<=0):continue
  key={tuple(sorted(x)) for x in f}
  if any({tuple(sorted(x)) for x in k}==key for k in opts):continue
  # The polygon boundary and rest area must remain comparable.
  ratio=np.linalg.norm(norm,axis=1).sum()/np.linalg.norm(nrm(P,old),axis=1).sum()
  if not .85<=ratio<=1.15:continue
  opts.append(f)
 if len(opts)>1:options[i]=opts
print('TRI_SCOPE',len(contacts),len(scope),len(options),sum(len(x)-1 for x in options.values()),flush=True)
def assess(f,subset=None):
 rest=selfpairs(P,f)
 if rest:return (100000+len(rest),0,0),[]
 rows=[];total=0;new=0;maxc=0
 for i in (range(len(poses)) if subset is None else subset):
  p=poses[i];s=selfpairs(p,f);g=set(tree(p,f).overlap(bt[i]))
  # Pair comparison at polygon level, because triangle IDs changed.
  oldsp={tuple(sorted((int(PI[a]),int(PI[b])))) for a,b in D['states'][i]['selfPairs']}
  oldgp={(int(PI[a]),b) for a,b in D['states'][i]['bodyPairs']}
  sp={tuple(sorted((int(PI[a]),int(PI[b])))) for a,b in s}
  gp={(int(PI[a]),b) for a,b in g}
  added=len(sp-oldsp)+len(gp-oldgp)
  total+=len(s)+len(g);new+=added;maxc=max(maxc,len(s)+len(g))
  rows.append(dict(state=D['states'][i]['state'],selfPairs=len(s),bodyPairs=len(g),addedPolygonPairs=added))
 return (new,total,maxc),rows
# Only score representative cases in search; full 33-state grid for final check.
sub=[i for i,r in enumerate(D['states']) if r['state'][-1] in (0,12) and (r['selfPairs'] or r['bodyPairs'])]
base,base_rows=assess(F,sub);cur=F.copy();score=base;chosen={};attempts=0;trace=[]
for epoch in range(3):
 changed=False
 for i,opts in options.items():
  prev=cur[index[i]].copy();best=score;bestarr=prev
  for f in opts:
   if np.array_equal(f,prev):continue
   cand=cur.copy();cand[index[i]]=f;s,_=assess(cand,sub);attempts+=1
   if s<best:best=s;bestarr=f.copy()
  if best<score:
   cur[index[i]]=bestarr;score=best;chosen[i]=bestarr.tolist();changed=True;trace.append(dict(epoch=epoch,polygon=i,score=list(score)))
 if not changed:break
 print('TRI_EPOCH',epoch,score,len(chosen),flush=True)
full0,r0=assess(F);full1,r1=assess(cur)
out.mkdir()
np.save(out/'triangles.npy',cur)
report=dict(status='TRIANGULATION_PROBE_ONLY',sourceSha256=pin,contactPolygons=len(contacts),scopePolygons=len(scope),variablePolygons=len(options),attempts=attempts,searchCases=len(sub),baselineScore=full0,candidateScore=full1,changedPolygons=chosen,trace=trace,baselineRows=r0,candidateRows=r1,limits=['No coordinates or weights altered','New triangle connectivity only; polygon-level pair identity comparison','No scene saved'])
(out/'results.json').write_text(json.dumps(report,indent=2),encoding='utf-8')
print('TRI_COMPLETE',json.dumps({k:v for k,v in report.items() if k not in ('changedPolygons','trace','baselineRows','candidateRows')}),flush=True)
