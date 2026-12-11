"""Author a minimal local hem-pattern candidate only after held-out geometry checks.
No game activation. Protect retained coordinates, UVs, weights, keys and drivers.
"""
import bpy,numpy as np,hashlib,json,math,struct
from pathlib import Path
from collections import defaultdict
from mathutils import Quaternion,Vector
from mathutils.bvhtree import BVHTree
root=Path.cwd()/'.bodyforge-qa/reference-canon'
src=root/'reference-foot-repair-run01/BODYFORGE_REFERENCE_FOOT_REPAIR.blend'
pin='3c9e0b0ef0db3c140d17d49edddd0c3d5316d7a1b059c987299d4e5eb4cc22fc'
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
assert sha(src)==pin
out=root/'reference-garment-hem-run01';assert not out.exists()
cut=json.loads((root/'garment-seam-cut-v3-20261211/results.json').read_text(encoding='utf-8'))
hold=json.loads((root/'garment-seam-cut-v3-holdout-20261211/results.json').read_text(encoding='utf-8'))
assert cut['sourceSha256']==hold['sourceSha256']==pin and hold['failures']==0
removed=set(cut['best']['removedPolygons']);assert sorted(removed)==hold['removedPolygons'] and cut['best']['areaFraction']<.01
BODY='BF_Reference_FullBody_DRAFT';CLOTH='BF_Reference_ShortTrunks_DRAFT';RIG='BF_Reference_Rig_DRAFT';CTRL='BF_REFERENCE_LEVELS_0_TO_12'
zones='shoulders biceps triceps forearms chest abs obliques quads hamstrings glutes calves traps lats midback lowerback'.split()
def load(p):
 bpy.ops.wm.open_mainfile(filepath=str(p),load_ui=False,use_scripts=False)
 return bpy.context.scene,bpy.data.objects[BODY],bpy.data.objects[CLOTH],bpy.data.objects[RIG],bpy.data.objects[CTRL]
scene,b,c,rig,ctrl=load(src)
def arrays(o):
 return {k.name:np.array([v.co[:] for v in k.data],np.float32) for k in o.data.shape_keys.key_blocks}
def eq(a,b):return a.keys()==b.keys() and all(np.array_equal(a[k],b[k]) for k in a)
def weights(o):
 return [{o.vertex_groups[g.group].name:float(g.weight) for g in v.groups} for v in o.data.vertices]
def uv(o):
 return {l.name:[[tuple(l.data[i].uv) for i in p.loop_indices] for p in o.data.polygons] for l in o.data.uv_layers}
def polys(o):return [tuple(p.vertices) for p in o.data.polygons]
def rigmeta():return {x.name:(tuple(tuple(v) for v in x.matrix_local),x.parent.name if x.parent else None) for x in rig.data.bones}
def tex():return {im.name:hashlib.sha256(bytes(im.packed_file.data)).hexdigest() for im in bpy.data.images if im.packed_file}
def drivers(o):
 data=o.data.shape_keys.animation_data
 return sorted((f.data_path,f.array_index,f.driver.type,f.driver.expression,tuple((v.name,v.type,tuple((t.id.name if t.id else None,t.data_path) for t in v.targets)) for v in f.driver.variables)) for f in data.drivers) if data else []
def keymeta(o):return [(k.name,k.relative_key.name,k.slider_min,k.slider_max,k.interpolation,k.vertex_group) for k in o.data.shape_keys.key_blocks]
def acc():return {o.name:np.array([v.co[:] for v in o.data.vertices],np.float32) for o in bpy.data.objects if o.type=='MESH' and o.name.startswith('BF_Foundation_')}
def ev(o):
 e=o.evaluated_get(bpy.context.evaluated_depsgraph_get());m=e.to_mesh();a=np.array([v.co[:] for v in m.vertices],np.float32);e.to_mesh_clear();assert np.isfinite(a).all();return a
def tri(o):
 o.data.calc_loop_triangles();return np.array([t.vertices[:] for t in o.data.loop_triangles]),np.array([t.polygon_index for t in o.data.loop_triangles])
def tree(p,f):return BVHTree.FromPolygons(p.tolist(),f.tolist(),all_triangles=True)
def pairs(p,f):
 t=tree(p,f);return {(a,b) for a,b in t.overlap(t) if a<b and not np.any(f[a,:,None]==f[b,None,:])}
def state(row):
 l,r,f,g=row['pose']
 for side,sign,ang,flex in [('L',1,l,f),('R',-1,r,g)]:
  bone=rig.pose.bones['thigh_'+side];bone.rotation_mode='QUATERNION';rot=bone.bone.matrix_local.to_quaternion().inverted()
  bone.rotation_quaternion=Quaternion(rot@Vector((0,1,0)),math.radians(sign*ang))@Quaternion(rot@Vector((1,0,0)),math.radians(flex))
 for z,v in zip(zones,row['levels']):ctrl[z]=float(v)
 ctrl.update_tag();bpy.context.view_layer.update()
