import { validProfileEpoch } from './profileEpoch';
import { normalizeRawSnapshot, sameRawSnapshot, type RawProfileEntry, type RawProfileSnapshot } from './profileTransactionSnapshot';

/** Row-per-key storage. The small head names the exact record set and logical
 * size, but does not contain copies of all result baselines. This detects
 * missing/extra rows, not arbitrary malicious rewriting of browser storage. */
export interface PartitionHead {
  readonly schemaVersion:2;
  readonly generation:string;
  readonly sequence:number;
  readonly keys:readonly string[];
  readonly codeUnits:number;
}
export interface PartitionState {readonly head:PartitionHead;readonly entries:RawProfileSnapshot}
export const partitionRevision=(head:PartitionHead)=>head.generation+':'+head.sequence;
export function makePartitionState(generation:string,sequence:number,input:unknown):PartitionState|null{
  const entries=normalizeRawSnapshot(input,'partitioned');
  if(!entries||!validProfileEpoch(generation)||!Number.isSafeInteger(sequence)||sequence<0)return null;
  const keys=Object.freeze(entries.map(row=>row.key));
  const codeUnits=entries.reduce((sum,row)=>sum+row.key.length+row.raw.length,0);
  return Object.freeze({head:Object.freeze({schemaVersion:2 as const,generation,sequence,keys,codeUnits}),entries});
}
export type DecodedPartition={status:'ready';state:PartitionState}|{status:'uninitialized'|'invalid'};
export function decodePartition(head:unknown,rows:unknown):DecodedPartition{
  if(!Array.isArray(rows))return {status:'invalid'};
  if(head===undefined)return {status:rows.length?'invalid':'uninitialized'};
  if(!head||typeof head!=='object')return {status:'invalid'};
  const h=head as Partial<PartitionHead>;
  if(Object.keys(h).length!==5||h.schemaVersion!==2||typeof h.generation!=='string'||
    typeof h.sequence!=='number'||typeof h.codeUnits!=='number'||!Array.isArray(h.keys))return {status:'invalid'};
  const state=makePartitionState(h.generation,h.sequence,rows);
  if(!state||!sameRawSnapshot(state.entries,rows)||state.head.codeUnits!==h.codeUnits||
    h.keys.length!==state.head.keys.length||state.head.keys.some((key,i)=>h.keys![i]!==key))return {status:'invalid'};
  return {status:'ready',state};
}
export function samePartition(left:PartitionState,right:PartitionState):boolean{
  return partitionRevision(left.head)===partitionRevision(right.head)&&sameRawSnapshot(left.entries,right.entries);
}
export interface PartitionDelta {
  readonly changed:readonly RawProfileEntry[];
  readonly removed:readonly string[];
}
export function partitionDelta(before:RawProfileSnapshot,after:RawProfileSnapshot):PartitionDelta{
  const old=new Map(before.map(row=>[row.key,row.raw]));
  const next=new Set(after.map(row=>row.key));
  return {changed:after.filter(row=>old.get(row.key)!==row.raw),removed:before.filter(row=>!next.has(row.key)).map(row=>row.key)};
}
