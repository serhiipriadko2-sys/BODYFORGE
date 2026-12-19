"""V21. Shape the thigh, calf and thorax using relative keys on the pinned V20 mesh."""
import numpy as np
import bpy
from reference_portrait18 import fade, g


def shape(o, base, coords):
    x,y,z = base.T*1000
    u = abs(x)
    thigh = fade((z-496)/47)*fade((720-z)/55)*fade((215-u)/23)
    leg = fade((z-237)/57)*fade((449-z)/36)*fade((215-u)/26)
    front = fade((-y-65)/42)*fade((z-977)/42)*fade((1346-z)/53)*fade((160-u)/22)
    for zone in ('QUADS','HAMSTRINGS','CALVES','CHEST','ABS','OBLIQUES'):
        key = o.data.shape_keys.key_blocks[zone+'_RELIEF']
        points = coords(key)
        dx = np.zeros_like(x)
        if zone=='QUADS':
            # Medial teardrop, shallow oblique furrow and longer lateral head.
            med = 76-.22*(z-565)
            outer = 143+.11*(z-600)
            quad = thigh*fade((10-y)/74)
            dy = quad*(5.3*g((u-med-18)/15)*g((z-594)/51)
                     -6.5*g((u-med)/25)*g((z-563)/41)
                     -5.0*g((u-110)/22)*g((z-632)/64)
                     +5.7*g((u-outer)/16)*g((z-629)/77)
                     -4.4*g((u-outer-20)/23)*g((z-600)/72))
            dx = thigh*(3.8*g((z-603)/66)*fade((u-138)/38)-3.5*g((z-561)/41)*g((u-61)/21))
        elif zone=='HAMSTRINGS':
            seam = 110-.25*(z-590)
            dy = thigh*fade((y-12)/40)*(5.3*g((u-seam+27)/26)+6.2*g((u-seam-32)/31)-6.4*g((u-seam)/16))
        elif zone=='CALVES':
            dy = leg*fade((y-36)/47)*(6.3*g((u-96)/24)*g((z-347)/57)
                                    +5.1*g((u-157)/27)*g((z-380)/49)
                                    -5.1*g((u-129+.16*(z-351))/15)*g((z-360)/64))
            dx = leg*(2.2*fade((u-152)/29)*g((z-369)/45)-3.7*g((u-73)/23)*g((z-341)/46))
        elif zone=='CHEST':
            t = z-1203-.0026*(u-65)**2
            dy = front*fade((155-u)/41)*(-6.4*g(t/30)*g((u-74)/67)
                                        +3.5*g((t-37)/38)*g((u-69)/72)
                                        -3.7*g(u/17)*g((z-1248)/68))
        elif zone=='ABS':
            dy = -front*g(u/13)*g((z-1114)/86)*1.2
            # Fill the deep indentations only on the silhouette and round the
            # outer wall of the rectus. Keep the tendinous breaks off-centre.
            outer = g((u-48)/14)
            belly = g((u-31)/20)
            dy -= front*(2.4*g((z-1087)/18)+1.8*g((z-1140)/15))*belly
            dy += front*2.1*g((u-12)/10)*g((z-1103)/107)
            dy += front*1.6*g((z-1178)/25)*belly
            dy -= front*2.9*g((z-1019)/32)*g((u-37)/22)
            for i,h in enumerate((1017,1081,1140)):
                t = z-h-.073*u-(1.7+i*.5)*np.tanh(x/10)
                dy += front*(2.3*g(t/16)-3.0*g((t-26)/24))*outer
        else:
            dy = front*fade((152-u)/43)*g((u-98)/34)*g((z-1100)/107)*(
                3.1*g((z-1079-.52*(u-93))/11)-3.1*g((z-1099-.52*(u-93))/18))
        points[:,0] += .001*np.sign(x)*dx
        points[:,1] += .001*dy
        key.data.foreach_set('co',points.ravel())
    o.data.update()
    bpy.context.view_layer.update()
