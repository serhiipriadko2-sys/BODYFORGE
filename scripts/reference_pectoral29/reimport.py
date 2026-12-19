"""Verify the V29, V30 or V31 GLB against evaluated Blender positions at 13 uniform growth steps."""
import sys
import bpy, numpy as np, json, math
from mathutils import Vector, Quaternion
from mathutils.bvhtree import BVHTree
from mathutils.kdtree import KDTree
from pathlib import Path
def load(p):
    bpy.ops.wm.open_mainfile(filepath=str(p),load_ui=False,use_scripts=False)
    return [bpy.data.objects['BF_Reference_'+n+'_DRAFT'] for n in ('FullBody','ShortTrunks','Rig')]
def tri(o):
    o.data.calc_loop_triangles()
    return np.array([t.vertices[:] for t in o.data.loop_triangles])
def tree(p,f):return BVHTree.FromPolygons(p.tolist(),f.tolist(),all_triangles=True)
def coords(k):
    p=np.empty(len(k.data)*3,np.float32);k.data.foreach_get('co',p);return p.reshape(-1,3)
def ev(o):
    e=o.evaluated_get(bpy.context.evaluated_depsgraph_get());m=e.to_mesh();a=np.empty(3*len(m.vertices),np.float32)
    m.vertices.foreach_get('co',a);e.to_mesh_clear();M=np.array(e.matrix_world)
    return a.reshape(-1,3)@M[:3,:3].T+M[:3,3]

def pose(p,fr):
    bpy.context.scene.frame_set(fr);head=rig.pose.bones['head']
    head.rotation_mode='QUATERNION';rot=head.bone.matrix_local.to_quaternion().inverted()
    head.rotation_quaternion=Quaternion(rot@Vector((0,0,1)),math.radians(p[0]))@Quaternion(rot@Vector((1,0,0)),math.radians(p[1]))@Quaternion(rot@Vector((0,1,0)),math.radians(p[2]))
    bpy.context.view_layer.update()

out=Path(sys.argv[sys.argv.index('--')+1]).resolve()
v31=(out/'BODYFORGE_V31_RELIEF.blend').exists()
v30=(out/'BODYFORGE_V30_TORSO.blend').exists()
GLB=out/('reference-body-relief31.glb' if v31 else 'reference-body-torso30.glb' if v30 else 'reference-body-pectoral29.glb')
o,c,rig=load(out/('BODYFORGE_V31_RELIEF.blend' if v31 else 'BODYFORGE_V30_TORSO.blend' if v30 else 'BODYFORGE_V29_PECTORAL.blend'))
Q=coords(o.data.shape_keys.key_blocks[0])
C=coords(c.data.shape_keys.key_blocks[0])
samples=[]
for fr in range(1,14):
    bpy.context.scene.frame_set(fr)
    samples.append((fr,(0,0,0),ev(o),ev(c)))
bpy.ops.wm.read_factory_settings(use_empty=True);bpy.ops.import_scene.gltf(filepath=str(GLB))
o,c=sorted([m for m in bpy.data.objects if m.type=='MESH' and m.data.shape_keys],key=lambda m:-len(m.data.vertices))
rig=next(m for m in bpy.data.objects if m.type=='ARMATURE')
def mapping(m,b):
    kd=KDTree(len(b))
    for i,v in enumerate(b):kd.insert(Vector(v),i)
    kd.balance();a=coords(m.data.shape_keys.key_blocks[0]);r=[kd.find(Vector(v)) for v in a]
    ix=np.array([x[1] for x in r]);assert len(set(ix))==len(b) and max(x[2] for x in r)<.00001;return ix
bi=mapping(o,Q);ci=mapping(c,C);IF=tri(o);IC=tri(c)

def logical(p,f,ix):
    t=tree(p,f);z=ix[f];return [(a,b) for a,b in t.overlap(t) if a<b and not np.any(z[a,:,None]==z[b,None,:])]
for prefix,degree in [('upperarm',11),('thigh',3)]:
    for side,sign in [('L',1),('R',-1)]:
        b=rig.pose.bones[prefix+'_'+side];b.rotation_mode='QUATERNION';axis=b.bone.matrix_local.to_quaternion().inverted()@Vector((0,1,0));b.rotation_quaternion=Quaternion(axis,math.radians(sign*degree))
rows=[]
for fr,angles,b0,c0 in samples:
    t=(fr-1)/12
    for m in [o,c]:
        assert len(m.data.shape_keys.key_blocks)==31
        for k in m.data.shape_keys.key_blocks:k.value=0. if k.name=='Basis' else t if k.name.endswith('_VOLUME') else .35*t+.65*t*t
    pose(angles,fr);p=ev(o);s=ev(c)
    err=np.linalg.norm(p-b0[bi],axis=1);cerr=np.linalg.norm(s-c0[ci],axis=1)
    r=dict(frame=fr,angles=angles,max=float(max(err)),cloth=float(max(cerr)),selfPairs=logical(p,IF,bi),clothSelf=logical(s,IC,ci),garment=tree(p,IF).overlap(tree(s,IC)))
    print(fr,angles,r['max'],r['cloth'],len(r['selfPairs']),len(r['garment']),flush=True);rows.append(r)
with (out/'reimport-tint.json').open('x') as file:json.dump(rows,file,allow_nan=False)
assert all(max(r['max'],r['cloth'])<5e-5 and not (r['selfPairs'] or r['clothSelf'] or r['garment']) for r in rows)
print('V31' if v31 else 'V30' if v30 else 'V29','VISUAL_PASS',out)
