"""Exhaustive Blender-export GLB check for three independent zones before skinning.
Run using Blender's bundled numpy. No Blender file is opened or written.
"""
import json
from pathlib import Path
import struct
import sys
import itertools
import numpy as np


def read_body(path):
    raw = path.read_bytes()
    magic, version, size, length, kind = struct.unpack_from('<5I', raw)
    assert magic == 0x46546C67 and version == 2 and size == len(raw) and kind == 0x4E4F534A
    doc = json.loads(raw[20:20+length])
    types = {5121: 'u1', 5123: '<u2', 5125: '<u4', 5126: '<f4'}

    def view(spec, dtype, n, k):
        buffer = doc['bufferViews'][spec['bufferView']]
        assert buffer['buffer'] == 0 and 'byteStride' not in buffer
        offset = spec.get('byteOffset', 0)
        assert offset + np.dtype(dtype).itemsize*n*k <= buffer['byteLength']
        start = 28+length+buffer.get('byteOffset', 0)+offset
        return np.frombuffer(raw, dtype, n*k, start).reshape(n, k)

    def decode(index):
        a = doc['accessors'][index]
        n, k = a['count'], {'VEC3': 3, 'SCALAR': 1}[a['type']]
        dtype = types[a['componentType']]
        data = np.zeros((n, k), dtype=dtype)
        if 'bufferView' in a:
            data[:] = view(a, dtype, n, k)
        if 'sparse' in a:
            s = a['sparse']
            indices = view(s['indices'], types[s['indices']['componentType']], s['count'], 1).ravel()
            assert np.all(indices[1:] > indices[:-1])
            data[indices] = view(s['values'], dtype, s['count'], k)
        assert np.isfinite(data).all()
        return data

    mesh, = [m for m in doc['meshes'] if m['name'] == 'BF_CC0_L1_Master']
    p, = mesh['primitives']
    names = mesh['extras']['targetNames']
    assert len(set(names)) == len(p['targets']) == 30
    source = [p['attributes'], *p['targets']]
    return names, decode(p['indices']).reshape(-1, 3), np.array([
        np.column_stack((decode(a['POSITION']), decode(a['NORMAL']))) for a in source])


def simulate(targets, ids, background, visibility):
    shared = targets[0].copy()
    total = set(itertools.chain(*ids))
    b = background / 12
    for i in range(1, 31):
        if i not in total:
            shared += targets[i]*(b if names[i-1].endswith('_VOLUME') else .35*b+.65*b*b)
    levels = np.arange(13, dtype=np.float32)[:, None, None] / 12
    return shared, [levels*targets[v]+visibility*(.35*levels+.65*levels**2)*targets[r] for v,r in ids]


def evaluate(prepared, levels):
    x, offsets = prepared
    return x+offsets[0][levels[0]]+offsets[1][levels[1]]+offsets[2][levels[2]]


def geom(vertices, tri):
    a,b,c = vertices[tri, :3].transpose(1,0,2)
    normal = np.cross(b-a,c-a)
    area = np.linalg.norm(normal, axis=1)
    assert np.min(area)>1e-10
    return area, normal/area[:,None]


src, dst, report = map(Path, sys.argv[sys.argv.index('--')+1:])
names, tri, old = read_body(src)
names2, tri2, new = read_body(dst)
assert names == names2 and np.array_equal(tri, tri2) and np.array_equal(old[0], new[0])
ids = [[1+names.index(z+'_'+channel) for channel in ('VOLUME','RELIEF')] for z in ('CHEST','ABS','OBLIQUES')]
changed = np.any(new != old, axis=(0,2))
tri_ids = np.flatnonzero(np.any(changed[tri],axis=1))
unique, compact = np.unique(tri[tri_ids].ravel(),return_inverse=True)
faces = compact.reshape(-1,3)
old, new = old[:,unique], new[:,unique]
results = dict(triangles=len(faces), vertices=len(unique), cases=[])
for background in (0,6,12):
    reference = simulate(old,ids,background,1.)
    candidate = simulate(new,ids,background,1.)
    soft = simulate(new,ids,background,.7)
    worst = {}
    def record(label, values, index):
        k = int(np.argmin(values))
        val = float(values[k])
        if label not in worst or val < worst[label]['min']:
            worst[label] = dict(min=val, levels=levels, element=int(index[k]))
    for levels in itertools.product(range(13),repeat=3):
        a = evaluate(reference,levels)
        b = evaluate(candidate,levels)
        c = evaluate(soft,levels)
        assert np.isfinite(b).all() and np.isfinite(c).all()
        aa,na = geom(a,faces)
        ab,nb = geom(b,faces)
        ac,nc = geom(c,faces)
        record('areaRatio',ab/aa,tri_ids)
        record('faceCos',np.sum(na*nb,axis=1),tri_ids)
        record('softAreaRatio',ac/ab,tri_ids)
        record('softFaceCos',np.sum(nc*nb,axis=1),tri_ids)
        for label,x in (('normalLength',b),('softNormalLength',c)):
            record(label,np.linalg.norm(x[:,3:],axis=1),unique)
    results['cases'].append(dict(background=background,count=13**3,worst=worst))
    print('GRID',background,{k:round(v['min'],5) for k,v in worst.items()},flush=True)
with report.open('x') as f:
    json.dump(results,f,indent=2,allow_nan=False)
for case in results['cases']:
    for k,item in case['worst'].items():
        threshold = .84 if 'AreaRatio' in k or k=='areaRatio' else .93 if 'Cos' in k else 1e-3
        assert item['min'] > threshold, (case['background'],k,item)
print('EXPORT_GRID_PASS',len(results['cases'])*13**3)
