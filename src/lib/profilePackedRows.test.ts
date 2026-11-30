import {describe,expect,it,vi} from 'vitest';
import {gzipSync} from 'node:zlib';
import {STORAGE_KEY,PROFILE_BACKUP_KEY} from './progression';
import {normalizeRawSnapshot,TRANSACTION_EVIDENCE_PREFIX} from './profileTransactionSnapshot';
import {MAX_PACKED_ROW_UNITS,packProfileRows,unpackProfileRows} from './profilePackedRows';

const canonical=(entries:{key:string;raw:string}[])=>normalizeRawSnapshot(entries,'partitioned')!;
const gzip=(text:string)=>gzipSync(text).toString('base64');
const row=(raw:string)=>[{key:STORAGE_KEY,raw}];
describe('bounded exact packed-row codec',()=>{
  it('roundtrips opaque noncanonical, Unicode, control and unpaired surrogate strings',async()=>{
    const large=(' \t" \u0000 \r\n \u00e9 \u041f \ud83d\ude00 \ud800 A \udfff \\ ').repeat(250);
    const input=canonical([{key:STORAGE_KEY,raw:large},{key:PROFILE_BACKUP_KEY,raw:'g:1024:AAAA\ud800'}]);
    const packed=await packProfileRows(input);
    expect(packed[0].raw.startsWith('g:')).toBe(true);
    expect(packed[0].raw.length).toBeLessThan(input[0].raw.length/10);
    expect(packed[1].raw).toBe('r:'+input[1].raw);
    expect(await unpackProfileRows(packed)).toEqual(input);
    expect(Object.isFrozen(packed)).toBe(true);
  });
  it('does not reformat JSON, require JSON content or compress excessively large rows',async()=>{
    const large='x'.repeat(MAX_PACKED_ROW_UNITS+1);
    const input=canonical([{key:STORAGE_KEY,raw:large},{key:PROFILE_BACKUP_KEY,raw:' { unparseable } '}]);
    const packed=await packProfileRows(input);
    expect(packed[0].raw).toBe('r:'+large);
    expect(await unpackProfileRows(packed)).toEqual(input);
  });
  it('accepts independent canonical gzip and rejects damaged, noncanonical and wrong-length envelopes',async()=>{
    const original='abc'.repeat(1000),valid=gzip(JSON.stringify(original));
    expect(await unpackProfileRows(row('g:'+original.length+':'+valid))).toEqual(row(original));
    for(const invalid of ['plain', 'g:03000:'+valid,'g:3001:'+valid,'g:3000:'+valid+' ',
      'g:3000:'+valid.slice(0,-8),'g:3000:AAAA','g:3000:'+gzip(' '+JSON.stringify(original)),
      'g:3000:'+gzip(JSON.stringify({text:original})), 'g:1048577:'+valid]){
      await expect(unpackProfileRows(row(invalid))).rejects.toThrow();
    }
  });
  it('rejects deceptive decompression size and aggregate declarations before retaining expanded bytes',async()=>{
    await expect(unpackProfileRows(row('g:1024:'+gzip(JSON.stringify('x'.repeat(10000)))))).rejects.toThrow('expansion');
    const tooMany=canonical(Array.from({length:65},(_,i)=>({key:TRANSACTION_EVIDENCE_PREFIX+'fixture-'+String(i).padStart(3,'0'),raw:'g:1048576:AAAA'})));
    const spy=vi.spyOn(globalThis,'DecompressionStream');
    try{
      await expect(unpackProfileRows(tooMany)).rejects.toThrow('logical snapshot exceeds bound');
      expect(spy).not.toHaveBeenCalled();
    }finally{spy.mockRestore()}
  });
  it('rejects duplicate or noncanonical snapshots instead of silently normalizing them',async()=>{
    const input=row('raw');
    await expect(packProfileRows([...input,...input])).rejects.toThrow();
    await expect(unpackProfileRows([{key:'unrelated',raw:'r:abc'}])).rejects.toThrow();
    await expect(packProfileRows([{key:PROFILE_BACKUP_KEY,raw:'b'},...input])).rejects.toThrow();
  });
  it('supports cancellation before and during compression or decompression',async()=>{
    const input=row('x'.repeat(100000)),pre=new AbortController();pre.abort();
    await expect(packProfileRows(input,pre.signal)).rejects.toMatchObject({name:'AbortError'});
    const mid=new AbortController(),operation=packProfileRows(input,mid.signal);mid.abort();
    await expect(operation).rejects.toMatchObject({name:'AbortError'});
    const packed=await packProfileRows(input),after=new AbortController(),reading=unpackProfileRows(packed,after.signal);
    after.abort();
    await expect(reading).rejects.toMatchObject({name:'AbortError'});
  });
});
