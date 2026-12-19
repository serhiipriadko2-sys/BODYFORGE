"""Rebuild the V9 mesh in memory from local, pinned V5 inputs and verify its GLB.
Run with Blender 5.2 LTS from the repository root. No file is replaced.
The private rig, weight study and two local deformation fields stay outside Git.
"""
import bpy, numpy as np, json, hashlib, math
from mathutils import Vector, Quaternion
from mathutils.bvhtree import BVHTree
from mathutils.kdtree import KDTree
from pathlib import Path
from collections import defaultdict
root = Path.cwd() / '.bodyforge-qa/reference-canon'
src = root / 'reference-garment-hem-reserve-run01/BODYFORGE_REFERENCE_GARMENT_HEM_RESERVE.blend'
sha = lambda p: hashlib.sha256(p.read_bytes()).hexdigest()
pin = 'acdd4276b5e31074f775c6238c22ca856cf47f4ff62dda4fe773067f2855db65'
assert sha(src) == pin

def load(p):
    bpy.ops.wm.open_mainfile(filepath=str(p), load_ui=False, use_scripts=False)
    return [bpy.data.objects['BF_Reference_' + n + '_DRAFT'] for n in ('FullBody', 'ShortTrunks', 'Rig')]

def tri(o):
    o.data.calc_loop_triangles()
    return np.array([t.vertices[:] for t in o.data.loop_triangles])

def tree(p, f):
    return BVHTree.FromPolygons(p.tolist(), f.tolist(), all_triangles=True)

def pairs(p, f):
    t = tree(p, f)
    return {(a, b) for a, b in t.overlap(t) if a < b and (not np.any(f[a, :, None] == f[b, None, :]))}

def normals(p, f):
    return np.cross(p[f[:, 1]] - p[f[:, 0]], p[f[:, 2]] - p[f[:, 0]])

def coords(k):
    p = np.empty(len(k.data) * 3, np.float32)
    k.data.foreach_get('co', p)
    return p.reshape(-1, 3)
o, c, rig = load(src)
P = coords(o.data.shape_keys.key_blocks[0]).astype(float)
F = tri(o)

def setgeo(Q):
    for k in o.data.shape_keys.key_blocks:
        a = coords(k)
        assert np.array_equal(a[subset], P[subset]) or np.array_equal(a[subset], Q[subset])
        a[subset] = Q[subset]
        k.data.foreach_set('co', a.ravel())
    o.data.update()
    bpy.context.view_layer.update()

def ev(o):
    e = o.evaluated_get(bpy.context.evaluated_depsgraph_get())
    m = e.to_mesh()
    a = np.empty(3 * len(m.vertices), np.float32)
    m.vertices.foreach_get('co', a)
    e.to_mesh_clear()
    M = np.array(e.matrix_world)
    return a.reshape(-1, 3) @ M[:3, :3].T + M[:3, 3]
profile = root / 'head-skin-weight-probe-20261211'
out = root / 'reference-clearance-run01'
for file, expected in [(profile / 'best-alpha.npy', 'e6641cd65afb40bc01d49f0119c735e7083e5bce14cef8510e872fe6bba999a5'), (profile / 'best-weights.npy', '3db04b7d8571e45c8a465be9e094a602be9728d31c6b0a01c950463817ef28a3'), (root / 'v6-refined.npy', 'd4a8125a3a45fe88bc56912c294a2ba8eec8accb5be811ef6a71946bd075f222'), (root / 'reference-face-rig-run01/hem-opt.npy', '43c43d918f9ba13eca9edb8c4e2923677d13c6a33a8de42c09a045da03913116'), (out / 'BODYFORGE_REFERENCE_CLEARANCE.blend', 'cb394d0a55fc1ef3f2699cf35a0ec1f38bd3da191d99dc6423fdfc9f2467c93f'), (out / 'reference-body-clearance.glb', '1c979ef02c3470011be5b43c50dd17869ec506d466e796aacd72dec1307e1f42')]:
    assert sha(file) == expected, file
subset = np.flatnonzero(np.any(P != np.load(root / 'v6-refined.npy'), axis=1))
assert len(subset) <= 40
CF = tri(c)
profile = root / 'head-skin-weight-probe-20261211'
report = json.loads((profile / 'results.json').read_text())
assert report['sourceSha256'] == pin and report['best']['low'] == 1.45 and (report['best']['high'] == 1.495) and (report['best']['frontBias'] == 0)

def weights(o):
    w = np.zeros((len(o.data.vertices), len(o.vertex_groups)), np.float32)
    for v in o.data.vertices:
        for g in v.groups:
            w[v.index, g.group] = g.weight
    return w

