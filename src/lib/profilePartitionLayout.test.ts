import {describe,expect,it} from 'vitest';
import {makePartitionState,decodePartition,partitionDelta,partitionRevision,samePartition} from './profilePartitionLayout';
import {createProfileDraft,MAX_TRANSACTION_CODE_UNITS,MAX_PARTITIONED_CODE_UNITS,normalizeRawSnapshot} from './profileTransactionSnapshot';
import {STORAGE_KEY,PROFILE_BACKUP_KEY} from './progression';

const generation='11111111-1111-4111-8111-111111111111';
const primary={key:STORAGE_KEY,raw:' {old exact} '};
const backup={key:PROFILE_BACKUP_KEY,raw:' {backup\ud800} '};
const state=()=>makePartitionState(generation,7,[backup,primary])!;
describe('partitioned profile layout',()=>{
  it('stores exact row originals and a small ordered head, not the contents',()=>{
    const s=state();
    expect(s.entries).toEqual([primary,backup]);
    expect(s.head).toEqual({schemaVersion:2,generation,sequence:7,keys:[primary.key,backup.key],
      codeUnits:primary.key.length+primary.raw.length+backup.key.length+backup.raw.length});
    expect(partitionRevision(s.head)).toBe(generation+':7');
    expect(decodePartition(s.head,s.entries)).toEqual({status:'ready',state:s});
    expect(samePartition(s,state())).toBe(true);
    expect(JSON.stringify(s.head)).not.toContain('backup\\ud800');
  });
  it('fails closed on absent/extra/duplicate/reordered rows, invalid head and wrong logical size',()=>{
    const s=state();
    expect(decodePartition(undefined,[])).toEqual({status:'uninitialized'});
    for(const [h,rows] of [[undefined,s.entries],[s.head,[]],[s.head,[backup,primary]],
      [s.head,[primary,primary]],[s.head,[...s.entries,{key:STORAGE_KEY+':quarantine:0',raw:'x'}]],
      [{...s.head,keys:[primary.key,'wrong']},s.entries],
      [{...s.head,codeUnits:0},s.entries],[{...s.head,sequence:-1},s.entries],
      [{...s.head,schemaVersion:9},s.entries],[{...s.head,extra:true},s.entries]]){
      expect(decodePartition(h,rows)).toEqual({status:'invalid'});
    }
  });
  it('writes only changed/new rows and deletes only removed keys',()=>{
    const before=state().entries;
    const after=normalizeRawSnapshot([{...primary,raw:'new'},{key:STORAGE_KEY+':quarantine:0',raw:'opaque'}],'partitioned')!;
    expect(partitionDelta(before,after)).toEqual({changed:after,removed:[backup.key]});
    expect(partitionDelta(before,before)).toEqual({changed:[],removed:[]});
    expect(partitionDelta(before,[primary,{...backup,raw:'new backup'}])).toEqual({changed:[{...backup,raw:'new backup'}],removed:[]});
  });
  it('raises the total bound only for partitioned layout while retaining each row limit',()=>{
    const raw='x'.repeat(9*1024*1024);
    const rows=[{...primary,raw},{...backup,raw}];
    expect(normalizeRawSnapshot(rows)).toBeNull();
    expect(normalizeRawSnapshot(rows,'partitioned')).toEqual(rows);
    expect(createProfileDraft(rows,'partitioned').snapshot()).toEqual(rows);
    expect(()=>createProfileDraft(rows)).toThrow();
    expect(makePartitionState(generation,0,rows)?.head.codeUnits).toBeGreaterThan(MAX_TRANSACTION_CODE_UNITS);
    const huge={...primary,raw:'x'.repeat(MAX_TRANSACTION_CODE_UNITS)};
    expect(normalizeRawSnapshot([huge],'partitioned')).toBeNull();
    const over=Array.from({length:8},(_,i)=>({key:STORAGE_KEY+':quarantine:'+i,raw}));
    expect(over.reduce((n,r)=>n+r.raw.length,0)).toBeGreaterThan(MAX_PARTITIONED_CODE_UNITS);
    expect(normalizeRawSnapshot(over,'partitioned')).toBeNull();
  });
});
