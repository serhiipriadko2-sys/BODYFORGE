"""Bounded reference-derived fine color on the existing UV atlas.
Uses the owner's 0/180 front/side/back only; no max-muscle shadow paint.
Geometry, growth, normal maps, original reference and earlier scenes preserved.
"""
import sys,bpy,numpy as np,math,json,hashlib,struct,zlib
from pathlib import Path
from mathutils import Vector
sys.dont_write_bytecode=True;sys.path.insert(0,str(Path(__file__).parent))
from reference_projection import detail_ratio,sample_bilinear,blend_detail
QA=Path.cwd()/'.bodyforge-qa/reference-canon'
SRC=QA/'reference-relief-run03/BODYFORGE_REFERENCE_RELIEF.blend';REF=QA/'owner-reference.png';OUT=QA/'reference-projection-run03'
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
assert sha(SRC)=='aa76a2b19bf72aa3e33c77d57dd135104c04107b3db2c3c78762fc55c1fca6b8'
assert sha(REF)=='915394f0be5cb046cc304fa0816b25460e3c13d47798b228db8ac76954d5a119'
assert not OUT.exists();bpy.ops.wm.open_mainfile(filepath=str(SRC),load_ui=False,use_scripts=False)
body=bpy.data.objects['BF_Reference_FullBody_DRAFT'];rig=bpy.data.objects['BF_Reference_Rig_DRAFT'];scene=bpy.context.scene
objs=[o for o in bpy.data.objects if o.type=='MESH' and (o.name.startswith('BF_Foundation_') or o.name in ('BF_Reference_FullBody_DRAFT','BF_Reference_ShortTrunks_DRAFT'))]
def geometry_hash():
 h=hashlib.sha256()
 for o in sorted(objs,key=lambda o:o.name):
  h.update(o.name.encode());h.update(np.asarray([v.co[:] for v in o.data.vertices],np.float32).tobytes());h.update(np.asarray([l.vertex_index for l in o.data.loops],np.int32).tobytes())
  for u in o.data.uv_layers:h.update(u.name.encode());h.update(np.asarray([v.uv[:] for v in u.data],np.float32).tobytes())
  if o.data.shape_keys:
   for k in o.data.shape_keys.key_blocks:h.update(k.name.encode());h.update(np.asarray([v.co[:] for v in k.data],np.float32).tobytes())
 for b in rig.data.bones:h.update(b.name.encode());h.update(np.asarray(b.matrix_local,np.float32).tobytes())
 return h.hexdigest()
scene.frame_set(1);bpy.context.view_layer.update();frozen=geometry_hash();OUT.mkdir(exist_ok=False)
mat=body.data.materials[0];bs=mat.node_tree.nodes.get('Principled BSDF');base_node=next(n for n in mat.node_tree.nodes if n.type=='TEX_IMAGE' and n.image and n.image.colorspace_settings.name=='sRGB')
prior_image=base_node.image;prior_color_sha=hashlib.sha256(bytes(prior_image.packed_file.data)).hexdigest()
assert prior_color_sha=='9f17e82fea093a2f7536be8f19f9da2ac8f316aa23f7f89adea81d2fc4388f1d'
normal_hashes={n.image.name:hashlib.sha256(bytes(n.image.packed_file.data)).hexdigest() for n in mat.node_tree.nodes if n.type=='TEX_IMAGE' and n.image!=prior_image}
cam=bpy.data.objects['Reference_appearance_close'];renders=[]
def render(name,fr,kind):
 scene.frame_set(fr);bpy.context.view_layer.update()
 if kind in ('head','quarter','core'):
  at=Vector((0,-.035,1.565)) if kind!='core' else Vector((0,0,1.16));cam.location=at+Vector((-2.828,-2.828,0) if kind=='quarter' else (0,-4,0));cam.rotation_euler=(at-cam.location).to_track_quat('-Z','Y').to_euler();cam.data.ortho_scale=.34 if kind!='core' else .71;scene.camera=cam;scene.render.resolution_x=720;scene.render.resolution_y=720
 else:scene.camera=bpy.data.objects['Reference_'+kind];scene.render.resolution_x=384;scene.render.resolution_y=896
 scene.render.filepath=str(OUT/(name+'.png'));bpy.ops.render.render(write_still=True);renders.append(name+'.png')
for name,fr,k in [('prior-head',1,'head'),('prior-quarter',1,'quarter'),('prior-core',13,'core')]:render(name,fr,k)
scene.frame_set(1);bpy.context.view_layer.update()
def pixels_raw(im):
 c=im.copy();c.colorspace_settings.name='Non-Color';a=np.empty(len(c.pixels),np.float32);c.pixels.foreach_get(a);a=a.reshape((c.size[1],c.size[0],4)).copy();bpy.data.images.remove(c);return a
