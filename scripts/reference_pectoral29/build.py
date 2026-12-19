import bpy, sys, json, numpy as np
from pathlib import Path
from mathutils import Vector
from mathutils.bvhtree import BVHTree
import hashlib, math
src,out,*inputs=(Path(x).resolve() for x in sys.argv[sys.argv.index('--')+1:])
source_sha=hashlib.sha256(src.read_bytes()).hexdigest()
v30=source_sha=='ec91a233b3de07b7d2b1583fb7fdca94368d74b9893f6ce1a666900f1776e317'
v31=source_sha=='50ab3f0159d6ac66685c039a684ee1ab2d177c04c3f865798ca8555b96782ef1'
assert len(inputs)==int(v31), 'V31 requires the Baku output directory'
assert v31 or v30 or source_sha=='059e153831c83c3f7a661bc2b017d59da7143024274dc324a407c56d61584d63'
out.mkdir()
strength=0.82 if v31 else 0.85 if v30 else 8
bpy.ops.wm.open_mainfile(filepath=str(src),load_ui=False,use_scripts=False)
o=bpy.data.objects['BF_Reference_FullBody_DRAFT']
c=bpy.data.objects['BF_Reference_ShortTrunks_DRAFT']
keys=o.data.shape_keys.key_blocks
def co(k):
    p=np.empty(len(k.data)*3,np.float32);k.data.foreach_get('co',p);return p.reshape(-1,3)
base=co(keys[0])
bpy.context.scene.frame_set(13)
bpy.context.view_layer.update()
a=np.empty(len(base)*3,np.float32)
o.evaluated_get(bpy.context.evaluated_depsgraph_get()).data.vertices.foreach_get('co',a)
x,y,z=(a.reshape(-1,3)*1000).T
signed_x=x
x=abs(x)
def smooth(v):
 v=np.clip(v,0,1);return v*v*(3-2*v)
def taper(v,a,b,c,d):
 return smooth((v-a)/(b-a))*smooth((d-v)/(d-c))

def bell(t):
    return np.exp(-t*t)

if v31:
    # Field files are generated on the pinned V30 by relief31.js in Baku.
    folder=inputs[0]
    pose_ref=np.fromfile(folder/'pose.bin',dtype='<f4')
    assert pose_ref.shape==a.shape and np.max(np.abs(pose_ref-a))<2e-6
    deltas={}
    field_hashes={
        "ABS_RELIEF": "5aac34ae32a89a82d3593009d3ef8361dae20ded05a6ea65440c130d0cb04c66",
        "ABS_VOLUME": "045db8823bf9e44e09da561f161df8bee9e3cccbf1f9f8e732578d880e6ec845",
        "CHEST_RELIEF": "5bf40275530f57de2c156dfc3f730ecaa405cf5e23689e6d47f8def5c6a22c6b",
        "CHEST_VOLUME": "8ce039d9e8772d17fe24f9c69870e8080267ead7d79bf3135b0cfb6f867b88fa",
        "OBLIQUES_RELIEF": "2db5feb22cecea12fd9963c67bd57c5b85b1c3e75439fc1a742af07902fa3b1d",
        "OBLIQUES_VOLUME": "ff66121b86423ae8cb1b7daff4588e55a23f506f020b68292422e306a327a96c"
    }
    for name,digest in field_hashes.items():
        data=(folder/(name+'.bin')).read_bytes()
        assert hashlib.sha256(data).hexdigest()==digest, name
        field=np.frombuffer(data,dtype='<f4')
        assert len(field)==len(base) and np.isfinite(field).all()
        delta=np.zeros_like(base)
        delta[:,1]=field
        deltas[name]=delta
    mask=np.logical_or.reduce([d[:,1]!=0 for d in deltas.values()])
    assert np.all((z[mask]>952)&(z[mask]<1350)&(x[mask]<154)&(y[mask]<-48))
