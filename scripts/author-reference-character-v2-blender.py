"""Owner-reference reconstruction, first complete-mesh authoring checkpoint.
Restores feet and hidden body; does not claim likeness or production readiness.
"""
import bpy,sys,json,hashlib,math
from pathlib import Path
import numpy as np
from mathutils import Vector,Quaternion
from mathutils.kdtree import KDTree
sys.dont_write_bytecode=True
ROOT=Path.cwd(); QA=ROOT/'.bodyforge-qa/reference-canon'; OUT=QA/'authoring-run02'
assert not OUT.exists(),'fresh output required'
REF=QA/'owner-reference.png'
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
assert sha(REF)=='915394f0be5cb046cc304fa0816b25460e3c13d47798b228db8ac76954d5a119'
old=Path('G:/github/BODYFORGE/.bodyforge-qa/avatar-foundation-20261127/foundation-v1')
meta=json.loads((old/'measurements.json').read_text(encoding='utf-8-sig'))
assert sha(old/'foundation-v1.blend')==meta['blendSha256']=='7d3f8fc17c314b81b313332384e9dcf479df3b7b5083c0412504e8486c21368c'
helper=Path('G:/github/BODYFORGE_back_shape_20261210/scripts')
sys.path.insert(0,str(helper))
import importlib
q=importlib.import_module('verify-regional-posed-clearance-blender')
model=ROOT/'.bodyforge-qa/avatar-zones-20261127/v5d/foundation-zones-v5.glb'
fields_path=Path('G:/github/BODYFORGE_core_natural_20261210/.bodyforge-qa/bf310-core-natural-run01/core-natural-candidate.bin')
raw=q.read_pinned(fields_path,5239564,'eb61967361c1a6663e0da0ea2c5a75491a401feb1c8738a1ddfa89e9ed10263b')
fs=q.fields(raw);doc,acc=q.load_glb(q.read_pinned(model,14719772,q.MODEL_SHA))
convert=lambda x:np.column_stack((x[:,0],-x[:,2],x[:,1])).astype(np.float32)
# Restore the complete, previously verified master and its rig, not clipped GLB skin.
bpy.ops.wm.read_factory_settings(use_empty=True)
with bpy.data.libraries.load(str(old/'foundation-v1.blend'),link=False) as (src,dst):
 assert 'BF_Anatomy_Master' in src.objects and 'BF_FoundationRig_V1' in src.objects
 dst.objects=['BF_Anatomy_Master','BF_FoundationRig_V1']
for o in dst.objects:bpy.context.scene.collection.objects.link(o)
body=bpy.data.objects['BF_Anatomy_Master'];rig=bpy.data.objects['BF_FoundationRig_V1']
body.name='BF_Reference_FullBody_DRAFT';rig.name='BF_Reference_Rig_DRAFT'
for k in body.data.shape_keys.key_blocks:k.value=0
base=np.empty(len(body.data.vertices)*3,np.float32);body.data.shape_keys.key_blocks['Basis'].data.foreach_get('co',base);base=base.reshape(-1,3)
assert len(base)==42342 and np.isfinite(base).all() and np.max(abs(base))<3
faces=[tuple(p.vertices) for p in body.data.polygons]
assert len(faces)==42340
body.shape_key_clear();body.hide_render=False;body.hide_viewport=False;body.hide_set(False);rig.hide_render=True
# Transfer regional deltas from visible skin; garment surface fills hidden areas.
ps=[];channels={k:[] for k in q.KEYS}
for name in q.PARTS:
 node=next(n for n in doc['nodes'] if n.get('name')==name)
 pr=doc['meshes'][node['mesh']]['primitives'][0];p=acc(pr['attributes']['POSITION']);ps.append(convert(p))
 for key in q.KEYS:
  a=np.zeros_like(p);ids,v=fs[name][1][key];a[ids]=v[:,:3];channels[key].append(convert(a))
