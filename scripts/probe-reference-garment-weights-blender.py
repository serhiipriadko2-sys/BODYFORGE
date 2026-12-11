"""Read-only local garment weight regularization experiment. No scene save."""
import bpy,numpy as np,hashlib,json,math
from pathlib import Path
from mathutils import Quaternion,Vector
from mathutils.bvhtree import BVHTree
root=Path.cwd()/'.bodyforge-qa/reference-canon'
src=root/'reference-foot-repair-run01/BODYFORGE_REFERENCE_FOOT_REPAIR.blend'
assert hashlib.sha256(src.read_bytes()).hexdigest()=='3c9e0b0ef0db3c140d17d49edddd0c3d5316d7a1b059c987299d4e5eb4cc22fc'
out=root/'garment-weight-probe-20261211';assert not out.exists()
bpy.ops.wm.open_mainfile(filepath=str(src),load_ui=False,use_scripts=False)
o=bpy.data.objects['BF_Reference_ShortTrunks_DRAFT'];rig=bpy.data.objects['BF_Reference_Rig_DRAFT'];body=bpy.data.objects['BF_Reference_FullBody_DRAFT'];ctrl=bpy.data.objects['BF_REFERENCE_LEVELS_0_TO_12'];ctrl.animation_data_clear()
zones='shoulders biceps triceps forearms chest abs obliques quads hamstrings glutes calves traps lats midback lowerback'.split()
def ev(o):
 e=o.evaluated_get(bpy.context.evaluated_depsgraph_get());m=e.to_mesh();a=np.array([v.co[:] for v in m.vertices]);e.to_mesh_clear();return a
def tri(o):
 o.data.calc_loop_triangles();return np.array([t.vertices[:] for t in o.data.loop_triangles])
def tree(p,f):return BVHTree.FromPolygons(p.tolist(),f.tolist(),all_triangles=True)
def pairs(p,f):
 t=tree(p,f);return {(a,b) for a,b in t.overlap(t) if a<b and not np.any(f[a,:,None]==f[b,None,:])}
F=tri(o);BF=tri(body);P=np.array([v.co[:] for v in o.data.shape_keys.key_blocks['Basis'].data],np.float64)
names=[g.name for g in o.vertex_groups];W=np.zeros((len(P),len(names)))
for v in o.data.vertices:
 for g in v.groups:W[v.index,g.group]=g.weight
print('WEIGHT_LAYOUT',len(P),names,'sum',W.sum(1).min(),W.sum(1).max(), 'armature',[(m.name,m.type,getattr(m,'use_deform_preserve_volume',None)) for m in o.modifiers],flush=True)
def state(deg,lv):
 for side,sign in [('L',1),('R',-1)]:
  bone=rig.pose.bones['thigh_'+side];bone.rotation_mode='QUATERNION';axis=bone.bone.matrix_local.to_quaternion().inverted()@Vector((0,1,0));bone.rotation_quaternion=Quaternion(axis,math.radians(sign*deg))
 for z in zones:ctrl[z]=float(lv)
 ctrl.update_tag();bpy.context.view_layer.update()
def norms(p):return np.cross(p[F[:,1]]-p[F[:,0]],p[F[:,2]]-p[F[:,0]])
def quality(n,m):
 d=np.linalg.norm(n,axis=1);v=d>1e-10;ratio=np.linalg.norm(m[v],axis=1)/d[v]
 return int((ratio<.25).sum()),int((n*m).sum(1).__lt__(0).sum()),float(ratio.min())
states=[(deg,lv) for deg in (0,1.5,3,4.5) for lv in (0,6,12)]
old={};union=set()
for k in states:
 state(*k);p=ev(o);b=ev(body);pp=pairs(p,F);g=set(tree(p,F).overlap(tree(b,BF)))
 old[k]=(p,norms(p),pp,g,tree(b,BF));union|=pp
ids=np.array(sorted({int(v) for ab in union for j in ab for v in F[j]}))
E=np.array([e.vertices[:] for e in o.data.edges]);a=np.r_[E[:,0],E[:,1]];b=np.r_[E[:,1],E[:,0]];degree=np.bincount(a,minlength=len(P));ring=np.full(len(P),99);ring[ids]=0
for i in range(1,7):
 sel=(ring[a]==i-1)&(ring[b]==99);ring[b[sel]]=i
