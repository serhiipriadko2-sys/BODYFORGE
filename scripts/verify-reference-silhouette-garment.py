import bpy, numpy as np, json, hashlib, math
from mathutils import Vector, Quaternion
from mathutils.bvhtree import BVHTree
from mathutils.kdtree import KDTree
from pathlib import Path
from collections import defaultdict
root=Path.cwd()/'.bodyforge-qa/reference-canon'
sha=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
def load(p):
    bpy.ops.wm.open_mainfile(filepath=str(p),load_ui=False,use_scripts=False)
    return [bpy.data.objects['BF_Reference_'+n+'_DRAFT'] for n in ('FullBody','ShortTrunks','Rig')]
def tri(o):
    o.data.calc_loop_triangles()
    return np.array([t.vertices[:] for t in o.data.loop_triangles])
def tree(p,f):return BVHTree.FromPolygons(p.tolist(),f.tolist(),all_triangles=True)
def pairs(p,f):
    t=tree(p,f)
    return {(a,b) for a,b in t.overlap(t) if a<b and not np.any(f[a,:,None]==f[b,None,:])}
def normals(p,f):
    return np.cross(p[f[:,1]]-p[f[:,0]],p[f[:,2]]-p[f[:,0]])
def coords(k):
    p=np.empty(len(k.data)*3,np.float32);k.data.foreach_get('co',p);return p.reshape(-1,3)
def ev(o):
    e=o.evaluated_get(bpy.context.evaluated_depsgraph_get());m=e.to_mesh();a=np.empty(3*len(m.vertices),np.float32)
    m.vertices.foreach_get('co',a);e.to_mesh_clear();M=np.array(e.matrix_world)
    return a.reshape(-1,3)@M[:3,:3].T+M[:3,3]
def accessories():
    hd=F[P[F,2].min(1)>1.45]
    t=tree(ev(o),hd)
    return {m.name:set(t.overlap(tree(ev(m),tri(m)))) for m in bpy.data.objects if m.type=='MESH' and m.parent_bone=='head'}

def weights(o):
    w=np.zeros((len(o.data.vertices),len(o.vertex_groups)),np.float32)
    for v in o.data.vertices:
        for g in v.groups:w[v.index,g.group]=g.weight
    return w
def pose(p,fr):
    bpy.context.scene.frame_set(fr);head=rig.pose.bones['head']
    head.rotation_mode='QUATERNION';rot=head.bone.matrix_local.to_quaternion().inverted()
    head.rotation_quaternion=Quaternion(rot@Vector((0,0,1)),math.radians(p[0]))@Quaternion(rot@Vector((1,0,0)),math.radians(p[1]))@Quaternion(rot@Vector((0,1,0)),math.radians(p[2]))
    bpy.context.view_layer.update()
def quality(p,f):
    e=p[f]-p[np.roll(f,1,axis=1)]
    a=np.linalg.norm(normals(p,f),axis=1)
    return a/2,2*np.sqrt(3)*a/np.sum(e*e,axis=(1,2))
def digest(x):return hashlib.sha256(x).hexdigest()
def invariant(m):
    return (digest(tri(m).tobytes()),[digest(np.asarray([v.uv[:] for v in l.data],np.float32).tobytes()) for l in m.data.uv_layers],
    [x.name for x in m.data.materials],[(k.name,digest((coords(k)-coords(k.relative_key)).tobytes())) for k in m.data.shape_keys.key_blocks],
    sorted((d.data_path,d.driver.expression) for d in m.data.shape_keys.animation_data.drivers))
def meta():
    return (invariant(o),invariant(c),weights(c).tobytes(),coords(c.data.shape_keys.key_blocks[0]).tobytes(),
    [(b.name,b.parent.name if b.parent else None,np.array(b.matrix_local).tobytes()) for b in rig.data.bones],
    {i.name:digest(bytes(i.packed_file.data)) for i in bpy.data.images if i.packed_file},
    {m.name:(m.parent_bone,np.array([v.co[:] for v in m.data.vertices]).tobytes()) for m in bpy.data.objects if m.type=='MESH' and m.parent_bone})