old=arrays(c);oldb=arrays(b);oldpol=polys(c);oldw=weights(c);olduv=uv(c);oldd=drivers(c);oldk=keymeta(c);oldm=[(p.material_index,p.use_smooth) for p in c.data.polygons];mats=[m.name for m in c.data.materials]
protected=(polys(b),weights(b),uv(b),drivers(b),keymeta(b),rigmeta(),tex(),acc())
F,PI=tri(c);BF,_=tri(b);keep=np.flatnonzero(~np.isin(PI,list(removed)));keptF=F[keep]
# Record original evaluated arrays and body coordinate digests.
ctrl.animation_data_clear();baseline=[]
for row in hold['rows']:
 state(row);baseline.append((ev(c),hashlib.sha256(ev(b).tobytes()).hexdigest()))
print('BASELINE_CAPTURED',len(baseline),flush=True)
# Reload exact original scene and edit only garment topology.
scene,b,c,rig,ctrl=load(src)
c.active_shape_key_index=0
for domain,name,count in [('POINT','bf_audit_old_vertex',len(c.data.vertices)),('FACE','bf_audit_old_face',len(c.data.polygons))]:
 assert name not in c.data.attributes
 a=c.data.attributes.new(name=name,type='INT',domain=domain);a.data.foreach_set('value',np.arange(count,dtype=np.int32))
bpy.ops.object.select_all(action='DESELECT');c.select_set(True);bpy.context.view_layer.objects.active=c
for v in c.data.vertices:v.select=False
for e in c.data.edges:e.select=False
for p in c.data.polygons:p.select=p.index in removed
bpy.context.scene.tool_settings.mesh_select_mode=(False,False,True)
bpy.ops.object.mode_set(mode='EDIT');bpy.ops.mesh.delete(type='FACE');bpy.ops.object.mode_set(mode='OBJECT')
def oldids(name,n):
 a=np.empty(n,np.int32);c.data.attributes[name].data.foreach_get('value',a);return a
vi=oldids('bf_audit_old_vertex',len(c.data.vertices));pi=oldids('bf_audit_old_face',len(c.data.polygons))
assert len(set(vi))==len(vi) and len(set(pi))==len(pi)
assert set(pi)==set(range(len(oldpol)))-removed
assert set(vi)==set(range(len(oldw)))-set(cut['best']['topology']['removedVertices'])
for name in ('bf_audit_old_vertex','bf_audit_old_face'):c.data.attributes.remove(c.data.attributes[name])
def cyclic(a,b):return len(a)==len(b) and any(tuple(a)==tuple(b[i:]+b[:i]) for i in range(len(b)))
def canonical(f):
 f=tuple(map(int,f));return min(f[i:]+f[:i] for i in range(len(f)))
def verify_meta():
 assert eq(arrays(b),oldb)
 assert (polys(b),weights(b),uv(b),drivers(b),keymeta(b),rigmeta(),tex())==protected[:7] and eq(acc(),protected[7])
 assert eq(arrays(c),{k:v[vi] for k,v in old.items()})
 assert weights(c)==[oldw[i] for i in vi] and drivers(c)==oldd and keymeta(c)==oldk
 assert [m.name for m in c.data.materials]==mats
 curruv=uv(c)
 assert curruv.keys()==olduv.keys()
 for new,prev in enumerate(pi):
  mapped=tuple(map(int,vi[list(c.data.polygons[new].vertices)]));orig=oldpol[prev]
  assert cyclic(mapped,orig)
  assert (c.data.polygons[new].material_index,c.data.polygons[new].use_smooth)==oldm[prev]
  for name in curruv:
   assert curruv[name][new]==[olduv[name][prev][orig.index(v)] for v in mapped]
 nf,npidx=tri(c)
 assert {canonical(vi[f]) for f in nf}=={canonical(f) for f in keptF}
 assert len(nf)==len(keptF)
 return nf
NF=verify_meta()
# Boundary topology readback from actual edited garment.
count=defaultdict(int);adj=defaultdict(set)
for p in polys(c):
 for a,b1 in zip(p,p[1:]+p[:1]):count[tuple(sorted((a,b1)))]+=1
for (a,b1),k in count.items():
 if k==1:adj[a].add(b1);adj[b1].add(a)
assert max(count.values())<=2 and all(len(v)==2 for v in adj.values())
pending=set(adj);loops=[]
while pending:
 a=pending.pop();stack=[a];comp={a}
 while stack:
  for j in adj[stack.pop()]:
   if j not in comp:comp.add(j);pending.discard(j);stack.append(j)
 loops.append(len(comp))
