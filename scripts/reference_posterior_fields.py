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
        out[:,1]=(.0045*upper+.0080*lower)*bodygate
    elif key=='MIDBACK_RELIEF':
        # Broad infraspinatus plane and elongated lower scapular border.
        plane=g(a,.113,.044)*g(z,1.281-.30*(a-.11),.040)
        lower=g(a,.088+.45*(z-1.215),.036)*g(z,1.224,.043)
        spine=g(z,1.315-.24*(a-.095),.014)
        out[:,1]=(.0120*plane*(1-.55*spine)+.0065*lower)*bodygate
    elif key=='LATS_RELIEF':
        # Broad fan tapering down and medially, separate from the arm.
        fan=g(a,.065+.58*(z-1.035),.044)*band(z,1.037,1.273,.041)
        out[:,1]=.0075*fan*bodygate
        out[:,0]=np.sign(x)*.0020*fan*bodygate
    elif key=='LOWERBACK_RELIEF':
        # Broaden the narrow peak instead of deepening a lumbar groove.
        mask=bodygate*band(z,1.014,1.205,.030)*g(a,.043,.039)
        out=-.55*previous*mask[:,None]
        out[:,1]+=.0042*g(a,.057,.036)*band(z,1.019,1.195,.044)*bodygate
    else:
        shoulder=rear*smooth((arm-.24)/.48)*band(a,.157,.296,.022)*band(z,1.258,1.411,.026)
        lobe=g(a,.214,.043)*g(z,1.322-.38*(a-.214),.045)
        out[:,1]=.0085*shoulder*lobe
        out[:,0]=np.sign(x)*.0015*shoulder*lobe
    # Protect precise old contact reserve: outside this region the old
    # morph field is untouched except for the smooth posterior delta.
    out*=reserve[:,None]*strength
    return out
