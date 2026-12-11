"""Scene-level acceptance for the static, surface-fitted lash candidate."""
import bpy,json,numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
name='BF_Foundation_Lashes_reference'
o=bpy.data.objects.get(name)
assert o is not None, 'Missing surface-fitted lash object'
assert o.type=='MESH' and o.parent_type=='BONE' and o.parent_bone=='head'
roots=json.loads(o['root_points']);count=int(o['strand_count'])
assert 100<=count<=160 and len(roots)==count
bpy.context.scene.frame_set(1);bpy.context.view_layer.update()
body=bpy.data.objects['BF_Reference_FullBody_DRAFT'];body.data.calc_loop_triangles()
p=np.array([v.co[:] for v in body.data.shape_keys.key_blocks['Basis'].data]);f=[t.vertices[:] for t in body.data.loop_triangles]
t=BVHTree.FromPolygons(p.tolist(),f,all_triangles=True)
distances=[t.find_nearest(Vector(v))[3] for v in roots]
assert max(distances)<.00025 and min(distances)>.000015,distances
lp=np.array([o.matrix_world@v.co for v in o.data.vertices]);assert np.isfinite(lp).all();o.data.calc_loop_triangles();lf=[t.vertices[:] for t in o.data.loop_triangles]
lt=BVHTree.FromPolygons(lp.tolist(),lf,all_triangles=True)
for side in ('L','R'):
 for part in ('Eye','Iris'):
  e=bpy.data.objects['BF_Foundation_'+part+'_'+side];e.data.calc_loop_triangles()
  ep=[e.matrix_world@v.co for v in e.data.vertices];ef=[t.vertices[:] for t in e.data.loop_triangles]
  assert not lt.overlap(BVHTree.FromPolygons(ep,ef,all_triangles=True)),part+' intersection'
assert not lt.overlap(t), 'Lashes intersect face'
print('LASH_SCENE_CONTRACT_PASS',json.dumps({'strands':count,'vertices':len(lp),'rootMaxDistanceM':max(distances),'eyeIntersections':0,'faceIntersections':0}))
