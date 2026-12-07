import { EMPTY_PROFILE, type Profile, type ProfileWriteResult } from './progression';
import { prepareBoundWorkout, stageBoundWorkout, abandonBoundWorkout, parkBoundWorkout, type BoundWorkoutPreparation } from './profileTransactionSession';
import { projectTransactionalView, type TransactionalProfileView } from './profileTransactionView';
import { recoverTransactionalProfile, saveTransactionalProfile, settleTransactionalWorkouts, quarantineTransactionalWorkouts } from './profileTransactionOperations';
import { resultJournalEntry, sameWorkoutResult, type CompletedWorkoutResult, type JournalEntry, type JournalOutcome, type WorkoutSession } from './workoutJournal';
import type { ProfileTransactionPort, TransactionResult } from './profileTransactionStore';
import { profileGameplayPort } from './profileRecoveryAnchorStore';
import type { ExerciseId } from './trainingCatalog';
import type { WorkoutMode } from './game';
import type { CompletionPhase } from './completionPersistence';
import type { StorageStatus, StorageWriteIssue } from '../hooks/useProfileStorage';

export interface TransactionalUiState {
  revision:string|null;
  profile:Profile;
  status:StorageStatus;
  backupAvailable:boolean;
  writeIssue:StorageWriteIssue|null;
  isSaving:boolean;
  pendingResult:CompletedWorkoutResult|null;
  completionPhase:CompletionPhase;
  journalEntries:JournalEntry[];
  openPreparations:BoundWorkoutPreparation[];
  parkedPreparationCount:number;
  quarantined:TransactionalProfileView['quarantined'];
}
type OperationResult={status:string;revision?:string};
const initialState=():TransactionalUiState=>({revision:null,profile:EMPTY_PROFILE,status:'checking',backupAvailable:false,
  writeIssue:null,isSaving:true,pendingResult:null,completionPhase:'idle',journalEntries:[],openPreparations:[],parkedPreparationCount:0,quarantined:{status:'ready',entries:[]}});
/** UI-independent asynchronous adapter. Ordinary updates never rebase stale
 * proposals. The only retryable append is an immutable prepared completion. */
