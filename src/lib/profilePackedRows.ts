import { MAX_PARTITIONED_CODE_UNITS, MAX_TRANSACTION_CODE_UNITS, normalizeRawSnapshot, sameRawSnapshot,
  type RawProfileEntry, type RawProfileSnapshot } from './profileTransactionSnapshot';

/** Exact logical strings, including lone UTF-16 surrogates and opaque recovery
 * bytes. Gzip only bounded rows and only when its base64 envelope is smaller
 * than the raw envelope. The v3 physical store is not a v2 logical snapshot. */
export const MIN_PACKED_ROW_UNITS=1024;
export const MAX_PACKED_ROW_UNITS=1024*1024;
const PARALLEL=4;
const RAW='r:', GZIP='g:';
function checkAbort(signal?:AbortSignal){if(signal?.aborted)throw new DOMException('Packing cancelled','AbortError')}

function base64(bytes:Uint8Array):string{
  const parts:string[]=[];
  for(let i=0;i<bytes.length;i+=8192)parts.push(String.fromCharCode(...bytes.subarray(i,i+8192)));
  return btoa(parts.join(''));
}
function fromBase64(encoded:string):Uint8Array<ArrayBuffer>{
  const binary=atob(encoded),bytes=new Uint8Array(binary.length);
  for(let i=0;i<binary.length;i++)bytes[i]=binary.charCodeAt(i);
  if(base64(bytes)!==encoded)throw Error('Noncanonical base64');
  return bytes;
}
/** Stop reading before retaining more than the declared maximum. Cancel the
 * stream on failure/abort; do not use an unbounded Response.arrayBuffer. */
async function boundedBytes(stream:ReadableStream<Uint8Array>,maximum:number,signal?:AbortSignal):Promise<Uint8Array<ArrayBuffer>|null>{
  const reader=stream.getReader(),chunks:Uint8Array[]=[];
  let length=0,ended=false;
  const cancel=()=>{void reader.cancel().catch(()=>{})};
  signal?.addEventListener('abort',cancel,{once:true});
  try{
    checkAbort(signal);
    for(;;){
      const item=await reader.read();
      checkAbort(signal);
      if(item.done){ended=true;break}
      length+=item.value.byteLength;
      if(length>maximum)return null;
      chunks.push(item.value);
    }
    const result=new Uint8Array(length);
    let offset=0;
    for(const chunk of chunks){result.set(chunk,offset);offset+=chunk.byteLength}
    return result;
  }finally{
    signal?.removeEventListener('abort',cancel);
    if(!ended)await reader.cancel().catch(()=>{});
    reader.releaseLock();
  }
}
interface Envelope {kind:'raw'|'gzip';units:number;payload:string}
function envelope(raw:string):Envelope{
  if(raw.startsWith(RAW))return {kind:'raw',units:raw.length-RAW.length,payload:raw.slice(RAW.length)};
  if(!raw.startsWith(GZIP))throw Error('Unknown packed row encoding');
  const end=raw.indexOf(':',GZIP.length);
  if(end<0||end>GZIP.length+7)throw Error('Invalid packed size');
  const size=raw.slice(GZIP.length,end),units=Number(size),payload=raw.slice(end+1);
  if(!Number.isSafeInteger(units)||String(units)!==size||units<MIN_PACKED_ROW_UNITS||
    units>MAX_PACKED_ROW_UNITS||!payload.length||raw.length>=units+RAW.length)
    throw Error('Invalid packed envelope');
  return {kind:'gzip',units,payload};
}
async function unpack(e:Envelope,signal?:AbortSignal):Promise<string>{
  checkAbort(signal);
  if(e.kind==='raw')return e.payload;
  const data=fromBase64(e.payload);
  // A JSON-quoted UTF-16 code unit needs at most six UTF-8 bytes (\uXXXX),
  // plus the two quotes. Unlike directly encoding raw, this preserves lone
  // surrogates and every other original string character.
  const bytes=await boundedBytes(new Blob([data.buffer]).stream().pipeThrough(new DecompressionStream('gzip')),
    e.units*6+2,signal);
  if(!bytes)throw Error('Packed row expansion exceeds bound');
  const text=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes);
  const raw:unknown=JSON.parse(text);
  if(typeof raw!=='string'||raw.length!==e.units||JSON.stringify(raw)!==text)throw Error('Invalid packed original');
  return raw;
}
async function pack(row:RawProfileEntry,signal?:AbortSignal):Promise<RawProfileEntry>{
  checkAbort(signal);
  const fallback=RAW+row.raw;
  if(row.raw.length<MIN_PACKED_ROW_UNITS||row.raw.length>MAX_PACKED_ROW_UNITS)
    return {key:row.key,raw:fallback};
  const text=JSON.stringify(row.raw);
  // No need to keep a compressed output that could not beat the raw row,
  // even before the base64 overhead.
  const bytes=await boundedBytes(new Blob([text]).stream().pipeThrough(new CompressionStream('gzip')),
    Math.floor(row.raw.length*3/4),signal);
  if(!bytes)return {key:row.key,raw:fallback};
  const raw=GZIP+row.raw.length+':'+base64(bytes);
  if(raw.length>=fallback.length)return {key:row.key,raw:fallback};
  if(await unpack(envelope(raw),signal)!==row.raw)throw Error('Packed row roundtrip mismatch');
  return {key:row.key,raw};
}
async function mapBounded<T,R>(values:readonly T[],fn:(value:T)=>Promise<R>,signal?:AbortSignal):Promise<R[]>{
  const results=new Array<R>(values.length);
  let next=0,failed=false,error:unknown;
  await Promise.all(Array.from({length:Math.min(PARALLEL,values.length)},async()=>{
    while(!failed){
      const index=next++;
      if(index>=values.length)return;
      try{checkAbort(signal);results[index]=await fn(values[index])}
      catch(e){if(!failed){failed=true;error=e}return}
    }
  }));
  if(failed)throw error;
  checkAbort(signal);
  return results;
}
function exact(input:RawProfileSnapshot):RawProfileSnapshot{
  const rows=normalizeRawSnapshot(input,'partitioned');
  if(!rows||!sameRawSnapshot(rows,input))throw Error('Invalid or noncanonical snapshot');
  return rows;
}
/** Encode only the requested rows (the complete seed or a changed-row delta).
 * Each gzip row is decoded and compared before any database write. */
export async function packProfileRows(input:RawProfileSnapshot,signal?:AbortSignal):Promise<RawProfileSnapshot>{
  const rows=exact(input);
  const packed=await mapBounded(rows,row=>pack(row,signal),signal);
  return exact(packed);
}
/** Validate all declared logical lengths and aggregate size BEFORE decompression.
 * This is a bounded lossless storage codec, not authentication or encryption. */
export async function unpackProfileRows(input:RawProfileSnapshot,signal?:AbortSignal):Promise<RawProfileSnapshot>{
  const rows=exact(input);
  let units=0;
  const described=rows.map(row=>{
    const e=envelope(row.raw),size=row.key.length+e.units;
    units+=size;
    if(size>MAX_TRANSACTION_CODE_UNITS||units>MAX_PARTITIONED_CODE_UNITS)
      throw Error('Packed logical snapshot exceeds bound');
    return {key:row.key,e};
  });
  const result=await mapBounded(described,async row=>({key:row.key,raw:await unpack(row.e,signal)}),signal);
  return exact(result);
}
