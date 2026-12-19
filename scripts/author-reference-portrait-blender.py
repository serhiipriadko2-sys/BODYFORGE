"""Static reference character authoring from pinned prior checkpoints.
Run from the repository root with Blender 5.2, --factory-startup --disable-autoexec.
Use -- portrait for V18 from the pinned V17.
Use -- surface for V17 from the pinned V16.
For V21 append -- balance. For V20 append -- torso. For V19 append -- finesse <absolute path to sweep.bin from reference-sweep19.js>.
The master contains the private reference image, so keep it outside Git.
"""
import bpy, numpy as np, json, hashlib, math
from mathutils import Vector, Quaternion
from mathutils.bvhtree import BVHTree
from mathutils.kdtree import KDTree
from pathlib import Path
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
import struct, sys, uuid
mode=sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else []
v19=len(mode)==2 and mode[0]=='finesse'
v21=mode==['balance']
v20=mode==['torso']
assert v21 or v20 or v19 or mode in ([],['contour'],['shoulder'],['surface'],['portrait'])
v18=mode==['portrait']
v17=mode==['surface']
v16=mode==['shoulder']
v15=mode==['contour']
variant='balance21' if v21 else 'torso20' if v20 else 'portrait19' if v19 else 'portrait18' if v18 else 'surface17' if v17 else 'shoulder16' if v16 else 'contour15' if v15 else 'portrait14'
if v21:
    out=root/'reference-torso20-c430e14b';GLB=out/'reference-body-torso20.glb'
    o,c,rig=load(out/'BODYFORGE_REFERENCE_TORSO20.blend')
    assert sha(out/'BODYFORGE_REFERENCE_TORSO20.blend')=='e16755c04d3b0699118f6a9587db43b401aa5a2c9eca9dec70bf9fb55670c01b'
    assert sha(GLB)=='237c0c4a84a1e62574f7d0ddb26b9f7b7eeb941ec4332a0ea4697e98befd06e2'
    sys.path.insert(0,str(Path(__file__).resolve().parent))
    import reference_balance21 as balance21
elif v20:
    out=root/'reference-portrait19-07dcf56c';GLB=out/'reference-body-portrait19.glb'
    o,c,rig=load(out/'BODYFORGE_REFERENCE_PORTRAIT19.blend')
    assert sha(out/'BODYFORGE_REFERENCE_PORTRAIT19.blend')=='36d899b20114b7e4007005e18a5962dbe5b1646b4b350b57b52a20ad3ce384b1'
    assert sha(GLB)=='2c58b43c9c2080a301bec62bc9e27a3a6fd85a0e8d0ecb5a624c3c1e6f7efbed'
    sys.path.insert(0,str(Path(__file__).resolve().parent))
    import reference_torso20 as torso20
elif v19:
    out=root/'reference-portrait18-3d7fb948';GLB=out/'reference-body-portrait18.glb'
    o,c,rig=load(out/'BODYFORGE_REFERENCE_PORTRAIT18.blend')
    assert sha(out/'BODYFORGE_REFERENCE_PORTRAIT18.blend')=='ac10d0e988ffce517a9e7b9aaae7f4dfd30b1d6d5a48e837611739da59e50077'
    assert sha(GLB)=='719f7fb211b2ab32d95fa5bf953694a08a013e573ab9c98e2b774db8e771f458'
    sys.path.insert(0,str(Path(__file__).resolve().parent))
    import reference_portrait19 as portrait19
    portrait19.portable_relief(o,c)
elif v18:
    out=root/'reference-surface17-46ed7a15';GLB=out/'reference-body-surface17.glb'
    o,c,rig=load(out/'BODYFORGE_REFERENCE_SURFACE17.blend')
    assert sha(out/'BODYFORGE_REFERENCE_SURFACE17.blend')=='82a4053e438576355072d2f7ccb6109e281f19fbf10b6a9f667d4f1a9cce22df'
    assert sha(GLB)=='6cbca149dd455988585b2ff3c13df44c59d955fb4f88746fc53ecccd5f0c0e38'
elif v17:
    out=root/'reference-shoulder16-e123be0d';GLB=out/'reference-body-shoulder16.glb'
    o,c,rig=load(out/'BODYFORGE_REFERENCE_SHOULDER16.blend')
    assert sha(out/'BODYFORGE_REFERENCE_SHOULDER16.blend')=='e4c42de851cf8b3e288e1e8ba1c8947314d16818e57961300ed50fb638a5cb0a'
    assert sha(GLB)=='11a6a025647d172f1f4a244af3ca9c2f6bbf6d3176ed52028282617d83d7a0b9'
