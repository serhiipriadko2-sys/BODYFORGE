// Compose independently qualified local V28 fields with strict byte allowlists.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
const [original,chest,back,out]=process.argv.slice(2);
assert(out&&!fs.existsSync(out),'new output required');
const sha=x=>createHash('sha256').update(x).digest('hex');
const a=fs.readFileSync(original),c=fs.readFileSync(chest),b=fs.readFileSync(back);
assert.equal(sha(a),'dc021c9671a4e89cbdd8f2444a9a3a718b8686adc5a1cb0414affec77d38ca27');
assert.equal(sha(c),'db1fb7ea5d121b55e908c6510c5909f16ea23da3086250e987e78d007ffa4950');
assert.equal(sha(b),'32d8a96cf8ccbb896e63dd3fb5ebd8f2f94fa7adc56bd25f484e1040fab40d7f');
assert.equal(a.length,4678824);assert.equal(c.length,a.length);assert.equal(b.length,a.length);
assert.equal(a.subarray(0,4).toString(),'BFZ4');
const h=8+a.readUInt32LE(4),head=JSON.parse(a.subarray(8,h));
const cr=Buffer.from(c),br=Buffer.from(b),result=Buffer.from(a);
let chestRecords=0,backRecords=0;
for(const part of head.parts)for(const ch of part.channels){
 const isChest=['CHEST_VOLUME','CHEST_RELIEF'].includes(ch.key);
 const isBack=/^(TRAPS|LATS|MIDBACK)_(VOLUME|RELIEF)$/.test(ch.key);
 assert(!(isChest&&isBack));
 if(!isChest&&!isBack)continue;
 const source=isChest?c:b,restored=isChest?cr:br;
 for(let i=0;i<ch.count;i++){
   const off=h+ch.offset+28*i+(isChest?16:12),end=h+ch.offset+28*(i+1);
   assert(off>=h&&end<=a.length);
   if(!source.subarray(off,end).equals(a.subarray(off,end))){
     if(isChest)chestRecords++;else backRecords++;
   }
   source.copy(result,off,off,end);a.copy(restored,off,off,end);
 }
}
assert(cr.equals(a)&&br.equals(a),'unauthorized source byte drift');
assert.equal(chestRecords,9459);assert.equal(backRecords,6540);
fs.writeFileSync(out,result,{flag:'wx'});
assert(fs.readFileSync(out).equals(result));
console.log('COMPOSE_PASS',JSON.stringify({bytes:result.length,sha256:sha(result),chestRecords,backRecords,scope:'local only, not owner-approved'}));
