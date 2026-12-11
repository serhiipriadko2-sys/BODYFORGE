"""Static relaxed fingers on the pinned anatomy candidate. Not a finger rig.
Topology-derived labels, smooth inextensible centreline bending, new files only.
"""
import bpy,numpy as np,math,json,hashlib,heapq,sys
from pathlib import Path
from mathutils import Vector
from mathutils.bvhtree import BVHTree
sys.path.insert(0,str(Path(__file__).parent))
from reference_pose_math import bend_segment
ROOT=Path.cwd();QA=ROOT/'.bodyforge-qa/reference-canon'
SRC=QA/'reference-anatomy-run02/BODYFORGE_REFERENCE_ANATOMY.blend';OUT=QA/'reference-hands-run01'
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
SOURCE='a064bc4bc354ea89dd2c294cf0190668143248d45087ef0aae5f4ed62aa7826a'
assert sha(SRC)==SOURCE and not OUT.exists()
bpy.ops.wm.open_mainfile(filepath=str(SRC),load_ui=False,use_scripts=False)
body=bpy.data.objects['BF_Reference_FullBody_DRAFT'];trunks=bpy.data.objects['BF_Reference_ShortTrunks_DRAFT'];rig=bpy.data.objects['BF_Reference_Rig_DRAFT'];scene=bpy.context.scene

def co(k):
 a=np.empty(len(k.data)*3,np.float32);k.data.foreach_get('co',a);return a.reshape(-1,3)
def ev(o):
 e=o.evaluated_get(bpy.context.evaluated_depsgraph_get());m=e.to_mesh();a=np.empty(len(m.vertices)*3,np.float32);m.vertices.foreach_get('co',a);e.to_mesh_clear();return a.reshape(-1,3)
def smooth(t):
 t=np.clip(t,0,1);return t*t*(3-2*t)
original={k.name:co(k) for k in body.data.shape_keys.key_blocks};base=original['Basis'];P=base.astype(np.float64)
edges=np.array([e.vertices[:] for e in body.data.edges]);adj=[[] for _ in P]
for a,b in edges:
 d=float(np.linalg.norm(P[a]-P[b]));adj[a].append((int(b),d));adj[b].append((int(a),d))
body.data.calc_loop_triangles();tris=np.array([t.vertices[:] for t in body.data.loop_triangles]);trunks.data.calc_loop_triangles();ctris=np.array([t.vertices[:] for t in trunks.data.loop_triangles])
def components(mask):
 seen=set();out=[]
 for start in np.flatnonzero(mask):
  if int(start) in seen:continue
  q=[int(start)];seen.add(int(start));cur=[]
  while q:
   i=q.pop();cur.append(i)
   for j,_ in adj[i]:
    if mask[j] and j not in seen:seen.add(j);q.append(j)
  out.append(np.array(cur,dtype=np.int32))
 return sorted(out,key=len,reverse=True)
