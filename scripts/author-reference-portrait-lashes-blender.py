"""Static lashes anchored to the actual visible eyelid margins, not guessed UVs."""
import bpy,numpy as np,json,hashlib,math,random,runpy
from pathlib import Path
from mathutils import Vector,Quaternion
from mathutils.bvhtree import BVHTree
QA=Path.cwd()/'.bodyforge-qa/reference-canon';SRC=QA/'reference-portrait-run02/BODYFORGE_REFERENCE_PORTRAIT.blend';OUT=QA/'reference-portrait-lashes-run01'
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
SOURCE='f3dc3994fc89302ecbb2cb1a30b10b2544c5b76854a40005d15101b85e50c12a'
assert sha(SRC)==SOURCE and not OUT.exists()
bpy.ops.wm.open_mainfile(filepath=str(SRC),load_ui=False,use_scripts=False);scene=bpy.context.scene;scene.frame_set(1);bpy.context.view_layer.update()
body=bpy.data.objects['BF_Reference_FullBody_DRAFT'];rig=bpy.data.objects['BF_Reference_Rig_DRAFT'];trunks=bpy.data.objects['BF_Reference_ShortTrunks_DRAFT']
original=[o for o in bpy.data.objects if o.type=='MESH' and (o in (body,trunks) or o.name.startswith('BF_Foundation_'))]
def frozen():
 h=hashlib.sha256()
 for o in sorted(original,key=lambda o:o.name):
  h.update(o.name.encode());h.update(np.asarray([v.co[:] for v in o.data.vertices],np.float32).tobytes());h.update(np.asarray([l.vertex_index for l in o.data.loops],np.int32).tobytes())
  if o.data.shape_keys:
   for k in o.data.shape_keys.key_blocks:h.update(k.name.encode());h.update(np.asarray([v.co[:] for v in k.data],np.float32).tobytes())
 return h.hexdigest()
