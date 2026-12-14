import { validMobileLockBoundary } from './mobile-lock-trace.mjs';

// Bounded diagnostics: never emit wallet bytes, digest, or arbitrary page output.
export const MOBILE_WALLET_FAILURE_PREFIX='BF_MOBILE_WALLET_FAILURE ';
export const MOBILE_WALLET_FAILURE_MAX_LENGTH=384;
const mobileWalletStages=new Set(['fighter-create','daily-login','unreviewed-purchase','muscle-upgrade','outfit-purchase','outfit-reload']);
const mobileWalletFailures=new Set(['probe-unavailable','write-busy','replacement-pending','wallet-mismatch',
  'probe-platform-unavailable','probe-lock-unavailable','probe-storage-unavailable','probe-inventory-unavailable',
  'probe-receipt-unavailable','probe-digest-unavailable','probe-transport-unavailable','probe-evaluate-unavailable',
  'receipt-absent','receipt-empty','receipt-invalid','receipt-mismatch','wallet-changed','unknown',
  'creation-dispatch-unconfirmed','creation-persist-unconfirmed','creation-view-unconfirmed','creation-receipt-unconfirmed',
  'refusal-review-unconfirmed','refusal-wallet-unconfirmed','refusal-receipt-unconfirmed']);

const mobileWalletContextDomains=Object.freeze({
  wallet:new Set(['before','after','other','absent','invalid','unavailable']),
  view:new Set(['ready','checking','unavailable','conflict','pending-result','recovery-required','review','unknown','other']),
  issue:new Set(['none','unsupported','timeout','failed','retired','authority-unknown','stale-revision','reward-arithmetic','other']),
});
function validWalletContext(context){
  return context&&Object.keys(mobileWalletContextDomains).every(key=>mobileWalletContextDomains[key].has(context[key]));
}

// Only typed latest-open observations may augment the first failure marker.
const revisionStates=new Set(['not-started','open-started','open-upgrade','open-blocked','open-error','open-ok',
  'open-threw','read-started','read-ok','read-abort','read-error','read-threw',
  'write-started','write-ok','write-abort','write-error','write-threw','unknown']);
