"""BF-310 pectoral/deltoid composition prototype. Blender 5.2 LTS.

Read pinned review resources only. No production asset or game state writes.
Anatomy-inspired artist masks, not a medical model or released morph field.
"""
import bpy
import importlib
import json
import math
import sys
import time
from pathlib import Path
import numpy as np
from mathutils import Vector

sys.dont_write_bytecode = True
sys.path.insert(0,str(Path(__file__).resolve().parent))
d=importlib.import_module('author-regional-deltoid-shape-blender')
q=d.q
CI=q.ZONES.index('chest')
SI=q.ZONES.index('shoulders')
AMPLITUDE=.52
# Symmetric front-torso fan. Upper and lower bellies overlap; the outer taper
# preserves the deltopectoral boundary. Coordinates are artist landmarks.
LOBES=((.090,1.303,.105,.061,-.12,1.0),(.098,1.242,.105,.073,.40,.92))

def smooth(v):
    t=np.clip(v,0,1)
    return t*t*(3-2*t)

def chest_mask(p):
    x=abs(p[:,0].astype(np.float64)); y=p[:,1]; z=p[:,2]
    strength=np.zeros(len(p))
    for cx,cy,rx,ry,angle,amp in LOBES:
        u=x-cx; v=y-cy
        a=np.cos(angle)*u+np.sin(angle)*v
        b=-np.sin(angle)*u+np.cos(angle)*v
        r2=(a/rx)**2+(b/ry)**2
        strength+=amp*np.maximum(0,1-r2)**2
    # Keep sternum, clavicle/neck, lower ribs, back, and arm attachment quiet.
    return ((1-np.exp(-1.6*strength))*smooth((x-.018)/.045)*
            smooth((.203-x)/.039)*smooth((y-1.153)/.040)*
            smooth((1.374-y)/.044)*smooth((z-.045)/.039))

def load_parts(model,field):
    parts,rest=d.load_parts(model,field)
    for n,v in parts.items():
        p=v['p']
        v['cv']=d.dense(v['ch'],'CHEST_VOLUME',len(p))
        v['cr']=d.dense(v['ch'],'CHEST_RELIEF',len(p))
        v['cd']=(AMPLITUDE*chest_mask(p)[:,None]*v['cv']).astype(np.float32)
        active=np.any(v['cd']!=0,axis=1)
        q.require(np.isfinite(v['cd']).all() and
                  not np.any(active & ~np.any(v['cv']!=0,axis=1)) and
                  np.max(np.linalg.norm(v['cd'],axis=1))<=.016,'chest support/bound')
        q.require(not np.any(active & ((p[:,1]<=1.153)|(p[:,1]>=1.374)|
                         (abs(p[:,0])<=.018)|(abs(p[:,0])>=.203)|(p[:,2]<=.045))),
                  'protected anatomy')
    q.require(not np.any(parts[q.PARTS[2]]['cd']),'shorts drift')
    return parts,rest

def state(parts,build,chest,shoulder,bg):
    levels=[bg]*15
    levels[CI]=chest; levels[SI]=shoulder
    src={n:q.morph(v['p'],v['ch'],build,levels,'baseline') for n,v in parts.items()}
    old={n:(p.astype(np.float64)+(shoulder/12)*parts[n]['d']).astype(np.float32)
         for n,p in src.items()}
    new={n:(p.astype(np.float64)+(chest/12)*parts[n]['cd']).astype(np.float32)
         for n,p in old.items()}
    return levels,src,old,new

def validate_state(parts,src,old,new,chest,shoulder):
    for n,v in parts.items():
        c=np.any(v['cd']!=0,axis=1); s=np.any(v['d']!=0,axis=1)
        q.require(np.array_equal(new[n][~c],old[n][~c]),'chest leaked outside support')
        q.require(np.array_equal(old[n][~s],src[n][~s]),'shoulder leaked outside support')
        if chest==0:q.require(np.array_equal(old[n],new[n]),'zero chest changed geometry')
        if shoulder==0:q.require(np.array_equal(src[n],old[n]),'zero shoulder changed geometry')

def seam(parts,key):
    return d.seam_check({n:{**v,'d':v[key]} for n,v in parts.items()})

