"""Procedural tailoring texture atlas. No vertex or growth edits.
Adds material detail, not physical seams or garment simulation.
"""
import bpy,numpy as np,math,json,hashlib,struct,zlib
from pathlib import Path
from mathutils import Vector
QA=Path.cwd()/'.bodyforge-qa/reference-canon'
SRC=QA/'reference-posterior-run02/BODYFORGE_REFERENCE_POSTERIOR.blend'
OUT=QA/'reference-tailoring-run02';sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
SOURCE='1520340405d39267aa052a9bf0d22103a1c1977e38003702b218217b363c05f2'
assert sha(SRC)==SOURCE and not OUT.exists()
bpy.ops.wm.open_mainfile(filepath=str(SRC),load_ui=False,use_scripts=False)
scene=bpy.context.scene;body=bpy.data.objects['BF_Reference_FullBody_DRAFT'];trunks=bpy.data.objects['BF_Reference_ShortTrunks_DRAFT'];rig=bpy.data.objects['BF_Reference_Rig_DRAFT'];cloth=trunks.data
scene.frame_set(1);bpy.context.view_layer.update()
objects=[o for o in bpy.data.objects if o.type=='MESH' and (o in (body,trunks) or o.name.startswith('BF_Foundation_'))]
def snapshot():
 h=hashlib.sha256()
 for o in sorted(objects,key=lambda x:x.name):
  h.update(o.name.encode());h.update(np.asarray([v.co[:] for v in o.data.vertices],np.float32).tobytes());h.update(np.asarray([l.vertex_index for l in o.data.loops],np.int32).tobytes())
  h.update(np.asarray([tuple(v) for v in o.matrix_world],np.float32).tobytes())
  for v in o.data.vertices:
   for g in v.groups:h.update(struct.pack('<If',g.group,g.weight))
  if o.data.shape_keys:
   for k in o.data.shape_keys.key_blocks:h.update(k.name.encode());h.update(np.asarray([v.co[:] for v in k.data],np.float32).tobytes())
 return h.hexdigest()
def uv_values(name):return np.array([v.uv[:] for v in cloth.uv_layers[name].data],np.float32)
oldUV=uv_values('BF_Trunks_Weave');base=snapshot()
OUT.mkdir(exist_ok=False);cam=bpy.data.objects['Reference_appearance_close'];renders=[]
def render(name,fr,kind):
 scene.frame_set(fr);bpy.context.view_layer.update()
 if kind.startswith('detail'):
  at=Vector((0,-.015,.83));off={'detail-front':(0,-4,0),'detail-side':(-4,0,0),'detail-back':(0,4,0),'detail-quarter':(-2.828,-2.828,0)}[kind]
  cam.location=at+Vector(off);cam.rotation_euler=(at-cam.location).to_track_quat('-Z','Y').to_euler();cam.data.ortho_scale=.53;scene.camera=cam;scene.render.resolution_x=720;scene.render.resolution_y=720
 else:scene.camera=bpy.data.objects['Reference_'+kind];scene.render.resolution_x=384;scene.render.resolution_y=896
 scene.render.filepath=str(OUT/(name+'.png'));bpy.ops.render.render(write_still=True);renders.append(name+'.png')
