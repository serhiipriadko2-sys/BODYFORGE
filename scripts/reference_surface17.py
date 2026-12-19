"""Static V17 sculpt and skin atlas for the pinned V16 topology. Units in mm."""
import bpy
import numpy as np


def g(t):
    return np.exp(-t*t)


def fade(t):
    t=np.clip(t,0,1)
    return t*t*(3-2*t)


def extremities(o,base,coords):
    x,y,z=base.T*1000
    u=abs(x)
    side=np.sign(x)
    h=fade((u-270)/49)*fade((1010-z)/75)
    # Gently unwind the distal arc, preserving the opposition of the thumb.
    curl=fade((778-z)/83)
    thumb=fade((-y-116)/32)*fade((400-u)/32)*fade((866-z)/42)*fade((z-765)/23)
    dorsal=fade((u-378+.38*(z-864))/30)
    fan=y+85-.28*(z-804)
    cords=sum(g((fan-i*(1+.006*(834-z)))/5) for i in (-22,-6,10,25))
    bumps=g((z-790-.17*fan)/10)*sum(g((fan-i)/9) for i in (-32,-10,11,30))
    hand=h*(20*curl+3*thumb+dorsal*(2.2*cords*g((z-829)/41)+3.2*bumps))
    # Patellar dome, flanking condyles, infrapatellar tendon and tibial crest.
    d=u-131+.21*(z-492)
    k=fade((z-264)/80)*fade((640-z)/70)*fade((238-u)/46)
    ant=k*fade((-y+10)/45)
    cap=g(d/24)*g((z-495)/24)
    tendon=g((d-2)/12)*g((z-450)/30)
    shin=g((d+1)/14)*g((z-377)/65)
    groove=g((abs(d)-26)/11)*g((z-486)/26)
    medial=g((d+31)/19)*g((z-548)/37)
    condyle=k*g((z-484)/23)*np.tanh(d/28)*fade((abs(d)-17)/22)
    for key in o.data.shape_keys.key_blocks:
        p=coords(key)
        p[:,0]+=.001*side*(hand+3.1*condyle)
        p[:,1]-=.001*ant*(11*cap+4*tendon+3.8*shin-3.7*groove+5*medial)
        p[:,1]+=.001*h*(.072*fan*fade((793-z)/52)+5*thumb)
        p[:,2]-=.001*h*(7*curl+10*thumb)
        key.data.foreach_set('co',p.ravel())
    o.data.update()
    bpy.context.view_layer.update()


def surface(o,base,coords):
    x,y,z=base.T*1000
    u=abs(x)
    h=fade((u-270)/49)*fade((1010-z)/75)
    d=u-131+.21*(z-492)
    k=fade((z-264)/80)*fade((640-z)/70)*fade((238-u)/46)
    ant=k*fade((-y+10)/45)
    layer=o.data.color_attributes['Epidermis']
    rgba=np.array([v.color[:] for v in layer.data])
    def pigment(mask,channels):
        rgba[:,:3]*=1+mask[:,None]*np.asarray(channels)
    pigment(ant*g((z-493)/40)*g(d/38),[-.055,-.17,-.145])
    pigment(ant*g((z-454)/16)*g(d/33),[-.07,-.09,-.09])
    pigment(h*g((z-792)/24),[-.03,-.15,-.12])
    pigment(h*fade((783-z)/38),[.01,-.12,-.08])
    pigment(h*g((z-833)/53)*fade((379-u)/20),[.04,.07,.066])
    # Dorsal nail beds in V16 bind coordinates, ordered from little to index.
    nail=np.zeros_like(x)
    for cx,cy,cz,slope,width in [(411,-68,735,.68,4.6),(415,-106,729,.95,5.2),
                                    (419,-136,729,.74,5.4),(412,-155,750,.71,5.2)]:
        t=z-cz
        r=((y-cy-.17*t)/width)**4+(t/6.4)**4
        nail=np.maximum(nail,fade((u-cx-slope*t+4)/4)*fade((2.1-r)/1.75))
    pigment(nail,[.26,.32,.39])
    for key in o.data.shape_keys.key_blocks:
        p=coords(key)
        p[:,0]+=.00046*nail*np.sign(x)
        key.data.foreach_set('co',p.ravel())
    # Correlated pigment in bind space avoids shimmering between growth levels.
    body=fade((z-150)/90)*fade((1425-z)/115)
    mottling=np.sin(.078*x+.042*z)*np.sin(.055*z-.023*y)+.5*np.sin(.16*x-.11*y+.13*z)
    pigment(body*mottling,[.024,.037,.033])
    rgba[:,:3]=np.clip(rgba[:,:3],.01,1)
    layer.data.foreach_set('color',rgba.astype(np.float32).ravel())
    nt=o.data.materials[0].node_tree
    rough=next(n for n in nt.nodes if n.type=='BSDF_PRINCIPLED').inputs['Roughness']
    link=rough.links[0].from_socket
    scale=nt.nodes.new('ShaderNodeMath')
    scale.operation='MULTIPLY'
    scale.inputs[1].default_value=.925
    nt.links.new(link,scale.inputs[0])
    nt.links.new(scale.outputs[0],rough)
    o.data.update()
    bpy.context.view_layer.update()