def matrix(parts):
    rows=[]
    for build in q.BUILDS:
        for bg in (0,12):
            for shoulder in (0,12):
                for chest in range(13):
                    _,src,old,new=state(parts,build,chest,shoulder,bg)
                    validate_state(parts,src,old,new,chest,shoulder)
                    for pose in q.POSES:
                        a,b=d.posed(parts,src,pose),d.posed(parts,new,pose)
                        ca=d.collision_pairs(parts,a)
                        cb=ca if shoulder==0 and chest==0 else d.collision_pairs(parts,b)
                        topo=[d.topology(a[n],b[n],parts[n]['f']) for n in q.PARTS]
                        rows.append(dict(build=build,background=bg,shoulder=shoulder,chest=chest,pose=pose,
                            minAreaRatio=min(v[0] for v in topo),
                            orientationReversals=sum(v[1] for v in topo),
                            collapseEvents=sum(v[2] for v in topo),
                            garments={n:dict(baseline=len(ca[n]),candidate=len(cb[n]),
                                newPairs=len(cb[n]-ca[n])) for n in ca}))
        print('PECTORAL_MATRIX_BUILD',build,len(rows),flush=True)
    q.require(len(rows)==468,'matrix size')
    return rows,dict(states=len(rows),minAreaRatio=min(r['minAreaRatio'] for r in rows),
        orientationReversals=sum(r['orientationReversals'] for r in rows),
        collapseEvents=sum(r['collapseEvents'] for r in rows),
        garments={n:dict(maxBaseline=max(r['garments'][n]['baseline'] for r in rows),
                         maxCandidate=max(r['garments'][n]['candidate'] for r in rows),
                         newPairs=sum(r['garments'][n]['newPairs'] for r in rows)) for n in q.PARTS[2:]})

def stats(parts):
    out={}
    for n,v in parts.items():
        z=np.linalg.norm(v['cd'],axis=1); active=z>0
        out[n]=dict(changedVertices=int(active.sum()),maxCorrectionMm=float(z.max()*1000),
                    rmsCorrectionMm=float(np.sqrt(np.mean(z[active]**2))*1000) if active.any() else 0.)
    name=q.PARTS[1]; active=np.any(parts[name]['cd']!=0,axis=1)
    q.require(active.any(),'empty pectoral correction')
    zero=state(parts,'solid',0,6,3)[2][name]
    for level in (1,6,12):
        _,_,a,b=state(parts,'solid',level,6,3)
        rms=lambda p:float(np.sqrt(np.mean(np.sum((p[active]-zero[active])**2,axis=1)))*1000)
        x,y=rms(a[name]),rms(b[name])
        out['level'+str(level)]=dict(baselineRmsMm=x,candidateRmsMm=y,ratio=y/x)
    return out

def normals(v,levels,a,b):
    # Preserve authored baseline normals plus the difference between welded
    # geometric normals before and after the diagnostic correction.
    n=q.pose_normals(q.morph(v['n'],v['ch'],'solid',levels,'baseline',True),v['mats']['neutral'])
    n=n+d.geometric_normals(b,v['f'],v['groups'])-d.geometric_normals(a,v['f'],v['groups'])
    n=n/np.maximum(np.linalg.norm(n,axis=1,keepdims=True),1e-15)
    q.require(np.isfinite(n).all(),'invalid normals')
    return np.column_stack((n[:,0],-n[:,2],n[:,1]))

