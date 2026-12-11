"""Reference hairstyle and rigid head attachment study.
Replaces the ear-crossing old crop only in a new editable scene.
"""
import bpy,numpy as np,math,json,hashlib,random
from pathlib import Path
from mathutils import Vector,Quaternion
from mathutils.bvhtree import BVHTree
ROOT=Path.cwd();QA=ROOT/'.bodyforge-qa/reference-canon'
SRC=QA/'reference-face-run02/BODYFORGE_REFERENCE_FACE.blend';OUT=QA/'reference-identity-groom-run02'
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
SOURCE='185eac0b82b49e365172272ce907a495f2f926a0d3541852503a51cf5ca51fbb'
assert sha(SRC)==SOURCE and not OUT.exists()
bpy.ops.wm.open_mainfile(filepath=str(SRC),load_ui=False,use_scripts=False)
body=bpy.data.objects['BF_Reference_FullBody_DRAFT'];trunks=bpy.data.objects['BF_Reference_ShortTrunks_DRAFT']
rig=bpy.data.objects['BF_Reference_Rig_DRAFT'];scene=bpy.context.scene
oldhair=bpy.data.objects['BF_Foundation_Hair_reference_swept'];oldscalp=None
kept=[o for o in bpy.data.objects if o.type=='MESH' and (o in (body,trunks) or o.name.startswith('BF_Foundation_')) and o not in (oldhair,oldscalp)]
def arr(k):
 a=np.empty(len(k.data)*3,np.float32);k.data.foreach_get('co',a);return a.reshape(-1,3)
def frozen_hash():
 h=hashlib.sha256()
 for o in sorted(kept,key=lambda o:o.name):
  h.update(o.name.encode());h.update(np.asarray([v.co[:] for v in o.data.vertices],np.float32).tobytes());h.update(np.asarray([l.vertex_index for l in o.data.loops],np.int32).tobytes())
  if o.data.shape_keys:
   for k in o.data.shape_keys.key_blocks:h.update(k.name.encode());h.update(arr(k).tobytes())
 return h.hexdigest()
before=frozen_hash();scene.frame_set(1);bpy.context.view_layer.update()
m=body.data;m.calc_loop_triangles();P=arr(m.shape_keys.key_blocks['Basis'])
tri=np.asarray([t.vertices[:] for t in m.loop_triangles],np.int32);tree=BVHTree.FromPolygons(P.tolist(),tri.tolist(),all_triangles=True)
center=Vector((0,-.045,1.596));radius=Vector((.081,.099,.090))
def smooth(x):
 t=max(0.,min(1.,x));return t*t*(3-2*t)
def edge(phi):
 f=math.sin(phi);front=max(0.,f);back=max(0.,-f)
 # Recess the side above the ear; a slightly uneven frontal hairline.
 return 1.64-.51*front+.80*back+.32*math.exp(-((f-.25)/.13)**4)+.014*math.sin(3*phi+.45)*front+.007*math.sin(31*phi+.7)+.004*math.sin(53*phi+1.6)
def direction(phi,r):
 theta=edge(phi)*r
 return Vector((radius.x*math.sin(theta)*math.cos(phi),-radius.y*math.sin(theta)*math.sin(phi),radius.z*math.cos(theta))).normalized()
def parameters(d):
 v=Vector((d.x/radius.x,-d.y/radius.y,d.z/radius.z)).normalized()
 phi=math.atan2(v.y,v.x);theta=math.acos(max(-1,min(1,v.z)))
 return phi,min(.998,theta/edge(phi))
def surface(phi,r):
 d=direction(phi,r);hit,n,i,dist=tree.ray_cast(center+d*.26,-d,.26)
 assert hit is not None and hit.z>1.48 and n.dot(d)>.10,(phi,r,hit,n)
 return hit,n,d
def lift(phi,r,hit):
 top=smooth((hit.z-1.602)/.070)
 front=max(0,math.sin(phi));quiff=math.exp(-((r-.48)/.25)**2)*front**1.5
 wave=(.5+.5*math.sin(7*phi+6*r+.45*math.sin(3*phi)))*.0028*top+.0016*math.sin(13*phi+8*r)*top
 return .00065+max(0.,.0060*top+.0095*quiff*top+wave)*(1-smooth((r-.71)/.29))
rng=random.Random(3103112026);verts=[];faces=[];colors=[];root_checks=[];tip_checks=[]
def add(p,tone):
 verts.append(tuple(p));colors.append((.023*tone,.0115*tone,.0055*tone,1.));return len(verts)-1
# Low, scalp-fitted cap with rounded top and tapered hairline.
N=128;rows=26
hit,n,d=surface(0,0);pole=add(hit+d*lift(0,0,hit),.78)
for j in range(1,rows+1):
 r=.975*j/rows
 for i in range(N):
  phi=2*math.pi*i/N;h,n,d=surface(phi,r)
  tone=.72+.13*math.sin(9*phi+6*r)+.055*math.sin(23*phi-4*r)
  add(h+d*lift(phi,r,h),tone)
  if j==1:faces.append((pole,1+i,1+(i+1)%N))
  else:
   a=1+(j-2)*N+i;b=1+(j-2)*N+(i+1)%N;c=1+(j-1)*N+(i+1)%N;e=1+(j-1)*N+i
   faces.append((a,e,c,b))
