import bpy,sys,json,hashlib
from pathlib import Path
from mathutils import Matrix,Vector
import math
base,candidate,out=map(Path,sys.argv[sys.argv.index('--')+1:])
from mathutils.bvhtree import BVHTree
def chest(obj):
    tree=BVHTree.FromObject(obj,bpy.context.evaluated_depsgraph_get())
    def hit(x,z):
        p=tree.ray_cast(Vector((x/1000,-.6,z/1000)),Vector((0,1,0)),.8)[0]
        assert p is not None
        return -p.y*1000
    return [[(hit(x,z)+hit(-x,z))*.5 for x in (20,40,60,80,100,120)] for z in range(970 if v30 or v31 else 1170,1321,2)]
out.mkdir()
data={}
v31 = candidate.name=='BODYFORGE_V31_RELIEF.blend'
v30 = candidate.name=='BODYFORGE_V30_TORSO.blend'
prior, current = ('V30','V31') if v31 else ('V29','V30') if v30 else ('V28','V29')
for label,p in [(prior,base),(current,candidate)]:
 bpy.ops.wm.open_mainfile(filepath=str(p),load_ui=False,use_scripts=False)
 scene=bpy.context.scene
 cam=bpy.data.objects['Reference_appearance_close'];scene.camera=cam
 cam.data.type='ORTHO';cam.data.ortho_scale=1.92;cam.data.shift_x=0;cam.data.shift_y=0
 scene.render.resolution_x=535;scene.render.resolution_y=820;scene.render.resolution_percentage=100
 scene.render.image_settings.file_format='PNG';scene.eevee.taa_render_samples=24
 obj=bpy.data.objects['BF_Reference_FullBody_DRAFT']
 lights=[l for l in scene.objects if l.type=='LIGHT' and l.data.type=='AREA']
 matrices=[l.matrix_world.copy() for l in lights]
 data[label]={'engine':scene.render.engine,'lighting':[(l.name,l.data.energy,list(l.data.color),[list(row) for row in m]) for l,m in zip(lights,matrices)],'levels':{}}
 for grade in range(0,181,15):
  scene.frame_set(1+grade//15);bpy.context.view_layer.update()
  ev=obj.evaluated_get(bpy.context.evaluated_depsgraph_get())
  world=[ev.matrix_world@v.co for v in ev.data.vertices]
  data[label]['levels'][grade]={'chest':chest(obj),'bounds':[[min(v[i] for v in world),max(v[i] for v in world)] for i in range(3)],'keys':{k.name:k.value for k in obj.data.shape_keys.key_blocks}}
  for deg in ((0,70) if grade==180 else (0,)):
   for l,m in zip(lights,matrices):l.matrix_world=Matrix.Rotation(math.radians(deg),4,'Z')@m
   for view,off in [('front',(0,-4,0)),('quarter',(-2.828,-2.828,0)),('side',(-4,0,0)),('back',(0,4,0))]:
    if grade not in (0,90,180) and view!='front':continue
    if view!='back':
        cam.data.ortho_scale=.674 if v30 or v31 else .604
        scene.render.resolution_x=740;scene.render.resolution_y=580 if v30 or v31 else 480
        target=Vector((0,0,1.152 if v30 or v31 else 1.235));cam.location=target+Vector(off);cam.rotation_euler=(target-cam.location).to_track_quat('-Z','Y').to_euler()
        scene.render.filepath=str(out/f'{label}-{grade}-{deg}-{view}-pec.png');bpy.ops.render.render(write_still=True)
    cam.data.ortho_scale=1.92
    scene.render.resolution_x=535;scene.render.resolution_y=820
    target=Vector((0,0,.875));cam.location=target+Vector(off);cam.rotation_euler=(target-cam.location).to_track_quat('-Z','Y').to_euler()
    scene.render.filepath=str(out/f'{label}-{grade}-{deg}-{view}.png');bpy.ops.render.render(write_still=True)
assert data[prior]['levels'][0]['chest']==data[current]['levels'][0]['chest']
assert data[prior]['lighting']==data[current]['lighting']
assert all(data[prior]['levels'][g]['keys']==data[current]['levels'][g]['keys'] for g in range(0,181,15))
(out/'manifest.json').write_text(json.dumps(data,indent=2))
print('MATCHED_RENDER_PASS',flush=True)