elif v30:
    # V29 coordinates at full growth. Deltas are expressed in millimetres.

    # Blend the inferior plane into the rib cage while leaving the lateral arc intact.
    front=taper(y,-220,-191,-110,-65)
    pectoral=front*taper(x,3,33,111,146)*taper(z,1140,1190,1270,1325)
    h=z-1213-.0017*(x-76)**2
    chest=pectoral*bell((x-77)/66)*(
        -5.8*bell((h+4)/25)+2.15*bell((h-20)/25)-1.1*bell((h-64)/33))
    # Paired rectus bellies with shallow, staggered tendinous inscriptions.
    rectus=front*taper(z,970,1020,1164,1210)*taper(x,-10,15,54,78)
    ridge=bell((x-33)/32)
    abs_delta=-rectus*(2.7*ridge+3.4*bell((x-50)/20)+2.6*bell(x/16)*bell((z-1114)/66))
    for i,centre in enumerate((1018,1081,1140)):
        height=z-centre-.045*x-(1.4+i*.52)*np.tanh(signed_x/12)
        abs_delta+=rectus*ridge*((1.65+2.15*bell((x-47)/16))*bell(height/16)-(1.3+1.5*bell((x-49)/17))*bell((height-29)/25))
    abs_delta-=rectus*bell((z-1019)/35)*bell((x-37)/26)*3.7
    abs_delta-=rectus*bell((z-1086)/24)*bell((x-30)/22)*1.5
    abs_delta+=rectus*bell((z-1043)/19)*bell((x-28)/25)*3.1
    abs_delta-=rectus*bell((z-1065)/25)*bell((x-33)/28)*1.5
    abs_delta-=rectus*bell((z-1136)/26)*bell((x-35)/34)*.9
    # A broader lower abdominal wall, clear of the waistband.
    wall=front*taper(z,965,1020,1140,1210)*taper(x,-38,0,24,106)
    abs_delta-=wall*(3.7+1.2*bell((z-1081)/28))
    abs_delta+=rectus*bell((x-30)/22)*bell((z-1040)/24)*1.5
    abs_delta-=rectus*bell((x-40)/24)*bell((z-1008)/26)*2.8
    abs_delta+=rectus*bell((x-33)/19)*bell((z-1168)/20)*1.6
    abs_delta-=rectus*bell((x-20)/15)*bell((z-1114)/21)*2.1
    fields={'CHEST_RELIEF':chest,'ABS_RELIEF':abs_delta}
    mask=(chest!=0)|(abs_delta!=0)
    assert np.all((z[mask]>965)&(z[mask]<1325)&(x[mask]<146)&(y[mask]<-65))
    deltas={}
    for name,offset in fields.items():
        delta=np.zeros_like(base)
        delta[:,1]=offset
        deltas[name]=delta
else:
    # Evaluated V28 at full growth. Frames 1..13 are model levels, not poses.
    chest=taper(x,1,25,114,157)*taper(z,1120,1204,1268,1365)*taper(y,-220,-191,-106,-55)
    pad=bell((x-89)/44)
    field=np.zeros((len(x),3),np.float32)
    field[:,2]=chest*(.72*bell((x-22)/29)-.62*pad)
    field[:,1]=chest*(-.87*bell((x-102)/46)*bell((z-1236)/57)-.52*bell((x-62)/62)*bell((z-1280)/59)
                      -.46*bell((x-38)/29)*bell((z-1239)/36)+.48*bell((x-40)/34)*bell((z-1202)/22))
    mask=np.any(field!=0,axis=1)
    assert mask.sum()>200 and np.all(z[mask]>1118) and np.all(x[mask]<159) and np.all(y[mask]<-55)
    deltas={'CHEST_RELIEF':field}

sc=bpy.context.scene
o.data.calc_loop_triangles(); c.data.calc_loop_triangles()
Fa=np.array([t.vertices[:] for t in o.data.loop_triangles]); Fc=np.array([t.vertices[:] for t in c.data.loop_triangles])
affected=np.flatnonzero(np.any(mask[Fa],axis=1))
def ev(ob,d):
    msh=ob.evaluated_get(d).data;p=np.empty(len(msh.vertices)*3,np.float32);msh.vertices.foreach_get('co',p);return p.reshape(-1,3)
def norms(p,F):
    a,b,c=p[F].transpose(1,0,2);return np.cross(b-a,c-a)
def setstrength(v):
    for name,delta in deltas.items():
        points=allkeys[name].copy()
        points+=.001*v*delta
        keys[name].data.foreach_set('co',points.ravel())
    o.data.update()
    bpy.context.view_layer.update()