elif v16:
    out=root/'reference-contour15-2338bb2d';GLB=out/'reference-body-contour15.glb'
    o,c,rig=load(out/'BODYFORGE_REFERENCE_CONTOUR15.blend')
    assert sha(out/'BODYFORGE_REFERENCE_CONTOUR15.blend')=='cf8fbd4687159727a717241d32bdc1daeb8eccaaa672a5dad181d021fd9fbe4c'
    assert sha(GLB)=='a73050214a73a65a829ec0d22201ae0d45961859fc6ce87bcac6e8d0c02a0d46'
else:
    out=root/'reference-proportions-javvw0hv';GLB=out/'reference-body-proportions.glb'
    o,c,rig=load(out/'BODYFORGE_REFERENCE_PROPORTIONS.blend')
    assert sha(out/'BODYFORGE_REFERENCE_PROPORTIONS.blend')=='c21e91a2d821e93f9cf62cf09d11e49f25c3858fd079a11477a60c4bca2ad893'
    assert sha(GLB)=='11593c238534269ed7937406a9abd343a1184a95c941c29357e4be0d43918e83'
base=coords(o.data.shape_keys.key_blocks[0])
F=tri(o);CF=tri(c)
ctrl=bpy.data.objects['BF_REFERENCE_LEVELS_0_TO_12']
zones='shoulders biceps triceps forearms chest abs obliques quads hamstrings glutes calves traps lats midback lowerback'.split()
pose([0,0,0],1)
def fade(t):
    t=np.clip(t,0,1)
    return t*t*(3-2*t)
def g(t):return np.exp(-t*t)

P=base

old={k.name:coords(k) for k in o.data.shape_keys.key_blocks}
sourceW=weights(o);sourceMeta=meta();beforeContacts=accessories()

def sculpt():
    x,y,z=base.T*1000
    u=abs(x)
    face=fade((-y-47)/54)*fade((1558-z)/14)*fade((z-1428)/32)
    cheek=face*g((u-49)/22)*g((z-1512)/20)
    jaw=face*fade((u-24)/28)*g((z-1493)/30)
    chin=face*g(u/45)*g((z-1466)/19)
    torso=fade((z-1050)/100)*fade((1400-z)/55)
    front=torso*fade((-y-53)/43)
    rim=1193+.0026*(u-57)**2
    pec=front*fade((u-2)/29)*fade((168-u)/60)
    delt=torso*fade((u-138)/57)*fade((z-1190)/60)
    for k in o.data.shape_keys.key_blocks:
        p=coords(k)
        p[:,0]+=.001*np.sign(x)*(-4.6*jaw+2.5*cheek-2.1*face*g((u-59)/16)*g((z-1538)/15))
        p[:,1]-=.001*(6.5*cheek-2.6*face*g((u-46)/21)*g((z-1539)/13)+1.2*jaw-.9*chin)
        p[:,2]+=.004*chin
        # Base clavicle and rounded frontal shoulder.
        p[:,1]-=.0029*front*g((z-1360-.092*u)/12)*fade((u-10)/45)
        p[:,1]-=.0032*delt*g((z-1309)/46)*fade((-y+5)/47)
        if k.name=='CHEST_VOLUME':
            p[:,1]-=.004*pec*g((z-rim-41)/49)
        if k.name=='CHEST_RELIEF':
            p[:,1]+=.0031*pec*g((z-rim)/13)
            p[:,1]+=.0062*front*g((u-151+.44*(z-1280))/14)*g((z-1288)/60)
            p[:,1]-=.0045*front*g((u-29)/27)*g((z-1257)/66)
        if k.name=='SHOULDERS_RELIEF':
            p[:,1]-=.007*delt*g((z-1298)/49)*fade((-y+9)/56)
            p[:,1]+=.0058*delt*g((z-1245+.46*(u-201))/18)*fade((-y+2)/47)
            p[:,0]+=.0035*np.sign(x)*delt*g((z-1317)/39)
        if k.name=='ABS_RELIEF':
            block=fade((-y-69)/39)*fade((z-949)/71)*fade((1194-z)/29)
            border=57+.08*(z-1070)
            p[:,1]+=.001*block*(1.2*g(u/15)+3.7*g((u-border)/14))
            belly=fade((73-u)/29)*fade((u+6)/36)
            for line in (1023,1082,1140):
                p[:,1]+=.0032*block*belly*g((z-line-.08*u-1.8*np.tanh(x/18))/12)
                p[:,1]-=.0056*block*belly*g((z-line-28-.08*u-1.8*np.tanh(x/18))/22)
        if k.name=='OBLIQUES_RELIEF':
            flank=fade((-y-32)/50)*fade((u-58)/21)*fade((152-u)/32)
            for line in (1063,1101,1139):
                p[:,1]-=.0043*flank*g((z-line-.62*(u-75))/14)
        k.data.foreach_set('co',p.ravel())
    o.data.update()
    bpy.context.view_layer.update()
    layer=o.data.color_attributes['Epidermis']
    rgba=np.array([v.color[:] for v in layer.data])
    beard=face*fade((1533-z-14*g(u/29)+.35*u)/30)*(1-g((z-1507)/10)*g(u/25))
    rgba[:,:3]*=1-beard[:,None]*[.105,.08,.065]
    rgba[:,:3]*=1-(face*g((z-1517)/5)*g((u-12)/14))[:,None]*[.32,.26,.21]
    layer.data.foreach_set('color',rgba.astype(np.float32).ravel())
