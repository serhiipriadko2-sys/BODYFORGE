"""Bounded adult facial contour study on the qualified relaxed-hand candidate.
No remesh, no identity claim, no changes to muscle progression or textures.
"""
import bpy,numpy as np,json,hashlib
from pathlib import Path
from mathutils import Vector
from mathutils.bvhtree import BVHTree
ROOT=Path.cwd();QA=ROOT/'.bodyforge-qa/reference-canon'
SRC=QA/'reference-hands-run01/BODYFORGE_REFERENCE_HANDS.blend';OUT=QA/'reference-face-run02'
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
SOURCE='7ce3549b413aa90a5c6427d503888f8c91bce9fefc8e4b6b36f62c7aa23cf537'
assert sha(SRC)==SOURCE and not OUT.exists()
bpy.ops.wm.open_mainfile(filepath=str(SRC),load_ui=False,use_scripts=False)
body=bpy.data.objects['BF_Reference_FullBody_DRAFT'];trunks=bpy.data.objects['BF_Reference_ShortTrunks_DRAFT'];rig=bpy.data.objects['BF_Reference_Rig_DRAFT'];brows=bpy.data.objects['BF_Foundation_Brows'];scene=bpy.context.scene

def co(k):
 a=np.empty(len(k.data)*3,np.float32);k.data.foreach_get('co',a);return a.reshape(-1,3)
def coords(o):return np.array([v.co[:] for v in o.data.vertices],np.float32)
def ev(o):
 e=o.evaluated_get(bpy.context.evaluated_depsgraph_get());m=e.to_mesh();a=np.array([v.co[:] for v in m.vertices],np.float32);e.to_mesh_clear();return a
original={k.name:co(k) for k in body.data.shape_keys.key_blocks};base=original['Basis'];oldbrows=coords(brows)
body.data.calc_loop_triangles();tris=np.array([t.vertices[:] for t in body.data.loop_triangles]);brows.data.calc_loop_triangles();btris=np.array([t.vertices[:] for t in brows.data.loop_triangles])
def smooth(t):
 t=np.clip(t,0,1);return t*t*(3-2*t)
def contour(p):
 x,y,z=p.astype(np.float64).T;ax=abs(x);d=np.zeros_like(p,dtype=np.float64)
 front=smooth((-y-.055)/.052);edge=smooth((z-1.433)/.025)*(1-smooth((z-1.616)/.035))*(1-smooth((ax-.071)/.013))
 def blob(cx,cy,cz,rx,ry,rz):
  q=((ax-cx)/rx)**2+((y-cy)/ry)**2+((z-cz)/rz)**2
  return np.maximum(0,1-q)**3
 # Broader jaw/chin and gently defined cheek, no isolated injected-looking peaks.
 jaw=blob(.047,-.089,1.480,.047,.067,.048)
 chin=blob(.013,-.136,1.464,.038,.040,.026)
 cheek=blob(.047,-.109,1.550,.034,.048,.040)
 buccal=blob(.057,-.105,1.514,.031,.040,.032)
 d[:,0]+=np.sign(x)*(.0038*jaw+.0025*chin+.0017*cheek-.0015*buccal)
 d[:,1]+=-.0025*chin-.0017*cheek+.0014*buccal
 # Lower the arch of the brow and support its supraorbital volume.
 brow=blob(.034,-.122,1.594,.046,.048,.030)
 d[:,2]+=(-.0038-.25*(z-1.594))*brow
 d[:,1]-=.0028*brow
 glabella=blob(.006,-.138,1.584,.020,.030,.025)
 d[:,1]-=.0011*glabella
 bridge=blob(.005,-.143,1.558,.016,.028,.030)
 tip=blob(.0,-.158,1.542,.016,.022,.018)
 d[:,1]-=.0015*bridge+.0013*tip
 # Small lid adjustment; actual eyeballs are not resized or moved.
 upper=blob(.033,-.132,1.581,.023,.023,.009)
 lower=blob(.033,-.131,1.566,.023,.023,.008)
 d[:,2]+=-.0010*upper+.00035*lower
 # Preserve the existing ocular shell and lid contacts with a smooth reserve.
 # Brow/cheek refinement fades outside the whole eye aperture; no cap projection.
 ocular=smooth((.029-abs(ax-.0329))/.007)*smooth((z-1.549)/.010)*(1-smooth((z-1.588)/.010))*smooth((-y-.080)/.025)
 d*=front[:,None]*edge[:,None]*(1-ocular[:,None])
 # Keep the entire lip contact band, mouth interior, ears and lower neck exact.
 lip=(ax<.040)&(z>1.488)&(z<1.513)&(y<-.105)
 d[lip]=0;d[(z<=1.433)|(z>=1.651)|(ax>=.084)]=0
 return d.astype(np.float32)
