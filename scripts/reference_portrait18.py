"""V18 static portrait and material pass, for the pinned V17 mesh and atlases."""
import math
import bpy
import numpy as np
from mathutils import Vector


def g(t):
    return np.exp(-t*t)


def fade(t):
    t=np.clip(t,0,1)
    return t*t*(3-2*t)


def face(o,base,coords):
    x,y,z=base.T*1000
    u=abs(x)
    mask=fade((z-1435)/32)*fade((1561-z)/14)*fade((-y-48)/50)
    chin=g((z-1468)/19)*g(u/38)
    cheek=g((u-47)/21)*g((z-1522)/23)
    lip=g((z-1504)/10)*g(u/31)
    tip=g((z-1538)/11)*g(u/11)*fade((-y-137)/17)
    for k in o.data.shape_keys.key_blocks:
        p=coords(k)
        p[:,0]+=.001*mask*np.sign(x)*(1.5*cheek-2.1*g((z-1491)/29)*g((u-53)/23)-1.15*lip*fade(u/23))
        p[:,1]-=.001*mask*(1.1*cheek-1.8*tip+1.3*lip-1.8*chin)
        p[:,2]+=.001*mask*(1.1*chin+1.3*tip+1.9*lip*fade((u-8)/17))
        k.data.foreach_set('co',p.ravel())
    attr=o.data.color_attributes['Epidermis']
    rgba=np.array([v.color[:] for v in attr.data])
    eyes=fade((-y-72)/48)*g((u-33)/23)*g((z-1576)/10)
    beard=mask*fade((1524-z+.56*u)/20)*(1-.78*lip)
    rgba[:,:3]*=1-eyes[:,None]*[.31,.32,.28]
    rgba[:,:3]*=1-(mask*lip)[:,None]*[.1,.17,.13]
    rgba[:,:3]*=1-beard[:,None]*[.095,.064,.044]
    rgba[:,:3]*=1-(mask*g((z-1517)/4.6)*g((u-11)/14))[:,None]*[.12,.09,.075]
    attr.data.foreach_set('color',rgba.astype(np.float32).ravel())
    o.data.update()
    bpy.context.view_layer.update()


def set_world_mm(obj,points):
    inv=np.asarray(obj.matrix_world.inverted())
    v=(points*.001)@inv[:3,:3].T+inv[:3,3]
    obj.data.vertices.foreach_set('co',v.astype(np.float32).ravel())
    obj.data.update()
    bpy.context.view_layer.update()



