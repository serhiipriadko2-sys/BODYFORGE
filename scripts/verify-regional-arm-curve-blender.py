"""BF-310: local arm-curve geometry audit on the exact combined V39 body fields.

Uses the pinned independent Blender geometry audit from the posterior-shape
checkout. No game asset, topology, or save changes.
"""
import importlib,json,sys,time
from pathlib import Path
import numpy as np
sys.dont_write_bytecode=True
ARMS=('biceps','triceps','forearms')
AMP=.85
SHA='b04e6e8be2093dc0197712d0511b3d3805fb8d771364f0ab073798476558e48d'
def main():
    start=time.monotonic()
    audit,model,original,combined,out=map(lambda x:Path(x).resolve(),sys.argv[sys.argv.index('--')+1:])
    if out.exists():raise ValueError('output exists')
    sys.path.insert(0,str(audit))
    d=importlib.import_module('author-regional-deltoid-shape-blender')
    q=d.q
    b=importlib.import_module('author-original-back-normals-blender')
    raw=q.read_pinned(combined,4678824,SHA)
    fields=q.fields(raw)
    parts,rest=d.load_parts(model,original)
    for name,v in parts.items():v['ch']=fields[name][1]
    controls=q.verify_bvh_control()
    pairs=b.seam_pairs(parts)
    skin,torso=q.PARTS[:2]
    def lv(zones,l,bg):
        return [l if z in zones else 0 if z in ARMS else bg for z in q.ZONES]
    def state(build,zones,l,bg):
        a=lv(zones,l,bg)
        c=[x+AMP*x*(1-x/12) if z in ARMS else x for z,x in zip(q.ZONES,a)]
        p={n:q.morph(v['p'],v['ch'],build,a,'baseline') for n,v in parts.items()}
        s={n:q.morph(v['p'],v['ch'],build,c,'baseline') for n,v in parts.items()}
        if l in (0,12):q.require(all(np.array_equal(p[n],s[n]) for n in p),'endpoint drift')
        for n,v in parts.items():
            support=np.unique(np.concatenate([v['ch'][z.upper()+'_'+k][0] for z in zones for k in ('VOLUME','RELIEF')]))
            keep=np.ones(len(p[n]),bool);keep[support]=False
            q.require(np.array_equal(p[n][keep],s[n][keep]),'outside support drift')
        q.require(np.array_equal(p[q.PARTS[2]],s[q.PARTS[2]]),'shorts drift')
        return p,s
    growth={}
    for z in ARMS:
        a0,_=state('solid',(z,),0,0);a12,_=state('solid',(z,),12,0)
        a1,c1=state('solid',(z,),1,0);a6,c6=state('solid',(z,),6,0)
        pp=[]
        for n in q.PARTS[:2]:
            ids=np.linalg.norm(a12[n]-a0[n],axis=1)>1e-7
            pp.append((n,ids))
        def rms(x):return float(np.sqrt(np.mean(np.concatenate([np.sum((x[n][i]-a0[n][i])**2,axis=1) for n,i in pp])))*1000)
        growth[z]={'level1OriginalMm':rms(a1),'level1EarlyMm':rms(c1),'level6OriginalMm':rms(a6),'level6EarlyMm':rms(c6),'level12Mm':rms(a12)}
    rows=[]
    for build in q.BUILDS:
        for bg in (0,12):
            for tag,zones in [(z,(z,)) for z in ARMS]+[('arms',ARMS)]:
                for l in range(13):
                    a,c=state(build,zones,l,bg)
                    gap=(c[skin]-a[skin])[pairs[:,0]]-(c[torso]-a[torso])[pairs[:,1]]
                    seam=float(np.max(np.linalg.norm(gap,axis=1)))
                    for pose in q.POSES:
                        x,y=d.posed(parts,a,pose),d.posed(parts,c,pose)
                        ca=d.collision_pairs(parts,x);cb=ca if l in (0,12) else d.collision_pairs(parts,y)
                        top=[d.topology(x[n],y[n],parts[n]['f']) for n in q.PARTS]
                        rows.append(dict(build=build,bg=bg,scenario=tag,level=l,pose=pose,seamMaxAddedM=seam,
                            minAreaRatio=min(v[0] for v in top),orientationReversals=sum(v[1] for v in top),
                            collapseEvents=sum(v[2] for v in top),
                            newGarmentPairs=sum(len(cb[n]-ca[n]) for n in ca)))
        print('ARM_GEOMETRY_BUILD',build,len(rows),flush=True)
    q.require(len(rows)==936,'matrix count')
    summary=dict(states=len(rows),seamPairs=len(pairs),maxAddedSeamM=max(r['seamMaxAddedM'] for r in rows),
                 minAreaRatio=min(r['minAreaRatio'] for r in rows),
                 orientationReversals=sum(r['orientationReversals'] for r in rows),
                 collapseEvents=sum(r['collapseEvents'] for r in rows),
                 newGarmentPairs=sum(r['newGarmentPairs'] for r in rows))
    passed=summary['maxAddedSeamM']<5e-6 and not any(summary[k] for k in ('orientationReversals','collapseEvents','newGarmentPairs'))
    report=dict(status='GEOMETRY_PASS_ART_PENDING' if passed else 'GEOMETRY_REJECTED',scope='Original arm field path, local early reparameterization, 3 sampled idle poses, not full movement',
        amplitude=AMP,combinedSha256=SHA,sourceSha256=q.FIELD_SHA,modelSha256=q.MODEL_SHA,scriptSha256=q.sha(Path(__file__).read_bytes()),
        dependencies={v.__name__:q.sha(Path(v.__file__).read_bytes()) for v in (d,q,b,b.r,b.m)},controls=controls,restSkinningMaxAbsErrorM=rest,
        growth=growth,summary=summary,rows=rows,elapsedSeconds=time.monotonic()-start)
    out.mkdir(parents=True,exist_ok=False)
    (out/'receipt.json').write_text(json.dumps(report,indent=2,allow_nan=False),encoding='utf-8',newline='\n')
    print('ARM_GEOMETRY_GATE',report['status'],json.dumps(summary),json.dumps(growth),flush=True)
if __name__=='__main__':main()
