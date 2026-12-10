"""BF-310 posterior normal-only candidate, local Blender diagnostic.
Retains all original positions and non-back channels. No production writes.
"""
import bpy
import importlib
import json
import sys
import time
from pathlib import Path
import numpy as np
sys.dont_write_bytecode=True
sys.path.insert(0,str(Path(__file__).resolve().parent))
r=importlib.import_module('review-original-back-blender')
m,d,q=r.m,r.d,r.q
BACK=r.BACK
KEYS=tuple(z.upper()+'_'+s for z in BACK for s in ('VOLUME','RELIEF'))
SCENARIOS=[(z,(z,)) for z in BACK]+[('combined',BACK)]

def lv(zones,l,bg):
    return [l if z in zones else 0 if z in BACK else bg for z in q.ZONES]

def patch(raw,parts,blend):
    h=8+int.from_bytes(raw[4:8],'little');head=json.loads(raw[8:h])
    out=bytearray(raw)
    for part in head['parts']:
        v=parts[part['name']]
        p0=q.morph(v['p'],v['ch'],'solid',lv(BACK,0,0),'baseline')
        g0=m.geom(p0,v)
        for c in part['channels']:
            if c['key'] not in KEYS:continue
            rec=np.frombuffer(out,dtype=m.DT,count=c['count'],offset=h+c['offset'])
            ids=rec['index']
            if not len(ids):continue
            p=p0.copy()
            p[ids]=(p[ids].astype(np.float64)+rec['values'][:,:3]).astype(np.float32)
            target=(m.geom(p,v)-g0)[ids]
            rec['values'][:,3:]=((1-blend)*rec['values'][:,3:]+blend*target).astype(np.float32)
    result=bytes(out);restored=bytearray(result);counts={}
    for part in head['parts']:
        for c in part['channels']:
            if c['key'] not in KEYS:continue
            off=h+c['offset'];a=np.frombuffer(raw,dtype=m.DT,count=c['count'],offset=off)
            b=np.frombuffer(result,dtype=m.DT,count=c['count'],offset=off)
            counts[c['key']]=counts.get(c['key'],0)+int(np.count_nonzero(np.any(a['values'][:,3:]!=b['values'][:,3:],axis=1)))
            np.frombuffer(restored,dtype=m.DT,count=c['count'],offset=off)['values'][:,3:]=a['values'][:,3:]
    q.require(bytes(restored)==raw and sum(counts.values())>0,'non-normal bytes drift')
    return result,counts

def seam_pairs(parts):
    a,b=(parts[n]['p'] for n in q.PARTS[:2])
    peer={}
    for j,key in enumerate(np.rint(b.astype(np.float64)*1e6).astype(np.int64)):
        peer.setdefault(tuple(key),[]).append(j)
    pairs=[(i,j) for i,key in enumerate(np.rint(a.astype(np.float64)*1e6).astype(np.int64)) for j in peer.get(tuple(key),[])]
    q.require(len(pairs)>0,'no seam pairs')
    return np.array(pairs,dtype=np.int64)

def evaluate(parts,variants,builds):
    rows=[];seamrows=[];pairs=seam_pairs(parts)
    for build in builds:
        for bg in (0,12):
            zlv=lv(BACK,0,bg)
            zeros={}
            for name,v in parts.items():
                z=q.morph(v['p'],v['ch'],build,zlv,'baseline')
                zeros[name]=(m.geom(z,v),q.morph(v['n'],v['ch'],build,zlv,'baseline',True))
            for tag,zones in SCENARIOS:
                channels=[z.upper()+'_'+s for z in zones for s in ('VOLUME','RELIEF')]
                for l in range(13):
                    levels=lv(zones,l,bg)
                    ns={k:{} for k in variants}
                    for name,v in parts.items():
                        ids=np.unique(np.concatenate([v['ch'][k][0] for k in channels]))
                        p=q.morph(v['p'],v['ch'],build,levels,'baseline')
                        g0,n0=zeros[name];target=m.unit(n0+m.geom(p,v)-g0)
                        row=dict(build=build,bg=bg,scenario=tag,level=l,part=name,count=len(ids),metrics={})
                        for k,fields in variants.items():
                            ch=fields[name][1]
                            q.require(np.array_equal(p,q.morph(v['p'],ch,build,levels,'baseline')),'position drift')
                            n=q.morph(v['n'],ch,build,levels,'baseline',True);ns[k][name]=n
                            if l==0:q.require(np.array_equal(n,n0),'zero back normal drift')
                            if len(ids):
                                e=m.angle(n[ids],target[ids])
                                row['metrics'][k]=dict(meanDeg=float(e.mean()),p95Deg=float(np.quantile(e,.95)),maxDeg=float(e.max()))
                        if len(ids):rows.append(row)
                    a,b=q.PARTS[:2]
                    seamrows.append(dict(build=build,bg=bg,scenario=tag,level=l,
                        metrics={k:float(m.angle(v[a][pairs[:,0]],v[b][pairs[:,1]]).max()) for k,v in ns.items()}))
        print('BACK_NORMAL_MATRIX',build,len(rows),len(seamrows),flush=True)
    return rows,seamrows

def aggregate(rows):
    out={}
    for scenario,_ in SCENARIOS:
        out[scenario]={}
        for name in q.PARTS:
            g=[r for r in rows if r['scenario']==scenario and r['part']==name and r['level']>0]
            if not g:continue
            out[scenario][name]={k:dict(meanDeg=float(np.mean([r['metrics'][k]['meanDeg'] for r in g])),
                worstP95Deg=max(r['metrics'][k]['p95Deg'] for r in g),worstMaxDeg=max(r['metrics'][k]['maxDeg'] for r in g)) for k in g[0]['metrics']}
    return out

