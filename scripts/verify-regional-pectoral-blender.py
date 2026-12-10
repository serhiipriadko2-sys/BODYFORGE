"""Independent read-back of the saved smooth chest comparison."""
import bpy
import sys
import importlib
from pathlib import Path
import numpy as np
sys.dont_write_bytecode=True
sys.path.insert(0,str(Path(__file__).resolve().parent))
m=importlib.import_module('author-regional-pectoral-smooth-v2-blender')
d,q=m.d,m.q
model,field=map(lambda x:Path(x).resolve(),sys.argv[sys.argv.index('--')+1:])
parts,_=m.load(model,field)
_,_,a,b=m.state(parts,'solid',12,6,3)
a,b=(d.posed(parts,x,'neutral') for x in (a,b))
meshes=[o for o in bpy.data.objects if o.type=='MESH']
assert len(meshes)==8 and sum(len(o.data.vertices) for o in meshes)==123922
assert all(o.data.has_custom_normals for o in meshes)
assert bpy.context.scene.camera.name=='Front'
assert len([o for o in bpy.data.objects if o.type=='CAMERA'])==2
err=0.
for prefix,expected in (('A original chest ',a),('B smooth fan ',b)):
    for name in q.PARTS:
        obj=bpy.data.objects[prefix+name]
        mesh=obj.data
        raw=np.empty(len(mesh.vertices)*3,np.float32)
        mesh.vertices.foreach_get('co',raw)
        pos=d.coords(expected[name])
        assert raw.size==pos.size
        e=float(np.max(abs(raw.reshape(-1,3)-pos)));err=max(err,e)
        assert e<2e-6
        f=np.empty(len(mesh.polygons)*3,np.int32)
        mesh.polygons.foreach_get('vertices',f)
        assert np.array_equal(f.reshape(-1,3),parts[name]['f'])
        assert np.isfinite(raw).all()
        assert obj.hide_render==name.endswith('Shirt')
out=Path(bpy.data.filepath).parent
for name in ('level01-front.png','level06-front.png','level12-front.png','level12-oblique.png','level12-shirt.png'):
    img=bpy.data.images.load(str(out/name),check_existing=False)
    assert tuple(img.size)==(1500,1000)
    px=np.empty(len(img.pixels),np.float32);img.pixels.foreach_get(px)
    assert np.isfinite(px).all() and float(np.std(px[::4]))>.03
    bpy.data.images.remove(img)
print('PECTORAL_READBACK_PASS',len(meshes),'meshes',sum(len(o.data.vertices) for o in meshes),'vertices',err,'max error m, 5 PNGs',flush=True)