from mathutils import Quaternion
def sha(path):return hashlib.sha256(path.read_bytes()).hexdigest()
before=sha(src)
allkeys={k.name:co(k) for k in keys}
original_cloth={k.name:co(k) for k in c.data.shape_keys.key_blocks}
rig=bpy.data.objects['BF_Reference_Rig_DRAFT']
def upper(scene_obj):
    return {m.name:hashlib.sha256(np.array([v.co[:] for v in m.data.vertices],np.float32).tobytes()).hexdigest() for m in bpy.data.objects if m.type=='MESH' and m.parent_bone}
head_original=upper(sc)
original_maps={im.name:hashlib.sha256(bytes(im.packed_file.data)).hexdigest() for im in bpy.data.images if im.packed_file}
sets=json.loads(((Path.cwd()/'.bodyforge-qa/reference-canon/reference-balance21-a40c6679')/'levels.json').read_text())['states']
route=json.loads(((Path.cwd()/'.bodyforge-qa/reference-canon/reference-balance21-a40c6679')/'portrait-route.json').read_text())
cases=json.loads(((Path.cwd()/'.bodyforge-qa/reference-canon/reference-balance21-a40c6679')/'hem.json').read_text())['cases']
zones='shoulders biceps triceps forearms chest abs obliques quads hamstrings glutes calves traps lats midback lowerback'.split()
assert (len(sets),len(route),len(cases))==(265,181,653)
sc.frame_set(1)
ctrl=bpy.data.objects['BF_REFERENCE_LEVELS_0_TO_12']
ctrl.animation_data_clear()
def state(levels):
    for a,b in zip(zones,levels):ctrl[a]=float(b)
    ctrl.update_tag();bpy.context.view_layer.update()
def pose(a):
    l,r,f,g=a
    for side,sgn,ang,flex in [('L',1,l,f),('R',-1,r,g)]:
        bone=rig.pose.bones['thigh_'+side];bone.rotation_mode='QUATERNION';inv=bone.bone.matrix_local.to_quaternion().inverted()
        bone.rotation_quaternion=Quaternion(inv@Vector((0,1,0)),math.radians(sgn*ang))@Quaternion(inv@Vector((1,0,0)),math.radians(flex))
arrays=allkeys
# Cross-check that only the selected keys moved, and that guard region and geometry at level zero remain exact.
state([0]*15); dg=bpy.context.evaluated_depsgraph_get()
zero=ev(o,dg); shorts0=ev(c,dg)
setstrength(strength); state([0]*15); dg=bpy.context.evaluated_depsgraph_get()
assert np.array_equal(zero,ev(o,dg)) and np.array_equal(shorts0,ev(c,dg))
assert {k.name for k in keys if not np.array_equal(co(k),arrays[k.name])}==set(deltas)
for name,delta in deltas.items():
    p=co(keys[name])
    assert np.array_equal(p[delta==0],allkeys[name][delta==0])
    assert np.linalg.norm(delta,axis=1).max()*strength<16
def gate(levels, whole=True, posed_reference=None):
    global worst
    state(levels)
    d=bpy.context.evaluated_depsgraph_get()
    p=ev(o,d); h=ev(c,d)
    assert np.isfinite(p).all() and np.isfinite(h).all()
    new=norms(p,Fa[affected]); ref=posed_reference
    aa=np.linalg.norm(new,axis=1);bb=np.linalg.norm(ref,axis=1)
    ratio=float((aa/bb).min());dot=float((np.sum(new*ref,axis=1)/(aa*bb)).min())
    worst=np.minimum(worst,[ratio,dot])
    assert ratio>.84 and dot>.93,(levels,ratio,dot)
    a=BVHTree.FromPolygons(p.tolist(),Fa.tolist(),all_triangles=True)
    b=BVHTree.FromPolygons(h.tolist(),Fc.tolist(),all_triangles=True)
    assert not a.overlap(b),levels
    assert not any(i!=j and not set(Fc[i]).intersection(Fc[j]) for i,j in b.overlap(b)),levels
    assert np.min(aa)>1e-10
    edges=p[Fa[affected]]-p[np.roll(Fa[affected],1,axis=1)]
    quality=2*np.sqrt(3)*aa/np.sum(edges*edges,axis=(1,2))
    assert np.min(quality)>.03
    minima[:]=np.minimum(minima,[np.min(aa)/2,np.min(quality)])
    if whole:
        assert not any(i!=j and not set(Fa[i]).intersection(Fa[j]) for i,j in a.overlap(a)),levels
    return h
