"""BF-310: original chest, normal-only local experiment. Blender 5.2.

All original positions, record indices, topology and non-chest channels are retained.
The candidate is a sparse normal delta approximation, not a released asset.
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
d=importlib.import_module('author-regional-deltoid-shape-blender')
q=d.q
CHEST=('CHEST_VOLUME','CHEST_RELIEF')
CI=q.ZONES.index('chest')
DT=np.dtype([('index','<u4'),('values','<f4',(6,))])

def unit(v):
    l=np.linalg.norm(v.astype(np.float64),axis=1,keepdims=True)
    q.require(np.isfinite(v).all() and l.min()>1e-8,'invalid normals')
    return (v/l).astype(np.float32)

def angle(a,b):
    # atan2 is accurate for nearly equal normals.
    a,b=unit(a).astype(np.float64),unit(b).astype(np.float64)
    return np.degrees(np.arctan2(np.linalg.norm(np.cross(a,b),axis=1),
                                np.sum(a*b,axis=1)))

def levels(chest,bg):
    lv=[bg]*15;lv[CI]=chest;return lv

def geom(p,v):
    return d.geometric_normals(p,v['f'],v['groups'])

def patch_bytes(raw,parts,blend):
    # Existing BFZ4 layout is immutable; only six? No: only last three floats
    # (NORMAL.xyz) in the two chest channels are writable.
    n=int.from_bytes(raw[4:8],'little');off=8+n
    header=json.loads(raw[8:off]);out=bytearray(raw)
    for part in header['parts']:
        v=parts[part['name']]
        z=q.morph(v['p'],v['ch'],'solid',levels(0,0),'baseline')
        g0=geom(z,v)
        for c in part['channels']:
            if c['key'] not in CHEST:continue
            rec=np.frombuffer(out,dtype=DT,count=c['count'],offset=off+c['offset'])
            ids=rec['index']
            p=z.copy()
            p[ids]=(p[ids].astype(np.float64)+rec['values'][:,:3]).astype(np.float32)
            target=(geom(p,v)-g0)[ids]
            rec['values'][:,3:]=((1-blend)*rec['values'][:,3:]+blend*target).astype(np.float32)
    result=bytes(out)
    # Whole-buffer byte proof: restore the allowed 12-byte slices and require
    # exact equality to the original. No offsets, indices or positions changed.
    restored=bytearray(result);changed_records=0
    for part in header['parts']:
        for c in part['channels']:
            if c['key'] not in CHEST:continue
            at=off+c['offset']
            a=np.frombuffer(raw,dtype=DT,count=c['count'],offset=at)
            b=np.frombuffer(result,dtype=DT,count=c['count'],offset=at)
            changed_records+=int(np.count_nonzero(np.any(a['values'][:,3:]!=b['values'][:,3:],axis=1)))
            np.frombuffer(restored,dtype=DT,count=c['count'],offset=at)['values'][:,3:]=a['values'][:,3:]
    q.require(bytes(restored)==raw and changed_records>0,'non-normal bytes drift')
    return result,changed_records

def evaluate(parts,variants,builds):
    rows=[]
    for build in builds:
        for bg in (0,12):
            for l in range(13):
                lv=levels(l,bg);zlv=levels(0,bg)
                for name,v in parts.items():
                    ids=np.unique(np.concatenate([v['ch'][k][0] for k in CHEST]))
                    if not len(ids):continue
                    p=q.morph(v['p'],v['ch'],build,lv,'baseline')
                    z=q.morph(v['p'],v['ch'],build,zlv,'baseline')
                    n0=q.morph(v['n'],v['ch'],build,zlv,'baseline',True)
                    target=unit(n0+geom(p,v)-geom(z,v))
                    old=q.morph(v['n'],v['ch'],build,lv,'baseline',True)
                    row=dict(build=build,bg=bg,level=l,part=name,count=len(ids),
                             sourcePositionSha256=q.sha(p.tobytes()),metrics={})
                    for tag,fields in variants.items():
                        ch=fields[name][1]
                        pp=q.morph(v['p'],ch,build,lv,'baseline')
                        q.require(np.array_equal(p,pp),'position drift')
                        n=q.morph(v['n'],ch,build,lv,'baseline',True)
                        if l==0:q.require(np.array_equal(old,n),'zero level normal drift')
                        e=angle(n[ids],target[ids])
                        row['metrics'][tag]=dict(meanDeg=float(e.mean()),p95Deg=float(np.quantile(e,.95)),
                                                  maxDeg=float(e.max()))
                    rows.append(row)
        print('NORMAL_MATRIX_BUILD',build,len(rows),flush=True)
    return rows

def aggregate(rows):
    result={}
    for part in q.PARTS:
        group=[r for r in rows if r['part']==part and r['level']>0]
        if not group:continue
        result[part]={}
        for tag in group[0]['metrics']:
            result[part][tag]=dict(meanDeg=float(np.mean([r['metrics'][tag]['meanDeg'] for r in group])),
                    worstP95Deg=max(r['metrics'][tag]['p95Deg'] for r in group),
                    worstMaxDeg=max(r['metrics'][tag]['maxDeg'] for r in group))
    return result

def make_mesh(name,co,f,mat):
    mesh=bpy.data.meshes.new(name)
    mesh.from_pydata(d.coords(co).tolist(),[],f.tolist());mesh.update()
    obj=bpy.data.objects.new(name,mesh);bpy.context.scene.collection.objects.link(obj)
    mesh.materials.append(mat)
    for face in mesh.polygons:face.use_smooth=True
    return obj

def set_normals(obj,n):
    obj.data.normals_split_custom_set_from_vertices(d.coords(n).tolist())

def rendered_normal_data(obj):
    dep=bpy.context.evaluated_depsgraph_get();ev=obj.evaluated_get(dep);mesh=ev.to_mesh()
    p=np.empty(len(mesh.vertices)*3,np.float32);mesh.vertices.foreach_get('co',p)
    a=np.empty(len(mesh.corner_normals)*3,np.float32);mesh.corner_normals.foreach_get('vector',a)
    ev.to_mesh_clear()
    return p.reshape(-1,3),a.reshape(-1,3)

def shape_diagnostic(parts):
    # Same position and intended normals, but one mesh has active shape keys.
    # This diagnoses Blender's evaluation, not the Three.js runtime.
    bpy.ops.wm.read_factory_settings(use_empty=True)
    v=parts[q.PARTS[1]]
    mat=bpy.data.materials.new('Diagnostic')
    p0=q.morph(v['p'],v['ch'],'solid',levels(0,3),'baseline')
    p0=q.skin(p0,v['mats']['neutral'])
    obj=make_mesh('Active shape keys',p0,v['f'],mat)
    obj.shape_key_add(name='Basis',from_mix=False)
    keys=[]
    for k in CHEST:
        delta=d.dense(v['ch'],k,len(v['p']))
        delta=np.einsum('nij,nj->ni',v['mats']['neutral'][:,:3,:3],delta)
        sk=obj.shape_key_add(name=k,from_mix=False)
        sk.data.foreach_set('co',(d.coords(p0)+d.coords(delta)).ravel())
        keys.append(sk)
    rows=[]
    for l in (0,1,6,12):
        t=l/12;keys[0].value=t;keys[1].value=.35*t+.65*t*t
        bpy.context.view_layer.update()
        p=q.skin(q.morph(v['p'],v['ch'],'solid',levels(l,3),'baseline'),v['mats']['neutral'])
        n=q.pose_normals(q.morph(v['n'],v['ch'],'solid',levels(l,3),'baseline',True),v['mats']['neutral'])
        static=make_mesh('Static '+str(l),p,v['f'],mat)
        set_normals(static,n);set_normals(obj,n)
        bpy.context.view_layer.update()
        a,na=rendered_normal_data(static);b,nb=rendered_normal_data(obj)
        q.require(a.shape==b.shape and na.shape==nb.shape,'diagnostic topology')
        err=float(np.max(abs(a-b)));q.require(err<2e-6,'shape position parity')
        # Corner normal angle errors for chest-affected triangles only.
        ids=np.unique(np.concatenate([v['ch'][k][0] for k in CHEST]))
        mask=np.isin(v['f'].ravel(),ids)
        e=angle(na[mask],nb[mask])
        rows.append(dict(level=l,positionMaxAbsErrorM=err,cornerCount=int(mask.sum()),
                         meanDeg=float(e.mean()),p95Deg=float(np.quantile(e,.95)),maxDeg=float(e.max())))
        bpy.data.objects.remove(static,do_unlink=True)
    return rows

def render(out,parts,fields):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene=bpy.context.scene
    scene.world=bpy.data.worlds.new('Neutral studio');scene.world.color=(.045,.045,.045)
    def material(name,c):
        m=bpy.data.materials.new(name);m.diffuse_color=c;return m
    skinmat=material('Clay anatomy',(.64,.48,.35,1))
    clothmat=material('Cloth diagnostic',(.13,.21,.29,1))
    objs={}
    for tag,x in (('A original normals',-.44),('B revised normals',.44)):
        for name,v in parts.items():
            obj=make_mesh(tag+' '+name,v['p'],v['f'],clothmat if name.endswith(('Shirt','Shorts')) else skinmat)
            obj.location.x=x;objs[(tag,name)]=obj
        curve=bpy.data.curves.new(tag,'FONT');curve.body=tag;curve.align_x='CENTER';curve.size=.038
        label=bpy.data.objects.new(tag,curve);scene.collection.objects.link(label)
        label.location=(x,-.26,1.81);label.rotation_euler=(np.pi/2,0,0)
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
    def prepare(l,shirt=False,ob=False):
        lv=levels(l,3)
        for name,v in parts.items():
            p=q.skin(q.morph(v['p'],v['ch'],'solid',lv,'baseline'),v['mats']['neutral'])
            for tag in ('A original normals','B revised normals'):
                obj=objs[(tag,name)];ch=fields[name][1] if tag.startswith('B') else v['ch']
                n=q.pose_normals(q.morph(v['n'],ch,'solid',lv,'baseline',True),v['mats']['neutral'])
                obj.data.vertices.foreach_set('co',d.coords(p).ravel());obj.data.update()
                set_normals(obj,n)
                visible=not((name.endswith('Shirt') and not shirt) or (name.endswith('TorsoSkin') and shirt))
                obj.hide_render=not visible;obj.hide_set(not visible)
        scene.camera=oblique if ob else front;bpy.context.view_layer.update()
    for l,shirt,ob,name in ((0,False,False,'level00-front'),(1,False,False,'level01-front'),
                        (6,False,False,'level06-front'),(12,False,False,'level12-front'),
                        (12,False,True,'level12-oblique'),(12,True,False,'level12-shirt')):
        prepare(l,shirt,ob);scene.render.filepath=str(out/(name+'.png'));bpy.ops.render.render(write_still=True)
    prepare(12)
    scene['scope']='Original V28 geometry on both panels, normal-only comparison. Static level 12, other zones level 3.'
    for screen in bpy.data.screens:
        for area in screen.areas:
            if area.type=='VIEW_3D':
                area.spaces.active.region_3d.view_perspective='CAMERA';area.spaces.active.shading.color_type='MATERIAL'
    bpy.ops.wm.save_as_mainfile(filepath=str(out/'original-chest-normals.blend'))

def main():
    start=time.monotonic()
    q.require('--' in sys.argv and len(sys.argv[sys.argv.index('--')+1:])==3,'MODEL FIELD OUT')
    model,field,out=map(lambda x:Path(x).resolve(),sys.argv[sys.argv.index('--')+1:])
    q.require(not out.exists(),'output exists')
    raw=q.read_pinned(field,4678824,q.FIELD_SHA)
    parts,rest=d.load_parts(model,field)
    old=q.fields(raw);v50,c50=patch_bytes(raw,parts,.5);v100,c100=patch_bytes(raw,parts,1.)
    variants={'original':old,'half':q.fields(v50),'full':q.fields(v100)}
    train=evaluate(parts,variants,['solid'])
    train_agg=aggregate(train)
    target=q.PARTS[1]
    selected=min(('half','full'),key=lambda k:train_agg[target][k]['meanDeg'])
    print('TRAIN',selected,json.dumps(train_agg),flush=True)
    test=evaluate(parts,{'original':old,selected:variants[selected]},['lean','full'])
    test_agg=aggregate(test)
    diagnostic=shape_diagnostic(parts)
    print('HOLDOUT',json.dumps(test_agg),flush=True)
    print('SHAPE_DIAGNOSTIC',json.dumps(diagnostic),flush=True)
    out.mkdir(parents=True,exist_ok=False)
    patched=v50 if selected=='half' else v100
    # Candidate must improve the geometry-reference mean on held-out torso and
    # not increase its worst p95. Art review and runtime qualification separate.
    a,b=test_agg[target]['original'],test_agg[target][selected]
    passed=b['meanDeg']<a['meanDeg'] and b['worstP95Deg']<=a['worstP95Deg']
    report=dict(status='REFERENCE_PASS_ART_PENDING' if passed else 'REFERENCE_REJECTED',
        scope='Original V28 positions and indices unchanged, chest normal bytes only; offline geometric reference, not ground truth or Three.js validation',
        modelSha256=q.MODEL_SHA,fieldSha256=q.FIELD_SHA,scriptSha256=q.sha(Path(__file__).read_bytes()),
        dependencies={m.__name__:q.sha(Path(m.__file__).read_bytes()) for m in (d,q)},
        positionParity='byte-exact BFZ4 except CHEST_VOLUME/RELIEF NORMAL.xyz; evaluated positions equal',
        selected=selected,changedRecords=c50 if selected=='half' else c100,candidateSha256=q.sha(patched),
        restSkinningMaxAbsErrorM=rest,training=train_agg,holdout=test_agg,shapeDiagnostic=diagnostic,rows=train+test)
    def save(): (out/'receipt.json').write_text(json.dumps(report,indent=2,allow_nan=False),encoding='utf-8',newline='\n')
    save()
    # Do not publish even if the reference criterion passes. Preserve review
    # bytes locally to support actual A/B and possible rejection by the artist.
    (out/'chest-normal-candidate.bin').write_bytes(patched)
    render(out,parts,variants[selected])
    report['elapsedSeconds']=time.monotonic()-start;save()
    print('NORMAL_REVIEW_DONE',report['status'],len(report['rows']),selected,str(out),flush=True)
if __name__=='__main__':main()
