import { afterEach, describe, expect, it, vi } from 'vitest';
import { buyOrEquipOutfit, claimDailyQuest, claimLogin, freshGame, upgradeMuscle } from './game';
import { addCompletedWorkout, loadProfileState, saveProfile, STORAGE_KEY, PROFILE_BACKUP_KEY, type Profile } from './progression';
const a = new Date(2026,10,25,12), b = new Date(2026,10,26,12), c = new Date(2026,10,27,12);
function fixture(): Profile {
  let profile: Profile = {profileId:'synthetic-fighter',creditedWorkoutIds:[],xp:0,coins:100,workouts:[],game:{...freshGame(),created:true}};
  profile = claimDailyQuest(claimLogin(addCompletedWorkout(profile,65000,a,{sessionId:'tower-a',mode:'tower'}),a),a);
  profile = claimDailyQuest(claimLogin(addCompletedWorkout(profile,65000,b,{sessionId:'training-b'}),b),b);
  return buyOrEquipOutfit(profile,'ember');
}
function storage(profile: Profile) {
  const raw=JSON.stringify(profile), backup=JSON.stringify({...profile,coins:profile.coins-1});
  const map=new Map([[STORAGE_KEY,raw],[PROFILE_BACKUP_KEY,backup]]);
  const setItem=vi.fn((key:string,value:string)=>map.set(key,value));
  vi.stubGlobal('window',{});
  vi.stubGlobal('localStorage',{getItem:(key:string)=>map.get(key)??null,setItem});
  return {map,raw,backup,setItem};
}
afterEach(()=>vi.unstubAllGlobals());

describe('BF-103 ordinary write preserves paid progression evidence',()=>{
  it.each(['login','quest','tower','outfit','identity-remove','identity-replace'] as const)('rejects loss of %s before touching backup or primary',kind=>{
    const original=fixture(),{map,raw,backup,setItem}=storage(original);
    const current=loadProfileState().profile;
    const game={...current.game};
    let proposed: Profile={...current,game};
    if(kind==='login')delete game.claimedLoginDays;
    if(kind==='quest')game.claimedQuestDays=game.claimedQuestDays!.slice(1);
    if(kind==='tower')game.highestClearedFloor=0;
    if(kind==='outfit'){game.ownedOutfits=['base'];game.outfit='base'}
    if(kind==='identity-remove'){proposed={...proposed};delete proposed.profileId}
    if(kind==='identity-replace')proposed.profileId='foreign-fighter';
    expect(saveProfile(proposed,{expectedRaw:raw}).status).toBe('recovery-required');
    expect(setItem).not.toHaveBeenCalled();
    expect(map.get(STORAGE_KEY)).toBe(raw);
    expect(map.get(PROFILE_BACKUP_KEY)).toBe(backup);
  });
  it('preserves a legacy date even when a proposed update uses only a new last-claim field',()=>{
    const p=fixture();
    delete p.game.claimedLoginDays;
    const {raw,map,setItem}=storage(p);
    expect(saveProfile({...p,game:{...p.game,lastLoginDay:'2026-11-27'}},{expectedRaw:raw}).status).toBe('recovery-required');
    expect(map.get(STORAGE_KEY)).toBe(raw);
    expect(setItem).not.toHaveBeenCalled();
  });
  it('accepts a genuine later daily claim, new tower clear, upgrade and owned outfit switch',()=>{
    const p=fixture(),{raw,map}=storage(p);
    let next=claimLogin(loadProfileState().profile,c);
    next=claimDailyQuest(addCompletedWorkout(next,65000,c,{sessionId:'tower-c',mode:'tower'}),c);
    next=upgradeMuscle(buyOrEquipOutfit(next,'base'),'arms');
    expect(saveProfile(next,{expectedRaw:raw}).status).toBe('saved');
    const saved=JSON.parse(map.get(STORAGE_KEY)!);
    expect(saved.game.highestClearedFloor).toBe(2);
    expect(saved.game.claimedLoginDays).toHaveLength(3);
    expect(saved.game.claimedQuestDays).toHaveLength(3);
    expect(saved.game.ownedOutfits).toContain('ember');
    expect(saved.game.outfit).toBe('base');
    expect(saved.game.muscles.arms).toBe(1);
    expect(claimLogin(saved,a)).toBe(saved);
    expect(claimDailyQuest(saved,b)).toBe(saved);
  });
  it('does not forbid first stable identity assignment to a legacy profile',()=>{
    const p=fixture();delete p.profileId;
    const {raw,map}=storage(p);
    expect(saveProfile({...loadProfileState().profile,profileId:'new-identity'},{expectedRaw:raw}).status).toBe('saved');
    expect(JSON.parse(map.get(STORAGE_KEY)!).profileId).toBe('new-identity');
  });
});
