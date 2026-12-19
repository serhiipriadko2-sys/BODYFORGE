"""Compare Baku mesh samples to the V19, V20 or V21 master in Blender 5.2.
Run with -- <V19, V20 or V21 directory> <fresh verify-baku-portrait19.js output directory>.
"""
import json
import sys
from pathlib import Path

import bpy
import numpy as np

root = Path.cwd()/'.bodyforge-qa/reference-canon'
scene, samples = (Path(arg).resolve() for arg in sys.argv[sys.argv.index('--')+1:])
assert scene.parent == root.resolve() and scene.name.startswith(('reference-portrait19-', 'reference-torso20-', 'reference-balance21-'))
assert root.resolve() in samples.parents
bpy.ops.wm.open_mainfile(filepath=str(scene/f"BODYFORGE_REFERENCE_{scene.name.split('-')[1].upper()}.blend"),
                         load_ui=False, use_scripts=False)
results = []
for frame in range(1,14):
    bpy.context.scene.frame_set(frame)
    depsgraph = bpy.context.evaluated_depsgraph_get()
    row = {'level': frame-1}
    for name in ('FullBody','ShortTrunks'):
        obj = bpy.data.objects[f'BF_Reference_{name}_DRAFT']
        keys = obj.data.shape_keys
        assert len(keys.key_blocks)==31 and len(keys.animation_data.drivers)==30
        assert all(f.driver.is_simple_expression for f in keys.animation_data.drivers)
        expected = np.array([v.co[:] for v in obj.evaluated_get(depsgraph).data.vertices])
        actual = np.fromfile(samples/f'{name}{frame}.bin','<f4').reshape(-1,3)
        assert expected.shape==actual.shape
        error = float(np.linalg.norm(actual-expected,axis=1).max())
        assert error<2e-6,(frame,name,error)
        row[name] = error
    results.append(row)
with (samples/'delta.json').open('x') as stream:
    json.dump(results,stream,allow_nan=False)
print('BAKU_MATCH',len(results),max(max(r['FullBody'],r['ShortTrunks']) for r in results))
