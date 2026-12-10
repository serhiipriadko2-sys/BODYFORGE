"""BF-310: rounded abdominal relief over preserved volume; local art prototype only.
Replace only the rectus relief channel, not the base mesh, other muscle channels, or save data.
The continuous spatial field is evaluated consistently on skin and clothing.
"""
import importlib,json,sys,time,struct
from pathlib import Path
import numpy as np
sys.dont_write_bytecode=True
CORE=('abs','obliques')
KEYS=('ABS_RELIEF',)
SOURCE='b3c3d65e7ee84f333d68aff66817672a1356389093df4c8cd72da33adcf4d162'
PEAKS={'abs':(.011,.0085)}
def smooth(x):
    t=np.clip(x,0,1);return t*t*(3-2*t)
def belly(t,lo,hi,power=1.5):
    u=np.clip((t-lo)/(hi-lo),0,1)
    return np.sin(np.pi*u)**power*(t>lo)*(t<hi)
def frame(p,a,e):
    axis=(e-a)/np.linalg.norm(e-a)
    t=(p-a)@axis/np.linalg.norm(e-a)
    r=p-a-t[:,None]*(e-a)
    length=np.linalg.norm(r,axis=1)
    direction=r/np.maximum(length[:,None],1e-10)
    front=np.array([0.,0.,1.]);front-=axis*np.dot(front,axis);front/=np.linalg.norm(front)
    return t,length,direction,direction@front
def field(p,limbs,zone,relief):
    # Three broad paired rounded muscle bellies over the preserved volume.
    # All lengths are artistic rest-space model units, not tissue measurements.
    assert zone=='abs' and relief
    x,y,z=p.T;ax=np.abs(x)
    front=smooth((z-.070)/.040)
    envelope=smooth((y-.934)/.035)*(1-smooth((y-1.145)/.038))
    lobes=[]
    for cy,hy,cx,hx in ((.994,.037,.048,.045),(1.060,.037,.048,.046),(1.126,.035,.047,.045)):
        radius=((np.abs(ax-cx)/hx)**4+(np.abs(y-cy)/hy)**4)**.25
        lobes.append(1-smooth((radius-.28)/.72))
    # Smooth bounded union, rather than a sum that creates peaks at overlaps.
    segmented=1-np.prod(1-np.stack(lobes),axis=0)
    out=np.zeros_like(p,dtype=np.float64)
    # Recess only the two internal tendinous boundaries. A shallow, broad
    # valley improves separation without raising the positive relief peak.
    cross=smooth((ax-.012)/.018)*(1-smooth((ax-.073)/.024))
    grooves=np.maximum(belly(y,1.012,1.042,2.),belly(y,1.078,1.108,2.))
    out[:,2]=(PEAKS['abs'][1]*segmented-.0025*grooves*cross)*envelope*front
    return out.astype(np.float32)

