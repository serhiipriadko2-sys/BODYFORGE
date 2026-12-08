// Bounded diagnostics: never emit wallet bytes, digest, or arbitrary page output.
const mobileWalletStages=new Set(['daily-login','muscle-upgrade','outfit-purchase','outfit-reload']);
const mobileWalletFailures=new Set(['probe-unavailable','write-busy','replacement-pending','wallet-mismatch',
  'receipt-absent','receipt-empty','receipt-invalid','receipt-mismatch','wallet-changed','unknown']);

export function mobileWalletFailureMarker(stage,status){
  if(!mobileWalletStages.has(stage)||status==='settled')return null;
  return 'BF_MOBILE_WALLET_FAILURE '+stage+' '+(mobileWalletFailures.has(status)?status:'unknown');
}
export function parseMobileWalletFailure(value){
  if(typeof value!=='string'||value.length>100)return null;
  const match=/^BF_MOBILE_WALLET_FAILURE ([a-z-]+) ([a-z-]+)$/.exec(value);
  if(!match||match[0]!==value||!mobileWalletStages.has(match[1])||!mobileWalletFailures.has(match[2]))return null;
  return {stage:match[1],status:match[2]};
}

// Read-only evidence for the disposable mobile QA wallet. This is not a
// production authorization API. Keep the serialized function self-contained.
export async function inspectMobileWallet(expected, deps = {
  storage: globalThis.localStorage, factory: globalThis.indexedDB,
  locks: globalThis.navigator?.locks, crypto: globalThis.crypto,
}) {
  const key='bodyforge:pilot:v1', name='bodyforge:legacy-profile-revision:v1';
  const unavailable='probe-unavailable';
  const {storage,factory,locks,crypto}=deps;
  const observe=()=>({primary:storage.getItem(key),backup:storage.getItem(key+':backup'),
    epoch:storage.getItem(key+':epoch')});
  const readReceipt=()=>new Promise(resolve=>{
    let active=true,db;
    const finish=value=>{if(!active)return;active=false;clearTimeout(timer);db?.close();resolve(value)};
    const timer=setTimeout(()=>finish(null),2500);
    try{
      const request=factory.open(name,1);
      // A store disappearing between databases() and open must not be born
      // from a read-only evidence probe.
      request.onupgradeneeded=()=>{request.transaction?.abort();finish(null)};
      request.onerror=request.onblocked=()=>finish(null);
      request.onsuccess=()=>{
        db=request.result;
        if(!active){db.close();return}
        try{
          const tx=db.transaction('revision','readonly'),get=tx.objectStore('revision').get('wallet');
          tx.oncomplete=()=>finish({digest:get.result});
          tx.onabort=tx.onerror=()=>finish(null);
        }catch{finish(null)}
      };
    }catch{finish(null)}
  });
  try {
    if(!locks?.request||!factory?.databases||!crypto?.subtle||!storage)return unavailable;
    return await locks.request(key+':write',{mode:'exclusive',ifAvailable:true},async lock=>{
      if(!lock)return 'write-busy';
      if(storage.getItem(key+':replace-pending:v1')!==null)return 'replacement-pending';
      const before=observe();
      let wallet;
      try{wallet=JSON.parse(before.primary)}catch{return 'wallet-mismatch'}
      if(!wallet||wallet.coins!==expected.coins||wallet.game?.created!==true||
        wallet.game?.muscles?.arms!==expected.arms||wallet.game?.outfit!==expected.outfit||
        !wallet.game?.lastLoginDay)return 'wallet-mismatch';
      // Observe the actual strict-store commit; a raw wallet value alone
      // cannot prove that the profile writer has published its revision.
      let timer;
      const inventory=await Promise.race([factory.databases(),new Promise(resolve=>{timer=setTimeout(()=>resolve(null),2500)})])
        .finally(()=>clearTimeout(timer));
      if(!Array.isArray(inventory))return unavailable;
      if(!inventory.some(row=>row.name===name))return 'receipt-absent';
      const receipt=await readReceipt();
      if(!receipt)return unavailable;
      if(receipt.digest===undefined)return 'receipt-empty';
      if(typeof receipt.digest!=='string'||!/^[a-f0-9]{64}$/.test(receipt.digest))return 'receipt-invalid';
      const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(before)));
      const digest=Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
      if(JSON.stringify(observe())!==JSON.stringify(before)||storage.getItem(key+':replace-pending:v1')!==null)return 'wallet-changed';
      return receipt.digest===digest?'settled':'receipt-mismatch';
    });
  }catch{return unavailable}
}