if not (v16 or v17 or v18 or v19 or v20 or v21):sculpt()

def set_world_mm(obj,points):
    inv=np.asarray(obj.matrix_world.inverted())
    v=(points*.001)@inv[:3,:3].T+inv[:3,3]
    obj.data.vertices.foreach_set('co',v.astype(np.float32).ravel())
    obj.data.update()
    bpy.context.view_layer.update()

def expression():
    brow=bpy.data.objects['BF_Foundation_Brows']
    pts=ev(brow)*1000
    skull=tree(ev(o),F)
    def surface(v):
        p=skull.ray_cast(Vector((v[0]*.001,-.22,v[2]*.001)),Vector((0,1,0)),.2)[0]
        assert p is not None
        return p.y*1000
    lift=np.array([surface(p) for p in pts])-pts[:,1]
    u=abs(pts[:,0])
    pts[:,0]*=.95
    pts[:,2]-=1.2+3.8*g((u-40)/22)
    pts[:,1]=np.array([surface(p) for p in pts])-np.clip(lift+.085,-.04,1.3)
    set_world_mm(brow,pts)
    hair=bpy.data.objects['BF_Foundation_Hair_reference_swept']
    h=ev(hair)*1000
    x,y,z=h.copy().T
    tuft=fade((z-1642)/55)
    h[:,0]+=tuft*(6+2*np.sin(.18*x+.11*y))
    h[:,2]+=tuft*(3+2.9*np.sin(.17*x+.083*y)+1.7*np.sin(.24*y)-.13*x)
    set_world_mm(hair,h)
    for side in ['L','R']:
        eye=bpy.data.objects['BF_Foundation_Eye_'+side]
        x,y,z=(ev(eye)*1000).T
        # Upper-lid occlusion in the static review pose.
        strength=.78-.4*fade((z-1571)/6)-.14*fade((abs(abs(x)-33)-6)/5)
        rgba=np.column_stack([strength,strength*.962,strength*.935,np.ones(len(x))])
        attr=eye.data.color_attributes.new(name='LidTint',type='FLOAT_COLOR',domain='POINT')
        attr.data.foreach_set('color',rgba.astype(np.float32).ravel())
        eye.data.color_attributes.active_color=attr
        nt=eye.data.materials[0].node_tree
        node=next(n for n in nt.nodes if n.type=='BSDF_PRINCIPLED')
        node.inputs['Roughness'].default_value=.16
        socket=node.inputs['Base Color']
        src=socket.links[0].from_socket
        mix=nt.nodes.new('ShaderNodeMixRGB');mix.blend_type='MULTIPLY';mix.inputs[0].default_value=1
        col=nt.nodes.new('ShaderNodeVertexColor');col.layer_name=attr.name
        nt.links.new(src,mix.inputs[1]);nt.links.new(col.outputs[0],mix.inputs[2]);nt.links.new(mix.outputs[0],socket)
if not (v16 or v17 or v18 or v19 or v20 or v21):expression()

