"""Bounded pectoral fan, in calibrated model coordinates (metres).
This artist field is not a physiological muscle simulation or a likeness metric.
"""
import numpy as np

def pectoral_field(points: np.ndarray, channel: str) -> np.ndarray:
    p=np.asarray(points,dtype=np.float64)
    if p.ndim!=2 or p.shape[1]!=3 or not np.isfinite(p).all() or channel not in ('VOLUME','RELIEF'):
        raise ValueError('Expected finite Nx3 positions and VOLUME or RELIEF')
    def smooth(t):
        t=np.clip(t,0.,1.);return t*t*(3.-2.*t)
    x,y,z=p.T;ax=np.abs(x)
    lower=1.173+.035*smooth((ax-.105)/.082)
    upper=1.380-.060*smooth((ax-.080)/.135)
    t=(z-lower)/(upper-lower)
    longitudinal=smooth(t/.25)*(1.-smooth((t-.70)/.30))
    transverse=smooth((ax-.006)/.022)*(1.-smooth((ax-.151)/.069))
    facing=smooth((-y-.025)/.065)
    sheet=longitudinal*transverse*facing
    # A broad crown replaces a concentrated round lower-chest peak.
    # The original skin normal and bone-weight masks are applied by the
    # authoring script; this field deliberately has no back/arm effects.
    if channel=='VOLUME':
        height=.023*sheet*(.94+.06*np.exp(-((t-.52)/.36)**2))
    else:
        height=.0035*sheet*(.45+.55*np.exp(-((t-.34)/.25)**2))
    out=np.zeros_like(p);out[:,1]=-height
    return out
