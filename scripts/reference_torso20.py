"""V20 athletic contour pass. Directional sculpt deltas use the V19 bind mesh in mm."""
import bpy
import numpy as np
from reference_portrait18 import fade, g


def shape(o, base, coords):
    x,y,z = base.T*1000
    u = abs(x)
    sign = np.sign(x)
    band = fade((z-949)/51)*fade((1415-z)/42)
    front = band*fade((-y-45)/57)
    back = band*fade((y-17)/53)
    pec = front*fade((165-u)/35)*fade((u-2)/24)
    axilla = g((u-142+.46*(z-1288))/15)*g((z-1293)/51)
    border = 1195+.0038*(u-63)**2+2.2*np.tanh(x/42)
    shoulder = band*fade((u-133)/52)*fade((z-1194)/60)
    arm = band*fade((u-151)/34)*g((z-1152)/83)
    waist = band*fade((u-88)/40)*fade((178-u)/36)*g((z-1056)/66)
    mid = front*fade((z-953)/49)*fade((1206-z)/39)
    rectus = mid*fade((78-u)/23)
    ridge = 58+.08*(z-1075)
    side = band*fade((-y-20)/59)*fade((u-54)/33)*fade((151-u)/26)
    dorsal = back*fade((166-u)/38)
    # Diffuse the steepest gradients of existing lat and ab displacement
    # without touching rest positions, UV seams or joint weights.
    ij = np.array([e.vertices[:] for e in o.data.edges])
    i,adj = np.vstack((ij,ij[:,::-1])).T
    count = np.bincount(i,minlength=len(base)).clip(1)
    def diffuse(d,amount,steps):
        p = d.copy()
        for _ in range(steps):
            avg = np.stack([np.bincount(i,weights=v[adj],minlength=len(p))/count for v in p.T],axis=1)
            p += (avg-p)*amount[:,None]
        return p
    for k in o.data.shape_keys.key_blocks:
        # Shared rest changes are applied exactly once through the Basis.
        dx = -1.9*waist-5.1*shoulder*g((z-1300)/66)
        dy = front*(1.65*g((u-78)/68)*g((z-1249)/47)-1.9*g((z-1348-.13*u)/16)*g((u-76)/78))
        dy += .8*pec*g((z-border)/17)
        dz = np.zeros_like(z)
        if k.name=='CHEST_VOLUME':
            dy -= pec*(4.8*g((u-58)/75)*g((z-1280)/62)+3.9*g((u-96)/53)*g((z-1224)/34))
            dz -= 4.3*pec*g((z-1230)/62)
        if k.name=='CHEST_RELIEF':
            dy += pec*(1.8*g((z-border)/17)-2.5*g((z-border-28)/28))
            dy += 7.4*front*axilla-3.7*pec*g((z-1320-.19*u)/24)
            dy -= 3.8*pec*g((u-32)/29)*g((z-1250)/75)
            dy -= 3.2*front*g(u/14)*g((z-1244)/73)
        if k.name=='SHOULDERS_VOLUME':
            dx += 5.5*shoulder*g((z-1297)/57)
            dy -= 7.6*shoulder*fade(-y/40)*g((z-1305)/49)
        if k.name=='SHOULDERS_RELIEF':
            dy += shoulder*fade(-y/32)*(7.2*g((z-1242+.51*(u-192))/18)-3.1*g((u-188)/27)*g((z-1297)/48))
            dy += fade((y-3)/34)*shoulder*(8*g((z-1280)/34)-4.2*g((z-1240)/19))
        if k.name=='BICEPS_RELIEF':
            dy -= arm*fade((-y-9)/42)*(6.4*g((u-213+.12*(z-1140))/29)-3.4*g((u-235)/12))
        if k.name=='TRICEPS_RELIEF':
            dy += arm*fade((y-8)/38)*(7.7*g((u-204)/30)-3.5*g((u-226)/15))
        if k.name=='ABS_VOLUME':
            dy += rectus*3.0*g((z-1090)/100)-mid*4.0*g((z-1015)/29)*g(u/45)
        if k.name=='ABS_RELIEF':
            dy += mid*(5.1*g((u-ridge)/13)+1.3*g(u/10))
            centre = rectus*fade((u-2)/19)
            for j,line in enumerate((1021,1082,1140)):
                t = z-line-.06*u-(1.4+j*.63)*np.tanh(x/11)
                dy -= rectus*2.15*g((t+3)/17)*g((u-34)/28)
                dy += centre*(-.85*g(t/14)-2.3*g((t-29)/23)*g((u-29)/24))
        if k.name=='OBLIQUES_RELIEF':
            dy += side*(4.0*g((u-79-.05*(z-1070))/13)*g((z-1094)/88))
            for line in (1064,1104,1142):
                t = z-line-.57*(u-77)
                dy += side*(3.4*g((t+13)/11)-4.5*g(t/14))
        if k.name=='LATS_VOLUME':
            dx += dorsal*g((z-1166)/75)*fade((u-55)/59)*2.1
        if k.name=='LATS_RELIEF':
            dy += dorsal*(1.3*g((u-111-.42*(z-1170))/33)*g((z-1168)/85)
                          -3.1*g((u-78-.46*(z-1154))/15)*g((z-1163)/93))
        if k.name=='MIDBACK_RELIEF':
            dy += dorsal*g((z-1267)/84)*(6.2*g((u-70+.47*(z-1230))/32)-6.8*g((u-100+.49*(z-1230))/17))
        if k.name=='TRAPS_RELIEF':
            dy += dorsal*g((z-1321)/81)*(4.6*g((u-37-.45*(z-1310))/26)-3.4*g((u-78)/20))
        if k.name=='LOWERBACK_RELIEF':
            dy += dorsal*g((z-1095)/112)*(5.3*g((u-29)/15)-3.4*g((u-53-.17*(z-1100))/14))
        if k.name=='LATS_RELIEF':
            dy += dorsal*(3.8*g((z-1190-.45*(u-100))/42)-4.6*g((z-1239-.36*(u-100))/15))*fade((u-41)/40)
        if k.name=='TRICEPS_VOLUME':
            dx += 3.6*arm*fade((u-211)/25)
        if k.name=='BICEPS_VOLUME':
            dy -= 4.1*arm*fade((-y-10)/31)
        if k.name=='MIDBACK_RELIEF':
            dy += dorsal*(2.1*g((u-112-.28*(z-1266))/31)*g((z-1272)/42)
                          -3.6*g((z-1205-.7*(u-88))/16)*g((u-97)/54))
        if k.name=='OBLIQUES_RELIEF':
            # Follow the transition to the iliac crest, clear of the waistband.
            dy += side*g((z-992-.77*(u-71))/16)*4.9
            dy -= side*g((z-1018-.77*(u-71))/18)*3.8
        if k.name=='CHEST_RELIEF':
            dy -= front*g((z-1278)/63)*g((u-11)/6)*3.1
        orig=coords(k)
        displacement=orig-base
        if k.name.startswith(('LATS_', 'MIDBACK_', 'LOWERBACK_')):
            blend=fade((z-952)/80)*fade((1300-z)/115)*fade((y+6)/65)*fade((196-u)/47)
            displacement=diffuse(displacement,.47*blend,4)
        if k.name.startswith(('ABS_', 'OBLIQUES_')):
            displacement=diffuse(displacement,.25*mid,1)
        p = base+displacement+np.stack([sign*dx,dy,dz],axis=1).astype(np.float32)*.001
        p[band==0] = orig[band==0]
        k.data.foreach_set('co',p.ravel())
    o.data.update()
    bpy.context.view_layer.update()


