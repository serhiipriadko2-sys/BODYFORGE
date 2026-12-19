"""Static proportions and garment follow-through on the local V11.
Run from the repository root with Blender 5.2, --factory-startup --disable-autoexec.
The master contains the private reference image, so keep it outside Git.
"""
import bpy, numpy as np, json, hashlib, math
from mathutils import Vector, Quaternion
from mathutils.bvhtree import BVHTree
from mathutils.kdtree import KDTree
from pathlib import Path
from collections import defaultdict
root=Path.cwd()/'.bodyforge-qa/reference-canon'
sha=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
def load(p):
    bpy.ops.wm.open_mainfile(filepath=str(p),load_ui=False,use_scripts=False)
    return [bpy.data.objects['BF_Reference_'+n+'_DRAFT'] for n in ('FullBody','ShortTrunks','Rig')]
def tri(o):
    o.data.calc_loop_triangles()
    return np.array([t.vertices[:] for t in o.data.loop_triangles])
def tree(p,f):return BVHTree.FromPolygons(p.tolist(),f.tolist(),all_triangles=True)
def pairs(p,f):
    t=tree(p,f)
    return {(a,b) for a,b in t.overlap(t) if a<b and not np.any(f[a,:,None]==f[b,None,:])}
def normals(p,f):
    return np.cross(p[f[:,1]]-p[f[:,0]],p[f[:,2]]-p[f[:,0]])
def coords(k):
    p=np.empty(len(k.data)*3,np.float32);k.data.foreach_get('co',p);return p.reshape(-1,3)
def ev(o):
    e=o.evaluated_get(bpy.context.evaluated_depsgraph_get());m=e.to_mesh();a=np.empty(3*len(m.vertices),np.float32)
    m.vertices.foreach_get('co',a);e.to_mesh_clear();M=np.array(e.matrix_world)
    return a.reshape(-1,3)@M[:3,:3].T+M[:3,3]
def accessories():
    hd=F[P[F,2].min(1)>1.45]
    t=tree(ev(o),hd)
    return {m.name:set(t.overlap(tree(ev(m),tri(m)))) for m in bpy.data.objects if m.type=='MESH' and m.parent_bone=='head'}

def weights(o):
    w=np.zeros((len(o.data.vertices),len(o.vertex_groups)),np.float32)
    for v in o.data.vertices:
        for g in v.groups:w[v.index,g.group]=g.weight
    return w
def pose(p,fr):
    bpy.context.scene.frame_set(fr);head=rig.pose.bones['head']
    head.rotation_mode='QUATERNION';rot=head.bone.matrix_local.to_quaternion().inverted()
    head.rotation_quaternion=Quaternion(rot@Vector((0,0,1)),math.radians(p[0]))@Quaternion(rot@Vector((1,0,0)),math.radians(p[1]))@Quaternion(rot@Vector((0,1,0)),math.radians(p[2]))
    bpy.context.view_layer.update()
def quality(p,f):
    e=p[f]-p[np.roll(f,1,axis=1)]
    a=np.linalg.norm(normals(p,f),axis=1)
    return a/2,2*np.sqrt(3)*a/np.sum(e*e,axis=(1,2))
def digest(x):return hashlib.sha256(x).hexdigest()
def invariant(m):
    return (digest(tri(m).tobytes()),[digest(np.asarray([v.uv[:] for v in l.data],np.float32).tobytes()) for l in m.data.uv_layers],
    [x.name for x in m.data.materials],[(k.name,digest((coords(k)-coords(k.relative_key)).tobytes())) for k in m.data.shape_keys.key_blocks],
    sorted((d.data_path,d.driver.expression) for d in m.data.shape_keys.animation_data.drivers))
def meta():
    return (invariant(o),invariant(c),weights(c).tobytes(),coords(c.data.shape_keys.key_blocks[0]).tobytes(),
    [(b.name,b.parent.name if b.parent else None,np.array(b.matrix_local).tobytes()) for b in rig.data.bones],
    {i.name:digest(bytes(i.packed_file.data)) for i in bpy.data.images if i.packed_file},
    {m.name:(m.parent_bone,np.array([v.co[:] for v in m.data.vertices]).tobytes()) for m in bpy.data.objects if m.type=='MESH' and m.parent_bone})