for kind in ('detail-front','detail-side','detail-back','detail-quarter'):render('prior-'+kind,13,kind)
scene.frame_set(1);bpy.context.view_layer.update();assert snapshot()==base
W,H=2048,1024;lo=.730;hi=.942;period=hi-lo
u=(np.arange(W)+.5)/W;v=(np.arange(H)+.5)/H
a=(u[None,:]-.5)*2*np.pi;z=lo+period*v[:,None]
def smooth(t):t=np.clip(t,0,1);return t*t*(3-2*t)
def gauss(t,w):return np.exp(-(t/w)**2)
def wrap(t):return np.arctan2(np.sin(t),np.cos(t))
top=.9385+.0013*np.sin(a);waist=top-.020
band=smooth((z-waist)/.003)
hem=z-.7435
center=np.minimum(abs(wrap(a+np.pi/2)),abs(wrap(a-np.pi/2)))*.155
side=np.minimum(abs(wrap(a)),abs(wrap(a-np.pi)))*.155
vertical=smooth((z-.743)/.011)*(1-smooth((z-waist+.005)/.006))
# Raised welts and tiny recessed adjacent seam lines. Values in metres.
welt=gauss(z-waist,.0016);hemline=gauss(hem,.0015)
seam=(gauss(center,.0016)+.82*gauss(side,.0015))*vertical
channels=(gauss(abs(z-waist)-.0024,.0008)+gauss(abs(hem)-.0021,.0008))
stitch=(.5+.5*np.cos(2*np.pi*W/8*u))[None,:]**5
rib=.5+.5*np.cos(2*np.pi*384*u)[None,:]
weave=(np.sin(2*np.pi*492*u)[None,:]*np.sin(2*np.pi*164*v)[:,None])
fine=.5+.5*np.sin(2*np.pi*(18*u[None,:]+13*v[:,None])+.45*np.sin(2*np.pi*7*u)[None,:])
rng=np.random.default_rng(20261211);noise=rng.normal(0,.022,(H,W))
# Base-color variation is textile pigment/stitch color, not light baked into the image.
colorFactor=1+.035*(fine-.5)+noise+.028*weave+.12*band+.07*band*(rib-.5)
colorFactor+=.09*(welt+hemline)+.11*seam-.075*channels+.07*stitch*(welt+hemline)
color=np.clip(colorFactor[:,:,None]*np.array([.043,.047,.052]),0,1)
height=.00048*(welt+hemline)+.00031*seam-.00012*channels+.00008*stitch*(welt+hemline)+.000025*weave+.000045*band*rib
# Tension folds are shallow height-map variations, with non-periodic
# locations. They do not change cloth geometry or paint directional light.
f=wrap(a+np.pi/2);b=wrap(a-np.pi/2)
fd=abs(f);bd=abs(b)
frontTaper=gauss(fd-.52,.46)*smooth((fd-.10)/.18)*(1-smooth((fd-1.10)/.35))
backTaper=gauss(bd-.68,.51)*smooth((bd-.12)/.22)*(1-smooth((bd-1.18)/.32))
# Paired ridge/valley at a gentle diagonal from the inseam toward hip.
def fold(c,w):
 return gauss(z-c,w)-.48*gauss(z-c-.004,w*1.35)