def scene_review(out,parts):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene=bpy.context.scene
    scene.world=bpy.data.worlds.new('BODYFORGE neutral studio')
    scene.world.color=(.045,.045,.045)
    def material(name,c):
        m=bpy.data.materials.new(name);m.diffuse_color=c;return m
    skinmat=material('Clay anatomy',(.64,.48,.35,1))
    clothmat=material('Cloth diagnostic',(.13,.21,.29,1))
    bg=3; shoulder=6
    # Both sides have the same earlier deltoid correction. Only B gets chest art.
    _,src,old,new=state(parts,'solid',0,0,bg)
    basis=d.posed(parts,src,'neutral')
    objects={}
    for profile,x in (('A prior deltoid',-.44),('B pectoral fan',.44)):
        col=bpy.data.collections.new(profile);scene.collection.children.link(col)
        for name,v in parts.items():
            pos=d.coords(basis[name])
            mesh=bpy.data.meshes.new(profile+' '+name)
            mesh.from_pydata(pos.tolist(),[],v['f'].tolist());mesh.update()
            obj=bpy.data.objects.new(profile+' '+name,mesh);col.objects.link(obj)
            obj.location.x=x
            mesh.materials.append(clothmat if name.endswith(('Shirt','Shorts')) else skinmat)
            for poly in mesh.polygons:poly.use_smooth=True
            obj.shape_key_add(name='Basis',from_mix=False)
            specs=[('Shoulder volume',v['v'],'fixed',shoulder/12),
                   ('Shoulder relief',v['r'],'fixed',.35*(shoulder/12)+.65*(shoulder/12)**2),
                   ('Deltoid art correction',v['d'],'fixed',shoulder/12),
                   ('Chest volume',v['cv'],'linear',0),
                   ('Chest relief',v['cr'],'relief',0)]
            if profile.startswith('B'):specs.append(('Pectoral art correction',v['cd'],'linear',0))
            for key,delta,mode,val in specs:
                if not np.any(delta):continue
                local=np.einsum('nij,nj->ni',v['mats']['neutral'][:,:3,:3],delta)
                sk=obj.shape_key_add(name=key,from_mix=False)
                sk.data.foreach_set('co',(pos+d.coords(local)).ravel())
                sk.slider_min=0;sk.slider_max=1;sk.value=val
                if mode!='fixed':
                    for level in range(13):
                        t=level/12;sk.value=.35*t+.65*t*t if mode=='relief' else t
                        sk.keyframe_insert(data_path='value',frame=level+1)
            obj['scope']='Fixed neutral-pose art prototype, not a rig or released asset.'
            objects[(profile,name)]=obj
    scene.frame_start=1;scene.frame_end=13
    for level in (0,1,6,12):scene.timeline_markers.new('Chest level '+str(level),frame=level+1)
    labels=[]
    for txt,x in (('A  prior deltoid',-.44),('B  pectoral fan',.44)):
        curve=bpy.data.curves.new(txt,'FONT');curve.body=txt;curve.align_x='CENTER';curve.size=.038
        obj=bpy.data.objects.new(txt,curve);scene.collection.objects.link(obj)
        obj.location=(x,-.25,1.81);obj.rotation_euler=(math.pi/2,0,0);labels.append(obj)
    def camera(name,x,y,scale,center):
        data=bpy.data.cameras.new(name);data.type='ORTHO';data.ortho_scale=scale
        obj=bpy.data.objects.new(name,data);scene.collection.objects.link(obj)
        obj.location=(x,y,center)
        obj.rotation_euler=(Vector((0,0,center))-obj.location).to_track_quat('-Z','Y').to_euler()
        return obj
    front=camera('Front',0,-4,1.94,1.27)
    oblique=camera('Three quarter',1.45,-4,1.94,1.27)
    scene.render.engine='BLENDER_WORKBENCH'
    shading=scene.display.shading
    shading.light='STUDIO';shading.color_type='MATERIAL';shading.show_shadows=True
    shading.show_cavity=True;shading.cavity_type='BOTH';shading.background_type='WORLD'
    scene.render.resolution_x=1500;scene.render.resolution_y=1000;scene.render.resolution_percentage=100
    scene.render.image_settings.file_format='PNG'
    max_error=0.; checks=0
    def prepare(level,shirt=False,angle=False):
        nonlocal max_error,checks
        levels,src,old,new=state(parts,'solid',level,shoulder,bg)
        a,b,c=(d.posed(parts,p,'neutral') for p in (src,old,new))
        scene.frame_set(level+1)
        for (profile,name),obj in objects.items():
            target=c if profile.startswith('B') else b
            obj.data.normals_split_custom_set_from_vertices(normals(parts[name],levels,a[name],target[name]).tolist())
            visible=not ((name.endswith('Shirt') and not shirt) or (name.endswith('TorsoSkin') and shirt))
            obj.hide_render=not visible;obj.hide_set(not visible)
        for obj in labels:obj.hide_render=angle;obj.hide_set(angle)
        scene.camera=oblique if angle else front
        bpy.context.view_layer.update()
        for (profile,name),obj in objects.items():
            dep=bpy.context.evaluated_depsgraph_get();ev=obj.evaluated_get(dep);mesh=ev.to_mesh()
            raw=np.empty(len(mesh.vertices)*3,np.float32);mesh.vertices.foreach_get('co',raw)
            expected=d.coords((c if profile.startswith('B') else b)[name])
            q.require(len(raw)==expected.size,'shape topology')
            max_error=max(max_error,float(np.max(abs(raw.reshape(-1,3)-expected))))
            ev.to_mesh_clear();checks+=1
        q.require(max_error<2e-5,'shape-key parity')
    for level in range(13):prepare(level)
    for level,shirt,angle,name in ((1,False,False,'level01-front'),(6,False,False,'level06-front'),
                       (12,False,False,'level12-front'),(12,False,True,'level12-oblique'),
                       (12,True,False,'level12-shirt')):
        prepare(level,shirt,angle);scene.render.filepath=str(out/(name+'.png'))
        bpy.ops.render.render(write_still=True)
    prepare(12)
    scene['scope']='Local BF-310 comparison: frame 1..13 = chest levels 0..12, both shoulders at level 6.'
    scene['normal_note']='Saved normals correspond to level 12; diagnostic renders update normals per level.'
    obj=objects[('B pectoral fan',q.PARTS[1])]
    bpy.context.view_layer.objects.active=obj;obj.select_set(True)
    for screen in bpy.data.screens:
        for area in screen.areas:
            if area.type=='VIEW_3D':
                area.spaces.active.region_3d.view_perspective='CAMERA'
                area.spaces.active.shading.color_type='MATERIAL'
            elif area.type=='PROPERTIES':
                try:area.spaces.active.context='DATA'
                except TypeError:pass
    bpy.ops.wm.save_as_mainfile(filepath=str(out/'pectoral-review.blend'))
    return dict(maxAbsErrorM=max_error,meshStateChecks=checks)

