import {describe,expect,it,vi} from 'vitest';
import {selectRecoveredEntry,type RecoveredEntryProbe} from './profileRecoveredEntry';
import {CUTOVER_DATABASE,retirementFor,type CutoverMetadata} from './profileCutoverMetadata';
import {RECOVERY_ANCHOR_DATABASE} from './profileRecoveryAnchor';

const origin='http://127.0.0.1:5189';
const metadata:Extract<CutoverMetadata,{phase:'active'}>={schemaVersion:1,id:'11111111-1111-4111-8111-111111111111',origin,
  sourceSha256:'a'.repeat(64),coreSha256:'b'.repeat(64),phase:'active',stagedRevision:'22222222-2222-4222-8222-222222222222:0',
  recoveryReservationId:'33333333-3333-4333-8333-333333333333'};
const marker=JSON.stringify(retirementFor(metadata,metadata.stagedRevision));
const dbs=[{name:CUTOVER_DATABASE,version:2},{name:RECOVERY_ANCHOR_DATABASE,version:2},{name:'bodyforge:durable-results:v1',version:1}];
const probe=(extra:Partial<RecoveredEntryProbe>={}):RecoveredEntryProbe=>({origin,eligible:true,readMarker:()=>marker,listDatabases:async()=>dbs,...extra});
describe('recovered entry preflight (not gameplay admission)',()=>{
  it('selects only the marked lineage and the two existing version-two databases',async()=>{
    expect(await selectRecoveredEntry(probe())).toEqual({origin,retirement:marker});
    for(const list of [[],[dbs[0]],[dbs[1]],[{...dbs[0],version:1},dbs[1]],[dbs[0],{...dbs[1],version:1}],
      [...dbs,dbs[0]],[...dbs,{name:'bodyforge:experimental-profile:v1:foreign',version:1}],
      [{name:CUTOVER_DATABASE},dbs[1]]]){
      expect(await selectRecoveredEntry(probe({listDatabases:async()=>list}))).toBeNull();
    }
  });
  it('refuses untagged, wrong-origin, malformed, missing and ineligible bindings before inventory',async()=>{
    const old=JSON.stringify(retirementFor({...metadata,recoveryReservationId:undefined},metadata.stagedRevision));
    const listDatabases=vi.fn(async()=>dbs);
    for(const value of [null,old,'{}',marker+' '])expect(await selectRecoveredEntry(probe({readMarker:()=>value,listDatabases}))).toBeNull();
    expect(await selectRecoveredEntry(probe({origin:'http://127.0.0.1:5190',listDatabases}))).toBeNull();
    expect(await selectRecoveredEntry(probe({eligible:false,listDatabases}))).toBeNull();
    expect(listDatabases).not.toHaveBeenCalled();
  });
  it('refuses marker drift, cancelled observation and unavailable inventory',async()=>{
    expect(await selectRecoveredEntry(probe({readMarker:vi.fn().mockReturnValueOnce(marker).mockReturnValue(null)}))).toBeNull();
    expect(await selectRecoveredEntry(probe({listDatabases:async()=>{throw Error('offline')}}))).toBeNull();
    expect(await selectRecoveredEntry(probe({listDatabases:undefined}))).toBeNull();
    const a=new AbortController();
    expect(await selectRecoveredEntry(probe({listDatabases:async()=>{a.abort();return dbs}}),a.signal)).toBeNull();
  });
});
