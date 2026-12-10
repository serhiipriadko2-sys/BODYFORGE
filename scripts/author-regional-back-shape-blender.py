"""BF-310 posterior growth field relaxation: local art comparison only.

Retain the original mesh, all other zones, X/Y displacement, and matched skin
seams. Relax only posterior Z growth in existing trap/lat/midback records.
The mask and strength are artistic choices, not anatomical measurements.
"""
import bpy
import importlib
import json
import sys
import time
from pathlib import Path
import numpy as np
from mathutils.kdtree import KDTree
sys.dont_write_bytecode=True
sys.path.insert(0,str(Path(__file__).resolve().parent))
b=importlib.import_module('author-original-back-normals-blender')
r,m,d,q=b.r,b.m,b.d,b.q
ZONES=('traps','lats','midback')
KEYS=tuple(z.upper()+'_'+s for z in ZONES for s in ('VOLUME','RELIEF'))
ITERATIONS=8
STRENGTH=.82
CAP=.012

def smooth(x):
    t=np.clip(x,0,1)
    return t*t*(3-2*t)

def graph(v):
    g=v['groups'];n=int(g.max())+1
    f=g[v['f']]
    edges=np.unique(np.sort(np.concatenate([f[:,[0,1]],f[:,[1,2]],f[:,[2,0]]]),axis=1),axis=0)
    edges=edges[edges[:,0]!=edges[:,1]]
    i,j=np.concatenate([edges[:,0],edges[:,1]]),np.concatenate([edges[:,1],edges[:,0]])
    deg=np.bincount(i,minlength=n)
    return g,n,i,j,deg

def protected(parts):
    pairs=b.seam_pairs(parts);result={}
    for name,v in parts.items():
        p=v['p']
        # Rear only, quiet neck and lower torso, keep the full width and height.
        mask=smooth((-p[:,2]-.018)/.045)*smooth((p[:,1]-.92)/.10)*smooth((1.425-p[:,1])/.055)
        if name in q.PARTS[:2]:
            ids=np.unique(pairs[:,q.PARTS.index(name)])
            kd=KDTree(len(ids))
            for k,idx in enumerate(ids):kd.insert(p[idx],k)
            kd.balance()
            dist=np.array([kd.find(x)[2] for x in p])
            mask*=smooth(dist/.025);mask[ids]=0
        if name==q.PARTS[2]:mask[:]=0
        result[name]=mask
    return result

def make_candidate(raw,parts):
    h=8+int.from_bytes(raw[4:8],'little');header=json.loads(raw[8:h])
    dst=bytearray(raw);masks=protected(parts);stats={}
    for part in header['parts']:
        name=part['name'];v=parts[name];p=v['p']
        g,n,i,j,deg=graph(v);count=np.bincount(g,minlength=n)
        z0=q.morph(p,v['ch'],'solid',b.lv(b.BACK,0,0),'baseline')
        stats[name]={}
        for c in part['channels']:
            key=c['key']
            if key not in KEYS:continue
            rec=np.frombuffer(dst,dtype=m.DT,count=c['count'],offset=h+c['offset'])
            ids=rec['index']
            if not len(ids):continue
            orig=rec['values'][:,:3].copy()
            z=np.zeros(len(p),dtype=np.float64);z[ids]=orig[:,2]
            # Do not expand any channel's displacement support. All vertices
            # sharing a welded group receive the same additive correction.
            active=np.zeros(len(p),bool);active[ids]=orig[:,2]!=0
            allowed=np.ones(n);np.minimum.at(allowed,g,masks[name]*active)
            mean=np.bincount(g,weights=z,minlength=n)/count
            x=mean.copy()
            for _ in range(ITERATIONS):
                avg=np.bincount(i,weights=x[j],minlength=n)/np.maximum(deg,1)
                x=np.where(allowed>0,.45*x+.55*avg,mean)
            corr=np.clip(STRENGTH*allowed*(x-mean),-CAP,CAP)[g]
            q.require(not np.any(corr[~active]),'support expansion')
            rec['values'][:,2]=(orig[:,2].astype(np.float64)+corr[ids]).astype(np.float32)
            actual=rec['values'][:,:3]-orig
            q.require(np.array_equal(rec['values'][:,:2],orig[:,:2]),'width or height changed')
            q.require(np.max(abs(actual[:,2]))<=CAP+1e-7,'correction limit')
            # Preserve authored normals, correcting only the geometric change
            # induced by the relaxed displacement. Protect original seams.
            oldp=z0.copy();newp=z0.copy()
            oldp[ids]=(oldp[ids].astype(np.float64)+orig).astype(np.float32)
            newp[ids]=(newp[ids].astype(np.float64)+rec['values'][:,:3]).astype(np.float32)
            dn=m.geom(newp,v)-m.geom(oldp,v)
            rec['values'][:,3:]=(rec['values'][:,3:].astype(np.float64)+dn[ids]*masks[name][ids,None]).astype(np.float32)
            stats[name][key]=dict(changedZ=int(np.count_nonzero(actual[:,2])),
                maxCorrectionMm=float(np.max(abs(actual[:,2]))*1000),
                oldRearPeakMm=float(-np.min(orig[:,2])*1000),
                newRearPeakMm=float(-np.min(rec['values'][:,2])*1000),
                graphEnergyBefore=float(np.mean((mean[i]-mean[j])**2)),
                graphEnergyAfter=float(np.mean(((mean+np.bincount(g,weights=corr,minlength=n)/count)[i]-(mean+np.bincount(g,weights=corr,minlength=n)/count)[j])**2)))
    candidate=bytes(dst);restore=bytearray(candidate)
    for part in header['parts']:
        for c in part['channels']:
            if c['key'] not in KEYS:continue
            at=h+c['offset'];a=np.frombuffer(raw,dtype=m.DT,count=c['count'],offset=at)
            n=np.frombuffer(restore,dtype=m.DT,count=c['count'],offset=at)
            # Only Z and normal deltas in named records may differ.
            n['values'][:,2:]=a['values'][:,2:]
    q.require(bytes(restore)==raw,'unauthorized byte drift')
    return candidate,stats

