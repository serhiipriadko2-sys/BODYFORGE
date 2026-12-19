"""Static comparison of V19 and V20 on the same 13 growth steps."""
import json
from pathlib import Path
import sys
import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

root = (Path.cwd()/'.bodyforge-qa/reference-canon').resolve()
out = Path(sys.argv[sys.argv.index('--')+1]).resolve()
assert out.parent == root and out.name.startswith('reference-torso20-')


def detail(obj, slot):
    image = obj.data.materials[0].node_tree.nodes[slot].image
    w,h = image.size
    a = np.empty(w*h*4,np.float32)
    image.pixels.foreach_get(a)
    return np.rint(a.reshape(h,w,4)[:,:,:3]*255).astype(np.uint8)


def read(path):
    bpy.ops.wm.open_mainfile(filepath=str(path),load_ui=False,use_scripts=False)
    obj = bpy.data.objects['BF_Reference_FullBody_DRAFT']
    keys = {}
    for block in obj.data.shape_keys.key_blocks:
        points = np.empty(len(block.data)*3,np.float32)
        block.data.foreach_get('co',points)
        keys[block.name] = points.reshape(-1,3)
    rows = []
    for frame in range(1,14):
        bpy.context.scene.frame_set(frame)
        mesh = BVHTree.FromObject(obj,bpy.context.evaluated_depsgraph_get())
        def front(x,z):
            hit = mesh.ray_cast(Vector((x/1000,-.4,z/1000)),Vector((0,1,0)),.6)[0]
            assert hit is not None
            return round(-hit.y*1000,4)
        rows.append(dict(level=frame-1,chest=front(62,1250),
                         abs=[front(32,z) for z in range(1010,1180,10)]))
    return keys,rows,[detail(obj,s) for s in ('Image Texture','Image Texture.002')]


old,samples,src = read(root/'reference-portrait19-07dcf56c/BODYFORGE_REFERENCE_PORTRAIT19.blend')
new,current,dst = read(out/'BODYFORGE_REFERENCE_TORSO20.blend')
assert list(old)==list(new) and len(old)==31
basis = old['Basis']
locked = (basis[:,2]<=.949)|(basis[:,2]>=1.415)
assert all(np.array_equal(old[name][locked],new[name][locked]) for name in old)
changes = {}
for name in new:
    delta = (new[name]-new['Basis'])-(old[name]-old['Basis'])
    changes[name] = float(np.linalg.norm(delta,axis=1).max()*1000)
    if name.split('_')[0] in ('GLUTES','CALVES','QUADS','HAMSTRINGS','FOREARMS'):
        assert changes[name]<.001
assert all(a['chest']<b['chest'] for a,b in zip(current,current[1:]))
# Conservative two-texel margin around the UV triangles of the head.
obj = bpy.data.objects['BF_Reference_FullBody_DRAFT']
obj.data.calc_loop_triangles()
h,w = src[0].shape[:2]
uv = obj.data.uv_layers[obj.data.materials[0].node_tree.nodes['UV Map'].uv_map].data
mark = np.zeros((h,w),bool)
for tri in obj.data.loop_triangles:
    if max(basis[list(tri.vertices),2])<1.435:
        continue
    a = np.array([uv[j].uv[:] for j in tri.loops])*[w,h]
    x,y = np.maximum(0,np.floor(a.min(0)).astype(int)-2)
    u,v = np.ceil(a.max(0)).astype(int)+2
    mark[y:v,x:u]=True
counts = []
for a,b in zip(src,dst):
    diff = np.any(a!=b,axis=2)
    counts.append([int(diff.sum()),int((diff&mark).sum())])
    print('atlas',counts[-1])
    assert counts[-1][0]>0 and counts[-1][1]==0
print('LOCKED',int(locked.sum()),'KEYS',changes)
with (out/'torso-check.json').open('x') as f:
    json.dump(dict(previous=samples,rows=current,changed_mm=changes,protected=int(locked.sum()),texels=counts),f)
