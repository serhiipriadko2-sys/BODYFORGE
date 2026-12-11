"""Read-only overlap diagnosis of selected leg candidate; no mesh mutation."""
import bpy,numpy as np,hashlib,json,collections
from pathlib import Path
from mathutils.bvhtree import BVHTree
root=Path.cwd()/'.bodyforge-qa/reference-canon/reference-leg-detail-run02'
p=root/'BODYFORGE_REFERENCE_LEG_DETAIL.blend'
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
assert sha(p)=='33335ce5afe9fe47d822bb9e16a5ddfd47159ce18c11729bece119edcc5e0f0b'
bpy.ops.wm.open_mainfile(filepath=str(p),load_ui=False,use_scripts=False);scene=bpy.context.scene
body=bpy.data.objects['BF_Reference_FullBody_DRAFT'];trunks=bpy.data.objects['BF_Reference_ShortTrunks_DRAFT']
def mesh(o):
 e=o.evaluated_get(bpy.context.evaluated_depsgraph_get());m=e.to_mesh();m.calc_loop_triangles()
 P=np.array([v.co[:] for v in m.vertices]);F=np.array([t.vertices[:] for t in m.loop_triangles]);e.to_mesh_clear()
 return P,F,BVHTree.FromPolygons(P.tolist(),F.tolist(),all_triangles=True)
def pairs(t,f):return {(a,b) for a,b in t.overlap(t) if a<b and not np.any(f[a,:,None]==f[b,None,:])}
rows=[]
for fr in (1,7,13):
 scene.frame_set(fr);bpy.context.view_layer.update();P,F,t=mesh(body);C,CF,ct=mesh(trunks);pp=pairs(t,F);cc=pairs(ct,CF)
 masks={'leftFoot':(P[:,2]<.176)&(P[:,0]>0),'rightFoot':(P[:,2]<.176)&(P[:,0]<0),'head':P[:,2]>1.45}
 seen=set();groups={}
 for name,mask in masks.items():
  local={(a,b) for a,b in pp if np.any(mask[F[a]]) or np.any(mask[F[b]])};seen|=local
  ids=sorted({int(v) for ab in local for k in ab for v in F[k]});q=P[ids]
  groups[name]=dict(pairs=len(local),vertices=len(ids),bounds=[q.min(0).tolist(),q.max(0).tolist()] if len(q) else None)
  if name.endswith('Foot') and len(ids):
   adj=collections.defaultdict(set)
   for a,b in local:adj[a].add(b);adj[b].add(a)
   # Components of the overlap-pair graph, not topological mesh islands.
   remaining=set(adj);components=[]
   while remaining:
    u=remaining.pop();stack=[u];component={u}
    while stack:
     for v in adj[stack.pop()]:
      if v not in component:component.add(v);remaining.discard(v);stack.append(v)
    q=P[F[sorted(component)]].reshape(-1,3)
    components.append(dict(triangles=len(component),pairs=sum(len(adj[i]) for i in component)//2,min=q.min(0).tolist(),max=q.max(0).tolist()))
   components.sort(key=lambda c:-c['pairs']);groups[name]['largestOverlapGraphComponents']=components[:5]
 row=dict(frame=fr,bodyPairs=len(pp),regions=groups,unclassifiedPairs=len(pp-seen),bodyClothPairs=len(t.overlap(ct)),clothSelfPairs=len(cc))
 rows.append(row)
r=dict(status='OBSERVED_REMAINING_OVERLAPS',sceneSha256=sha(p),scriptSha256=sha(__file__),rows=rows,limits='Triangle pair overlap, not physical penetration depth; no repair attempted')
out=root/'CONTACT_DIAGNOSIS.json';assert not out.exists();out.write_text(json.dumps(r,indent=2,allow_nan=False),encoding='utf-8')
print('CONTACT_DIAGNOSIS',json.dumps([dict(frame=x['frame'],body=x['bodyPairs'],regions={k:v['pairs'] for k,v in x['regions'].items()},unclassified=x['unclassifiedPairs'],bodyCloth=x['bodyClothPairs'],clothSelf=x['clothSelfPairs']) for x in rows]),flush=True)
