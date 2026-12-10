"""BF-310 baseline review: four independent posterior growth channels.
Pinned original geometry; static clay renders, no changes to game or assets.
"""
import bpy
import sys
import importlib
import json
from pathlib import Path
import numpy as np
from mathutils import Vector
sys.dont_write_bytecode=True
sys.path.insert(0,str(Path(__file__).resolve().parent))
m=importlib.import_module('author-original-chest-normals-blender')
d,q=m.d,m.q
BACK=('traps','lats','midback','lowerback')
def levels(zones,l,bg=3):
    return [l if z in zones else 0 if z in BACK else bg for z in q.ZONES]
def camera(scene,name,x,y,scale,center):
    data=bpy.data.cameras.new(name);data.type='ORTHO';data.ortho_scale=scale
    cam=bpy.data.objects.new(name,data);scene.collection.objects.link(cam);cam.location=(x,y,center)
    cam.rotation_euler=(Vector((0,0,center))-cam.location).to_track_quat('-Z','Y').to_euler()
    return cam
def studio():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s=bpy.context.scene
    s.world=bpy.data.worlds.new('Studio');s.world.color=(.045,.045,.045)
    s.render.engine='BLENDER_WORKBENCH'
    v=s.display.shading;v.light='STUDIO';v.color_type='MATERIAL';v.show_shadows=True
    v.show_cavity=True;v.cavity_type='BOTH';v.background_type='WORLD'
    s.render.resolution_x=1800;s.render.resolution_y=1000;s.render.resolution_percentage=100
    s.render.image_settings.file_format='PNG'
    def mat(n,c):
        a=bpy.data.materials.new(n);a.diffuse_color=c;return a
    return s,mat('Clay anatomy',(.64,.48,.35,1)),mat('Garment',(.13,.21,.29,1))
def label(scene,text,x,z=1.79):
    curve=bpy.data.curves.new(text,'FONT');curve.body=text;curve.align_x='CENTER';curve.size=.038
    o=bpy.data.objects.new(text,curve);scene.collection.objects.link(o)
    o.location=(x,.25,z);o.rotation_euler=(np.pi/2,0,np.pi)
    return o
def mesh_panel(parts,tag,x,lv,mat,cloth):
    objs={}
    for name,v in parts.items():
        p=q.skin(q.morph(v['p'],v['ch'],'solid',lv,'baseline'),v['mats']['neutral'])
        n=q.pose_normals(q.morph(v['n'],v['ch'],'solid',lv,'baseline',True),v['mats']['neutral'])
        o=m.make_mesh(tag+' '+name,p,v['f'],cloth if name.endswith(('Shirt','Shorts')) else mat)
        o.location.x=x;m.set_normals(o,n)
        o.hide_render=name.endswith('Shirt');o.hide_set(o.hide_render)
        objs[name]=o
    return objs
def refresh(parts,objs,lv):
    for name,v in parts.items():
        p=q.skin(q.morph(v['p'],v['ch'],'solid',lv,'baseline'),v['mats']['neutral'])
        n=q.pose_normals(q.morph(v['n'],v['ch'],'solid',lv,'baseline',True),v['mats']['neutral'])
        o=objs[name];o.data.vertices.foreach_set('co',d.coords(p).ravel());o.data.update();m.set_normals(o,n)
def main():
    model,field,out=map(lambda x:Path(x).resolve(),sys.argv[sys.argv.index('--')+1:])
    q.require(not out.exists(),'output exists')
    parts,_=d.load_parts(model,field)
    report={}
    for z in BACK:
        result={}
        for name,v in parts.items():
            zero=q.morph(v['p'],v['ch'],'solid',levels((z,),0),'baseline')
            one=q.morph(v['p'],v['ch'],'solid',levels((z,),1),'baseline')
            full=q.morph(v['p'],v['ch'],'solid',levels((z,),12),'baseline')
            ds=np.linalg.norm(full-zero,axis=1);active=ds>1e-7
            result[name]=dict(vertices=int(active.sum()),rmsLevel1Mm=float(np.sqrt(np.mean(np.sum((one[active]-zero[active])**2,axis=1)))*1000) if active.any() else 0,
                            rmsLevel12Mm=float(np.sqrt(np.mean(ds[active]**2))*1000) if active.any() else 0,maxMm=float(ds.max()*1000))
        report[z]=result
    out.mkdir(parents=True,exist_ok=False)
    s,mat,cloth=studio()
    panels=[]
    for l,x in ((0,.84),(6,0),(12,-.84)):
        o=mesh_panel(parts,'Level '+str(l),x,levels(BACK,l),mat,cloth)
        lab=label(s,'Back '+str(l)+'/12',x);panels.append((l,o,lab))
    back=camera(s,'Back',0,4,2.7,1.22);s.camera=back
    s.render.filepath=str(out/'baseline-back-0-6-12.png');bpy.ops.render.render(write_still=True)
    # Middle/right panels isolate channels at 12 while left remains zero.
    for z in BACK:
        for i,(l,o,lab) in enumerate(panels):
            k=(0,6,12)[i]
            refresh(parts,o,levels((z,),k));lab.data.body=z+' '+str(k)+'/12'
        s.render.filepath=str(out/('baseline-'+z+'.png'));bpy.ops.render.render(write_still=True)
    for l,o,lab in panels:
        refresh(parts,o,levels(BACK,l));lab.data.body='Back '+str(l)+'/12'
    for screen in bpy.data.screens:
        for area in screen.areas:
            if area.type=='VIEW_3D':
                area.spaces.active.region_3d.view_perspective='CAMERA';area.spaces.active.shading.color_type='MATERIAL'
    bpy.ops.wm.save_as_mainfile(filepath=str(out/'baseline-back.blend'))
    (out/'receipt.json').write_text(json.dumps(dict(modelSha256=q.MODEL_SHA,fieldSha256=q.FIELD_SHA,scriptSha256=q.sha(Path(__file__).read_bytes()),scope='Original V28 geometry and authored normals, solid build, other zones 3, fixed idle pose',growth=report),indent=2,allow_nan=False),encoding='utf-8',newline='\n')
    print('BACK_BASELINE_DONE',json.dumps(report),flush=True)
if __name__=='__main__':main()
