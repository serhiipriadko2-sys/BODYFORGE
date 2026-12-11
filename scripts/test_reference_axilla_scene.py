"""Scene regression: the review pose must not self-intersect at the axilla.
This deliberately fails on the previous pectoral source before correction.
Use -- <blend_path>; existing source and candidate files are read-only.
"""
import bpy,numpy as np,sys,json
from pathlib import Path
from mathutils.bvhtree import BVHTree
args=sys.argv[sys.argv.index('--')+1:]
assert len(args)==1
bpy.ops.wm.open_mainfile(filepath=str(Path(args[0])),load_ui=False,use_scripts=False)
body=bpy.data.objects['BF_Reference_FullBody_DRAFT'];body.data.calc_loop_triangles();f=np.array([t.vertices[:] for t in body.data.loop_triangles]);base=np.array([v.co[:] for v in body.data.shape_keys.key_blocks['Basis'].data])
local=(abs(base[:,0])>.14)&(abs(base[:,0])<.31)&(base[:,2]>1.10)&(base[:,2]<1.43)
rows=[]
for frame in (1,7,13):
 bpy.context.scene.frame_set(frame);bpy.context.view_layer.update();e=body.evaluated_get(bpy.context.evaluated_depsgraph_get());mesh=e.to_mesh();p=np.array([v.co[:] for v in mesh.vertices]);e.to_mesh_clear()
 t=BVHTree.FromPolygons(p.tolist(),f.tolist(),all_triangles=True);pairs=[]
 for a,b in t.overlap(t):
  if a>=b or np.any(f[a,:,None]==f[b,None,:]):continue
  if np.any(local[np.concatenate([f[a],f[b]])]):pairs.append((a,b))
 rows.append(dict(frame=frame,axillaPairs=len(pairs)))
print('AXILLA_SCENE_REGRESSION',json.dumps(rows),flush=True)
assert all(r['axillaPairs']==0 for r in rows), 'Axilla intersections remain in review pose'
print('AXILLA_SCENE_CONTRACT_PASS',len(rows),flush=True)
