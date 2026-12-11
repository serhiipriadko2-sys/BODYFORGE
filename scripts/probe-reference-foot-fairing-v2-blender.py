import bpy,numpy as np,hashlib,json
from pathlib import Path
from mathutils.bvhtree import BVHTree
root=Path.cwd()/'.bodyforge-qa/reference-canon'
src=root/'reference-leg-detail-run02/BODYFORGE_REFERENCE_LEG_DETAIL.blend'
assert hashlib.sha256(src.read_bytes()).hexdigest()=='33335ce5afe9fe47d822bb9e16a5ddfd47159ce18c11729bece119edcc5e0f0b'
bpy.ops.wm.open_mainfile(filepath=str(src),load_ui=False,use_scripts=False)
o=bpy.data.objects['BF_Reference_FullBody_DRAFT']
p=np.array([v.co[:] for v in o.data.shape_keys.key_blocks['Basis'].data],np.float64)
o.data.calc_loop_triangles();F=np.array([t.vertices[:] for t in o.data.loop_triangles]);mask=p[:,2]<.13
idx=np.flatnonzero(np.any(mask[F],axis=1));ff=F[idx]
def pairs(p):
 t=BVHTree.FromPolygons(p.tolist(),ff.tolist(),all_triangles=True)
 return {(a,b) for a,b in t.overlap(t) if a<b and not np.any(ff[a,:,None]==ff[b,None,:])}
orig=pairs(p);ids=np.array(sorted({int(v) for ab in orig for j in ab for v in ff[j]}))
E=np.array([e.vertices[:] for e in o.data.edges]);a=np.r_[E[:,0],E[:,1]];b=np.r_[E[:,1],E[:,0]]
degree=np.bincount(a,minlength=len(p));ring=np.full(len(p),99);ring[ids]=0
for i in range(1,11):
 sel=(ring[a]==i-1)&(ring[b]==99);ring[b[sel]]=i
def nrm(q):
 v=np.cross(q[F[:,1]]-q[F[:,0]],q[F[:,2]]-q[F[:,0]])
 d=np.linalg.norm(v,axis=1);return v,d,v/np.maximum(d[:,None],1e-20)
N,D,U=nrm(p);valid=D>1e-10
# Edge-neighbor face normals, not arbitrary nearby faces across toes.
from collections import defaultdict
ef=defaultdict(list)
for i,f in enumerate(F):
 if not np.any(mask[f]):continue
 for j,k in ((0,1),(1,2),(2,0)):ef[tuple(sorted((int(f[j]),int(f[k]))))].append(i)
adj=np.array([v for v in ef.values() if len(v)==2]);a0,b0=adj.T
before_dot=np.sum(U[a0]*U[b0],axis=1)
def evaluate(q):
 V,A,W=nrm(q);dot=np.sum(W[a0]*W[b0],axis=1);ratio=A[valid]/D[valid]
 flips=np.flatnonzero(np.sum(N*V,axis=1)<0)
 bad=np.where((dot<-.3)&(before_dot>=-.3))[0]
 bad_old=np.where(before_dot<-.3)[0]
 return dict(pairs=len(pairs(q)),maxMm=float(np.linalg.norm(q-p,axis=1).max()*1000),minArea=float(ratio.min()),collapse=int((ratio<.25).sum()),flips=len(flips),oldSharpFoldEdges=len(bad_old),newSharpFoldEdges=len(bad),afterSharpFoldEdges=int((dot<-.3).sum()),flippedFaces=[dict(id=int(i),adjacentBefore=[float(x) for x in before_dot[(a0==i)|(b0==i)]],adjacentAfter=[float(x) for x in dot[(a0==i)|(b0==i)]],center=p[F[i]].mean(0).tolist()) for i in flips])
def delta(q):
 return np.stack([np.bincount(a,weights=q[b,j],minlength=len(q)) for j in range(3)],axis=1)/np.maximum(degree[:,None],1)-q
rows=[];best=None
for radius in (3,4,5,6,8):
 for exponent in (0.5,1,2):
  w=np.clip((radius+1-ring)/(radius+1),0,1)**exponent;w[~mask]=0
  q=p.copy()
  for i in range(1,11):
   q=q+.5*w[:,None]*delta(q)
   if i<3:continue
   r=evaluate(q);r.update(radius=radius,exponent=exponent,it=i)
   if r['pairs']==0:
    score=(r['newSharpFoldEdges'],r['collapse'],r['flips'],r['maxMm'],-r['minArea'])
    if best is None or score<best[0]:best=(score,r,q.copy())
   rows.append(r)
print('BASE_FOLDS',int((before_dot<-.3).sum()),'CANDIDATES',len(rows),'ZERO',sum(r['pairs']==0 for r in rows),flush=True)
print('BEST',json.dumps(best[1]),flush=True)
out=root/'foot-probe-v2-20261211';out.mkdir(exist_ok=False)
(out/'results.json').write_text(json.dumps(dict(baselineFoldEdges=int((before_dot<-.3).sum()),rows=rows,best=best[1]),indent=2))
np.save(out/'best.npy',best[2])
