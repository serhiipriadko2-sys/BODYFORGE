import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {partition,readPin,sha} from './regional-head-lod.mjs';

test('copies protected source triangles exactly and locks their neighbors',()=>{
  const idx=Uint32Array.from([0,1,2,2,1,3,3,4,5]),guard=Uint8Array.from([1,0,0,0,0,0]);
  const before=idx.slice(),out=partition(idx,guard);
  assert.deepEqual([...out.fixed],[0,1,2]);assert.deepEqual([...out.free],[2,1,3,3,4,5]);
  assert.deepEqual([...out.lock],[1,1,1,0,0,0]);assert.deepEqual(idx,before);
});
test('handles all protected and all unprotected triangles without renumbering',()=>{
  const idx=Uint32Array.from([2,1,0]);
  const a=partition(idx,new Uint8Array(3).fill(1)),b=partition(idx,new Uint8Array(3));
  assert.deepEqual([...a.fixed],[2,1,0]);assert.equal(a.free.length,0);
  assert.deepEqual([...b.free],[2,1,0]);assert.equal(b.fixed.length,0);
});
test('rejects invalid index domain and partial triangles',()=>{
  assert.throws(()=>partition([0,1,3],new Uint8Array(3)));
  assert.throws(()=>partition([0,1],new Uint8Array(3)));
  assert.throws(()=>partition([0,1,-1],new Uint8Array(3)));
});
test('pin verification fails closed on tampering, traversal and size mismatch',()=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'bf-lod-pin-'));
  try{
    const b=Buffer.from('fixture'),file=path.join(root,'model.bin');fs.writeFileSync(file,b);
    assert.deepEqual(readPin(root,['model.bin',b.length,sha(b)]),b);
    assert.throws(()=>readPin(root,['model.bin',b.length+1,sha(b)]),/size/);
    assert.throws(()=>readPin(root,['../model.bin',b.length,sha(b)]),/outside/);
    fs.writeFileSync(file,Buffer.from('changed'));
    assert.throws(()=>readPin(root,['model.bin',b.length,sha(b)]),/digest/);
  }finally{fs.rmSync(root,{recursive:true,force:true});}
});