const openFields=['openMs','openBudget','openStore','openTransactions','openClosed'];
function validOpenBoundary(value){
  return Number.isInteger(value?.openMs)&&value.openMs>=0&&value.openMs<=120000&&
    ['within','reached'].includes(value.openBudget)&&['present','missing','unknown'].includes(value.openStore)&&
    Number.isInteger(value.openTransactions)&&value.openTransactions>=0&&value.openTransactions<=40&&
    ['yes','no'].includes(value.openClosed);
}
const txFields=['txOp','txMs','txAbort'];
function validTxBoundary(value){
  return validOpenBoundary(value)&&value.openTransactions>0&&
    /^(read|write)-(ok|abort|error|threw)$/.test(value.revision)&&
    ['get','put','mixed','unseen'].includes(value.txOp)&&
    Number.isInteger(value.txMs)&&value.txMs>=0&&value.txMs<=120000&&
    ['called','not-seen'].includes(value.txAbort);
}
function validGetAtAbort(value){
  return validTxBoundary(value)&&value.txOp==='get'&&value.txAbort==='called'&&
    /^(read|write)-abort$/.test(value.revision)&&['pending','ready','error'].includes(value.txGetAtAbort);
}
export function mobileWalletFailureMarker(stage,status,context,boundary){
  if(!mobileWalletStages.has(stage)||status==='settled')return null;
  let marker=MOBILE_WALLET_FAILURE_PREFIX+stage+' '+(mobileWalletFailures.has(status)?status:'unknown');
  if(!validWalletContext(context))return marker;
  marker+=' '+context.wallet+' '+context.view+' '+context.issue;
  if(!revisionStates.has(boundary?.revision))return marker;
  marker+=' revision='+boundary.revision;
  if(validOpenBoundary(boundary))marker+=' '+openFields.map(k=>k+'='+boundary[k]).join(' ');
  if(validTxBoundary(boundary)){
    marker+=' '+txFields.map(k=>k+'='+boundary[k]).join(' ');
    if(validGetAtAbort(boundary))marker+=' txGetAtAbort='+boundary.txGetAtAbort;
  }
  if(validMobileLockBoundary(boundary))marker+=' lock='+boundary.lock+(boundary.lockWaitMs===undefined?'':' lockWaitMs='+boundary.lockWaitMs);
  return marker;
}
export function parseMobileWalletFailure(value){
  if(typeof value!=='string'||value.length>MOBILE_WALLET_FAILURE_MAX_LENGTH)return null;
  const match=/^BF_MOBILE_WALLET_FAILURE ([a-z-]+) ([a-z-]+)(?: ([a-z-]+) ([a-z-]+) ([a-z-]+)(?: revision=([a-z-]+)(?: openMs=(\d{1,6}) openBudget=([a-z]+) openStore=([a-z]+) openTransactions=(\d{1,2}) openClosed=([a-z]+)(?: txOp=([a-z-]+) txMs=(\d{1,6}) txAbort=([a-z-]+)(?: txGetAtAbort=([a-z]+))?)?)?(?: lock=([a-z-]+)(?: lockWaitMs=(0|[1-9]\d{0,5}))?)?)?)?$/.exec(value);
  if(!match||match[0]!==value||!mobileWalletStages.has(match[1])||!mobileWalletFailures.has(match[2]))return null;
  const result={stage:match[1],status:match[2]};
  if(match[3]===undefined)return result;
  const context={wallet:match[3],view:match[4],issue:match[5]};
  if(!validWalletContext(context))return null;
  const extended={...result,...context};
  if(match[6]===undefined)return extended;
  if(!revisionStates.has(match[6]))return null;
  extended.revision=match[6];
  if(match[7]!==undefined){
    const boundary={openMs:Number(match[7]),openBudget:match[8],openStore:match[9],openTransactions:Number(match[10]),openClosed:match[11]};
    if(!validOpenBoundary(boundary))return null;Object.assign(extended,boundary);
  }
  if(match[12]!==undefined){
    const detail={...extended,txOp:match[12],txMs:Number(match[13]),txAbort:match[14]};
    if(!validTxBoundary(detail))return null;
    if(match[15]!==undefined){
      detail.txGetAtAbort=match[15];
      if(!validGetAtAbort(detail))return null;
    }
    Object.assign(extended,detail);
  }
  if(match[16]!==undefined){
    const lock={lock:match[16],...(match[17]===undefined?{}:{lockWaitMs:Number(match[17])})};
    if(!validMobileLockBoundary(lock))return null;Object.assign(extended,lock);
  }
  return extended;
}

// Inventory observations are independent diagnostic evidence, never authority.
const inventoryTimed=new Set(['pending','fulfilled','rejected','threw']);
const inventoryUntimed=new Set(['not-started','multiple','unknown']);
export function mobileInventoryEvidenceMarker(stage,value){
  if(!mobileWalletStages.has(stage))return null;
  if(inventoryUntimed.has(value?.state)&&value.elapsedMs===undefined)return 'BF_MOBILE_INVENTORY_EVIDENCE '+stage+' '+value.state;
  if(inventoryTimed.has(value?.state)&&Number.isInteger(value.elapsedMs)&&value.elapsedMs>=0&&value.elapsedMs<=120000)
    return 'BF_MOBILE_INVENTORY_EVIDENCE '+stage+' '+value.state+' '+value.elapsedMs;
  return null;
}
export function parseMobileInventoryEvidence(line){
  if(typeof line!=='string'||line.length>128)return null;
  const match=/^BF_MOBILE_INVENTORY_EVIDENCE ([a-z-]+) ([a-z-]+)(?: (0|[1-9]\d{0,5}))?$/.exec(line);
  if(!match||match[0]!==line)return null;
  const [,stage,state,elapsed]=match,value={state,...(elapsed===undefined?{}:{elapsedMs:Number(elapsed)})};
  return mobileInventoryEvidenceMarker(stage,value)===line?{stage,...value}:null;
}