h1=.00052*frontTaper*fold(.787+.030*fd+.0025*np.sin(3*f),.0032)
h2=.00034*frontTaper*fold(.810+.020*fd+.002*np.cos(4*f+.4),.0042)
h3=.00030*backTaper*fold(.778+.032*bd+.0017*np.sin(3*b),.0040)
height+=h1+h2+h3
dx=(np.roll(height,-1,axis=1)-np.roll(height,1,axis=1))/(2*.96/W)
dy=np.gradient(height,period/H,axis=0)
normal=np.stack((-dx,-dy,np.ones_like(height)),axis=2);normal/=np.linalg.norm(normal,axis=2,keepdims=True)
normal=.5+.5*normal
rough=np.clip(.79+.065*band+.025*weave-.035*(welt+hemline),.65,.91)
rough=np.broadcast_to(rough[:,:,None],(H,W,3))
def png(path,im,srgb=False):
 assert im.shape==(H,W,3) and np.isfinite(im).all()
 if srgb:im=np.where(im<=.0031308,12.92*im,1.055*np.maximum(im,0)**(1/2.4)-.055)
 data=np.uint8(np.clip(im,0,1)*255+.5)
 def chunk(tag,data):return struct.pack('>I',len(data))+tag+data+struct.pack('>I',zlib.crc32(tag+data)&0xffffffff)
 raw=b''.join(b'\0'+r.tobytes() for r in data[::-1])
 path.write_bytes(b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR',struct.pack('>2I5B',W,H,8,2,0,0,0))+chunk(b'IDAT',zlib.compress(raw,6))+chunk(b'IEND',b''))
png(OUT/'tailoring-color.png',color,True);png(OUT/'tailoring-normal.png',normal);png(OUT/'tailoring-roughness.png',rough)
P=np.array([v.co[:] for v in cloth.shape_keys.key_blocks['Basis'].data],np.float64)
uv=cloth.uv_layers.new(name='BF_Trunks_Tailoring')
for poly in cloth.polygons:
 ids=list(poly.loop_indices);p=P[[cloth.loops[i].vertex_index for i in ids]]
 a=np.unwrap(np.arctan2(p[:,1]+.015,p[:,0]))/(2*np.pi)+.5
 for idx,uu,vv in zip(ids,a,(p[:,2]-lo)/period):uv.data[idx].uv=(float(uu),float(vv))
cloth.uv_layers.active=uv;uv.active_render=True;assert np.array_equal(oldUV,uv_values('BF_Trunks_Weave'))
mat=bpy.data.materials.new('BF Tailored Charcoal Knit');mat.use_nodes=True;nt=mat.node_tree;bs=nt.nodes.get('Principled BSDF')
bs.inputs['Metallic'].default_value=0.;bs.inputs['Roughness'].default_value=.79;bs.inputs['Specular IOR Level'].default_value=.26
uvn=nt.nodes.new('ShaderNodeUVMap');uvn.uv_map=uv.name
def tex(name,srgb):
 im=bpy.data.images.load(str(OUT/name),check_existing=False);im.colorspace_settings.name='sRGB' if srgb else 'Non-Color';im.pack()
 assert tuple(im.size)==(W,H) and im.packed_file
 n=nt.nodes.new('ShaderNodeTexImage');n.image=im;n.extension='REPEAT';nt.links.new(uvn.outputs['UV'],n.inputs['Vector']);return n
nt.links.new(tex('tailoring-color.png',True).outputs['Color'],bs.inputs['Base Color'])
nt.links.new(tex('tailoring-roughness.png',False).outputs['Color'],bs.inputs['Roughness'])
nm=nt.nodes.new('ShaderNodeNormalMap');nm.uv_map=uv.name;nm.inputs['Strength'].default_value=.65;nt.links.new(tex('tailoring-normal.png',False).outputs['Color'],nm.inputs['Color']);nt.links.new(nm.outputs['Normal'],bs.inputs['Normal'])
cloth.materials.clear();cloth.materials.append(mat)
bpy.context.view_layer.update();assert snapshot()==base
for fr in (1,13):
 for kind in ('detail-front','detail-side','detail-back','detail-quarter'):render(str((fr-1)*15)+'-'+kind,fr,kind)
for fr in (1,13):
 for kind in ('front','side','back'):render(str((fr-1)*15)+'-'+kind,fr,kind)
scene.frame_set(1);bpy.context.view_layer.update();assert snapshot()==base
bpy.ops.object.select_all(action='DESELECT')
for o in objects+[rig]:o.select_set(True)
bpy.context.view_layer.objects.active=body
bpy.ops.export_scene.gltf(filepath=str(OUT/'reference-body-tailoring.glb'),export_format='GLB',use_selection=True,export_animations=False,export_morph=True,export_normals=True,export_yup=True)
scene.frame_set(13);scene.camera=bpy.data.objects['Reference_front'];scene['visual_acceptance']='NOT_ACCEPTED; tailored cloth candidate';bpy.ops.wm.save_as_mainfile(filepath=str(OUT/'BODYFORGE_REFERENCE_TAILORING.blend'))
r=dict(status='MATERIAL_CANDIDATE_ART_PENDING',visualAccepted=False,sourceSha256=SOURCE,scriptSha256=sha(__file__),protectedGeometrySha256=base,geometryExact=True,oldClothUVExact=True,textureDimensions=[W,H],renders=renders,limits=['Procedural pigment and normal-mapped tailoring, not sewn geometry or cloth simulation','Material authoring only; all muscle shapes unchanged','Likeness, arbitrary animation and mobile performance unqualified'])
r['files']=[dict(file=p.name,bytes=p.stat().st_size,sha256=sha(p)) for p in sorted(OUT.iterdir()) if p.is_file()]
(OUT/'receipt.json').write_text(json.dumps(r,indent=2,allow_nan=False),encoding='utf-8')
print('TAILORING_CANDIDATE_CREATED',str(OUT),flush=True)
