"""Read-only topology and deformation diagnosis of the pinned trunks."""
import bpy,numpy as np,hashlib,json,math
from pathlib import Path
from collections import Counter,defaultdict
from mathutils import Quaternion,Vector
from mathutils.bvhtree import BVHTree
root=Path.cwd()/'.bodyforge-qa/reference-canon'
src=root/'reference-foot-repair-run01/BODYFORGE_REFERENCE_FOOT_REPAIR.blend'
pin='3c9e0b0ef0db3c140d17d49edddd0c3d5316d7a1b059c987299d4e5eb4cc22fc'
assert hashlib.sha256(src.read_bytes()).hexdigest()==pin
out=root/'garment-seam-diagnosis-20261211';assert not out.exists()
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
polyids=np.array([t.polygon_index for t in o.data.loop_triangles])
polys=[tuple(p.vertices) for p in o.data.polygons]
uv={layer.name:[[(float(layer.data[l].uv[0]),float(layer.data[l].uv[1])) for l in p.loop_indices] for p in o.data.polygons] for layer in o.data.uv_layers}
def state(left,right,flexL,flexR,lv):
 for side,sign,ang,flex in [('L',1,left,flexL),('R',-1,right,flexR)]:
  bone=rig.pose.bones['thigh_'+side];bone.rotation_mode='QUATERNION';rot=bone.bone.matrix_local.to_quaternion().inverted()
  bone.rotation_quaternion=Quaternion(rot@Vector((0,1,0)),math.radians(sign*ang))@Quaternion(rot@Vector((1,0,0)),math.radians(flex))
 for z in zones:ctrl[z]=float(lv)
 ctrl.update_tag();bpy.context.view_layer.update()
edgefaces=defaultdict(list)
for i,f in enumerate(F):
 for j in range(3):edgefaces[tuple(sorted((int(f[j]),int(f[(j+1)%3]))))].append(i)
states=[(a,b,f,g,lv) for a,b,f,g in [(0,0,0,0),(1.5,1.5,0,0),(3,3,0,0),(4.5,4.5,0,0),(6,6,0,0),(0,4.5,0,0),(4.5,0,0,0),(3,3,10,-10),(3,3,20,20),(3,3,30,0),(3,3,0,30)] for lv in (0,6,12)]
rows=[];union=set();cu=set();poses=[];Bposes=[]
for s in states:
 state(*s);p=ev(o);b=ev(body);sp=pairs(p,F);gp=tree(p,F).overlap(tree(b,BF))
 union|=sp;cu|=set(gp);poses.append(p);Bposes.append(b)
 rows.append(dict(state=s,selfPairs=sorted([list(x) for x in sp]),bodyPairs=sorted([list(x) for x in gp])))
ids=sorted({int(v) for ab in union for k in ab for v in F[k]})
faceids=sorted({k for ab in union for k in ab})
print('MESH',len(P),len(polys),len(F),'polygonSizes',dict(Counter(map(len,polys))),'edgeIncidence',dict(Counter(map(len,edgefaces.values()))),'UV',list(uv),flush=True)
print('SELF_CONTACT_UNION',len(union),'faces',len(faceids),'vertices',len(ids),'polygonSizes',dict(Counter(len(polys[polyids[i]]) for i in faceids)),flush=True)
print('BODY_CONTACT_UNION',len(cu),'clothFaces',len({a for a,b in cu}),flush=True)
info=[]
for i in faceids:
 f=F[i];p=P[f];n=np.cross(p[1]-p[0],p[2]-p[0])
 info.append(dict(triangle=i,polygon=int(polyids[i]),vertices=f.tolist(),restCenter=p.mean(0).tolist(),restAreaMm2=float(np.linalg.norm(n)*.5e6),adjacent=[edgefaces[tuple(sorted((int(f[j]),int(f[(j+1)%3]))))] for j in range(3)]))
print('CONTACT_FACE_INFO',json.dumps(info[:15]),flush=True)
out.mkdir()
(out/'diagnosis.json').write_text(json.dumps(dict(status='READ_ONLY',sourceSha256=pin,vertices=len(P),faces=len(polys),triangles=len(F),polygonSizes=dict(Counter(map(len,polys))),edgeIncidence=dict(Counter(map(len,edgefaces.values()))),uvLayers=list(uv),selfUnion=len(union),bodyUnion=len(cu),contactVertices=ids,contactFaces=info,states=rows),indent=2),encoding='utf-8')
np.savez_compressed(out/'mesh-states.npz',rest=P,triangles=F,polygonIds=polyids,clothStates=np.array(poses),bodyStates=np.array(Bposes),bodyTriangles=BF)
print('DIAGNOSIS_PASS',flush=True)
