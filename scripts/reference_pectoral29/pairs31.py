"""Hold 13 zones fixed and sweep the full 13 x 13 abdominal interaction grid."""
import bpy,sys,numpy as np,json
from pathlib import Path
from mathutils.bvhtree import BVHTree
p,out=map(Path,sys.argv[sys.argv.index('--')+1:])
bpy.ops.wm.open_mainfile(filepath=str(p),load_ui=False,use_scripts=False)
sc=bpy.context.scene
o=bpy.data.objects['BF_Reference_FullBody_DRAFT']
cl=bpy.data.objects['BF_Reference_ShortTrunks_DRAFT']
def ev(ob):
 d=bpy.context.evaluated_depsgraph_get();v=ob.evaluated_get(d).data.vertices
 a=np.empty(3*len(v),np.float32);v.foreach_get('co',a);return a.reshape(-1,3)
def faces(ob):
 ob.data.calc_loop_triangles()
 return np.array([t.vertices[:] for t in ob.data.loop_triangles])
fa,fc=faces(o),faces(cl)
def normals(p):
 a,b,c=p[fa].transpose(1,0,2);return np.cross(b-a,c-a)
from mathutils import Vector
out.mkdir()
zones='shoulders biceps triceps forearms chest abs obliques quads hamstrings glutes calves traps lats midback lowerback'.split()
sc.frame_set(1)
ctrl=bpy.data.objects['BF_REFERENCE_LEVELS_0_TO_12']
ctrl.animation_data_clear()
def set_values(levels):
 for z in zones:ctrl[z]=float(levels.get(z,0))
 ctrl.update_tag();bpy.context.view_layer.update()
 for z in zones:
  t=levels.get(z,0)/12
  for key,val in (('VOLUME',t),('RELIEF',.35*t+.65*t*t)):
   assert abs(o.data.shape_keys.key_blocks[z.upper()+'_'+key].value-val)<2e-6
def check():
 p=ev(o);c=ev(cl)
 assert np.isfinite(p).all()
 body=BVHTree.FromPolygons(p.tolist(),fa.tolist(),all_triangles=True)
 fabric=BVHTree.FromPolygons(c.tolist(),fc.tolist(),all_triangles=True)
 assert not body.overlap(fabric)
 pairs=[(u,v) for u,v in body.overlap(body) if u<v and not set(fa[u]).intersection(fa[v])]
 assert not pairs,pairs[:5]
 return p
set_values({})
base=check()
solo={}
for z in ('abs','obliques'):
 for i in range(13):
  set_values({z:i});solo[z,i]=ev(o)-base
residual=[]
for i in range(13):
 for j in range(13):
  set_values({'abs':i,'obliques':j})
  p=check()
  err=float(np.max(abs(p-base-solo['abs',i]-solo['obliques',j])))
  assert err<2e-6,(i,j,err)
  residual.append(err)
cam=bpy.data.objects['Reference_appearance_close'];sc.camera=cam
cam.data.type='ORTHO';cam.data.ortho_scale=.638;cam.data.shift_x=0;cam.data.shift_y=0
sc.render.resolution_x=720;sc.render.resolution_y=566;sc.render.resolution_percentage=100
sc.render.image_settings.file_format='PNG';sc.eevee.taa_render_samples=24
target=Vector((0,0,1.151));cam.location=target+Vector((0,-4,0));cam.rotation_euler=(target-cam.location).to_track_quat('-Z','Y').to_euler()
cases={'start':{},'chest':{'chest':12},'abs':{'abs':12},'obliques':{'obliques':12},'torso':{'chest':12,'abs':12,'obliques':12},'all':{z:12 for z in zones}}
for name,levels in cases.items():
 set_values(levels);check()
 sc.render.filepath=str(out/(name+'.png'));bpy.ops.render.render(write_still=True)
with (out/'pairs.json').open('x') as stream:json.dump(dict(frames=cases,rows='abs',columns='obliques',residualM=residual),stream,indent=2)
print('PAIR_GRID_PASS',len(residual),max(residual))
