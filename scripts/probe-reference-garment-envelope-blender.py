"""Search garment repair candidates against the nearby pose envelope."""
import bpy,numpy as np,hashlib,json,math
from pathlib import Path
from mathutils import Quaternion,Vector
from mathutils.bvhtree import BVHTree
root=Path.cwd()/'.bodyforge-qa/reference-canon'
src=root/'reference-foot-repair-run01/BODYFORGE_REFERENCE_FOOT_REPAIR.blend'
assert hashlib.sha256(src.read_bytes()).hexdigest()=='3c9e0b0ef0db3c140d17d49edddd0c3d5316d7a1b059c987299d4e5eb4cc22fc'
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
F=tri(o);BF=tri(body);orig={k.name:np.array([v.co[:] for v in k.data],np.float32) for k in o.data.shape_keys.key_blocks};P=orig['Basis'].astype(np.float64);assert not pairs(P,F)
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
old={};unions={False:set(),True:set()}
for key in states:
 state(*key);p=ev(o);b=ev(body);pp=pairs(p,F);g=set(tree(p,F).overlap(tree(b,BF)))
 old[key]=(p,norms(p),pp,g,tree(b,BF))
 unions[True]|=pp
 if key[0]==3:unions[False]|=pp
def apply(arr):
 for k,p in arr.items():o.data.shape_keys.key_blocks[k].data.foreach_set('co',p.ravel())
 o.data.update();bpy.context.view_layer.update()
E=np.array([e.vertices[:] for e in o.data.edges]);a=np.r_[E[:,0],E[:,1]];b=np.r_[E[:,1],E[:,0]];degree=np.bincount(a,minlength=len(P));N=norms(P)
rows=[];best=None
for wide in (False,True):
 ids=np.array(sorted({int(v) for ab in unions[wide] for j in ab for v in F[j]}));ring=np.full(len(P),99);ring[ids]=0
 for i in range(1,5):
  sel=(ring[a]==i-1)&(ring[b]==99);ring[b[sel]]=i
 for rad in (1,2,3,4):
  for exp in (1,2):
   w=np.clip((rad+1-ring)/(rad+1),0,1)**exp;q=P.copy()
   for it in range(1,9):
    acc=np.stack([np.bincount(a,weights=q[b,j],minlength=len(q)) for j in range(3)],axis=1);q=q+.35*w[:,None]*(acc/np.maximum(degree[:,None],1)-q)
    if it not in (2,3,5,8):continue
    delta=(q-P).astype(np.float32);raw=pairs(q,F);rc,rf,ra=quality(N,norms(q));mm=float(np.linalg.norm(delta,axis=1).max()*1000)
    if raw or rc or rf or mm>6:continue
    apply({k:v+delta for k,v in orig.items()});checks=[]
    # Require zero contacts in nominal pose, no added pair at any other pose.
    for key in [(3,0),(3,12),(4.5,0),(4.5,12),(0,0),(0,12),(1.5,0),(1.5,12),(3,6),(4.5,6),(0,6),(1.5,6)]:
     state(*key);p=ev(o);op,on,osp,ogp,bt=old[key];sp=pairs(p,F);gp=set(tree(p,F).overlap(bt));c,f,ar=quality(on,norms(p))
     checks.append(dict(deg=key[0],level=key[1],oldPairs=len(osp),pairs=len(sp),added=len(sp-osp),addedBody=len(gp-ogp),collapse=c,flips=f,minArea=ar))
     if c or f or sp-osp or gp-ogp or (key[0]==3 and sp):break
    passed=len(checks)==12 and not any(x['added'] or x['addedBody'] or x['collapse'] or x['flips'] or (x['deg']==3 and x['pairs']) for x in checks)
    row=dict(widePoseUnion=wide,radius=rad,exponent=exp,iterations=it,maxMm=mm,restMinArea=ra,passed=passed,checks=checks);rows.append(row)
    if passed:
     score=(sum(x['pairs'] for x in checks),mm)
     if best is None or score<best[0]:best=(score,row,delta.copy())
apply(orig)
out=root/'garment-pose-envelope-probe-20261211';out.mkdir(exist_ok=False)
(out/'results.json').write_text(json.dumps(dict(status='PROBE_ONLY',states=[dict(deg=k[0],level=k[1],oldPairs=len(old[k][2])) for k in states],nominalUnion=len(unions[False]),allPoseUnion=len(unions[True]),tested=len(rows),passing=sum(r['passed'] for r in rows),best=best[1] if best else None,rows=rows),indent=2),encoding='utf-8')
if best:np.save(out/'best-delta.npy',best[2])
print('GARMENT_ENVELOPE',json.dumps(dict(tested=len(rows),passing=sum(r['passed'] for r in rows),best=best[1] if best else None)),flush=True)
