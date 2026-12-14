/** A read-only native queue snapshot. Never export context identifiers. */
export function mobileQueueSample(state,from,to){
  if(!Array.isArray(state?.held)||!Array.isArray(state?.pending))return null;
  const name='bodyforge:pilot:v1:write';
  const held=state.held.filter(x=>x?.name===name),pending=state.pending.filter(x=>x?.name===name);
  let pair='none';
  if(held.length===1&&pending.length===1){
    const a=held[0].clientId,b=pending[0].clientId;
    pair=typeof a==='string'&&a&&typeof b==='string'&&b?(a===b?'same':'other'):'unknown';
  }
  return {from,to,held:Math.min(held.length,16),pending:Math.min(pending.length,16),pair};
}

/** Runs in a dedicated worker of the disposable test page, not its renderer
 * main thread. At most one read-only query in flight, no locks requested. */
export function runMobileQueueWorker(sample){
  const rows=[],now=()=>performance.timeOrigin+performance.now();
  let stopped=false,attempts=0;
  self.onmessage=event=>{
    if(event.data==='stop'){
      stopped=true;self.postMessage({kind:'result',rows,attempts});
    }
  };
  (async()=>{
    self.postMessage({kind:'ready'});
    while(!stopped&&attempts<120){
      attempts++;
      const from=now();
      try{
        const state=await navigator.locks.query();
        const value=sample(state,from,now());
        if(!stopped&&value)rows.push(value);
      }catch{/* A missing observation is not an empty queue. */}
      if(!stopped)await new Promise(resolve=>setTimeout(resolve,250));
    }
  })();
}

/** Called only inside the synthetic browser. Failure remains observational;
 * it cannot authorize a purchase or convert a failed action into PASS. */
export async function beginMobileQueueObservation(workerSource){
  let worker,url,closed=false,ready,settle;
  let readyTimer,stopTimer;
  const close=()=>{
    if(closed)return;
    closed=true;clearTimeout(readyTimer);clearTimeout(stopTimer);
    try{worker?.terminate()}finally{if(url)URL.revokeObjectURL(url)}
  };
  try{
    url=URL.createObjectURL(new Blob([workerSource],{type:'text/javascript'}));
    worker=new Worker(url);
    const started=await new Promise(resolve=>{
      ready=resolve;readyTimer=setTimeout(()=>resolve(false),2000);
      worker.onmessage=event=>{
        if(event.data?.kind==='ready')ready(true);
        if(event.data?.kind==='result')settle?.(event.data);
      };
      worker.onerror=()=>{ready(false);settle?.(null)};
    });
    clearTimeout(readyTimer);
    if(!started){close();return {stop:async()=>null,close}}
    return {
      async stop(){
        if(closed)return null;
        try{
          return await new Promise(resolve=>{
            settle=resolve;stopTimer=setTimeout(()=>resolve(null),2000);
            worker.postMessage('stop');
          });
        }finally{close()}
      },close,
    };
  }catch{close();return {stop:async()=>null,close}}
}

/** Count only completed query intervals wholly inside the observed native
 * wait. A single queued entry is not proven to be our request; same/other
 * denotes the pair in the browser snapshot, never an identified actor. */
