import { describe, expect, it, vi } from 'vitest';
import { freshGame } from './game';
import { addCompletedWorkout, loadProfileState, recoverProfile, saveProfile, STORAGE_KEY, PROFILE_BACKUP_KEY, PROFILE_REPLACEMENT_MARKER_KEY, type Profile } from './progression';
import { PROFILE_EPOCH_KEY } from './profileEpoch';
import { createProfileDraft, MAX_TRANSACTION_CODE_UNITS, normalizeRawSnapshot, sameRawSnapshot } from './profileTransactionSnapshot';
import { commitWorkoutResult, prepareWorkoutSession, readResultJournal, resultJournalEntry, type CompletedWorkoutResult } from './workoutJournal';

const player: Profile = {profileId:'synthetic-fighter',xp:0,coins:100,workouts:[],game:{...freshGame(),created:true}};
const primary = JSON.stringify(player);
const completion: CompletedWorkoutResult = {schemaVersion:1,profileId:'synthetic-fighter',sessionId:'synthetic-session',
  mode:'training',floor:null,durationMs:65000,finishedAt:'2026-11-25T10:00:00Z',repetitions:20};

describe('scoped transactional profile draft', () => {
  it('keeps exact original strings, including noncanonical JSON, corrupt strings and UTF-16', () => {
    const entries = [{key:PROFILE_BACKUP_KEY,raw:' {bad\ud800 '},{key:STORAGE_KEY,raw:primary}];
    const draft = createProfileDraft(entries);
    expect(draft.getItem(PROFILE_BACKUP_KEY)).toBe(entries[0].raw);
    expect(draft.snapshot()).toEqual([entries[1],entries[0]]);
    expect(sameRawSnapshot(draft.snapshot(),normalizeRawSnapshot(entries)!)).toBe(true);
    draft.setItem(STORAGE_KEY,'next');
    expect(entries[1].raw).toBe(primary);
  });
  it('rejects duplicate, unknown, malformed or oversized entries rather than truncating', () => {
    const entry = {key:STORAGE_KEY,raw:primary};
    for (const invalid of [[entry,entry],[{key:'unrelated',raw:'x'}],[{...entry,raw:4}],
      [null],Array(1),[{...entry,extra:'x'}],[{...entry,raw:'x'.repeat(MAX_TRANSACTION_CODE_UNITS)}]])
      expect(normalizeRawSnapshot(invalid)).toBeNull();
    expect(normalizeRawSnapshot([])).toEqual([]);
  });
  it('restricts reads and writes to the declared profile/journal namespace', () => {
    const draft = createProfileDraft([]);
    expect(()=>draft.getItem('unrelated')).toThrow();
    expect(()=>draft.setItem('unrelated','x')).toThrow();
    expect(()=>draft.removeItem('unrelated')).toThrow();
    expect(draft.snapshot()).toEqual([]);
  });
  it('runs real save, journal, dedup and recovery code without a global storage read', () => {
    const getItem = vi.fn(()=>{throw Error('legacy store forbidden')});
    vi.stubGlobal('localStorage',{getItem});
    try {
      const draft = createProfileDraft([{key:STORAGE_KEY,raw:primary}]);
      const next = {...player,coins:110};
      expect(saveProfile(next,{expectedRaw:primary},draft).status).toBe('saved');
      expect(loadProfileState(draft).profile.coins).toBe(110);
      expect(prepareWorkoutSession(draft.getItem(STORAGE_KEY),'training','squat',draft).status).toBe('ready');
      expect(commitWorkoutResult(completion,draft).status).toBe('saved');
      const paid = draft.getItem(STORAGE_KEY);
      expect(loadProfileState(draft).profile).toMatchObject({xp:120,coins:145});
      expect(commitWorkoutResult(completion,draft).status).toBe('saved');
      expect(draft.getItem(STORAGE_KEY)).toBe(paid);
      expect(readResultJournal(draft).entries).toEqual([]);
      const backup = draft.getItem(PROFILE_BACKUP_KEY)!;
      draft.setItem(STORAGE_KEY,'{broken');
      expect(recoverProfile('backup',draft).status).toBe('ready');
      expect(draft.getItem(STORAGE_KEY)).toBe(backup);
      expect(draft.getItem(STORAGE_KEY+':quarantine:0')).toBe('{broken');
      expect(getItem).not.toHaveBeenCalled();
    } finally {vi.unstubAllGlobals();}
  });
  it('retains exact noncanonical short-history wallet through no-op, change, settlement and backup recovery', () => {
    const original=JSON.stringify({...player,coins:100},null,2);
    const draft=createProfileDraft([{key:STORAGE_KEY,raw:original},{key:PROFILE_BACKUP_KEY,raw:JSON.stringify({...player,coins:90})}]);
    const oldBackup=draft.getItem(PROFILE_BACKUP_KEY);
    expect(saveProfile(loadProfileState(draft).profile,{expectedRaw:original},draft)).toEqual({status:'saved',revision:original});
    expect(draft.getItem(STORAGE_KEY)).toBe(original);
    expect(draft.getItem(PROFILE_BACKUP_KEY)).toBe(oldBackup);
    expect(saveProfile({...loadProfileState(draft).profile,coins:110},{expectedRaw:original},draft).status).toBe('saved');
    expect(draft.getItem(PROFILE_BACKUP_KEY)).toBe(original);
    const previous=draft.getItem(STORAGE_KEY)!;
    expect(commitWorkoutResult(completion,draft).status).toBe('saved');
    expect(draft.getItem(PROFILE_BACKUP_KEY)).toBe(previous);
    const damaged=createProfileDraft([{key:STORAGE_KEY,raw:'{bad'},{key:PROFILE_BACKUP_KEY,raw:original}]);
    expect(recoverProfile('backup',damaged).status).toBe('ready');
    expect(damaged.getItem(STORAGE_KEY)).toBe(original);
    expect(damaged.getItem(PROFILE_BACKUP_KEY)).toBe(original);
  });
  it('keeps uncapped exact history through the shared production retention path', () => {
    let profile = player;
    const rows = [];
    for(let i=0;i<65;i++) {
      profile = addCompletedWorkout(profile,65000,new Date(completion.finishedAt),{sessionId:'old-'+i});
      rows.unshift(profile.workouts[0]);
    }
    const raw = JSON.stringify({...profile,workouts:rows});
    const draft = createProfileDraft([{key:STORAGE_KEY,raw}]);
    const state = loadProfileState(draft);
    expect(state.profile.workouts).toHaveLength(60);
    expect(saveProfile({...state.profile,coins:state.profile.coins+10},{expectedRaw:raw},draft).status).toBe('saved');
    expect(JSON.parse(draft.getItem(STORAGE_KEY)!).workouts).toEqual(rows);
    expect(draft.getItem(PROFILE_BACKUP_KEY)).toBe(raw);
    expect(resultJournalEntry(completion)?.raw).toBeTruthy();
  });
  it('blocks corrupt epoch and unfinished replacement rather than bypassing them in a draft', () => {
    for(const entry of [{key:PROFILE_EPOCH_KEY,raw:'bad'},{key:PROFILE_REPLACEMENT_MARKER_KEY,raw:'pending'}]) {
      const draft = createProfileDraft([{key:STORAGE_KEY,raw:primary},entry]);
      expect(loadProfileState(draft).status).toBe('unavailable');
      expect(saveProfile(player,{expectedRaw:primary},draft).status).toBe('unavailable');
      expect(draft.getItem(STORAGE_KEY)).toBe(primary);
    }
  });
});
