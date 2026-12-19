"""Blender 5.2, run with -b --factory-startup --disable-autoexec -P this.py -- <V16–V21 folder>."""
import bpy
from mathutils.bvhtree import BVHTree
from pathlib import Path
import sys
import json

root = (Path.cwd() / '.bodyforge-qa/reference-canon').resolve()
folder = Path(sys.argv[sys.argv.index('--')+1]).resolve()
assert folder.parent == root and folder.name.startswith(('reference-shoulder16-', 'reference-surface17-', 'reference-portrait18-', 'reference-portrait19-', 'reference-torso20-', 'reference-balance21-'))
bpy.ops.wm.open_mainfile(filepath=str(folder / f"BODYFORGE_REFERENCE_{folder.name.split('-')[1].upper()}.blend"),
                          load_ui=False, use_scripts=False)
scene = bpy.context.scene
scene.frame_set(1)
body = bpy.data.objects['BF_Reference_FullBody_DRAFT']
ctrl = bpy.data.objects['BF_REFERENCE_LEVELS_0_TO_12']
ctrl.animation_data_clear()
zones = [k.name[:-7].lower() for k in body.data.shape_keys.key_blocks if k.name.endswith('_VOLUME')]
assert len(zones) == 15 and all(z in ctrl for z in zones)

def sample(active, level):
    for z in zones:
        ctrl[z] = float(level if active in ('all', z) else 0)
    ctrl.update_tag()
    bpy.context.view_layer.update()
    graph = bpy.context.evaluated_depsgraph_get()
    mesh = BVHTree.FromObject(body, graph)
    # Symmetric samples of the pectoral envelope and the lateral deltoid at rest.
    def hit(origin, direction, axis):
        p = mesh.ray_cast(origin, direction, .6)[0]
        assert p is not None
        return 1000 * abs(p[axis])
    chest = [hit((x/1000, -.35, z/1000), (0,1,0), 1)
             for x in (-95,-65,-35,35,65,95) for z in (1230,1260,1290)]
    arm = [hit((.45*sign, y/1000, z/1000), (-sign,0,0), 0)
           for sign in (-1,1) for y in (-12,0,12) for z in (1270,1290,1310)]
    return [sum(chest)/len(chest), 2*sum(arm)/len(arm)]

rows = {key:[sample(key,i) for i in range(13)] for key in ('all','chest','shoulders')}
for key, samples in rows.items():
    print(key, [[round(p,3) for p in row] for row in samples])
with (folder/'envelope.json').open('x') as f:
    json.dump(rows,f,allow_nan=False)
for key, index in (('chest',0),('shoulders',1),('all',0),('all',1)):
    assert all(a[index] < b[index] for a,b in zip(rows[key],rows[key][1:])), (key,index)
print('ENVELOPE_PASS')