export function summarizeMobileLockQueue(raw,interval){
  const unknown={status:'unknown'};
  if(!raw||raw.kind!=='result'||!Array.isArray(raw.rows)||raw.rows.length>120||
     !Number.isInteger(raw.attempts)||raw.attempts<raw.rows.length||raw.attempts>120||
     !Number.isFinite(interval?.start)||!Number.isFinite(interval?.end)||interval.end<interval.start)
    return unknown;
  let last=-Infinity;
  for(const row of raw.rows){
    if(!row||!Number.isFinite(row.from)||!Number.isFinite(row.to)||row.from<last||row.to<row.from||
       !Number.isInteger(row.held)||row.held<0||row.held>16||
       !Number.isInteger(row.pending)||row.pending<0||row.pending>16||
       !['none','same','other','unknown'].includes(row.pair)||
       ((row.held===1&&row.pending===1)?row.pair==='none':row.pair!=='none'))return unknown;
    last=row.to;
  }
  const rows=raw.rows.filter(r=>r.from>=interval.start&&r.to<=interval.end&&r.to-r.from<=1000);
  if(!rows.length)return {status:'no-overlap'};
  let heldAndQueued=0,sameClientPair=0,otherClientPair=0,queuedWithoutHolder=0,noPending=0,heldWithoutPending=0,empty=0,maxGapMs=0,prev=interval.start;
  for(const r of rows){
    if(r.held&&r.pending)heldAndQueued++;
    if(r.pair==='same')sameClientPair++;
    if(r.pair==='other')otherClientPair++;
    if(!r.held&&r.pending)queuedWithoutHolder++;
    if(!r.pending){
      noPending++;
      if(r.held)heldWithoutPending++;else empty++;
    }
    maxGapMs=Math.max(maxGapMs,r.to-prev);prev=r.to;
  }
  // A fresh completed query before the request can establish prior occupation,
  // but cannot establish continuity or identify the holder of a later snapshot.
  const prior=raw.rows.filter(r=>r.to<interval.start&&interval.start-r.to<=500&&r.to-r.from<=1000).at(-1);
  const priorEvidence=prior?{prior:prior.held?(prior.pending?'held-and-queued':'held'):(prior.pending?'queued':'empty'),
    priorAgeMs:Math.ceil(interval.start-prior.to)}:{};
  return {status:'observed',samples:rows.length,heldAndQueued,sameClientPair,otherClientPair,
    queuedWithoutHolder,noPending,heldWithoutPending,empty,observedMs:Math.round(rows.at(-1).to-rows[0].from),
    maxGapMs:Math.ceil(Math.max(maxGapMs,interval.end-prev)),...priorEvidence};
}

// Compact, bounded transport for observational evidence only. Fixed field
// order is part of the QA contract; no identifiers or raw browser data.
const queueEvidencePrefix='BF_MOBILE_QUEUE_EVIDENCE';
const queueStages=new Set(['fighter-create','daily-login','unreviewed-purchase','muscle-upgrade','outfit-purchase']);
const queueFields=['samples','heldAndQueued','sameClientPair','otherClientPair','queuedWithoutHolder','noPending','heldWithoutPending','empty','observedMs','maxGapMs'];
const integerIn=(n,min,max)=>Number.isInteger(n)&&n>=min&&n<=max;
export function mobileQueueEvidenceMarker(stage,value){
  if(!queueStages.has(stage)||!value||typeof value!=='object')return null;
  const prefix=queueEvidencePrefix+' '+stage+' '+value.status;
  if(['unknown','no-overlap'].includes(value.status))return Object.keys(value).length===1?prefix:null;
  if(value.status!=='observed'||!integerIn(value.samples,1,120))return null;
  if(!queueFields.slice(1,8).every(k=>integerIn(value[k],0,value.samples))||
    !queueFields.slice(8).every(k=>integerIn(value[k],0,120000)))return null;
  if(value.heldAndQueued+value.queuedWithoutHolder+value.heldWithoutPending+value.empty!==value.samples||
    value.heldWithoutPending+value.empty!==value.noPending||
    value.sameClientPair+value.otherClientPair>value.heldAndQueued)return null;
  const hasPrior=Object.hasOwn(value,'prior')||Object.hasOwn(value,'priorAgeMs');
  if(Object.keys(value).length!==(hasPrior?13:11))return null;
  if(hasPrior&&(!['held','held-and-queued','queued','empty'].includes(value.prior)||!integerIn(value.priorAgeMs,1,500)))return null;
  return prefix+' '+queueFields.map(k=>value[k]).join(' ')+(hasPrior?' '+value.prior+' '+value.priorAgeMs:'');
}
export function parseMobileQueueEvidence(line){
  if(typeof line!=='string'||line.length>256)return null;
  const [prefix,stage,status,...tokens]=line.split(' ');
  if(prefix!==queueEvidencePrefix||!queueStages.has(stage))return null;
  let value={status};
  if(status==='observed'){
    if(tokens.length!==10&&tokens.length!==12)return null;
    value={status,...Object.fromEntries(queueFields.map((k,i)=>[k,Number(tokens[i])]))};
    if(tokens.length===12)Object.assign(value,{prior:tokens[10],priorAgeMs:Number(tokens[11])});
  }else if(tokens.length!==0)return null;
  return mobileQueueEvidenceMarker(stage,value)===line?{stage,...value}:null;
}
