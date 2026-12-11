"""Read-only diagnostic of residual head and garment contacts after foot repair."""
import bpy,numpy as np,hashlib,json
from pathlib import Path
from mathutils.bvhtree import BVHTree
from collections import defaultdict
root=Path.cwd()/'.bodyforge-qa/reference-canon'
src=root/'reference-foot-repair-run01/BODYFORGE_REFERENCE_FOOT_REPAIR.blend'
assert hashlib.sha256(src.read_bytes()).hexdigest()=='3c9e0b0ef0db3c140d17d49edddd0c3d5316d7a1b059c987299d4e5eb4cc22fc'
bpy.ops.wm.open_mainfile(filepath=str(src),load_ui=False,use_scripts=False)
body=bpy.data.objects['BF_Reference_FullBody_DRAFT'];cloth=bpy.data.objects['BF_Reference_ShortTrunks_DRAFT']
def base(o):return np.array([v.co[:] for v in o.data.shape_keys.key_blocks['Basis'].data],np.float64)
def ev(o):
 e=o.evaluated_get(bpy.context.evaluated_depsgraph_get());m=e.to_mesh();a=np.array([v.co[:] for v in m.vertices]);e.to_mesh_clear();return a
def tree(p,f):return BVHTree.FromPolygons(p.tolist(),f.tolist(),all_triangles=True)
def pairs(p,f):
 t=tree(p,f);return {(a,b) for a,b in t.overlap(t) if a<b and not np.any(f[a,:,None]==f[b,None,:])}
def comp(pp,F,P):
 a=defaultdict(set)
 for x,y in pp:a[x].add(y);a[y].add(x)
 pending=set(a);out=[]
 while pending:
  k=pending.pop();stack=[k];g={k}
  while stack:
   for j in a[stack.pop()]:
    if j not in g:g.add(j);pending.discard(j);stack.append(j)
  q=P[F[sorted(g)]].reshape(-1,3)
  out.append(dict(triangles=len(g),pairs=sum(len(a[i]) for i in g)//2,bounds=[q.min(0).tolist(),q.max(0).tolist()]))
 return sorted(out,key=lambda x:-x['pairs'])
reports=[]
for o in (body,cloth):
 P=base(o);o.data.calc_loop_triangles();F=np.array([t.vertices[:] for t in o.data.loop_triangles]);raw=pairs(P,F)
 ids=np.array(sorted({int(v) for ab in raw for k in ab for v in F[k]}))
 if not len(ids): print('NO_REST_CONTACTS',o.name,flush=True);continue
 E=np.array([e.vertices[:] for e in o.data.edges]);a=np.r_[E[:,0],E[:,1]];b=np.r_[E[:,1],E[:,0]];degree=np.bincount(a,minlength=len(P));ring=np.full(len(P),99);ring[ids]=0
 for i in range(1,7):
  s=(ring[a]==i-1)&(ring[b]==99);ring[b[s]]=i
 N=np.cross(P[F[:,1]]-P[F[:,0]],P[F[:,2]]-P[F[:,0]]);D=np.linalg.norm(N,axis=1);valid=D>1e-10
 rows=[]
 for fr in (1,7,13):
  bpy.context.scene.frame_set(fr);bpy.context.view_layer.update();p=ev(o);s=pairs(p,F)
  rows.append(dict(frame=fr,pairs=len(s),sharedRest=len(s&raw),components=comp(s,F,p)))
 local=ring<7;deltas={k.name:float(np.linalg.norm(np.array([v.co[:] for v in k.data])[local]-P[local],axis=1).max()*1000) for k in o.data.shape_keys.key_blocks}
 # Probe only raw basis. No candidate selected on raw counts alone.
 candidates=[]
 for rad in (1,2,3,4,6):
  for exp in (1,2):
   w=np.clip((rad+1-ring)/(rad+1),0,1)**exp;q=P.copy()
   for it in range(1,11):
    acc=np.stack([np.bincount(a,weights=q[b,j],minlength=len(q)) for j in range(3)],axis=1)
    q=q+.5*w[:,None]*(acc/np.maximum(degree[:,None],1)-q)
    if it not in (1,2,3,5,10):continue
    V=np.cross(q[F[:,1]]-q[F[:,0]],q[F[:,2]]-q[F[:,0]]);ratio=np.linalg.norm(V[valid],axis=1)/D[valid]
    pp=pairs(q,F);rr=dict(radius=rad,exponent=exp,iterations=it,pairs=len(pp),newPairs=len(pp-raw),maxMm=float(np.linalg.norm(q-P,axis=1).max()*1000),minArea=float(ratio.min()),collapse=int((ratio<.25).sum()),flips=int((N*V).sum(1).__lt__(0).sum()))
    candidates.append(rr)
 best=sorted(candidates,key=lambda r:(r['pairs'],r['collapse'],r['flips'],r['maxMm']))[:5]
 report=dict(object=o.name,restPairs=len(raw),restContactVertices=len(ids),bounds=[P[ids].min(0).tolist(),P[ids].max(0).tolist()],components=comp(raw,F,P),poseRows=rows,localMaxMorphMm=deltas,probeCount=len(candidates),bestRestOnly=best)
 reports.append(report);print('RESIDUAL',json.dumps({k:v for k,v in report.items() if k not in ('poseRows','localMaxMorphMm')}),flush=True)
out=root/'foot-residual-diagnosis-20261211.json';assert not out.exists()
out.write_text(json.dumps(dict(status='READ_ONLY_REST_PROBES_NOT_AUTHORED',sourceSha256=hashlib.sha256(src.read_bytes()).hexdigest(),reports=reports,limits=['No correction applied','A rest-only improvement does not prove posed or garment clearance']),indent=2),encoding='utf-8')
