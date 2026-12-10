"""Reference appearance sprint: mesh-specific packed UV atlas and PBR materials.
No photographs or incompatible legacy UV atlases; geometry and regional keys exact.
"""
import bpy,numpy as np,math,json,hashlib,struct,zlib,time
from pathlib import Path
from mathutils import Vector
ROOT=Path.cwd();QA=ROOT/'.bodyforge-qa/reference-canon'
SRC=QA/'reference-torso-run02/BODYFORGE_REFERENCE_TORSO.blend';OUT=QA/'reference-material-run02'
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
SOURCE='319280b29aead16464ae61c5ee8d528fe2047ffa3e10e054fac25f2a506c2191'
assert sha(SRC)==SOURCE and not OUT.exists()
bpy.ops.wm.open_mainfile(filepath=str(SRC),load_ui=False,use_scripts=False)
body=bpy.data.objects['BF_Reference_FullBody_DRAFT'];trunks=bpy.data.objects['BF_Reference_ShortTrunks_DRAFT']
rig=bpy.data.objects['BF_Reference_Rig_DRAFT'];scene=bpy.context.scene
objects=[o for o in bpy.data.objects if o.type=='MESH' and (o in (body,trunks) or o.name.startswith('BF_Foundation_'))]
def coords(k):
 a=np.empty(len(k.data)*3,np.float32);k.data.foreach_get('co',a);return a.reshape(-1,3)
def geometry_hash():
 h=hashlib.sha256()
 for o in sorted(objects,key=lambda x:x.name):
  h.update(o.name.encode());h.update(np.asarray([v.co[:] for v in o.data.vertices],np.float32).tobytes())
  h.update(np.asarray([l.vertex_index for l in o.data.loops],np.int32).tobytes())
  if o.data.shape_keys:
   for k in o.data.shape_keys.key_blocks:h.update(k.name.encode());h.update(coords(k).tobytes())
 for b in rig.data.bones:h.update(b.name.encode());h.update(np.asarray(b.matrix_local,np.float32).tobytes())
 return h.hexdigest()
before=geometry_hash();m=body.data
assert len(m.vertices)==42342 and len(m.shape_keys.key_blocks)==31
OUT.mkdir(exist_ok=False)
# Fixed studio used for both comparisons. The older source file remains unchanged.
scene.render.engine='BLENDER_EEVEE';scene.eevee.taa_render_samples=32
scene.world.use_nodes=True;bg=scene.world.node_tree.nodes.get('Background')
bg.inputs[0].default_value=(.24,.27,.32,1);bg.inputs[1].default_value=.40
for name,loc,power,size in [('ReferenceKey',(-2.2,-3.1,3.4),330,2.6),('ReferenceFill',(2.4,-2,1.8),95,2.5),('ReferenceRim',(1.4,2.1,2.7),220,2.3)]:
 light=bpy.data.lights.new(name,'AREA');light.energy=power;light.shape='DISK';light.size=size
 obj=bpy.data.objects.new(name,light);scene.collection.objects.link(obj);obj.location=loc
 obj.rotation_euler=(Vector((0,0,.92))-obj.location).to_track_quat('-Z','Y').to_euler()
scene.view_settings.view_transform='AgX';scene.view_settings.look='AgX - Medium High Contrast';scene.view_settings.exposure=-.45
scene.render.image_settings.file_format='PNG';scene.render.image_settings.color_mode='RGB'
close=bpy.data.objects.new('Reference_appearance_close',bpy.data.cameras.new('Reference_appearance_close'));scene.collection.objects.link(close);close.data.type='ORTHO'
renders=[]
def frame(f):
 scene.frame_set(f);bpy.context.view_layer.update()
def render(name,f,view):
 frame(f)
 if view.startswith('head') or view=='torso':
  z=1.565 if view.startswith('head') else 1.16
  close.location=(-4,0,z) if view=='head-side' else (0,-4,z)
  close.rotation_euler=(Vector((0,0,z))-close.location).to_track_quat('-Z','Y').to_euler();close.data.ortho_scale=.32 if view.startswith('head') else .68
  scene.camera=close;scene.render.resolution_x=720;scene.render.resolution_y=720
 else:
  scene.camera=bpy.data.objects['Reference_'+view];scene.render.resolution_x=384;scene.render.resolution_y=896
 scene.render.resolution_percentage=100;scene.render.filepath=str(OUT/(name+'.png'));bpy.ops.render.render(write_still=True)
 renders.append(name+'.png');print('RENDER',name,flush=True)
