"""Smooth pectoral replacement art experiment. Blender 5.2.
Only reads pinned assets; no runtime field export. Compare original chest field
with an analytic fan while holding prior deltoid correction and shading method fixed.
"""
import bpy
import importlib
import json
import sys
import time
from pathlib import Path
import numpy as np
from mathutils import Vector
sys.dont_write_bytecode=True
sys.path.insert(0,str(Path(__file__).resolve().parent))
p=importlib.import_module('author-regional-pectoral-shape-blender')
d,q=p.d,p.q

def load(model,field):
    parts,rest=p.load_parts(model,field)
    for name,v in parts.items():
        xyz=v['p']; x=np.abs(xyz[:,0]); y=xyz[:,1]; z=xyz[:,2]
        # Smooth overlapping anatomical fan, intentionally quiet near sternum,
        # clavicle, arm attachment and lower rib edge. Model-space art landmarks.
        mask=p.chest_mask(xyz)
        fan=np.column_stack((np.sign(xyz[:,0])*.13*mask,.04*mask,mask))
        q.require(np.all(fan[:,0]*xyz[:,0]>=0),'outward bilateral direction')
        mirrored=xyz.copy();mirrored[:,0]*=-1
        mm=p.chest_mask(mirrored)
        mirrored_fan=np.column_stack((np.sign(mirrored[:,0])*.13*mm,.04*mm,mm))
        q.require(np.array_equal(mirrored_fan,fan*np.array([-1,1,1])),'analytic bilateral symmetry')
        v['sv']=(.027*fan).astype(np.float32)
        v['sr']=(.0035*fan*p.smooth((1.32-y)/.11)[:,None]).astype(np.float32)
        active=np.any(v['sv']!=0,axis=1)|np.any(v['sr']!=0,axis=1)
        q.require(not np.any(active & ((x<=.018)|(x>=.203)|(y<=1.153)|(y>=1.374)|(z<=.045))),'protected region')
        q.require(np.isfinite(v['sv']).all() and np.isfinite(v['sr']).all(),'finite field')
        q.require(np.max(np.linalg.norm(v['sv']+v['sr'],axis=1))<=.032,'field bound')
    q.require(not np.any(parts[q.PARTS[2]]['sv']),'shorts drift')
    return parts,rest

def state(parts,build,chest,shoulder,bg):
    lv=[bg]*15;lv[p.CI]=chest;lv[p.SI]=shoulder
    zlv=lv.copy();zlv[p.CI]=0
    base={n:q.morph(v['p'],v['ch'],build,zlv,'baseline') for n,v in parts.items()}
    old={n:q.morph(v['p'],v['ch'],build,lv,'baseline') for n,v in parts.items()}
    t=chest/12;r=.35*t+.65*t*t;s=shoulder/12
    a={n:(x.astype(np.float64)+s*parts[n]['d']).astype(np.float32) for n,x in old.items()}
    b={n:(x.astype(np.float64)+t*parts[n]['sv']+r*parts[n]['sr']+s*parts[n]['d']).astype(np.float32) for n,x in base.items()}
    for n,v in parts.items():
        union=np.any(v['cv']!=0,axis=1)|np.any(v['cr']!=0,axis=1)|np.any(v['sv']!=0,axis=1)|np.any(v['sr']!=0,axis=1)
        q.require(np.array_equal(a[n][~union],b[n][~union]),'outside chest field drift')
        if chest==0:q.require(np.array_equal(a[n],b[n]),'zero chest changed geometry')
    return zlv,base,a,b

