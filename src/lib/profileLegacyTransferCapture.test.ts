import {describe,expect,it,vi,beforeEach} from 'vitest';
import {prepareCurrentLegacyTransfer} from './profileLegacyTransferCapture';
import {freshGame} from './game';
import {STORAGE_KEY,type Profile} from './progression';
import {inspectLegacyTransfer} from './profileLegacyTransfer';

const mocks=vi.hoisted(()=>({profile:vi.fn(),journal:vi.fn(),read:vi.fn()}));
vi.mock('./profileLock',()=>({withProfileWriteLock:mocks.profile}));
vi.mock('./durableJournalGate',()=>({withDurableJournalGate:mocks.journal}));
vi.mock('./durableJournal',()=>({readExistingDurableJournal:mocks.read}));
const profile:Profile={profileId:'synthetic-fighter',creditedWorkoutIds:[],xp:0,coins:100,workouts:[],game:{...freshGame(),created:true}};
beforeEach(()=>{
  vi.resetAllMocks();
  mocks.profile.mockImplementation(async(fn:()=>Promise<unknown>)=>({status:'completed',value:await fn()}));
  mocks.journal.mockImplementation(async(_mode:string,fn:()=>Promise<unknown>)=>({status:'completed',value:await fn()}));
  mocks.read.mockResolvedValue({status:'ready',entries:[]});
});
function fakeStorage(){
  const map=new Map([[STORAGE_KEY,JSON.stringify(profile)],['unrelated','private synthetic']]);
  const storage={get length(){return map.size},key:(i:number)=>[...map.keys()][i]??null,
    getItem:vi.fn((key:string)=>map.get(key)??null),setItem:vi.fn(),removeItem:vi.fn(),clear:vi.fn()};
  return {map,storage};
}
describe('explicit source capture',()=>{
  it('uses profile then exclusive journal lock, two reads and no storage writes',async()=>{
    const f=fakeStorage();vi.stubGlobal('localStorage',f.storage);
    try{
      const out=await prepareCurrentLegacyTransfer();
      expect(out.status).toBe('ready');
      if(out.status==='ready')expect((await inspectLegacyTransfer(out.json)).status).toBe('planned');
      expect(mocks.profile).toHaveBeenCalledTimes(1);
      expect(mocks.journal).toHaveBeenCalledWith('exclusive',expect.any(Function),expect.any(Object));
      expect(mocks.profile.mock.invocationCallOrder[0]).toBeLessThan(mocks.journal.mock.invocationCallOrder[0]);
      expect(mocks.journal.mock.invocationCallOrder[0]).toBeLessThan(mocks.read.mock.invocationCallOrder[0]);
      expect(mocks.read).toHaveBeenCalledTimes(2);
      expect(f.storage.getItem).not.toHaveBeenCalledWith('unrelated');
      expect(f.storage.setItem).not.toHaveBeenCalled();
      expect(f.storage.removeItem).not.toHaveBeenCalled();
      expect(f.storage.clear).not.toHaveBeenCalled();
    }finally{vi.unstubAllGlobals()}
  });
  it('blocks changed source, unavailable durable store and cancelled capture',async()=>{
    const f=fakeStorage();vi.stubGlobal('localStorage',f.storage);
    try{
      mocks.read.mockImplementationOnce(async()=>({status:'ready',entries:[]})).mockImplementationOnce(async()=>{
        f.map.set(STORAGE_KEY,JSON.stringify({...profile,coins:101}));return {status:'ready',entries:[]};
      });
      expect(await prepareCurrentLegacyTransfer()).toEqual({status:'blocked',reason:'source-changed'});
      mocks.read.mockResolvedValueOnce({status:'unavailable',entries:[]});
      expect(await prepareCurrentLegacyTransfer()).toEqual({status:'blocked',reason:'unavailable'});
      const abort=new AbortController();abort.abort();
      expect(await prepareCurrentLegacyTransfer(abort.signal)).toEqual({status:'blocked',reason:'cancelled'});
      expect(mocks.profile).toHaveBeenCalledTimes(2);
      expect(f.storage.setItem).not.toHaveBeenCalled();
    }finally{vi.unstubAllGlobals()}
  });
});