import struct
out=root/'reference-physique-run02';GLB=out/'reference-body-physique-tint.glb'
o,c,rig=load(out/'BODYFORGE_REFERENCE_PHYSIQUE.blend')
assert sha(out/'BODYFORGE_REFERENCE_PHYSIQUE.blend')=='e475c03c13c20ab65b13147c79648c687441d07e9f1e94a5e461f5e027c73e72'

PREV=root/'reference-clearance-run01/reference-body-clearance.glb'

assert sha(GLB)=='efcc34790ead08f1f4704bcbb6d442c1a26d306e0a9ad4768ec1715427263207'

base=coords(o.data.shape_keys.key_blocks[0])
F=tri(o);CF=tri(c)
ctrl=bpy.data.objects['BF_REFERENCE_LEVELS_0_TO_12']
zones='shoulders biceps triceps forearms chest abs obliques quads hamstrings glutes calves traps lats midback lowerback'.split()
pose([0,0,0],1)
def fade(t):
    t=np.clip(t,0,1)
    return t*t*(3-2*t)
def g(t):return np.exp(-t*t)

old={k.name:coords(k) for k in o.data.shape_keys.key_blocks}
sourceW=weights(o);sourceMeta=meta()
P=base
beforeCloth=coords(c.data.shape_keys.key_blocks[0])

def silhouette():
    for obj in [o,c]:
        keys=obj.data.shape_keys.key_blocks
        x,y,z=coords(keys[0]).T*1000
        u=abs(x);side=np.sign(x)
        gate=fade((z-814)/110)*fade((1040-z)/94)*fade((265-u)/55)
        taper=1-.109*gate
        for k in keys:
            p=coords(k)
            p[:,0]*=taper
            if obj==c:
                edge=fade((z-831)/107)
                p[:,2]+=edge*(.010+.003*fade((u-50)/98))
                p[:,0]*=1-.012*fade((z-898)/36)
                p[:,1]+=.007*edge*fade((y-10)/50)
                p[:,1]-=.0035*edge*fade((-y-60)/64)
            else:
                p[:,0]+=.002*side*g((z-964)/20)*fade((u-88)/47)*fade((207-u)/46)
                # Widen the clavicular attachment and restore the lateral head of the deltoid.
                arm=fade((u-139)/72)*fade((z-1212)/55)*fade((1405-z)/75)
                p[:,2]+=.008*arm
                p[:,1]+=.0028*fade((y-14)/45)*g(u/18)*g((z-1170)/150)
                if k.name=='SHOULDERS_RELIEF':
                    p[:,1]-=.009*arm*g((z-1295)/50)*fade((-y+12)/57)
                    p[:,0]+=.005*arm*side*g((z-1295)/49)
                elif k.name=='CHEST_RELIEF':
                    p[:,1]+=.005*fade((-y-61)/28)*g((u-147+.55*(z-1280))/15)*g((z-1296)/61)
                elif k.name=='MIDBACK_RELIEF':
                    p[:,1]+=.006*fade((y-30)/53)*g((u-109+.6*(z-1281))/38)*g((z-1269)/29)
                elif k.name=='QUADS_RELIEF':
                    p[:,1]+=.004*fade((-y-17)/52)*g((u-148-.3*(z-594))/19)*g((z-615)/62)
            if obj==o:
                fixed=(z<180)|(z>1430)
                p[fixed]=old[k.name][fixed]
            k.data.foreach_set('co',p.ravel())
        obj.data.update()
    bpy.context.view_layer.update()

