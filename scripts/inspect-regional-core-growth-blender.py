"""Inspect the actual core fields of the current V39 review, without modifying them."""
import sys,importlib,json
from pathlib import Path
import numpy as np
sys.dont_write_bytecode=True
audit,model,original,current=map(Path,sys.argv[sys.argv.index('--')+1:])
sys.path.insert(0,str(audit))
d=importlib.import_module('author-regional-deltoid-shape-blender');q=d.q
parts,_=d.load_parts(model,original)
raw=q.read_pinned(current,5126692,'88952d421546f080c5c4ad1714c2edfa87f1f88645ef59b183e3bdf1c506515e')
fields=q.fields(raw)
for n,v in parts.items():
 p=v['p'];ch=fields[n][1]
 for zone in ('ABS','OBLIQUES'):
  for typ in ('VOLUME','RELIEF'):
   ids,delta=ch[zone+'_'+typ];u=delta[:,:3]
   if not len(ids):continue
   mag=np.linalg.norm(u,axis=1)*1000;active=mag>1e-5
   coords=p[ids][active]
   print(n,zone,typ,'count',len(ids),'active',int(active.sum()),'peak',float(mag.max()),'rms',float(np.sqrt(np.mean(mag[active]**2))) if active.any() else 0)
   if not len(coords):continue
   print('bounds',coords.min(axis=0).tolist(),coords.max(axis=0).tolist())
   for y in np.arange(.7,1.31,.04):
    k=(p[ids,1]>=y)&(p[ids,1]<y+.04)
    if k.any():print('  height',round(float(y+.02),3),'n',int(k.sum()),'p90',round(float(np.quantile(mag[k],.9)),3),'peak',round(float(mag[k].max()),3),'signedZ',np.round(np.quantile(u[k,2]*1000,[.1,.5,.9]),3).tolist())