protected=frozen();P=np.array([v.co[:] for v in body.data.shape_keys.key_blocks['Basis'].data]);body.data.calc_loop_triangles();F=[t.vertices[:] for t in body.data.loop_triangles];T=BVHTree.FromPolygons(P.tolist(),F,all_triangles=True)
verts=[];faces=[];roots=[];records=[];rng=random.Random(311121)
for side,sign in [('L',1),('R',-1)]:
 eye=bpy.data.objects['BF_Foundation_Eye_'+side];ep=np.array([eye.matrix_world@v.co for v in eye.data.vertices]);eye.data.calc_loop_triangles();ef=[t.vertices[:] for t in eye.data.loop_triangles];et=BVHTree.FromPolygons(ep.tolist(),ef,all_triangles=True)
 A=np.column_stack((2*ep,np.ones(len(ep))));s=np.linalg.lstsq(A,np.sum(ep*ep,axis=1),rcond=None)[0];c=s[:3]
 # The iris is a separate forward surface, not coplanar with the sclera.
 # Visibility and root clearance must include both, otherwise some roots
 # are planted behind the iris although they are clear of the globe.
 iris=bpy.data.objects['BF_Foundation_Iris_'+side];iris.data.calc_loop_triangles();ip=np.array([iris.matrix_world@v.co for v in iris.data.vertices]);iff=np.array([t.vertices[:] for t in iris.data.loop_triangles])+len(ep)
 et=BVHTree.FromPolygons(np.concatenate((ep,ip)).tolist(),np.concatenate((np.array(ef),iff)).tolist(),all_triangles=True)
 grid=[]
 for x in np.linspace(c[0]-.018,c[0]+.018,121):
  visible=[]
  for z in np.linspace(c[2]-.014,c[2]+.014,113):
   start=Vector((x,-.3,z));a=T.ray_cast(start,Vector((0,1,0)),.3);b=et.ray_cast(start,Vector((0,1,0)),.3)
   if b[0] is not None and (a[0] is None or b[3]<a[3]-1e-5):visible.append(z)
  if visible:grid.append((x,min(visible),max(visible)))
 g=np.array(grid);assert len(g)>40
 for upper,count in [(True,46),(False,20)]:
  for j,x in enumerate(np.linspace(g[0,0]+.0007,g[-1,0]-.0007,count)):
   u=(x-g[0,0])/(g[-1,0]-g[0,0]);rim=np.interp(x,g[:,0],g[:,2 if upper else 1]);dz=1 if upper else -1
   length=(.0015+.00165*math.sin(math.pi*u)**.7) if upper else (.00075+.0009*math.sin(math.pi*u))
   length*=rng.uniform(.82,1.14);radius=(.000043 if upper else .000030)*rng.uniform(.85,1.10)
   accepted=None
   # Root visibility is not enough: a curved filament can cross the iris
   # after leaving a valid root. Check each whole candidate tube against
   # the actual skin and combined eye/iris BVHs before accepting it.
   for offset in (.00030,.00050,.00075,.0010,.0013,.0016):
    start=Vector((x,-.3,rim+dz*offset));a=T.ray_cast(start,Vector((0,1,0)),.3);b=et.ray_cast(start,Vector((0,1,0)),.3)
    if a[0] is None or a[1].y>=-.12 or (b[0] is not None and a[3]>=b[3]):continue
    hit,normal,face,distance=a;root=hit+normal*.00012
    direction=Vector((sign*(u-.5)*.24,-1,dz*.50)).normalized()
    points=[root+direction*(length*t)+Vector((0,0,(.00075 if upper else -.00018)*t*t)) for t in np.linspace(0,1,7)]
    vv=[];ff=[]
    for k,point in enumerate(points):
     tangent=(points[min(k+1,6)]-points[max(0,k-1)]).normalized();aa=tangent.cross(Vector((1,0,0))).normalized();bb=tangent.cross(aa).normalized()
     rr=radius*(.08+.92*(1-k/6)**.8)
     for i in range(5):vv.append(tuple(point+rr*(aa*math.cos(2*math.pi*i/5)+bb*math.sin(2*math.pi*i/5))))
    for k in range(6):
     for i in range(5):ff.append((k*5+i,k*5+(i+1)%5,(k+1)*5+(i+1)%5,(k+1)*5+i))
    ff.append(tuple(reversed(range(5))));ff.append(tuple(30+i for i in range(5)))
    tube=BVHTree.FromPolygons(vv,ff,all_triangles=False)
    if tube.overlap(T) or tube.overlap(et):continue
    accepted=(vv,ff,root,face,offset);break
   assert accepted is not None,(side,upper,j,'no safe whole-curve placement')
   vv,ff,root,face,offset=accepted;base=len(verts);verts.extend(vv);faces.extend(tuple(base+i for i in f) for f in ff)
   roots.append(list(root));records.append(dict(side=side,upper=upper,lengthM=length,rootTriangle=int(face),rootOffsetM=.00012,marginOffsetM=offset))
