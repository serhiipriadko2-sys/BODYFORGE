"""Local facial stubble pigment over the existing atlas, not a photo projection.
Preserves all geometry, normal/roughness maps and pixels outside the edited region.
"""
import bpy,numpy as np,hashlib,json,math,struct,zlib
from pathlib import Path
from mathutils import Vector
ROOT=Path.cwd();QA=ROOT/'.bodyforge-qa/reference-canon'
SRC=QA/'reference-identity-groom-run02/BODYFORGE_REFERENCE_IDENTITY.blend';OUT=QA/'reference-identity-surface-run01'
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
SOURCE='467a3eae0d468ed5a253bc8018a1d02899a1ff9d85776366e7d505a8e4d4f34a'
ALBEDO=QA/'reference-material-run02/skin-albedo.png';COLOR='ddd5c36cdc54a1265d7364a1647edc395bf645c9a5c2df2714b902fd22c3b4a3'
assert sha(SRC)==SOURCE and sha(ALBEDO)==COLOR and not OUT.exists()
bpy.ops.wm.open_mainfile(filepath=str(SRC),load_ui=False,use_scripts=False)
body=bpy.data.objects['BF_Reference_FullBody_DRAFT'];trunks=bpy.data.objects['BF_Reference_ShortTrunks_DRAFT'];rig=bpy.data.objects['BF_Reference_Rig_DRAFT'];scene=bpy.context.scene
objects=[o for o in bpy.data.objects if o.type=='MESH' and (o in (body,trunks) or o.name.startswith('BF_Foundation_'))]
def frozen():
 h=hashlib.sha256()
 for o in sorted(objects,key=lambda o:o.name):
  h.update(o.name.encode());h.update(np.asarray([v.co[:] for v in o.data.vertices],np.float32).tobytes())
  if o.data.shape_keys:
   for k in o.data.shape_keys.key_blocks:
    a=np.empty(len(k.data)*3,np.float32);k.data.foreach_get('co',a);h.update(k.name.encode());h.update(a.tobytes())
 return h.hexdigest()
before=frozen();blob=ALBEDO.read_bytes();assert blob[:8]==b'\x89PNG\r\n\x1a\n';offset=8;chunks=[]
while offset<len(blob):
 length=struct.unpack_from('>I',blob,offset)[0];kind=blob[offset+4:offset+8];data=blob[offset+8:offset+8+length]
 if kind==b'IHDR':W,H,depth,typ,comp,flt,interlace=struct.unpack('>2I5B',data);assert (W,H,depth,typ,interlace)==(3072,2048,8,2,0)
 if kind==b'IDAT':chunks.append(data)
 offset+=12+length
raw=np.frombuffer(zlib.decompress(b''.join(chunks)),np.uint8).reshape(H,1+3*W);assert not raw[:,0].any()
source=raw[:,1:].reshape(H,W,3)[::-1].copy();out=source.copy();coverage=np.zeros((H,W),bool);alpha=np.zeros((H,W),np.float32)
scene.frame_set(1);bpy.context.view_layer.update();m=body.data;m.calc_loop_triangles();P=np.empty(len(m.vertices)*3,np.float32);m.shape_keys.key_blocks['Basis'].data.foreach_get('co',P);P=P.reshape(-1,3)
UV=np.array([v.uv[:] for v in m.uv_layers['BF_Reference_Skin_Atlas'].data]);N=np.array([v.vector[:] for v in m.corner_normals])
def smooth(t):
 t=np.clip(t,0,1);return t*t*(3-2*t)
def g(x,c,w):return np.exp(-((x-c)/w)**2)
def noise(p,scale):
 a=p*scale;i=np.floor(a);f=smooth(a-i);v=np.zeros(len(p))
 for x in (0,1):
  for y in (0,1):
   for z in (0,1):
    q=i+[x,y,z];h=np.sin(q[:,0]*127.1+q[:,1]*311.7+q[:,2]*74.7)*43758.5453;h-=np.floor(h)
    v+=h*(f[:,0] if x else 1-f[:,0])*(f[:,1] if y else 1-f[:,1])*(f[:,2] if z else 1-f[:,2])
 return v
