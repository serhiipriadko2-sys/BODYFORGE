"""Bounded posterior sculpt fields, in the reference rig's rest space.

Artist-selected broad muscle planes, not a medical model. Values are metres.
Keep the axillary reserve untouched and use only existing relief keys.
"""
import numpy as np
KEYS=('TRAPS_RELIEF','MIDBACK_RELIEF','LATS_RELIEF','LOWERBACK_RELIEF','SHOULDERS_RELIEF')
def smooth(t):
    t=np.clip(t,0.,1.);return t*t*(3.-2.*t)
def g(t,c,w):return np.exp(-((t-c)/w)**2)
def band(t,lo,hi,r=.018):return smooth((t-lo)/r)*smooth((hi-t)/r)
def posterior_delta(p,n,torso,arm,previous,key,strength=1.):
    p,n,previous=map(lambda a:np.asarray(a,dtype=np.float64),(p,n,previous))
    torso,arm=map(lambda a:np.asarray(a,dtype=np.float64),(torso,arm))
    if key not in KEYS or p.ndim!=2 or p.shape[1]!=3 or n.shape!=p.shape or previous.shape!=p.shape or torso.shape!=(len(p),) or arm.shape!=(len(p),) or not np.isfinite(strength) or not 0<=strength<=1:raise ValueError('invalid posterior field input')
    if not all(np.isfinite(a).all() for a in (p,n,torso,arm,previous)):raise ValueError('nonfinite field input')
    x,y,z=p.T;a=abs(x)
    rear=smooth((y-.025)/.045)*smooth((n[:,1]-.12)/.65)
    center=smooth((a-.008)/.020)
    # Keep the inner upper arm/torso contact reserve protected. The
    # shoulder field fades above it rather than moving the contact patch.
    reserve=1-band(a,.126,.238,.018)*band(z,1.10,1.28,.018)
    common=rear*center*band(z,1.014,1.422,.025)*reserve
    bodygate=common*smooth((torso-.32)/.44)*(1-smooth((a-.15)/.037))
    out=np.zeros_like(p)
    if key=='TRAPS_RELIEF':
        # Lower fibres run diagonally toward the spine of the scapula.
        upper=g(z,1.37-.27*a,.035)*g(a,.057,.058)
        lower=g(a,.030+.65*(z-1.205),.033)*band(z,1.172,1.338,.035)
        out[:,1]=(.0060*upper+.0100*lower)*bodygate
    elif key=='MIDBACK_RELIEF':
        # Broad infraspinatus plane and elongated lower scapular border.
        plane=g(a,.112,.049)*g(z,1.285-.36*(a-.11),.047)
        lower=g(a,.089+.55*(z-1.215),.039)*g(z,1.244,.044)
        spine=g(z,1.315-.24*(a-.095),.014)
        out[:,1]=(.0145*plane*(1-.45*spine)+.0055*lower)*bodygate
    elif key=='LATS_RELIEF':
        # Broad fan tapering down and medially, separate from the arm.
        # Redistribute lower relief toward a long upper fan. Do not
        # add another transverse bulge at the bottom of the lat.
        fan=g(a,.082+.46*(z-1.060),.056)*band(z,1.060,1.287,.065)
        bottom=(1-smooth((z-1.094)/.070))*bodygate*band(z,1.025,1.245,.04)
        out=-.32*previous*bottom[:,None]
        out[:,1]+=.0085*fan*bodygate*smooth((z-1.068)/.085)
        out[:,0]+=np.sign(x)*.0028*fan*bodygate*smooth((z-1.068)/.085)
    elif key=='LOWERBACK_RELIEF':
        # Broaden the narrow peak instead of deepening a lumbar groove.
        mask=bodygate*band(z,1.014,1.205,.030)*g(a,.043,.039)
        out=-.65*previous*mask[:,None]
        out[:,1]+=.0046*g(a,.059,.044)*band(z,1.019,1.195,.052)*bodygate
    else:
        shoulder=rear*smooth((arm-.24)/.48)*band(a,.157,.296,.022)*band(z,1.258,1.411,.026)
        lobe=g(a,.214,.043)*g(z,1.322-.38*(a-.214),.045)
        out[:,1]=.0100*shoulder*lobe
        out[:,0]=np.sign(x)*.0015*shoulder*lobe
    # Protect precise old contact reserve: outside this region the old
    # morph field is untouched except for the smooth posterior delta.
    out*=reserve[:,None]*strength
    return out
