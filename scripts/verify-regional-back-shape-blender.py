"""Independent saved posterior geometry review read-back."""
import bpy,sys,importlib
from pathlib import Path
import numpy as np
sys.dont_write_bytecode=True
sys.path.insert(0,str(Path(__file__).resolve().parent))
s=importlib.import_module('author-regional-back-shape-blender')
q,d=s.q,s.d
model,field=map(lambda x:Path(x).resolve(),sys.argv[sys.argv.index('--')+1:])
parts,_=d.load_parts(model,field)
out=Path(bpy.data.filepath).parent
raw=(out/'back-shape-candidate.bin').read_bytes()
assert q.sha(raw)=='32d8a96cf8ccbb896e63dd3fb5ebd8f2f94fa7adc56bd25f484e1040fab40d7f'
_,a,b=s.state(parts,q.fields(raw),'solid',s.b.BACK,12,3)
a,b=(d.posed(parts,x,'neutral') for x in (a,b))
meshes=[o for o in bpy.data.objects if o.type=='MESH']
assert len(meshes)==8 and sum(len(o.data.vertices) for o in meshes)==123922
assert all(o.data.has_custom_normals for o in meshes)
assert bpy.context.scene.camera.name=='Back'
assert len([o for o in bpy.data.objects if o.type=='CAMERA'])==2
for tag,expected in (('A original geometry',a),('B relaxed geometry',b)):
    for name,v in parts.items():
        obj=bpy.data.objects[tag+' '+name];mesh=obj.data
        raw=np.empty(len(mesh.vertices)*3,np.float32);mesh.vertices.foreach_get('co',raw)
        assert np.array_equal(raw.reshape(-1,3),d.coords(expected[name]))
        f=np.empty(len(mesh.polygons)*3,np.int32);mesh.polygons.foreach_get('vertices',f)
        assert np.array_equal(f.reshape(-1,3),v['f'])
        assert obj.hide_render==name.endswith('Shirt')
        ns=np.empty(len(mesh.corner_normals)*3,np.float32);mesh.corner_normals.foreach_get('vector',ns)
        assert np.isfinite(ns).all()
for name in ('all00','all06','all12','all12-oblique','all12-shirt','traps12','lats12','midback12'):
    img=bpy.data.images.load(str(out/(name+'.png')),check_existing=False)
    assert tuple(img.size)==(1500,1000)
    px=np.empty(len(img.pixels),np.float32);img.pixels.foreach_get(px)
    assert np.isfinite(px).all() and float(np.std(px[::4]))>.03
    bpy.data.images.remove(img)
print('BACK_SHAPE_READBACK_PASS',len(meshes),'meshes',sum(len(o.data.vertices) for o in meshes),'vertices, exact geometry and indices, 8 decoded PNGs',flush=True)
