"""Bounded rest-space portrait correction; all dimensions are artist choices."""
import numpy as np


def portrait_delta(points: np.ndarray, strength: float = 1.0) -> np.ndarray:
    p = np.asarray(points, dtype=np.float64)
    if p.ndim != 2 or p.shape[1] != 3 or not np.isfinite(p).all():
        raise ValueError('Expected finite Nx3 positions')
    if not np.isfinite(strength) or not 0 <= strength <= 1:
        raise ValueError('Strength must be in [0,1]')
    d = np.zeros_like(p)
    if strength == 0:
        return d
    x, y, z = p.T
    ax = np.abs(x)
    def smooth(t):
        t = np.clip(t, 0.0, 1.0)
        return t*t*(3.0-2.0*t)
    def bump(cx, cy, cz, rx, ry, rz):
        q = ((ax-cx)/rx)**2 + ((y-cy)/ry)**2 + ((z-cz)/rz)**2
        return np.maximum(0.0, 1.0-q)**2
    support = smooth((z-1.433)/.014)*(1-smooth((z-1.628)/.023))
    support *= 1-smooth((ax-.074)/.010)
    support *= 1-smooth((y+.065)/.055)
    jaw = bump(.058,-.078,1.478,.040,.075,.047)
    chin = bump(.014,-.132,1.465,.037,.045,.028)
    malar = bump(.050,-.105,1.546,.035,.047,.040)
    hollow = bump(.055,-.099,1.515,.030,.046,.027)
    brow = bump(.034,-.138,1.605,.043,.041,.025)
    bridge = bump(.006,-.145,1.563,.017,.028,.034)
    nose = bump(.0,-.157,1.536,.020,.025,.018)
    d[:,0] = np.sign(x)*(.0062*jaw+.0025*chin+.0018*malar-.0018*hollow-.0009*nose)
    d[:,1] = -.0037*chin-.0018*jaw-.0020*malar+.0020*hollow-.0026*brow-.0014*bridge-.0018*nose
    d[:,2] = -.0054*brow-.0013*nose
    # Preserve the complete ocular shell and mouth-contact band, with
    # a smooth exterior transition. Do not project points onto an eye cap.
    ocular = smooth((ax-.004)/.006)*(1-smooth((ax-.057)/.009))
    ocular *= smooth((z-1.540)/.011)*(1-smooth((z-1.592)/.012))
    ocular *= 1-smooth((y+.100)/.018)
    lips = (1-smooth((ax-.040)/.009))*smooth((z-1.478)/.010)
    lips *= (1-smooth((z-1.513)/.010))*(1-smooth((y+.105)/.020))
    d *= (strength*support*(1-ocular)*(1-lips))[:,None]
    return d