recipes=[];totaldelta=np.zeros_like(P);all_ids=[];diagnostics=[]
for side,sign in [('L',1),('R',-1)]:
 bone=rig.data.bones['hand_'+side];origin=np.array(bone.head_local,dtype=np.float64);axis=np.array(bone.tail_local)-origin;axis/=np.linalg.norm(axis)
 cross=np.array([0.,-1.,0.]);cross-=axis*np.dot(axis,cross);cross/=np.linalg.norm(cross);normal=np.cross(axis,cross)*sign
 basis=np.column_stack([axis,cross,normal]);u=(P-origin)@basis
 domain=(sign*P[:,0]>.32)&(P[:,2]>.69)&(P[:,2]<.99)&(u[:,0]>.025)
 distal=components(domain&(u[:,0]>.115));assert len(distal)==4 and all(len(a)>180 for a in distal)
 distal=sorted(distal,key=lambda a:float(u[a,1].mean()),reverse=True)
 thumb=components(domain&(u[:,1]>.055)&(u[:,0]<.105))[0];assert 230<len(thumb)<330
 seeds=distal+[thumb]
 labels=np.full(len(P),-1,np.int32);distance=np.full(len(P),np.inf);queue=[]
 for lab,ids in enumerate(seeds):
  for i in ids:labels[i]=lab;distance[i]=0;heapq.heappush(queue,(0.,int(i),lab))
 while queue:
  d,i,lab=heapq.heappop(queue)
  if d>distance[i]+1e-12:continue
  for j,w in adj[i]:
   if domain[j] and d+w<distance[j]:distance[j]=d+w;labels[j]=lab;heapq.heappush(queue,(d+w,j,lab))
 assert np.all(labels[domain]>=0)
 boundary=np.zeros(len(P),bool)
 for a,b in edges:
  if domain[a] and domain[b] and labels[a]!=labels[b]:boundary[a]=boundary[b]=True
 bd=np.full(len(P),np.inf);queue=[]
 for i in np.flatnonzero(boundary):bd[i]=0;heapq.heappush(queue,(0.,int(i)))
 while queue:
  d,i=heapq.heappop(queue)
  if d>bd[i]+1e-12 or d>.012:continue
  for j,w in adj[i]:
   if domain[j] and d+w<bd[j]:bd[j]=d+w;heapq.heappush(queue,(d+w,j))
 for lab,name in enumerate(['index','middle','ring','little','thumb']):
  ids=np.flatnonzero(domain&(labels==lab));seed=u[seeds[lab]]
  mean=seed.mean(0);_,_,v=np.linalg.svd(seed-mean,full_matrices=False);long=v[0]
  if long[0]<0:long=-long
  if lab<4:
   root_s=[.090,.100,.095,.089][lab];joint=mean+long*((root_s-mean[0])/long[0])
   across=np.array([0.,1.,0.]);across-=long*np.dot(long,across);across/=np.linalg.norm(across);palm=np.cross(long,across)
   if palm[2]<0:across=-across;palm=-palm
   curl=[30,37,42,45][lab];splay=[-14,-3,3,18][lab]
  else:
   joint=mean-long*.040;across=np.array([0.,1.,0.]);across-=long*np.dot(long,across);across/=np.linalg.norm(across);palm=np.cross(long,across)
   if palm[2]<0:across=-across;palm=-palm
   curl=12;splay=-9
  frame=np.column_stack([long,across,palm]);q=(u[ids]-joint)@frame
  length=float(np.max((seed-joint)@long));assert .025<length<.11
  transformed=bend_segment(q,length,curl,splay)
  fade=smooth(np.maximum(q[:,0],0)/.012)*smooth(bd[ids]/.008)
  d=(transformed-q)@frame.T@basis.T*fade[:,None]
  totaldelta[ids]+=d;all_ids.extend(ids.tolist())
  recipe=dict(side=side,digit=name,count=len(ids),rootLocal=joint.tolist(),frameLocal=frame.tolist(),lengthM=length,curlDegrees=curl,splayDegrees=splay,maxShiftMm=float(np.linalg.norm(d,axis=1).max()*1000))
  recipes.append(recipe);diagnostics.append((side,name,int(np.count_nonzero(np.linalg.norm(d,axis=1)>1e-6)),recipe['maxShiftMm']))
print('DIGIT_RECIPES',json.dumps(recipes),flush=True)
changed=np.linalg.norm(totaldelta,axis=1)>1e-9;assert 1600<changed.sum()<5500 and np.linalg.norm(totaldelta,axis=1).max()<.035
# Distal fingers have no muscle-growth displacement; preserve every original
# delta, including any proximal forearm contribution, rather than recomputing it.
new={k:(a+totaldelta).astype(np.float32) for k,a in original.items()}
for k in original:
 assert np.array_equal(new[k][~changed],original[k][~changed])
 assert np.max(abs((new[k]-new['Basis'])-(original[k]-base)))<2e-7

def apply(arrays):
 for k,a in arrays.items():body.data.shape_keys.key_blocks[k].data.foreach_set('co',a.ravel())
 body.data.update();bpy.context.view_layer.update()
def overlaps(p,f):
 t=BVHTree.FromPolygons(p.tolist(),f.tolist(),all_triangles=True)
 return {(a,b) for a,b in t.overlap(t) if a<b and not np.any(f[a,:,None]==f[b,None,:])}
