"""Static V19 edits on the verified V18 scene. Distances below are in millimetres."""
import hashlib
import math

import bmesh
import bpy
import numpy as np
from mathutils import Vector

from reference_portrait18 import fade, g


def portable_relief(o, c):
    for obj in (o, c):
        drivers = obj.data.shape_keys.animation_data.drivers
        assert len(drivers) == 30
        for f in drivers:
            if '_RELIEF' in f.data_path:
                assert f.driver.expression == '.35*(v/12)+.65*(v/12)**2'
                f.driver.expression = '.35*(v/12)+.65*(v/12)*(v/12)'
            assert f.driver.is_simple_expression


def features(o, base, coords, F, contacts):
    x, y, z = base.T * 1000
    u = abs(x)
    skin = fade((-y-52)/53)*fade((z-1435)/28)*fade((1560-z)/12)
    jaw = g((z-1481)/31)*g((u-45)/19)
    chin = g((z-1469)/18)*g(u/30)
    mouth = g(u/29)*g((z-1504)/10)
    lower = g((z-1499)/5)*g(u/18)
    bow = g((u-6)/6)*g((z-1509)/4)
    # Keep globe, lash line, inner canthus and brow roots fixed.
    rim = g((u-34)/15)*fade((-y-118)/12)
    lid = rim*fade((z-1579.7)/2.4)*fade((1584-z)/1.4)
    bag = rim*fade((1565-z)/3)*fade((z-1553)/7)
    delta = np.stack([
        -skin*np.sign(x)*(2.85*jaw+1.1*chin*fade(u/18)-.85*mouth*fade(u/22)),
        -skin*(.34*lower+.39*bow+.37*chin-.65*jaw)+.31*lid-.45*bag,
        skin*(.92*chin+.44*bow+1.03*mouth*fade((u-8)/19))-.22*lid
    ], axis=1).astype(np.float32)*.001
    head = F[base[F,2].min(1)>1.45]
    contact = [a for pairs in contacts.values() for a,_ in pairs]
    locked = np.zeros(len(base),bool)
    locked[head[contact]] = True
    delta[locked] = 0
    delta[np.unique(head[locked[head].any(1)])] *= .25
    for k in o.data.shape_keys.key_blocks:
        k.data.foreach_set('co',(coords(k)+delta).ravel())
    attr = o.data.color_attributes['Epidermis']
    a = np.array([v.color[:] for v in attr.data])
    a[:,:3] *= 1+skin[:,None]*(jaw[:,None]*[.12,.095,.07]+chin[:,None]*[.09,.08,.06])
    a[:,:3] *= 1-lid[:,None]*[.12,.18,.16]+bag[:,None]*[.11,.073,.055]
    attr.data.foreach_set('color',a.astype(np.float32).ravel())
    o.data.update()
    bpy.context.view_layer.update()


def constrain_strands(original, candidate):
    # Preserve orientation for both tessellations of each quad. Reduce the
    # displacement for a whole ribbon so neighbouring pairs stay coherent.
    strips = slice(3329,3329+7400*14)
    rest = original[strips].reshape(7400,14,3).astype(float)
    target = candidate[strips].reshape(rest.shape)
    faces = (np.array([[0,2,3],[0,3,1],[0,2,1],[1,2,3]])[None,:,:]
             + 2*np.arange(6)[:,None,None]).reshape(-1,3)

    def normals(points):
        tri = points[:,faces]
        return np.cross(tri[:,:,1]-tri[:,:,0],tri[:,:,2]-tri[:,:,0])

    prior = normals(rest)
    area = np.linalg.norm(prior,axis=2)
    assert np.all(area>0)
    for attempt in range(9):
        current = normals(target.astype(float))
        size = np.linalg.norm(current,axis=2)
        dot = (prior*current).sum(2)
        bad = ((dot < .52*area*size)|(size < .23*area)).any(1)
        if not bad.any():
            print('Ribbon guard',attempt,'min cosine',float(np.min(dot/(area*size))),
                  'area ratio',float(np.min(size/area)))
            return
        print('Limiting strands',int(bad.sum()))
        target[bad] = .5*(target[bad]+rest[bad])
    raise ValueError('Unsafe hair deformation')