worst=np.ones(2)
minima=np.ones(2)
def gate_matched(levels, self_check):
    setstrength(0); state(levels)
    q=bpy.context.evaluated_depsgraph_get(); raw=ev(o,q); cloth=ev(c,q)
    setstrength(strength); h=gate(levels,self_check,norms(raw,Fa[affected]))
    q=bpy.context.evaluated_depsgraph_get(); edited=ev(o,q)
    assert np.array_equal(h,cloth) and np.array_equal(raw[~mask], edited[~mask])
for i,row in enumerate(route):
    assert i==row[0]
    gate_matched(row[1],True)
print('ROUTE_PASS',len(route),worst.tolist(),flush=True)
for levels in sets:gate_matched(levels,True)
print('MIXED_PASS',len(sets),worst.tolist(),flush=True)
for _levels in np.random.default_rng(180031 if v31 else 180030 if v30 else 180029).integers(0,13,(64,15)):
    gate_matched(_levels.tolist(),True)
print('HOLDOUT_PASS',64,worst.tolist(),flush=True)
for i,row in enumerate(cases):
    pose(row['pose']); setstrength(0); state(row['levels'])
    original = bpy.context.evaluated_depsgraph_get()
    original_c = ev(c,original)
    ref = norms(ev(o,original),Fa[affected])
    setstrength(strength)
    h=gate(row['levels'],False,ref)
    assert np.array_equal(h,original_c),i
print('GARMENT_PASS',len(cases),worst.tolist(),flush=True)
# Reopen pristine scene to keep the original animation data and pose, then re-apply only the verified shape keys.
bpy.ops.wm.open_mainfile(filepath=str(src),load_ui=False,use_scripts=False)
o=bpy.data.objects['BF_Reference_FullBody_DRAFT']; c=bpy.data.objects['BF_Reference_ShortTrunks_DRAFT']
keys=o.data.shape_keys.key_blocks
setstrength(strength)
assert upper(bpy.context.scene)==head_original
assert {im.name:hashlib.sha256(bytes(im.packed_file.data)).hexdigest() for im in bpy.data.images if im.packed_file}==original_maps
assert all(np.array_equal(co(k),original_cloth[k.name]) for k in c.data.shape_keys.key_blocks)
assert sha(src)==before
candidate=out/('BODYFORGE_V31_RELIEF.blend' if v31 else 'BODYFORGE_V30_TORSO.blend' if v30 else 'BODYFORGE_V29_PECTORAL.blend')
bpy.ops.wm.save_as_mainfile(filepath=str(candidate))
# Export from the saved candidate using the V21 export path, without writing the export pose back into the .blend.
bpy.ops.wm.open_mainfile(filepath=str(candidate),load_ui=False,use_scripts=False)
sc=bpy.context.scene;sc.frame_set(1)
o=bpy.data.objects['BF_Reference_FullBody_DRAFT'];c=bpy.data.objects['BF_Reference_ShortTrunks_DRAFT'];rig=bpy.data.objects['BF_Reference_Rig_DRAFT']
assert {k.name for k in o.data.shape_keys.key_blocks if not np.array_equal(co(k),arrays[k.name])}==set(deltas)
assert np.array_equal(ev(o,bpy.context.evaluated_depsgraph_get()),zero)
brows=bpy.data.objects['BF_Foundation_Brows']
colors=brows.data.color_attributes
while len(colors):colors.remove(colors[0])
o.data.color_attributes.active_color=o.data.color_attributes['Epidermis']
bpy.ops.object.select_all(action='DESELECT')
for v in [o,c,rig]+[v for v in bpy.data.objects if v.type=='MESH' and v.name.startswith('BF_Foundation_')]:v.select_set(True)
bpy.context.view_layer.objects.active=o
glb=out/('reference-body-relief31.glb' if v31 else 'reference-body-torso30.glb' if v30 else 'reference-body-pectoral29.glb')
bpy.ops.export_scene.gltf(filepath=str(glb),export_format='GLB',use_selection=True,export_animations=False,export_morph=True,export_normals=True,export_yup=True,export_vertex_color='ACTIVE',export_all_vertex_colors=False)
(out/'native-pass.json').write_text(json.dumps(dict(minima=minima.tolist(),holdout=64,vertices=int(mask.sum()),amplitude=strength,route=len(route),mixed=len(sets),garment=len(cases),worst=worst.tolist(),blend_sha=sha(candidate),glb_sha=sha(glb),source_sha=before)))
print('NATIVE_PASS',worst.tolist(),flush=True)