points=np.concatenate(ps);tree=KDTree(len(points))
for i,p in enumerate(points):tree.insert(p,i)
tree.balance()
nearest=[tree.find_n(Vector(p),4) for p in base]
ids=np.array([[v[1] for v in ns] for ns in nearest]);dist=np.array([[v[2] for v in ns] for ns in nearest])
w=1/np.maximum(dist,1e-7)**2;exact=dist[:,0]<1e-6;w[exact]=np.array([1,0,0,0]);w/=w.sum(axis=1,keepdims=True)
fade=1-np.clip((dist[:,0]-.008)/.045,0,1);foot=base[:,2]<.12;head=base[:,2]>1.425
mapped={}
for key in q.KEYS:
 a=np.concatenate(channels[key]);v=np.einsum('nk,nkj->nj',w,a[ids])*fade[:,None]
 if not key.startswith('BUILD_'):v[foot|head]=0
 else:v[foot]=0
 mapped[key]=v.astype(np.float32)
p0=base+mapped['BUILD_SOLID']
assert np.isfinite(p0).all() and np.max(abs(p0))<3
body.data.vertices.foreach_set('co',p0.ravel());body.data.update()
keys=[k for k in q.KEYS if not k.startswith('BUILD_')]
ctrl=bpy.data.objects.new('BF_REFERENCE_LEVELS_0_TO_12',None);bpy.context.scene.collection.objects.link(ctrl)
ctrl.empty_display_size=.10;ctrl.location=(.55,0,1.0)
for z in q.ZONES:
 ctrl[z]=0.;ctrl.id_properties_ui(z).update(min=0,max=12,soft_min=0,soft_max=12,description='Independent muscle level; reference endpoints 0 and 12')
 for lv in range(13):ctrl[z]=float(lv);ctrl.keyframe_insert(data_path='["'+z+'"]',frame=lv+1)
ctrl['reference_status']='DRAFT / target not yet reproduced'
ctrl['target_total_min']=0;ctrl['target_total_max']=180

def add_keys(obj,rest,deltas):
 obj.shape_key_add(name='Basis',from_mix=False)
 for key in keys:
  sk=obj.shape_key_add(name=key,from_mix=False);sk.data.foreach_set('co',(rest+deltas[key]).astype(np.float32).ravel())
  zone,suffix=key.lower().rsplit('_',1);dr=sk.driver_add('value').driver
  var=dr.variables.new();var.name='v';var.type='SINGLE_PROP';var.targets[0].id=ctrl;var.targets[0].data_path='["'+zone+'"]'
  dr.expression='v/12' if suffix=='volume' else '.35*(v/12)+.65*(v/12)**2'
add_keys(body,p0,mapped)
for p in body.data.polygons:p.use_smooth=True
# Restored feet remain original; the skeletal pose is a shared reference pose.
for side,angle in [('L',14),('R',-14)]:
 bone=rig.pose.bones['upperarm_'+side];bone.rotation_mode='QUATERNION'
 axis=bone.bone.matrix_local.to_quaternion().inverted()@Vector((0,1,0))
 bone.rotation_quaternion=Quaternion(axis,math.radians(angle))
# Extract fitted short trunks from the full body surface. Same topology subset
# and morph fields, a small normal offset; production cloth QA remains pending.
bpy.context.scene.frame_set(1);bpy.context.view_layer.update()
norm=np.array([v.normal[:] for v in body.data.vertices],np.float32)
def clip(poly,height,above):
 out=[]
 for i,current in enumerate(poly):
  previous=poly[i-1];a,wa=previous;b,wb=current
  ina=(a[2]>=height) if above else (a[2]<=height)
  inb=(b[2]>=height) if above else (b[2]<=height)
  if ina!=inb:
   t=(height-a[2])/(b[2]-a[2]);pos=a+t*(b-a)
   weights={k:(1-t)*wa.get(k,0)+t*wb.get(k,0) for k in set(wa)|set(wb)}
   out.append((pos,weights))
  if inb:out.append(current)
 return out
vertices=[];weights=[];polygons=[];lookup={}
for f in faces:
 p=p0[list(f)]
 if np.max(abs(p[:,0]))>.255 or p[:,2].max()<.735 or p[:,2].min()>.938:continue
 poly=[(p0[i].astype(np.float64),{i:1.}) for i in f]
 poly=clip(clip(poly,.735,True),.938,False)
 if len(poly)<3:continue
 face=[]
 for pos,ws in poly:
  key=tuple(sorted((i,round(w,8)) for i,w in ws.items() if w>1e-8))
  if key not in lookup:
   lookup[key]=len(vertices);n=sum(w*norm[i] for i,w in ws.items());n/=max(np.linalg.norm(n),1e-8)
   vertices.append(pos+.0045*n);weights.append(ws)
  face.append(lookup[key])
 if len(set(face))>=3:polygons.append(face)
