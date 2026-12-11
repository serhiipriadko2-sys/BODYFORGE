"""Read-only parameter study of lid deformation with frozen contact vertices."""
import bpy,numpy as np,hashlib,json,sys
from pathlib import Path
from mathutils import Vector
from mathutils.bvhtree import BVHTree
sys.dont_write_bytecode=True;sys.path.insert(0,str(Path(__file__).parent))
from reference_gaze_fields import gaze_delta
QA=Path.cwd()/'.bodyforge-qa/reference-canon';SRC=QA/'reference-eye-surface-run01/BODYFORGE_REFERENCE_EYE_SURFACE.blend'
assert hashlib.sha256(SRC.read_bytes()).hexdigest()=='7dc94ed740c414b9ab3752d6ccdf15520b515a1f33f589d575486f8577ddd699'
bpy.ops.wm.open_mainfile(filepath=str(SRC),load_ui=False,use_scripts=False);scene=bpy.context.scene;scene.frame_set(1);bpy.context.view_layer.update()
body=bpy.data.objects['BF_Reference_FullBody_DRAFT'];body.data.calc_loop_triangles()
F=np.array([t.vertices[:] for t in body.data.loop_triangles]);P=np.array([v.co[:] for v in body.data.shape_keys.key_blocks['Basis'].data],np.float64)
def tree(p,f):return BVHTree.FromPolygons(p.tolist(),f.tolist(),all_triangles=True)
def selfpairs(p):
 t=tree(p,F);return {(a,b) for a,b in t.overlap(t) if a<b and not np.any(F[a,:,None]==F[b,None,:])}
oldself=selfpairs(P);T=tree(P,F);eyes=[];centers=[]
for side in ('L','R'):
 o=bpy.data.objects['BF_Foundation_Eye_'+side];p=np.array([o.matrix_world@v.co for v in o.data.vertices]);o.data.calc_loop_triangles();f=np.array([t.vertices[:] for t in o.data.loop_triangles]);et=tree(p,f)
 A=np.column_stack((2*p,np.ones(len(p))));center=np.linalg.lstsq(A,np.sum(p*p,axis=1),rcond=None)[0][:3]
 centers.append(center);eyes.append((side,center,et,set(T.overlap(et))))
centers=np.array(centers)
oldids={i for _,_,_,pairs in eyes for a,b in pairs for i in F[a]}
selfids={i for a,b in oldself for i in np.concatenate((F[a],F[b]))}
frozen=np.array(sorted(oldids|selfids));print('FROZEN',len(frozen),'CONTACTS',len(oldids),'SELF',len(selfids),flush=True)
dist=np.full(len(P),np.inf)
# Only eye region needed, brute-force blocks bounded memory.
ids=np.where((P[:,2]>1.52)&(P[:,2]<1.63)&(abs(P[:,0])<.08))[0]
for k in range(0,len(ids),256):
 j=ids[k:k+256];dist[j]=np.sqrt(np.min(np.sum((P[j,None,:]-P[frozen][None,:,:])**2,axis=2),axis=1))
def aperture(p):
 t=tree(p,F);out={}
 for side,c,et,_ in eyes:
  g=[]
  for x in np.linspace(c[0]-.018,c[0]+.018,121):
   vs=[]
   for z in np.linspace(c[2]-.014,c[2]+.014,113):
    start=Vector((x,-.3,z));a=t.ray_cast(start,Vector((0,1,0)),.3);b=et.ray_cast(start,Vector((0,1,0)),.3)
    if b[0] is not None and (a[0] is None or b[3]<a[3]-1e-5):vs.append(z)
   if vs:g.append((x,min(vs),max(vs)))
  g=np.array(g);out[side]=[float((g[-1,0]-g[0,0])*1000),float(np.max(g[:,2]-g[:,1])*1000),float(np.sum(g[:,2]-g[:,1])*1000)]
 return out
baseline=aperture(P);print('BASE',json.dumps(baseline),flush=True)


