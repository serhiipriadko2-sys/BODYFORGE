"""Reference-leg relief in metres, not a medical muscle simulation.
Three existing independent relief channels; no volume, base or garment edits.
Angles are measured in each limb's bone-aligned radial plane.
"""
import numpy as np
KEYS=('QUADS_RELIEF','HAMSTRINGS_RELIEF','CALVES_RELIEF')
def smooth(t):
    t=np.clip(t,0.,1.);return t*t*(3.-2.*t)
def g(t,c,w):return np.exp(-((t-c)/w)**2)
def band(t,lo,hi,r):return smooth((t-lo)/r)*smooth((hi-t)/r)
def angular(t,c,w):
    d=np.arctan2(np.sin(t-c),np.cos(t-c));return np.exp(-(d/w)**2)
def leg_delta(p,previous,key,strength=1.,variant=1):
    p,previous=map(lambda a:np.asarray(a,dtype=np.float64),(p,previous))
    if p.ndim!=2 or p.shape[1]!=3 or p.shape!=previous.shape or key not in KEYS or variant not in (1,2) or not np.isfinite(strength) or not 0<=strength<=1:raise ValueError('invalid leg relief input')
    if not np.isfinite(p).all() or not np.isfinite(previous).all():raise ValueError('nonfinite leg relief input')
    x,y,z=p.T
    result=np.zeros_like(p)
    for sign in (-1,1):
        # Actual symmetric rest joints from the pinned scene. The bone
        # plane is independent of the displayed stance/skin deformation.
        a=np.array([sign*.105,-.018,.850]);b=np.array([sign*.126,-.002,.491])
        c=np.array([sign*.176,.056,.104])
        if key=='CALVES_RELIEF':a,b=b,c
        axis=(b-a)/np.linalg.norm(b-a)
        radial=p-a-((p-a)@axis)[:,None]*axis
        length=np.linalg.norm(radial,axis=1);d=radial/np.maximum(length[:,None],1e-10)
        front=np.array([0.,-1.,0.]);front-=axis*np.dot(front,axis);front/=np.linalg.norm(front)
        lateral=np.array([sign,0.,0.]);lateral-=axis*np.dot(lateral,axis);lateral-=front*np.dot(lateral,front);lateral/=np.linalg.norm(lateral)
        theta=np.arctan2(d@lateral,d@front)
        side=smooth((sign*x-.012)/.035)*(1-smooth((length-.105)/.032))*smooth((length-.015)/.020)
        if key=='QUADS_RELIEF':
            gate=band(z,.505,.723,.038)*side
            # The central rectus, broad lateral belly and distal medial
            # teardrop have distinct axes and lengths. No sharp ridges.
            rf=.0140*g(z,.649,.110)*angular(theta,-.03+.7*(z-.62),.40)
            vl=.0135*g(z,.661,.121)*angular(theta,.99+.65*(z-.62),.51)
            vm=.0140*g(z,.562,.058)*angular(theta,-.88+1.25*(z-.56),.48)
            if variant==2:
                rf=.0160*g(z,.645,.118)*angular(theta,-.06+.75*(z-.62),.45)
                vl=.0155*g(z,.655,.128)*angular(theta,.90+.90*(z-.62),.55)
                vm=.0160*g(z,.567,.065)*angular(theta,-.79+1.15*(z-.56),.48)
            amount=rf+vl+vm
            region=smooth(((d@front)+.15)/.42)
            # Retain part of the old field to keep a continuous envelope.
            blend=gate*region*(.78 if variant==1 else .82)
        elif key=='HAMSTRINGS_RELIEF':
            gate=band(z,.514,.723,.038)*side
            # Long posterior lobes, one more lateral and one medial.
            hlat=(.0100 if variant==1 else .0125)*g(z,.645,.103)*angular(theta,2.52+.6*(z-.62),.47)
            hmed=(.0110 if variant==1 else .0140)*g(z,.614,.090)*angular(theta,-2.61+.7*(z-.62),.47)
            amount=hlat+hmed
            region=smooth((-(d@front)+.10)/.42)
            blend=gate*region*.83
        else:
            gate=band(z,.176,.468,.044)*side
            # Gastrocnemius medial belly extends lower; lateral belly sits
            # higher. Soleus is a quieter, broader distal side plane.
            med=(.0120 if variant==1 else .0140)*g(z,.348,.080)*angular(theta,-2.57,.48)
            lat=(.0100 if variant==1 else .0125)*g(z,.391,.060)*angular(theta,2.48,.46)
            soleus=.0045*g(z,.275,.068)*(angular(theta,-1.92,.55)+angular(theta,1.92,.55))
            amount=med+lat+soleus
            region=smooth((-(d@front)+.34)/.50)
            blend=gate*region*.86
        # Limit extra inward growth. Foot, knee, waistband and hem untouched.
        direction=d.copy()
        direction[:,0]*=.36+.64*smooth((sign*d[:,0]+.15)/.75)
        target=direction*amount[:,None]
        result+=(target-previous)*blend[:,None]*strength
    return result
