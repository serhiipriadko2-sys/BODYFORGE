"""Independent BF-310 Blender clearance review for the pinned V6/V28 basis.

Run: blender --background --factory-startup --python-exit-code 1 --python
  scripts/verify-regional-posed-clearance-blender.py -- MODEL.glb FIELDS.bin OUTPUT_DIR

Read only inputs. Local review artifacts only; never export production assets.
This reproduces the paid morph fields and the bounded V7+ idle skeleton envelope,
not the final V39 facial/material corrections or unseen skin under shorts.
"""
import bpy
import hashlib
import json
import math
import struct
import sys
import time
from pathlib import Path
import numpy as np
from mathutils import Matrix, Quaternion, Vector
from mathutils.bvhtree import BVHTree

MODEL_SHA = '7dc94d5c9755fc6152c20120296d4a2213c18e59b2c970d658b4ef20e8247fa1'
FIELD_SHA = 'dc021c9671a4e89cbdd8f2444a9a3a718b8686adc5a1cb0414affec77d38ca27'
ZONES = 'shoulders biceps triceps forearms chest abs obliques quads hamstrings glutes calves traps lats midback lowerback'.split()
PARTS = ['BF_Foundation_' + s for s in ('Skin','TorsoSkin','Shorts','Shirt')]
KEYS = ['BUILD_LEAN','BUILD_SOLID','BUILD_FULL'] + [z.upper()+'_'+suffix for z in ZONES for suffix in ('VOLUME','RELIEF')]
POSES = {'neutral':(0,0,0,0), 'inhale_left':(1,-1,-1,-1), 'inhale_right':(1,1,1,1)}
BUILDS = ['lean','solid','full']

def sha(b): return hashlib.sha256(b).hexdigest()
def require(value, message):
    if not value: raise ValueError(message)
def read_pinned(path, size, digest):
    b = path.read_bytes()
    require(len(b)==size and sha(b)==digest, 'Input pin mismatch: '+path.name)
    return b

def load_glb(blob):
    magic, version, size, jlen, jtype = struct.unpack_from('<5I',blob)
    require((magic,version,size,jtype)==(0x46546c67,2,len(blob),0x4e4f534a),'GLB header')
    doc = json.loads(blob[20:20+jlen])
    blen,btype=struct.unpack_from('<2I',blob,20+jlen)
    require(btype==0x004e4942 and 28+jlen+blen==len(blob),'GLB BIN chunk')
    raw=memoryview(blob)[28+jlen:]
    def accessor(i):
        a=doc['accessors'][i]; v=doc['bufferViews'][a['bufferView']]
        dtypes={5121:'u1',5123:'<u2',5125:'<u4',5126:'<f4'}
        arity={'SCALAR':1,'VEC2':2,'VEC3':3,'VEC4':4,'MAT4':16}[a['type']]
        dtype=np.dtype(dtypes[a['componentType']])
        offset=v.get('byteOffset',0)+a.get('byteOffset',0)
        stride=v.get('byteStride',arity*dtype.itemsize)
        size=(a['count']-1)*stride+arity*dtype.itemsize
        require(not a.get('sparse') and v['buffer']==0 and stride>=arity*dtype.itemsize and
                0<=a.get('byteOffset',0)<=v['byteLength']-size and offset+size<=len(raw),'GLB accessor')
        out=np.ndarray((a['count'],arity),dtype=dtype,buffer=raw,offset=offset,strides=(stride,dtype.itemsize)).copy()
        if a.get('normalized'):
            require(dtype.kind=='u','Unexpected signed normalized accessor')
            out=out.astype(np.float64)/np.iinfo(dtype).max
        return out
    return doc,accessor

