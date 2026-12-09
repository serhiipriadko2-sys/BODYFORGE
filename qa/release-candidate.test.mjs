// BF-704: exact byte staging, no build, network, deployment or player state.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import * as core from './release-artifact-core.mjs';

const sha=b=>createHash('sha256').update(b).digest('hex');
const app={'favicon.svg':'<svg/>','manifest.webmanifest':'{}','index.html':'<html/>','assets/index-Abcd_123.js':'export {};'};
const entry=(n,v)=>({path:n,bytes:Buffer.byteLength(v),sha256:sha(v)});
const policy=()=>({schemaVersion:1,scope:'public-byte-baseline-not-license-approval',sourceInventorySha256:'a'.repeat(64),files:Object.entries(app).slice(0,2).map(([n,v])=>entry(n,v))});
const inventory=()=>({schemaVersion:1,status:'local-byte-match-not-release-approval',
  candidate:'b'.repeat(40),ciRevision:'c'.repeat(40),ciRun:123,ciJob:456,
  ciStatus:'tested-local',fieldDevice:'not-run',runtime:'v24.18.1',ciRuntime:'v24.18.1',
  lockfileSha256:'d'.repeat(64),files:Object.entries(app).map(([n,v])=>entry(n,v)),
  count:4,bytes:Object.values(app).reduce((n,v)=>n+Buffer.byteLength(v),0),deployment:'not-run',rollback:'not-run'});
function fixture(t){
  const root=fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()),'bf-candidate-stage-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true,maxRetries:4,retryDelay:100}));
  const source=path.join(root,'dist'),output=path.join(root,'release');
  for(const [name,value] of Object.entries(app)){
    const dest=path.join(source,name);
    fs.mkdirSync(path.dirname(dest),{recursive:true});fs.writeFileSync(dest,value);
  }
  return {root,source,output};
}
const bytes=r=>Buffer.from(JSON.stringify(r));
function stage(f,r=inventory(),pin=sha(bytes(r))){
  return core.stagePinnedRelease(f.source,f.output,policy(),bytes(r),pin);
}
const fails=(fn,code)=>assert.throws(fn,e=>e instanceof core.BoundaryError&&e.code===code);

test('stage copies the four verified files, adds only deterministic build-info, and keeps manifest outside site',t=>{
  const f=fixture(t),r=inventory(),p=stage(f,r);
  assert.equal(p.status,'LOCAL_STAGE_VERIFIED_NOT_RELEASE_APPROVAL');
  assert.equal(p.count,5);
  assert.deepEqual(fs.readdirSync(f.output).sort(),['release-manifest.json','site']);
  assert.deepEqual(fs.readdirSync(f.source).sort(),['assets','favicon.svg','index.html','manifest.webmanifest']);
  for(const [name,value] of Object.entries(app))assert.equal(fs.readFileSync(path.join(f.output,'site',name),'utf8'),value);
  const info=JSON.parse(fs.readFileSync(path.join(f.output,'site','build-info.json'),'utf8'));
  assert.equal(info.sourceRevision,r.candidate);
  assert.equal(info.ciRevision,r.ciRevision);
  assert.equal(info.receiptSha256,sha(bytes(r)));
  assert.equal(info.deployment,'not-run');
  assert.equal(info.fieldDevice,'not-run');
  const manifest=JSON.parse(fs.readFileSync(path.join(f.output,'release-manifest.json'),'utf8'));
  assert.equal(manifest.count,5);
  assert.equal(manifest.files.find(x=>x.path==='build-info.json').sha256,sha(fs.readFileSync(path.join(f.output,'site','build-info.json'))));
  assert.equal(manifest.files.reduce((sum,x)=>sum+x.bytes,0),manifest.bytes);
  const other={...f,output:path.join(f.root,'other')};stage(other,r);
  assert.deepEqual(fs.readFileSync(path.join(other.output,'release-manifest.json')),fs.readFileSync(path.join(f.output,'release-manifest.json')));
});
test('wrong receipt pin, source drift, unknown files and source maps refuse before creating output',t=>{
  const f=fixture(t),r=inventory();
  fails(()=>stage(f,r,'0'.repeat(64)),'RECEIPT_HASH_MISMATCH');
  fs.writeFileSync(path.join(f.source,'index.html'),'<body/>');
  fails(()=>stage(f,r),'HASH_MISMATCH');
  fs.writeFileSync(path.join(f.source,'index.html'),app['index.html']);
  const extra=path.join(f.source,'assets/extra-Abcd_123.js');fs.writeFileSync(extra,'unknown');
  fails(()=>stage(f,r),'UNEXPECTED_ENTRY');fs.unlinkSync(extra);
  fs.writeFileSync(path.join(f.source,'index.html.map'),'unknown');
  fails(()=>stage(f,r),'UNEXPECTED_ENTRY');
  assert.equal(fs.existsSync(f.output),false);
});
test('pinned manifests cannot approve extra public paths, traversal, or duplicate paths',t=>{
  const f=fixture(t);
  for(const [name,code] of [['assets/extra.png','UNAPPROVED_PUBLIC_ENTRY'],['../secret.txt','MANIFEST_PATH_FORBIDDEN'],['INDEX.HTML','MANIFEST_PATH_FORBIDDEN'],['index.html','MANIFEST_DUPLICATE_OR_CASE_COLLISION']]){
    const r=inventory(),e=entry(name,'x');r.files.push(e);r.count++;r.bytes+=e.bytes;
    fails(()=>stage(f,r),code);
  }
  const r=inventory();r.files[0]=entry('favicon.svg','<abc/>');
  fails(()=>stage(f,r),'PUBLIC_PIN_MISMATCH');
  assert.equal(fs.existsSync(f.output),false);
});
test('receipt cannot claim deployment, field evidence, unsupported source, or altered totals',t=>{
  const f=fixture(t);
  for(const patch of [{deployment:'deployed'},{rollback:'pass'},{fieldDevice:'pass'},{ciStatus:'success'},
    {runtime:'private-canary'},{candidate:'main'},{count:5},{bytes:1},{ciRun:0},{extra:'private-canary'}]){
    fails(()=>stage(f,{...inventory(),...patch}),'RECEIPT_INVALID');
  }
  assert.equal(fs.existsSync(f.output),false);
});
test('existing output, overlapping output, and symlink source refuse without overwrite',t=>{
  const f=fixture(t);
  fs.mkdirSync(f.output);fs.writeFileSync(path.join(f.output,'keep'),'KEEP');
  fails(()=>stage(f),'OUTPUT_ALREADY_EXISTS');
  assert.equal(fs.readFileSync(path.join(f.output,'keep'),'utf8'),'KEEP');
  fails(()=>stage({...f,output:path.join(f.source,'nested')}),'STAGE_PATH_OVERLAP');
  const outside=path.join(f.root,'alias');
  fs.symlinkSync(f.source,outside,process.platform==='win32'?'junction':'dir');
  fails(()=>stage({...f,source:outside,output:path.join(f.root,'another')}),'SYMLINK_OR_JUNCTION_FORBIDDEN');
});
test('hard linked source or dangling output is rejected',t=>{
  const f=fixture(t),outside=path.join(f.root,'outside');
  fs.writeFileSync(outside,app['index.html']);fs.unlinkSync(path.join(f.source,'index.html'));fs.linkSync(outside,path.join(f.source,'index.html'));
  fails(()=>stage(f),'UNEXPECTED_TYPE_OR_HARDLINK');
  fs.unlinkSync(path.join(f.source,'index.html'));fs.writeFileSync(path.join(f.source,'index.html'),app['index.html']);
  fs.symlinkSync(path.join(f.root,'missing'),f.output,process.platform==='win32'?'junction':'dir');
  fails(()=>stage(f),'OUTPUT_ALREADY_EXISTS');
});

