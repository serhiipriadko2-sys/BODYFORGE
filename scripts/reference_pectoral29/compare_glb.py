import hashlib,json,struct,sys
from pathlib import Path
def glb(p):
 b=Path(p).read_bytes(); size=struct.unpack_from('<I',b,12)[0];return json.loads(b[20:20+size]),b[28+size:]
def buf(d,b,index):
 i=d['bufferViews'][index];p=i.get('byteOffset',0);return b[p:p+i['byteLength']]
def hashbuf(d,b,i):return hashlib.sha256(buf(d,b,i)).hexdigest()
def value(d,b,i):
 a=dict(d['accessors'][i]); v=a.pop('bufferView',None)
 if v is not None:a['data_hash']=hashbuf(d,b,v)
 if 'sparse' in a:
  for k in ('indices','values'):a['sparse'][k]['bufferView']=hashbuf(d,b,a['sparse'][k]['bufferView'])
 return a
a,A=glb(sys.argv[1]);b,B=glb(sys.argv[2])
assert not a.get('animations') and not b.get('animations')
for k in ('materials','skins','nodes','textures','samplers'):assert a[k]==b[k],k
for x,y in zip(a['images'],b['images'],strict=True):assert x['name']==y['name'] and hashbuf(a,A,x['bufferView'])==hashbuf(b,B,y['bufferView'])
D=set()
for m,n in zip(a['meshes'],b['meshes'],strict=True):
 assert m['name']==n['name'] and m.get('extras')==n.get('extras')
 names=m.get('extras',{}).get('targetNames',[])
 for p,q in zip(m['primitives'],n['primitives'],strict=True):
  assert p['attributes'].keys()==q['attributes'].keys() and value(a,A,p['indices'])==value(b,B,q['indices'])
  assert all(value(a,A,p['attributes'][k])==value(b,B,q['attributes'][k]) for k in p['attributes'])
  for i,(t,u) in enumerate(zip(p.get('targets',[]),q.get('targets',[]),strict=True)):
   assert t.keys()==u.keys()
   for k in t:
    if value(a,A,t[k])!=value(b,B,u[k]):D.add((m['name'],names[i],k))
zones=('CHEST_RELIEF','ABS_RELIEF') if Path(sys.argv[2]).name=='reference-body-torso30.glb' else ('CHEST_RELIEF',)
if Path(sys.argv[2]).name=='reference-body-relief31.glb':
 zones=tuple(z+'_'+t for z in ('CHEST','ABS','OBLIQUES') for t in ('RELIEF','VOLUME'))
 for left,right in zip(a['skins'],b['skins'],strict=True):
  assert value(a,A,left['inverseBindMatrices'])==value(b,B,right['inverseBindMatrices'])
assert D=={('BF_CC0_L1_Master',name,i) for name in zones for i in ('NORMAL','POSITION')},D
print('GLB_PASS',len(a['images']),len(a['meshes']),sorted(D))
