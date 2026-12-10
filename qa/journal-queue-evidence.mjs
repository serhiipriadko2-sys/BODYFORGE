// Fixed-schema failure details for the BF-703 interrupted queue scenarios.
// Never publish raw storage, browser identifiers, error text, or stack traces.
const kinds=new Set(['reload','close','crash']);
const phases=new Set(['prepare','hold','stage','readback','interrupt','holder','award','verify-reload']);
const reasons=new Map([
  ['QA_JOURNAL_ASSERTION','assertion'],
  ['QA_JOURNAL_READINESS_TIMEOUT','readiness-timeout'],
  ['QA_JOURNAL_CAMERA_BOUNDARY','camera-boundary'],
  ['QA_JOURNAL_NAVIGATION','navigation'],
  ['QA_JOURNAL_EVALUATION','page-evaluation'],
  ['QA_CDP_TIMEOUT','cdp-timeout'],
  ['QA_CDP_PROTOCOL','cdp-protocol'],
  ['QA_OWNED_TARGET_TIMEOUT','target-timeout'],
]);
const codes=new Set([...reasons.values(),'identity','unclassified']);
function valid(kind,phase,checks){
  return kinds.has(kind)&&phases.has(phase)&&Number.isSafeInteger(checks)&&checks>=0&&checks<=9999;
}
export function journalQueueFailureMarker(context,error,checks){
  const {kind,phase}=context??{};
  if(!valid(kind,phase,checks))return null;
  const code=error?.name==='OwnershipError'?'identity':reasons.get(error?.code)??'unclassified';
  return 'BF_JOURNAL_QUEUE_FAILURE '+kind+' '+phase+' '+code+' '+checks;
}
export function parseJournalQueueFailure(line){
  if(typeof line!=='string'||line.length>128)return null;
  const m=/^BF_JOURNAL_QUEUE_FAILURE ([a-z-]+) ([a-z-]+) ([a-z-]+) (0|[1-9][0-9]{0,3})$/.exec(line);
  if(!m)return null;
  const [,kind,phase,code,count]=m,checks=Number(count);
  return valid(kind,phase,checks)&&codes.has(code)?{kind,phase,code,checks}:null;
}