def matrix(parts):
    rows=[]
    for build in q.BUILDS:
        for bg in (0,12):
            for shoulder in (0,12):
                for chest in range(13):
                    _,_,a,b=state(parts,build,chest,shoulder,bg)
                    for pose in q.POSES:
                        x,y=d.posed(parts,a,pose),d.posed(parts,b,pose)
                        ca=d.collision_pairs(parts,x);cb=ca if chest==0 else d.collision_pairs(parts,y)
                        top=[d.topology(x[n],y[n],parts[n]['f']) for n in q.PARTS]
                        rows.append(dict(build=build,bg=bg,shoulder=shoulder,chest=chest,pose=pose,
                            minAreaRatio=min(v[0] for v in top),
                            orientationReversals=sum(v[1] for v in top),
                            collapseEvents=sum(v[2] for v in top),
                            garments={n:dict(baseline=len(ca[n]),candidate=len(cb[n]),newPairs=len(cb[n]-ca[n])) for n in ca}))
        print('SMOOTH_MATRIX_BUILD',build,len(rows),flush=True)
    q.require(len(rows)==468,'matrix size')
    return rows,dict(states=len(rows),minAreaRatio=min(r['minAreaRatio'] for r in rows),
        orientationReversals=sum(r['orientationReversals'] for r in rows),
        collapseEvents=sum(r['collapseEvents'] for r in rows),
        garments={n:dict(maxBaseline=max(r['garments'][n]['baseline'] for r in rows),
                         maxCandidate=max(r['garments'][n]['candidate'] for r in rows),
                         newPairs=sum(r['garments'][n]['newPairs'] for r in rows)) for n in q.PARTS[2:]})

def stats(parts):
    name=q.PARTS[1];v=parts[name]
    mask=np.any(v['cv']!=0,axis=1)|np.any(v['cr']!=0,axis=1)|np.any(v['sv']!=0,axis=1)|np.any(v['sr']!=0,axis=1)
    _,_,zero,_=state(parts,'solid',0,6,3)
    result={'affectedUnionVertices':int(mask.sum())}
    for l in (1,6,12):
        _,_,a,b=state(parts,'solid',l,6,3)
        def rms(x):return float(np.sqrt(np.mean(np.sum((x[name][mask]-zero[name][mask])**2,axis=1)))*1000)
        result[str(l)]={'oldRmsMm':rms(a),'newRmsMm':rms(b)}
    return result

def render(out,parts):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene=bpy.context.scene
    scene.world=bpy.data.worlds.new('Studio');scene.world.color=(.045,.045,.045)
    def material(name,c):
        m=bpy.data.materials.new(name);m.diffuse_color=c;return m
    skinmat=material('Clay anatomy',(.64,.48,.35,1));clothmat=material('Diagnostic cloth',(.13,.21,.29,1))
    objs={}
    for profile,x in (('A original chest',-.44),('B smooth fan',.44)):
        col=bpy.data.collections.new(profile);scene.collection.children.link(col)
        for name,v in parts.items():
            pos=d.coords(v['p']);mesh=bpy.data.meshes.new(profile+' '+name)
            mesh.from_pydata(pos.tolist(),[],v['f'].tolist());mesh.update()
            obj=bpy.data.objects.new(mesh.name,mesh);col.objects.link(obj);obj.location.x=x
            mesh.materials.append(clothmat if name.endswith(('Shirt','Shorts')) else skinmat)
            for poly in mesh.polygons:poly.use_smooth=True
            objs[(profile,name)]=obj
        curve=bpy.data.curves.new(profile,'FONT');curve.body=profile;curve.align_x='CENTER';curve.size=.038
        label=bpy.data.objects.new(profile,curve);scene.collection.objects.link(label)
        label.location=(x,-.25,1.81);label.rotation_euler=(np.pi/2,0,0)
    def camera(name,x,y):
        data=bpy.data.cameras.new(name);data.type='ORTHO';data.ortho_scale=1.94
        cam=bpy.data.objects.new(name,data);scene.collection.objects.link(cam);cam.location=(x,y,1.27)
        cam.rotation_euler=(Vector((0,0,1.27))-cam.location).to_track_quat('-Z','Y').to_euler()
        return cam
    front=camera('Front',0,-4);oblique=camera('Oblique',1.45,-4)
    scene.render.engine='BLENDER_WORKBENCH'
    s=scene.display.shading;s.light='STUDIO';s.color_type='MATERIAL';s.show_shadows=True;s.show_cavity=True;s.cavity_type='BOTH';s.background_type='WORLD'
    scene.render.resolution_x=1500;scene.render.resolution_y=1000;scene.render.resolution_percentage=100
    scene.render.image_settings.file_format='PNG'
    def prepare(l,shirt=False,angle=False):
        zlv,base,a,b=state(parts,'solid',l,6,3)
        z,a,b=(d.posed(parts,x,'neutral') for x in (base,a,b))
        for (profile,name),obj in objs.items():
            v=parts[name];target=(b if profile.startswith('B') else a)[name]
            obj.data.vertices.foreach_set('co',d.coords(target).ravel());obj.data.update()
            n=q.pose_normals(q.morph(v['n'],v['ch'],'solid',zlv,'baseline',True),v['mats']['neutral'])
            n=n+d.geometric_normals(target,v['f'],v['groups'])-d.geometric_normals(z[name],v['f'],v['groups'])
            norm=np.linalg.norm(n,axis=1,keepdims=True)
            q.require(np.isfinite(n).all() and norm.min()>1e-8,'normal field')
            obj.data.normals_split_custom_set_from_vertices(d.coords(n/norm).tolist())
            visible=not((name.endswith('Shirt') and not shirt) or (name.endswith('TorsoSkin') and shirt))
            obj.hide_render=not visible;obj.hide_set(not visible)
        scene.camera=oblique if angle else front
        bpy.context.view_layer.update()
    for l,shirt,angle,name in ((1,False,False,'level01-front'),(6,False,False,'level06-front'),(12,False,False,'level12-front'),(12,False,True,'level12-oblique'),(12,True,False,'level12-shirt')):
        prepare(l,shirt,angle);scene.render.filepath=str(out/(name+'.png'));bpy.ops.render.render(write_still=True)
    prepare(12)
    # Save the direct geometry comparison, not animated keys. Direct positions
    # isolate normal evaluation from Blender shape-key shading behavior.
    scene['scope']='Static geometry comparison at chest level 12, shoulders level 6; fixed pose, geometry-derived normals on both panels.'
    for screen in bpy.data.screens:
        for area in screen.areas:
            if area.type=='VIEW_3D':
                area.spaces.active.region_3d.view_perspective='CAMERA';area.spaces.active.shading.color_type='MATERIAL'
    bpy.ops.wm.save_as_mainfile(filepath=str(out/'smooth-chest-review.blend'))