# Each ribbon follows the surface; the top is swept back and sideways,
# not a uniform brush of radial spikes. Sides are short and combed rearward.
STRANDS=7400;SEG=6
cap_faces=len(faces)
for k in range(STRANDS):
 phi=rng.uniform(-math.pi,math.pi);r=math.sqrt(rng.uniform(.0002,.994))
 h,n,d=surface(phi,r);root=h+d*lift(phi,r,h)
 top=smooth((h.z-1.602)/.065);front=max(0.,math.sin(phi))
 length=(.006+.026*top+.009*top*front)*rng.uniform(.72,1.24)
 angular=length/.09
 topflow=Vector((.82,.50,.13+.24*math.sin(phi*2.7+r*8)));sideflow=Vector((.10*(1 if d.x>0 else -1),.85,-.37))
 flow=topflow*top+sideflow*(1-top)
 flow+=Vector((rng.uniform(-.14,.14),rng.uniform(-.14,.14),rng.uniform(-.15,.15)))
 flow=(flow-d*flow.dot(d)).normalized()
 if flow.length<.1:continue
 arch=(.00065+.0048*top+.0045*top*front)*rng.uniform(.55,1.5)
 if top>.7 and rng.random()<.055:arch*=1.50
 width=(.00062+.00072*top)*rng.uniform(.60,1.45)
 tone=rng.uniform(.67,1.32);points=[];dirs=[]
 for j in range(SEG+1):
  t=j/SEG;v=(d+flow*(angular*t)).normalized();ph,rr=parameters(v)
  hh,nn,dd=surface(ph,rr)
  up=.00020+arch*math.sin(math.pi*t)**.80+.0018*top*t
  pp=hh+dd*(lift(ph,rr,hh)+up)
  points.append(pp);dirs.append(dd)
 # Reject nearly static strands at a constrained edge.
 if (points[-1]-points[0]).length<.0015:continue
 ids=[]
 for j,(pp,dd) in enumerate(zip(points,dirs)):
  t=j/SEG;axis=(points[min(j+1,SEG)]-points[max(j-1,0)]).normalized()
  side=dd.cross(axis).normalized()
  if side.length<.1:side=Vector((1,0,0))
  w=width*(.20+.80*(1-t)**.60);co=tone*(.72+.35*t)
  ids.append((add(pp-side*w*.5,co),add(pp+side*w*.5,co)))
 for j in range(SEG):faces.append((ids[j][0],ids[j+1][0],ids[j+1][1],ids[j][1]))
 root_checks.append(float(tree.find_nearest(points[0])[3]));tip_checks.append(float(tree.find_nearest(points[-1])[3]))
# Orient opaque cap outward; vertex ribbons remain double-sided.
V=np.asarray(verts,float);C=np.asarray(center,float)
for i in range(cap_faces):
 f=faces[i];q=V[list(f)];n=np.cross(q[1]-q[0],q[2]-q[0]);
 if np.dot(n,q.mean(0)-C)<0:faces[i]=tuple(reversed(f))
mesh=bpy.data.meshes.new('BF_Reference_SweptHairMesh');mesh.from_pydata(verts,[],faces);mesh.update()
# Reorient cap consistently toward scalp exterior. Ribbons are two sided.
for p in mesh.polygons:p.use_smooth=True
hair=bpy.data.objects.new('BF_Foundation_Hair_reference_swept_candidate',mesh);scene.collection.objects.link(hair)
attr=mesh.color_attributes.new(name='HairColor',type='BYTE_COLOR',domain='POINT');attr.data.foreach_set('color',np.asarray(colors,np.float32).ravel())
mat=bpy.data.materials.new('BF Reference Swept Brown Hair');mat.use_nodes=True;mat.diffuse_color=(.023,.0115,.0055,1)
bs=mat.node_tree.nodes.get('Principled BSDF');bs.inputs['Roughness'].default_value=.72;bs.inputs['Specular IOR Level'].default_value=.20
vc=mat.node_tree.nodes.new('ShaderNodeVertexColor');vc.layer_name=attr.name;mat.node_tree.links.new(vc.outputs['Color'],bs.inputs['Base Color'])
mesh.materials.append(mat);mat.use_backface_culling=False
# Replace prior hair only in the new candidate; prior file remains untouched.
bpy.data.objects.remove(oldhair,do_unlink=True)
hair.name='BF_Foundation_Hair_reference_swept'
accessories=[o for o in kept if o not in (body,trunks)]+[hair]
for o in accessories:
 w=o.matrix_world.copy();o.parent=rig;o.parent_type='BONE';o.parent_bone='head';o.matrix_world=w