def adjust():
    bpy.context.view_layer.update()
    x,y,z=base.T*1000
    u=abs(x);sg=np.sign(x)
    # Target the rib envelope in view space without modifying the skeleton.
    p=ev(o)*1000
    a,b,h=abs(p[:,0]),p[:,1],p[:,2]
    rib=fade((a-72)/66)*fade((205-a)/44)*g((h-1191)/75)
    cap=fade((u-193)/50)*g((z-1332)/48)*fade((1394-z)/32)
    # Maintain the V12 calf at maximum. Add a baseline medial/lateral gastroc bell.
    axis=126+.13*(491-z)
    calf=np.tanh((u-axis)/30)*g((z-367)/72)*fade((z-210)/72)*fade((485-z)/66)*fade((u-12)/32)
    # Give elbow-side forearm and brachioradialis a longer tapered transition.
    arm=np.tanh((u-(285+.44*(1105-z)))/22)*g((z-1089)/60)*fade((u-195)/54)*fade((1168-z)/58)*fade((z-911)/80)
    for k in o.data.shape_keys.key_blocks:
        v=coords(k)
        change=-10*(rib*fade((z-995)/80))-5.6*cap+6.5*calf+4.8*arm
        if k.name=='LATS_VOLUME':change+=9.5*(rib*fade((z-995)/80))
        if k.name=='SHOULDERS_VOLUME':change+=5.6*cap
        if k.name=='CALVES_VOLUME':change-=5.9*calf
        if k.name=='FOREARMS_VOLUME':change+=4*arm
        v[:,0]+=.001*sg*change
        fixed=(z<=945)&(z>=485)|(z>=1400)|(z<=200)
        v[fixed]=coords(k)[fixed]
        k.data.foreach_set('co',v.ravel())
    o.data.update();bpy.context.view_layer.update()

import sys
proportions = '--' in sys.argv and 'proportions' in sys.argv[sys.argv.index('--')+1:]
silhouette()
if proportions:
    adjust()

new={k.name:coords(k) for k in o.data.shape_keys.key_blocks}
updated=meta()
assert sourceMeta[4:]==updated[4:] and sourceMeta[2]==updated[2]
for i in (0,1):
    assert sourceMeta[i][:3]==updated[i][:3] and sourceMeta[i][4]==updated[i][4]
assert np.array_equal(weights(o),sourceW)
guard=(base[:,2]<.18)|(base[:,2]>1.43)
assert all(np.array_equal(old[n][guard],new[n][guard]) for n in new)
afterCloth=coords(c.data.shape_keys.key_blocks[0])
assert np.array_equal(beforeCloth[beforeCloth[:,2]<.814],afterCloth[beforeCloth[:,2]<.814])
contacts={n:len(a) for n,a in accessories().items()}
# Static levels only. Keep the V9 rig and existing game progression coefficients.
reference=[]
for fr in range(1,14):
    pose([0,0,0],fr)
    reference.append(ev(o))
