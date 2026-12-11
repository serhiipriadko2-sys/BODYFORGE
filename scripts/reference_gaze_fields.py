"""Local spherical lid field, independent from muscle progression."""
import numpy as np


def gaze_delta(points: np.ndarray, centers: np.ndarray, upper: float = .09, lower: float = .035) -> np.ndarray:
    p=np.asarray(points,dtype=np.float64);c=np.asarray(centers,dtype=np.float64)
    if p.ndim!=2 or p.shape[1]!=3 or c.shape!=(2,3) or not np.isfinite(p).all() or not np.isfinite(c).all():
        raise ValueError('Expected finite Nx3 positions and two eye centres')
    if not np.isfinite([upper,lower]).all() or not 0<=upper<=.14 or not 0<=lower<=.08:
        raise ValueError('Outside bounded resting-gaze range')
    out=np.zeros_like(p)
    if upper==0 and lower==0:
        return out
    def smooth(t):
        t=np.clip(t,0,1);return t*t*(3-2*t)
    def bump(t,mid,width):
        return np.maximum(0.,1-((t-mid)/width)**2)**2
    for eye in c:
        q=p-eye;r=np.linalg.norm(q[:,1:],axis=1)
        theta=np.arctan2(q[:,2],-q[:,1])
        lateral=1-smooth((np.abs(q[:,0])-.004)/.020)
        radial=smooth((r-.005)/.005)*(1-smooth((r-.022)/.019))
        angle=(-upper*bump(theta,.32,.78)+lower*bump(theta,-.54,.65))*lateral*radial
        active=angle!=0
        a=theta[active]+angle[active]
        out[active,1]+=-r[active]*np.cos(a)-q[active,1]
        out[active,2]+=r[active]*np.sin(a)-q[active,2]
    return out
