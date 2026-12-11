"""Calibrated pectoral fan with raised lower border and low medial bridge.
This is a bounded artist field, not measured anatomy or a medical model.
"""
import numpy as np

def pectoral_field(points: np.ndarray, channel: str) -> np.ndarray:
    p=np.asarray(points,dtype=np.float64)
    if p.ndim!=2 or p.shape[1]!=3 or not np.isfinite(p).all() or channel not in ('VOLUME','RELIEF'):
        raise ValueError('Expected finite Nx3 positions and VOLUME or RELIEF')
    def smooth(t):
        t=np.clip(t,0.,1.);return t*t*(3.-2.*t)
    x,y,z=p.T;ax=np.abs(x)
    lower=1.205+.023*smooth((ax-.105)/.082)
    upper=1.380-.050*smooth((ax-.080)/.135)
    t=(z-lower)/(upper-lower)
    longitudinal=smooth(t/.23)*(1.-smooth((t-.70)/.30))
    medial=.28+.72*smooth(ax/.047)
    lateral=1.-smooth((ax-.151)/.069)
    facing=smooth((-y-.025)/.065)
    sheet=longitudinal*medial*lateral*facing
    if channel=='VOLUME':
        height=.0225*sheet*(.96+.04*np.exp(-((t-.52)/.36)**2))
    else:
        height=.0030*sheet*(.50+.50*np.exp(-((t-.35)/.27)**2))*smooth(ax/.024)
    out=np.zeros_like(p);out[:,1]=-height
    return out