def groom(o,F,tree,ev):
    skull=tree(ev(o),F)
    def depth(p):
        q=skull.ray_cast(Vector((p[0]*.001,-.22,p[2]*.001)),Vector((0,1,0)),.2)[0]
        assert q is not None
        return q.y*1000
    # Rebuild brow fibres along the ridge with overlapping tapered tips.
    brow=bpy.data.objects['BF_Foundation_Brows']
    inverse=brow.matrix_world.inverted()
    rng=np.random.default_rng(181219)
    vertices=[]
    quads=[]
    for side in (-1,1):
        for _ in range(890):
            s=rng.beta(1.07,1.4)
            u=11.6+46*s
            offset=rng.uniform(-1,1)
            length=rng.uniform(3.2,7.8)
            width=rng.uniform(.06,.163)
            a=rng.uniform(-1.2,1.2)
            def ridge(t):
                return 1582.3+4.54*np.sin(2.94*t)-2.6*t*t+side*.39
            first=len(vertices)
            for i in range(6):
                t=i/5
                xx=u+length*t*(.44+.61*fade(s/.35))
                zz=ridge((xx-13)/45)+offset*(4.65-2.55*s**2)+a
                zz+=t*(4.1-5.35*s-2*offset)+.95*np.sin(math.pi*t)
                for sign in (-1,1):
                    p=np.array([side*xx,0.,zz+sign*width*(1-.91*t)])
                    p[1]=depth(p)-(-.06+.41*fade(t/.45)+.31*np.sin(t*2.9))
                    vertices.append(inverse@Vector(p*.001))
                j=first+2*i
                if i:
                    q=(j-2,j,j+1,j-1)
                    quads.append(q if side==1 else q[::-1])
    brow.data.clear_geometry()
    brow.data.from_pydata(vertices,[],quads)
    brow.data.update()
    bpy.context.view_layer.update()
    hair=bpy.data.objects['BF_Foundation_Hair_reference_swept']
    h=ev(hair)*1000
    x,y,z=h.copy().T
    front=fade((-y-75)/44)
    edge=fade((z-1599)/26)*fade((1667-z)/28)*front
    top=fade((z-1651)/59)
    h[:,2]+=edge*(2.6+4.4*g((abs(x)-44)/17)+.68*np.sin(.22*x))-top*(7+1.7*np.sin(.12*x))
    h[:,0]+=top*(9+.022*x)
    h[:,1]-=edge*.85+top*front*2.1
    for i in np.where((top+edge)>0)[0]:
        p=Vector(h[i]*.001)
        near,n,_,dist=skull.find_nearest(p)
        gap=(p-near).dot(n)
        if gap<.00095:
            h[i]+=np.array(n)*(.95-1000*gap)
    set_world_mm(hair,h)
    attr=hair.data.color_attributes['HairColor']
    rgba=np.array([v.color[:] for v in attr.data])
    band=.5+.5*np.sin(.53*x-.27*z+.13*y)
    rgba[:,:3]*=1+(.55*top*band+.28*front*band+.44*edge)[:,None]*[1,.89,.78]
    attr.data.foreach_set('color',rgba.astype(np.float32).ravel())
    hair.data.update()
    bpy.context.view_layer.update()
    # Sample the actual anterior hairline. Fine tapered ribbons follow the swept guide.
    import bmesh
    bm=bmesh.new()
    bm.from_mesh(hair.data)
    col=bm.verts.layers.float_color.get('HairColor')
    if col is None:col=bm.verts.layers.color['HairColor']
    hair.data.calc_loop_triangles()
    shell=tree(ev(hair),np.array([t.vertices[:] for t in hair.data.loop_triangles]))
    inverse=hair.matrix_world.inverted()
    rng=np.random.default_rng(181217)
    def cast(t,u,z):
        hit=t.ray_cast(Vector((u*.001,-.23,z*.001)),Vector((0,1,0)),.19)[0]
        return hit.y*1000 if hit is not None else None
    line=[]
    for u in range(-63,64):
        levels=[j for j in range(1608,1650) if cast(shell,u,j) is not None]
        line.append(min(levels) if levels else 1630)
    for _ in range(975):
        u=rng.uniform(-60,60)
        root=np.interp(u,np.arange(-63,64),line)-rng.uniform(.2,4.8)*(1+.25*np.sin(.52*u))
        drift=2.9+4.3*np.tanh((u+39)/9)+rng.normal(0,1.9)
        height=rng.uniform(7,15)
        width=rng.uniform(.042,.139)
        value=np.array([.050,.026,.014,1.])
        value[:3]*=rng.uniform(.48,1.48)
        prev=None
        for f in np.linspace(0,1,6):
            xx=u+drift*f**1.08
            zz=root+height*f
            yy=cast(skull,xx,zz)
            if yy is None:break
            outer=cast(shell,xx,zz)
            yy-=.34+1.1*np.sin(f*math.pi)
            if outer is not None:yy=min(yy,outer+.2)
            row=[]
            for sign in (-1,1):
                pos=Vector((xx+sign*width*(1-.9*f),yy,zz))*.001
                v=bm.verts.new(inverse@pos)
                v[col]=[*(1.055*value[:3]**(1/2.4)-.055),1.]
                row.append(v)
            if prev:
                face=bm.faces.new([prev[0],prev[1],row[1],row[0]])
                face.smooth=True
            prev=row
    bm.to_mesh(hair.data)
    bm.free()
    hair.data.update()
    bpy.context.view_layer.update()