assert len(vertices)>500 and len(polygons)>500
co=np.array(vertices,np.float32);used=list(range(len(vertices)))
mesh=bpy.data.meshes.new('Reference_Trunks_Mesh');mesh.from_pydata(co.tolist(),[],polygons);mesh.update()
trunks=bpy.data.objects.new('BF_Reference_ShortTrunks_DRAFT',mesh);bpy.context.scene.collection.objects.link(trunks)
for g in body.vertex_groups:trunks.vertex_groups.new(name=g.name)
for j,ws in enumerate(weights):
 boneweights={}
 for i,factor in ws.items():
  for g in body.data.vertices[i].groups:boneweights[g.group]=boneweights.get(g.group,0)+factor*g.weight
 best=sorted(boneweights.items(),key=lambda x:-x[1])[:4];total=sum(w for _,w in best)
 for i,w in best:
  if w>1e-8:trunks.vertex_groups[i].add([j],w/total,'REPLACE')
arm=trunks.modifiers.new('Shared rig','ARMATURE');arm.object=rig
clothdeltas={k:np.array([sum(w*mapped[k][i] for i,w in ws.items()) for ws in weights],np.float32) for k in keys}
add_keys(trunks,co,clothdeltas)
for p in mesh.polygons:p.use_smooth=True
# Normalize body skin weights to four influences before export (no silent trim).
for v in body.data.vertices:
 entries=sorted([(g.group,g.weight) for g in v.groups if g.weight>1e-8],key=lambda t:-t[1])
 if len(entries)>4:
  for g,w in entries:body.vertex_groups[g].remove([v.index])
  total=sum(w for g,w in entries[:4])
  for g,w in entries[:4]:body.vertex_groups[g].add([v.index],w/total,'REPLACE')
# Import only existing head accessories, retaining original authoring identity.
before=set(bpy.data.objects);bpy.ops.import_scene.gltf(filepath=str(model));imported=set(bpy.data.objects)-before
keep=[]
for o in imported:
 if o.name in ['BF_Foundation_Hair_crop','BF_Foundation_Scalp','BF_Foundation_Brows','BF_Foundation_Eye_L','BF_Foundation_Eye_R','BF_Foundation_Iris_L','BF_Foundation_Iris_R']:
  world=o.matrix_world.copy();o.parent=None;o.matrix_world=world;keep.append(o)
for o in imported:
 if o not in keep:bpy.data.objects.remove(o,do_unlink=True)
# Neutral authoring materials: avoids claiming an unfinished face is photoreal.
def mat(name,color,rough):
 m=bpy.data.materials.new(name);m.diffuse_color=(*color,1);m.use_nodes=True
 bs=m.node_tree.nodes.get('Principled BSDF');bs.inputs['Base Color'].default_value=(*color,1);bs.inputs['Roughness'].default_value=rough
 return m
skin=mat('Authoring skin - texture reconstruction pending',(.63,.45,.32),.62)
cloth=mat('Charcoal fitted trunks',(.035,.042,.05),.86)
body.data.materials.clear();body.data.materials.append(skin);trunks.data.materials.clear();trunks.data.materials.append(cloth)
for o in keep:
 c=(.040,.026,.018) if any(k in o.name for k in ('Hair','Scalp','Brows')) else (.11,.075,.04) if 'Iris' in o.name else (.62,.59,.56)
 o.data.materials.clear();o.data.materials.append(mat(o.name+' authoring material',c,.62))