def groom(o, F, tree, ev, sweep):
    hair = bpy.data.objects['BF_Foundation_Hair_reference_swept']
    assert hashlib.sha256(sweep.read_bytes()).hexdigest() == 'e381870b73a7b5480297e3431c8db4ef10347bb3166f2869799a5227769abdf3'
    original = np.empty(len(hair.data.vertices)*3,np.float32)
    hair.data.vertices.foreach_get('co',original)
    original = original.reshape(-1,3)
    co = np.fromfile(sweep, '<f4').reshape(-1,3)
    assert len(co)==len(hair.data.vertices) and np.isfinite(co).all()
    hair.data.vertices.foreach_set('co',co.ravel())
    hair.data.update()
    bpy.context.view_layer.update()
    skull = tree(ev(o),F)
    # Draw stray short ribbons back toward the cap over the ear. Leave the
    # fine forehead hairs, the cap itself and the crown untouched.
    hair.data.calc_loop_triangles()
    tris = np.array([t.vertices[:] for t in hair.data.loop_triangles])
    shell = tree(co,tris[tris.max(axis=1)<3329])
    strips = co[3329:3329+7400*14].reshape(7400,7,2,3)
    for i in np.flatnonzero(strips[:,:,:,2].min((1,2))<1.604):
        band = strips[i]
        for pair in band:
            point = Vector(pair.mean(axis=0))
            if point.z>1.606:
                continue
            near,_,_,dist = shell.find_nearest(point)
            if dist>.00036:
                offset = np.array(near-point)*min(.85,1-.00036/dist)*fade((1.606-point.z)/.015)
                if (Vector(pair.mean(axis=0)+offset)-skull.find_nearest(point)[0]).length>.0008:
                    pair += offset
    constrain_strands(original,co)
    hair.data.vertices.foreach_set('co',co.ravel())
    hair.data.update()
    bpy.context.view_layer.update()
    p = ev(hair)*1000
    x,y,z = p.T
    # The sideburn contour follows the outer edge of the V18 cap.
    levels = [1560,1570,1576,1580,1586,1597,1602,1610,1616,1622,1630]
    edge = [-61,-64,-67,-72,-76,-77,-81,-86,-92,-100,-109]
    attr = hair.data.color_attributes['HairColor']
    a = np.array([v.color[:] for v in attr.data])
    border = fade((abs(x)-53)/14)*fade((1626-z)/22)*fade((z-1563)/12)
    border *= fade((25-y+np.interp(z,levels,edge))/24)
    a[:,:3] *= 1+border[:,None]*[2.85,2.5,2.1]
    attr.data.foreach_set('color',a.astype(np.float32).ravel())
    bm = bmesh.new()
    bm.from_mesh(hair.data)
    col = bm.verts.layers.color['HairColor']
    inverse = hair.matrix_world.inverted()
    rng = np.random.default_rng(191209)
    for sign in [-1,1]:
        for _ in range(660):
            z0 = rng.uniform(1566,1614)
            if z0<1570 and rng.random()<.39:
                continue
            y0 = np.interp(z0,levels,edge)+rng.uniform(-6,7)+fade((1582-z0)/12)*rng.uniform(-2,2)
            height, shift = rng.uniform(9,17),rng.uniform(-1.6,2.5)
            width = rng.uniform(.058,.183)
            shade = np.array([.24,.17,.114])*rng.uniform(.60,1.34)
            prev = None
            for t in np.linspace(0,1,6):
                z1 = z0+t*height
                y1 = y0+shift*t-1.14*math.sin(math.pi*t)
                hit = skull.ray_cast(Vector((sign*.16,y1*.001,z1*.001)),Vector((-sign,0,0)),.13)[0]
                assert hit is not None
                x1 = hit.x*1000+sign*(.52+2.38*t+.5*math.sin(t*math.pi))
                row = []
                for s in (-1,1):
                    pt = Vector((x1,y1+s*width*(.29+.71*t),z1))*.001
                    v = bm.verts.new(inverse @ pt)
                    v[col] = [*shade,1.]
                    row.append(v)
                if prev:
                    face = [prev[0],prev[1],row[1],row[0]]
                    bm.faces.new(face if sign==1 else face[::-1]).smooth=True
                prev = row
    bm.to_mesh(hair.data)
    bm.free()
    hair.data.update()
    bpy.context.view_layer.update()

