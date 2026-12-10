"""Seam-protected posterior normal-only experiment; no position edits."""
import importlib,json,sys,time
from pathlib import Path
import numpy as np
from mathutils.kdtree import KDTree
sys.dont_write_bytecode=True
sys.path.insert(0,str(Path(__file__).resolve().parent))
b=importlib.import_module('author-original-back-normals-blender')
q,d,m=b.q,b.d,b.m
def main():
    start=time.monotonic()
    model,field,out=map(lambda x:Path(x).resolve(),sys.argv[sys.argv.index('--')+1:])
    q.require(not out.exists(),'output exists')
    raw=q.read_pinned(field,4678824,q.FIELD_SHA)
    parts,rest=d.load_parts(model,field)
    pairs=b.seam_pairs(parts)
    a,c=q.PARTS[:2]
    masks={}
    for name,ids in ((a,pairs[:,0]),(c,pairs[:,1])):
        p=parts[name]['p'];unique=np.unique(ids)
        kd=KDTree(len(unique))
        for i,j in enumerate(unique):kd.insert(p[j],i)
        kd.balance()
        dist=np.array([kd.find(x)[2] for x in p])
        t=np.clip(dist/.025,0,1);w=t*t*(3-2*t)
        w[unique]=0;masks[name]=w
    base,_=b.patch(raw,parts,1.)
    h=8+int.from_bytes(raw[4:8],'little');header=json.loads(raw[8:h])
    dst=bytearray(base);restored=bytearray(base);counts={}
    for part in header['parts']:
        for ch in part['channels']:
            if ch['key'] not in b.KEYS:continue
            at=h+ch['offset'];old=np.frombuffer(raw,dtype=m.DT,count=ch['count'],offset=at)
            new=np.frombuffer(dst,dtype=m.DT,count=ch['count'],offset=at)
            if part['name'] in masks:
                w=masks[part['name']][old['index']][:,None]
                new['values'][:,3:]=(old['values'][:,3:]*(1-w)+new['values'][:,3:]*w).astype(np.float32)
            counts[ch['key']]=counts.get(ch['key'],0)+int(np.count_nonzero(np.any(old['values'][:,3:]!=new['values'][:,3:],axis=1)))
    candidate=bytes(dst);restored=bytearray(candidate)
    for part in header['parts']:
        for ch in part['channels']:
            if ch['key'] not in b.KEYS:continue
            at=h+ch['offset'];old=np.frombuffer(raw,dtype=m.DT,count=ch['count'],offset=at)
            np.frombuffer(restored,dtype=m.DT,count=ch['count'],offset=at)['values'][:,3:]=old['values'][:,3:]
    q.require(bytes(restored)==raw and sum(counts.values())>0,'non-normal bytes drift')
    variants={'original':q.fields(raw),'protected':q.fields(candidate)}
    rows,seams=b.evaluate(parts,variants,['solid','lean','full'])
    test=b.aggregate([r for r in rows if r['build']!='solid'])
    checks=[]
    for z,group in test.items():
        for name,v in group.items():
            a0,a1=v['original'],v['protected']
            checks.append(dict(scenario=z,part=name,passMean=a1['meanDeg']<=a0['meanDeg']+1e-8,passP95=a1['worstP95Deg']<=a0['worstP95Deg']+1e-8))
    seamAbs=max(abs(r['metrics']['protected']-r['metrics']['original']) for r in seams)
    passed=all(x['passMean'] and x['passP95'] for x in checks) and seamAbs<=1e-8
    out.mkdir(parents=True,exist_ok=False)
    report=dict(status='REFERENCE_AND_SEAM_PASS_ART_PENDING' if passed else 'REJECTED',
        scope='Original V28 geometry retained. Back normal deltas only; 25 mm seam protection taper in model rest coordinates.',
        modelSha256=q.MODEL_SHA,fieldSha256=q.FIELD_SHA,scriptSha256=q.sha(Path(__file__).read_bytes()),
        dependencies={v.__name__:q.sha(Path(v.__file__).read_bytes()) for v in (b,b.r,m,d,q)},
        candidateSha256=q.sha(candidate),changedRecords=counts,states=len(seams),surfaceRows=len(rows),
        seamPairs=len(pairs),seamMaxAbsAngleDeltaDeg=seamAbs,holdout=test,checks=checks,
        restSkinningMaxAbsErrorM=rest,rows=rows,seamRows=seams)
    def save():(out/'receipt.json').write_text(json.dumps(report,indent=2,allow_nan=False),encoding='utf-8',newline='\n')
    save()
    print('PROTECTED_BACK_GATE',report['status'],'states',len(seams),'seam delta',seamAbs,'failed',json.dumps([x for x in checks if not(x['passMean'] and x['passP95'])]),flush=True)
    print('PROTECTED_BACK_TORSO',json.dumps({k:test[k][q.PARTS[1]] for k,_ in b.SCENARIOS}),flush=True)
    (out/'back-normal-candidate.bin').write_bytes(candidate)
    b.render(out,parts,variants['protected'])
    report['elapsedSeconds']=time.monotonic()-start;save()
    print('PROTECTED_BACK_DONE',str(out),flush=True)
if __name__=='__main__':main()