function verifyStage(f,p){
  const raw=fs.readFileSync(path.join(f.output,'release-manifest.json'));
  return core.verifyStagedRelease(f.output,policy(),raw,p??sha(raw));
}
test('independent stage verification rejects wrong pin and post-copy file drift',t=>{
  const f=fixture(t),created=stage(f);
  assert.deepEqual(verifyStage(f,created.manifestSha256),created);
  fails(()=>verifyStage(f,'0'.repeat(64)),'STAGE_MANIFEST_HASH_MISMATCH');
  const js=path.join(f.output,'site/assets/index-Abcd_123.js');
  fs.writeFileSync(js,'export [];');
  fails(()=>verifyStage(f,created.manifestSha256),'HASH_MISMATCH');
  fs.writeFileSync(js,app['assets/index-Abcd_123.js']);
  fs.writeFileSync(path.join(f.output,'site','unknown.txt'),'unapproved');
  fails(()=>verifyStage(f,created.manifestSha256),'UNEXPECTED_ENTRY');
});
test('independent verification rejects extra staging entries and forged build-info linkage',t=>{
  const f=fixture(t),created=stage(f);
  fs.writeFileSync(path.join(f.output,'extra.txt'),'unknown');
  fails(()=>verifyStage(f,created.manifestSha256),'STAGE_ROOT_DRIFT');
  fs.unlinkSync(path.join(f.output,'extra.txt'));
  const infoPath=path.join(f.output,'site','build-info.json');
  const info=JSON.parse(fs.readFileSync(infoPath));info.sourceRevision='e'.repeat(40);
  const infoBytes=Buffer.from(JSON.stringify(info,null,2)+'\n');
  fs.writeFileSync(infoPath,infoBytes);
  const manifestPath=path.join(f.output,'release-manifest.json');
  const m=JSON.parse(fs.readFileSync(manifestPath));
  const e=entry('build-info.json',infoBytes);
  m.files=m.files.map(x=>x.path===e.path?e:x);
  m.buildInfoSha256=e.sha256;
  m.bytes=m.files.reduce((sum,x)=>sum+x.bytes,0);
  fs.writeFileSync(manifestPath,JSON.stringify(m,null,2)+'\n');
  fails(()=>verifyStage(f),'STAGE_BUILD_INFO_INVALID');
});
test('independent verification binds the manifest on disk to the supplied pinned bytes',t=>{
  const f=fixture(t),created=stage(f);
  const filename=path.join(f.output,'release-manifest.json');
  const original=fs.readFileSync(filename);
  fs.writeFileSync(filename,Buffer.from(original.toString().replace('b'.repeat(40),'e'.repeat(40))));
  fails(()=>core.verifyStagedRelease(f.output,policy(),original,created.manifestSha256),'HASH_MISMATCH');
});