def contour():
    x,y,z=base.T*1000
    u=abs(x)
    points=ev(o)*1000
    a,b,h=abs(points[:,0]),points[:,1],points[:,2]
    block=fade((z-950)/69)*fade((1207-z)/47)*fade((-y-74)/42)*fade((87-u)/33)
    quad=fade((h-484)/64)*fade((746-h)/85)*fade((-b-25)/56)
    arm=fade((a-168)/34)*fade((-b+10)/42)*fade((h-1080)/37)*fade((1278-h)/54)
    for k in o.data.shape_keys.key_blocks:
        p=coords(k)
        if k.name=='ABS_RELIEF':
            corr=6.5*g((u-33)/25)-2.7*g(u/14)-4.6*g((u-17)/9)
            for line in (1023,1082,1140):
                corr+=g((u-36)/32)*(2.6*g((z-line-27)/19)-2.4*g((z-line)/15))
            corr+=2.3*g((u-59)/9)+3.3*g((z-1044)/37)
            p[:,1]+=.001*block*corr
            p[:,1]-=.0032*block*g((z-1020)/16)*g((u-28)/29)
        if k.name=='QUADS_RELIEF':
            # Vastus medialis and oblique boundary of rectus femoris.
            med=68+.18*(h-562)
            lat=140+.23*(h-570)
            p[:,1]-=.001*quad*(6.5*g((a-med)/19)*g((h-572)/47)-5*g((a-med-19)/11)*g((h-594)/53)
                +6*g((a-110)/21)*g((h-632)/75)-7.2*g((a-lat)/14)+7.1*g((a-lat-23)/21))
        if k.name=='BICEPS_RELIEF':
            p[:,1]-=.001*arm*(6.8*g((a-211+.25*(h-1180))/33)*g((h-1170)/49)
                -4.2*g((a-244+.38*(h-1180))/13)*g((h-1169)/54))
        if k.name=='SHOULDERS_VOLUME':
            cap=g((u-210)/63)*fade((z-1260)/80)*fade((1424-z)/35)
            p[:,2]+=.019*cap
            p[:,0]+=.005*np.sign(x)*cap
        if k.name=='SHOULDERS_RELIEF':
            p[:,1]-=.009*fade((-y+3)/47)*g((u-193)/33)*g((z-1308)/43)
        if k.name=='CHEST_VOLUME':
            shift=fade((-y-52)/55)*fade((z-1140)/65)*fade((1375-z)/68)
            p[:,2]+=.015*shift*g((u-83)/98)
            p[:,1]-=.006*shift*g((u-133)/27)*g((z-1255)/53)
        if k.name=='CHEST_RELIEF':
            p[:,1]+=.001*fade((-y-65)/44)*fade((z-1171)/34)*fade((1376-z)/43)*(
                1.35*g((u-130+.53*(z-1304))/15)*g((z-1297)/46)+4.4*g((z-1249)/51)*g((u-66)/59))
        if k.name=='LATS_VOLUME':
            p[:,0]+=.007*fade((z-980)/77)*np.sign(x)*fade((u-91)/44)*fade((180-u)/29)*g((z-1154)/78)*fade((1230-z)/72)*fade((y-7)/46)
        if k.name=='MIDBACK_RELIEF':
            p[:,1]+=.001*fade((z-998)/94)*fade((1430-z)/64)*fade((y-25)/45)*g((z-1250)/99)*(5.1*g((u-42+.4*(z-1260))/28)
                -5.6*g((u-85+.39*(z-1260))/17))
        k.data.foreach_set('co',p.ravel())
    o.data.update()
    bpy.context.view_layer.update()
if v15:contour()