def fields(blob):
    require(blob[:4]==b'BFZ4','Field magic')
    n=struct.unpack_from('<I',blob,4)[0]
    require(n>0 and n%4==0 and 8+n<=len(blob),'Field header')
    header=json.loads(blob[8:8+n]); data=memoryview(blob)[8+n:]
    require(header['version']==1 and header['recordBytes']==28 and header['keys']==KEYS,'Field schema')
    parts={}; offset=0
    dt=np.dtype([('index','<u4'),('values','<f4',(6,))])
    for part in header['parts']:
        name=part['name']; require(name in PARTS and name not in parts,'Field part')
        ch={}
        for i,c in enumerate(part['channels']):
            require(c['key']==KEYS[i] and c['offset']==offset and c['count']>=0 and offset+28*c['count']<=len(data),'Field range')
            records=np.frombuffer(data,dtype=dt,count=c['count'],offset=offset)
            ids=records['index'].astype(np.int64); delta=records['values'].copy()
            require(np.all(ids<part['vertices']) and np.all(np.diff(ids)>0) and np.isfinite(delta).all() and
                    np.all(abs(delta[:,:3])<=.22) and np.all(abs(delta[:,3:])<=2.1),'Field records')
            ch[c['key']]=(ids,delta); offset+=28*c['count']
        require(list(ch)==KEYS,'Field channels')
        parts[name]=(part,ch)
    require(offset==len(data) and set(parts)==set(PARTS),'Field payload')
    return parts

def scene_matrices(doc,angles=None):
    nodes=doc['nodes']; parents={}
    for i,n in enumerate(nodes):
        for c in n.get('children',[]):
            require(c not in parents,'Multiple parents')
            parents[c]=i
    def local(i, q=None):
        n=nodes[i]
        require('matrix' not in n,'Unexpected matrix node')
        x,y,z,w=n.get('rotation',[0,0,0,1])
        return Matrix.LocRotScale(Vector(n.get('translation',[0,0,0])),q if q is not None else Quaternion((w,x,y,z)),Vector(n.get('scale',[1,1,1])))
    def build(overrides):
        world={}
        def resolve(i):
            if i not in world:
                lm=local(i,overrides.get(i)); world[i]=resolve(parents[i])@lm if i in parents else lm
            return world[i]
        for i in range(len(nodes)): resolve(i)
        return world
    rest=build({})
    if angles is None: return rest
    breath,lean,yaw,tilt=angles; arm=math.radians(6)
    offsets={'upperarm_L':(0,0,-arm+.006*breath),'upperarm_R':(0,0,arm-.006*breath),
             'spine':(.003*breath,.002*lean,.0025*lean),'chest':(-.008*breath,0,.002*lean),
             'neck':(.003*tilt,.012*yaw,-.003*lean),'head':(.004*tilt,.012*yaw,-.002*lean)}
    overrides={}
    for i,n in enumerate(nodes):
        if n.get('name') not in offsets: continue
        x,y,z,w=n['rotation']; q=Quaternion((w,x,y,z))
        inv=rest[i].to_quaternion().inverted()
        for axis,angle in zip(((1,0,0),(0,1,0),(0,0,1)),offsets[n['name']]):
            q=q@Quaternion(inv@Vector(axis),angle)
        overrides[i]=q.normalized()
    require(len(overrides)==6,'Idle rig joints')
    return build(overrides)

def regularize(p,joints,weights,head,bones):
    t=np.clip((p[:,1].astype(np.float64)-1.425)/.055,0,1)
    t=t*t*t*(10+t*(-15+6*t))
    mask=t>0
    j=joints.copy(); w=weights.astype(np.float64).copy()
    ids=np.flatnonzero(mask); a=np.zeros((len(ids),bones))
    for k in range(4): np.add.at(a,(np.arange(len(ids)),j[ids,k]),w[ids,k]*(1-t[ids]))
    a[:,head]+=t[ids]
    top=np.argsort(-a,axis=1,kind='stable')[:,:4]
    vals=np.take_along_axis(a,top,axis=1)
    j[ids]=top; w[ids]=vals/vals.sum(axis=1,keepdims=True)
    return j,w.astype(np.float32)

def channel_weights(build,levels,profile):
    weights={k:float(k=='BUILD_'+build.upper()) for k in KEYS[:3]}
    for z,level in zip(ZONES,levels):
        t=level/12
        if profile=='early': t=t+.6*t*(1-t)
        weights[z.upper()+'_VOLUME']=t
        weights[z.upper()+'_RELIEF']=.35*t+.65*t*t
    return weights

def morph(values,ch,build,levels,profile,normals=False):
    weights=channel_weights(build,levels,profile)
    out=values.copy()
    for k in KEYS:
        ids,d=ch[k]; w=weights[k]
        if w:
            delta=d[:,3:] if normals else d[:,:3]
            out[ids]=(out[ids].astype(np.float64)+w*delta.astype(np.float64)).astype(np.float32)
    require(np.isfinite(out).all(),'Nonfinite morph')
    if normals:
        length=np.linalg.norm(out.astype(np.float64),axis=1)
        require(np.min(length)>1e-6,'Zero-length morphed normal')
        out=(out/length[:,None]).astype(np.float32)
    return out