delta=contour(base);newbase=base+delta
delta=newbase-base
# Apply the declared cutoff to the actual data, not just its reporting mask.
delta[np.linalg.norm(delta,axis=1)<=1e-9]=0
changed=np.any(delta!=0,axis=1)
assert 1200<changed.sum()<13000 and np.linalg.norm(delta,axis=1).max()<.008
new={k:(a+delta).astype(np.float32) for k,a in original.items()}
for k in new:
 assert np.array_equal(new[k][~changed],original[k][~changed])
 assert np.max(abs((new[k]-new['Basis'])-(original[k]-base)))<2e-7
newbrows=(oldbrows+contour(oldbrows)).astype(np.float32)

def apply(arrays,bp):
 for k,a in arrays.items():body.data.shape_keys.key_blocks[k].data.foreach_set('co',a.ravel())
 brows.data.vertices.foreach_set('co',bp.ravel());body.data.update();brows.data.update();bpy.context.view_layer.update()
def tree(p,f):return BVHTree.FromPolygons(p.tolist(),f.tolist(),all_triangles=True)
def pairs(p):
 t=tree(p,tris);return {(a,b) for a,b in t.overlap(t) if a<b and not np.any(tris[a,:,None]==tris[b,None,:])}
def area(p,f):return np.cross(p[f[:,1]]-p[f[:,0]],p[f[:,2]]-p[f[:,0]])
eyes={}
for name in ['BF_Foundation_Eye_L','BF_Foundation_Eye_R','BF_Foundation_Iris_L','BF_Foundation_Iris_R']:
 o=bpy.data.objects[name];o.data.calc_loop_triangles();eyes[name]=(coords(o),np.array([t.vertices[:] for t in o.data.loop_triangles]))
audit=[]
for fr in (1,7,13):
 scene.frame_set(fr);apply(original,oldbrows);a=ev(body);oldpairs=pairs(a)
 apply(new,newbrows);b=ev(body);newpairs=pairs(b)
 na=area(a,tris);nb=area(b,tris);n=np.linalg.norm(na,axis=1);valid=n>1e-10;ratio=np.linalg.norm(nb[valid],axis=1)/n[valid]
 ocular={}
 for name,(p,f) in eyes.items():
  t=tree(p,f);before=set(tree(a,tris).overlap(t));after=set(tree(b,tris).overlap(t));ocular[name]=dict(before=len(before),after=len(after),new=len(after-before))
 audit.append(dict(frame=fr,baselineSelfPairs=len(oldpairs),candidateSelfPairs=len(newpairs),newSelfPairs=len(newpairs-oldpairs),removedSelfPairs=len(oldpairs-newpairs),minAreaRatio=float(ratio.min()),collapseEvents=int((ratio<.25).sum()),orientationReversals=int((np.sum(na[valid]*nb[valid],axis=1)<0).sum()),ocular=ocular))