def shoulder_line():
    x,y,z=base.T*1000
    u=abs(x)
    region=fade((z-1110)/68)*fade((1424-z)/46)
    cap=region*fade((u-137)/55)*fade((z-1200)/65)
    front=region*fade((-y-60)/42)*fade((172-u)/43)
    chest=front*fade((u-3)/28)
    rim=1192+.0026*(u-68)**2
    for k in o.data.shape_keys.key_blocks:
        p=coords(k)
        # Broader lateral head at rest, taper into the upper arm and clavicle.
        size=.24 if k.name=='SHOULDERS_VOLUME' else 1.
        p[:,0]+=.016*size*np.sign(x)*cap*g((z-1290)/47)
        p[:,1]-=.013*size*cap*g((z-1300)/57)*fade((-y+4)/49)
        p[:,2]+=.008*size*cap*g((z-1333)/48)*g((u-190)/45)
        # Round the resting pectoral envelope. Reduce the abrupt inferior fold at full growth.
        p[:,1]-=.011*chest*g((u-81)/72)*g((z-1240)/48)
        p[:,1]-=.0036*front*g((z-1350-.15*u)/13)*fade((u-10)/34)
        p[:,1]+=.0026*front*g((u-139+.43*(z-1297))/13)*g((z-1296)/53)
        if k.name=='CHEST_VOLUME':
            p[:,1]+=.010*chest*g((u-82)/75)*g((z-1233)/49)
            p[:,1]-=.006*chest*g((z-rim+5)/27)
        if k.name=='CHEST_RELIEF':
            p[:,1]-=.003*chest*g((z-rim)/14)
            p[:,1]-=.005*chest*g((u-118)/42)*g((z-1283)/55)
        k.data.foreach_set('co',p.ravel())
    o.data.update()
    bpy.context.view_layer.update()
if v16:shoulder_line()

if v17:
    sys.path.insert(0,str(Path(__file__).resolve().parent))
    import reference_surface17 as surface17
    surface17.extremities(o,base,coords)
    surface17.surface(o,base,coords)
    surface17.skin_atlas(o,base,F)

if v18:
    sys.path.insert(0,str(Path(__file__).resolve().parent))
    import reference_portrait18 as portrait
    portrait.face(o,base,coords)
    portrait.groom(o,F,tree,ev)
    portrait.microrelief(o)
    portrait.iris()

if v19:
    portrait19.features(o,base,coords,F,beforeContacts)
    portrait19.groom(o,F,tree,ev,Path(mode[1]))
    portrait19.surface(o,base,F)
    hair=bpy.data.objects['BF_Foundation_Hair_reference_swept']
    hm=ev(hair)
    hair_area,hair_quality=quality(hm,tri(hair))
    print('HAIR',len(hm),len(hair_area),min(hair_area),min(hair_quality),flush=True)
    assert np.isfinite(hm).all() and min(hair_area)>0 and min(hair_quality)>0

if v21:
    balance21.shape(o,base,coords)
elif v20:
    torso20.shape(o,base,coords)
    torso20.surface(o,base,F)

new={k.name:coords(k) for k in o.data.shape_keys.key_blocks}
updated=meta()
assert sourceMeta[1:5]==updated[1:5]
if v20:
    assert updated[5].items() >= sourceMeta[5].items()
    assert set(updated[5])-set(sourceMeta[5])=={'BF_Dermal_20','BF_Roughness_20'}
    assert sourceMeta[6]==updated[6]
elif v19:
    assert updated[5].items() >= sourceMeta[5].items()
    assert set(updated[5])-set(sourceMeta[5])=={'BF_Dermal_19','BF_Roughness_19','BF_Iris_19'}
elif v18:
    assert updated[5].items() >= sourceMeta[5].items()
    assert set(updated[5])-set(sourceMeta[5])=={'BF_Normal_18','BF_Roughness_18','BF_Iris_18'}
elif v17:
    assert updated[5].items() >= sourceMeta[5].items()
    assert set(updated[5])-set(sourceMeta[5])=={'BF_Dermal_17'}
else:
    assert sourceMeta[5]==updated[5]
assert sourceMeta[0][:3]==updated[0][:3] and sourceMeta[0][4]==updated[0][4]
assert np.array_equal(weights(o),sourceW)
guard=(base[:,2]<.48)|((base[:,2]>.754)&(base[:,2]<.949)) if v15 else base[:,2]<.949
if v16:
    guard=(base[:,2]<=1.11)|(base[:,2]>=1.424)
    assert sourceMeta[6]==updated[6]
if v17:
    guard=~(((abs(base[:,0])>.270)&(base[:,2]<1.01))|((base[:,2]>.264)&(base[:,2]<.64)))
    assert sourceMeta[6]==updated[6]
if v18:
    guard=(base[:,2]<=1.435)|(base[:,2]>=1.561)
    for name,saved in sourceMeta[6].items():
        if name not in ('BF_Foundation_Brows','BF_Foundation_Hair_reference_swept'):
            assert saved==updated[6][name]