def pose_normals(n,mats):
    v=np.einsum('nij,nj->ni',mats[:,:3,:3],n)
    length=np.linalg.norm(v,axis=1)
    require(np.isfinite(v).all() and np.min(length)>1e-6,'Invalid posed normals')
    return v/length[:,None]

def skin(p,mats):
    return np.einsum('nij,nj->ni',mats[:,:3,:3],p)+mats[:,:3,3]

def tree(p,faces):
    return BVHTree.FromPolygons(p.tolist(),faces.tolist(),all_triangles=True,epsilon=0.0)

def verify_bvh_control():
    f=np.array([[0,1,2]])
    a=tree(np.array([[-1,-1,0],[1,-1,0],[0,1,0]]),f)
    crossing=tree(np.array([[0,0,-1],[0,0,1],[0,.5,0]]),f)
    distant=tree(np.array([[0,0,2],[0,1,2],[1,0,2]]),f)
    require(len(a.overlap(crossing))==1 and not a.overlap(distant),'BVH positive/negative controls failed')
    return {'knownIntersection':1,'knownSeparation':0}

def clearance(t,p,faces):
    other=tree(p,faces); pairs=t.overlap(other)
    distances=[]
    for v in p:
        q,normal,index,d=t.find_nearest(Vector(v))
        if q is not None: distances.append(d)
    require(len(distances)==len(p),'Missing nearest surface')
    d=np.array(distances)*1000
    return {'pairs':len(pairs),'garmentTriangles':len({b for a,b in pairs}),
            'nearestMmMin':float(d.min()),'nearestMmP05':float(np.quantile(d,.05)),
            'verticesWithin1mm':int(np.count_nonzero(d<1))}, {b for a,b in pairs}

def make_scene(out,examples,parts):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene=bpy.context.scene
    def material(name,color):
        mat=bpy.data.materials.new(name); mat.diffuse_color=color; return mat
    skinmat=material('Anatomy clay',(.64,.48,.35,1))
    clothmat=material('Garment slate',(.15,.23,.30,1))
    red=material('Intersecting garment triangles',(.92,.10,.08,1))
    garment_visibility=[]
    for profile,x,geometry,normal_data,collisions in examples:
        col=bpy.data.collections.new(profile); scene.collection.children.link(col)
        for name in PARTS:
            p=geometry[name]; f=parts[name]['faces']
            # glTF Y-up -> Blender Z-up; coordinates remain in model metres.
            coords=np.column_stack((p[:,0]+x,-p[:,2],p[:,1]))
            mesh=bpy.data.meshes.new(profile+'_'+name)
            mesh.from_pydata(coords.tolist(),[],f.tolist()); mesh.update()
            obj=bpy.data.objects.new(profile+'_'+name,mesh); col.objects.link(obj)
            is_cloth=name.endswith(('Shorts','Shirt'))
            mesh.materials.append(clothmat if is_cloth else skinmat)
            if is_cloth: mesh.materials.append(red)
            for poly in mesh.polygons:
                poly.use_smooth=True
                if poly.index in collisions.get(name,set()): poly.material_index=1
            n=normal_data[name]
            blender_n=np.column_stack((n[:,0],-n[:,2],n[:,1]))
            mesh.normals_split_custom_set_from_vertices(blender_n.tolist())
            if name.endswith('Shirt'):
                obj.hide_render=True; obj.hide_set(True); garment_visibility.append((obj,True))
            elif name.endswith('TorsoSkin'):
                garment_visibility.append((obj,False))
            obj['scope']='Pinned V6/V28 paid geometry only; shirt can be shown for garment inspection.'
    labels=[]
    def label(text,x,back=False):
        curve=bpy.data.curves.new(text,'FONT'); curve.body=text; curve.align_x='CENTER';curve.size=.043
        obj=bpy.data.objects.new(text+(' rear' if back else ' front'),curve);scene.collection.objects.link(obj)
        obj.location=(x,.20 if back else -.20,1.77);obj.rotation_euler=(math.pi/2,0,math.pi if back else 0)
        obj.hide_render=back;obj.hide_set(back);labels.append((obj,back))
    for back in (False,True):
        label('A  V39 basis',-.50,back);label('B  early-growth candidate',.50,back)
    def camera(name,y):
        data=bpy.data.cameras.new(name);data.type='ORTHO';data.ortho_scale=2.40
        obj=bpy.data.objects.new(name,data);scene.collection.objects.link(obj)
        obj.location=(0,y,.93);obj.rotation_euler=(Vector((0,0,.93))-obj.location).to_track_quat('-Z','Y').to_euler()
        return obj
    front=camera('Front',-4);back=camera('Back',4)
    scene.render.engine='BLENDER_WORKBENCH'
    scene.display.shading.light='STUDIO';scene.display.shading.color_type='MATERIAL'
    scene.display.shading.show_shadows=True;scene.display.shading.show_cavity=True
    scene.display.shading.cavity_type='BOTH';scene.display.shading.background_type='WORLD'
    scene.world=bpy.data.worlds.new('BF review world')
    scene.world.color=(.055,.055,.055)
    scene.render.resolution_x=1500;scene.render.resolution_y=1200;scene.render.resolution_percentage=100
    scene.render.image_settings.file_format='PNG'
    scene.camera=front
    scene['scope']='Local BF-310 anatomical clay comparison: solid build, all zones level 6, neutral idle. Not final V39 head or materials.'
    # Save the editable scene before optional rendering. No external files packed.
    for screen in bpy.data.screens:
        for area in screen.areas:
            if area.type=='VIEW_3D':
                area.spaces.active.region_3d.view_perspective='CAMERA'
                area.spaces.active.shading.color_type='MATERIAL'
    bpy.ops.wm.save_as_mainfile(filepath=str(out/'review.blend'))
    for cam,view in ((front,'front'),(back,'back'),(front,'shirt')):
        scene.camera=cam
        for obj,is_back in labels: obj.hide_render=is_back!=(view=='back')
        for obj,is_shirt in garment_visibility: obj.hide_render=is_shirt!=(view=='shirt')
        scene.render.filepath=str(out/('review-'+view+'.png'))
        bpy.ops.render.render(write_still=True)