import struct
import sys
final=Path(sys.argv[sys.argv.index('--')+1]).resolve()
assert final.parent==root.resolve() and final.name.startswith(('reference-silhouette-', 'reference-proportions-', 'reference-portrait14-', 'reference-contour15-', 'reference-shoulder16-', 'reference-surface17-', 'reference-portrait18-', 'reference-portrait19-', 'reference-torso20-', 'reference-balance21-'))
original=final/next(name for prefix,name in [
    ('reference-balance21-', 'BODYFORGE_REFERENCE_BALANCE21.blend'),
    ('reference-torso20-', 'BODYFORGE_REFERENCE_TORSO20.blend'),
    ('reference-portrait19-', 'BODYFORGE_REFERENCE_PORTRAIT19.blend'),
    ('reference-portrait18-', 'BODYFORGE_REFERENCE_PORTRAIT18.blend'),
    ('reference-surface17-', 'BODYFORGE_REFERENCE_SURFACE17.blend'),
    ('reference-shoulder16-', 'BODYFORGE_REFERENCE_SHOULDER16.blend'),
    ('reference-contour15-', 'BODYFORGE_REFERENCE_CONTOUR15.blend'),
    ('reference-portrait14-', 'BODYFORGE_REFERENCE_PORTRAIT14.blend'),
    ('reference-proportions-', 'BODYFORGE_REFERENCE_PROPORTIONS.blend'),
    ('reference-silhouette-', 'BODYFORGE_REFERENCE_SILHOUETTE.blend')
] if final.name.startswith(prefix))
o,c,rig=load(original)
CF=tri(c);F=tri(o)
zones='shoulders biceps triceps forearms chest abs obliques quads hamstrings glutes calves traps lats midback lowerback'.split()
def state(row):
    l,r,f,g=row['pose']
    for side,sign,ang,flex in [('L',1,l,f),('R',-1,r,g)]:
        bone=rig.pose.bones['thigh_'+side];bone.rotation_mode='QUATERNION';rot=bone.bone.matrix_local.to_quaternion().inverted()
        bone.rotation_quaternion=Quaternion(rot@Vector((0,1,0)),math.radians(sign*ang))@Quaternion(rot@Vector((1,0,0)),math.radians(flex))
    for z,v in zip(zones,row['levels']):ctrl[z]=float(v)
    ctrl.update_tag();bpy.context.view_layer.update()
hold=json.loads((root/'garment-seam-cut-v3-holdout-20261211/results.json').read_text())
r=json.loads((root/'garment-hem-reserve-local-20261211/results.json').read_text())
cases=[dict(pose=x['pose'],levels=x['levels'],kind=x['kind']) for x in hold['rows']]
for seed,num,lo,hi in [(921763,64,0,6),(197561,32,-3,8),(675426,24,-3,8)]:
    if seed==197561:cases+=r['expandedCases']
    rng=np.random.default_rng(seed)
    for _ in range(num):
        cases.append(dict(pose=[*rng.uniform(lo,hi,2),*rng.uniform(-10 if lo==0 else -15,30 if lo==0 else 45,2)],levels=rng.integers(0,13,15).tolist()))
assert len(cases)==591
v3=root/'reference-garment-hem-run01/BODYFORGE_REFERENCE_GARMENT_HEM.blend'
assert sha(v3)=='0d8d562c92abcc1b82b903a69cbde8f15e53fbb80e25ccc35a7133b5af243b72'
def init(p):
    global o,c,rig,ctrl
    o,c,rig=load(p);ctrl=bpy.data.objects['BF_REFERENCE_LEVELS_0_TO_12'];ctrl.animation_data_clear()
    assert np.array_equal(CF,tri(c))
def measure(p,f):
    a,b,d=p[:,f[:,0]],p[:,f[:,1]],p[:,f[:,2]];u=b-a;v=d-a
    n=np.cross(u,v);area=np.linalg.norm(n,axis=-1)
    return area,2*np.sqrt(3)*area/np.sum(u*u+v*v+(u-v)**2,axis=-1),n

rng=np.random.default_rng(401216)
for i in range(62):
    cases.append(dict(pose=[*rng.uniform(-3,8,2),*rng.uniform(-15,45,2)],levels=rng.integers(0,13,15).tolist()))
init(v3);orig=[]
for row in cases:state(row);orig.append(ev(c))
orig=np.array(orig)
init(original)
issues=[];poses=[]
for i,row in enumerate(cases):
    state(row);p=ev(c);bp=ev(o);poses.append(p)
    s=pairs(p,CF);contact=tree(p,CF).overlap(tree(bp,F))
    if s or contact:issues.append((i,sorted(s),contact))
    if i%150==0:print(i,len(issues),flush=True)
poses=np.array(poses)
rows=[]
for start in range(0,len(poses),32):
    a,s,n=measure(orig[start:start+32],CF);b,t,m=measure(poses[start:start+32],CF)
    rows.extend(np.column_stack([(b/a).min(1),(t/s).min(1),((m*n).sum(2)/(a*b)).min(1)]).tolist())
r=np.array(rows);print('measure',r[:567].min(0),r.min(0),len(issues),issues[:1],flush=True)
with (final/'hem.json').open('x') as file:json.dump(dict(cases=cases,issues=issues,measures=rows),file,allow_nan=False)

assert not issues and min(r[:567,0])>=.74341 and min(r[:,2])>0
print('GARMENT_RECHECK_PASS',len(rows))