assert sorted(loops)==cut['best']['topology']['boundarySizes']
assert len(c.data.vertices)-len(count)+len(c.data.polygons)==-1
# Test actual garment, not only the retained-triangle proxy.
def verify_grid(indices):
 result=[]
 for i in indices:
  row=hold['rows'][i];state(row);p=ev(c);bp=ev(b);op,bhash=baseline[i]
  err=float(np.abs(p-op[vi]).max())
  assert err<1e-7 and hashlib.sha256(bp.tobytes()).hexdigest()==bhash,(i,err)
  sp=pairs(p,NF);gp=set(tree(p,NF).overlap(tree(bp,BF)))
  assert not sp and not gp,(i,len(sp),len(gp))
  result.append(dict(index=i,maxCoordinateErrorM=err,selfPairs=0,bodyPairs=0))
 return result
ctrl.animation_data_clear();results=verify_grid(range(len(baseline)));print('ACTUAL_CUT_GRID_PASS',len(results),flush=True)
# Restore original growth controller and pose by applying the same edit to a
# fresh source, without carrying experimental animation changes into the file.
scene,b,c,rig,ctrl=load(src);c.active_shape_key_index=0
bpy.ops.object.select_all(action='DESELECT');c.select_set(True);bpy.context.view_layer.objects.active=c
for v in c.data.vertices:v.select=False
for e in c.data.edges:e.select=False
for p in c.data.polygons:p.select=p.index in removed
scene.tool_settings.mesh_select_mode=(False,False,True)
bpy.ops.object.mode_set(mode='EDIT');bpy.ops.mesh.delete(type='FACE');bpy.ops.object.mode_set(mode='OBJECT');NF=verify_meta()
out.mkdir(exist_ok=False);blend=out/'BODYFORGE_REFERENCE_GARMENT_HEM.blend';scene.frame_set(13);scene['visual_acceptance']='NOT_ACCEPTED; inner hem pattern candidate only'
bpy.ops.wm.save_as_mainfile(filepath=str(blend))
scene,b,c,rig,ctrl=load(blend);NF=verify_meta()
# Original driver frame mapping is checked again after reopening.
for fr in range(1,14):
 scene.frame_set(fr);bpy.context.view_layer.update()
 p=ev(c);bp=ev(b)
 assert not pairs(p,NF) and not tree(p,NF).overlap(tree(bp,BF))
 assert all(abs(c.data.shape_keys.key_blocks[z.upper()+'_VOLUME'].value-(fr-1)/12)<1e-6 for z in zones)
scene.frame_set(1);bpy.ops.object.select_all(action='DESELECT')
for o in [b,c,rig]+[o for o in bpy.data.objects if o.type=='MESH' and o.name.startswith('BF_Foundation_')]:o.select_set(True)
bpy.context.view_layer.objects.active=b
glb=out/'reference-body-garment-hem.glb';bpy.ops.export_scene.gltf(filepath=str(glb),export_format='GLB',use_selection=True,export_animations=False,export_morph=True,export_normals=True,export_yup=True)
bb=glb.read_bytes();assert struct.unpack_from('<3I',bb)==(0x46546c67,2,len(bb))
doc=json.loads(bb[20:20+struct.unpack_from('<I',bb,12)[0]]);mm=[m for m in doc['meshes'] if m.get('extras',{}).get('targetNames')]
assert len(mm)==2 and len(doc['skins'])==1 and all(len(m['extras']['targetNames'])==30 for m in mm)
assert sha(src)==pin
receipt=dict(status='HEM_CANDIDATE_ACTUAL_GRID_PASS_GLB_STRUCTURE_ONLY',visualAccepted=False,sourceSha256=pin,scriptSha256=sha(__file__),removedPolygons=sorted(removed),removedAreaFraction=cut['best']['areaFraction'],verticesBefore=len(oldw),verticesAfter=len(vi),polygonsBefore=len(oldpol),polygonsAfter=len(pi),trianglesBefore=len(F),trianglesAfter=len(NF),boundarySizes=sorted(loops),euler=-1,retainedCoordinatesWeightsUVMorphKeysExact=True,bodyRigTexturesAccessoriesExact=True,actualGridCount=len(results),actualGrid=results,reopenedGrowthFrames=13,vertexOldIds=vi.tolist(),polygonOldIds=pi.tolist(),files=[dict(name=p.name,bytes=p.stat().st_size,sha256=sha(p)) for p in (blend,glb)],limits=['Local pattern change reduces coverage only near inner hems; visual and owner acceptance pending','Discrete samples do not prove continuous collision-free motion','GLB reimport/browser not yet validated','No game activation'])
(out/'receipt.json').write_text(json.dumps(receipt,indent=2,allow_nan=False),encoding='utf-8')
print('HEM_AUTHOR_PASS',json.dumps({k:v for k,v in receipt.items() if k not in ('actualGrid','vertexOldIds','polygonOldIds')}),flush=True)
