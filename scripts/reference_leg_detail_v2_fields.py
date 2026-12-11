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
            gate=band(z,.505,.723,.032)*side
            # Different longitudinal muscle planes. Broader bulges, with
            # shallow negative corrections to existing relief at boundaries.
            # The medial teardrop is lower than the central/lateral bellies.
            rf=.0110*g(z,.640,.105)*angular(theta,-.06+.9*(z-.62),.33)
            vl=.0055*g(z,.657,.115)*angular(theta,.98+.8*(z-.62),.44)
            vm=.0120*g(z,.563,.052)*angular(theta,-.86+1.2*(z-.56),.39)
            sep1=.0075*g(z,.636,.100)*angular(theta,.43+.65*(z-.62),.19)
            sep2=.0070*g(z,.607,.086)*angular(theta,-.44+.85*(z-.60),.19)
            # Do not let the outer peak become a point.
            amount=rf+vl+vm-sep1-sep2
            region=smooth(((d@front)+.15)/.42)
            blend=gate*region
        elif key=='HAMSTRINGS_RELIEF':
            gate=band(z,.514,.723,.032)*side
            outer=.0095*g(z,.648,.098)*angular(theta,2.50+.55*(z-.62),.43)
            inner=.0120*g(z,.609,.085)*angular(theta,-2.61+.62*(z-.62),.43)
            mid=.0055*g(z,.616,.089)*angular(theta,np.pi+.08*(z-.62),.23)
            amount=outer+inner-mid
            region=smooth((-(d@front)+.10)/.42)
            blend=gate*region
        else:
            gate=band(z,.176,.468,.037)*side
            med=.0105*g(z,.346,.075)*angular(theta,-2.57,.42)
            lat=.0090*g(z,.392,.057)*angular(theta,2.48,.42)
            soleus=.0045*g(z,.265,.064)*(angular(theta,-1.92,.51)+angular(theta,1.92,.51))
            divide=.0040*g(z,.372,.075)*angular(theta,np.pi,.19)
            amount=med+lat+soleus-divide
            region=smooth((-(d@front)+.34)/.50)
            blend=gate*region
        direction=d.copy()
        direction[:,0]*=.30+.70*smooth((sign*d[:,0]+.15)/.75)
        # Negative corrections are bounded by the existing local relief.
        # This avoids making a depression below the untrained skin.
        oldrad=np.maximum(0.,np.sum(previous*direction,axis=1))
        amount=np.maximum(amount,-.72*oldrad)
        if variant==1:amount*=.65
        result+=direction*(amount*blend*strength)[:,None]
    return result