import math,random
OUT=QA/'reference-eye-lids-run02';assert not OUT.exists()
source_hash=hashlib.sha256(SRC.read_bytes()).hexdigest()
original={k.name:np.array([v.co[:] for v in k.data],np.float32) for k in body.data.shape_keys.key_blocks}
trunks=bpy.data.objects['BF_Reference_ShortTrunks_DRAFT'];rig=bpy.data.objects['BF_Reference_Rig_DRAFT'];oldlash=bpy.data.objects['BF_Foundation_Lashes_reference']
def ev(o):
 e=o.evaluated_get(bpy.context.evaluated_depsgraph_get());m=e.to_mesh();a=np.array([v.co[:] for v in m.vertices],np.float32);e.to_mesh_clear();return a
def area(p,f):return np.cross(p[f[:,1]]-p[f[:,0]],p[f[:,2]]-p[f[:,0]])
trunks.data.calc_loop_triangles();CF=np.array([t.vertices[:] for t in trunks.data.loop_triangles])
prior={}
for fr in (1,7,13):
 scene.frame_set(fr);bpy.context.view_layer.update();p=ev(body);c=ev(trunks);t=tree(p,F)
 prior[fr]=(p,selfpairs(p),set(t.overlap(tree(c,CF))),{side:set(t.overlap(et)) for side,_,et,_ in eyes})
scene.frame_set(1);bpy.context.view_layer.update()
t=np.clip(dist/.002,0,1);mask=t*t*(3-2*t)
delta=(gaze_delta(P,centers,.10,.04)*mask[:,None]).astype(np.float32);delta[frozen]=0
changed=np.any(delta!=0,axis=1);assert changed.sum()>1000
new={k:(p+delta).astype(np.float32) for k,p in original.items()}
for k in new:
 assert np.array_equal(new[k][~changed],original[k][~changed])
 assert np.max(abs((new[k]-new['Basis'])-(original[k]-original['Basis'])))<2e-7
 body.data.shape_keys.key_blocks[k].data.foreach_set('co',new[k].ravel())
body.data.update();bpy.context.view_layer.update()
P=new['Basis'];T=tree(P,F)
after=aperture(P)
assert all(after[s][1]<baseline[s][1] for s in baseline)
bpy.data.objects.remove(oldlash,do_unlink=True)

verts=[];faces=[];roots=[];records=[];rng=random.Random(311121)
for side,sign in [('L',1),('R',-1)]:
 eye=bpy.data.objects['BF_Foundation_Eye_'+side];ep=np.array([eye.matrix_world@v.co for v in eye.data.vertices]);eye.data.calc_loop_triangles();ef=[t.vertices[:] for t in eye.data.loop_triangles];et=BVHTree.FromPolygons(ep.tolist(),ef,all_triangles=True)
 A=np.column_stack((2*ep,np.ones(len(ep))));s=np.linalg.lstsq(A,np.sum(ep*ep,axis=1),rcond=None)[0];c=s[:3]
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


# All checks run before saving the candidate.
def check_lashes():
 lt=tree(np.array([lashes.matrix_world@v.co for v in lashes.data.vertices]),np.array([t.vertices[:] for t in mesh.loop_triangles]))
 assert not lt.overlap(T)
 assert all(not lt.overlap(et) for _,_,et,_ in eyes)
 dd=[T.find_nearest(Vector(v))[3] for v in roots];assert max(dd)<.00025 and min(dd)>.000015
 return lt,max(dd)