for f in (1,13):render('prior-'+str((f-1)*15)+'-front',f,'front')
render('prior-head',1,'head-front')
# The source is an authored UDIM layout, not the legacy MakeHuman atlas.
# Pack each occupied tile into a unique 512-pixel cell with an 8-pixel gutter.
frame(1);m.update();old=m.uv_layers.active
old_uv=np.array([v.uv[:] for v in old.data],np.float32)
old_uv_sha=hashlib.sha256(old_uv.tobytes()).hexdigest()
tile=np.floor(old_uv).astype(np.int32);tiles=sorted(set(map(tuple,tile)))
assert len(tiles)==24 and all(len(set(map(tuple,tile[list(p.loop_indices)])))==1 for p in m.polygons)
W,H=3072,2048;S=512;G=8
index={t:i for i,t in enumerate(tiles)};ix=np.array([index[tuple(t)] for t in tile])
uv=((old_uv-tile)*(S-2*G)+G+np.column_stack((ix%6,ix//6))*S)/np.array([W,H])
assert np.isfinite(uv).all() and uv.min()>0 and uv.max()<1
atlas=m.uv_layers.new(name='BF_Reference_Skin_Atlas');atlas.data.foreach_set('uv',uv.astype(np.float32).ravel());m.uv_layers.active=atlas;atlas.active_render=True
m.calc_loop_triangles();m.calc_tangents(uvmap=atlas.name)
p=coords(m.shape_keys.key_blocks['Basis']);loopidx=np.array([l.vertex_index for l in m.loops],np.int32)
cn=np.array([n.vector[:] for n in m.corner_normals],np.float32);tang=np.array([l.tangent[:] for l in m.loops],np.float32);sgn=np.array([l.bitangent_sign for l in m.loops],np.float32)
pos=np.zeros((H,W,3),np.float32);normal=np.zeros_like(pos);tfield=np.zeros_like(pos);sign=np.zeros((H,W),np.float32);covered=np.zeros((H,W),bool)
overlap=0;bad=0;max_overlap=0.
for face in m.loop_triangles:
 ids=np.array(face.loops[:]);q=uv[ids]*[W,H]-.5
 lo=np.maximum([0,0],np.ceil(q.min(0)).astype(int));hi=np.minimum([W-1,H-1],np.floor(q.max(0)).astype(int))
 if (hi<lo).any():continue
 a,b=q[1]-q[0],q[2]-q[0];det=a[0]*b[1]-a[1]*b[0]
 if abs(det)<1e-10:continue
 xx,yy=np.meshgrid(np.arange(lo[0],hi[0]+1),np.arange(lo[1],hi[1]+1));xx=xx.ravel();yy=yy.ravel();dx=xx-q[0,0];dy=yy-q[0,1]
 u=(dx*b[1]-dy*b[0])/det;v=(a[0]*dy-a[1]*dx)/det
 keep=(u>=-1e-7)&(v>=-1e-7)&(u+v<=1.0000001)
 xi,yi=xx[keep],yy[keep];w=np.column_stack((1-u[keep]-v[keep],u[keep],v[keep])).astype(np.float32)
 pv=w@p[loopidx[ids]];prior=covered[yi,xi]
 if prior.any():
  d=np.linalg.norm(pos[yi[prior],xi[prior]]-pv[prior],axis=1);overlap+=len(d);bad+=int((d>.003).sum());max_overlap=max(max_overlap,float(d.max()))
 pos[yi,xi]=pv;normal[yi,xi]=w@cn[ids];tfield[yi,xi]=w@tang[ids];sign[yi,xi]=w@sgn[ids];covered[yi,xi]=True
count=int(covered.sum());assert count>1000000 and bad<max(100,count*.0002),(count,overlap,bad,max_overlap)
print('UV_RASTER',json.dumps(dict(tiles=len(tiles),size=[W,H],covered=count,sharedSamples=overlap,conflictingSamples=bad,maxSharedPositionErrorM=max_overlap)),flush=True)
def unit(v):return v/np.maximum(np.linalg.norm(v,axis=1,keepdims=True),1e-9)
def smooth(t):
 t=np.clip(t,0,1);return t*t*(3-2*t)
def gauss(t,c,w):return np.exp(-((t-c)/w)**2)
def noise(p,scale):
 # Continuous deterministic 3D value noise; no independent UV-island noise.
 a=p*scale;i=np.floor(a);f=smooth(a-i);v=np.zeros(len(p),np.float32)
 for dx in (0,1):
  for dy in (0,1):
   for dz in (0,1):
    q=i+np.array([dx,dy,dz]);k=np.sin(q[:,0]*127.1+q[:,1]*311.7+q[:,2]*74.7)*43758.5453;k=k-np.floor(k)
    w=(f[:,0] if dx else 1-f[:,0])*(f[:,1] if dy else 1-f[:,1])*(f[:,2] if dz else 1-f[:,2]);v+=k*w
 return v
P=pos[covered];N=unit(normal[covered]);T=tfield[covered];T=unit(T-N*np.sum(N*T,axis=1)[:,None]);B=np.cross(N,T)*np.where(sign[covered]>=0,1.,-1.)[:,None]
x,y,z=P.T;ax=abs(x);front=smooth((-N[:,1]-.12)/.65)
n0=noise(P,12)-.5;n1=noise(P,90)-.5;n2=noise(P,580)-.5
tone=1+.14*n0+.075*n1+.045*n2
rgb=tone[:,None]*np.array([.385,.211,.135],np.float32)
def mix(c,weight):
 global rgb
 a=np.clip(weight,0,1)[:,None];rgb=rgb*(1-a)+np.array(c,np.float32)*a
# Blood-rich face and ears; narrow localized features, never painted abs.
head=smooth((z-1.42)/.10)
blush=(.22*gauss(ax,.048,.030)*gauss(z,1.552,.032)*front+.22*gauss(ax,.0,.025)*gauss(z,1.545,.025)*front+.27*gauss(ax,.084,.013)*gauss(z,1.553,.035))*head
mix((.49,.195,.133),blush)
socket=.13*gauss(ax,.034,.022)*gauss(z,1.570,.015)*front
mix((.30,.16,.12),socket)
# The visible lip border follows the existing mouth, with a soft transition.
lipHeight=1.503+.003*gauss(ax,.012,.009)-.002*smooth((ax-.02)/.012)
lip=gauss(z,lipHeight,.0066)*smooth((.034-ax)/.011)*smooth((-y-.119)/.023)*front
mix((.337,.125,.095),.70*lip)
beard=(.24*gauss(z,1.474,.018)*gauss(ax,.030,.038)+.12*gauss(z,1.518,.009)*gauss(ax,.017,.024)+.15*gauss(z,1.491+.27*ax,.021)*gauss(ax,.048,.025))*front*head*(1-lip)
mix((.275,.202,.155),beard*(.60+.40*noise(P,950)))
# Nipple and navel are anatomical landmarks in this mesh's coordinates.
# Their tones are subtle and their relief below is surface normal only.
nipz=1.247+.0015*np.sign(x);nipx=.108+.002*np.sign(x)
q=((ax-nipx)/.014)**2+((z-nipz)/.0115)**2
areola=np.exp(-q*1.35)*front;tip=np.exp(-q*8)*front
mix((.33,.142,.094),.55*areola+.12*tip)
navq=(x/.011)**2+((z-1.047)/.012)**2;nav=np.exp(-navq*2)*front
mix((.19,.084,.055),.45*nav)
# Sparse follicle variation on chest, belly, forearms and lower legs.
fol=np.maximum(0,(noise(P,720)-.76)/.24)
chest=.6*gauss(ax,.055,.09)*gauss(z,1.275,.09)*front
belly=.35*gauss(ax,0,.035)*gauss(z,1.05,.10)*front
limb=.34*smooth((ax-.22)/.10)*smooth((z-.83)/.10)*(1-smooth((z-1.12)/.13))+.30*smooth((.62-z)/.20)*smooth((z-.10)/.12)
mix((.16,.104,.074),np.clip(chest+belly+limb,0,.8)*fol*.53)
palms=smooth((ax-.34)/.05)*smooth((.92-z)/.08)*smooth((N[:,1]-.15)/.6)
soles=smooth((.041-z)/.035)*smooth((-N[:,2]-.1)/.7)
mix((.57,.32,.225),.20*np.clip(palms+soles,0,1))
rgb=np.clip(rgb,.03,.80)
rough=np.clip(.57+.075*n0+.07*n1-.085*gauss(ax,0,.05)*gauss(z,1.59,.066)*front-.12*lip-.04*areola,.38,.72)
# Rest-space gradient -> tangent normal. Small broad detail does not
# masquerade as anatomic displacement; the actual body geometry stays exact.
# Aperiodic derivative of continuous 3D value noise; no periodic grating.
def noise_gradient(p,scale):
 a=p.astype(np.float64)*scale;i=np.floor(a);t=a-i;f=t*t*(3-2*t);df=6*t*(1-t)*scale
 out=np.zeros_like(p)
 for dx in (0,1):
  for dy in (0,1):
   for dz in (0,1):
    q=i+np.array([dx,dy,dz]);k=np.sin(q[:,0]*127.1+q[:,1]*311.7+q[:,2]*74.7)*43758.5453;k=k-np.floor(k)
    w=[f[:,j] if bit else 1-f[:,j] for j,bit in enumerate((dx,dy,dz))]
    for j,bit in enumerate((dx,dy,dz)):
     out[:,j]+=k*df[:,j]*(1 if bit else -1)*w[(j+1)%3]*w[(j+2)%3]
 return out
grad=np.zeros_like(P)
for scale,amp in [(380,.000095),(760,.000050),(1460,.000024),(74,.00016)]:
 grad+=noise_gradient(P,scale)*amp
# Anatomical microheight: low relief areola and a shallow navel indentation.
niph=.0008*np.exp(-q*8)*front
grad[:,0]+=niph*(-16*(ax-nipx)/.014**2)*np.sign(x)
grad[:,2]+=niph*(-16*(z-nipz)/.0115**2)
nh=-.0013*np.exp(-navq*1.4)*front
grad[:,0]+=nh*(-2.8*x/.011**2);grad[:,2]+=nh*(-2.8*(z-1.047)/.012**2)
nt=unit(np.column_stack((-np.sum(grad*T,axis=1),-np.sum(grad*B,axis=1),np.ones(len(P)))))
assert np.isfinite(nt).all() and nt[:,2].min()>.74
# RGB PNG encoder writes explicit sRGB albedo bytes; normal/roughness are raw.
def png(path,a):
 assert a.dtype==np.uint8 and a.shape==(H,W,3)
 def chunk(tag,data):
  return struct.pack('>I',len(data))+tag+data+struct.pack('>I',zlib.crc32(tag+data)&0xffffffff)
 raw=b''.join(b'\0'+r.tobytes() for r in a[::-1])
 path.write_bytes(b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR',struct.pack('>2I5B',W,H,8,2,0,0,0))+chunk(b'IDAT',zlib.compress(raw,6))+chunk(b'IEND',b''))
def encode(v):return np.uint8(np.clip(v,0,1)*255+.5)
def srgb(a):return np.where(a<=.0031308,12.92*a,1.055*np.power(a,1/2.4)-.055)
maps=np.zeros((H,W,7),np.uint8);maps[:,:,:3]=encode(srgb(np.array([.385,.211,.135])));maps[:,:,3:6]=[128,128,255];maps[:,:,6]=145
maps[covered,:3]=encode(srgb(rgb));maps[covered,3:6]=encode(nt*.5+.5);maps[covered,6]=encode(rough)
# 8-texel dilation from the occupied islands; the atlas has tile gutters.
mask=covered.copy()
for _ in range(8):
 expanded=mask.copy()
 for dy,dx in ((1,0),(-1,0),(0,1),(0,-1)):
  src=np.roll(mask,(dy,dx),(0,1));sel=src&~expanded
  if dy==1:sel[0,:]=False
  if dy==-1:sel[-1,:]=False
  if dx==1:sel[:,0]=False
  if dx==-1:sel[:,-1]=False
  maps[sel]=np.roll(maps,(dy,dx),(0,1))[sel];expanded|=sel
 mask=expanded
png(OUT/'skin-albedo.png',maps[:,:,:3]);png(OUT/'skin-normal.png',maps[:,:,3:6]);png(OUT/'skin-roughness.png',np.repeat(maps[:,:,6,None],3,axis=2))
# Preserve original UV layer byte-for-byte; verify new atlas after assignment.
orig=np.array([d.uv[:] for d in m.uv_layers[old.name].data],np.float32)
assert hashlib.sha256(orig.tobytes()).hexdigest()==old_uv_sha
def image(path,space):
 im=bpy.data.images.load(str(path),check_existing=False);im.colorspace_settings.name=space;im.pack();return im
def material(obj,name,c,roughness):
 mat=bpy.data.materials.new(name);mat.use_nodes=True;mat.diffuse_color=(*c,1)
 bs=mat.node_tree.nodes.get('Principled BSDF');bs.inputs['Base Color'].default_value=(*c,1);bs.inputs['Roughness'].default_value=roughness
 obj.data.materials.clear();obj.data.materials.append(mat)
 return mat,bs
def tex(mat,path,space,uvname):
 nodes=mat.node_tree.nodes;links=mat.node_tree.links;im=image(path,space)
 n=nodes.new('ShaderNodeTexImage');n.image=im
 u=nodes.new('ShaderNodeUVMap');u.uv_map=uvname;links.new(u.outputs['UV'],n.inputs['Vector']);return n
def normalmap(mat,bs,node,uvname,strength):
 nm=mat.node_tree.nodes.new('ShaderNodeNormalMap');nm.uv_map=uvname;nm.inputs['Strength'].default_value=strength
 mat.node_tree.links.new(node.outputs['Color'],nm.inputs['Color']);mat.node_tree.links.new(nm.outputs['Normal'],bs.inputs['Normal'])
mat,bs=material(body,'BF Reference Skin PBR',(.385,.211,.135),.57)
bs.inputs['IOR'].default_value=1.44;bs.inputs['Specular IOR Level'].default_value=.35
# Blender-only scattering; core glTF exports color/normal/roughness, not a promise of SSS parity.
bs.inputs['Subsurface Weight'].default_value=.07;bs.inputs['Subsurface Radius'].default_value=(1,.45,.22);bs.inputs['Subsurface Scale'].default_value=.012
a=tex(mat,OUT/'skin-albedo.png','sRGB',atlas.name);mat.node_tree.links.new(a.outputs['Color'],bs.inputs['Base Color'])
n=tex(mat,OUT/'skin-normal.png','Non-Color',atlas.name);normalmap(mat,bs,n,atlas.name,.65)
r=tex(mat,OUT/'skin-roughness.png','Non-Color',atlas.name);mat.node_tree.links.new(r.outputs['Color'],bs.inputs['Roughness'])
# UVs for shorts follow the existing surface around the hips; repeated weave.
cloth=trunks.data;uvc=cloth.uv_layers.new(name='BF_Trunks_Weave');pc=coords(cloth.shape_keys.key_blocks['Basis'])
for poly in cloth.polygons:
 ids=list(poly.loop_indices);q=pc[[cloth.loops[i].vertex_index for i in ids]]
 angle=np.arctan2(q[:,1]+.015,q[:,0])/(2*np.pi);angle=np.unwrap(angle*2*np.pi)/(2*np.pi)
 for i,u,v in zip(ids,angle,q[:,2]):uvc.data[i].uv=(float(u*5),float(v*20))
cloth.uv_layers.active=uvc;uvc.active_render=True
fabric=ROOT/'public/assets/athlete-fabric-normal.jpg'
assert sha(fabric)=='6c3ec0b37b85344f26c4aa927583fbe4612a33ddb9adac4419568d190ab8103e'
mat,bs=material(trunks,'BF Matte Charcoal Textile',(.025,.030,.036),.88);bs.inputs['Specular IOR Level'].default_value=.22
n=tex(mat,fabric,'Non-Color',uvc.name);normalmap(mat,bs,n,uvc.name,.23)
# Restore the existing iris detail from the authored vertex color attributes.
for o in objects:
 if 'Iris' in o.name:
  mat,bs=material(o,'BF Iris '+o.name[-1],(.09,.06,.035),.32);bs.inputs['IOR'].default_value=1.38
  attr=o.data.color_attributes['Color'];a=np.empty(len(attr.data)*4,np.float32);attr.data.foreach_get('color',a);a=a.reshape(-1,4);a[:,:3]*=np.array([.56,.44,.33],np.float32);attr.data.foreach_set('color',a.ravel())
  c=mat.node_tree.nodes.new('ShaderNodeVertexColor');c.layer_name='Color';mat.node_tree.links.new(c.outputs['Color'],bs.inputs['Base Color'])
 elif 'Eye_' in o.name:
  mat,bs=material(o,'BF Sclera '+o.name[-1],(.52,.46,.40),.31);bs.inputs['IOR'].default_value=1.38
 elif 'Brows' in o.name or 'Hair' in o.name or 'Scalp' in o.name:
  mat,bs=material(o,'BF Dark Brown '+o.name.split('_')[-1],(.031,.017,.009),.72)
  bs.inputs['Specular IOR Level'].default_value=.28
m.update();assert geometry_hash()==before
print('MATERIAL_GEOMETRY_EXACT',before,flush=True)
for f in (1,13):
 for view in ('front','side','back'):render(str((f-1)*15)+'-'+view,f,view)
render('head-front',1,'head-front');render('head-side',1,'head-side');render('torso-max',13,'torso')
frame(1);bpy.ops.object.select_all(action='DESELECT')
for o in objects+[rig]:o.select_set(True)
bpy.context.view_layer.objects.active=body
bpy.ops.export_scene.gltf(filepath=str(OUT/'reference-body-material.glb'),export_format='GLB',use_selection=True,export_animations=False,export_morph=True,export_normals=True,export_yup=True)
frame(13);scene.camera=bpy.data.objects['Reference_front'];scene.render.resolution_x=384;scene.render.resolution_y=896
scene['reference_fit_scope']='Material atlas, iris colors, textile and neutral studio; all character geometry preserved'
scene['visual_acceptance']='NOT_ACCEPTED; complete likeness not established'
bpy.ops.wm.save_as_mainfile(filepath=str(OUT/'BODYFORGE_REFERENCE_MATERIAL.blend'))
report=dict(status='MATERIAL_CANDIDATE_ART_PENDING',visualAccepted=False,sourceBlendSha256=SOURCE,scriptSha256=sha(__file__),geometrySha256=before,geometryExact=geometry_hash()==before,originalUvSha256=old_uv_sha,atlas=dict(tiles=[[int(v) for v in t] for t in tiles],size=[W,H],covered=count,sharedSamples=overlap,conflictingSamples=bad,maxSharedPositionErrorM=max_overlap,padded=int(mask.sum()),normalZMin=float(nt[:,2].min())),renders=renders,zoneCount=15,shapeCount=31,readbackVerified=False,limits=['Procedural pigment and tangent normals, not a human scan or identity reproduction','New UV layout on this mesh, not a transferred legacy atlas','Blender SSS not guaranteed by core glTF','No garment deformation or animation qualification'])
report['files']=[dict(file=p.name,bytes=p.stat().st_size,sha256=sha(p)) for p in sorted(OUT.iterdir()) if p.is_file()]
(OUT/'receipt.json').write_text(json.dumps(report,indent=2,allow_nan=False),encoding='utf-8')
print('REFERENCE_MATERIAL_CREATED',str(OUT),json.dumps(report['atlas']),flush=True)