def main():
    start=time.monotonic()
    q.require('--' in sys.argv and len(sys.argv[sys.argv.index('--')+1:])==3,'MODEL FIELDS OUT')
    model,field,out=map(lambda x:Path(x).resolve(),sys.argv[sys.argv.index('--')+1:])
    q.require(not out.exists(),'output exists')
    controls=q.verify_bvh_control()
    parts,rest=load_parts(model,field)
    seams={k:seam(parts,k) for k in ('d','cd')}
    for v in parts.values():v['combined']=v['d']+v['cd']
    seams['combined']=seam(parts,'combined')
    growth=stats(parts)
    rows,summary=matrix(parts)
    passed=(summary['orientationReversals']==0 and summary['collapseEvents']==0 and
            all(v['newPairs']==0 for v in summary['garments'].values()))
    out.mkdir(parents=True,exist_ok=False)
    report=dict(status='GEOMETRY_PASS_ART_REVIEW_PENDING' if passed else 'GEOMETRY_REJECTED',
        scope='Local pectoral and deltoid composition, V6/V28 basis, sampled idle poses; no final V39 face/materials.',
        modelSha256=q.MODEL_SHA,fieldSha256=q.FIELD_SHA,scriptSha256=q.sha(Path(__file__).read_bytes()),
        deltoidScriptSha256=q.sha(Path(d.__file__).read_bytes()),readerSha256=q.sha(Path(q.__file__).read_bytes()),
        amplitude=AMPLITUDE,lobes=LOBES,controls=controls,restSkinningMaxAbsErrorM=rest,
        seams=seams,growth=growth,summary=summary,rows=rows)
    def save(): (out/'receipt.json').write_text(json.dumps(report,indent=2,allow_nan=False),encoding='utf-8',newline='\n')
    save()
    print('PECTORAL_MATRIX',json.dumps({k:v for k,v in report.items() if k!='rows'}),flush=True)
    q.require(passed,'candidate geometry rejected; see receipt')
    report['shapeKeyParity']=scene_review(out,parts)
    report['elapsedSeconds']=time.monotonic()-start
    save()
    print('PECTORAL_REVIEW_DONE',str(out),report['shapeKeyParity'],flush=True)

if __name__=='__main__':main()
