"""Sample independent torso softness, holding the three volume weights fixed."""
import bpy,sys,numpy as np,json
from pathlib import Path
from mathutils.bvhtree import BVHTree
p,out=map(Path,sys.argv[sys.argv.index('--')+1:])
bpy.ops.wm.open_mainfile(filepath=str(p),load_ui=False,use_scripts=False)
sc=bpy.context.scene
o=bpy.data.objects['BF_Reference_FullBody_DRAFT']
cl=bpy.data.objects['BF_Reference_ShortTrunks_DRAFT']
def ev(ob):
 d=bpy.context.evaluated_depsgraph_get();v=ob.evaluated_get(d).data.vertices
 a=np.empty(3*len(v),np.float32);v.foreach_get('co',a);return a.reshape(-1,3)
def faces(ob):
 ob.data.calc_loop_triangles()
 return np.array([t.vertices[:] for t in ob.data.loop_triangles])
fa,fc=faces(o),faces(cl)
def normals(p):
 a,b,c=p[fa].transpose(1,0,2);return np.cross(b-a,c-a)
before=[]
keys=o.data.shape_keys
for i in range(13):
 sc.frame_set(i+1);bpy.context.view_layer.update()
 before.append((ev(o),ev(cl),[k.value for k in keys.key_blocks]))
keys.animation_data_clear()
records=[]
for i in range(13):
 sc.frame_set(i+1)
 original,cloth,weights=before[i]
 base=normals(original);base_area=np.linalg.norm(base,axis=1)
 mask=np.array([k.name in {'CHEST_RELIEF','ABS_RELIEF','OBLIQUES_RELIEF'} for k in keys.key_blocks])
 assert mask.sum()==3
 for cover in (0,25,50,75,100):
  for active,k,v in zip(mask,keys.key_blocks,weights):
   k.value=v*(1-cover*.003) if active else v
  o.data.update();bpy.context.view_layer.update()
  current=ev(o)
  assert np.array_equal(ev(cl),cloth)
  assert np.isfinite(current).all()
  delta=float(np.linalg.norm(current-original,axis=1).max()*1000)
  assert (delta<.0005) if i==0 or cover==0 else (delta>0)
  a=BVHTree.FromPolygons(current.tolist(),fa.tolist(),all_triangles=True)
  c=BVHTree.FromPolygons(cloth.tolist(),fc.tolist(),all_triangles=True)
  assert not a.overlap(c)
  pairs=[(u,v) for u,v in a.overlap(a) if u<v and not set(fa[u]).intersection(fa[v])]
  assert not pairs,(i,cover,pairs[:5])
  n=normals(current);area=np.linalg.norm(n,axis=1)
  valid=np.any(np.any(current[fa]!=original[fa],axis=2),axis=1)
  ratio=float(np.min(area[valid]/base_area[valid],initial=1.))
  dot=float(np.min((n[valid]*base[valid]).sum(1)/(area[valid]*base_area[valid]),initial=1.))
  assert ratio>.84 and dot>.93,(i,cover,ratio,dot)
  records.append(dict(level=i*15,cover=cover,maxMm=delta,areaRatio=ratio,normalCos=dot))
with out.open('x') as f:json.dump(records,f,indent=2)
print('COVER_PASS',len(records),min(a['areaRatio'] for a in records),min(a['normalCos'] for a in records),records[-1])
