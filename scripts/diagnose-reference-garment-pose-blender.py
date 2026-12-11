"""Diagnose garment-only posed overlaps, without saving any scene."""
import bpy,numpy as np,hashlib,json
from pathlib import Path
from mathutils.bvhtree import BVHTree
root=Path.cwd()/'.bodyforge-qa/reference-canon'
src=root/'reference-foot-repair-run01/BODYFORGE_REFERENCE_FOOT_REPAIR.blend'
assert hashlib.sha256(src.read_bytes()).hexdigest()=='3c9e0b0ef0db3c140d17d49edddd0c3d5316d7a1b059c987299d4e5eb4cc22fc'
bpy.ops.wm.open_mainfile(filepath=str(src),load_ui=False,use_scripts=False)
o=bpy.data.objects['BF_Reference_ShortTrunks_DRAFT'];rig=bpy.data.objects['BF_Reference_Rig_DRAFT'];body=bpy.data.objects['BF_Reference_FullBody_DRAFT']
def ev(o):
 e=o.evaluated_get(bpy.context.evaluated_depsgraph_get());m=e.to_mesh();a=np.array([v.co[:] for v in m.vertices]);e.to_mesh_clear();return a
def tri(o):
 o.data.calc_loop_triangles();return np.array([t.vertices[:] for t in o.data.loop_triangles])
def tree(p,f):return BVHTree.FromPolygons(p.tolist(),f.tolist(),all_triangles=True)
def pairs(p,f):
 t=tree(p,f);return {(a,b) for a,b in t.overlap(t) if a<b and not np.any(f[a,:,None]==f[b,None,:])}
F=tri(o);BF=tri(body);orig={k.name:np.array([v.co[:] for v in k.data],np.float32) for k in o.data.shape_keys.key_blocks};P=orig['Basis'].astype(np.float64);rest=pairs(P,F)
assert not rest
def frame(fr):bpy.context.scene.frame_set(fr);bpy.context.view_layer.update()
old={};union=set()
for fr in range(1,14):
 frame(fr);p=ev(o);b=ev(body);sp=pairs(p,F);g=set(tree(p,F).overlap(tree(b,BF)))
 old[fr]=(p,b,sp,g);union|=sp
ids=np.array(sorted({int(v) for ab in union for j in ab for v in F[j]}))
E=np.array([e.vertices[:] for e in o.data.edges]);a=np.r_[E[:,0],E[:,1]];b=np.r_[E[:,1],E[:,0]];degree=np.bincount(a,minlength=len(P));ring=np.full(len(P),99);ring[ids]=0
for i in range(1,5):
 s=(ring[a]==i-1)&(ring[b]==99);ring[b[s]]=i
def nrm(p):
 n=np.cross(p[F[:,1]]-p[F[:,0]],p[F[:,2]]-p[F[:,0]]);d=np.linalg.norm(n,axis=1);return n,d
norm,area=nrm(P);valid=area>1e-10
def apply(arr):
 for k,p in arr.items():o.data.shape_keys.key_blocks[k].data.foreach_set('co',p.ravel())
 o.data.update();bpy.context.view_layer.update()
print('GARMENT_DIAGNOSIS',json.dumps(dict(restPairs=0,posedCounts=[len(x[2]) for x in old.values()],uniquePairs=len(union),vertices=len(ids),bounds=[P[ids].min(0).tolist(),P[ids].max(0).tolist()],contactGroups=sorted({o.vertex_groups[g.group].name for i in ids for g in o.data.vertices[int(i)].groups if g.weight>.01}))),flush=True)
rows=[];best=None
# Ordinary basis fairing around posed contact vertices. Reject added body contact,
# rest self-overlap, new severe area compression or unexplained normal turns.
for rad in (1,2,3,4):
 for exp in (1,2):
  w=np.clip((rad+1-ring)/(rad+1),0,1)**exp;q=P.copy()
  for it in range(1,7):
   accum=np.stack([np.bincount(a,weights=q[b,j],minlength=len(q)) for j in range(3)],axis=1);q=q+.35*w[:,None]*(accum/np.maximum(degree[:,None],1)-q)
   if it not in (1,2,3,6):continue
   delta=(q-P).astype(np.float32);arr={k:v+delta for k,v in orig.items()}
   n,ar=nrm(q);ratio=ar[valid]/area[valid];raw=pairs(q,F)
   apply(arr);checks=[]
   for fr in (1,7,13):
    frame(fr);p=ev(o);bp=ev(body);sp=pairs(p,F);gp=set(tree(p,F).overlap(tree(bp,BF)))
    nn,aa=nrm(p);on,oa=nrm(old[fr][0]);v=oa>1e-10;rat=aa[v]/oa[v]
    checks.append(dict(frame=fr,selfPairs=len(sp),newSelfPairs=len(sp-old[fr][2]),newBodyClothPairs=len(gp-old[fr][3]),posedCollapse=int((rat<.25).sum()),posedFlips=int((nn*on).sum(1).__lt__(0).sum())))
   row=dict(radius=rad,exponent=exp,iterations=it,maxMm=float(np.linalg.norm(delta,axis=1).max()*1000),rawPairs=len(raw),minArea=float(ratio.min()),restCollapse=int((ratio<.25).sum()),restFlips=int((n*norm).sum(1).__lt__(0).sum()),checks=checks)
   rows.append(row)
   score=(sum(x['newBodyClothPairs']+x['newSelfPairs']+x['posedCollapse']+x['posedFlips'] for x in checks)+row['restCollapse']+row['restFlips']+row['rawPairs'],sum(x['selfPairs'] for x in checks),row['maxMm'])
   if best is None or score<best[0]:best=(score,row)
apply(orig)
out=root/'garment-pose-probe-20261211.json';assert not out.exists()
out.write_text(json.dumps(dict(status='PROBE_ONLY_NO_SCENE_SAVED',sourceSha256=hashlib.sha256(src.read_bytes()).hexdigest(),restPairs=0,posedCounts=[len(x[2]) for x in old.values()],uniquePairs=len(union),vertices=len(ids),bounds=[P[ids].min(0).tolist(),P[ids].max(0).tolist()],rows=rows,best=best[1]),indent=2),encoding='utf-8')
print('BEST_GARMENT_PROBE',json.dumps(best[1]),flush=True)