def state(parts,fields,build,zones,l,bg):
    lv=b.lv(zones,l,bg)
    a={n:q.morph(v['p'],v['ch'],build,lv,'baseline') for n,v in parts.items()}
    c={n:q.morph(v['p'],fields[n][1],build,lv,'baseline') for n,v in parts.items()}
    for n,v in parts.items():
        q.require(np.array_equal(a[n][:,:2],c[n][:,:2]),'XY drift')
        if not set(zones)&set(ZONES) or l==0:
            q.require(np.array_equal(a[n],c[n]),'zero/untouched zone drift')
        q.require(np.isfinite(c[n]).all(),'nonfinite geometry')
    return lv,a,c

def render(out,parts,fields):
    s,mat,cloth=r.studio()
    s.render.resolution_x=1500;s.render.resolution_y=1000
    panels={}
    for tag,x in (('A original geometry',.44),('B relaxed geometry',-.44)):
        panels[tag]=r.mesh_panel(parts,tag,x,b.lv(b.BACK,12,3),mat,cloth)
        r.label(s,tag,x,1.81)
    back=r.camera(s,'Back',0,4,1.94,1.27)
    ob=r.camera(s,'Rear three quarter',-1.45,4,1.94,1.27)
    def prepare(zones,l,shirt=False,angle=False):
        lv,a,c=state(parts,fields,'solid',zones,l,3)
        zlv=b.lv(b.BACK,0,3)
        for tag,objs in panels.items():
            for n,v in parts.items():
                z=q.skin(q.morph(v['p'],v['ch'],'solid',zlv,'baseline'),v['mats']['neutral'])
                p=q.skin((c if tag.startswith('B') else a)[n],v['mats']['neutral'])
                # Identical normal method on both surfaces.
                n0=q.pose_normals(q.morph(v['n'],v['ch'],'solid',zlv,'baseline',True),v['mats']['neutral'])
                normal=m.unit(n0+m.geom(p,v)-m.geom(z,v))
                obj=objs[n];obj.data.vertices.foreach_set('co',d.coords(p).ravel());obj.data.update();m.set_normals(obj,normal)
                visible=not((n.endswith('Shirt') and not shirt) or (n.endswith('TorsoSkin') and shirt))
                obj.hide_render=not visible;obj.hide_set(not visible)
        s.camera=ob if angle else back;bpy.context.view_layer.update()
    for zones,l,shirt,angle,name in [(b.BACK,0,False,False,'all00'),(b.BACK,6,False,False,'all06'),
        (b.BACK,12,False,False,'all12'),(b.BACK,12,False,True,'all12-oblique'),(b.BACK,12,True,False,'all12-shirt')]+[
        ((z,),12,False,False,z+'12') for z in ZONES]:
        prepare(zones,l,shirt,angle);s.render.filepath=str(out/(name+'.png'));bpy.ops.render.render(write_still=True)
    prepare(b.BACK,12)
    s['scope']='BF310 A/B: original vs locally relaxed posterior growth at max, identical geometry-derived normals. Static fixed pose.'
    for screen in bpy.data.screens:
        for area in screen.areas:
            if area.type=='VIEW_3D':
                area.spaces.active.region_3d.view_perspective='CAMERA';area.spaces.active.shading.color_type='MATERIAL'
    bpy.ops.wm.save_as_mainfile(filepath=str(out/'back-shape-review.blend'))

