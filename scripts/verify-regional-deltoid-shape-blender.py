import bpy, numpy as np
from pathlib import Path
p=Path(bpy.data.filepath).parent
scene=bpy.context.scene
parts=['BF_Foundation_'+s for s in ('Skin','TorsoSkin','Shorts','Shirt')]
assert scene.frame_start==1 and scene.frame_end==13
assert len([o for o in bpy.data.objects if o.type=='MESH'])==8
assert len([o for o in bpy.data.objects if o.type=='CAMERA'])==2
assert sum(len(o.data.vertices) for o in bpy.data.objects if o.type=='MESH')==123922
assert all(o.data.has_custom_normals for o in bpy.data.objects if o.type=='MESH')
def points(mesh):
    a=np.empty(len(mesh.vertices)*3,np.float32);mesh.vertices.foreach_get('co',a)
    return a
def keypoints(k):
    a=np.empty(len(k.data)*3,np.float32);k.data.foreach_get('co',a)
    return a
err=0.; checks=0; extra_count=0
for name in parts:
    a=bpy.data.objects['A baseline '+name]
    b=bpy.data.objects['B deltoid '+name]
    assert len(a.data.vertices)==len(b.data.vertices)
    assert np.array_equal(keypoints(a.data.shape_keys.key_blocks['Basis']),keypoints(b.data.shape_keys.key_blocks['Basis']))
    extra=b.data.shape_keys.key_blocks.get('Deltoid art correction')
    extra_count+=extra is not None
    d=(keypoints(extra)-keypoints(b.data.shape_keys.key_blocks['Basis'])) if extra else np.zeros(len(b.data.vertices)*3,np.float32)
    for level in range(13):
        scene.frame_set(level+1)
        for obj in (a,b):
            blocks=obj.data.shape_keys.key_blocks
            for key,expected in [('Shoulder volume',level/12),('Shoulder relief',.35*(level/12)+.65*(level/12)**2),('Deltoid art correction',level/12)]:
                if blocks.get(key): assert abs(blocks[key].value-expected)<1e-6
        dep=bpy.context.evaluated_depsgraph_get()
        ea,eb=a.evaluated_get(dep),b.evaluated_get(dep)
        pa,pb=points(ea.to_mesh()),points(eb.to_mesh())
        ea.to_mesh_clear();eb.to_mesh_clear()
        e=float(np.max(abs(pb-pa-d*(level/12))))
        err=max(err,e);checks+=1
        assert e<2e-6
assert extra_count==3
for name in ('level01-front.png','level06-front.png','level12-front.png','level12-back.png','level12-shirt.png'):
    img=bpy.data.images.load(str(p/name),check_existing=False)
    assert tuple(img.size)==(1500,1000)
    a=np.empty(len(img.pixels),np.float32);img.pixels.foreach_get(a)
    assert np.isfinite(a).all() and float(np.std(a[::4]))>.03
    bpy.data.images.remove(img)
print('DELTOID_READBACK_PASS',checks,'mesh/level pairs',extra_count,'corrected surfaces','max error m',err,'5 decoded nonblank renders',flush=True)
