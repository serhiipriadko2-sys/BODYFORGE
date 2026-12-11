"""Independent eye surface experiment: replace raised iris overlays with a
packed continuous globe texture. Preserve existing globe and skin geometry.
"""
import bpy,numpy as np,math,json,hashlib,struct,zlib
from pathlib import Path
from mathutils import Vector
from mathutils.bvhtree import BVHTree
QA=Path.cwd()/'.bodyforge-qa/reference-canon'
SRC=QA/'reference-portrait-lashes-run01/BODYFORGE_REFERENCE_PORTRAIT.blend'
OUT=QA/'reference-eye-surface-run01'
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
SOURCE='ddf13e64661de752f3e7ac52f762a28a3254f30a059c188d0c19435bd06ea8a3'
assert sha(SRC)==SOURCE and not OUT.exists()
bpy.ops.wm.open_mainfile(filepath=str(SRC),load_ui=False,use_scripts=False)
scene=bpy.context.scene;scene.frame_set(1);bpy.context.view_layer.update()
body=bpy.data.objects['BF_Reference_FullBody_DRAFT'];trunks=bpy.data.objects['BF_Reference_ShortTrunks_DRAFT'];rig=bpy.data.objects['BF_Reference_Rig_DRAFT'];lash=bpy.data.objects['BF_Foundation_Lashes_reference']
globes=[bpy.data.objects['BF_Foundation_Eye_'+s] for s in ('L','R')]
irises=[bpy.data.objects['BF_Foundation_Iris_'+s] for s in ('L','R')]
kept=[o for o in bpy.data.objects if o.type=='MESH' and (o in (body,trunks) or o.name.startswith('BF_Foundation_')) and o not in irises]
def frozen():
 h=hashlib.sha256()
 for o in sorted(kept,key=lambda o:o.name):
  h.update(o.name.encode());h.update(np.asarray([v.co[:] for v in o.data.vertices],np.float32).tobytes());h.update(np.asarray([l.vertex_index for l in o.data.loops],np.int32).tobytes())
  h.update(np.asarray(o.matrix_world,np.float32).tobytes())
  if o.data.shape_keys:
   for k in o.data.shape_keys.key_blocks:h.update(k.name.encode());h.update(np.asarray([v.co[:] for v in k.data],np.float32).tobytes())
 return h.hexdigest()
def tree(o):
 e=o.evaluated_get(bpy.context.evaluated_depsgraph_get());m=e.to_mesh();m.calc_loop_triangles()
 p=[e.matrix_world@v.co for v in m.vertices];f=[t.vertices[:] for t in m.loop_triangles];e.to_mesh_clear()
 return BVHTree.FromPolygons(p,f,all_triangles=True)
def contacts():
 t=tree(body);l=tree(lash)
 return {o.name:dict(skin=sorted(t.overlap(tree(o))),lashes=sorted(l.overlap(tree(o)))) for o in globes}
oldcontacts=contacts();assert all(not x['lashes'] for x in oldcontacts.values())
protected=frozen();OUT.mkdir(exist_ok=False)
cam=bpy.data.objects['Reference_appearance_close'];renders=[]
def render(name,view):
 scene.frame_set(1);bpy.context.view_layer.update();at=Vector((0,-.035,1.565))
 cam.location=at+Vector({'front':(0,-4,0),'side':(-4,0,0),'quarter':(-2.828,-2.828,0)}[view]);cam.rotation_euler=(at-cam.location).to_track_quat('-Z','Y').to_euler();cam.data.ortho_scale=.34;scene.camera=cam;scene.render.resolution_x=720;scene.render.resolution_y=720;scene.render.filepath=str(OUT/(name+'.png'));bpy.ops.render.render(write_still=True);renders.append(name+'.png')
for view in ('front','side','quarter'):render('prior-'+view,view)
# Equirectangular layout: front at u=.5, seam at back. Color calculated
# from projected sphere radius. No baked catchlights or face shadows.
W,H=2048,1024
u=(np.arange(W)+.5)/W;v=(np.arange(H)+.5)/H
a=(u[None,:]-.5)*2*np.pi;b=(v[:,None]-.5)*np.pi
X=np.cos(b)*np.sin(a);Z=np.broadcast_to(np.sin(b),(H,W));F=np.cos(b)*np.cos(a)
rad=np.sqrt(X*X+Z*Z)/.455;phi=np.arctan2(Z,X)
def smooth(t):
 t=np.clip(t,0,1);return t*t*(3-2*t)