active=np.flatnonzero(ring<=6)
print('CONTACTS',len(union),len(ids),'rings',[(i,int((ring==i).sum())) for i in range(7)],'bounds',P[ids].min(0),P[ids].max(0),flush=True)
used=np.flatnonzero(W[active].max(0)>0);print('LOCAL GROUPS',[(names[i],float(W[ids,i].min()),float(W[ids,i].max())) for i in used],flush=True)
def apply(q):
 for i in active:
  for j in used:
   v=float(q[i,j])
   if v>1e-8:o.vertex_groups[int(j)].add([int(i)],v,'REPLACE')
   else:o.vertex_groups[int(j)].remove([int(i)])
 o.data.update();bpy.context.view_layer.update()
# Freeze groups outside the local support. Keep the sum of weights normalized.
pel=names.index('pelvis');li=names.index('thigh_L');ri=names.index('thigh_R')
assert set(used)<={pel,li,ri,names.index('spine')},[names[i] for i in used]
used=np.array([pel,li,ri])
local=W[:,used].copy();total=local.sum(1)
def candidate(radius,mode,strength,it):
 w=np.clip((radius+1-ring)/(radius+1),0,1)**2*strength
 q=local.copy()
 if mode=='pelvis':
  q*=1-w[:,None];q[:,0]+=w*total
 elif mode=='smooth':
  for _ in range(it):
   acc=np.stack([np.bincount(a,weights=q[b,j],minlength=len(q)) for j in range(3)],axis=1)
   q+=w[:,None]*(acc/np.maximum(degree[:,None],1)-q)
 elif mode=='balanced':
  target=local.copy();target[:,1]=target[:,2]=(local[:,1]+local[:,2])/2
  q+=(target-q)*w[:,None]
 else:raise ValueError(mode)
 sel=w>0;q[sel]*=(total[sel]/np.maximum(q[sel].sum(1),1e-20))[:,None];q[~sel]=local[~sel]
 res=W.copy();res[:,used]=q
 assert np.max(abs(res.sum(1)-W.sum(1)))<1e-10
 return res
rows=[];best=None
order=[(3,0),(3,12),(4.5,0),(4.5,12),(0,0),(0,12),(1.5,0),(1.5,12),(3,6),(4.5,6),(0,6),(1.5,6)]
for radius in (1,2,3,4,6):
 for mode in ('pelvis','smooth','balanced'):
  for strength in (.25,.5,.75,1.0):
   for it in ((1,4,12) if mode=='smooth' else (1,)):
    q=candidate(radius,mode,strength,it);apply(q);checks=[]
    for k in order:
     state(*k);p=ev(o);op,on,osp,ogp,bt=old[k];sp=pairs(p,F);gp=set(tree(p,F).overlap(bt));c,f,ar=quality(on,norms(p))
     checks.append(dict(deg=k[0],level=k[1],oldPairs=len(osp),pairs=len(sp),added=len(sp-osp),addedBody=len(gp-ogp),collapse=c,flips=f,minArea=ar,maxDisplacementMm=float(np.linalg.norm(p-op,axis=1).max()*1000)))
     if c or f or sp-osp or gp-ogp or (k[0]==3 and sp):break
    passed=len(checks)==12 and not any(x['added'] or x['addedBody'] or x['collapse'] or x['flips'] or (x['deg']==3 and x['pairs']) for x in checks)
    row=dict(radius=radius,mode=mode,strength=strength,iterations=it,changed=int(np.any(abs(q-W)>1e-8,axis=1).sum()),maxWeightChange=float(abs(q-W).max()),passed=passed,checks=checks);rows.append(row)
    if passed:
     score=(sum(x['pairs'] for x in checks),max(x['maxDisplacementMm'] for x in checks),row['maxWeightChange'])
     if best is None or score<best[0]:best=(score,row,q.copy());print('NEW_BEST',json.dumps(row),flush=True)
apply(W);out.mkdir(exist_ok=False)
(out/'results.json').write_text(json.dumps(dict(status='PROBE_ONLY',sourceSha256=hashlib.sha256(src.read_bytes()).hexdigest(),groups=names,contactVertices=len(ids),activeVertices=len(active),tested=len(rows),passing=sum(r['passed'] for r in rows),best=best[1] if best else None,rows=rows),indent=2),encoding='utf-8')
if best:np.save(out/'best-weights.npy',best[2])
print('WEIGHT_SWEEP',json.dumps(dict(tested=len(rows),passing=sum(r['passed'] for r in rows),best=best[1] if best else None)),flush=True)