def matrix(parts,fields):
    rows=[];pairs=b.seam_pairs(parts);skin,torso=q.PARTS[:2]
    for build in q.BUILDS:
        for bg in (0,12):
            for tag,zones in b.SCENARIOS:
                for l in range(13):
                    _,a,c=state(parts,fields,build,zones,l,bg)
                    da=(c[skin]-a[skin])[pairs[:,0]];db=(c[torso]-a[torso])[pairs[:,1]]
                    seam=float(np.max(abs(da-db)));q.require(seam==0,'seam drift')
                    for pose in q.POSES:
                        x,y=d.posed(parts,a,pose),d.posed(parts,c,pose)
                        ca=d.collision_pairs(parts,x);cb=ca if l==0 or not(set(zones)&set(ZONES)) else d.collision_pairs(parts,y)
                        top=[d.topology(x[n],y[n],parts[n]['f']) for n in q.PARTS]
                        rows.append(dict(build=build,bg=bg,scenario=tag,level=l,pose=pose,seamMaxAbsM=seam,
                            minAreaRatio=min(v[0] for v in top),orientationReversals=sum(v[1] for v in top),
                            collapseEvents=sum(v[2] for v in top),
                            garments={n:dict(baseline=len(ca[n]),candidate=len(cb[n]),newPairs=len(cb[n]-ca[n])) for n in ca}))
        print('BACK_SHAPE_MATRIX',build,len(rows),flush=True)
    q.require(len(rows)==1170,'matrix count')
    return rows,dict(states=len(rows),minAreaRatio=min(r['minAreaRatio'] for r in rows),
        orientationReversals=sum(r['orientationReversals'] for r in rows),collapseEvents=sum(r['collapseEvents'] for r in rows),
        seamMaxAbsM=max(r['seamMaxAbsM'] for r in rows),
        garments={n:dict(maxBaseline=max(r['garments'][n]['baseline'] for r in rows),maxCandidate=max(r['garments'][n]['candidate'] for r in rows),
                         newPairs=sum(r['garments'][n]['newPairs'] for r in rows)) for n in q.PARTS[2:]})

def main():
    start=time.monotonic()
    model,field,out=map(lambda x:Path(x).resolve(),sys.argv[sys.argv.index('--')+1:])
    q.require(not out.exists(),'output exists')
    raw=q.read_pinned(field,4678824,q.FIELD_SHA)
    parts,rest=d.load_parts(model,field);candidate,stats=make_candidate(raw,parts);fields=q.fields(candidate)
    out.mkdir(parents=True,exist_ok=False)
    (out/'back-shape-candidate.bin').write_bytes(candidate)
    report=dict(status='ART_PREVIEW_NOT_QUALIFIED',scope='Local posterior Z relaxation; only 3 named growth zones; original other channels retained',
        modelSha256=q.MODEL_SHA,fieldSha256=q.FIELD_SHA,scriptSha256=q.sha(Path(__file__).read_bytes()),
        dependencies={v.__name__:q.sha(Path(v.__file__).read_bytes()) for v in (b,r,m,d,q)},
        candidateSha256=q.sha(candidate),strength=STRENGTH,iterations=ITERATIONS,capM=CAP,stats=stats,
        restSkinningMaxAbsErrorM=rest,controls=q.verify_bvh_control())
    def save():(out/'receipt.json').write_text(json.dumps(report,indent=2,allow_nan=False),encoding='utf-8',newline='\n')
    save()
    render(out,parts,fields)
    print('BACK_SHAPE_ART_PREVIEW_READY',str(out),flush=True)
    rows,summary=matrix(parts,fields)
    passed=(summary['orientationReversals']==0 and summary['collapseEvents']==0 and all(x['newPairs']==0 for x in summary['garments'].values()))
    report.update(status='GEOMETRY_PASS_ART_PENDING' if passed else 'GEOMETRY_REJECTED',summary=summary,rows=rows,elapsedSeconds=time.monotonic()-start)
    save()
    print('BACK_SHAPE_GATE',report['status'],json.dumps(summary),flush=True)
if __name__=='__main__':main()