def microrelief(o):
    nt=o.data.materials[0].node_tree
    normal=nt.nodes['Image Texture.001']
    rough=nt.nodes['Image Texture.002']
    w,h=normal.image.size
    assert (w,h)==tuple(rough.image.size)==(3072,2048)
    assert normal.image.colorspace_settings.name==rough.image.colorspace_settings.name=='Non-Color'
    def smooth(v):
        for axis in (0,1):
            v=(np.roll(v,1,axis)+2*v+np.roll(v,-1,axis))*.25
        return v
    rng=np.random.default_rng(181218)
    # Height depressions and a smaller grain field in atlas texels.
    pits=np.maximum(rng.standard_normal((h,w),dtype=np.float32)-1.47,0)
    pits=smooth(pits)
    relief=.018*rng.standard_normal((h,w),dtype=np.float32)-.49*pits
    def slope(axis):
        return .5*(np.roll(relief,-1,axis)-np.roll(relief,1,axis))
    for slot,name in [(normal,'BF_Normal_18'),(rough,'BF_Roughness_18')]:
        buf=np.empty(w*h*4,np.float32)
        slot.image.pixels.foreach_get(buf)
        a=buf.reshape(h,w,4)
        if slot==normal:
            v=2*a[:,:,:3]-1
            v[:,:,0]-=slope(1)
            v[:,:,1]-=slope(0)
            v/=np.linalg.norm(v,axis=2,keepdims=True)
            a[:,:,:3]=v*.5+.5
        else:
            r=a[:,:,0]+.17*(pits-pits.mean())+.035*smooth(rng.standard_normal((h,w),dtype=np.float32))
            a[:,:,:3]=np.clip(r,.32,.79)[:,:,None]
        assert np.isfinite(buf).all()
        print(name,a[:,:,0].mean(),a[:,:,0].std())
        img=bpy.data.images.new(name,width=w,height=h,alpha=False)
        img.colorspace_settings.name='Non-Color'
        img.pixels.foreach_set(buf)
        img.update()
        img.pack()
        slot.image.use_fake_user=True
        slot.image=img
    bpy.context.view_layer.update()


def iris():
    eyes=[bpy.data.objects['BF_Foundation_Eye_'+side] for side in ('L','R')]
    maps=[next(n for n in eye.data.materials[0].node_tree.nodes if n.type=='TEX_IMAGE') for eye in eyes]
    source=maps[0].image
    assert source==maps[1].image and source.name=='eye-surface.png'
    w,h=source.size
    buf=np.empty(w*h*4,np.float32)
    source.pixels.foreach_get(buf)
    rgb=buf.reshape(h,w,4)[:,:,:3]
    # Bound the pigment pass to the original iris annulus. Keep sclera and pupil.
    i,j=np.where((rgb[:,:,0]>.08)&(rgb[:,:,0]<.49))
    x=j+.5-w/2
    y=i+.5-h/2
    r=np.hypot(x,y)
    t=np.arctan2(y,x)
    print('Iris range',min(r),max(r))
    u=(r-min(r))/np.ptp(r)
    phase=t+.011*np.sin(t*19+u*4)+.006*np.sin(12*u)
    fibres=.5*np.sin(111*phase)+.28*np.sin(158*phase+u*3)+.21*np.cos(273*phase)
    outer=fade((u-.78)/.2)
    hazel=(1+fibres*.36+.13*np.cos(27*phase)-.24*outer)[:,None]
    rgb[i,j]=np.clip(rgb[i,j]*hazel*[1.08,1.34,1.38]+[.005,.015,.015],0,1)
    img=bpy.data.images.new('BF_Iris_18',width=w,height=h,alpha=False)
    img.colorspace_settings.name=source.colorspace_settings.name
    img.pixels.foreach_set(buf)
    img.update()
    img.pack()
    source.use_fake_user=True
    for node in maps:node.image=img
