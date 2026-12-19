"""Check all isolated muscle settings against the source. Blender -- <source.blend> <candidate dir>."""
import bpy
import hashlib
import json
import numpy as np
from pathlib import Path
import sys

source, out = [Path(p) for p in sys.argv[sys.argv.index('--')+1:]]
v31 = (out/'BODYFORGE_V31_RELIEF.blend').exists()
v30 = (out/'BODYFORGE_V30_TORSO.blend').exists()
zones_changed = ('chest', 'abs', 'obliques') if v31 else ('chest', 'abs') if v30 else ('chest',)
expected = '50ab3f0159d6ac66685c039a684ee1ab2d177c04c3f865798ca8555b96782ef1' if v31 else 'ec91a233b3de07b7d2b1583fb7fdca94368d74b9893f6ce1a666900f1776e317' if v30 else '059e153831c83c3f7a661bc2b017d59da7143024274dc324a407c56d61584d63'
assert hashlib.sha256(source.read_bytes()).hexdigest() == expected

def coords(v):
    a = np.empty(len(v)*3, np.float32)
    v.foreach_get('co', a)
    return a.reshape(-1, 3)

def probe(path):
    bpy.ops.wm.open_mainfile(filepath=str(path),load_ui=False,use_scripts=False)
    bpy.context.scene.frame_set(1)
    body = bpy.data.objects['BF_Reference_FullBody_DRAFT']
    keys = body.data.shape_keys.key_blocks
    shape = {z: coords(keys[z.upper()+'_RELIEF'].data) for z in zones_changed}
    if v31:
        shape = {z: np.stack((coords(keys[z.upper()+'_VOLUME'].data),shape[z])) for z in zones_changed}
    zones = [k.name[:-7].lower() for k in keys if k.name.endswith('_VOLUME')]
    assert len(set(zones)) == 15
    ctrl = bpy.data.objects['BF_REFERENCE_LEVELS_0_TO_12']
    ctrl.animation_data_clear()
    for zone in zones:
        ctrl[zone] = 0.
    summary = {}
    samples = {z: [] for z in zones_changed}
    for zone in zones:
        summary[zone] = []
        for step in range(13):
            ctrl[zone] = float(step)
            ctrl.update_tag()
            bpy.context.view_layer.update()
            dg = bpy.context.evaluated_depsgraph_get()
            mesh = coords(body.evaluated_get(dg).data.vertices)
            assert np.isfinite(mesh).all()
            summary[zone].append(hashlib.sha256(mesh.tobytes()).hexdigest())
            if zone in samples:
                samples[zone].append(mesh)
        ctrl[zone] = 0.
    return shape,summary,{z: np.stack(frames) for z,frames in samples.items()}

base,a,u = probe(source)
key,b,v = probe(out/('BODYFORGE_V31_RELIEF.blend' if v31 else 'BODYFORGE_V30_TORSO.blend' if v30 else 'BODYFORGE_V29_PECTORAL.blend'))
assert set(a)==set(b)
assert all(a[z]==b[z] for z in a if z not in zones_changed)
result = dict(settings=len(a)*13,unchangedSettings=(15-len(zones_changed))*13)
for zone in zones_changed:
    changed = np.any(base[zone]!=key[zone],axis=1)
    if v31:
        delta = key[zone]-base[zone]
        changed = np.any(delta!=0,axis=(0,2))
        assert not np.any(delta[:,:,[0,2]])
    else:
        assert np.array_equal(base[zone][:,0],key[zone][:,0])
    if v30:
        assert np.array_equal(base[zone][:,2],key[zone][:,2])
    assert np.array_equal(u[zone][:,~changed],v[zone][:,~changed])
    d = np.linalg.norm(v[zone]-u[zone],axis=-1).max(axis=1)*1000
    assert d[0]==0 and np.all(np.diff(d)>0)
    for i,mm in enumerate(d):
        t = i/12
        if v31:
            # Compare the evaluated displacements to both authored channels.
            expect = t*delta[0]+(.35*t+.65*t*t)*delta[1]
            assert np.max(abs(v[zone][i]-u[zone][i]-expect)) < 2e-6
            continue
        assert abs(mm-d[-1]*(.35*t+.65*t*t)) < .001
    result[zone] = dict(changedVertices=int(changed.sum()),peakDeltaMm=d.tolist())
if not v30 and not v31:
    result.update(result.pop('chest'),unchangedOutsideChest=14*13)
with (out/'isolation.json').open('x') as stream:
    json.dump(result,stream,allow_nan=False)
print('ISOLATED_PASS',result)
