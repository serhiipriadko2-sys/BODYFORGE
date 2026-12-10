"""Independent read-back of posterior normal-only Blender review."""
import bpy,sys,importlib
from pathlib import Path
import numpy as np
sys.dont_write_bytecode=True
sys.path.insert(0,str(Path(__file__).resolve().parent))
b=importlib.import_module('author-original-back-normals-blender')
q,d=b.q,b.d
model,field=map(lambda x:Path(x).resolve(),sys.argv[sys.argv.index('--')+1:])
parts,_=d.load_parts(model,field)
meshes=[o for o in bpy.data.objects if o.type=='MESH']
assert len(meshes)==8 and sum(len(o.data.vertices) for o in meshes)==123922
assert all(o.data.has_custom_normals for o in meshes)
assert bpy.context.scene.camera.name=='Back'
assert len([o for o in bpy.data.objects if o.type=='CAMERA'])==2
changes=0
for name,v in parts.items():
    expected=d.coords(q.skin(q.morph(v['p'],v['ch'],'solid',b.lv(b.BACK,12,3),'baseline'),v['mats']['neutral']))
    normals=[]
    for tag in ('A original normals','B revised normals'):
        obj=bpy.data.objects[tag+' '+name];mesh=obj.data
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
for name in ('all00','all06','all12','all12-oblique','all12-shirt','traps12','lats12','midback12','lowerback12'):
    img=bpy.data.images.load(str(out/(name+'.png')),check_existing=False)
    assert tuple(img.size)==(1500,1000)
    px=np.empty(len(img.pixels),np.float32);img.pixels.foreach_get(px)
    assert np.isfinite(px).all() and float(np.std(px[::4]))>.03
    bpy.data.images.remove(img)
print('BACK_READBACK_PASS',len(meshes),'meshes',sum(len(o.data.vertices) for o in meshes),'vertices',changes,'changed corner normals, 9 decoded PNGs',flush=True)
