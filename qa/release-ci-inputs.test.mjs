import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {encodeBaselineManifest,requireManifestPin,validateFixture,prepareFixture,verifyFixture} from './release-ci-inputs.mjs';
const sha=b=>createHash('sha256').update(b).digest('hex');
function setup(t){
 const root=fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()),'bf-ci-baseline-'));
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const files={'favicon.svg':'<svg/>','manifest.webmanifest':'{}','index.html':'<html/>','assets/index-Abcd_123.js':'export {};'};
 const rows=Object.entries(files).sort(([a],[b])=>a<b?-1:a>b?1:0).map(([p,v])=>({path:p,bytes:Buffer.byteLength(v),sha256:sha(v)}));
 for(const [p,v] of Object.entries(files)){const f=path.join(root,p);fs.mkdirSync(path.dirname(f),{recursive:true});fs.writeFileSync(f,v);}
 const policy={schemaVersion:1,scope:'public-byte-baseline-not-license-approval',sourceInventorySha256:'a'.repeat(64),files:rows.filter(f=>f.path==='favicon.svg'||f.path==='manifest.webmanifest')};
 return {root,policy,distribution:{files:rows,count:4,bytes:rows.reduce((n,f)=>n+f.bytes,0),publicCount:2,generatedCount:2}};
}
test('baseline encoding is deterministic and binds every exact byte',t=>{
 const f=setup(t),raw=encodeBaselineManifest(f.distribution,f.policy,f.root);
 const m=JSON.parse(raw);
 assert.equal(m.scope,'local-baseline-rehearsal-not-deployment');
 assert.equal(m.sha256,sha(JSON.stringify(m.files)));
 assert.equal(m.count,4);
 assert.deepEqual(requireManifestPin(raw,sha(raw)),raw);
 assert.deepEqual(encodeBaselineManifest({...f.distribution,files:[...f.distribution.files].reverse()},f.policy,f.root),raw);
 assert.throws(()=>requireManifestPin(raw,'0'.repeat(64)),/CI_BASELINE_MANIFEST_DRIFT/);
});
test('baseline rejects false totals, extra keys, extra files and byte drift',t=>{
 const f=setup(t),check=d=>encodeBaselineManifest(d,f.policy,f.root);
 for(const p of [{count:5},{bytes:1},{generatedCount:1},{publicCount:1},{extra:true}])assert.throws(()=>check({...f.distribution,...p}));
 fs.writeFileSync(path.join(f.root,'index.html'),'<body/>');
 assert.throws(()=>check(f.distribution));
 fs.writeFileSync(path.join(f.root,'index.html'),'<html/>');
 fs.writeFileSync(path.join(f.root,'unknown.txt'),'unapproved');
 assert.throws(()=>check(f.distribution));
});
test('unverified training input cannot become a fixture pack',async t=>{
 const f=setup(t);
 assert.throws(()=>validateFixture(Buffer.alloc(195637)),/CI_TRAINING_FIXTURE_DRIFT/);
 const source=path.join(f.root,'source'),target=path.join(f.root,'output');
 fs.mkdirSync(source);
 await assert.rejects(prepareFixture(source,target));
 assert.equal(fs.existsSync(target),false);
 await assert.rejects(prepareFixture(source,source),/CI_FIXTURE_OUTPUT_EXISTS/);
 await assert.rejects(prepareFixture(source,path.join(source,'child')),/CI_FIXTURE_OUTPUT_OVERLAP/);
 await assert.rejects(verifyFixture(f.root),/CI_FIXTURE_UNEXPECTED_ENTRY/);
});
