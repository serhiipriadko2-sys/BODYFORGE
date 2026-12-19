"""Blender -P scripts/verify-reference-portrait-growth.py -- <V18 to V21 directory>.
Walk one balanced route through every total, checking evaluated geometry.
This does not cover every combination of individual zone levels.
"""
import json
import sys
from pathlib import Path
import bpy
import numpy as np
from mathutils.bvhtree import BVHTree

root=Path.cwd()/'.bodyforge-qa/reference-canon'
out=Path(sys.argv[sys.argv.index('--')+1]).resolve()
assert out.parent==root.resolve() and out.name.startswith(('reference-portrait18-','reference-portrait19-', 'reference-torso20-', 'reference-balance21-'))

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
def coords(k):
    p=np.empty(len(k.data)*3,np.float32);k.data.foreach_get('co',p);return p.reshape(-1,3)
def ev(o):
    e=o.evaluated_get(bpy.context.evaluated_depsgraph_get());m=e.to_mesh();a=np.empty(3*len(m.vertices),np.float32)
    m.vertices.foreach_get('co',a);e.to_mesh_clear();M=np.array(e.matrix_world)
    return a.reshape(-1,3)@M[:3,:3].T+M[:3,3]

version=out.name.split('-')[1].upper()
o,c,rig=load(out/f'BODYFORGE_REFERENCE_{version}.blend')
zones='shoulders biceps triceps forearms chest abs obliques quads hamstrings glutes calves traps lats midback lowerback'.split()
ctrl=bpy.data.objects['BF_REFERENCE_LEVELS_0_TO_12']
bpy.context.scene.frame_set(1)
ctrl.animation_data_clear()
head=coords(o.data.shape_keys.key_blocks[0])[:,2]>1.435
F=tri(o);CF=tri(c)
assert head.any() and (~head).any()
rows=[]
for i in range(181):
    levels=[i//15+int(j<i%15) for j in range(15)]
    for zone,val in zip(zones,levels):ctrl[zone]=float(val)
    ctrl.update_tag();bpy.context.view_layer.update()
    p=ev(o);s=ev(c)
    if i==0:ref=p[head].copy()
    assert np.isfinite(p).all() and np.isfinite(s).all()
    error=float(abs(p[head]-ref).max())
    t=np.array(levels)/12
    expected=np.stack([t,.35*t+.65*t*t],axis=1).ravel()
    for obj in (o,c):
        w=np.array([k.value for k in list(obj.data.shape_keys.key_blocks)[1:]])
        assert [k.name for k in obj.data.shape_keys.key_blocks][1:]==[
            zone.upper()+'_'+kind for zone in zones for kind in ('VOLUME','RELIEF')]
        assert max(abs(w-expected))<1e-5,(i,w,expected)
    assert error<1e-6,(i,error)
    issues=[len(pairs(p,F)),len(pairs(s,CF)),len(tree(p,F).overlap(tree(s,CF)))]
    rows.append([i,levels,error,issues])
    assert not any(issues),(i,issues)
report=json.dumps(rows,allow_nan=False)
with (out/'portrait-route.json').open('x') as f:
    f.write(report)
assert json.loads((out/'portrait-route.json').read_text())==rows
print('PASS',len(rows),max(r[2] for r in rows))