pose([0,0,0],1)
states=[[i]*15 for i in range(13)]+[[lv if j==k else 0 for j in range(15)] for k in range(15) for lv in range(1,13)]
rng=np.random.default_rng(6121649 if proportions else 6121648)
states+=rng.integers(0,13,(64,15)).tolist()
states+=[[lv]*15 for lv in (.5,2.75,4.25,5.5,6.25,8.75,9.5,11.75)]
# Store only an isolated candidate. Reopen before measuring.
from tempfile import mkdtemp
final=Path(mkdtemp(dir=root,prefix='reference-proportions-' if proportions else 'reference-silhouette-'))
print('SILHOUETTE',final,flush=True)
blend=final/('BODYFORGE_REFERENCE_PROPORTIONS.blend' if proportions else 'BODYFORGE_REFERENCE_SILHOUETTE.blend')
bpy.context.scene['visual_acceptance']='Static visual candidate. Human review pending.'
pose([0,0,0],13)
bpy.ops.wm.save_as_mainfile(filepath=str(blend))
o,c,rig=load(blend)
assert updated==meta() and np.array_equal(weights(o),sourceW)
assert all(np.array_equal(new[k.name],coords(k)) for k in o.data.shape_keys.key_blocks)
ctrl=bpy.data.objects['BF_REFERENCE_LEVELS_0_TO_12']
ctrl.animation_data_clear()
results=[];failures=[]
affected=F[np.any(np.any(np.stack([np.any(new[n]!=old[n],axis=1) for n in new]),axis=0)[F],axis=1)]
for i,levels in enumerate(states):
    for z,val in zip(zones,levels):ctrl[z]=float(val)
    ctrl.update_tag();bpy.context.view_layer.update()
    p=ev(o);h=ev(c)
    assert np.isfinite(p).all() and np.isfinite(h).all()
    if i<13:assert np.max(abs(reference[i]-p))<2e-6
    assert np.max(abs(p[base[:,2]>1.45]-reference[0][base[:,2]>1.45]))<1e-6
    sp=sorted(pairs(p,F));cp=sorted(pairs(h,CF));gp=tree(p,F).overlap(tree(h,CF))
    a0=base.copy();a1=new['Basis'].copy()
    for j,zone in enumerate(zones):
        t=levels[j]/12
        for suffix,weight in [('_VOLUME',t),('_RELIEF',.35*t+.65*t*t)]:
            n=zone.upper()+suffix
            assert abs(o.data.shape_keys.key_blocks[n].value-weight)<2e-6
            a0+=(old[n]-base)*weight
            a1+=(new[n]-new['Basis'])*weight
    a,r=quality(a0,affected);b,s=quality(a1,affected)
    dot=(normals(a0,affected)*normals(a1,affected)).sum(1)/(4*a*b)
    area,qualityIndex=quality(p,F)
    metrics=[float(min(b/a)),float(min(s/r)),float(min(dot)),float(min(area)),float(min(qualityIndex))]
    if sp or cp or gp or min(metrics)<=0 or metrics[0]<.45:
        failures.append(dict(index=i,body=sp,cloth=cp,contact=gp,metrics=metrics))
    results.append(metrics)
    if i%50==0:print('LEVELS',i,len(failures),flush=True)
report=dict(cases=len(states),states=states,quality=results,minima=np.min(results,axis=0).tolist(),contacts=contacts,issues=failures)
with (final/'levels.json').open('x') as file:json.dump(report,file,allow_nan=False)
print('MEASURED',len(states),report['minima'],len(failures),flush=True)
assert not failures,failures[:1]
o,c,rig=load(blend)
pose([0,0,0],1)
brows=bpy.data.objects['BF_Foundation_Brows']
colors=brows.data.color_attributes
while len(colors):colors.remove(colors[0])
o.data.color_attributes.active_color=o.data.color_attributes['Epidermis']
bpy.ops.object.select_all(action='DESELECT')
for x in [o,c,rig]+[x for x in bpy.data.objects if x.type=='MESH' and x.name.startswith('BF_Foundation_')]:x.select_set(True)
bpy.context.view_layer.objects.active=o
glb=final/('reference-body-proportions.glb' if proportions else 'reference-body-silhouette.glb')
bpy.ops.export_scene.gltf(filepath=str(glb),export_format='GLB',use_selection=True,export_animations=False,export_morph=True,export_normals=True,export_yup=True,export_vertex_color='ACTIVE',export_all_vertex_colors=False)
report=dict(cases=len(states),states=states,quality=results,files=[(p.name,p.stat().st_size,sha(p)) for p in (blend,glb)])
with (final/'author.json').open('x') as file:json.dump(report,file,allow_nan=False)
print('V13' if proportions else 'V12',report['files'])
sc=bpy.context.scene;cam=bpy.data.objects['Reference_appearance_close'];sc.camera=cam;cam.data.type='ORTHO'
sc.render.resolution_percentage=100;sc.render.image_settings.file_format='PNG'
sc.eevee.taa_render_samples=40
def render(name,offset,z=.86,scale=1.84,w=480,h=1024):
    file=final/(name+'.png');assert not file.exists()
    cam.data.ortho_scale=scale;target=Vector((0,0,z));cam.location=target+Vector(offset)
    cam.rotation_euler=(target-cam.location).to_track_quat('-Z','Y').to_euler()
    sc.render.resolution_x=w;sc.render.resolution_y=h;sc.render.filepath=str(file)
    bpy.ops.render.render(write_still=True);assert file.is_file()
