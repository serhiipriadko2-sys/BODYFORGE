"""Local-only V11. Run with factory startup, autoexec disabled and Blender 5.2.
Reads a SHA-pinned V9. Always writes a new private QA directory.
The output contains the owner's reference inside the .blend. Do not publish.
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
import struct
out=root/'reference-clearance-run01';GLB=out/'reference-body-clearance.glb'
o,c,rig=load(out/'BODYFORGE_REFERENCE_CLEARANCE.blend')
assert sha(out/'BODYFORGE_REFERENCE_CLEARANCE.blend')=='cb394d0a55fc1ef3f2699cf35a0ec1f38bd3da191d99dc6423fdfc9f2467c93f'
base=coords(o.data.shape_keys.key_blocks[0])
P=base;F=tri(o);CF=tri(c)
sourceMeta=meta();sourceW=weights(o)
originalContacts=accessories()
old={k.name:coords(k) for k in o.data.shape_keys.key_blocks}
ctrl=bpy.data.objects['BF_REFERENCE_LEVELS_0_TO_12']
zones='shoulders biceps triceps forearms chest abs obliques quads hamstrings glutes calves traps lats midback lowerback'.split()
pose([0,0,0],1)
def stance():
    for side,sign in [('L',1),('R',-1)]:
        b=rig.pose.bones['upperarm_'+side];b.rotation_mode='QUATERNION'
        axis=b.bone.matrix_local.to_quaternion().inverted()@Vector((0,1,0))
        b.rotation_quaternion=Quaternion(axis,math.radians(sign*11))
    bpy.context.view_layer.update()
stance()

def fade(t):
    t=np.clip(t,0,1)
    return t*t*(3-2*t)
def g(t):return np.exp(-t*t)
def finish_shoulders(p,mask):
    # Only the lateral deltoid, beyond the protected armpit.
    i=F.ravel();j=np.roll(F,1,axis=1).ravel()
    counts=np.bincount(i,minlength=len(p)).clip(min=1)
    for _ in range(3):
        around=np.column_stack([np.bincount(i,weights=axis[j],minlength=len(p))/counts for axis in p.T])
        p+=(around-p)*mask[:,None]*.45
    return p
def sculpt():
    x,y,z=base.T*1000;u=abs(x);side=np.sign(x)
    front=fade((-y-41)/58);back=fade((y-14)/58)
    # The central origin and the oblique outer border of the pec stay distinct.
    border=1200+.00265*(u-63)**2+17*fade((u-90)/60)
    shell=front*fade((180-u)/35)*fade((z-1150)/53)*fade((1386-z)/45)
    pec=shell*(1-.81*g(u/14))
    belly=g((u-80)/78)*g((z-border-42)/55)
    under=g((z-border+3)/16)*g((u-72)/75)
    cleavage=shell*g(u/13)*g((z-1258)/72)
    ridge=front*g((z-1357-.19*u)/12)*g((u-61)/65)
    chest=pec*(9*belly-2.2*under)-2.5*cleavage+2*ridge
    # Abdominal intersections are slightly asymmetric across linea alba.
    core=front*fade((z-928)/60)*fade((1212-z)/54)
    row=z+side*2.6-.0018*(u-24)**2
    absField=(g((row-1164)/21)+1.14*g((row-1111)/21)+g((row-1055)/22)+.52*g((row-990)/43))
    six=core*(absField*g((u-34)/34)-.42*g(u/11)*g((z-1112)/112)-.22*g((u-68)/11)*g((z-1090)/86))
    serr=front*fade((z-1058)/67)*fade((1220-z)/50)*g((u-101)/33)
    fingers=sum(g((z-h-.73*(u-90))/15) for h in (1094,1135,1174))
    blade=back*fade((z-1010)/90)*fade((1420-z)/62)
    rear=blade*(6*g((u-92+.36*(z-1270))/42)*g((z-1275)/52)-4*g((u-43-.34*(z-1230))/18)*g((z-1260)/69))
    groove=back*g(u/15)*fade((z-917)/112)*fade((1430-z)/60)
    lumbar=back*g((u-34-.08*(z-1050))/20)*g((z-1099)/127)
    flank=back*g((u-106-.36*(z-1150))/40)*g((z-1162)/85)
    # Localized changes to relaxed shoulder insertion and obliques.
    waist=g((z-1080)/78)*fade((u-69)/56)*fade((165-u)/25)
    shoulder=fade((u-143)/48)*fade((z-1177)/90)*fade((1400-z)/70)
    headgate=fade((1412-z)/24)
    protect=1-fade((77-abs(u-183))/44)*fade((73-abs(z-1205))/47)*fade((y+46)/44)
    b=base.copy()
    b[:,1]+=.001*headgate*(-chest-.12*six-.4*serr*fingers+.55*rear-1.4*groove+1.3*lumbar)
    b[:,0]+=.001*side*(-6.5*shoulder+1.4*waist+3*fade((u-77)/60)*fade((208-u)/29)*g((z-963)/39)*fade((z-940)/28))
    b=base+(b-base)*protect[:,None]
    for k in o.data.shape_keys.key_blocks:
        d=old[k.name]-base
        if k.name.startswith('CHEST_'):
            d[:,1]*=1-.4*shell
            d[:,1]-=.001*((4 if k.name.endswith('VOLUME') else 3.5)*pec*belly-2.6*pec*under-1.2*cleavage+1.2*ridge)
        elif k.name.startswith('ABS_'):
            d[:,1]*=1-.28*core
            d[:,1]-=.001*(3.5 if k.name.endswith('VOLUME') else 11.4)*six
            d[:,1]+=.006*core*g((z-1072)/122)*g(u/88)
        elif k.name.startswith('OBLIQUES_'):
            d[:,0]*=1-.56*waist
            d[:,1]-=.001*2.55*serr*(fingers-.35)
        elif k.name=='MIDBACK_RELIEF':
            d[:,1]+=.001*(1.32*rear-1.31*groove)
        elif k.name=='LOWERBACK_RELIEF':d[:,1]+=.001*(4.3*lumbar-1.2*groove)
        elif k.name=='LATS_RELIEF':d[:,1]+=.006*flank
        elif k.name=='TRAPS_RELIEF':d[:,1]+=.004*blade*g((u-32-.61*(z-1310))/29)
        elif k.name=='SHOULDERS_VOLUME':
            d[:,0]-=.001*side*shoulder*g((z-1280)/64)
        elif k.name.startswith('CALVES_'):d[:,0]*=1-.26*g((z-320)/81)
        # Deltoid insertion, biceps, triceps and flexor planes in rest space.
        da=u-(175+.52*(1315-z));cap=fade((u-150)/45)*fade((z-1160)/59)*fade((1390-z)/70)
        if k.name=='SHOULDERS_RELIEF':
            d[:,1]-=.005*cap*fade((-y+10)/60)*g((z-1310+.46*(u-194))/48)
            d[:,1]+=.004*cap*fade((y-5)/44)*g((z-1290)/38)
            d[:,0]+=.001*side*cap*(1.5*g((z-1302)/42)-1.5*g((z-1228)/28))
        elif k.name=='BICEPS_RELIEF':
            d[:,1]+=.005*g((da+29)/14)*g((z-1179)/59)*fade((-y-3)/30)*fade((u-207)/28)
            d[:,1]-=.009*fade((-y+5)/38)*g((da-1)/24)*g((z-1170)/64)*fade((u-199)/33)
        elif k.name=='TRICEPS_RELIEF':
            d[:,1]+=.006*fade((y-10)/41)*g((da+5)/28)*g((z-1191)/61)*fade((u-194)/39)
        elif k.name=='FOREARMS_RELIEF':
            d[:,1]-=.0055*fade((-y+15)/54)*g((u-317+.53*(z-1020))/18)*g((z-1017)/71)
        elif k.name=='QUADS_RELIEF':
            band=fade((710-z)/46)*fade((z-492)/58)*fade((-y-22)/44)*fade((u-14)/38)*fade((238-u)/36)
            d[:,1]-=.001*band*(8*g((u-115-.13*(z-630))/27)+6*g((u-73)/22)*g((z-563)/51)+6*g((u-173)/23)*g((z-635)/61)-2.5*g((u-145)/12))
        elif k.name=='HAMSTRINGS_RELIEF':
            d[:,1]+=.005*fade((y-8)/33)*fade((700-z)/50)*fade((z-490)/55)*g((u-145-.21*(z-592))/24)
        if k.name=='QUADS_VOLUME':
            d[:,1]*=1-.31*fade((719-z)/50)*fade((z-505)/65)
        if k.name=='CALVES_RELIEF':
            d[:,1]+=.005*fade((y-22)/50)*g((z-345)/65)*(g((u-104)/24)-.6*g((u-151)/14)+g((u-178)/21))
        if k.name=='LATS_VOLUME':
            d[:,0]+=.009*side*fade((u-75)/54)*fade((183-u)/30)*g((z-1154)/60)*fade((z-1060)/46)
        if k.name=='OBLIQUES_VOLUME':
            d[:,0]-=.004*side*waist
        if k.name=='CHEST_RELIEF':
            d[:,1]+=.0045*front*g((u-148+.37*(z-1260))/13)*g((z-1280)/54)
        if k.name=='ABS_RELIEF':
            d[:,1]+=.004*core*(g((row-1138)/10)+g((row-1084)/10))*g((u-36)/30)
        d=old[k.name]-base+(d-(old[k.name]-base))*protect[:,None]
        new=b+d
        band=fade((z-942)/24)+fade((708-z)/24)+fade((u-229)/55)
        new=old[k.name]+(new-old[k.name])*np.minimum(1,band[:,None])
        new[(z<180)|(z>1430)]=old[k.name][(z<180)|(z>1430)]
        new=finish_shoulders(new,fade((u-208)/44)*fade((z-1180)/67)*fade((1380-z)/64))
        k.data.foreach_set('co',new.ravel())
    o.data.update();bpy.context.view_layer.update()
sculpt()

def skin():
    x,y,z=base.T*1000;u=abs(x)
    tint=np.tile(np.array([.96,.88,.84]),(len(x),1))
    def tone(mask,rgb):
        tint[:]*=1-np.asarray(rgb)[None,:]*mask[:,None]
    face=fade((-y-68)/52)*fade((z-1430)/43)
    jaw=fade((1527-z-11*g(u/33)+.58*u)/26)*fade((z-1446)/36)
    stubble=face*jaw*(1-g((z-1506)/10)*g(u/22))
    rng=np.random.default_rng(16824)
    grain=rng.uniform(-1.,1.,len(x))
    tone(stubble,[.39,.31,.24])
    tone(face*g((z-1519)/5)*g((u-12)/14),[.21,.19,.14])
    tone(stubble*grain,[.076,.069,.066])
    tone(face*g((z-1576)/18)*g((u-33)/22),[.42,.45,.46])
    tone(face*g((z-1590-.12*u)/8)*g((u-33)/33),[.31,.31,.31])
    tone(face*g((z-1507)/7)*g(u/24),[.15,.32,.26])
    tone(face*g((z-1540)/26)*g((u-46)/29),[.04,.13,.09])
    tone(grain,[.034,.038,.04])
    # Subtle pigment over the existing packed material. Keep the original UV layout.
    tone(g((u-109)/12)*g((z-1249)/10)*fade((-y-40)/56),[.37,.54,.48])
    tone(g(x/9)*g((z-1050)/7)*fade((-y-40)/60),[.31,.39,.4])
    tone(g(x/33)*g((z-1276)/84)*fade((-y-40)/60),[.06,.066,.067])
    rgba=np.column_stack([np.clip(tint,.02,1),np.ones(len(x))]).astype(np.float32)
    attr=o.data.color_attributes.new(name='Epidermis',type='FLOAT_COLOR',domain='POINT')
    attr.data.foreach_set('color',rgba.ravel())
    nodes=o.data.materials[0].node_tree
    socket=next(n for n in nodes.nodes if n.type=='BSDF_PRINCIPLED').inputs['Base Color']
    source=socket.links[0].from_socket
    mix=nodes.nodes.new('ShaderNodeMixRGB');mix.blend_type='MULTIPLY';mix.inputs[0].default_value=1
    col=nodes.nodes.new('ShaderNodeVertexColor');col.layer_name=attr.name
    col.location=(-650,380);mix.location=(-300,350)
    nodes.links.new(source,mix.inputs[1]);nodes.links.new(col.outputs[0],mix.inputs[2]);nodes.links.new(mix.outputs[0],socket)
skin()

def detail():
    for name in ('BF_Foundation_Hair_reference_swept','BF_Foundation_Brows'):
        obj=bpy.data.objects[name]
        assert not obj.data.shape_keys
        ar=ev(obj)*1000
        x,y,z=ar.copy().T;u=abs(x)
        if 'Hair' in name:
            top=fade((z-1628)/64)
            edge=fade((z-1570)/55)*fade((-y-46)/60)*g((z-1632)/29)
            ar[:,2]+=top*fade((-y-15)/82)*(3+3*np.sin((x+8)/25)+1.8*np.cos(y/15+x/24)+1.4*np.sin(x/7+y/5))-edge*(8*g((x-7)/24)-6*g((u-51)/19))
            ar[:,1]-=edge*3+top*6*fade((-y-39)/68)
            ar[:,0]+=top*fade((-y-45)/65)*(6+3*np.sin(y/14))+np.sign(x)*fade((z-1570)/46)*g((z-1648)/46)*3.7
        else:
            ar[:,2]+=(z-1593)*.48-4.3-.97*g((u-22)/17)
            # Transfer the original root lift to the new brow line along the face normal.
            skull=tree(ev(o),F)
            def forehead(pos):
                v=skull.ray_cast(Vector((pos[0]*.001,-.22,pos[2]*.001)),Vector((0,1,0)),.20)[0]
                assert v is not None
                return v.y*1000
            source=ev(obj)*1000
            lift=np.array([forehead(p) for p in source])-source[:,1]
            ar[:,1]=np.array([forehead(p) for p in ar])-np.clip(lift+.10,-.06,1.3)
        inv=np.asarray(obj.matrix_world.inverted());v=(ar*.001)@inv[:3,:3].T+inv[:3,3]
        assert np.isfinite(v).all()
        obj.data.vertices.foreach_set('co',v.astype(np.float32).ravel());obj.data.update()
    bpy.context.view_layer.update()
detail()

# Corneal and lid complexes follow the same local map to preserve lid contacts.
def orbit(p):
    x,y,z=p.T*1000
    w=fade((-y-84)/30)*fade((34-abs(abs(x)-33))/13)*fade((26-abs(z-1573))/12)
    q=p.copy()
    q[:,2]-=.001*w*((z-1573)*.095+.36)
    return q
def gaze():
    for k in o.data.shape_keys.key_blocks:
        k.data.foreach_set('co',orbit(coords(k)).ravel())
    o.data.update()
    for n in ['Eye_L','Eye_R','Lashes_reference']:
        obj=bpy.data.objects['BF_Foundation_'+n]
        v=orbit(ev(obj));inv=np.asarray(obj.matrix_world.inverted())
        local=v@inv[:3,:3].T+inv[:3,3]
        obj.data.vertices.foreach_set('co',local.astype(np.float32).ravel());obj.data.update()
    bpy.context.view_layer.update()
gaze()
key=bpy.data.objects['ReferenceKey'];key.location=(-2.2,-3.25,3.9);key.rotation_euler=(Vector((0,0,1.1))-key.location).to_track_quat('-Z','Y').to_euler();key.data.energy=438;key.data.size=2.1
bpy.data.objects['ReferenceFill'].data.energy=82
bpy.data.objects['ReferenceRim'].data.energy=175
bpy.context.scene.view_settings.look='AgX - Medium High Contrast'
# UV-local material bake on a new packed Blender datablock. Positions in bind space.
def noise(x,y,z,step,seed):
    # Continuous, aperiodic value noise across UV islands, measured in millimeters.
    grid=np.column_stack((x,y,z))/step
    cell=np.floor(grid).astype(np.int64)
    q=fade(grid-cell)
    value=np.zeros_like(x)
    for i in [0,1]:
        for j in [0,1]:
            for k in [0,1]:
                h=((cell[:,0]+i)*73856093)^((cell[:,1]+j)*19349663)^((cell[:,2]+k)*83492791)^seed
                h=(h^(h>>16))*0x45d9f3b
                h=(h^(h>>16))*0x45d9f3b
                v=((h^(h>>16))&65535)/32767.5-1
                value+=v*(q[:,0] if i else 1-q[:,0])*(q[:,1] if j else 1-q[:,1])*(q[:,2] if k else 1-q[:,2])
    return value
def bake(mesh,label):
    mat=mesh.data.materials[0];nodes=mat.node_tree
    tex=next(n for n in nodes.nodes if n.type=='TEX_IMAGE' and n.image.name in ('skin-reference-detail.png','tailoring-color.png'))
    source=tex.image
    source.use_fake_user=True
    w,h=source.size
    uv=mesh.data.uv_layers.active
    a=np.empty(len(uv.data)*2,np.float32);uv.data.foreach_get('uv',a)
    st=a.reshape(-1,2)*[w,h]-.5
    geo=coords(mesh.data.shape_keys.key_blocks[0])*1000
    f=tri(mesh)
    loops=np.array([t.loops[:] for t in mesh.data.loop_triangles])
    slopes=st[loops]
    xyz=np.zeros((h,w,3),np.float32);ok=np.zeros((h,w),bool)
    # Batched barycentric coverage, including narrow triangles on seams.
    lo=np.maximum(0,np.ceil(slopes.min(1))).astype(int)
    hi=np.minimum([w-1,h-1],np.floor(slopes.max(1))).astype(int)
    edges=slopes[:,1:]-slopes[:,:1]
    det=edges[:,0,0]*edges[:,1,1]-edges[:,0,1]*edges[:,1,0]
    dims=hi-lo+1;count=dims[:,0]*dims[:,1];count[(dims.min(1)<=0)|(abs(det)<1e-8)]=0
    for start in range(0,len(f),600):
        n=count[start:start+600];ids=np.repeat(np.arange(start,start+len(n)),n)
        seq=np.arange(len(ids))-np.repeat(np.cumsum(n)-n,n)
        ix=lo[ids,0]+seq%dims[ids,0];iy=lo[ids,1]+seq//dims[ids,0]
        dx=ix-slopes[ids,0,0];dy=iy-slopes[ids,0,1]
        u=(edges[ids,1,1]*dx-edges[ids,1,0]*dy)/det[ids];v=(edges[ids,0,0]*dy-edges[ids,0,1]*dx)/det[ids]
        take=(u>=-1e-7)&(v>=-1e-7)&(u+v<=1.0000001)
        ix,iy,ids,u,v=[t[take] for t in [ix,iy,ids,u,v]]
        aa,bb,cc=geo[f[ids]].transpose(1,0,2)
        xyz[iy,ix]=aa+u[:,None]*(bb-aa)+v[:,None]*(cc-aa)
        ok[iy,ix]=True
    print(label,'covered',ok.sum(),flush=True)
    assert ok.sum()>100000
    for it in range(3):
        before=ok.copy()
        for i,j in [(0,1),(0,-1),(1,0),(-1,0)]:
            mask=np.roll(before,(i,j),axis=(0,1))&~ok
            yy,xx=np.nonzero(mask)
            valid=(xx-j>=0)&(xx-j<w)&(yy-i>=0)&(yy-i<h)
            yy=yy[valid];xx=xx[valid];xyz[yy,xx]=xyz[yy-i,xx-j];ok[yy,xx]=True
    rng=np.random.default_rng(16122026)
    buf=np.empty(w*h*4,np.float32);source.pixels.foreach_get(buf)
    pix=buf.reshape(h,w,4)
    for row in range(0,h,96):
        sel=slice(row,row+96);mask=ok[sel];x,y,z=xyz[sel][mask].T;u=abs(x)
        rgb=pix[sel][mask,:3]
        grain=rng.standard_normal(x.shape).astype(np.float32)
        if mesh==o:
            face=fade((-y-63)/60)*fade((z-1444)/38)
            chest=fade((-y-22)/70)*g((z-1240)/84)*g((u-33)/70)
            beard=face*(fade((1524-z+.46*u)/18)*fade((z-1459)/28)*(1-g((z-1506)/10)*g(u/26))+.3*g((z-1519)/5)*g((u-13)/12))
            follicles=fade((grain-1.1)/.97)
            dermis=.64*noise(x,y,z,3.1,3641)+.36*noise(x,y,z,14.5,5371)
            pigment=.033*grain+.044*dermis-follicles*(.32*beard+.27*chest+.038)
            areola=g((u-108)/8.3)*g((z-1249)/7.6)*fade((-y-45)/53)
            navel=g(x/7)*g((z-1051)/3.9)*fade((-y-53)/50)
            pigment-=.38*navel+.14*areola
            pigment-=.19*g((u-108)/3.6)*g((z-1249)/3.3)*fade((-y-45)/53)
            rgb*=np.clip(1+pigment[:,None],.18,1.38)
        else:
            front=fade((-y-21)/70)
            belt=z-915-.00045*u**2
            thread=np.sin(4.1*z)*np.cos(3.3*x+.4*y)
            seam=g((z-752)/1.7)+.7*g((z-748)/1.6)+g(belt/1.7)+front*g((u-61+.26*(z-836))/2.5)*g((z-817)/88)
            grain=.045*grain+.039*thread
            rgb*=np.clip(1.03+grain+.18*seam-.15*fade(belt/4),.7,2)[:,None]
        pix[sel][mask,:3]=np.clip(rgb,0,1)
    assert np.isfinite(buf).all()
    img=bpy.data.images.new(label,width=w,height=h,alpha=False,float_buffer=False)
    img.colorspace_settings.name='sRGB';img.pixels.foreach_set(buf);img.update();img.pack();assert img.packed_file
    tex.image=img
bake(o,'BF_Dermal_16.png')
bake(c,'BF_Trunks_16.png')

new={k.name:coords(k) for k in o.data.shape_keys.key_blocks}
updated=meta()
assert len(new)==31 and len(rig.data.bones)==19 and sourceMeta[1:5]==updated[1:5]
assert sourceMeta[0][:3]==updated[0][:3] and sourceMeta[0][4]==updated[0][4]
assert np.array_equal(sourceW,weights(o))
guard=(base[:,2]<.18)|((abs(base[:,0])<.228)&(base[:,2]>.709)&(base[:,2]<.941))
assert all(np.array_equal(old[n][guard],new[n][guard]) for n in new)
assert all(np.array_equal(new[n][base[:,2]>1.45],new['Basis'][base[:,2]>1.45]) for n in new)
after=accessories()
contacts={n:{'before':len(a),'after':len(after[n]),'added':sorted(after[n]-a),'removed':sorted(a-after[n])} for n,a in originalContacts.items()}
print('contacts',[(n,r['before'],r['after'],len(r['added'])) for n,r in contacts.items()],flush=True)
for n in contacts:
    if 'Eye' in n or 'Lash' in n: assert not contacts[n]['added'],n

# Static levels only. Keep the V9 rig and existing game progression coefficients.
reference=[]
for fr in range(1,14):
    pose([0,0,0],fr)
    reference.append(ev(o))
pose([0,0,0],1)
states=[[i]*15 for i in range(13)]+[[lv if j==k else 0 for j in range(15)] for k in range(15) for lv in range(1,13)]
rng=np.random.default_rng(6121641)
states+=rng.integers(0,13,(64,15)).tolist()
states+=[[lv]*15 for lv in (.5,2.75,4.25,5.5,6.25,8.75,9.5,11.75)]
# Store only an isolated candidate. Reopen before measuring.
from tempfile import mkdtemp
final=Path(mkdtemp(dir=root,prefix='reference-physique-replay-'))
print('REPLAY',str(final),flush=True)
blend=final/'BODYFORGE_REFERENCE_PHYSIQUE.blend'
bpy.context.scene['visual_acceptance']='V11 visual candidate. Human review pending.'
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
glb=final/'reference-body-physique-tint.glb'
bpy.ops.export_scene.gltf(filepath=str(glb),export_format='GLB',use_selection=True,export_animations=False,export_morph=True,export_normals=True,export_yup=True,export_vertex_color='ACTIVE',export_all_vertex_colors=False)
report=dict(cases=len(states),states=states,quality=results,files=[(p.name,p.stat().st_size,sha(p)) for p in (blend,glb)])
with (final/'author.json').open('x') as file:json.dump(report,file,allow_nan=False)
print('V11',report['files'])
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
assert len(before)==len(now) and len(set(before)&set(now))==len(set(before))-2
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
print('V11_VISUAL_REPLAY_PASS',out)