for tri in m.loop_triangles:
 points=P[list(tri.vertices)];ids=list(tri.loops)
 if points[:,2].max()<1.433 or points[:,2].min()>1.582:continue
 tex=UV[ids]*[W,H]-.5;lo=np.maximum(0,np.ceil(tex.min(0)).astype(int));hi=np.minimum([W-1,H-1],np.floor(tex.max(0)).astype(int))
 if (hi<lo).any():continue
 a,b=tex[1]-tex[0],tex[2]-tex[0];det=a[0]*b[1]-a[1]*b[0]
 if abs(det)<1e-10:continue
 xx,yy=np.meshgrid(np.arange(lo[0],hi[0]+1),np.arange(lo[1],hi[1]+1));xx=xx.ravel();yy=yy.ravel();dx=xx-tex[0,0];dy=yy-tex[0,1]
 u=(dx*b[1]-dy*b[0])/det;v=(a[0]*dy-a[1]*dx)/det;k=(u>=0)&(v>=0)&(u+v<=1)
 xi,yi=xx[k],yy[k];w=np.column_stack([1-u[k]-v[k],u[k],v[k]]);p=w@points;n=w@N[ids];x,y,z=p.T;ax=abs(x)
 front=smooth((-y-.040)/.060)*smooth((-n[:,1]+.06)/.55)
 chin=.23*g(z,1.467,.022)*g(ax,.015,.045)
 jaw=.20*g(z,1.467+.47*ax,.020)*g(ax,.050,.029)
 cheek=.105*g(z,1.509,.026)*g(ax,.052,.024)
 moustache=.25*g(z,1.520,.0055)*g(ax,.019,.016)*smooth((ax-.003)/.006)
 sideburn=.14*g(z,1.550,.022)*g(ax,.074,.010)*smooth((-y-.029)/.035)
 density=np.maximum.reduce([chin,jaw,cheek,moustache])*front+sideburn
 density*=smooth((z-1.433)/.017)*(1-smooth((z-1.570)/.012))
 density*=1-smooth((.041-ax)/.010)*smooth((z-1.488)/.006)*(1-smooth((z-1.510)/.006))
 fine=smooth((noise(p,1600)-.44)/.28);broad=noise(p,190)
 a=np.clip(density*(.58+.42*fine)*(.90+.20*broad),0,.29)
 rgb=source[yi,xi].astype(np.float64)/255;rgb=np.where(rgb<=.04045,rgb/12.92,((rgb+.055)/1.055)**2.4)
 target=np.array([.115,.077,.055]);rgb=rgb*(1-a[:,None])+target*a[:,None]
 srgb=np.where(rgb<=.0031308,12.92*rgb,1.055*np.maximum(rgb,0)**(1/2.4)-.055)
 out[yi,xi]=np.uint8(np.clip(srgb,0,1)*255+.5);coverage[yi,xi]=True;alpha[yi,xi]=a
# Fill only the immediately adjacent UV gutters; never touch another tile.
changed=np.any(out!=source,axis=2);assert 1000<int(changed.sum())<300000
for _ in range(4):
 new=coverage.copy()
 for dy,dx in ((1,0),(-1,0),(0,1),(0,-1)):
  near=np.roll(coverage,(dy,dx),(0,1));sel=near&~new
  if dy==1:sel[0,:]=False
  if dy==-1:sel[-1,:]=False
  if dx==1:sel[:,0]=False
  if dx==-1:sel[:,-1]=False
  modified=np.roll(changed,(dy,dx),(0,1));sel&=modified
  out[sel]=np.roll(out,(dy,dx),(0,1))[sel];new|=sel;changed|=sel
 coverage=new