ref_image=bpy.data.images.load(str(REF),check_existing=False);ref=pixels_raw(ref_image)[::-1,:,:3]
assert ref.shape==(1024,1536,3)
old_raw=pixels_raw(prior_image)[:,:,:3];H,W,_=old_raw.shape;assert (W,H)==(3072,2048)
def linear(a):return np.where(a<=.04045,a/12.92,((a+.055)/1.055)**2.4)
def srgb(a):return np.where(a<=.0031308,12.92*a,1.055*np.maximum(a,0)**(1/2.4)-.055)
lin=linear(ref)
# Independent fine-detail bands: coarse light direction largely divided out.
face_ratio=detail_ratio(lin,3);body_ratio=np.minimum(1.,detail_ratio(lin,1))
m=body.data;m.calc_loop_triangles();P=np.asarray([v.co[:] for v in m.shape_keys.key_blocks['Basis'].data],np.float32);normal=np.asarray([v.vector[:] for v in m.corner_normals],np.float32);uv=np.asarray([d.uv[:] for d in m.uv_layers['BF_Reference_Skin_Atlas'].data]);li=np.asarray([l.vertex_index for l in m.loops],np.int32)
pos=np.zeros((H,W,3),np.float32);ns=np.zeros_like(pos);covered=np.zeros((H,W),bool)
for face in m.loop_triangles:
 ids=np.asarray(face.loops[:]);points=P[li[ids]]
 if points[:,2].max()<.94 or points[:,2].min()>1.68:continue
 q=uv[ids]*[W,H]-.5;lo=np.maximum([0,0],np.ceil(q.min(0)).astype(int));hi=np.minimum([W-1,H-1],np.floor(q.max(0)).astype(int))
 if (hi<lo).any():continue
 a,b=q[1]-q[0],q[2]-q[0];det=a[0]*b[1]-a[1]*b[0]
 if abs(det)<1e-10:continue
 xx,yy=np.meshgrid(np.arange(lo[0],hi[0]+1),np.arange(lo[1],hi[1]+1));xx=xx.ravel();yy=yy.ravel();dx=xx-q[0,0];dy=yy-q[0,1]
 u=(dx*b[1]-dy*b[0])/det;v=(a[0]*dy-a[1]*dx)/det;k=(u>=-1e-7)&(v>=-1e-7)&(u+v<=1.0000001)
 xi,yi=xx[k],yy[k];w=np.column_stack((1-u[k]-v[k],u[k],v[k])).astype(np.float32)
 pos[yi,xi]=w@points;ns[yi,xi]=w@normal[ids];covered[yi,xi]=True
p=pos[covered];n=ns[covered];n/=np.maximum(np.linalg.norm(n,axis=1,keepdims=True),1e-10);x,y,z=p.T;ax=abs(x)
base=linear(old_raw[covered]);result=base.copy()
def smooth(a):
 t=np.clip(a,0,1);return t*t*(3-2*t)
def gauss(a,c,w):return np.exp(-((a-c)/w)**2)
def skin_conf(rgb):
 return smooth((rgb[:,0]-rgb[:,1]-.010)/.038)*smooth((rgb[:,1]-rgb[:,2]-.004)/.032)*smooth((rgb[:,0]-.09)/.14)
# Calibrated source landmarks in pixel space, intentionally recorded for audit.
facez=[1.42,1.45,1.503,1.532,1.5737,1.605,1.655,1.68];facey=[231,216,195,181,160,143,126,113]
torsoz=[.94,.975,1.047,1.15,1.247,1.33,1.42];torsoy=[444,429,397,350,310,268,232]
face_y=np.interp(z,facez,facey);body_y=np.interp(z,torsoz,torsoy)
face_gate=smooth((z-1.433)/.023)*(1-smooth((z-1.641)/.028))*(1-smooth((ax-.073)/.025))
# Avoid printing an eye, nostril hole or eyebrow onto another surface.
eye_protect=np.maximum(gauss(ax,.033,.020)*gauss(z,1.575,.013),.75*gauss(ax,.035,.027)*gauss(z,1.604,.011))
face_gate*=1-np.clip(eye_protect,0,1)
torso_gate=smooth((z-.980)/.035)*(1-smooth((z-1.340)/.045))*(1-smooth((ax-.133)/.035))
front=smooth((-n[:,1]-.22)/.66);back=smooth((n[:,1]-.22)/.66);side=smooth((abs(n[:,0])-.40)/.55)
# Preserve authored nipples and navel; source landmarks are too coarse for exact registration.
protected_features=smooth((np.sqrt(((ax-.108)/.022)**2+((z-1.247)/.023)**2)-1)/.70)*smooth((np.sqrt((x/.020)**2+((z-1.047)/.024)**2)-1)/.70)
front*=protected_features
passes=[('torso-front-dark-detail',154.5+x*450,body_y,torso_gate*front,.92,body_ratio),('torso-back-dark-detail',606.8-x*440,body_y,torso_gate*back,.70,body_ratio)]
mask_all=np.zeros(len(p));records=[]
for name,sx,sy,mask,strength,ratios in passes:
 rgb,valid=sample_bilinear(ref,sx,sy);ratio,valid2=sample_bilinear(ratios,sx,sy)
 conf=skin_conf(rgb);weight=np.clip(mask*conf*valid*valid2,0,1);result=blend_detail(result,ratio,weight,strength)
 mask_all=np.maximum(mask_all,weight);records.append(dict(name=name,strength=strength,weightedTexels=int((weight>.02).sum()),peakMask=float(weight.max())))
