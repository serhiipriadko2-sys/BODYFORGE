import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
const dir='.bodyforge-qa/reference-canon/reference-fit-run02/';
assert(fs.existsSync(dir+'receipt.json'),'Reference proportion-fit receipt is missing');
const r=JSON.parse(fs.readFileSync(dir+'receipt.json','utf8'));
assert.equal(r.visualAccepted,false);
assert.equal(r.sourceBlendSha256,'92a6809cee2ee3364209d372c1314d54ba6c54507e4553d676a7d363c250bdc7');
assert.equal(r.readbackVerified,true);
assert.equal(r.zoneCount,15);
assert.equal(r.shapeCount,31);
assert.equal(r.unchangedOtherZones,11);
assert.equal(r.zeroRestExact,true);
assert.equal(r.renders.length,6);
assert(r.landmarks.after.zero.meanAbsErrorPx<r.landmarks.before.zero.meanAbsErrorPx);
assert(r.landmarks.after.max.meanAbsErrorPx<r.landmarks.before.max.meanAbsErrorPx);
for(const f of r.files){const b=fs.readFileSync(dir+f.file);assert.equal(b.length,f.bytes);assert.equal(createHash('sha256').update(b).digest('hex'),f.sha256);}
console.log('REFERENCE_FIT_CONTRACT_PASS',JSON.stringify({zones:r.zoneCount,files:r.files.length,visualAccepted:r.visualAccepted}));