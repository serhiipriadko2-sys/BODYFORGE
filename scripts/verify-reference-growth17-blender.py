"""Compare evaluated growth to the preceding checkpoint, using Blender -P this.py -- <V17–V19 folder>."""
import sys
import bpy, numpy as np, json
from pathlib import Path
root=Path.cwd()/'.bodyforge-qa/reference-canon'
final=Path(sys.argv[sys.argv.index('--')+1]).resolve()
assert final.parent==root.resolve() and final.name.startswith(('reference-surface17-', 'reference-portrait18-', 'reference-portrait19-'))
v19=final.name.startswith('reference-portrait19-')
v18=final.name.startswith('reference-portrait18-')
bpy.ops.wm.open_mainfile(filepath=str(final/('BODYFORGE_REFERENCE_PORTRAIT19.blend' if v19 else 'BODYFORGE_REFERENCE_PORTRAIT18.blend' if v18 else 'BODYFORGE_REFERENCE_SURFACE17.blend')),load_ui=False,use_scripts=False)
o=bpy.data.objects['BF_Reference_FullBody_DRAFT']
ctrl=bpy.data.objects['BF_REFERENCE_LEVELS_0_TO_12']
bpy.context.scene.frame_set(1)
ctrl.animation_data_clear()
zones=[k.name[:-7].lower() for k in o.data.shape_keys.key_blocks if k.name.endswith('_VOLUME')]
def sample(zone,level):
 for n in zones:ctrl[n]=float(level if zone in ('all',n) else 0)
 ctrl.update_tag();bpy.context.view_layer.update()
 e=o.evaluated_get(bpy.context.evaluated_depsgraph_get());m=e.to_mesh()
 p=np.array([v.co[:] for v in m.vertices])*1000
 e.to_mesh_clear()
 return p
ref=sample('all',0)
b=1000*np.array([p.co[:] for p in o.data.shape_keys.key_blocks[0].data])
x,y,z=b.T;u=abs(x)
finger=(u>335)&(z<797);patella=(abs(u-131)<24)&(abs(z-494)<24)&(y<-28)

isolated={}
for zone in ['all','forearms','quads','calves','hamstrings']:
    values=[]
    for level in range(13):
        shift=np.linalg.norm(sample(zone,level)-ref,axis=1)
        values.append([float(shift[finger].max()),float(shift[patella].max())])
    isolated[zone]=values
assert max(row[0] for values in isolated.values() for row in values)<.001
current=[sample('all',i) for i in range(13)]
def keys(obj):
 return {k.name:np.asarray([v.co[:] for v in k.data])*1000 for k in obj.data.shape_keys.key_blocks}
new=keys(o)
bpy.ops.wm.open_mainfile(filepath=str(root/('reference-portrait18-3d7fb948/BODYFORGE_REFERENCE_PORTRAIT18.blend' if v19 else 'reference-surface17-46ed7a15/BODYFORGE_REFERENCE_SURFACE17.blend' if v18 else 'reference-shoulder16-e123be0d/BODYFORGE_REFERENCE_SHOULDER16.blend')),load_ui=False,use_scripts=False)
o=bpy.data.objects['BF_Reference_FullBody_DRAFT']
ctrl=bpy.data.objects['BF_REFERENCE_LEVELS_0_TO_12']
bpy.context.scene.frame_set(1)
ctrl.animation_data_clear()
old=keys(o)
assert list(old)==list(new)
err={n:float(np.max(abs((new[n]-new['Basis'])-(old[n]-old['Basis'])))) for n in new}
assert max(err.values())<.001
orig=[sample('all',i) for i in range(13)]
core=(abs(u-131)<12)&(abs(z-494)<11)&(y<-38)
print('knee sample count',core.sum())
summary=[]
for p,q in zip(current,orig):
 delta=np.linalg.norm((p-current[0])-(q-orig[0]),axis=1)
 summary.append(dict(delta=float(delta.max()),kneeCenter=float(np.linalg.norm(p[core]-current[0][core],axis=1).max()),kneeEdit=float(np.linalg.norm(p[core]-q[core],axis=1).max()),fingerEdit=float(np.linalg.norm(p[finger]-q[finger],axis=1).max())))
print(max(err.values()),max(r['delta'] for r in summary),summary[-1])
assert all(r['delta']<.001 for r in summary)
assert all(r['kneeCenter']<.5 for r in summary)
with (final/('growth-19.json' if v19 else 'growth-18.json' if v18 else 'growth-17.json')).open('x') as f:
    json.dump(dict(keys=err,levels=summary,isolated=isolated),f,allow_nan=False)
print("GROWTH_19_PASS" if v19 else "GROWTH_18_PASS" if v18 else "GROWTH_17_PASS")