active=mask_all>1e-6;assert active.sum()>100000
out=np.uint8(np.clip(old_raw,0,1)*255+.5);selected=out[covered].copy();selected[active]=np.uint8(np.clip(srgb(result[active]),0,1)*255+.5);out[covered]=selected
oldbytes=np.uint8(np.clip(old_raw,0,1)*255+.5);editmask=np.zeros((H,W),bool);editmask[covered]=active
assert np.array_equal(out[~editmask],oldbytes[~editmask]);assert np.isfinite(result).all()
# Dilate only edited edge colors across an unoccupied UV gutter. Keep all
# original occupied pixels outside the region exact.
occupancy=covered.copy();dilated=editmask.copy()
for _ in range(5):
 nxt=dilated.copy()
 for dy,dx in ((1,0),(-1,0),(0,1),(0,-1)):
  have=np.roll(dilated,(dy,dx),(0,1));sel=have&~nxt&~occupancy
  if dy==1:sel[0,:]=False
  if dy==-1:sel[-1,:]=False
  if dx==1:sel[:,0]=False
  if dx==-1:sel[:,-1]=False
  out[sel]=np.roll(out,(dy,dx),(0,1))[sel];nxt|=sel
 dilated=nxt
assert np.array_equal(out[~dilated],oldbytes[~dilated])
def save_png(path,a):
 def chunk(tag,d):return struct.pack('>I',len(d))+tag+d+struct.pack('>I',zlib.crc32(tag+d)&0xffffffff)
 raw=b''.join(b'\0'+row.tobytes() for row in a[::-1]);path.write_bytes(b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR',struct.pack('>2I5B',W,H,8,2,0,0,0))+chunk(b'IDAT',zlib.compress(raw,6))+chunk(b'IEND',b''))
texfile=OUT/'skin-reference-detail.png';save_png(texfile,out)
im=bpy.data.images.load(str(texfile),check_existing=False);im.colorspace_settings.name='sRGB';im.pack();base_node.image=im
assert geometry_hash()==frozen
for name,fr,k in [('head',1,'head'),('quarter',1,'quarter'),('core',13,'core')]:render(name,fr,k)
for fr in (1,13):
 for v in ('front','side','back'):render(str((fr-1)*15)+'-'+v,fr,v)
assert {n.image.name:hashlib.sha256(bytes(n.image.packed_file.data)).hexdigest() for n in mat.node_tree.nodes if n.type=='TEX_IMAGE' and n.image!=im}==normal_hashes
scene.frame_set(1);bpy.ops.object.select_all(action='DESELECT')
for o in objs+[rig]:o.select_set(True)
bpy.context.view_layer.objects.active=body
bpy.ops.export_scene.gltf(filepath=str(OUT/'reference-body-projection.glb'),export_format='GLB',use_selection=True,export_animations=False,export_morph=True,export_normals=True,export_yup=True)
scene.frame_set(13);scene.camera=bpy.data.objects['Reference_front'];scene['visual_acceptance']='NOT_ACCEPTED; reference-derived fine pigment study'
bpy.ops.wm.save_as_mainfile(filepath=str(OUT/'BODYFORGE_REFERENCE_PROJECTION.blend'))
r=dict(status='SURFACE_CANDIDATE_ART_PENDING',visualAccepted=False,sourceSha256=sha(SRC),referenceSha256=sha(REF),scriptSha256=sha(__file__),moduleSha256=sha(Path(__file__).parent/'reference_projection.py'),protectedGeometrySha256=frozen,geometryExact=geometry_hash()==frozen,normalAndRoughnessExact=True,oldAlbedoSha256=prior_color_sha,newAlbedoSha256=sha(texfile),textureDimensions=[W,H],projectedTexels=int(active.sum()),changedTexels=int(np.any(out!=oldbytes,axis=2).sum()),outsideMaskExact=True,passes=records,landmarks=dict(faceZ=facez,faceY=facey,torsoZ=torsoz,torsoY=torsoy),renders=renders,limits=['Reference-derived pigment, not an actual albedo scan','Dark fine-detail only at radius 1; shadows may not be fully separable from pigment','Only 0/180 reference detail used; authored nipple and navel regions protected','Face pigment unchanged after rejected projection test; likeness unqualified','Binary source and derivative stay local'])
r['files']=[dict(file=p.name,bytes=p.stat().st_size,sha256=sha(p)) for p in sorted(OUT.iterdir()) if p.is_file()]
(OUT/'receipt.json').write_text(json.dumps(r,indent=2,allow_nan=False),encoding='utf-8');print('REFERENCE_PROJECTION_CREATED',json.dumps(r),flush=True)