if v19:
    guard=(base[:,2]<=1.435)|(base[:,2]>=1.584)
    for name,saved in sourceMeta[6].items():
        if name!='BF_Foundation_Hair_reference_swept':
            assert saved==updated[6][name]
if v21:
    x,z=abs(base[:,0]),base[:,2]
    guard=~(((z>.237)&(z<.72)&(x<.215))|((z>.977)&(z<1.346)&(x<.16)))
    allowed={zone+'_RELIEF' for zone in ('QUADS','HAMSTRINGS','CALVES','CHEST','ABS','OBLIQUES')}
    changed={name for name in new if not np.array_equal(old[name],new[name])}
    assert changed==allowed and sourceMeta[6]==updated[6]
elif v20:
    guard=(base[:,2]<=.949)|(base[:,2]>=1.415)
assert all(np.array_equal(old[n][guard],new[n][guard]) for n in new)
afterContacts=accessories()
for n,saved in beforeContacts.items():
    if v21 or v20 or v19 or n!='BF_Foundation_Brows':
        assert afterContacts[n]==saved,n
    else:
        assert afterContacts[n]
contacts={k:len(v) for k,v in afterContacts.items()}
# Static levels only. Keep the V9 rig and existing game progression coefficients.
reference=[]
for fr in range(1,14):
    pose([0,0,0],fr)
    reference.append(ev(o))
pose([0,0,0],1)
states=[[i]*15 for i in range(13)]+[[lv if j==k else 0 for j in range(15)] for k in range(15) for lv in range(1,13)]
rng=np.random.default_rng(6121821 if v21 else 6121820 if v20 else 6121819 if v19 else 6121718 if v18 else 6121717 if v17 else 6121716 if v16 else 6121715 if v15 else 6121714)
states+=rng.integers(0,13,(64,15)).tolist()
states+=[[lv]*15 for lv in (.5,2.75,4.25,5.5,6.25,8.75,9.5,11.75)]
# Store only an isolated candidate. Reopen before measuring.
final=root/(f'reference-{variant}-'+uuid.uuid4().hex[:8]);final.mkdir()
print(variant,final,flush=True)
with (final/'contacts.json').open('x') as f:
    json.dump({k:dict(before=sorted(v),after=sorted(afterContacts[k])) for k,v in beforeContacts.items()},f)
blend=final/f'BODYFORGE_REFERENCE_{variant.upper()}.blend'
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
glb=final/f'reference-body-{variant}.glb'
bpy.ops.export_scene.gltf(filepath=str(glb),export_format='GLB',use_selection=True,export_animations=False,export_morph=True,export_normals=True,export_yup=True,export_vertex_color='ACTIVE',export_all_vertex_colors=False)
report=dict(cases=len(states),states=states,quality=results,files=[(p.name,p.stat().st_size,sha(p)) for p in (blend,glb)])
with (final/'author.json').open('x') as file:json.dump(report,file,allow_nan=False)
print(variant,report['files'])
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

if v17 or v18 or v19 or v20 or v21:
    def close_up(name,offset,z,scale,w,h,x=0):
        target=Vector((x,-.098 if x else 0,z))
        cam.data.ortho_scale=scale
        cam.location=target+Vector(offset)
        cam.rotation_euler=(target-cam.location).to_track_quat('-Z','Y').to_euler()
        sc.render.resolution_x=w;sc.render.resolution_y=h
        sc.render.filepath=str(final/(name+'.png'))
        bpy.ops.render.render(write_still=True)
    for fr in range(1,14):
        pose([0,0,0],fr)
        if v20 or v21:
            assert accessories()==afterContacts
            for view,offset in [('torso',(0,-4,0)),('dorsal',(0,4,0)),('flank',(-4,0,0)),('oblique',(-2.5,-4,0))]:
                render(f'{15*(fr-1)}-{view}',offset,1.17,.71,780,590)
        if v21:
            render(f'{15*(fr-1)}-legs',(0,-4,0),.474,.75,600,820)
            render(f'{15*(fr-1)}-rear',(0,4,0),.474,.75,600,820)
        if v18 or v19:
            assert accessories()==afterContacts
            render(f'{15*(fr-1)}-face',(0,-4,0),1.55,.387,690,690)
            render(f'{15*(fr-1)}-angle',(-2,-4,0),1.55,.387,690,690)
        close_up(f'{15*(fr-1)}-knees',(0,-4,0),.498,.47,700,560)
        close_up(f'{15*(fr-1)}-hand',(4,-.8,0),.795,.294,560,600,.286)
    if v19:
        render('right',(2,-4,0),1.55,.387,690,690)
        render('eyes',(0,-4,0),1.572,.161,900,460)
        render('mouth',(0,-4,0),1.494,.135,850,590)
    close_up('chest',(0,-4,0),1.185,.55,680,760)