mesh.calc_loop_triangles()
lt,rootmax=check_lashes()
audit=[]
for fr in (1,7,13):
 scene.frame_set(fr);bpy.context.view_layer.update();p=ev(body);c=ev(trunks);t=tree(p,F);a,sp,gp,ep=prior[fr]
 na=area(a,F);nb=area(p,F);va=np.linalg.norm(na,axis=1);valid=va>1e-10;ratio=np.linalg.norm(nb[valid],axis=1)/va[valid]
 row=dict(frame=fr,newSelfPairs=len(selfpairs(p)-sp),newGarmentPairs=len(set(t.overlap(tree(c,CF)))-gp),newEyePairs=sum(len(set(t.overlap(et))-ep[side]) for side,_,et,_ in eyes),lashSkinPairs=len(lt.overlap(t)),lashEyePairs=sum(len(lt.overlap(et)) for _,_,et,_ in eyes),collapseEvents=int((ratio<.25).sum()),orientationReversals=int((np.sum(na[valid]*nb[valid],axis=1)<0).sum()),minAreaRatio=float(ratio.min()))
 audit.append(row);print('LID_CHECK',json.dumps(row),flush=True)
 assert not any(row[k] for k in ('newSelfPairs','newGarmentPairs','newEyePairs','lashSkinPairs','lashEyePairs','collapseEvents','orientationReversals')),row
OUT.mkdir(exist_ok=False);cam=bpy.data.objects['Reference_appearance_close'];renders=[]
def render(name,fr,kind):
 scene.frame_set(fr);bpy.context.view_layer.update()
 if kind.startswith('head'):
  at=Vector((0,-.035,1.565));cam.location=at+Vector({'head-front':(0,-4,0),'head-side':(-4,0,0),'head-quarter':(-2.828,-2.828,0)}[kind]);cam.rotation_euler=(at-cam.location).to_track_quat('-Z','Y').to_euler();cam.data.ortho_scale=.34;scene.camera=cam;scene.render.resolution_x=720;scene.render.resolution_y=720
 else:scene.camera=bpy.data.objects['Reference_'+kind];scene.render.resolution_x=384;scene.render.resolution_y=896
 scene.render.filepath=str(OUT/(name+'.png'));bpy.ops.render.render(write_still=True);renders.append(name+'.png')
for kind in ('head-front','head-side','head-quarter'):render(kind,1,kind)
for fr in (1,13):
 for kind in ('front','side','back'):render(str((fr-1)*15)+'-'+kind,fr,kind)
scene.frame_set(1);bpy.ops.object.select_all(action='DESELECT')
for o in [body,rig,trunks]+[o for o in bpy.data.objects if o.type=='MESH' and o.name.startswith('BF_Foundation_')]:o.select_set(True)
bpy.context.view_layer.objects.active=body
bpy.ops.export_scene.gltf(filepath=str(OUT/'reference-body-eye-lids.glb'),export_format='GLB',use_selection=True,export_animations=False,export_morph=True,export_normals=True,export_yup=True)
scene.frame_set(13);scene.camera=bpy.data.objects['Reference_front'];scene['visual_acceptance']='NOT_ACCEPTED; resting gaze with continuous eyes'
bpy.ops.wm.save_as_mainfile(filepath=str(OUT/'BODYFORGE_REFERENCE_EYE_LIDS.blend'))
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
r=dict(status='GEOMETRY_PASS_ART_PENDING',visualAccepted=False,sourceSha256=source_hash,scriptSha256=sha(__file__),fieldModuleSha256=sha(Path(__file__).parent/'reference_gaze_fields.py'),changedVertices=int(changed.sum()),protectedVertices=int((~changed).sum()),frozenContactVertices=len(frozen),maxShiftMm=float(np.linalg.norm(delta,axis=1).max()*1000),aperture=dict(before=baseline,after=after,columns=['widthMm','maxHeightMm','sumHeightMm']),lashCount=len(roots),lashRootMaxDistanceM=rootmax,states=audit,renders=renders,limits=['Static resting gaze; no blink rig','Existing contacts preserved; no full animation proof','Continuous textured globe approximation; no refraction','Visual likeness and mobile performance pending'])
r['files']=[dict(file=p.name,bytes=p.stat().st_size,sha256=sha(p)) for p in sorted(OUT.iterdir()) if p.is_file()]
(OUT/'receipt.json').write_text(json.dumps(r,indent=2,allow_nan=False),encoding='utf-8')
print('EYE_LIDS_CREATED',json.dumps(r),flush=True)