def surface(o,base,F):
    # Keep the V19 normal map. Change only pigment and gloss on the body.
    from reference_portrait19 import pixels, texture
    nt = o.data.materials[0].node_tree
    tint = nt.nodes['Image Texture']
    rough = nt.nodes['Image Texture.002']
    albedo = pixels(tint.image)
    micro = pixels(rough.image)
    assert micro.shape==albedo.shape
    h,w = micro.shape[:2]
    loops = np.array([t.loops[:] for t in o.data.loop_triangles])
    uv = np.asarray([p.uv[:] for p in o.data.uv_layers[nt.nodes['UV Map'].uv_map].data])[loops]*[w,h]
    body = base[F].astype(float)*1000
    # Reconstruct position at texel centres for torso and limb masks in bind space.
    xyz = np.zeros((h,w,3),np.float32)
    visible = (body[:,:,2].max(1)>155)&(body[:,:,2].min(1)<1420)
    for i in np.flatnonzero(visible):
        tri = uv[i]
        m = (tri[1:]-tri[0]).T
        if abs(np.linalg.det(m))<1e-7:
            continue
        lo = np.maximum(np.floor(tri.min(0)).astype(int),0)
        hi = np.minimum(np.ceil(tri.max(0)).astype(int),[w,h])
        j,r = np.mgrid[lo[0]:hi[0],lo[1]:hi[1]].reshape(2,-1)
        ab = (np.column_stack([j,r])+.5-tri[0])@np.linalg.inv(m).T
        ok = (ab.min(1)>=0)&(ab.sum(1)<=1)
        xyz[r[ok],j[ok]] = body[i,0]+ab[ok]@(body[i,1:]-body[i,0])
    rows,cols = np.where((xyz[:,:,2]>155)&(xyz[:,:,2]<1420))
    x,y,z = xyz[rows,cols].T
    u = abs(x)

    blend = fade((z-155)/150)*fade((1420-z)/69)
    blend *= 1-fade((u-310)/40)*fade((856-z)/90)
    shoulder = g((u-185)/68)*g((z-1305)/86)
    chest = g((z-1267)/91)*g((u-70)/88)*fade((-y-63)/69)
    outer = fade((u-160)/62)*fade((z-797)/74)
    leg = fade((772-z)/125)
    knee = g((z-490)/55)*fade((-y-19)/56)
    back = fade((y-24)/64)*g((z-1195)/162)
    mottling = .43*np.sin(.077*x+.065*y+.043*z)*np.cos(.041*z-.051*y)
    mottling += .26*np.sin(.151*y-.225*z+.173*x)+.16*np.cos(.37*z-.21*x)
    blood = .37*shoulder+.33*chest+.55*knee+.22*outer+.16*back+.22*leg
    rgb = albedo[rows,cols,:3]
    gain = (blood[:,None]*[.042,-.013,-.022]+mottling[:,None]*[.019,.011,.007])
    gain += [.006,.01,.024]
    albedo[rows,cols,:3] = rgb*(1+blend[:,None]*gain)
    shift = .011-.047*chest-.038*back-.014*outer+.033*knee+.034*shoulder+.018*mottling
    micro[rows,cols,:3] += (shift*blend)[:,None]
    assert (micro[rows,cols,0]>.26).all() and (micro[rows,cols,0]<.92).all()
    print('BODY TEXELS',len(rows),'roughness delta',min(shift*blend),max(shift*blend))
    texture(tint,albedo,'BF_Dermal_20')
    texture(rough,micro,'BF_Roughness_20')