def main():
    start=time.monotonic()
    q.require('--' in sys.argv and len(sys.argv[sys.argv.index('--')+1:])==3,'MODEL FIELD OUT')
    model,field,out=map(lambda x:Path(x).resolve(),sys.argv[sys.argv.index('--')+1:])
    q.require(not out.exists(),'output exists')
    parts,rest=load(model,field)
    controls=q.verify_bvh_control()
    seams={k:p.seam(parts,k) for k in ('sv','sr')}
    rows,summary=matrix(parts)
    passed=(summary['orientationReversals']==0 and summary['collapseEvents']==0 and all(x['newPairs']==0 for x in summary['garments'].values()))
    out.mkdir(parents=True,exist_ok=False)
    report=dict(status='GEOMETRY_PASS_ART_REVIEW_PENDING' if passed else 'GEOMETRY_REJECTED',scope='Smooth pectoral field replacement local art experiment, static comparison, 3 sampled idle poses',modelSha256=q.MODEL_SHA,fieldSha256=q.FIELD_SHA,scriptSha256=q.sha(Path(__file__).read_bytes()),dependencySha256={m.__name__:q.sha(Path(m.__file__).read_bytes()) for m in (p,d,q)},controls=controls,restSkinningMaxAbsErrorM=rest,seams=seams,growth=stats(parts),summary=summary,rows=rows)
    def save(): (out/'receipt.json').write_text(json.dumps(report,indent=2,allow_nan=False),encoding='utf-8',newline='\n')
    save()
    print('SMOOTH_MATRIX',json.dumps({k:v for k,v in report.items() if k!='rows'}),flush=True)
    q.require(passed,'candidate geometry rejected')
    render(out,parts)
    report['elapsedSeconds']=time.monotonic()-start;save()
    print('SMOOTH_REVIEW_DONE',str(out),flush=True)
if __name__=='__main__':main()
