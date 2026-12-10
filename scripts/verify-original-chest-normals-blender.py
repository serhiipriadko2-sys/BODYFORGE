"""Independent read-back of the normal-only Blender review."""
import bpy
import sys
import importlib
from pathlib import Path
import numpy as np
sys.dont_write_bytecode=True
sys.path.insert(0,str(Path(__file__).resolve().parent))
m=importlib.import_module('author-original-chest-normals-blender')
d,q=m.d,m.q
model,field=map(lambda x:Path(x).resolve(),sys.argv[sys.argv.index('--')+1:])
parts,_=d.load_parts(model,field)
meshes=[o for o in bpy.data.objects if o.type=='MESH']
assert len(meshes)==8 and sum(len(o.data.vertices) for o in meshes)==123922
assert all(o.data.has_custom_normals for o in meshes)
assert bpy.context.scene.camera.name=='Front'
assert len([o for o in bpy.data.objects if o.type=='CAMERA'])==2
changes=0
for name,v in parts.items():
    expected=d.coords(q.skin(q.morph(v['p'],v['ch'],'solid',m.levels(12,3),'baseline'),v['mats']['neutral']))
    a=bpy.data.objects['A original normals '+name]
    b=bpy.data.objects['B revised normals '+name]
    normals=[]
    for obj in (a,b):
        mesh=obj.data
        raw=np.empty(len(mesh.vertices)*3,np.float32);mesh.vertices.foreach_get('co',raw)
        assert np.array_equal(raw.reshape(-1,3),expected)
        f=np.empty(len(mesh.polygons)*3,np.int32);mesh.polygons.foreach_get('vertices',f)
        assert np.array_equal(f.reshape(-1,3),v['f'])
        assert obj.hide_render==name.endswith('Shirt')
        ns=np.empty(len(mesh.corner_normals)*3,np.float32);mesh.corner_normals.foreach_get('vector',ns)
        assert np.isfinite(ns).all()
        normals.append(ns)
    changes+=int(np.count_nonzero(np.any(normals[0].reshape(-1,3)!=normals[1].reshape(-1,3),axis=1)))
assert changes>0
out=Path(bpy.data.filepath).parent
for name in ('level00-front.png','level01-front.png','level06-front.png','level12-front.png','level12-oblique.png','level12-shirt.png'):
    img=bpy.data.images.load(str(out/name),check_existing=False)
    assert tuple(img.size)==(1500,1000)
    px=np.empty(len(img.pixels),np.float32);img.pixels.foreach_get(px)
    assert np.isfinite(px).all() and float(np.std(px[::4]))>.03
    bpy.data.images.remove(img)
print('NORMAL_READBACK_PASS',len(meshes),'meshes',sum(len(o.data.vertices) for o in meshes),'vertices',changes,'changed evaluated corner normals, 6 decoded PNGs',flush=True)