export class TransactionalProfileController {
  private state=initialState();
  private view:TransactionalProfileView|null=null;
  private preparation:BoundWorkoutPreparation|null=null;
  private result:CompletedWorkoutResult|null=null;
  private lastResolved:CompletedWorkoutResult|null=null;
  private foreground:Promise<unknown>|null=null;
  private completion:Promise<void>|null=null;
  private stageAcknowledged=false;
  private listeners=new Set<()=>void>();
  readonly store:ProfileTransactionPort;
  constructor(store:ProfileTransactionPort,private readonly announce:()=>void=()=>{}){
    // Protected inspection may succeed while writes are unavailable.
    // Always use its admitted gameplay view, including on reload/retry.
    this.store=profileGameplayPort(store);
  }
  getSnapshot=()=>this.state;
  subscribe=(listener:()=>void)=>{this.listeners.add(listener);return()=>{this.listeners.delete(listener)}};
  private patch(next:Partial<TransactionalUiState>){
    this.state={...this.state,...next};
    for(const listener of this.listeners)listener();
  }
  private unavailable(status:StorageStatus='unavailable'){
    this.patch({revision:null,status,writeIssue:status==='unavailable'?'failed':null});
  }
  private accept(view:TransactionalProfileView){
    this.view=view;
    this.patch({revision:view.revision,profile:view.state.profile,backupAvailable:view.state.backupAvailable,status:view.status,
      writeIssue:null,journalEntries:view.journalEntries,openPreparations:view.preparations,
      parkedPreparationCount:view.parkedPreparations.length,quarantined:view.quarantined});
  }
  private async readView():Promise<TransactionalProfileView|null>{
    try{
      const read=await this.store.read();
      return read.status==='ready'?projectTransactionalView(read.snapshot):null;
    }catch{return null}
  }
  private async readAfter(result:OperationResult,allowRejected=false):Promise<TransactionalProfileView|null>{
    if(result.status==='conflict'){this.unavailable('conflict');return null}
    if(result.status!=='committed'&&!(allowRejected&&result.status==='rejected')){
      this.unavailable();return null;
    }
    if(result.status==='committed')this.announce();
    const view=await this.readView();
    if(!view){this.unavailable();return null}
    if(view.revision!==result.revision){this.unavailable('conflict');return null}
    this.accept(view);
    return view;
  }
  private async readAfterSettlement(outcome:TransactionResult<JournalOutcome>):Promise<TransactionalProfileView|null>{
    const view=await this.readAfter(outcome,true);
    // A rejected draft is evidence only for the same independently read revision.
    if(view?.status==='pending-result'&&outcome.status==='rejected'&&
      outcome.value.status==='unavailable'&&outcome.value.reason==='reward-arithmetic')
      this.patch({status:'unavailable',writeIssue:'reward-arithmetic'});
    return view;
  }
  private run<T>(operation:()=>Promise<T>,fallback:T):Promise<T>{
    if(this.foreground||this.completion)return Promise.resolve(fallback);
    this.patch({isSaving:true,writeIssue:null});
    const flight=Promise.resolve().then(operation).catch(()=>{this.unavailable();return fallback});
    this.foreground=flight;
    return flight.finally(()=>{
      if(this.foreground===flight)this.foreground=null;
      this.patch({isSaving:!!this.completion});
    });
  }
  private async hydrate():Promise<void>{
    const view=await this.readView();
    if(!view){this.unavailable();return}
    this.accept(view);
    // Existing valid staged rows must settle before ordinary gameplay opens.
    if(view.status==='pending-result'&&view.journalEntries.length){
      const outcome=await settleTransactionalWorkouts(this.store,view.revision);
      await this.readAfterSettlement(outcome);
    }
  }
  reload=():Promise<void>=>this.result?this.finishPending():this.run(()=>this.hydrate(),undefined);
  retry=():Promise<void>=>this.result?this.finishPending():this.reload();
  openCurrent=():Promise<void>=>this.reload(); // Never bypass unresolved evidence.
  inspect=async():Promise<void>=>{
    if(this.foreground||this.completion||!this.view)return;
    const revision=this.view.revision;
    const view=await this.readView();
    if(this.foreground||this.completion||this.view?.revision!==revision)return;
    if(!view)this.unavailable();
    else if(view.revision!==revision)this.unavailable('conflict');
  };
  setProfile=(action:Profile|((prior:Profile)=>Profile)):void=>{
    if(this.state.status!=='ready'||this.state.isSaving||!this.view||this.result)return;
    const revision=this.view.revision,prior=this.view.state.profile;
    let next:Profile;
    try{next=typeof action==='function'?action(prior):action}catch{this.unavailable();return}
    if(next===prior)return;
    void this.run(async()=>{
      const outcome=await saveTransactionalProfile(this.store,revision,next);
      if(outcome.status==='rejected'){
        const issue=(outcome.value as ProfileWriteResult).status;
        this.unavailable(issue==='conflict'?'conflict':issue==='recovery-required'?'recovery-required':'unavailable');
        return;
      }
      await this.readAfter(outcome);
    },undefined);
  };
  beginWorkout=(mode:WorkoutMode,exerciseId:ExerciseId='squat'):Promise<WorkoutSession|null>=>{
    if(this.state.status!=='ready'||this.state.isSaving||!this.view||this.result)return Promise.resolve(null);
    return this.run(async()=>{
      // A new user-started session explicitly supersedes this controller's
      // earlier unfinished session, never another tab's or a staged result.
      if(this.preparation){
        const outcome=await abandonBoundWorkout(this.store,this.preparation,this.view!.revision);
        if(!await this.readAfter(outcome))return null;
        this.preparation=null;
      }
      if(!this.view||this.state.status!=='ready')return null;
      const prepared=await prepareBoundWorkout(this.store,this.view.revision,mode,exerciseId);
      if(prepared.status!=='committed'||prepared.value.status!=='ready'){
        if(prepared.status==='rejected'){
          if(prepared.value.status==='preparation-limit')await this.readAfter(prepared,true);
          else this.unavailable(prepared.value.status);
        }
        else this.unavailable(prepared.status==='conflict'?'conflict':'unavailable');
        return null;
      }
      // Retain the receipt even if an independent read later observes a conflict.
      this.preparation=prepared.value.preparation;
      if(!await this.readAfter(prepared))return null;
      this.patch({completionPhase:'idle'});
      return {...this.preparation.session};
    },null);
  };
  parkPreparation=(sessionId:string,expectedRevision:string):Promise<boolean>=>{
    const view=this.view;
    if(!view||this.state.status!=='ready'||this.state.isSaving||this.result||
      this.state.revision!==expectedRevision||view.revision!==expectedRevision)return Promise.resolve(false);
    const preparation=view.preparations.find(p=>p.session.sessionId===sessionId);
    if(!preparation)return Promise.resolve(false);
    return this.run(async()=>{
      const outcome=await parkBoundWorkout(this.store,expectedRevision,preparation);
      const observed=await this.readAfter(outcome,true);
      return outcome.status==='committed'&&!!observed?.parkedPreparations.some(p=>
        p.session.sessionId===sessionId&&p.baseProfileRaw===preparation.baseProfileRaw);
    },false);
  };
  completeWorkout=(input:CompletedWorkoutResult):Promise<void>=>{
    if(this.lastResolved&&sameWorkoutResult(this.lastResolved,input))return Promise.resolve();
    if(this.result){
      if(sameWorkoutResult(this.result,input))return this.finishPending();
      this.unavailable('pending-result');return Promise.resolve();
    }
    const entry=resultJournalEntry(input),p=this.preparation;
    if(!entry?.result||!p||entry.result.sessionId!==p.session.sessionId||entry.result.profileId!==p.session.profileId||
        entry.result.mode!==p.session.mode||entry.result.floor!==p.session.floor||
        (entry.result.exerciseId??'squat')!==(p.session.exerciseId??'squat')){
      // Keep a valid but unbound completion in RAM for explicit evidence export.
      // Do not turn a mismatched session into a paid event or discard it silently.
      if(entry?.result){
        if(entry.result.splitsMs)Object.freeze(entry.result.splitsMs);
        this.result=Object.freeze(entry.result);this.stageAcknowledged=false;
        this.patch({pendingResult:this.result,completionPhase:'saving-result'});
      }
      this.unavailable('pending-result');return Promise.resolve();
    }
    if(entry.result.splitsMs)Object.freeze(entry.result.splitsMs);
    this.result=Object.freeze(entry.result);this.stageAcknowledged=false;
    this.patch({pendingResult:this.result,completionPhase:'saving-result',isSaving:true});
    return this.finishPending();
  };
  private resolved(phase:'credited'|'quarantined'){
    this.lastResolved=this.result;this.result=null;this.preparation=null;this.stageAcknowledged=false;
    this.patch({pendingResult:null,completionPhase:phase});
  }
  private finishPending():Promise<void>{
    if(this.completion)return this.completion;
    const result=this.result,p=this.preparation;
    if(!result||!p){this.unavailable();return Promise.resolve()}
    // Stage owns its independent promise, never a foreground abort signal.
    const task=Promise.resolve().then(async()=>{
      if(!this.stageAcknowledged){
        const staged=await stageBoundWorkout(this.store,result,p);
        if(staged.status!=='committed'){
          this.unavailable(staged.status==='rejected'?'pending-result':'unavailable');return;
        }
        this.stageAcknowledged=true;this.announce();
        this.patch({completionPhase:'durable-pending'});
      }
      // Let an already-started foreground save finish before accepting a new
      // display snapshot. CAS, not waiting here, provides write safety.
      if(this.foreground)await this.foreground.catch(()=>{});
      let view=await this.readView();
      if(!view){this.unavailable();return}
      if(view.status==='pending-result'){
        const settled=await settleTransactionalWorkouts(this.store,view.revision);
        if(settled.status!=='committed'&&settled.status!=='rejected'){
          this.unavailable(settled.status==='conflict'?'conflict':'unavailable');return;
        }
        view=await this.readAfterSettlement(settled);
        if(!view)return;
      }else this.accept(view);
      const entry=resultJournalEntry(result)!;
      const row=view.evidence.find(e=>e.key===entry.key&&e.raw===entry.raw&&e.baseProfileRaw===p.baseProfileRaw);
      if(row?.state==='quarantined'){this.resolved('quarantined');return}
      if(row?.state==='settled'&&view.state.status==='ready'&&view.state.profile.profileId===result.profileId&&
          (view.state.profile.creditedWorkoutIds?.includes(result.sessionId)||
           view.state.profile.workouts.some(w=>w.id===result.sessionId))){
        this.resolved('credited');return;
      }
      // Durable pending or a foreign terminal record is not a payout receipt.
      if(view.status==='ready')this.unavailable('pending-result');
    }).catch(()=>this.unavailable());
    this.completion=task;
    this.patch({isSaving:true,writeIssue:null});
    return task.finally(()=>{
      if(this.completion===task)this.completion=null;
      this.patch({isSaving:!!this.foreground});
    });
  }
  recover=(source:'backup'|'empty'):Promise<void>=>{
    if(!this.view||(this.result&&!this.stageAcknowledged)||this.state.status!=='recovery-required')return Promise.resolve();
    const revision=this.view.revision;
    return this.run(async()=>{
      const outcome=await recoverTransactionalProfile(this.store,revision,source);
      if(await this.readAfter(outcome,true))await this.hydrate();
    },undefined).then(async()=>{if(this.result&&this.stageAcknowledged)await this.finishPending()});
  };
  quarantine=(expected:readonly JournalEntry[]):Promise<void>=>{
    if(!this.view||this.state.status!=='pending-result'||(this.result&&!this.stageAcknowledged))return Promise.resolve();
    const revision=this.view.revision;
    return this.run(async()=>{
      const outcome=await quarantineTransactionalWorkouts(this.store,revision,expected);
      const view=await this.readAfter(outcome,true);
      if(view&&this.result){
        const entry=resultJournalEntry(this.result)!;
        if(view.evidence.some(e=>e.key===entry.key&&e.raw===entry.raw&&e.state==='quarantined'))this.resolved('quarantined');
      }
    },undefined);
  };
}