# Reference images are packed in the blend. Camera backgrounds are comparison
# aids, not fake rendered geometry.
image=bpy.data.images.load(str(REF));assert tuple(image.size)==(1536,1024);image.pack()
refs=bpy.data.collections.new('OWNER_REFERENCE_IMAGES');bpy.context.scene.collection.children.link(refs)
empty=bpy.data.objects.new('OWNER_REFERENCE_0_180_AND_180_180',None);refs.objects.link(empty);empty.empty_display_type='IMAGE';empty.data=image;empty.empty_display_size=2.8;empty.location=(2.1,0,1.0);empty.rotation_euler=(math.pi/2,0,0)
empty['sha256']=sha(REF);empty['authority']='Owner-selected target; not a current model render'
scene=bpy.context.scene;scene.frame_start=1;scene.frame_end=13
for l in (0,6,12):scene.timeline_markers.new(str(l*15)+'/180',frame=l+1)
scene['owner_visual_canon']='0/180 and 180/180: front/side/back'
scene['visual_acceptance']='NOT_ACCEPTED; complete likeness not established'
scene.world=bpy.data.worlds.new('Reference gray studio');scene.world.color=(.10,.115,.13)
scene.render.engine='BLENDER_WORKBENCH';s=scene.display.shading;s.light='STUDIO';s.color_type='MATERIAL';s.show_shadows=True;s.show_cavity=False;s.background_type='WORLD'
scene.render.resolution_x=384;scene.render.resolution_y=896;scene.render.resolution_percentage=100;scene.render.image_settings.file_format='PNG'
cameras={}
for name,loc in [('front',(0,-4,.85)),('side',(-4,0,.85)),('back',(0,4,.85))]:
 data=bpy.data.cameras.new('Reference_'+name);data.type='ORTHO';data.ortho_scale=1.86
 o=bpy.data.objects.new(data.name,data);scene.collection.objects.link(o);o.location=loc;o.rotation_euler=(Vector((0,0,.85))-o.location).to_track_quat('-Z','Y').to_euler();cameras[name]=o
OUT.mkdir(parents=True,exist_ok=False)
renders=[]
for level in (0,12):
 scene.frame_set(level+1)
 for view,cam in cameras.items():
  scene.camera=cam;dest=OUT/(str(level*15)+'-'+view+'.png');scene.render.filepath=str(dest);bpy.ops.render.render(write_still=True);renders.append(dest.name)
# Scene export has real morph targets and the complete uncut feet.
scene.frame_set(1);bpy.ops.object.select_all(action='DESELECT')
for o in [body,rig,trunks]+keep:o.select_set(True)
bpy.context.view_layer.objects.active=body
bpy.ops.export_scene.gltf(filepath=str(OUT/'reference-body-draft.glb'),export_format='GLB',use_selection=True,export_animations=False,export_morph=True,export_normals=True,export_yup=True)
scene.frame_set(13);scene.camera=cameras['front']
for screen in bpy.data.screens:
 for area in screen.areas:
  if area.type=='VIEW_3D':area.spaces.active.region_3d.view_perspective='CAMERA';area.spaces.active.shading.color_type='MATERIAL'
bpy.ops.wm.save_as_mainfile(filepath=str(OUT/'BODYFORGE_REFERENCE_AUTHORING.blend'))
report={'status':'AUTHORING_CHECKPOINT_NOT_VISUAL_MATCH','visualAccepted':False,'referenceSha256':sha(REF),'uploadedReferenceSha256':'06c2f00aa40b6e8f7ce8758ba7f1bd678f5f5968f72014a9a1f50654d08879de','sourceMasterSha256':meta['blendSha256'],'fieldSourceSha256':hashlib.sha256(raw).hexdigest(),'helperSha256':sha(q.__file__),'scriptSha256':sha(__file__),'fullBodyVertices':len(base),'fullBodyFaces':len(faces),'zoneCount':15,'shapeCount':len(body.data.shape_keys.key_blocks),'endpointTotals':[0,180],'footVertices':int(foot.sum()),'protectedFootMaxDisplacementM':float(max(np.max(abs(mapped[k][foot])) for k in keys)),'transferDistanceQuantilesM':np.quantile(dist[:,0],[.5,.9,.99,1]).tolist(),'shortsVertices':len(used),'rigBones':len(rig.data.bones),'renders':renders,'readbackVerified':False,'limits':['Current face and hair are not the target identity','Reference appearance, materials and silhouettes are not yet matched','Complete feet restored from source, not fully refitted','Regional transfer includes approximate hidden-surface interpolation','No runtime activation or animation/garment clearance claim']}
(OUT/'receipt.json').write_text(json.dumps(report,indent=2,allow_nan=False),encoding='utf-8')
print('REFERENCE_AUTHORING_CREATED',str(OUT),json.dumps({k:v for k,v in report.items() if k not in ('limits','renders')}),flush=True)