def skin_atlas(o,base,F):
    # Bake fine surface detail in the existing UV set. Original packed image stays intact.
    nt=o.data.materials[0].node_tree
    node=nt.nodes['Image Texture']
    source=node.image
    w,h=source.size
    pixels=np.empty(w*h*4,np.float32)
    source.pixels.foreach_get(pixels)
    rgb=pixels.reshape(h,w,4)[:,:,:3]
    loops=np.asarray([t.loops[:] for t in o.data.loop_triangles])
    uv=np.asarray([p.uv[:] for p in o.data.uv_layers[nt.nodes['UV Map'].uv_map].data])[loops]*[w,h]
    body=base[F].astype(float)*1000
    rng=np.random.default_rng(171217)
    edges=body[:,1:]-body[:,:1]
    area=np.linalg.norm(np.cross(edges[:,0],edges[:,1]),axis=1)*.5
    x,y,z=body.mean(1).T
    u=abs(x)
    anterior=fade((-y-70)/48)
    chest=g((z-1260)/83)*g(u/111)*anterior
    abdomen=g((z-1025)/114)*g(u/34)*anterior
    leg=fade((z-128)/90)*fade((765-z)/95)*fade((230-u)/30)
    arm=fade((u-250)/85)*fade((z-835)/75)*fade((1190-z)/95)
    density=.123*chest+.142*abdomen+.041*leg+.046*arm
    ids=np.repeat(np.arange(len(F)),rng.poisson(area*density))
    # Keep the strands on their source triangle, including at atlas seams.
    start=rng.dirichlet([1,1,1],len(ids))
    direction=np.column_stack([rng.normal(0,.42,len(ids))+.34*np.sign(x[ids]),rng.normal(0,.16,len(ids)),-np.ones(len(ids))])
    step=np.einsum('nij,nj->ni',np.linalg.pinv(edges[ids].transpose(0,2,1)),direction)
    step=np.column_stack([-step.sum(1),step])*rng.uniform(2.5,8,(len(ids),1))
    amount=rng.uniform(.07,.27,len(ids))*(.5+.5*chest[ids]+.22*abdomen[ids])
    coverage=np.zeros((h,w),np.float32)
    for t in np.linspace(0,1,19):
        weights=start+t*step
        valid=weights.min(1)>0
        a,b=np.einsum('ni,nij->nj',weights[valid],uv[ids[valid]]).T
        i,j=np.floor(b-.5).astype(int),np.floor(a-.5).astype(int)
        dy,dx=b-i-.5,a-j-.5
        for di,dj,weight in [(0,0,(1-dy)*(1-dx)),(1,0,dy*(1-dx)),(0,1,(1-dy)*dx),(1,1,dy*dx)]:
            np.maximum.at(coverage,((i+di)%h,(j+dj)%w),amount[valid]*(1-.55*t)*weight)
    rgb*=1-coverage[:,:,None]
    # Keratin masks on the terminal phalanges. Project each texel into bind space.
    for i in np.where((u>338)&(z<838)&(y<-42))[0]:
        tri=uv[i]
        m=(tri[1:]-tri[0]).T
        if abs(np.linalg.det(m))<1e-7:continue
        lo=np.maximum(np.floor(tri.min(0)).astype(int),0)
        hi=np.minimum(np.ceil(tri.max(0)).astype(int),[w,h])
        j,r=np.mgrid[lo[0]:hi[0],lo[1]:hi[1]].reshape(2,-1)
        ab=(np.column_stack([j,r])+.5-tri[0])@np.linalg.inv(m).T
        ok=(ab.min(1)>=0)&(ab.sum(1)<=1)
        if not ok.any():continue
        j,r=j[ok],r[ok]
        X,Y,Z=(body[i,0]+ab[ok]@edges[i]).T
        X=abs(X)
        for cx,cy,cz,slope,width in [(411,-68,735,.68,4.5),(413,-106,729,.95,5.1),
                                      (419,-136,729,.74,5.1),(412,-155,750,.71,5.1),(365,-174,811,0,6.2)]:
            t=Z-cz
            across=(X-cx if cz==811 else Y-cy-.17*t)
            face=(-Y-171 if cz==811 else X-cx-slope*t+5)
            dist=((across/width)**4+(t/5.8)**4)**.25
            mask=fade(face/2.6)
            rim=mask*g((dist-1)/.16)
            inner=mask*fade((1-dist)/.2)
            rgb[r,j]*=1-.115*rim[:,None]
            rgb[r,j]+=inner[:,None]*([.17,.14,.12]+fade((-t-3)/2)[:,None]*.21)
    np.clip(pixels,0,1,out=pixels)
    img=bpy.data.images.new('BF_Dermal_17',width=w,height=h,alpha=False)
    img.colorspace_settings.name=source.colorspace_settings.name
    img.pixels.foreach_set(pixels)
    img.update()
    img.pack()
    node.image=img
    source.use_fake_user=True
    print('Baked',len(ids),'strand candidates',flush=True)