def pack(raw,parts,fields,limbs,d,q):
    h=8+int.from_bytes(raw[4:8],'little');head=json.loads(raw[8:h])
    dt=np.dtype([('index','<u4'),('values','<f4',(6,))])
    patches={n:{} for n in parts};skin,torso=q.PARTS[:2]
    base={n:q.morph(v['p'],v['ch'],'solid',[0]*15,'baseline') for n,v in parts.items()}
    base={n:p+dense(parts[n]['p'],fields[n][1],'ABS_VOLUME') for n,p in base.items()}
    for key in KEYS:
        zone,typ=key.lower().split('_')
        pos={n:field(v['p'].astype(np.float64),limbs,zone,typ=='relief') if n!=q.PARTS[2] else np.zeros_like(v['p']) for n,v in parts.items()}
        # Weld both skin surfaces for consistent geometry-derived normal deltas.
        p0=np.concatenate([base[skin],base[torso]])
        p1=p0+np.concatenate([pos[skin],pos[torso]])
        f=np.concatenate([parts[skin]['f'],parts[torso]['f']+len(base[skin])])
        p_rest=np.concatenate([parts[skin]['p'],parts[torso]['p']])
        _,groups=np.unique(np.rint(p_rest.astype(np.float64)*1e6).astype(np.int64),axis=0,return_inverse=True)
        dn=d.geometric_normals(p1,f,groups)-d.geometric_normals(p0,f,groups)
        norms={skin:dn[:len(base[skin])],torso:dn[len(base[skin]):]}
        for n in q.PARTS[2:]:
            v=parts[n];norms[n]=d.geometric_normals(base[n]+pos[n],v['f'],v['groups'])-d.geometric_normals(base[n],v['f'],v['groups'])
        for n in parts:
            val=np.column_stack([pos[n],norms[n]]).astype(np.float32)
            val[np.abs(val)<1e-8]=0
            ids=np.flatnonzero(np.any(val!=0,axis=1))
            records=np.empty(len(ids),dtype=dt);records['index']=ids;records['values']=val[ids]
            patches[n][key]=records.tobytes()
    chunks=[];offset=0
    for part in head['parts']:
        for c in part['channels']:
            key=c['key']
            payload=patches[part['name']][key] if key in KEYS and part['name']!=q.PARTS[2] else raw[h+c['offset']:h+c['offset']+28*c['count']]
            c['count']=len(payload)//28;c['offset']=offset;offset+=len(payload);chunks.append(payload)
    hdr=json.dumps(head,separators=(',',':'),ensure_ascii=True).encode()
    hdr+=b' '*((-len(hdr))%4)
    result=b'BFZ4'+struct.pack('<I',len(hdr))+hdr+b''.join(chunks)
    new=q.fields(result)
    for n,(p,ch) in fields.items():
        pp,cc=new[n]
        q.require(p['positionSha256']==pp['positionSha256'] and p['vertices']==pp['vertices'],'base mesh drift')
        for k in q.KEYS:
            if k not in KEYS or n==q.PARTS[2]:q.require(all(np.array_equal(a,b) for a,b in zip(ch[k],cc[k])),'unrelated channel drift')
    return result,new
def dense(p,ch,key):
    a=np.zeros_like(p);ids,v=ch[key];a[ids]=v[:,:3];return a
def profile(parts,old,new,limbs,d,q):
    rows=[]
    for z in CORE:
        for tag,fields in [('original',old),('distributed',new)]:
            p=np.concatenate([parts[n]['p'] for n in q.PARTS[:2]])
            v=np.concatenate([dense(parts[n]['p'],fields[n][1],z.upper()+'_VOLUME') for n in q.PARTS[:2]])
            relief=np.concatenate([dense(parts[n]['p'],fields[n][1],z.upper()+'_RELIEF') for n in q.PARTS[:2]])
            mag=np.linalg.norm(v,axis=1)*1000
            rm=np.linalg.norm(relief,axis=1)*1000
            sel=(p[:,2]>.07)&(abs(p[:,0])<.105) if z=='abs' else (p[:,2]>.018)&(abs(p[:,0])>.062)&(abs(p[:,0])<.198)
            sel&=(p[:,1]>.93)&(p[:,1]<1.19)
            bins=[]
            for lo in np.arange(.94,1.181,.04):
                k=sel&(p[:,1]>=lo)&(p[:,1]<lo+.04)
                bins.append(dict(y=round(float(lo+.02),3),count=int(k.sum()),p90Mm=float(np.quantile(mag[k],.9)) if k.any() else None))
            rows.append(dict(zone=z,variant=tag,bins=bins,peakVolumeMm=float(mag[sel].max()),peakReliefMm=float(rm[sel].max())))
    return rows