fib=.5+.22*np.sin(43*phi+9*rad)+.13*np.sin(73*phi-12*rad)+.08*np.sin(109*phi+18*rad)
ring=(1-.52*smooth((rad-.83)/.16))*(.82+.18*np.exp(-((rad-.44)/.16)**2))
iris=(.60+.56*fib)*ring
brown=iris[:,:,None]*np.array([.074,.039,.020])
pupil=smooth((rad-.34)/.025)
brown=brown*pupil[:,:,None]+np.array([.0035,.0029,.0025])*(1-pupil[:,:,None])
outer=smooth((rad-.965)/.045)
sclera=np.broadcast_to(np.array([.43,.395,.36]),(H,W,3)).copy()
warm=smooth((np.sqrt(X*X+Z*Z)-.50)/.40)*.15
sclera=sclera*(1-warm[:,:,None])+np.array([.43,.23,.20])*warm[:,:,None]
mask=(1-outer)*(F>0)
rgb=np.clip(sclera*(1-mask[:,:,None])+brown*mask[:,:,None],0,1)
def png(path,im):
 a=np.uint8(np.clip(np.where(im<=.0031308,12.92*im,1.055*im**(1/2.4)-.055),0,1)*255+.5)
 def chunk(tag,data):return struct.pack('>I',len(data))+tag+data+struct.pack('>I',zlib.crc32(tag+data)&0xffffffff)
 raw=b''.join(b'\0'+r.tobytes() for r in a[::-1])
 path.write_bytes(b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR',struct.pack('>2I5B',W,H,8,2,0,0,0))+chunk(b'IDAT',zlib.compress(raw,6))+chunk(b'IEND',b''))
png(OUT/'eye-surface.png',rgb)
im=bpy.data.images.load(str(OUT/'eye-surface.png'),check_existing=False);im.colorspace_settings.name='sRGB';im.pack()
assert tuple(im.size)==(W,H)
for o in globes:
 p=np.asarray([o.matrix_world@v.co for v in o.data.vertices],np.float64)
 A=np.column_stack((2*p,np.ones(len(p))));center=np.linalg.lstsq(A,np.sum(p*p,axis=1),rcond=None)[0][:3]
 q=p-center;q/=np.linalg.norm(q,axis=1,keepdims=True)
 u=np.arctan2(q[:,0],-q[:,1])/(2*np.pi)+.5;v=np.arcsin(np.clip(q[:,2],-1,1))/np.pi+.5
 uv=o.data.uv_layers.new(name='BF_Eye_Surface')
 for poly in o.data.polygons:
  ids=list(poly.loop_indices);vi=[o.data.loops[i].vertex_index for i in ids];us=u[vi].copy()
  if us.max()-us.min()>.5:us[us<.5]+=1
  for i,uu,vv in zip(ids,us,v[vi]):uv.data[i].uv=(float(uu),float(vv))
 o.data.uv_layers.active=uv;uv.active_render=True
 mat=bpy.data.materials.new('BF Continuous Warm Eye '+o.name[-1]);mat.use_nodes=True
 bs=mat.node_tree.nodes.get('Principled BSDF');bs.inputs['Roughness'].default_value=.22;bs.inputs['IOR'].default_value=1.38;bs.inputs['Specular IOR Level'].default_value=.50
 tex=mat.node_tree.nodes.new('ShaderNodeTexImage');tex.image=im;tex.extension='REPEAT'
 uvn=mat.node_tree.nodes.new('ShaderNodeUVMap');uvn.uv_map=uv.name
 mat.node_tree.links.new(uvn.outputs['UV'],tex.inputs['Vector']);mat.node_tree.links.new(tex.outputs['Color'],bs.inputs['Base Color'])
 o.data.materials.clear();o.data.materials.append(mat)
for o in irises:bpy.data.objects.remove(o,do_unlink=True)
bpy.context.view_layer.update();assert frozen()==protected
assert contacts()==oldcontacts
for view in ('front','side','quarter'):render(view,view)
scene.frame_set(1);bpy.context.view_layer.update();assert frozen()==protected and contacts()==oldcontacts
bpy.ops.object.select_all(action='DESELECT')
for o in kept+[rig]:o.select_set(True)
bpy.context.view_layer.objects.active=body
bpy.ops.export_scene.gltf(filepath=str(OUT/'reference-body-eye-surface.glb'),export_format='GLB',use_selection=True,export_animations=False,export_morph=True,export_normals=True,export_yup=True)
scene.frame_set(13);scene.camera=bpy.data.objects['Reference_front'];scene['visual_acceptance']='NOT_ACCEPTED; continuous eye surface experiment'
bpy.ops.wm.save_as_mainfile(filepath=str(OUT/'BODYFORGE_REFERENCE_EYE_SURFACE.blend'))
r=dict(status='SURFACE_CANDIDATE_ART_PENDING',visualAccepted=False,sourceSha256=SOURCE,scriptSha256=sha(__file__),protectedGeometrySha256=protected,protectedGeometryExact=True,globeSkinContacts={k:len(v['skin']) for k,v in oldcontacts.items()},globeLashContacts={k:len(v['lashes']) for k,v in oldcontacts.items()},removedIrisMeshes=2,textureDimensions=[W,H],renders=renders,limits=['Original eyelid geometry unchanged; not a blink rig','Single textured globe, not a refractive cornea simulation','Inherited globe-skin contacts unchanged','Likeness and mobile performance unqualified'])
r['files']=[dict(file=p.name,bytes=p.stat().st_size,sha256=sha(p)) for p in sorted(OUT.iterdir()) if p.is_file()]
(OUT/'receipt.json').write_text(json.dumps(r,indent=2,allow_nan=False),encoding='utf-8')
print('EYE_SURFACE_CREATED',json.dumps(r),flush=True)
