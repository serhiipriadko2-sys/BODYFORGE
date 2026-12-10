"""Diagnostic comparison of authored vs geometry-derived chest normals.
Read-only inputs; no game asset exports. The positions of both panels are identical.
"""
import bpy
import sys
import importlib
from pathlib import Path
import numpy as np
from mathutils import Vector
sys.dont_write_bytecode=True
sys.path.insert(0,str(Path(__file__).resolve().parent))
p=importlib.import_module('author-regional-pectoral-shape-blender')
d,q=p.d,p.q

def main():
    model,field,out=map(lambda x:Path(x).resolve(),sys.argv[sys.argv.index('--')+1:])
    q.require(not out.exists(),'output exists')
    parts,_=p.load_parts(model,field)
    zero,_,z,_=p.state(parts,'solid',0,6,3)
    level,src,old,new=p.state(parts,'solid',12,6,3)
    _,s0,_,_=p.state(parts,'solid',0,6,3)
    z,s0,src,new=(d.posed(parts,v,'neutral') for v in (z,s0,src,new))
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene=bpy.context.scene
    scene.world=bpy.data.worlds.new('Studio');scene.world.color=(.045,.045,.045)
    mat=bpy.data.materials.new('Clay');mat.diffuse_color=(.64,.48,.35,1)
    cloth=bpy.data.materials.new('Cloth');cloth.diffuse_color=(.13,.21,.29,1)
    summary={}
    for i,(tag,x) in enumerate((('A authored normals',-.42),('B geometry normals',.42))):
        for name,v in parts.items():
            if name.endswith('Shirt'):continue
            co=d.coords(new[name])
            mesh=bpy.data.meshes.new(tag+' '+name);mesh.from_pydata(co.tolist(),[],v['f'].tolist());mesh.update()
            obj=bpy.data.objects.new(mesh.name,mesh);scene.collection.objects.link(obj);obj.location.x=x
            mesh.materials.append(cloth if name.endswith('Shorts') else mat)
            for poly in mesh.polygons:poly.use_smooth=True
            if i==0:
                ns=p.normals(v,level,src[name],new[name])
            else:
                n=q.pose_normals(q.morph(v['n'],v['ch'],'solid',zero,'baseline',True),v['mats']['neutral'])
                # Compare the geometry to zero-chest baseline, including the deltoid correction.
                g0=d.geometric_normals(s0[name],v['f'],v['groups'])
                g1=d.geometric_normals(new[name],v['f'],v['groups'])
                n=n+g1-g0
                n=n/np.maximum(np.linalg.norm(n,axis=1,keepdims=True),1e-15)
                ns=np.column_stack((n[:,0],-n[:,2],n[:,1]))
                active=np.any(v['cv']!=0,axis=1)|np.any(v['cr']!=0,axis=1)
                oldn=p.normals(v,level,src[name],new[name])
                if active.any():
                    angles=np.degrees(np.arccos(np.clip(np.sum(ns[active]*oldn[active],axis=1),-1,1)))
                    summary[name]={'p50Deg':float(np.median(angles)),'p95Deg':float(np.quantile(angles,.95)),'maxDeg':float(np.max(angles))}
            mesh.normals_split_custom_set_from_vertices(ns.tolist())
        curve=bpy.data.curves.new(tag,'FONT');curve.body=tag;curve.align_x='CENTER';curve.size=.033
        obj=bpy.data.objects.new(tag,curve);scene.collection.objects.link(obj);obj.location=(x,-.3,1.52);obj.rotation_euler=(np.pi/2,0,0)
    data=bpy.data.cameras.new('Chest camera');data.type='ORTHO';data.ortho_scale=1.54
    cam=bpy.data.objects.new('Chest camera',data);scene.collection.objects.link(cam);cam.location=(0,-4,1.23)
    cam.rotation_euler=(Vector((0,0,1.23))-cam.location).to_track_quat('-Z','Y').to_euler();scene.camera=cam
    scene.render.engine='BLENDER_WORKBENCH'
    s=scene.display.shading;s.light='STUDIO';s.color_type='MATERIAL';s.show_shadows=True;s.show_cavity=True;s.cavity_type='BOTH';s.background_type='WORLD'
    scene.render.resolution_x=1500;scene.render.resolution_y=720;scene.render.resolution_percentage=100
    out.mkdir(parents=True,exist_ok=False)
    scene.render.filepath=str(out/'chest-normal-ab.png');bpy.ops.render.render(write_still=True)
    print('CHEST_NORMAL_ANGLES',summary,flush=True)
if __name__=='__main__':main()