assert np.array_equal(source[~changed],out[~changed]);OUT.mkdir(exist_ok=False)
def chunk(kind,data):return struct.pack('>I',len(data))+kind+data+struct.pack('>I',zlib.crc32(kind+data)&0xffffffff)
texpath=OUT/'skin-albedo-identity.png';raw=b''.join(b'\0'+row.tobytes() for row in out[::-1]);texpath.write_bytes(b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR',struct.pack('>2I5B',W,H,8,2,0,0,0))+chunk(b'IDAT',zlib.compress(raw,6))+chunk(b'IEND',b''))
mat=body.data.materials[0];nodes=[n for n in mat.node_tree.nodes if n.type=='TEX_IMAGE' and n.image and n.image.packed_file and hashlib.sha256(bytes(n.image.packed_file.data)).hexdigest()==COLOR];assert len(nodes)==1
node=nodes[0];oldimage=node.image;newimage=bpy.data.images.load(str(texpath),check_existing=False);newimage.colorspace_settings.name='sRGB';newimage.pack()
cam=bpy.data.objects['Reference_appearance_close'];renders=[]
def render(name,fr,kind):
 scene.frame_set(fr);bpy.context.view_layer.update()
 if kind.startswith('head'):
  at=Vector((0,-.035,1.565));cam.location=at+Vector({'head-front':(0,-4,0),'head-side':(-4,0,0),'head-quarter':(-2.828,-2.828,0)}[kind]);cam.rotation_euler=(at-cam.location).to_track_quat('-Z','Y').to_euler();cam.data.ortho_scale=.34;scene.camera=cam;scene.render.resolution_x=720;scene.render.resolution_y=720
 else:scene.camera=bpy.data.objects['Reference_'+kind];scene.render.resolution_x=384;scene.render.resolution_y=896
 scene.render.filepath=str(OUT/(name+'.png'));bpy.ops.render.render(write_still=True);renders.append(name+'.png')
for kind in ('head-front','head-side','head-quarter'):
 node.image=oldimage;render('prior-'+kind,1,kind);node.image=newimage;render(kind,1,kind)
for fr in (1,13):
 for kind in ('front','side','back'):render(str((fr-1)*15)+'-'+kind,fr,kind)
assert frozen()==before
scene.frame_set(1);bpy.ops.object.select_all(action='DESELECT')
for o in objects+[rig]:o.select_set(True)
bpy.context.view_layer.objects.active=body
bpy.ops.export_scene.gltf(filepath=str(OUT/'reference-body-identity.glb'),export_format='GLB',use_selection=True,export_animations=False,export_morph=True,export_normals=True,export_yup=True)
scene.frame_set(13);scene.camera=bpy.data.objects['Reference_front'];scene['visual_acceptance']='NOT_ACCEPTED; local identity study, no exact likeness claim'
bpy.ops.wm.save_as_mainfile(filepath=str(OUT/'BODYFORGE_REFERENCE_IDENTITY.blend'))
r=dict(status='SURFACE_CANDIDATE_ART_PENDING',visualAccepted=False,sourceSha256=SOURCE,scriptSha256=sha(__file__),sourceAlbedoSha256=COLOR,geometrySha256=before,geometryExact=frozen()==before,changedTexels=int(changed.sum()),outsideRegionPixelsExact=True,maxBlend=float(alpha.max()),renders=renders,limits=['Procedural pigment simulates short stubble, not a photograph or measured hair density','No muscle shadows or body texture changes outside the local mask and gutter','Face and body likeness remain unaccepted'])
r['files']=[dict(file=p.name,bytes=p.stat().st_size,sha256=sha(p)) for p in sorted(OUT.iterdir()) if p.is_file()]
(OUT/'receipt.json').write_text(json.dumps(r,indent=2,allow_nan=False),encoding='utf-8');print('IDENTITY_SURFACE_CREATED',str(OUT),r['changedTexels'],flush=True)
