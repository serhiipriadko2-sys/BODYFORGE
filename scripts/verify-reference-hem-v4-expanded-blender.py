"""Bounded hem fairing search on V3; exact source and immutable scene.
Fast linear-blend proxy is independently calibrated against Blender.
All candidates are in-memory; no scene or GLB is saved.
"""
import bpy,numpy as np,hashlib,json,math
from pathlib import Path
from mathutils import Quaternion,Vector
from mathutils.bvhtree import BVHTree
from collections import defaultdict
root=Path.cwd()/'.bodyforge-qa/reference-canon'
src=root/'reference-garment-hem-run01/BODYFORGE_REFERENCE_GARMENT_HEM.blend'
pin='0d8d562c92abcc1b82b903a69cbde8f15e53fbb80e25ccc35a7133b5af243b72'
sha=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
assert sha(src)==pin

diag=json.loads((root/'garment-hem-finish-diagnosis-20261211.json').read_text(encoding='utf-8'));assert diag['sourceSha256']==pin
hold=json.loads((root/'garment-seam-cut-v3-holdout-20261211/results.json').read_text(encoding='utf-8'));assert hold['failures']==0
bpy.ops.wm.open_mainfile(filepath=str(src),load_ui=False,use_scripts=False)
o=bpy.data.objects['BF_Reference_ShortTrunks_DRAFT'];rig=bpy.data.objects['BF_Reference_Rig_DRAFT'];body=bpy.data.objects['BF_Reference_FullBody_DRAFT'];ctrl=bpy.data.objects['BF_REFERENCE_LEVELS_0_TO_12'];ctrl.animation_data_clear()
zones='shoulders biceps triceps forearms chest abs obliques quads hamstrings glutes calves traps lats midback lowerback'.split()
def ev(o):
 e=o.evaluated_get(bpy.context.evaluated_depsgraph_get());m=e.to_mesh();a=np.array([v.co[:] for v in m.vertices],np.float64);e.to_mesh_clear();return a
def tri(o):
 o.data.calc_loop_triangles();return np.array([t.vertices[:] for t in o.data.loop_triangles])
def tree(p,f):return BVHTree.FromPolygons(p.tolist(),f.tolist(),all_triangles=True)
def pairs(p,f):
 t=tree(p,f);return {(a,b) for a,b in t.overlap(t) if a<b and not np.any(f[a,:,None]==f[b,None,:])}
F=tri(o);BF=tri(body);orig={k.name:np.array([v.co[:] for v in k.data],np.float32) for k in o.data.shape_keys.key_blocks};P=orig['Basis'].astype(np.float64)
def state(c):
 left,right,flexL,flexR=c['pose']
 for side,sign,ang,flex in [('L',1,left,flexL),('R',-1,right,flexR)]:
  bone=rig.pose.bones['thigh_'+side];bone.rotation_mode='QUATERNION';rot=bone.bone.matrix_local.to_quaternion().inverted()
  bone.rotation_quaternion=Quaternion(rot@Vector((0,1,0)),math.radians(sign*ang))@Quaternion(rot@Vector((1,0,0)),math.radians(flex))
 for z,v in zip(zones,c['levels']):ctrl[z]=float(v)
 ctrl.update_tag();bpy.context.view_layer.update()
# Actual V3 vs reopened V4 in 52 trajectory samples and 32 new random states.
from pathlib import Path
src4=root/'reference-garment-hem-finish-run01/BODYFORGE_REFERENCE_GARMENT_HEM_FINISH.blend'
assert sha(src4)=='be467131769ebf1b7812c349444fb7d1d9ad3a1e1a15ab9950dffc7d3317e6e9'
report=json.loads((root/'garment-hem-reserve-probe-20261211/results.json').read_text(encoding='utf-8'))
assert report['v4Sha256']==sha(src4)
cases=report['expandedCases'].copy()
rng=np.random.default_rng(197561)
for _ in range(32):cases.append(dict(pose=[float(rng.uniform(-3,8)),float(rng.uniform(-3,8)),float(rng.uniform(-15,45)),float(rng.uniform(-15,45))],levels=rng.integers(0,13,15).tolist(),kind='reserve_new_holdout'))
def metrics_for(p):
 e=p[F[:,1]]-p[F[:,0]];f=p[F[:,2]]-p[F[:,0]]
 area=np.linalg.norm(np.cross(e,f),axis=1)
 shape=2*math.sqrt(3)*area/np.maximum((e*e).sum(1)+(f*f).sum(1)+((e-f)**2).sum(1),1e-20)
 return area,shape
baseline=[]
for c in cases:
 state(c);p=ev(o);b=ev(body);sp=pairs(p,F);gp=set(tree(p,F).overlap(tree(b,BF)))
 baseline.append((p,hashlib.sha256(b.tobytes()).hexdigest(),sp,gp))
bpy.ops.wm.open_mainfile(filepath=str(src4),load_ui=False,use_scripts=False)
o=bpy.data.objects['BF_Reference_ShortTrunks_DRAFT'];rig=bpy.data.objects['BF_Reference_Rig_DRAFT'];body=bpy.data.objects['BF_Reference_FullBody_DRAFT'];ctrl=bpy.data.objects['BF_REFERENCE_LEVELS_0_TO_12'];ctrl.animation_data_clear()
assert np.array_equal(tri(o),F) and np.array_equal(tri(body),BF)
rows=[]
for i,c in enumerate(cases):
 state(c);p=ev(o);b=ev(body);op,h,osp,ogp=baseline[i]
 assert hashlib.sha256(b.tobytes()).hexdigest()==h
 sp=pairs(p,F);gp=set(tree(p,F).overlap(tree(b,BF)))
 A,Q=metrics_for(op);B,S=metrics_for(p);rat=B/np.maximum(A,1e-20)
 r=dict(index=i,case=c,oldSelf=len(osp),oldBody=len(ogp),selfPairs=len(sp),bodyPairs=len(gp),addedSelf=len(sp-osp),addedBody=len(gp-ogp),minArea=float(rat.min()),minShapeRatio=float((S/np.maximum(Q,1e-20)).min()),absoluteMinShape=float(S.min()),worstTriangle=int(rat.argmin()))
 rows.append(r)
out=root/'garment-hem-v4-expanded-actual-20261211.json';assert not out.exists()
summary=dict(status='V4_ACTUAL_EXPANDED_READ_ONLY',sourceV3Sha256=pin,sourceV4Sha256=sha(src4),cases=len(rows),trajectoryCases=52,newRandomCases=32,zeroContactCases=sum(not(x['selfPairs'] or x['bodyPairs']) for x in rows),newContactCases=sum(bool(x['addedSelf'] or x['addedBody']) for x in rows),minArea=min(x['minArea'] for x in rows),minShapeRatio=min(x['minShapeRatio'] for x in rows),absoluteMinShape=min(x['absoluteMinShape'] for x in rows),worst=min(rows,key=lambda x:x['minArea']),failures=[x for x in rows if x['selfPairs'] or x['bodyPairs']],rows=rows)
out.write_text(json.dumps(summary,indent=2,allow_nan=False),encoding='utf-8')
print('V4_EXPANDED_ACTUAL',json.dumps({k:v for k,v in summary.items() if k not in ('rows','failures')}),flush=True)
