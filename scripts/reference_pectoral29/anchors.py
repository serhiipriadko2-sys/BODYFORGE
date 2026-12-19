import bpy,sys,json,numpy as np
from pathlib import Path
from mathutils import Quaternion
src, cand=(Path(a) for a in sys.argv[sys.argv.index('--')+1:])
v31=(cand/'BODYFORGE_V31_RELIEF.blend').exists()
v30=(cand/'BODYFORGE_V30_TORSO.blend').exists()
p=cand/('BODYFORGE_V31_RELIEF.blend' if v31 else 'BODYFORGE_V30_TORSO.blend' if v30 else 'BODYFORGE_V29_PECTORAL.blend')
bpy.ops.wm.open_mainfile(filepath=str(p),load_ui=False,use_scripts=False)
o=bpy.data.objects['BF_Reference_FullBody_DRAFT']
q=np.array([v.co[:] for v in o.data.shape_keys.key_blocks[0].data])
b=json.loads((src/'anchors.json').read_text())['base']
# Include dedicated lower-chest anchors inside and immediately outside the edited region.
if v31:
    assert len(b)==88
    # Extra points on both lateral abdominal walls and the costal margin.
    pts=np.concatenate([np.array(b),np.array([[s*x,z,y] for s in (-1,1) for x,y in ((.075,.120),(.095,.109),(.118,.095)) for z in (.995,1.072,1.132,1.202)])])
elif v30:
    assert len(b)==70
    pts = np.concatenate([np.array(b),np.array([[s*x,z,y] for s in (-1,1) for x in (.018,.034,.051) for z,y in ((1.046,.13),(1.108,.13),(1.165,.125))])])
else:
    pts = np.concatenate([np.array(b), np.array([[s*x,z,y] for s in (-1,1) for x in (.035,.085,.118) for z,y in ((1.20,.135),(1.24,.14),(1.285,.134))])])
def up(p):return p[:,[0,2,1]]*np.array([1,1,-1])
indices=np.argmin(np.linalg.norm(up(q)[:,None,:]-pts[None,:,:],axis=2),axis=0)
added=24 if v31 else 18
assert len(set(indices[-added:]))==added
rig=bpy.data.objects['BF_Reference_Rig_DRAFT'];h=rig.pose.bones['head'];h.rotation_mode='QUATERNION';h.rotation_quaternion=Quaternion((1,0,0,0))
rows=[]
for f in range(1,14):
 bpy.context.scene.frame_set(f)
 e=o.evaluated_get(bpy.context.evaluated_depsgraph_get());p=e.to_mesh()
 v=np.empty(len(p.vertices)*3,np.float32);p.vertices.foreach_get('co',v);e.to_mesh_clear()
 M=np.asarray(e.matrix_world);x=v.reshape(-1,3)@M[:3,:3].T+M[:3,3]
 rows.append(dict(level=f-1, angles=[0,0,0],positions=up(x[indices]).tolist()))
(cand/'anchors.json').write_text(json.dumps(dict(base=up(q[indices]).tolist(),rows=rows),allow_nan=False))
print('ANCHORS',len(indices),len(rows))