summary={k:sum(r[k] for r in audit) for k in ['newSelfPairs','orientationReversals','collapseEvents']};summary['newOcularPairs']=sum(v['new'] for r in audit for v in r['ocular'].values())
passed=all(v==0 for v in summary.values());print('FACE_GEOMETRY',json.dumps(summary),flush=True)
# Cooler, muted iris colour follows the owner's supplied image; pupil darkness retained.
for side in ('L','R'):
 o=bpy.data.objects['BF_Foundation_Iris_'+side];attr=o.data.color_attributes['Color'];a=np.empty(len(attr.data)*4,np.float32);attr.data.foreach_get('color',a);a=a.reshape(-1,4)
 luminance=a[:,:3]@np.array([.2126,.7152,.0722]);a[:,:3]=np.clip(luminance[:,None]*np.array([.74,.94,1.06])*1.15,0,1);attr.data.foreach_set('color',a.ravel())
 o=bpy.data.objects['BF_Foundation_Eye_'+side];bs=o.data.materials[0].node_tree.nodes.get('Principled BSDF');bs.inputs['Base Color'].default_value=(.46,.42,.38,1)
bs=brows.data.materials[0].node_tree.nodes.get('Principled BSDF');bs.inputs['Base Color'].default_value=(.018,.010,.005,1);bs.inputs['Roughness'].default_value=.76
OUT.mkdir(exist_ok=False);cam=bpy.data.objects['Reference_appearance_close'];renders=[]
def render(name,fr,kind):
 scene.frame_set(fr);bpy.context.view_layer.update()
 if kind.startswith('head'):
  at=Vector((0,-.035,1.565));cam.location=at+Vector({'head-front':(0,-4,0),'head-side':(-4,0,0),'head-quarter':(-2.828,-2.828,0)}[kind]);cam.rotation_euler=(at-cam.location).to_track_quat('-Z','Y').to_euler();cam.data.ortho_scale=.34;scene.camera=cam;scene.render.resolution_x=720;scene.render.resolution_y=720
 else:scene.camera=bpy.data.objects['Reference_'+kind];scene.render.resolution_x=384;scene.render.resolution_y=896
 scene.render.filepath=str(OUT/(name+'.png'));bpy.ops.render.render(write_still=True);renders.append(name+'.png')
for kind in ('head-front','head-side','head-quarter'):
 apply(original,oldbrows);render('prior-'+kind,1,kind);apply(new,newbrows);render(kind,1,kind)
for fr in (1,13):
 for kind in ('front','side','back'):render(str((fr-1)*15)+'-'+kind,fr,kind)
scene.frame_set(1);bpy.ops.object.select_all(action='DESELECT')
for o in [body,rig,trunks]+[o for o in bpy.data.objects if o.type=='MESH' and o.name.startswith('BF_Foundation_')]:o.select_set(True)
bpy.context.view_layer.objects.active=body
bpy.ops.export_scene.gltf(filepath=str(OUT/'reference-body-face.glb'),export_format='GLB',use_selection=True,export_animations=False,export_morph=True,export_normals=True,export_yup=True)
scene.frame_set(13);scene.camera=bpy.data.objects['Reference_front'];scene['visual_acceptance']='NOT_ACCEPTED; bounded facial study; full likeness pending'
bpy.ops.wm.save_as_mainfile(filepath=str(OUT/'BODYFORGE_REFERENCE_FACE.blend'))
r=dict(status='GEOMETRY_PASS_ART_PENDING' if passed else 'GEOMETRY_REJECTED',visualAccepted=False,sourceSha256=SOURCE,scriptSha256=sha(__file__),changedVertices=int(changed.sum()),maxShiftMm=float(np.linalg.norm(delta,axis=1).max()*1000),protectedVertices=int((~changed).sum()),allMuscleDeltasPreserved=True,summary=summary,states=audit,renders=renders,limits=['Bounded facial contour approximation, not identity match','Prior comparison uses the same updated eye materials, isolating contour differences','No new facial animation rig; three fixed progression states'])
r['files']=[dict(file=p.name,bytes=p.stat().st_size,sha256=sha(p)) for p in sorted(OUT.iterdir()) if p.is_file()]
(OUT/'receipt.json').write_text(json.dumps(r,indent=2,allow_nan=False),encoding='utf-8');print('FACE_CANDIDATE',r['status'],str(OUT),flush=True)