def main():
    start=time.monotonic()
    audit,model,original,combined,out=map(lambda x:Path(x).resolve(),sys.argv[sys.argv.index('--')+1:])
    if out.exists():raise ValueError('output exists')
    sys.path.insert(0,str(audit))
    d=importlib.import_module('author-regional-deltoid-shape-blender');q=d.q
    b=importlib.import_module('author-original-back-normals-blender')
    raw=q.read_pinned(combined,5195072,SOURCE);old=q.fields(raw)
    parts,rest=d.load_parts(model,original)
    for n,v in parts.items():v['ch']=old[n][1]
    doc,_=q.load_glb(q.read_pinned(model,14719772,q.MODEL_SHA));world=q.scene_matrices(doc)
    joints={n['name']:np.array(world[i].translation,dtype=np.float64) for i,n in enumerate(doc['nodes']) if 'name' in n}
    limbs=[tuple(joints[k+'_'+s] for k in ('upperarm','forearm','hand')) for s in ('L','R')]
    candidate,new=pack(raw,parts,old,limbs,d,q)
    q.require(candidate!=raw,'empty candidate')
    out.mkdir(parents=True,exist_ok=False)
    (out/'abs-relief-candidate.bin').write_bytes(candidate)
    report=dict(status='ART_PREVIEW_NOT_QUALIFIED',sourceSha256=SOURCE,modelSha256=q.MODEL_SHA,
        scriptSha256=q.sha(Path(__file__).read_bytes()),candidateSha256=q.sha(candidate),candidateBytes=len(candidate),
        dependencies={v.__name__:q.sha(Path(v.__file__).read_bytes()) for v in (d,q,b)},
        scope='Rounded rectus segments with shallow transverse valleys; only ABS_RELIEF reauthored; all volume fields and other channels exact',
        peaksM=PEAKS,profiles=profile(parts,old,new,limbs,d,q),restSkinningMaxAbsErrorM=rest,controls=q.verify_bvh_control())
    def save():(out/'receipt.json').write_text(json.dumps(report,indent=2,allow_nan=False),encoding='utf-8',newline='\n')
    save();print('VOLUME_READY',len(candidate),report['candidateSha256'],json.dumps(report['profiles']),flush=True)
    skin,torso=q.PARTS[:2];pairs=b.seam_pairs(parts);rows=[]
    for build in q.BUILDS:
        for bg in (0,12):
            for tag,oblique in [('abs-obliques-0',0),('abs-obliques-12',12)]:
                for l in range(13):
                    lv=[l if z=='abs' else oblique if z=='obliques' else bg for z in q.ZONES]
                    a={n:q.morph(v['p'],old[n][1],build,lv,'baseline') for n,v in parts.items()}
                    c={n:q.morph(v['p'],new[n][1],build,lv,'baseline') for n,v in parts.items()}
                    q.require(np.array_equal(a[q.PARTS[2]],c[q.PARTS[2]]),'shorts drift')
                    if l==0:q.require(all(np.array_equal(a[n],c[n]) for n in a),'zero drift')
                    gap=(c[skin]-a[skin])[pairs[:,0]]-(c[torso]-a[torso])[pairs[:,1]]
                    seam=float(np.max(np.linalg.norm(gap,axis=1)))
                    for pose in q.POSES:
                        x,y=d.posed(parts,a,pose),d.posed(parts,c,pose)
                        ca=d.collision_pairs(parts,x);cb=ca if l==0 else d.collision_pairs(parts,y)
                        top=[d.topology(x[n],y[n],parts[n]['f']) for n in q.PARTS]
                        rows.append(dict(build=build,bg=bg,scenario=tag,level=l,pose=pose,seamMaxAddedM=seam,
                            minAreaRatio=min(v[0] for v in top),orientationReversals=sum(v[1] for v in top),
                            collapseEvents=sum(v[2] for v in top),
                            newGarmentPairs=sum(len(cb[n]-ca[n]) for n in ca),
                            baselinePairs=sum(map(len,ca.values())),candidatePairs=sum(map(len,cb.values()))))
        print('VOLUME_MATRIX',build,len(rows),flush=True)
    q.require(len(rows)==468,'matrix count')
    summary=dict(states=len(rows),seamPairs=len(pairs),maxAddedSeamM=max(r['seamMaxAddedM'] for r in rows),
                 minAreaRatio=min(r['minAreaRatio'] for r in rows),
                 orientationReversals=sum(r['orientationReversals'] for r in rows),
                 collapseEvents=sum(r['collapseEvents'] for r in rows),
                 newGarmentPairs=sum(r['newGarmentPairs'] for r in rows),
                 baselinePairs=sum(r['baselinePairs'] for r in rows),candidatePairs=sum(r['candidatePairs'] for r in rows))
    passed=summary['maxAddedSeamM']<5e-6 and not any(summary[k] for k in ('orientationReversals','collapseEvents','newGarmentPairs'))
    report.update(status='GEOMETRY_PASS_ART_PENDING' if passed else 'GEOMETRY_REJECTED',summary=summary,rows=rows,elapsedSeconds=time.monotonic()-start)
    save();print('VOLUME_GATE',report['status'],json.dumps(summary),flush=True)
if __name__=='__main__':main()
