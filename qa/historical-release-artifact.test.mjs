// BF-704: an immutable historical release is not ordinary source text.
// Verify the frozen site and its original manifest, not all historical audit evidence.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';

const archive=fileURLToPath(new URL('../docs/audits/BF_FIREBASE_RELEASE_20261110_733e18b/',import.meta.url));
const root=path.join(archive,'site');
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const originalManifest='e0b55c4fb3187627370faafece7b03b4c22c20daecef392fef5f06c454e10d60';
const originalLedger='7b122588617f45d7217de63d4a3461eb8c4c9a54f1755a3b07e2a604f37bdd96';
const canonical=p=>process.platform==='win32'?path.resolve(p).toLowerCase():path.resolve(p);
const sort=(a,b)=>a<b?-1:a>b?1:0;
const safeSegment=s=>/^[A-Za-z0-9][A-Za-z0-9_-]*(?:\.[A-Za-z0-9_-]+)*$/.test(s)&&
  !/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(s);
function statExact(filename,directory=false){
  const st=fs.lstatSync(filename);
  assert.ok(!st.isSymbolicLink(),'frozen release path is not a link');
  assert.ok(directory?st.isDirectory():st.isFile()&&st.nlink===1,'frozen release path has expected type');
  assert.equal(canonical(fs.realpathSync.native(filename)),canonical(filename));
  return st;
}
function pinnedBytes(filename,size,digest){
  assert.equal(statExact(filename).size,size,'frozen release byte count: '+path.basename(filename));
  const bytes=fs.readFileSync(filename);
  assert.equal(bytes.length,size);
  assert.equal(sha(bytes),digest,'frozen release SHA-256: '+path.basename(filename));
  return bytes;
}
test('BF-704 preserves the original historical manifest and ledger bytes',()=>{
  statExact(archive,true);
  pinnedBytes(path.join(archive,'release-manifest.json'),9278,originalManifest);
  // This only authenticates the archived ledger bytes, not the availability
  // or correctness of every historical non-site evidence file it lists.
  pinnedBytes(path.join(archive,'EVIDENCE_SHA256.txt'),3852,originalLedger);
});
test('BF-704 historical site is exactly the original 51-file distribution',()=>{
  statExact(archive,true);
  const manifest=JSON.parse(pinnedBytes(path.join(archive,'release-manifest.json'),9278,originalManifest));
  assert.deepEqual(manifest.counts,{bytes:30722265,files:51});
  assert.equal(manifest.items.length,51);
  const expected=new Map(),folded=new Set(),dirs=new Set();
  for(const item of manifest.items){
    const parts=item.path.split('/');
    assert.ok(parts.length<=2&&parts.every(safeSegment));
    assert.ok(!folded.has(item.path.toLowerCase()));
    assert.ok(Number.isSafeInteger(item.bytes)&&item.bytes>0&&item.bytes<=64*1024*1024&&/^[a-f0-9]{64}$/.test(item.sha256));
    folded.add(item.path.toLowerCase());expected.set(item.path,item);
    if(parts.length===2)dirs.add(parts[0]);
  }
  assert.equal(manifest.items.reduce((sum,item)=>sum+item.bytes,0),manifest.counts.bytes);
  const found=[];
  function walk(dir,relative=''){
    statExact(dir,true);
    for(const segment of fs.readdirSync(dir).sort(sort)){
      assert.ok(safeSegment(segment));
      const name=relative?relative+'/'+segment:segment,filename=path.join(dir,segment);
      if(dirs.has(name)){walk(filename,name);continue}
      const item=expected.get(name);
      assert.ok(item,'unexpected historical release entry');
      pinnedBytes(filename,item.bytes,item.sha256);found.push(name);
    }
  }
  walk(root);
  assert.deepEqual(found.sort(sort),[...expected.keys()].sort(sort));
});
