"""BF-310: local elbow-adjacent relief attenuation, original volume retained.

Uses pinned independent Blender audit helpers. Does not write game assets.
Artist-selected local mask; anatomical and release approval remain separate.
"""
import importlib,json,sys,time
from pathlib import Path
import numpy as np
from mathutils.kdtree import KDTree
from mathutils import Vector
sys.dont_write_bytecode=True
ARMS=('biceps','triceps','forearms')
KEYS=tuple(z.upper()+'_RELIEF' for z in ARMS)
SOURCE='b04e6e8be2093dc0197712d0511b3d3805fb8d771364f0ab073798476558e48d'
def smooth(x):
    t=np.clip(x,0,1)
    return t*t*(3-2*t)
def main():
    start=time.monotonic()
    audit,model,original,combined,out=map(lambda x:Path(x).resolve(),sys.argv[sys.argv.index('--')+1:])
    if out.exists():raise ValueError('output exists')
    sys.path.insert(0,str(audit))
    d=importlib.import_module('author-regional-deltoid-shape-blender')
    q=d.q
    b=importlib.import_module('author-original-back-normals-blender')
    m=b.m
    raw=q.read_pinned(combined,4678824,SOURCE)
    parts,rest=d.load_parts(model,original)
    fields=q.fields(raw)
    for name,v in parts.items():v['ch']=fields[name][1]
    doc,_=q.load_glb(q.read_pinned(model,14719772,q.MODEL_SHA))
    worlds=q.scene_matrices(doc)
    joints={n['name']:np.array(worlds[i].translation,dtype=np.float64) for i,n in enumerate(doc['nodes']) if 'name' in n}
    limbs=[]
    for side in ('L','R'):
        a,e,w=(joints[k+'_'+side] for k in ('upperarm','forearm','hand'))
        axis=(w-a)/np.linalg.norm(w-a)
        limbs.append((e,axis))
    pairs=b.seam_pairs(parts)
    masks={}
    for name,v in parts.items():
        p=v['p'].astype(np.float64);strength=np.zeros(len(p))
        for elbow,axis in limbs:
            r=p-elbow;proj=r@axis
            radial=np.linalg.norm(r-proj[:,None]*axis,axis=1)
            local=(1-smooth((np.abs(proj)-.035)/.085))*(1-smooth((radial-.08)/.06))
            strength=np.maximum(strength,local)
        if name in q.PARTS[:2]:
            ids=np.unique(pairs[:,q.PARTS.index(name)])
            kd=KDTree(len(ids))
            for i,j in enumerate(ids):kd.insert(p[j],i)
            kd.balance()
            dist=np.array([kd.find(x)[2] for x in p])
            strength*=smooth(dist/.025);strength[ids]=0
        # Keep every garment byte and torso-surface byte exact. For exposed skin,
        # protect the cuff using the minimum sampled baseline distance to the
        # shirt over three builds and independent endpoint/background states.
        if name != 'BF_Foundation_Skin':
            strength[:]=0
        else:
            ids=np.unique(np.concatenate([v['ch'][k][0] for k in KEYS]))
            ids=ids[strength[ids]>0]
            clearance=np.full(len(ids),np.inf)
            shirt=parts['BF_Foundation_Shirt']
            for build in q.BUILDS:
                for bg in (0,12):
                    for tag,zones in [(z,(z,)) for z in ARMS]+[('arms',ARMS)]:
                        for level in (0,12):
                            lv=[level if z in zones else 0 if z in ARMS else bg for z in q.ZONES]
                            sp=q.morph(shirt['p'],shirt['ch'],build,lv,'baseline')
                            bp=q.morph(v['p'],v['ch'],build,lv,'baseline')
                            tree=q.tree(sp,shirt['f'])
                            dist=np.array([tree.find_nearest(Vector(bp[i]))[3] for i in ids])
                            clearance=np.minimum(clearance,dist)
            q.require(np.isfinite(clearance).all(),'cuff clearance')
            strength[ids]*=smooth((clearance-.022)/.028)
            print('CUFF_PROTECTION',len(ids),int(np.count_nonzero(clearance<=.022)),int(np.count_nonzero(strength[ids]>0)),flush=True)

        masks[name]=1-.95*strength
        q.require(np.isfinite(masks[name]).all() and masks[name].min()>=.049999,'mask')
    h=8+int.from_bytes(raw[4:8],'little');header=json.loads(raw[8:h])
    dst=bytearray(raw);stats={}
    for part in header['parts']:
        name=part['name'];v=parts[name];stats[name]={}
        for c in part['channels']:
            if c['key'] not in KEYS:continue
            rec=np.frombuffer(dst,dtype=m.DT,count=c['count'],offset=h+c['offset'])
            ids=rec['index']
            if not len(ids):continue
            before=rec['values'].copy();factor=masks[name][ids,None]
            rec['values'][:]=(before.astype(np.float64)*factor).astype(np.float32)
            after=rec['values']
            stats[name][c['key']]=dict(changed=int(np.count_nonzero(np.any(before!=after,axis=1))),
                minRetainedFactor=float(factor.min()),maxCorrectionMm=float(np.max(np.linalg.norm(after[:,:3]-before[:,:3],axis=1))*1000))
            q.require(np.array_equal(before[factor[:,0]==1],after[factor[:,0]==1]),'outside mask drift')
            q.require(np.all(np.linalg.norm(after[:,:3],axis=1)<=np.linalg.norm(before[:,:3],axis=1)+1e-8),'relief amplified')
    candidate=bytes(dst);restore=bytearray(candidate)
    for part in header['parts']:
        for c in part['channels']:
            if c['key'] not in KEYS:continue
            at=h+c['offset'];old=np.frombuffer(raw,dtype=m.DT,count=c['count'],offset=at)
            np.frombuffer(restore,dtype=m.DT,count=c['count'],offset=at)['values'][:]=old['values']
    q.require(bytes(restore)==raw,'unauthorized byte drift')
    q.require(candidate!=raw,'empty correction')
    corrected=q.fields(candidate)
    out.mkdir(parents=True,exist_ok=False)
    (out/'elbow-relief-candidate.bin').write_bytes(candidate)
    report=dict(status='ART_PREVIEW_NOT_QUALIFIED',sourceSha256=SOURCE,modelSha256=q.MODEL_SHA,
        scriptSha256=q.sha(Path(__file__).read_bytes()),candidateSha256=q.sha(candidate),
        dependencies={v.__name__:q.sha(Path(v.__file__).read_bytes()) for v in (d,q,b,b.r,m)},
        scope='Original combined V39 volume, locally attenuated existing arm RELIEF position and normal vectors, fixed rest-space mask and sampled cuff clearance guard',
        mask=dict(innerM=.035,outerM=.120,radialInnerM=.08,radialOuterM=.14,maxAttenuation=.95,seamTaperM=.025,cuffProtectionM=.022,cuffTaperM=.028),
        joints={k:v.tolist() for k,v in joints.items() if k.startswith(('upperarm_','forearm_','hand_'))},
        stats=stats,controls=q.verify_bvh_control(),restSkinningMaxAbsErrorM=rest)
    def save():(out/'receipt.json').write_text(json.dumps(report,indent=2,allow_nan=False),encoding='utf-8',newline='\n')
    save()
    print('ELBOW_CANDIDATE_READY',report['candidateSha256'],json.dumps(stats),flush=True)
    skin,torso=q.PARTS[:2]
    rows=[]
    for build in q.BUILDS:
        for bg in (0,12):
            for tag,zones in [(z,(z,)) for z in ARMS]+[('arms',ARMS)]:
                for l in (0,1,6,12):
                    lv=[l if z in zones else 0 if z in ARMS else bg for z in q.ZONES]
                    a={n:q.morph(v['p'],v['ch'],build,lv,'baseline') for n,v in parts.items()}
                    c={n:q.morph(v['p'],corrected[n][1],build,lv,'baseline') for n,v in parts.items()}
                    for n,v in parts.items():
                        ids=np.unique(np.concatenate([v['ch'][z.upper()+'_RELIEF'][0] for z in zones]))
                        keep=np.ones(len(a[n]),bool);keep[ids]=False
                        q.require(np.array_equal(a[n][keep],c[n][keep]),'outside arm relief drift')
                        q.require(np.array_equal(a[n][masks[n]==1],c[n][masks[n]==1]),'outside local mask drift')
                        if l==0:q.require(np.array_equal(a[n],c[n]),'zero drift')
                    gap=(c[skin]-a[skin])[pairs[:,0]]-(c[torso]-a[torso])[pairs[:,1]]
                    seam=float(np.max(np.linalg.norm(gap,axis=1)))
                    for pose in q.POSES:
                        x,y=d.posed(parts,a,pose),d.posed(parts,c,pose)
                        ca=d.collision_pairs(parts,x);cb=ca if l==0 else d.collision_pairs(parts,y)
                        top=[d.topology(x[n],y[n],parts[n]['f']) for n in q.PARTS]
                        rows.append(dict(build=build,bg=bg,scenario=tag,level=l,pose=pose,seamMaxAddedM=seam,
                            minAreaRatio=min(v[0] for v in top),orientationReversals=sum(v[1] for v in top),
                            collapseEvents=sum(v[2] for v in top),newGarmentPairs=sum(len(cb[n]-ca[n]) for n in ca)))
        print('ELBOW_MATRIX_BUILD',build,len(rows),flush=True)
    q.require(len(rows)==288,'matrix count')
    summary=dict(states=len(rows),seamPairs=len(pairs),maxAddedSeamM=max(r['seamMaxAddedM'] for r in rows),
                 minAreaRatio=min(r['minAreaRatio'] for r in rows),orientationReversals=sum(r['orientationReversals'] for r in rows),
                 collapseEvents=sum(r['collapseEvents'] for r in rows),newGarmentPairs=sum(r['newGarmentPairs'] for r in rows))
    passed=summary['maxAddedSeamM']<5e-6 and not any(summary[k] for k in ('orientationReversals','collapseEvents','newGarmentPairs'))
    report.update(status='GEOMETRY_PASS_ART_PENDING' if passed else 'GEOMETRY_REJECTED',summary=summary,rows=rows,elapsedSeconds=time.monotonic()-start)
    save()
    print('ELBOW_GEOMETRY_GATE',report['status'],json.dumps(summary),flush=True)
if __name__=='__main__':main()