def render(out,parts,fields):
    s,mat,cloth=r.studio()
    s.render.resolution_x=1500;s.render.resolution_y=1000
    panels={}
    for tag,x in (('A original normals',.44),('B revised normals',-.44)):
        panels[tag]=r.mesh_panel(parts,tag,x,lv(BACK,12,3),mat,cloth)
        r.label(s,tag,x,1.81)
    back=r.camera(s,'Back',0,4,1.94,1.27)
    ob=r.camera(s,'Rear three quarter',-1.45,4,1.94,1.27)
    def prepare(zones,l,shirt=False,angle=False):
        levels=lv(zones,l,3)
        for tag,objs in panels.items():
            for name,v in parts.items():
                p=q.skin(q.morph(v['p'],v['ch'],'solid',levels,'baseline'),v['mats']['neutral'])
                ch=fields[name][1] if tag.startswith('B') else v['ch']
                n=q.pose_normals(q.morph(v['n'],ch,'solid',levels,'baseline',True),v['mats']['neutral'])
                o=objs[name];o.data.vertices.foreach_set('co',d.coords(p).ravel());o.data.update();m.set_normals(o,n)
                visible=not((name.endswith('Shirt') and not shirt) or (name.endswith('TorsoSkin') and shirt))
                o.hide_render=not visible;o.hide_set(not visible)
        s.camera=ob if angle else back;bpy.context.view_layer.update()
    for zones,l,shirt,angle,name in [(BACK,0,False,False,'all00'),(BACK,6,False,False,'all06'),
        (BACK,12,False,False,'all12'),(BACK,12,False,True,'all12-oblique'),(BACK,12,True,False,'all12-shirt')]+[
        ((z,),12,False,False,z+'12') for z in BACK]:
        prepare(zones,l,shirt,angle);s.render.filepath=str(out/(name+'.png'));bpy.ops.render.render(write_still=True)
    prepare(BACK,12)
    s['scope']='Same original geometry on both panels, four back normal channels only; fixed neutral pose.'
    for screen in bpy.data.screens:
        for area in screen.areas:
            if area.type=='VIEW_3D':
                area.spaces.active.region_3d.view_perspective='CAMERA';area.spaces.active.shading.color_type='MATERIAL'
    bpy.ops.wm.save_as_mainfile(filepath=str(out/'back-normal-review.blend'))

def main():
    start=time.monotonic()
    model,field,out=map(lambda x:Path(x).resolve(),sys.argv[sys.argv.index('--')+1:])
    q.require(not out.exists(),'output exists')
    raw=q.read_pinned(field,4678824,q.FIELD_SHA)
    parts,rest=d.load_parts(model,field)
    old=q.fields(raw);half,c50=patch(raw,parts,.5);full,c100=patch(raw,parts,1.)
    variants={'original':old,'half':q.fields(half),'full':q.fields(full)}
    tr,ts=evaluate(parts,variants,['solid']);train=aggregate(tr)
    torso=q.PARTS[1]
    selected=min(('half','full'),key=lambda k:np.mean([train[z][torso][k]['meanDeg'] for z,_ in SCENARIOS]))
    print('BACK_TRAIN_SELECTED',selected,flush=True)
    te,ss=evaluate(parts,{'original':old,selected:variants[selected]},['lean','full']);test=aggregate(te)
    # Every isolated and combined torso and garment case family must improve
    # its mean and not worsen worst per-state p95. Report seam change explicitly.
    checks=[]
    for z,group in test.items():
        for name,v in group.items():
            a,b=v['original'],v[selected]
            checks.append(dict(scenario=z,part=name,passMean=b['meanDeg']<=a['meanDeg']+1e-8,
                passP95=b['worstP95Deg']<=a['worstP95Deg']+1e-8))
    passed=all(x['passMean'] and x['passP95'] for x in checks)
    seamDelta=max(x['metrics'][selected]-x['metrics']['original'] for x in ss)
    candidate=half if selected=='half' else full
    out.mkdir(parents=True,exist_ok=False)
    report=dict(status='REFERENCE_PASS_ART_PENDING' if passed else 'REFERENCE_REJECTED',scope='Normal-only posterior candidate; original position bytes unchanged; geometric reference proxy, not anatomical proof',
        modelSha256=q.MODEL_SHA,fieldSha256=q.FIELD_SHA,scriptSha256=q.sha(Path(__file__).read_bytes()),
        dependencies={v.__name__:q.sha(Path(v.__file__).read_bytes()) for v in (r,m,d,q)},
        selected=selected,changedRecords=c50 if selected=='half' else c100,candidateSha256=q.sha(candidate),
        restSkinningMaxAbsErrorM=rest,training=train,holdout=test,checks=checks,
        seamPairCount=len(seam_pairs(parts)),worstHeldoutSeamMaxAngleIncreaseDeg=seamDelta,
        states=len(ts)+len(ss),rows=tr+te,seamRows=ts+ss)
    def save():(out/'receipt.json').write_text(json.dumps(report,indent=2,allow_nan=False),encoding='utf-8',newline='\n')
    save()
    print('BACK_HOLDOUT',json.dumps({k:test[k][torso] for k,_ in SCENARIOS}),flush=True)
    print('BACK_GATE',report['status'],'states',report['states'],'seam max angle increase',seamDelta,'failed',json.dumps([x for x in checks if not(x['passMean'] and x['passP95'])]),flush=True)
    (out/'back-normal-candidate.bin').write_bytes(candidate)
    render(out,parts,variants[selected])
    report['elapsedSeconds']=time.monotonic()-start;save()
    print('BACK_REVIEW_DONE',str(out),flush=True)
if __name__=='__main__':main()