def pose(p, fr):
    bpy.context.scene.frame_set(fr)
    head = rig.pose.bones['head']
    head.rotation_mode = 'QUATERNION'
    rot = head.bone.matrix_local.to_quaternion().inverted()
    head.rotation_quaternion = Quaternion(rot @ Vector((0, 0, 1)), math.radians(p[0])) @ Quaternion(rot @ Vector((1, 0, 0)), math.radians(p[1])) @ Quaternion(rot @ Vector((0, 1, 0)), math.radians(p[2]))
    bpy.context.view_layer.update()

def quality(p, f):
    e = p[f] - p[np.roll(f, 1, axis=1)]
    a = np.linalg.norm(normals(p, f), axis=1)
    return (a / 2, 2 * np.sqrt(3) * a / np.sum(e * e, axis=(1, 2)))

def digest(x):
    return hashlib.sha256(x).hexdigest()

def invariant(m):
    return (digest(tri(m).tobytes()), [digest(np.asarray([v.uv[:] for v in l.data], np.float32).tobytes()) for l in m.data.uv_layers], [x.name for x in m.data.materials], [(k.name, digest((coords(k) - coords(k.relative_key)).tobytes())) for k in m.data.shape_keys.key_blocks], sorted(((d.data_path, d.driver.expression) for d in m.data.shape_keys.animation_data.drivers)))

def meta():
    return (invariant(o), invariant(c), weights(c).tobytes(), coords(c.data.shape_keys.key_blocks[0]).tobytes(), [(b.name, b.parent.name if b.parent else None, np.array(b.matrix_local).tobytes()) for b in rig.data.bones], {i.name: digest(bytes(i.packed_file.data)) for i in bpy.data.images if i.packed_file}, {m.name: (m.parent_bone, np.array([v.co[:] for v in m.data.vertices]).tobytes()) for m in bpy.data.objects if m.type == 'MESH' and m.parent_bone})
before = meta()
feet = [coords(k)[P[:, 2] < 0.2] for k in o.data.shape_keys.key_blocks]

# V6. Isolate dynamic weight repair before correcting the neutral mesh.
W = weights(o)
w = np.load(profile / 'best-weights.npy')
alpha = np.load(profile / 'best-alpha.npy')
idx = np.flatnonzero(alpha > 0)
assert np.array_equal(W[alpha == 0], w[alpha == 0]) and np.min(P[idx, 2]) >= 1.45 and np.isfinite(w).all()
assert np.abs(w[idx].sum(1) - 1).max() < 2e-06 and np.all(w >= 0)
assert np.all(w[subset, 4] == 1)
oldpairs = pairs(ev(o), F)
assert len(oldpairs) == 23
for j, g in enumerate(o.vertex_groups):
    g.remove(idx.tolist())
    for i in idx[w[idx, j] > 0]:
        g.add([int(i)], float(w[i, j]), 'REPLACE')
o.data.update()
bpy.context.view_layer.update()
assert np.array_equal(weights(o), w)
for case in report['cases']:
    pose(case['pose'], case['frame'])
    sp = pairs(ev(o), F)
    assert not sp - oldpairs, (case, sp - oldpairs)
print('WEIGHTS_ONLY_PASS', len(report['cases']), flush=True)
pose((0, 0, 0), 1)
Q6 = np.load(root / 'v6-refined.npy')
setgeo(Q6)
assert not pairs(ev(o), F)
delta = np.load(root / 'reference-face-rig-run01/hem-opt.npy')

# V7. Transfer local trunk and thigh offsets to all relative keys.
def hip():
    x, y, z = Q6.T * 1000

    def sm(t):
        t = np.clip(t, 0, 1)
        return t * t * (3 - 2 * t)
    shift = 0.00395 * np.tanh(x / 2.75) * sm((50 - abs(x)) / 31) * sm((105 - abs(y + 10)) / 58) * sm((800 - z) / 41) * sm((z - 660) / 58)
    for k in o.data.shape_keys.key_blocks:
        p = coords(k)
        p[:, 0] += shift
        k.data.foreach_set('co', p.ravel())
    o.data.update()
    bpy.context.view_layer.update()
    assert np.array_equal(F, tri(o))
    a, s = quality(Q6, F)
    c7 = coords(o.data.shape_keys.key_blocks[0])
    b, t = quality(c7, F)
    print('hip', np.count_nonzero(shift), min(b / a), min(t / s), flush=True)
    assert min(b / a) > 0.55 and min(t / s) > 0.55 and np.all((normals(Q6, F) * normals(c7, F)).sum(1) > 0)
    old = coords(c.data.shape_keys.key_blocks[0])
    new = old + delta
    for k in c.data.shape_keys.key_blocks:
        a = coords(k)
        b = a + delta
        assert np.max(abs(b - new - (a - old))) < 1.3e-07
        k.data.foreach_set('co', b.ravel())
    c.data.update()
    bpy.context.view_layer.update()
    assert np.array_equal(CF, tri(c))
