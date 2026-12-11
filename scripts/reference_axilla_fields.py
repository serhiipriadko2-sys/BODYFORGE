"""Bounded local triceps growth reserve in the current reference rest space.
The window is an artist-selected region from measured source contacts, not
an anatomical constant. It never adds, reverses or reorients growth.
"""
import numpy as np

def axilla_retention(points, minimum=0.1):
 p=np.asarray(points,dtype=np.float64)
 if p.ndim!=2 or p.shape[1]!=3 or not np.isfinite(p).all():
  raise ValueError('finite Nx3 rest coordinates required')
 if not np.isscalar(minimum) or not np.isfinite(minimum) or not 0<=minimum<=1:
  raise ValueError('minimum must be in [0,1]')
 def fade(value,center,plateau,falloff):
  t=np.clip((np.abs(value-center)-plateau)/falloff,0,1)
  return 1-t*t*(3-2*t)
 x,y,z=p.T
 reserve=fade(np.abs(x),.182,.026,.030)*fade(y,.030,.035,.040)*fade(z,1.205,.025,.050)
 return 1-(1-float(minimum))*reserve