for fr in range(1,14):
    pose([0,0,0],fr)
    for view,off in [('front',(0,-4,0)),('side',(-4,0,0)),('back',(0,4,0))]:
        if view!='front' and fr not in (1,4,7,10,13):continue
        render(str(15*(fr-1))+'-'+view,off)
pose([0,0,0],1);render('portrait',(0,-4,0),1.55,.387,690,690)
render('profile',(-4,0,0),1.55,.387,690,690)
pose([0,0,0],13);render('detail',(0,-4,0),1.146,.69,900,900)

PREV=GLB
GLB=glb
out=final
o,c,rig=load(blend)
srcColor=np.array([a.color[:] for a in o.data.color_attributes['Epidermis'].data])
Q=coords(o.data.shape_keys.key_blocks[0]);C=coords(c.data.shape_keys.key_blocks[0])
samples=[]
anchors=[6985,7278,6775,26414]
for target in [(0,-.1,1.47),(.092,-.14,1.26),(.18,-.07,1.24),(.08,-.09,.64),(.25,-.07,1.18),(.033,-.12,1.11),(.11,0,.38),(.235,-.039,1.237),(.291,.012,1.125),(-.348,-.037,.865),(.09,.09,1.22)]:
    anchors.append(int(np.argmin(np.linalg.norm(Q-target,axis=1))))
for fr in range(1,14):
    for angles in [[0,0,0]]:
        pose(angles,fr);samples.append((fr,angles,ev(o),ev(c)))
