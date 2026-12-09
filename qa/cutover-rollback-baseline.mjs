// BF-704: immutable, local-only release bytes for cross-version cutover QA.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';

export const BASELINE_COMMIT='6dd8a5f347b47b27447e3a9a257e3e65528a57bb';
export const BASELINE_MANIFEST_SHA256='7f240fa6202857b492a5aa2e531c99c21c6504c1c3600b20b345c22d38a28b74';
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const canonical=p=>process.platform==='win32'?path.resolve(p).toLowerCase():path.resolve(p);
const segment=s=>/^[A-Za-z0-9][A-Za-z0-9_-]*(?:\.[A-Za-z0-9_-]+)*$/.test(s)&&!/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(s);
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.webmanifest':'application/manifest+json','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg','.glb':'model/gltf-binary','.hdr':'application/octet-stream','.woff2':'font/woff2','.txt':'text/plain; charset=utf-8','.md':'text/plain; charset=utf-8'};
function directory(p){
 const st=fs.lstatSync(p);assert.ok(st.isDirectory()&&!st.isSymbolicLink());
 assert.equal(canonical(fs.realpathSync.native(p)),canonical(p));
}
function readExact(p,max,expected){
 const st=fs.lstatSync(p);assert.ok(st.isFile()&&!st.isSymbolicLink()&&st.nlink===1);
 assert.equal(canonical(fs.realpathSync.native(p)),canonical(p));
 assert.ok(st.size>0&&st.size<=max&&(!expected||st.size===expected.bytes));
 const b=fs.readFileSync(p);assert.equal(b.length,st.size);
 if(expected)assert.equal(sha(b),expected.sha256);
 return b;
}
export function loadCutoverRollbackBaseline(root){
 assert.ok(typeof root==='string'&&path.isAbsolute(root),'Absolute measured baseline worktree required');
 directory(root);
 const raw=readExact(path.join(root,'.bodyforge-qa','bf704-rehearsal','release-manifest.json'),65536);
 assert.equal(sha(raw),BASELINE_MANIFEST_SHA256,'Baseline manifest differs from measured CI-matching artifact');
 const m=JSON.parse(raw);
 assert.equal(m.schemaVersion,1);assert.equal(m.count,102);assert.equal(m.bytes,36247293);
 assert.equal(m.files.length,m.count);
 assert.equal(sha(JSON.stringify(m.files)),'90f030b8d6c1a1fab77452a5fd6e02bce1d1df6d993e67f756635d7381985b62');
 assert.equal(m.files.reduce((n,f)=>n+f.bytes,0),m.bytes);
 const dist=path.join(root,'dist'),map=new Map(),seen=new Set(),expectedDirs=new Set();
 directory(dist);
 for(const f of m.files){
  const parts=f.path.split('/');
  assert.ok(parts.length<=2&&parts.every(segment));
  assert.ok(!seen.has(f.path.toLowerCase()));seen.add(f.path.toLowerCase());
  assert.ok(Number.isSafeInteger(f.bytes)&&f.bytes>0&&f.bytes<=64*1024*1024&&/^[a-f0-9]{64}$/.test(f.sha256));
  if(parts.length===2)expectedDirs.add(parts[0]);
  const type=types[path.extname(f.path)];assert.ok(type,'Unapproved baseline asset type');
  map.set('/'+f.path,{bytes:readExact(path.join(dist,...parts),64*1024*1024,f),type});
 }
 const found=[];
 function walk(dir,relative=''){
  directory(dir);
  for(const name of fs.readdirSync(dir).sort()){
   assert.ok(segment(name));
   const rel=relative?relative+'/'+name:name,p=path.join(dir,name);
   if(expectedDirs.has(rel)){walk(p,rel);continue}
   assert.ok(map.has('/'+rel),'Unexpected baseline distribution entry');found.push('/'+rel);
  }
 }
 walk(dist);
 assert.deepEqual(found.sort(),[...map.keys()].sort());
 const html=map.get('/index.html')?.bytes;
 assert.ok(html);const indexSha256=sha(html);
 assert.equal(indexSha256,'89c8f4d42eba041cefed76e62393390d06bd23a93ee81f30cfaabf99a7bfd2b5');
 const matches=[...html.toString('utf8').matchAll(/<script\b[^>]*\bsrc=["'](\/assets\/index-[\w-]{8}\.js)["']/g)];
 assert.equal(matches.length,1);const entry=matches[0][1],entryBytes=map.get(entry)?.bytes;
 assert.ok(entryBytes);const sha256=sha(entryBytes);
 assert.equal(sha256,'cf931b5c7f20a3b1f8dfe3d0318cc2e2b08720bb1f2490da95fd43e558a1c394');
 return Object.freeze({entry,sha256,indexSha256,count:m.count,bytes:m.bytes,manifestSha256:BASELINE_MANIFEST_SHA256,commit:BASELINE_COMMIT,
  readAsset(url){const f=map.get(url==='/'?'/index.html':url);return f?{bytes:Buffer.from(f.bytes),type:f.type}:null}});
}