PREV=GLB
GLB=glb
out=final
o,c,rig=load(blend)
srcColor=np.array([a.color[:] for a in o.data.color_attributes['Epidermis'].data])
Q=coords(o.data.shape_keys.key_blocks[0]);C=coords(c.data.shape_keys.key_blocks[0])
samples=[]
anchors=[6985,7278,6775,26414]
for target in ([(.07,-.09,.56),(.142,-.12,.62),(.128,.12,.361),(.103,.083,.601)] if v21 else [])+([(.048,-.12,1.522),(.011,-.16,1.54),(.02,-.135,1.475)] if v18 or v19 else [(.062,-.14,1.24),(.035,-.13,1.11),(.105,.095,1.24)] if v20 or v21 else [])+([(.416,-.13,.735),(.428,-.091,.778),(.366,-.175,.809),(.132,-.065,.497),(-.135,-.055,.46)] if v17 or v18 or v19 or v20 or v21 else [])+[(.209,-.04,1.29),(.081,-.13,1.19),(.131,-.105,1.30),(.107,-.091,.62),(.147,.033,1.145),(.213,-.039,1.18),(.051,-.115,1.518),(.044,-.135,1.103),(.03,-.132,1.218),(0,-.1,1.47),(.092,-.14,1.26),(.18,-.07,1.24),(.08,-.09,.64),(.25,-.07,1.18),(.033,-.12,1.11),(.11,0,.38),(.235,-.039,1.237),(.291,.012,1.125),(-.348,-.037,.865),(.09,.09,1.22)]:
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
if v20:
    assert len(before)==len(now)==7 and len(set(before)&set(now))==5
elif v18 or v19:
    assert len(before)==len(now)==7 and len(set(before)&set(now))==4
elif v17:
    assert len(before)==len(now)==7 and len(set(before)&set(now))==6
else:
    assert before==now
doc=json.loads(GLB.read_bytes()[20:20+struct.unpack_from('<I',GLB.read_bytes(),12)[0]])
skinned=[m for m in doc['meshes'] if 'targets' in m['primitives'][0]]
assert len(skinned)==2 and all(len(m['primitives'][0]['targets'])==30 for m in skinned)
assert 'COLOR_0' in max(skinned,key=lambda m:doc['accessors'][m['primitives'][0]['attributes']['POSITION']]['count'])['primitives'][0]['attributes']
eyes=[m for m in doc['meshes'] if any('Continuous Warm Eye' in doc['materials'][p['material']]['name'] for p in m['primitives'])]
assert len(eyes)==2 and all('COLOR_0' in m['primitives'][0]['attributes'] for m in eyes)
assert len(doc['skins'][0]['joints'])==19
if v20 or v21:
    assert all(any(tag in i['name'] for i in doc['images']) for tag in ('BF_Dermal_20','BF_Roughness_20','BF_Iris_19','BF_Normal_18'))
if v19:
    assert all(any(tag in i['name'] for i in doc['images']) for tag in ('BF_Dermal_19','BF_Roughness_19','BF_Iris_19','BF_Normal_18'))
if v18:
    print('V18 images',[i['name'] for i in doc['images']],flush=True)
    assert all(any(tag in i['name'] for i in doc['images']) for tag in ('BF_Normal_18','BF_Roughness_18','BF_Iris_18'))
if v17 or v18 or v19 or v20 or v21:
    mat=next(m for m in doc['materials'] if m['name']=='BF Reference Skin PBR')['pbrMetallicRoughness']
    print('SKIN PBR',mat,flush=True)
    assert abs(mat.get('roughnessFactor',1)-.925)<1e-5
    assert 'metallicRoughnessTexture' in mat
    assert doc['images'][doc['textures'][mat['baseColorTexture']['index']]['source']]['name'].startswith('BF_Dermal_20' if v20 or v21 else 'BF_Dermal_19' if v19 else 'BF_Dermal_17')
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
print(variant,'VISUAL_PASS',out)
