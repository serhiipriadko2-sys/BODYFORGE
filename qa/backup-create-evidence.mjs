// QA-only, read-only snapshot of a disposable profile. A created bit is not
// a verified wallet, a receipt, or authority to write. Never return raw data.
export function observeBackupCreationEvidence(deps=globalThis){
  let view='unknown',issue='unknown';
  try {
    const doc=deps.document, recovery=doc.querySelector('[data-storage-status]');
    if(recovery){
      const status=recovery.getAttribute('data-storage-status');
      view=['checking','recovery-required','unavailable','conflict','pending-result'].includes(status)?status:'unknown';
      const reason=recovery.getAttribute('data-write-issue');
      issue=reason===null?'none':['unsupported','timeout','failed','retired','authority-unknown','stale-revision','reward-arithmetic'].includes(reason)?reason:'unknown';
    }else{
      const shell=doc.querySelector('.app-shell');
      const bit=shell?.getAttribute('data-fighter-created');
      view=bit==='true'?'created':bit==='false'?'uncreated':shell?'unknown':'unmounted';
      issue=shell?'none':'unknown';
    }
  }catch{/* A broken probe does not hide the original failure. */}
  function bit(key){
    try{
      const raw=deps.localStorage.getItem(key);
      if(raw===null)return 'missing';
      const parsed=JSON.parse(raw);
      return parsed?.game?.created===true?'created':parsed?.game?.created===false?'uncreated':'invalid';
    }catch(error){return error?.name==='SyntaxError'?'invalid':'unavailable'}
  }
  return {view,issue,primary:bit('bodyforge:pilot:v1'),backup:bit('bodyforge:pilot:v1:backup')};
}
const domains={
  view:['created','uncreated','checking','recovery-required','unavailable','conflict','pending-result','unmounted','unknown'],
  issue:['none','unsupported','timeout','failed','retired','authority-unknown','stale-revision','reward-arithmetic','unknown'],
  primary:['missing','created','uncreated','invalid','unavailable','unknown'],
  backup:['missing','created','uncreated','invalid','unavailable','unknown'],
};
const traceDomains={
  lock:['not-started','request','granted','not-granted','signal-abort','fulfilled','rejected','threw','unknown'],
  revision:['not-started','open-started','open-upgrade','open-blocked','open-error','open-ok','open-late','open-missing-store','open-threw',
    'read-started','read-ok','read-abort','read-error','read-threw','write-started','write-ok','write-abort','write-error','write-threw','unknown'],
};
const receiptDomain={receipt:['settled','write-busy','wallet-unavailable','wallet-mismatch','inventory-unavailable',
  'receipt-absent','receipt-read-unavailable','receipt-invalid','digest-timeout','wallet-changed','receipt-mismatch',
  'probe-unavailable','unknown']};
export function formatBackupCreationEvidence(value){
  const fields={...domains,...(value?.lock===undefined&&value?.revision===undefined?{}:traceDomains),
    ...(value?.receipt===undefined?{}:receiptDomain)};
  return Object.entries(fields).map(([k,allowed])=>k+'='+(allowed.includes(value?.[k])?value[k]:'unknown')).join(' ');
}
export function parseBackupCreationEvidence(s){
  if(typeof s!=='string'||s.length>210)return null;
  const m=/^view=([a-z-]+) issue=([a-z-]+) primary=([a-z-]+) backup=([a-z-]+)(?: lock=([a-z-]+) revision=([a-z-]+))?(?: receipt=([a-z-]+))?$/.exec(s);
  if(!m||m[0]!==s)return null;
  const fields={...domains,...(m[5]===undefined?{}:traceDomains),...(m[7]===undefined?{}:receiptDomain)};
  const value={view:m[1],issue:m[2],primary:m[3],backup:m[4],
    ...(m[5]===undefined?{}:{lock:m[5],revision:m[6]}),...(m[7]===undefined?{}:{receipt:m[7]})};
  return Object.entries(fields).every(([k,allowed])=>allowed.includes(value[k]))?value:null;
}