def garment(p,c):return set(BVHTree.FromPolygons(p.tolist(),tris.tolist(),all_triangles=True).overlap(BVHTree.FromPolygons(c.tolist(),ctris.tolist(),all_triangles=True)))
def area(p):return np.cross(p[tris[:,1]]-p[tris[:,0]],p[tris[:,2]]-p[tris[:,0]])
audit=[]
for frame_no in (1,7,13):
 scene.frame_set(frame_no);apply(original);a=ev(body);c=ev(trunks);oldpairs=overlaps(a,tris);oldgarment=garment(a,c)
 apply(new);b=ev(body);newpairs=overlaps(b,tris);newgarment=garment(b,c)
 na=area(a);nb=area(b);norm=np.linalg.norm(na,axis=1);valid=norm>1e-10;ratio=np.linalg.norm(nb[valid],axis=1)/norm[valid]
 audit.append(dict(frame=frame_no,baselineSelfPairs=len(oldpairs),candidateSelfPairs=len(newpairs),newSelfPairs=len(newpairs-oldpairs),removedSelfPairs=len(oldpairs-newpairs),newGarmentPairs=len(newgarment-oldgarment),orientationReversals=int((np.sum(na[valid]*nb[valid],axis=1)<0).sum()),collapseEvents=int((ratio<.25).sum()),minAreaRatio=float(ratio.min())))
summary={k:sum(r[k] for r in audit) for k in ['newSelfPairs','newGarmentPairs','orientationReversals','collapseEvents']};summary['states']=len(audit)
passed=all(summary[k]==0 for k in ['newSelfPairs','newGarmentPairs','orientationReversals','collapseEvents'])
print('HAND_GEOMETRY',json.dumps(summary),flush=True)
OUT.mkdir(exist_ok=False);cam=bpy.data.objects['Reference_appearance_close'];renders=[]
def render(name,fr,kind):
 scene.frame_set(fr);bpy.context.view_layer.update()
 if kind.startswith('hand'):
  ids=np.flatnonzero(changed&(P[:,0]>0));q=ev(body)[ids];center=Vector(q.mean(0));cam.location=center+Vector({'hand-front':(0,-4,0),'hand-side':(4,0,0),'hand-back':(0,4,0)}[kind]);cam.rotation_euler=(center-cam.location).to_track_quat('-Z','Y').to_euler();cam.data.ortho_scale=.265;scene.camera=cam;scene.render.resolution_x=720;scene.render.resolution_y=720
 else:scene.camera=bpy.data.objects['Reference_'+kind];scene.render.resolution_x=384;scene.render.resolution_y=896
 scene.render.filepath=str(OUT/(name+'.png'));bpy.ops.render.render(write_still=True);renders.append(name+'.png')
for kind in ('hand-front','hand-side','hand-back'):
 apply(original);render('prior-'+kind,1,kind);apply(new);render(kind,1,kind)
for fr in (1,13):
 for kind in ('front','side','back'):render(str((fr-1)*15)+'-'+kind,fr,kind)
scene.frame_set(1);bpy.ops.object.select_all(action='DESELECT')
for o in [body,rig,trunks]+[o for o in bpy.data.objects if o.type=='MESH' and o.name.startswith('BF_Foundation_')]:o.select_set(True)
bpy.context.view_layer.objects.active=body
bpy.ops.export_scene.gltf(filepath=str(OUT/'reference-body-hands.glb'),export_format='GLB',use_selection=True,export_animations=False,export_morph=True,export_normals=True,export_yup=True)
scene.frame_set(13);scene.camera=bpy.data.objects['Reference_front'];scene['visual_acceptance']='NOT_ACCEPTED; static hands candidate; full likeness pending'
bpy.ops.wm.save_as_mainfile(filepath=str(OUT/'BODYFORGE_REFERENCE_HANDS.blend'))
r=dict(status='GEOMETRY_PASS_ART_PENDING' if passed else 'GEOMETRY_REJECTED',visualAccepted=False,sourceSha256=SOURCE,scriptSha256=sha(__file__),mathSha256=sha(Path(__file__).with_name('reference_pose_math.py')),changedVertices=int(changed.sum()),maxShiftMm=float(np.linalg.norm(totaldelta,axis=1).max()*1000),protectedVertices=int((~changed).sum()),allMuscleDeltasPreserved=True,recipes=recipes,summary=summary,states=audit,renders=renders,limits=['Static finger pose, not articulated skeleton','Anatomical parameters are artist-selected','Three fixed progression states; no full animation proof'])
r['files']=[dict(file=p.name,bytes=p.stat().st_size,sha256=sha(p)) for p in sorted(OUT.iterdir()) if p.is_file()]
(OUT/'receipt.json').write_text(json.dumps(r,indent=2,allow_nan=False),encoding='utf-8');print('HANDS_CANDIDATE',r['status'],str(OUT),flush=True)