hip()
base = coords(o.data.shape_keys.key_blocks[0])
old = {k.name: coords(k) for k in o.data.shape_keys.key_blocks}

def smooth(t):
    t = np.clip(t, 0, 1)
    return t * t * (3 - 2 * t)

def gauss(t):
    return np.exp(-t * t)

# V8. Keep muscle controls and modify the regional deltas.
def sculpt():
    x, y, z = base.T * 1000
    u = abs(x)
    front = smooth((-y - 43) / 47)
    sternum = 1 - 0.86 * gauss(u / 17)
    pec = front * sternum * smooth((178 - u) / 39) * smooth((z - 1185) / 41) * smooth((1380 - z) / 56)
    lower = 1220 + 0.0015 * (u - 64) ** 2
    ridge = gauss((z - lower) / 26) * gauss((u - 82) / 90)
    clav = gauss((z - 1312 + 0.13 * u) / 51) * gauss((u - 69) / 94)
    for k in o.data.shape_keys.key_blocks[1:]:
        a = old[k.name].copy()
        name = k.name
        if name == 'CHEST_VOLUME':
            a[:, 1] -= 0.001 * pec * (10 * clav + 6 * ridge)
        elif name == 'CHEST_RELIEF':
            a[:, 1] -= 0.001 * pec * (7.2 * ridge + 2.4 * clav)
        elif name.startswith('ABS_'):
            scale = 1 - (0.33 if name.endswith('RELIEF') else 0.12) * smooth((z - 1000) / 120)
            a = base + (a - base) * scale[:, None]
        elif name.startswith(('QUADS_', 'HAMSTRINGS_')):
            band = smooth((718 - z) / 82) * smooth((z - 492) / 71)
            amount = 0.43 if name.endswith('RELIEF') else 0.23
            a = base + (a - base) * (1 - amount * band[:, None])
        elif name.startswith('SHOULDERS_'):
            pick = (z < 1390) & (z > 1190)
            a[pick, 0] -= 0.17 * smooth((1390 - z[pick]) / 24) * smooth((z[pick] - 1190) / 34) * (a[pick, 0] - base[pick, 0])
        else:
            continue
        assert np.isfinite(a).all() and np.array_equal(a[(z >= 1390) | (z < 475)], old[name][(z >= 1390) | (z < 475)]), name
        k.data.foreach_set('co', a.ravel())
    o.data.update()
    bpy.context.view_layer.update()
sculpt()
x, y, z = coords(o.data.shape_keys.key_blocks[0]).T * 1000

def sm(t):
    t = np.clip(t, 0, 1)
    return t * t * (3 - 2 * t)

# V9. Blend medial thigh clearance into the surrounding mesh.
def shift(amount):
    return amount * 0.001 * np.tanh(x / 6) * sm((74 - abs(x)) / 49) * sm((118 - abs(y + 3)) / 64) * sm((782 - z) / 51) * sm((z - 520) / 158)
change = shift(1.45)
changed = change != 0

def apply():
    for k in o.data.shape_keys.key_blocks:
        p = coords(k)
        p[:, 0] += change
        k.data.foreach_set('co', p.ravel())
    o.data.update()
    bpy.context.view_layer.update()
apply()
replayed = meta()
for i in (0, 1):
    assert before[i][:3] == replayed[i][:3] and before[i][4] == replayed[i][4]
    assert [k for k, h in before[i][3]] == [k for k, h in replayed[i][3]]