def up(p):return [[float(x),float(z),float(-y)] for x,y,z in p]
anchorsDoc=dict(base=up(Q[anchors]),rows=[dict(level=(fr-1)//1,angles=ang,positions=up(p[anchors])) for fr,ang,p,_ in samples])
with (out/'anchors.json').open('x') as f:json.dump(anchorsDoc,f,allow_nan=False)
def images(p):
    b=p.read_bytes();n=struct.unpack_from('<I',b,12)[0];doc=json.loads(b[20:20+n]);buf=b[28+n:]
    def get(i):
        v=doc['bufferViews'][i];s=v.get('byteOffset',0);return digest(buf[s:s+v['byteLength']])
    return sorted(get(im['bufferView']) for im in doc['images'])
before,now=images(PREV),images(GLB)
print('images',len(before),len(now),len(set(before)&set(now)))
assert before==now
doc=json.loads(GLB.read_bytes()[20:20+struct.unpack_from('<I',GLB.read_bytes(),12)[0]])
skinned=[m for m in doc['meshes'] if 'targets' in m['primitives'][0]]
assert len(skinned)==2 and all(len(m['primitives'][0]['targets'])==30 for m in skinned)
assert 'COLOR_0' in max(skinned,key=lambda m:doc['accessors'][m['primitives'][0]['attributes']['POSITION']]['count'])['primitives'][0]['attributes']
assert len(doc['skins'][0]['joints'])==19
print('materials',[i['name'] for i in doc['images']])

bpy.ops.wm.read_factory_settings(use_empty=True);bpy.ops.import_scene.gltf(filepath=str(GLB))
o,c=sorted([m for m in bpy.data.objects if m.type=='MESH' and m.data.shape_keys],key=lambda m:-len(m.data.vertices))
rig=next(m for m in bpy.data.objects if m.type=='ARMATURE')
def mapping(m,b):
    kd=KDTree(len(b))
    for i,v in enumerate(b):kd.insert(Vector(v),i)
    kd.balance();a=coords(m.data.shape_keys.key_blocks[0]);r=[kd.find(Vector(v)) for v in a]
    ix=np.array([x[1] for x in r]);assert len(set(ix))==len(b) and max(x[2] for x in r)<.00001;return ix
bi=mapping(o,Q);ci=mapping(c,C);IF=tri(o);IC=tri(c)
for a in o.data.color_attributes:
    print('COLOR',a.name,a.domain,len(a.data),[round(float(n),4) for n in a.data[0].color],srcColor[bi[0]])
attr=o.data.color_attributes[0]
indices=np.array([a.vertex_index for a in o.data.loops]) if attr.domain=='CORNER' else np.arange(len(bi))
colors=np.empty(4*len(attr.data),np.float32)
attr.data.foreach_get('color',colors)
diff=np.max(abs(colors.reshape(-1,4)-srcColor[bi[indices]]))
print('COLOR ERROR',diff,flush=True)
assert attr.data_type=='BYTE_COLOR'
# Blender imports corner attributes in 8-bit sRGB. Verify that quantization explicitly.
linear=srcColor[bi[indices],:3]
srgb=np.where(linear<=.0031308,12.92*linear,1.055*linear**(1/2.4)-.055)
rounded=np.rint(srgb*255)/255
back=np.where(rounded<=.04045,rounded/12.92,((rounded+.055)/1.055)**2.4)
print('import vs sRGB quantization',np.max(abs(back-colors.reshape(-1,4)[:,:3])),flush=True)
data=GLB.read_bytes();offset=28+struct.unpack_from('<I',data,12)[0]
primitive=max(skinned,key=lambda m:doc['accessors'][m['primitives'][0]['attributes']['POSITION']]['count'])['primitives'][0]
def raw(name,dtype,n):
    a=doc['accessors'][primitive['attributes'][name]]
    view=doc['bufferViews'][a['bufferView']]
    return np.frombuffer(data,dtype=dtype,offset=offset+view.get('byteOffset',0)+a.get('byteOffset',0),count=n*a['count']).reshape(-1,n)
xyz=raw('POSITION','<f4',3)[:,[0,2,1]]*[1,-1,1]
kd=KDTree(len(Q))
for i,v in enumerate(Q):kd.insert(Vector(v),i)
kd.balance()
idx=np.array([kd.find(Vector(q))[1] for q in xyz])
err=np.max(abs(raw('COLOR_0','<u2',4)/65535.-srcColor[idx]))
print('RAW COLOR ERROR',err,flush=True)
assert err<=1/65535 and np.max(abs(xyz-Q[idx]))<1e-6
assert diff < 1.055*2.4/255/2

def logical(p,f,ix):
    t=tree(p,f);z=ix[f];return [(a,b) for a,b in t.overlap(t) if a<b and not np.any(z[a,:,None]==z[b,None,:])]
for prefix,degree in [('upperarm',11),('thigh',3)]:
    for side,sign in [('L',1),('R',-1)]:
        b=rig.pose.bones[prefix+'_'+side];b.rotation_mode='QUATERNION';axis=b.bone.matrix_local.to_quaternion().inverted()@Vector((0,1,0));b.rotation_quaternion=Quaternion(axis,math.radians(sign*degree))
rows=[]
for fr,angles,b0,c0 in samples:
    t=(fr-1)/12
    for m in [o,c]:
        assert len(m.data.shape_keys.key_blocks)==31
        for k in m.data.shape_keys.key_blocks:k.value=0. if k.name=='Basis' else t if k.name.endswith('_VOLUME') else .35*t+.65*t*t
    pose(angles,fr);p=ev(o);s=ev(c)
    err=np.linalg.norm(p-b0[bi],axis=1);cerr=np.linalg.norm(s-c0[ci],axis=1)
    r=dict(frame=fr,angles=angles,max=float(max(err)),cloth=float(max(cerr)),selfPairs=logical(p,IF,bi),clothSelf=logical(s,IC,ci),garment=tree(p,IF).overlap(tree(s,IC)))
    print(fr,angles,r['max'],r['cloth'],len(r['selfPairs']),len(r['garment']),flush=True);rows.append(r)
with (out/'reimport-tint.json').open('x') as file:json.dump(rows,file,allow_nan=False)
assert all(max(r['max'],r['cloth'])<5e-5 and not (r['selfPairs'] or r['clothSelf'] or r['garment']) for r in rows)
print('V13_VISUAL_PASS' if proportions else 'V12_VISUAL_PASS',out)