bpy.context.view_layer.update()
assert frozen_hash()==before
# Rigid follow check under a reversible head rotation.
bone=rig.pose.bones['head'];rotmode=bone.rotation_mode;old=bone.matrix_basis.copy()
world={o.name:o.matrix_world.copy() for o in accessories}
head0=rig.matrix_world@bone.matrix
bone.rotation_mode='QUATERNION';bone.rotation_quaternion=Quaternion((0,0,1),math.radians(12));bpy.context.view_layer.update()
head1=rig.matrix_world@bone.matrix;transform=head1@head0.inverted()
errors={o.name:max(abs(v) for row in (o.matrix_world-transform@world[o.name]) for v in row) for o in accessories}
assert max(errors.values())<2e-5,errors
bone.rotation_mode=rotmode;bone.matrix_basis=old;bpy.context.view_layer.update()
assert max(max(abs(v) for row in (o.matrix_world-world[o.name]) for v in row) for o in accessories)<2e-5
P_h=np.asarray(verts,float);earzone=(abs(P_h[:,0])>.078)&(P_h[:,2]>1.520)&(P_h[:,2]<1.585)&(P_h[:,1]>.0-0.070)&(P_h[:,1]<.030)
assert not earzone.any(),('ear coverage',int(earzone.sum()))
assert P_h[:,2].max()<1.735
assert len(root_checks)>6200 and max(root_checks)<.04 and min(root_checks)>.0001
print('GROOM_GEOMETRY',json.dumps(dict(vertices=len(verts),polygons=len(faces),strands=len(root_checks),rootDistanceM=np.quantile(root_checks,[0,.5,.95,1]).tolist(),tipDistanceM=np.quantile(tip_checks,[0,.5,.95,1]).tolist(),earZoneVertices=int(earzone.sum()),heightM=float(P_h[:,2].max()),followMaxError=max(errors.values()))),flush=True)
OUT.mkdir(exist_ok=False)
close=bpy.data.objects['Reference_appearance_close'];renders=[]
def render(name,f,view):
 scene.frame_set(f);bpy.context.view_layer.update()
 if view.startswith('head'):
  z=1.575;loc={'head-front':(0,-4,z),'head-side':(-4,0,z),'head-threequarter':(-2.828,-2.828,z),'head-back':(0,4,z)}[view]
  close.location=loc;close.rotation_euler=(Vector((0,-.035,z))-close.location).to_track_quat('-Z','Y').to_euler();close.data.ortho_scale=.34
  scene.camera=close;scene.render.resolution_x=720;scene.render.resolution_y=720
 else:
  scene.camera=bpy.data.objects['Reference_'+view];scene.render.resolution_x=384;scene.render.resolution_y=896
 scene.render.filepath=str(OUT/(name+'.png'));bpy.ops.render.render(write_still=True);renders.append(name+'.png')
for view in ('head-front','head-side','head-threequarter','head-back'):render(view,1,view)
for f in (1,13):
 for view in ('front','side','back'):render(str((f-1)*15)+'-'+view,f,view)
scene.frame_set(1);bpy.ops.object.select_all(action='DESELECT')
for o in kept+[hair,rig]:o.select_set(True)
bpy.context.view_layer.objects.active=body
bpy.ops.export_scene.gltf(filepath=str(OUT/'reference-body-identity.glb'),export_format='GLB',use_selection=True,export_animations=False,export_morph=True,export_normals=True,export_yup=True)
scene.frame_set(13);scene.camera=bpy.data.objects['Reference_front'];scene.render.resolution_x=384;scene.render.resolution_y=896
scene['reference_fit_scope']='Fuller reference hairstyle with hand and facial contour candidates; artistic identity remains pending'
scene['visual_acceptance']='NOT_ACCEPTED; complete likeness not established'
bpy.ops.wm.save_as_mainfile(filepath=str(OUT/'BODYFORGE_REFERENCE_IDENTITY.blend'))
report=dict(status='GROOM_CANDIDATE_ART_PENDING',visualAccepted=False,sourceBlendSha256=SOURCE,scriptSha256=sha(__file__),protectedGeometrySha256=before,protectedGeometryExact=frozen_hash()==before,vertices=len(verts),polygons=len(faces),strands=len(root_checks),rootDistanceM=np.quantile(root_checks,[0,.5,.95,1]).tolist(),tipDistanceM=np.quantile(tip_checks,[0,.5,.95,1]).tolist(),hairBoundsM=[P_h.min(0).tolist(),P_h.max(0).tolist()],earZoneVertices=int(earzone.sum()),rigidHeadFollowError=errors,zoneCount=15,shapeCount=31,renders=renders,readbackVerified=False,limits=['Procedural swept hairstyle, not exact reference hair','Ear-zone vertex check is not a continuous triangle intersection proof','One rigid head rotation, not animation qualification','Prior hand/face candidate retained; no additional face/body/progression edits'])
report['files']=[dict(file=p.name,bytes=p.stat().st_size,sha256=sha(p)) for p in sorted(OUT.iterdir()) if p.is_file()]
(OUT/'receipt.json').write_text(json.dumps(report,indent=2,allow_nan=False),encoding='utf-8')
print('REFERENCE_GROOM_CREATED',str(OUT),flush=True)