// A best-effort, read-only observation AFTER the bounded receipt wait fails.
// This does not acquire a lock, authorize a write, or prove receipt settlement.
// The wallet label describes only the synthetic expected fields, not exact bytes.
// Keep this function standalone for Runtime.evaluate and emit no raw values.
export function inspectMobileWalletFailureContext(expected,previous=null,deps){
  let wallet='unavailable',view='unknown',issue='none';
  try{
    const raw=(deps?.storage??globalThis.localStorage).getItem('bodyforge:pilot:v1');
    if(raw===null)wallet='absent';
    else if(typeof raw==='string'){
      let p;
      try{p=JSON.parse(raw)}catch{p=null}
      if(!p||!Number.isFinite(p.coins)||typeof p.game?.created!=='boolean'||
        !Number.isInteger(p.game?.muscles?.arms)||typeof p.game?.outfit!=='string')wallet='invalid';
      else{
        const matches=e=>!!e&&p.game.created===true&&p.coins===e.coins&&
          p.game.muscles.arms===e.arms&&p.game.outfit===e.outfit&&
          (e.build===undefined||p.game.build===e.build)&&
          (e.xp===undefined||p.xp===e.xp)&&
          (e.workoutCount===undefined||(Array.isArray(p.workouts)&&p.workouts.length===e.workoutCount))&&
          (typeof p.game.lastLoginDay==='string'&&p.game.lastLoginDay.length>0)===(e.loginClaimed??true);
        wallet=matches(expected)?'after':matches(previous)?'before':'other';
      }
    }
  }catch{ /* No storage value or error text leaves the probe. */ }
  try{
    const document=deps?.document??globalThis.document;
    const recovery=document.querySelector('[data-storage-status]');
    if(recovery){
      const status=recovery.getAttribute('data-storage-status'),reason=recovery.getAttribute('data-write-issue');
      view=['checking','unavailable','conflict','pending-result','recovery-required'].includes(status)?status:'other';
      issue=reason===null?'none':['unsupported','timeout','failed','retired','authority-unknown','stale-revision','reward-arithmetic'].includes(reason)?reason:'other';
    }else if(document.querySelector('[data-entry-route=legacy-reconciliation]'))view='review';
    else if(document.querySelector('[data-entry-route=checking]'))view='checking';
    else if(document.querySelector('.app-shell'))view='ready';
  }catch{ /* No DOM text or exception content is retained. */ }
  return {wallet,view,issue};
}

