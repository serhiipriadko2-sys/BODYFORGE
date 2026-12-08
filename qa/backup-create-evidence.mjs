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
export function formatBackupCreationEvidence(value){
  return Object.entries(domains).map(([k,allowed])=>k+'='+(allowed.includes(value?.[k])?value[k]:'unknown')).join(' ');
}
export function parseBackupCreationEvidence(s){
  if(typeof s!=='string'||s.length>160)return null;
  const m=/^view=([a-z-]+) issue=([a-z-]+) primary=([a-z-]+) backup=([a-z-]+)$/.exec(s);
  if(!m||m[0]!==s)return null;
  const value=Object.fromEntries(Object.keys(domains).map((k,i)=>[k,m[i+1]]));
  return Object.entries(domains).every(([k,allowed])=>allowed.includes(value[k]))?value:null;
}