mesh=bpy.data.meshes.new('BF_Reference_LashMesh');mesh.from_pydata(verts,[],faces);mesh.update()
for p in mesh.polygons:p.use_smooth=True
lashes=bpy.data.objects.new('BF_Foundation_Lashes_reference',mesh);scene.collection.objects.link(lashes)
mat=bpy.data.materials.new('BF Reference Fine Lashes');mat.use_nodes=True;mat.diffuse_color=(.012,.006,.003,1);bs=mat.node_tree.nodes.get('Principled BSDF');bs.inputs['Base Color'].default_value=(.012,.006,.003,1);bs.inputs['Roughness'].default_value=.60;bs.inputs['Specular IOR Level'].default_value=.25;mesh.materials.append(mat)
world= lashes.matrix_world.copy();lashes.parent=rig;lashes.parent_type='BONE';lashes.parent_bone='head';lashes.matrix_world=world;bpy.context.view_layer.update()
lashes['root_points']=json.dumps(roots);lashes['strand_count']=len(records)
assert frozen()==protected
mesh.calc_loop_triangles();lf=[t.vertices[:] for t in mesh.loop_triangles];lt=BVHTree.FromPolygons(verts,lf,all_triangles=True)
for side in ('L','R'):
 for part in ('Eye','Iris'):
  eo=bpy.data.objects['BF_Foundation_'+part+'_'+side];eo.data.calc_loop_triangles();ep=[eo.matrix_world@v.co for v in eo.data.vertices];ef=[t.vertices[:] for t in eo.data.loop_triangles]
  hits=lt.overlap(BVHTree.FromPolygons(ep,ef,all_triangles=True))
  if hits:
   ids=sorted({mesh.loop_triangles[a].polygon_index//32 for a,b in hits})
   print('LASH_CONTACT_DIAG',part,side,len(hits),json.dumps([{**records[i],'root':roots[i]} for i in ids[:8]]),flush=True)
runpy.run_path(str(Path(__file__).parent/'test_reference_lash_scene.py'))
bone=rig.pose.bones['head'];old=bone.matrix_basis.copy();oldmode=bone.rotation_mode;world= lashes.matrix_world.copy();h0=rig.matrix_world@bone.matrix
bone.rotation_mode='QUATERNION';bone.rotation_quaternion=Quaternion((0,0,1),math.radians(12));bpy.context.view_layer.update();h1=rig.matrix_world@bone.matrix
follow=max(abs(v) for row in (lashes.matrix_world-(h1@h0.inverted())@world) for v in row);assert follow<2e-5
bone.rotation_mode=oldmode;bone.matrix_basis=old;bpy.context.view_layer.update();assert frozen()==protected
OUT.mkdir(exist_ok=False);cam=bpy.data.objects['Reference_appearance_close'];renders=[]
def render(name,fr,kind):
 scene.frame_set(fr);bpy.context.view_layer.update()
 if kind.startswith('head'):
  at=Vector((0,-.035,1.565));cam.location=at+Vector({'head-front':(0,-4,0),'head-side':(-4,0,0),'head-quarter':(-2.828,-2.828,0)}[kind]);cam.rotation_euler=(at-cam.location).to_track_quat('-Z','Y').to_euler();cam.data.ortho_scale=.34;scene.camera=cam;scene.render.resolution_x=720;scene.render.resolution_y=720
 else:scene.camera=bpy.data.objects['Reference_'+kind];scene.render.resolution_x=384;scene.render.resolution_y=896
 scene.render.filepath=str(OUT/(name+'.png'));bpy.ops.render.render(write_still=True);renders.append(name+'.png')
for kind in ('head-front','head-side','head-quarter'):
 lashes.hide_render=True;render('prior-'+kind,1,kind);lashes.hide_render=False;render(kind,1,kind)
for fr in (1,13):
 for kind in ('front','side','back'):render(str((fr-1)*15)+'-'+kind,fr,kind)
scene.frame_set(1);bpy.ops.object.select_all(action='DESELECT')
for o in original+[rig,lashes]:o.select_set(True)
bpy.context.view_layer.objects.active=body
bpy.ops.export_scene.gltf(filepath=str(OUT/'reference-body-portrait.glb'),export_format='GLB',use_selection=True,export_animations=False,export_morph=True,export_normals=True,export_yup=True)
scene.frame_set(13);scene.camera=bpy.data.objects['Reference_front'];scene['visual_acceptance']='NOT_ACCEPTED; portrait and static eyelash study'
bpy.ops.wm.save_as_mainfile(filepath=str(OUT/'BODYFORGE_REFERENCE_PORTRAIT.blend'))
r=dict(status='LASH_SCENE_PASS_ART_PENDING',visualAccepted=False,sourceSha256=SOURCE,scriptSha256=sha(__file__),protectedGeometrySha256=protected,protectedGeometryExact=frozen()==protected,strands=len(records),vertices=len(verts),polygons=len(faces),headFollowMaxError=follow,roots=roots,strandRecords=records,renders=renders,limits=['Static lashes, no blinking or facial animation qualification','No body, iris, eye globe or muscle field deformation in this stage','Likeness remains open'])
r['files']=[dict(file=p.name,bytes=p.stat().st_size,sha256=sha(p)) for p in sorted(OUT.iterdir()) if p.is_file()]
(OUT/'receipt.json').write_text(json.dumps(r,indent=2,allow_nan=False),encoding='utf-8');print('PORTRAIT_LASH_CANDIDATE',str(OUT),flush=True)