// Read-only evidence for the disposable mobile QA wallet. This is not a
// production authorization API. Keep the serialized function self-contained.
export async function inspectMobileWallet(expected, deps = {
  storage: globalThis.localStorage, factory: globalThis.indexedDB,
  locks: globalThis.navigator?.locks, crypto: globalThis.crypto,
}, openReceiptProbe, detailed=false) {
  const key='bodyforge:pilot:v1', name='bodyforge:legacy-profile-revision:v1';
  // Detail is opt-in; legacy callers retain their original status contract.
  let phase='platform';
  const unavailable=()=>detailed===true?'probe-'+phase+'-unavailable':'probe-unavailable';
  const {storage,factory,locks,crypto}=deps;
  const now=deps.now??(()=>performance.now());
  const observe=()=>({primary:storage.getItem(key),backup:storage.getItem(key+':backup'),
    epoch:storage.getItem(key+':epoch')});
  const waitForEvidence=async(read,deadline)=>{
    const remaining=deadline-now();
    if(remaining<=0)return null;
    let timer;
    try{
      const value=await Promise.race([
        new Promise(resolve=>{timer=setTimeout(()=>resolve(null),remaining)}),read(),
      ]);
      return now()<deadline?value:null;
    }finally{clearTimeout(timer)}
  };
  const readReceipt=deadline=>new Promise(resolve=>{
    const remaining=deadline-now();
    if(remaining<=0){resolve(null);return}
    let active=true,db;
    const finish=value=>{
      if(!active)return;
      active=false;
      clearTimeout(timer);
      db?.close();
      resolve(now()<deadline?value:null);
    };
    const timer=setTimeout(()=>finish(null),remaining);
    try{
      const request=openReceiptProbe===undefined?factory.open(name,1):openReceiptProbe();
      // A store disappearing between databases() and open must not be born
      // from a read-only evidence probe.
      request.onupgradeneeded=()=>{request.transaction?.abort();finish(null)};
      request.onerror=request.onblocked=()=>finish(null);
      request.onsuccess=()=>{
        db=request.result;
        if(!active){db.close();return}
        if(now()>=deadline){finish(null);return}
        try{
          const tx=db.transaction('revision','readonly'),get=tx.objectStore('revision').get('wallet');
          tx.oncomplete=()=>finish({digest:get.result});
          tx.onabort=tx.onerror=()=>finish(null);
        }catch{finish(null)}
      };
    }catch{finish(null)}
  });
  try {
    if(!locks?.request||!factory?.databases||!crypto?.subtle||!storage)return unavailable();
    phase='lock';
    return await locks.request(key+':write',{mode:'exclusive',ifAvailable:true},async lock=>{
      if(!lock)return 'write-busy';
      phase='storage';
      // One budget for the entire read prevents slow opening from both
      // discarding valid evidence early and extending the lock across stages.
      const deadline=now()+5000;
      const shortDeadline=()=>Math.min(deadline,now()+2500);
      if(storage.getItem(key+':replace-pending:v1')!==null)return 'replacement-pending';
      const before=observe();
      let wallet;
      try{wallet=JSON.parse(before.primary)}catch{return 'wallet-mismatch'}
      if(!wallet||wallet.coins!==expected.coins||wallet.game?.created!==true||
        wallet.game?.muscles?.arms!==expected.arms||wallet.game?.outfit!==expected.outfit||
        (expected.build!==undefined&&wallet.game?.build!==expected.build)||
        (expected.xp!==undefined&&wallet.xp!==expected.xp)||
        (expected.workoutCount!==undefined&&(!Array.isArray(wallet.workouts)||wallet.workouts.length!==expected.workoutCount))||
        ((expected.loginClaimed??true) ? (typeof wallet.game?.lastLoginDay!=='string'||!wallet.game.lastLoginDay.length) :
          wallet.game?.lastLoginDay!==null))return 'wallet-mismatch';
      // Observe the actual strict-store commit; a raw wallet value alone
      // cannot prove that the profile writer has published its revision.
      phase='inventory';
      const inventory=await waitForEvidence(()=>factory.databases(),shortDeadline());
      if(!Array.isArray(inventory))return unavailable();
      if(!inventory.some(row=>row.name===name))return 'receipt-absent';
      phase='receipt';
      const receipt=await readReceipt(deadline);
      if(!receipt)return unavailable();
      if(receipt.digest===undefined)return 'receipt-empty';
      if(typeof receipt.digest!=='string'||!/^[a-f0-9]{64}$/.test(receipt.digest))return 'receipt-invalid';
      // The diagnostic must not keep the exclusive wallet lock if Web Crypto
      // stalls. Late completion cannot authorize settlement or another write.
      phase='digest';
      const bytes=await waitForEvidence(
        ()=>crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(before))),shortDeadline());
      if(!bytes)return unavailable();
      const digest=Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
      phase='storage';
      if(JSON.stringify(observe())!==JSON.stringify(before)||storage.getItem(key+':replace-pending:v1')!==null)return 'wallet-changed';
      if(now()>=deadline)return unavailable();
      return receipt.digest===digest?'settled':'receipt-mismatch';
    });
  }catch{return unavailable()}
}

/** Bind only the mobile QA observer's independent opener, if installed. */
export function mobileWalletProbeExpression(expected,detailed=false) {
  return '('+inspectMobileWallet.toString()+')('+JSON.stringify(expected)+
    ',undefined,globalThis.__bfMobileWalletTrace?.openReceiptProbe,'+(detailed===true)+')';
}
