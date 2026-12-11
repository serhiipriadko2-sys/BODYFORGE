"""Pure reference image sampling contracts; local authoring only."""
import numpy as np

def detail_ratio(image, radius):
 a=np.asarray(image,dtype=np.float64)
 if a.ndim!=3 or a.shape[2]!=3 or not np.isfinite(a).all() or not isinstance(radius,int) or radius<1:raise ValueError('Finite RGB image and positive integer radius required')
 if np.any(a<0):raise ValueError('Negative color')
 # Two separable box passes approximate a soft illumination field.
 # Ratio, not subtraction, makes exposure scaling cancel.
 def blur(src):
  out=src
  for axis in (0,1):
   pads=[(0,0)]*3;pads[axis]=(radius,radius)
   z=np.pad(out,pads,mode='edge');z=np.cumsum(z,axis=axis)
   shape=list(z.shape);shape[axis]=1;z=np.concatenate((np.zeros(shape),z),axis=axis)
   n=2*radius+1;hi=[slice(None)]*3;lo=[slice(None)]*3;hi[axis]=slice(n,None);lo[axis]=slice(None,-n)
   out=(z[tuple(hi)]-z[tuple(lo)])/n
  return out
 low=blur(blur(a))
 return np.clip(a/np.maximum(low,1e-10),.45,1.8)

def sample_bilinear(image, x, y):
 a=np.asarray(image,dtype=np.float64);x=np.asarray(x,float);y=np.asarray(y,float)
 if a.ndim!=3 or a.shape[2]!=3 or x.shape!=y.shape or not np.isfinite(a).all() or not np.isfinite(x).all() or not np.isfinite(y).all():raise ValueError('Invalid sample arrays')
 h,w,_=a.shape;valid=(x>=0)&(x<=w-1)&(y>=0)&(y<=h-1);xx=np.clip(x,0,w-1);yy=np.clip(y,0,h-1)
 i=np.floor(xx).astype(int);j=np.floor(yy).astype(int);fx=(xx-i)[...,None];fy=(yy-j)[...,None]
 out=(a[j,i]*(1-fx)+a[j,np.minimum(i+1,w-1)]*fx)*(1-fy)+(a[np.minimum(j+1,h-1),i]*(1-fx)+a[np.minimum(j+1,h-1),np.minimum(i+1,w-1)]*fx)*fy
 return out,valid

def blend_detail(base, ratio, mask, strength):
 a=np.asarray(base);r=np.asarray(ratio,float);m=np.asarray(mask,float)
 if a.ndim!=2 or a.shape[1]!=3 or r.shape!=a.shape or m.shape!=(len(a),) or not np.isfinite(a).all() or not np.isfinite(r).all() or not np.isfinite(m).all() or not 0<=strength<=1 or np.any((m<0)|(m>1)):raise ValueError('Invalid blend')
 out=a.copy();active=m>0;out[active]=np.clip(a[active]*(1+(np.clip(r[active],.45,1.8)-1)*m[active,None]*strength),0,1)
 return out