def texture(slot, data, name):
    src = slot.image
    assert np.isfinite(data).all()
    image = bpy.data.images.new(name,width=src.size[0],height=src.size[1],alpha=False)
    image.colorspace_settings.name = src.colorspace_settings.name
    image.pixels.foreach_set(np.clip(data,0,1).ravel())
    image.update()
    image.pack()
    src.use_fake_user = True
    slot.image = image


def pixels(image):
    w,h = image.size
    data = np.empty(w*h*4,np.float32)
    image.pixels.foreach_get(data)
    return data.reshape(h,w,4)


def eye_surface():
    nodes = []
    for side in ('L','R'):
        mat = bpy.data.objects['BF_Foundation_Eye_'+side].data.materials[0]
        nodes.append(next(n for n in mat.node_tree.nodes if n.type=='TEX_IMAGE'))
        bsdf = next(n for n in mat.node_tree.nodes if n.type=='BSDF_PRINCIPLED')
        bsdf.inputs['Roughness'].default_value = .134
    assert nodes[0].image==nodes[1].image
    eye = pixels(nodes[0].image)
    h,w = eye.shape[:2]
    y,x = np.ogrid[:h,:w]
    r = np.hypot(x+.5-w/2,y+.5-h/2)
    theta = np.arctan2(y+.5-h/2,x+.5-w/2)
    # Cooler iris, brown collarette and a thin, irregular limbal ring.
    mask = fade((r-52)/20)*fade((167-r)/18)
    edge = g((r-149+2*np.sin(27*theta))/12)
    eye[:,:,:3] *= 1+mask[:,:,None]*([-.079,.055,.285]-edge[:,:,None]*.32)
    eye[:,:,:3] *= 1+fade((r-170)/52)[:,:,None]*[.04,.024,.018]
    texture(nodes[0],eye,'BF_Iris_19')
    nodes[1].image = nodes[0].image


def surface(o,base,F):
    eye_surface()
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
    # Reconstruct position at texel centres to vary stubble and gloss in bind space.
    xyz = np.zeros((h,w,3),np.float32)
    visible = (body[:,:,2].max(1)>1434)&(body[:,:,1].min(1)<-36)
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
    rows,cols = np.where(xyz[:,:,2]>1435)
    x,y,z = xyz[rows,cols].T
    u = abs(x)
    front = fade((-y-38)/62)*fade((z-1435)/19)
    lip = g((z-1503-.65*np.cos(x/6))/6.8)*fade((29-u)/10)*front
    lid = g((u-33)/17)*front
    lower = lid*g((z-1567-.008*(u-32)**2)/1.6)
    crease = lid*g((z-1580+.012*(u-32)**2)/1.7)
    cheek = front*g((u-47)/19)*g((z-1541)/20)
    tzone = front*(g(u/14)*g((z-1554)/31)+.62*g(u/40)*g((z-1604)/18))
    moustache = g((z-1515)/6.5)*g((u-14)/10)
    beard = front*(1-lip)*np.maximum(moustache,fade((1500+.65*u-z)/16))
    patches = .52+.21*np.sin(.32*x+.18*z)+.17*np.sin(.18*x-.39*z)+.1*np.cos(.8*z)
    rng = np.random.default_rng(19071)
    follicles = np.maximum(rng.standard_normal(len(z))-1.07,0)*beard*patches
    color = albedo[rows,cols,:3]
    color *= 1+(front*moustache)[:,None]*[.078,.015,-.005]
    color *= 1+cheek[:,None]*[.065,.021,.018]+lip[:,None]*[.028,-.033,-.015]
    color *= 1+(front*g((z-1491)/5)*g(u/17))[:,None]*[.16,.125,.11]
    color *= 1+lower[:,None]*[.13,.056,.044]-crease[:,None]*[.13,.19,.15]
    color *= 1+beard[:,None]*([.074,.069,.065]-.09*patches[:,None])-.12*follicles[:,None]
    albedo[rows,cols,:3] = color
    gloss = .055*tzone+.083*lip+.064*lower+.017*cheek
    micro[rows,cols,:3] = np.clip(micro[rows,cols,:3]+(.024*beard+.045*follicles-gloss)[:,None],.32,.79)
    texture(tint,albedo,'BF_Dermal_19')
    texture(rough,micro,'BF_Roughness_19')
    print('Facial texels',len(rows))
