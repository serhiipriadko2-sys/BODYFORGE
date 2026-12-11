"""Holdout for a minimal hem pattern cut, using exact retained triangles."""
import bpy,numpy as np,hashlib,json,math
from pathlib import Path
from mathutils import Quaternion,Vector
from mathutils.bvhtree import BVHTree
root=Path.cwd()/'.bodyforge-qa/reference-canon'
src=root/'reference-foot-repair-run01/BODYFORGE_REFERENCE_FOOT_REPAIR.blend'
pin='3c9e0b0ef0db3c140d17d49edddd0c3d5316d7a1b059c987299d4e5eb4cc22fc';assert hashlib.sha256(src.read_bytes()).hexdigest()==pin
out=root/'garment-seam-cut-v3-holdout-20261211';assert not out.exists()
cut=json.loads((root/'garment-seam-cut-v3-20261211/results.json').read_text(encoding='utf-8'));assert cut['sourceSha256']==pin
removed=set(cut['best']['removedPolygons'])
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
F=tri(o);BF=tri(body);PI=np.array([t.polygon_index for t in o.data.loop_triangles]);kept=np.flatnonzero(~np.isin(PI,list(removed)));KF=F[kept]
def state(c):
 left,right,flexL,flexR=c['pose']
 for side,sign,ang,flex in [('L',1,left,flexL),('R',-1,right,flexR)]:
  bone=rig.pose.bones['thigh_'+side];bone.rotation_mode='QUATERNION';rot=bone.bone.matrix_local.to_quaternion().inverted()
  bone.rotation_quaternion=Quaternion(rot@Vector((0,1,0)),math.radians(sign*ang))@Quaternion(rot@Vector((1,0,0)),math.radians(flex))
 for z,v in zip(zones,c['levels']):ctrl[z]=float(v)
 ctrl.update_tag();bpy.context.view_layer.update()
cases=[];keys=set()
def add(p,v,kind):
 k=tuple(p)+tuple(v)
 if k not in keys:keys.add(k);cases.append(dict(pose=p,levels=v,kind=kind))
for lv in range(13):add([3,3,0,0],[lv]*15,'growth')
for l in (0,1.5,3,4.5):
 for r in (0,1.5,3,4.5):
  for lv in (0,6,12):add([l,r,0,0],[lv]*15,'adduction')
for i in range(15):
 for lv in (6,12):
  v=[0]*15;v[i]=lv;add([3,3,0,0],v,'single')
rng=np.random.default_rng(20261211)
for _ in range(12):add([3,3,0,0],rng.integers(0,13,15).tolist(),'mixed')
for l,r,f,g in [(-3,-3,0,0),(6,6,0,0),(3,3,10,10),(3,3,20,20),(3,3,10,-10),(3,3,30,0),(3,3,0,30)]:
 for lv in (0,6,12):add([l,r,f,g],[lv]*15,'exploratory')
for af in (.125,):
 for t in (.125,.25,.5,.75,.875):
  for l,r in [(4.5+af*t,4.5+af*t),(3,4.5+af*t),(-af*t,3)]:
   for lv in (0,12):add([l,r,0,0],[lv]*15,'dense')
for ff in (.25,.5,1.):
 for t in (.125,.25,.5,.75,.875):
  for l,r in [(3,3),(4.5,4.5)]:
   for f,g in [(ff*t,0),(ff*t,-ff*t),(ff*t,ff*t)]:
    for lv in (0,12):add([l,r,f,g],[lv]*15,'dense')
# New independent diagonal pose trajectories with non-uniform growth.
for t in np.linspace(0,1,11):
 for lv in (0,12):
  add([3.,3.,float(30*t),float(-10*t)],[lv]*15,'new_trajectory')
  add([float(6*t),float(4.5*t),float(10*t),float(20*t)],[lv]*15,'new_trajectory')
# A second holdout adds deterministic unseen asymmetric cases, not a Cartesian grid of only old samples.
rng2=np.random.default_rng(20261212)
for _ in range(32):
 pose=[float(rng2.uniform(0,6)),float(rng2.uniform(0,6)),float(rng2.uniform(-10,30)),float(rng2.uniform(-10,30))]
 add(pose,rng2.integers(0,13,15).tolist(),'unseen_random')
# Freeze the last candidate before an additional, disjoint seeded random grid.
rng3=np.random.default_rng(814291)
for _ in range(64):
 pose=[float(rng3.uniform(0,6)),float(rng3.uniform(0,6)),float(rng3.uniform(-10,30)),float(rng3.uniform(-10,30))]
 add(pose,rng3.integers(0,13,15).tolist(),'final_random')
rows=[];contact=set();bodycontact=set()
for c in cases:
 state(c);p=ev(o);b=ev(body);bt=tree(b,BF);orig=pairs(p,F);ogp=set(tree(p,F).overlap(bt));sp=pairs(p,KF);gp=set(tree(p,KF).overlap(bt))
 s={(int(kept[a]),int(kept[b])) for a,b in sp};g={(int(kept[a]),b) for a,b in gp}
 assert s<=orig and g<=ogp,(c,len(s-orig),len(g-ogp))
 contact|=s;bodycontact|=g
 rows.append(dict(**c,oldSelf=len(orig),oldBody=len(ogp),selfPairs=len(s),bodyPairs=len(g),retainedSelf=sorted(s),retainedBody=sorted(g)))
fail=[x for x in rows if x['selfPairs'] or x['bodyPairs']]
out.mkdir();report=dict(status='CUT_HOLDOUT_PROBE_ONLY',sourceSha256=pin,removedPolygons=sorted(removed),tested=len(rows),passing=len(rows)-len(fail),failures=len(fail),retainedContactPolygons=sorted({int(PI[k]) for ab in contact for k in ab}|{int(PI[a]) for a,b in bodycontact}),rows=rows)
(out/'results.json').write_text(json.dumps(report,indent=2),encoding='utf-8')
print('CUT_HOLDOUT',json.dumps({k:v for k,v in report.items() if k!='rows'}),flush=True)
print('FIRST_FAILURES',json.dumps(fail[:6]),flush=True)