assert before[2] == replayed[2] and before[4:] == replayed[4:]
assert all((np.array_equal(coords(k)[P[:, 2] < 0.2], foot) for k, foot in zip(o.data.shape_keys.key_blocks, feet, strict=True)))
body = coords(o.data.shape_keys.key_blocks[0])
import struct
out = root / 'reference-clearance-run01'
GLB = out / 'reference-body-clearance.glb'
PREV = src.parent / 'reference-body-garment-hem-reserve.glb'
assert sha(PREV) == '821a054bf5d3cfbfb0013afcdb43b6abacb6f8b61bc318d1c9edd591dfc092b6'
o, c, rig = load(out / 'BODYFORGE_REFERENCE_CLEARANCE.blend')
assert replayed == meta() and np.array_equal(w, weights(o))
assert np.array_equal(body, coords(o.data.shape_keys.key_blocks[0]))
print('V9_REPLAY_PASS')
Q = coords(o.data.shape_keys.key_blocks[0])
C = coords(c.data.shape_keys.key_blocks[0])
samples = []
anchors = [6985, 7278, 6775, 26414]
for target in [(0, -0.1, 1.47), (0.092, -0.14, 1.26), (0.18, -0.07, 1.24), (0.08, -0.09, 0.64), (0.25, -0.07, 1.18), (0.033, -0.12, 1.11), (0.11, 0, 0.38)]:
    anchors.append(int(np.argmin(np.linalg.norm(Q - target, axis=1))))
for fr in (1, 7, 13):
    for angles in [[0, 0, 0], [-12, 6, 3], [23, -11, -9], [1, 14, -7]]:
        pose(angles, fr)
        samples.append((fr, angles, ev(o), ev(c)))

def up(p):
    return [[float(x), float(z), float(-y)] for x, y, z in p]
assert json.loads((out / 'anchors.json').read_text()) == dict(base=up(Q[anchors]), rows=[dict(level=(fr - 1) // 1, angles=ang, positions=up(p[anchors])) for fr, ang, p, _ in samples])

def images(p):
    b = p.read_bytes()
    n = struct.unpack_from('<I', b, 12)[0]
    doc = json.loads(b[20:20 + n])
    buf = b[28 + n:]

    def get(i):
        v = doc['bufferViews'][i]
        s = v.get('byteOffset', 0)
        return digest(buf[s:s + v['byteLength']])
    return sorted((get(im['bufferView']) for im in doc['images']))
assert images(PREV) == images(GLB)
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(GLB))
o, c = sorted([m for m in bpy.data.objects if m.type == 'MESH' and m.data.shape_keys], key=lambda m: -len(m.data.vertices))
rig = next((m for m in bpy.data.objects if m.type == 'ARMATURE'))

# GLB may duplicate vertices at UV seams. Resolve logical indices in rest space.
def mapping(m, b):
    kd = KDTree(len(b))
    for i, v in enumerate(b):
        kd.insert(Vector(v), i)
    kd.balance()
    a = coords(m.data.shape_keys.key_blocks[0])
    r = [kd.find(Vector(v)) for v in a]
    ix = np.array([x[1] for x in r])
    assert len(set(ix)) == len(b) and max((x[2] for x in r)) < 1e-05
    return ix
bi = mapping(o, Q)
ci = mapping(c, C)
IF = tri(o)
IC = tri(c)

def logical(p, f, ix):
    t = tree(p, f)
    z = ix[f]
    return [(a, b) for a, b in t.overlap(t) if a < b and (not np.any(z[a, :, None] == z[b, None, :]))]
for prefix, degree in [('upperarm', 14), ('thigh', 3)]:
    for side, sign in [('L', 1), ('R', -1)]:
        b = rig.pose.bones[prefix + '_' + side]
        b.rotation_mode = 'QUATERNION'
        axis = b.bone.matrix_local.to_quaternion().inverted() @ Vector((0, 1, 0))
        b.rotation_quaternion = Quaternion(axis, math.radians(sign * degree))
rows = []
for fr, angles, b0, c0 in samples:
    t = (fr - 1) / 12
    for m in [o, c]:
        assert len(m.data.shape_keys.key_blocks) == 31
        for k in m.data.shape_keys.key_blocks:
            k.value = 0.0 if k.name == 'Basis' else t if k.name.endswith('_VOLUME') else 0.35 * t + 0.65 * t * t
    pose(angles, fr)
    p = ev(o)
    s = ev(c)
    err = np.linalg.norm(p - b0[bi], axis=1)
    cerr = np.linalg.norm(s - c0[ci], axis=1)
    r = dict(frame=fr, angles=angles, max=float(max(err)), cloth=float(max(cerr)), selfPairs=logical(p, IF, bi), clothSelf=logical(s, IC, ci), garment=tree(p, IF).overlap(tree(s, IC)))
    print(fr, angles, r['max'], r['cloth'], len(r['selfPairs']), len(r['garment']), flush=True)
    rows.append(r)
assert len(rows) == 12
assert all((max(r['max'], r['cloth']) < 5e-05 and (not (r['selfPairs'] or r['clothSelf'] or r['garment'])) for r in rows))
print('V9_ROUNDTRIP_PASS')
