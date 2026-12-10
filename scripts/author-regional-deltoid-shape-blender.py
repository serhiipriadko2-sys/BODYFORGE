"""BF-310 deltoid shape-key art prototype for the pinned V6/V28 body.

Blender 5.2 LTS. Local authoring only; never alters a game asset or save.
Reuses the independent skinning/BVH reader from the posed clearance audit.
The correction is a smooth, anatomy-inspired artist mask, not a medical model.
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
sys.path.insert(0, str(Path(__file__).resolve().parent))
q = importlib.import_module('verify-regional-posed-clearance-blender')

# Model-space metres, symmetric across X. Three intentionally distinct lobes.
# Coordinates are art landmarks inferred from this mesh, not anatomical measurements.
LOBES = (
    ('anterior', (.210, 1.297, .052), (.078, .093, .074), .86),
    ('lateral', (.246, 1.280, -.007), (.076, .097, .082), 1.0),
    ('posterior', (.218, 1.290, -.060), (.078, .088, .073), .90),
)
AMPLITUDE = .65

def dense(ch, key, count):
    out = np.zeros((count, 3), np.float32)
    ids, values = ch[key]
    out[ids] = values[:, :3]
    return out

def art_mask(p):
    xyz = p.astype(np.float64).copy()
    xyz[:, 0] = abs(xyz[:, 0])
    lobes = np.zeros(len(xyz))
    for _, center, radius, strength in LOBES:
        r2 = np.sum(((xyz-np.array(center))/np.array(radius))**2, axis=1)
        # Compact C1 support; smooth vanishing at the ellipsoid boundary.
        lobes += strength * np.maximum(0, 1-r2)**2
    # Broad shoulder belly, with a smooth taper before the upper-arm and neck.
    smooth=lambda a: np.clip(a,0,1)**2*(3-2*np.clip(a,0,1))
    height=smooth((xyz[:,1]-1.18)/.045)*smooth((1.425-xyz[:,1])/.045)
    return (1-np.exp(-1.6*lobes))*height

def correction(p, ch):
    # Reuse the authored shoulder-volume displacement direction and support.
    # No new influence beyond this channel, no edits to chest or other zones.
    volume = dense(ch, 'SHOULDERS_VOLUME', len(p))
    return (AMPLITUDE * art_mask(p)[:, None] * volume).astype(np.float32)

def load_parts(model, fields):
    doc, acc = q.load_glb(q.read_pinned(model, 14719772, q.MODEL_SHA))
    fs = q.fields(q.read_pinned(fields, 4678824, q.FIELD_SHA))
    rig = doc['skins'][0]
    ids = rig['joints']
    q.require(len(doc['skins']) == 1 and len(ids) == 19, 'rig')
    head = [doc['nodes'][i]['name'] for i in ids].index('head')
    ibm = acc(rig['inverseBindMatrices']).reshape(-1,4,4).transpose(0,2,1)
    def matrices(world):
        return np.array([np.array(world[i]) for i in ids], dtype=np.float64) @ ibm
    rest = matrices(q.scene_matrices(doc))
    posed = {k: matrices(q.scene_matrices(doc, v)) for k,v in q.POSES.items()}
    parts = {}
    max_rest = 0.
    for name in q.PARTS:
        node = next(n for n in doc['nodes'] if n.get('name') == name)
        pr = doc['meshes'][node['mesh']]['primitives'][0]
        a = pr['attributes']
        p, n = acc(a['POSITION']), acc(a['NORMAL'])
        joints, w = acc(a['JOINTS_0']).astype(np.int64), acc(a['WEIGHTS_0'])
        f = acc(pr['indices']).reshape(-1,3)
        part, ch = fs[name]
        q.require(node.get('skin')==0 and len(p)==part['vertices'] and
                  q.sha(p.tobytes())==part['positionSha256'] and
                  np.isfinite(n).all() and np.isfinite(w).all() and
                  np.max(joints)<19 and np.max(f)<len(p) and
                  np.max(abs(w.sum(axis=1)-1))<2e-5, 'part pin '+name)
        joints,w = q.regularize(p,joints,w,head,19)
        blend = lambda m: np.einsum('nk,nkij->nij', w, m[joints])
        max_rest = max(max_rest, float(np.max(abs(q.skin(p,blend(rest))-p))))
        d = correction(p,ch)
        v = dense(ch,'SHOULDERS_VOLUME',len(p))
        active = np.any(d!=0,axis=1)
        q.require(np.isfinite(d).all() and not np.any(active & ~np.any(v!=0,axis=1)) and
                  np.max(np.linalg.norm(d,axis=1))<=.016, 'correction support/bound')
        # Preserve the face, neck and all lower-body geometry exactly.
        q.require(not np.any(active & ((p[:,1]>1.425)|(p[:,1]<1.18))), 'protected region')
        _, groups = np.unique(np.rint(p.astype(np.float64)*1e6).astype(np.int64),
                              axis=0, return_inverse=True)
        parts[name] = dict(p=p,n=n,ch=ch,f=f,d=d,v=v,
                           r=dense(ch,'SHOULDERS_RELIEF',len(p)),
                           mats={k:blend(m) for k,m in posed.items()},
                           groups=groups)
    q.require(max_rest<2e-5, 'rest skinning parity')
    q.require(not np.any(parts[q.PARTS[2]]['d']), 'shorts must remain exact')
    return parts,max_rest

def seam_check(parts):
    a,b = (parts[name] for name in q.PARTS[:2])
    # Match coincident skin/torso vertices across the split UV surfaces.
    keys = lambda p: np.rint(p.astype(np.float64)*1e6).astype(np.int64)
    k = np.concatenate([keys(a['p']), keys(b['p'])])
    _, group = np.unique(k,axis=0,return_inverse=True)
    split = len(a['p'])
    cross = np.intersect1d(group[:split],group[split:])
    d = np.concatenate([a['d'],b['d']]).astype(np.float64)
    count=int(group.max())+1
    lo = np.full((count,3),np.inf)
    hi = np.full((count,3),-np.inf)
    np.minimum.at(lo,group,d); np.maximum.at(hi,group,d)
    drift = float(np.max(np.linalg.norm(hi[cross]-lo[cross],axis=1)))
    q.require(len(cross)>0 and drift<5e-6, 'skin seam correction mismatch')
    return {'matchedGroups':len(cross),'maxCorrectionGapM':drift}

def state(parts,build,level,background):
    levels = [background]*15
    levels[q.ZONES.index('shoulders')]=level
    base = {n:q.morph(v['p'],v['ch'],build,levels,'baseline') for n,v in parts.items()}
    cand = {n:(p.astype(np.float64)+(level/12)*parts[n]['d']).astype(np.float32)
            for n,p in base.items()}
    return levels,base,cand

def posed(parts,p,pose):
    return {n:q.skin(x,parts[n]['mats'][pose]) for n,x in p.items()}

def area_vectors(p,f):
    return np.cross(p[f[:,1]]-p[f[:,0]],p[f[:,2]]-p[f[:,0]])

def topology(base,cand,faces):
    a,b = area_vectors(base,faces),area_vectors(cand,faces)
    al,bl = np.linalg.norm(a,axis=1),np.linalg.norm(b,axis=1)
    valid = al>1e-12
    return (float(np.min(bl[valid]/al[valid])),
            int(np.count_nonzero(np.sum(a[valid]*b[valid],axis=1)<=0)),
            int(np.count_nonzero((bl[valid]/al[valid])<.25)))

def collision_pairs(parts, g):
    skin,torso = q.PARTS[:2]
    p = np.concatenate([g[skin],g[torso]])
    f = np.concatenate([parts[skin]['f'],parts[torso]['f']+len(g[skin])])
    tree = q.tree(p,f)
    return {n:set(tree.overlap(q.tree(g[n],parts[n]['f']))) for n in q.PARTS[2:]}

def evaluate(parts):
    rows=[]
    for build in q.BUILDS:
        for bg in (0,12):
            for level in range(13):
                _,base,cand = state(parts,build,level,bg)
                if level==0:
                    q.require(all(np.array_equal(base[n],cand[n]) for n in base), 'level zero drift')
                for pose in q.POSES:
                    a,b=posed(parts,base,pose),posed(parts,cand,pose)
                    ca=collision_pairs(parts,a)
                    cb=ca if level==0 else collision_pairs(parts,b)
                    stats=[topology(a[n],b[n],parts[n]['f']) for n in q.PARTS]
                    rows.append(dict(build=build,background=bg,level=level,pose=pose,
                        minAreaRatio=min(v[0] for v in stats),
                        orientationReversals=sum(v[1] for v in stats),
                        collapseEvents=sum(v[2] for v in stats),
                        garments={n:dict(baseline=len(ca[n]),candidate=len(cb[n]),
                                            newPairs=len(cb[n]-ca[n])) for n in ca}))
        print('DELTOID_MATRIX_BUILD',build,len(rows),flush=True)
    q.require(len(rows)==234,'matrix size')
    summary=dict(states=len(rows),
        minAreaRatio=min(r['minAreaRatio'] for r in rows),
        orientationReversals=sum(r['orientationReversals'] for r in rows),
        collapseEvents=sum(r['collapseEvents'] for r in rows),
        garments={n:dict(maxBaseline=max(r['garments'][n]['baseline'] for r in rows),
                         maxCandidate=max(r['garments'][n]['candidate'] for r in rows),
                         newPairs=sum(r['garments'][n]['newPairs'] for r in rows))
                  for n in q.PARTS[2:]})
    return rows,summary

def growth_stats(parts):
    out={}
    for n,v in parts.items():
        d=v['d']; active=np.any(d!=0,axis=1)
        out[n]={'changedVertices':int(active.sum()),
                'maxCorrectionMm':float(np.max(np.linalg.norm(d,axis=1))*1000),
                'meanCorrectionMm':float(np.mean(np.linalg.norm(d[active],axis=1))*1000) if active.any() else 0.}
    v=parts[q.PARTS[1]]
    ids=np.any(v['d']!=0,axis=1)
    q.require(np.any(ids), 'no anatomical correction')
    zero=state(parts,'solid',0,0)[1][q.PARTS[1]]
    for level in (1,6,12):
        _,a,b=state(parts,'solid',level,0)
        rms=lambda p:float(np.sqrt(np.mean(np.sum((p[ids]-zero[ids])**2,axis=1)))*1000)
        x,y=rms(a[q.PARTS[1]]),rms(b[q.PARTS[1]])
        out['level'+str(level)]={'baselineRmsMm':x,'candidateRmsMm':y,'ratio':y/x}
    return out

def geometric_normals(p,f,groups):
    a=area_vectors(p,f)
    sums=np.zeros((int(groups.max())+1,3),dtype=np.float64)
    for k in range(3): np.add.at(sums,groups[f[:,k]],a)
    n=sums[groups]
    return n/np.maximum(np.linalg.norm(n,axis=1,keepdims=True),1e-15)

def render_normals(parts,name,base,cand,levels,is_candidate):
    v=parts[name]; mats=v['mats']['neutral']
    normals=q.pose_normals(q.morph(v['n'],v['ch'],'solid',levels,'baseline',True),mats)
    if is_candidate:
        a=geometric_normals(base[name],v['f'],v['groups'])
        b=geometric_normals(cand[name],v['f'],v['groups'])
        normals=normals+b-a
        normals=normals/np.maximum(np.linalg.norm(normals,axis=1,keepdims=True),1e-15)
    q.require(np.isfinite(normals).all(),'render normals')
    return np.column_stack((normals[:,0],-normals[:,2],normals[:,1]))

def coords(p):
    return np.ascontiguousarray(np.column_stack((p[:,0],-p[:,2],p[:,1])),dtype=np.float32)

def make_scene(out,parts):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene=bpy.context.scene
    scene.world=bpy.data.worlds.new('BODYFORGE neutral studio')
    scene.world.color=(.045,.045,.045)
    def material(name,c):
        m=bpy.data.materials.new(name);m.diffuse_color=c;return m
    skinmat=material('Clay anatomy',(.64,.48,.35,1))
    clothmat=material('Cloth diagnostic',(.13,.21,.29,1))
    # Fixed neutral idle pose, solid build, all other zones at level 3.
    bg=3
    levels,base,cand=state(parts,'solid',0,bg)
    basis=posed(parts,base,'neutral')
    objects={}
    for profile,x in (('A baseline',-.44),('B deltoid',.44)):
        col=bpy.data.collections.new(profile);scene.collection.children.link(col)
        for name,v in parts.items():
            pos=coords(basis[name])
            mesh=bpy.data.meshes.new(profile+' '+name)
            mesh.from_pydata(pos.tolist(),[],v['f'].tolist());mesh.update()
            obj=bpy.data.objects.new(profile+' '+name,mesh);col.objects.link(obj)
            obj.location.x=x
            mesh.materials.append(clothmat if name.endswith(('Shirt','Shorts')) else skinmat)
            for poly in mesh.polygons: poly.use_smooth=True
            obj.shape_key_add(name='Basis',from_mix=False)
            keys=[]
            for key,delta,relief in [('Shoulder volume',v['v'],False),('Shoulder relief',v['r'],True),
                                     ('Deltoid art correction',v['d'],False)]:
                if key=='Deltoid art correction' and profile.startswith('A'):continue
                if not np.any(delta):continue
                local=np.einsum('nij,nj->ni',v['mats']['neutral'][:,:3,:3],delta)
                sk=obj.shape_key_add(name=key,from_mix=False)
                sk.data.foreach_set('co',(pos+coords(local)).ravel())
                sk.slider_min=0;sk.slider_max=1
                keys.append((sk,relief))
            for sk,relief in keys:
                for level in range(13):
                    t=level/12
                    sk.value=.35*t+.65*t*t if relief else t
                    sk.keyframe_insert(data_path='value',frame=level+1)
            obj['scope']='Fixed neutral-pose art prototype, not a rig or released asset.'
            objects[(profile,name)]=obj
    scene.frame_start=1;scene.frame_end=13
    for level in (0,1,6,12):scene.timeline_markers.new('Shoulder level '+str(level),frame=level+1)
    labels=[]
    def label(text,x,back=False):
        curve=bpy.data.curves.new(text+(' rear' if back else ''),'FONT')
        curve.body=text;curve.align_x='CENTER';curve.size=.038
        obj=bpy.data.objects.new(curve.name,curve);scene.collection.objects.link(obj)
        obj.location=(x,.25 if back else -.25,1.81)
        obj.rotation_euler=(math.pi/2,0,math.pi if back else 0)
        labels.append((obj,back))
    for back in (False,True):
        label('A  V39 basis',-.44,back)
        label('B  deltoid shape',.44,back)
    def camera(name,y):
        data=bpy.data.cameras.new(name);data.type='ORTHO';data.ortho_scale=1.94
        obj=bpy.data.objects.new(name,data);scene.collection.objects.link(obj)
        obj.location=(0,y,1.27)
        obj.rotation_euler=(Vector((0,0,1.27))-obj.location).to_track_quat('-Z','Y').to_euler()
        return obj
    front=camera('Front',-4);back=camera('Back',4)
    scene.render.engine='BLENDER_WORKBENCH'
    shading=scene.display.shading
    shading.light='STUDIO';shading.color_type='MATERIAL';shading.show_shadows=True
    shading.show_cavity=True;shading.cavity_type='BOTH';shading.background_type='WORLD'
    scene.render.resolution_x=1500;scene.render.resolution_y=1000;scene.render.resolution_percentage=100
    scene.render.image_settings.file_format='PNG'
    max_error=0.
    def prepare(level,shirt=False,rear=False):
        nonlocal max_error
        levels,a,b=state(parts,'solid',level,bg)
        a,b=posed(parts,a,'neutral'),posed(parts,b,'neutral')
        scene.frame_set(level+1)
        for (profile,name),obj in objects.items():
            is_candidate=profile.startswith('B')
            obj.data.normals_split_custom_set_from_vertices(render_normals(parts,name,a,b,levels,is_candidate).tolist())
            visible=not ((name.endswith('Shirt') and not shirt) or (name.endswith('TorsoSkin') and shirt))
            obj.hide_render=not visible;obj.hide_set(not visible)
        for obj,is_back in labels:obj.hide_render=is_back!=rear;obj.hide_set(is_back!=rear)
        scene.camera=back if rear else front
        bpy.context.view_layer.update()
        for (profile,name),obj in objects.items():
            # Hidden surfaces still have evaluated shape data; inspect all 8.
            dep=bpy.context.evaluated_depsgraph_get()
            mesh=obj.evaluated_get(dep).to_mesh()
            raw=np.empty(len(mesh.vertices)*3,np.float32);mesh.vertices.foreach_get('co',raw)
            expected=coords((b if profile.startswith('B') else a)[name])
            q.require(len(raw)==expected.size,'shape topology')
            max_error=max(max_error,float(np.max(abs(raw.reshape(-1,3)-expected))))
            obj.evaluated_get(dep).to_mesh_clear()
        q.require(max_error<2e-5,'Blender shape key parity')
    for level in (0,1,6,12):prepare(level)
    for level,shirt,rear,name in ((1,False,False,'level01-front'),(6,False,False,'level06-front'),
                                  (12,False,False,'level12-front'),(12,False,True,'level12-back'),
                                  (12,True,False,'level12-shirt')):
        prepare(level,shirt,rear);scene.render.filepath=str(out/(name+'.png'))
        bpy.ops.render.render(write_still=True)
    prepare(12)
    scene['scope']='BF-310 local deltoid art comparison: timeline frame 1..13 = shoulder levels 0..12.'
    scene['normal_note']='Custom normals set for saved level 12; diagnostic renders update normals per level.'
    # Select the candidate torso so the user can inspect its shape keys.
    obj=objects[('B deltoid',q.PARTS[1])]
    bpy.context.view_layer.objects.active=obj;obj.select_set(True)
    for screen in bpy.data.screens:
        for area in screen.areas:
            if area.type=='VIEW_3D':
                area.spaces.active.region_3d.view_perspective='CAMERA'
                area.spaces.active.shading.color_type='MATERIAL'
            elif area.type=='PROPERTIES':
                try: area.spaces.active.context='DATA'
                except TypeError: pass
    bpy.ops.wm.save_as_mainfile(filepath=str(out/'deltoid-review.blend'))
    return max_error

def main():
    start=time.monotonic()
    q.require('--' in sys.argv and len(sys.argv[sys.argv.index('--')+1:])==3,'MODEL FIELDS OUT')
    model,fields,out=map(lambda x:Path(x).resolve(),sys.argv[sys.argv.index('--')+1:])
    q.require(not out.exists(),'output exists')
    controls=q.verify_bvh_control()
    parts,rest_error=load_parts(model,fields)
    seams=seam_check(parts)
    growth=growth_stats(parts)
    rows,summary=evaluate(parts)
    passed=(summary['orientationReversals']==0 and summary['collapseEvents']==0 and
            all(v['newPairs']==0 for v in summary['garments'].values()))
    out.mkdir(parents=True,exist_ok=False)
    report=dict(status='GEOMETRY_PASS_ART_REVIEW_PENDING' if passed else 'GEOMETRY_REJECTED',
        scope='Local deltoid correction, fixed V6/V28 body, 3 sampled idle poses; no final V39 face/materials or hidden skin.',
        modelSha256=q.MODEL_SHA,fieldSha256=q.FIELD_SHA,scriptSha256=q.sha(Path(__file__).read_bytes()),
        auditReaderSha256=q.sha(Path(q.__file__).read_bytes()),
        amplitude=AMPLITUDE,lobes=LOBES,controls=controls,restSkinningMaxAbsErrorM=rest_error,
        seams=seams,growth=growth,summary=summary,rows=rows)
    (out/'receipt.json').write_text(json.dumps(report,indent=2,allow_nan=False),encoding='utf-8',newline='\n')
    print('DELTOID_MATRIX',json.dumps({k:v for k,v in report.items() if k!='rows'}),flush=True)
    q.require(passed,'candidate geometry rejected; see receipt')
    report['shapeKeyParityMaxAbsErrorM']=make_scene(out,parts)
    report['elapsedSeconds']=time.monotonic()-start
    (out/'receipt.json').write_text(json.dumps(report,indent=2,allow_nan=False),encoding='utf-8',newline='\n')
    print('DELTOID_SHAPE_REVIEW_DONE',str(out),'parity',report['shapeKeyParityMaxAbsErrorM'],flush=True)

if __name__=='__main__':main()