def main():
    start=time.monotonic(); controls=verify_bvh_control()
    require('--' in sys.argv and len(sys.argv[sys.argv.index('--')+1:])==3,'Expected MODEL FIELDS OUT')
    model,packed,out=map(lambda x:Path(x).resolve(),sys.argv[sys.argv.index('--')+1:])
    require(not out.exists(),'Output already exists')
    raw=read_pinned(model,14719772,MODEL_SHA); field_raw=read_pinned(packed,4678824,FIELD_SHA)
    doc,acc=load_glb(raw); fs=fields(field_raw)
    require(len(doc['skins'])==1 and len(doc['skins'][0]['joints'])==19,'Skin rig')
    ids=doc['skins'][0]['joints']; names=[doc['nodes'][i]['name'] for i in ids]; head=names.index('head')
    ibm=acc(doc['skins'][0]['inverseBindMatrices']).reshape(-1,4,4).transpose(0,2,1)
    rest=scene_matrices(doc)
    def matrices(world): return np.array([np.array(world[i]) for i in ids],dtype=np.float64)@ibm
    rest_m=matrices(rest); posed={k:matrices(scene_matrices(doc,v)) for k,v in POSES.items()}
    parts={}; rest_error=0
    for name in PARTS:
        node=next(n for n in doc['nodes'] if n.get('name')==name)
        require(node.get('skin')==0,'Unexpected mesh skin')
        pr=doc['meshes'][node['mesh']]['primitives'][0]; attrs=pr['attributes']
        p=acc(attrs['POSITION']); normals=acc(attrs['NORMAL']); joints=acc(attrs['JOINTS_0']).astype(np.int64);w=acc(attrs['WEIGHTS_0'])
        require(normals.shape==p.shape and np.isfinite(normals).all(),'Normal accessor')
        f=acc(pr['indices']).reshape(-1,3)
        part,ch=fs[name]
        require(len(p)==part['vertices'] and sha(p.tobytes())==part['positionSha256'] and
                np.max(joints)<19 and np.isfinite(w).all() and np.max(abs(w.sum(axis=1)-1))<2e-5 and
                np.max(f)<len(p),'Mesh pin or skin weights')
        j,w=regularize(p,joints,w,head,19)
        blend=lambda m: np.einsum('nk,nkij->nij',w,m[j])
        rest_error=max(rest_error,float(np.max(abs(skin(p,blend(rest_m))-p))))
        parts[name]={'p':p,'normals':normals,'ch':ch,'faces':f,'pose':{k:blend(m) for k,m in posed.items()}}
    require(rest_error<2e-5,'Rest skinning parity failed')
    scenarios={'zero':[0]*15,'all1':[1]*15,'all6':[6]*15,'max':[12]*15,
               'upper6':[6 if z not in ['quads','hamstrings','glutes','calves'] else 0 for z in ZONES],
               'lower6':[6 if z in ['quads','hamstrings','glutes','calves'] else 0 for z in ZONES],
               'shoulders1':[1 if z=='shoulders' else 0 for z in ZONES]}
    rows=[]; examples=[]
    for build in BUILDS:
        for scenario,levels in scenarios.items():
            for profile in (['baseline'] if scenario in ('zero','max') else ['baseline','early']):
                rest_pos={n:morph(v['p'],v['ch'],build,levels,profile) for n,v in parts.items()}
                for pose in POSES:
                    g={n:skin(rest_pos[n],v['pose'][pose]) for n,v in parts.items()}
                    body=np.concatenate([g[n] for n in PARTS[:2]])
                    faces=np.concatenate([parts[PARTS[0]]['faces'],parts[PARTS[1]]['faces']+len(g[PARTS[0]])])
                    bt=tree(body,faces)
                    result={};hits={}
                    for n in PARTS[2:]: result[n],hits[n]=clearance(bt,g[n],parts[n]['faces'])
                    rows.append({'build':build,'scenario':scenario,'profile':profile,'pose':pose,'garments':result})
                    if build=='solid' and scenario=='all6' and pose=='neutral':
                        ns={n:pose_normals(morph(v['normals'],v['ch'],build,levels,profile,True),v['pose'][pose]) for n,v in parts.items()}
                        examples.append((profile,-.50 if profile=='baseline' else .50,g,ns,hits))
        print('BF310_BLENDER_BUILD_DONE',build, 'states',len(rows),flush=True)
    require(len(rows)==108 and len(examples)==2,'Incomplete matrix')
    index={(r['build'],r['scenario'],r['pose'],r['profile']):r for r in rows}
    summary={}
    for n in PARTS[2:]:
        base=[r['garments'][n]['pairs'] for r in rows if r['profile']=='baseline']
        early=[r['garments'][n]['pairs'] for r in rows if r['profile']=='early']
        changes=[r['garments'][n]['pairs']-index[(r['build'],r['scenario'],r['pose'],'baseline')]['garments'][n]['pairs'] for r in rows if r['profile']=='early']
        summary[n]={'baselineMaxPairs':max(base),'earlyMaxPairs':max(early),'matchedCases':len(changes),
                    'worsePairCountCases':sum(c>0 for c in changes),'maxPairIncrease':max(changes),
                    'zeroPairStates':sum(r['garments'][n]['pairs']==0 for r in rows)}
    out.mkdir(parents=True,exist_ok=False)
    receipt={'status':'MEASURED_NOT_RELEASE_GATE','scope':'V6 rest mesh and V28 paid fields; V7+ idle skeleton; visible body against both garments. No hidden skin, face corrections, dynamic cloth, visual acceptance or full envelope proof.',
             'controls':controls,'blender':bpy.app.version_string,'modelSha256':MODEL_SHA,'fieldSha256':FIELD_SHA,'scriptSha256':sha(Path(__file__).read_bytes()),
             'restSkinningMaxAbsErrorM':rest_error,'states':len(rows),'vertices':sum(len(v['p']) for v in parts.values()),
             'triangles':sum(len(v['faces']) for v in parts.values()),'summary':summary,'rows':rows,'elapsedSeconds':time.monotonic()-start}
    (out/'receipt.json').write_text(json.dumps(receipt,indent=2,allow_nan=False),encoding='utf-8')
    print('BF310_BLENDER_MATRIX',json.dumps({k:v for k,v in receipt.items() if k!='rows'}),flush=True)
    make_scene(out,examples,parts)
    print('BF310_BLENDER_REVIEW_DONE',str(out),flush=True)

if __name__=='__main__': main()
