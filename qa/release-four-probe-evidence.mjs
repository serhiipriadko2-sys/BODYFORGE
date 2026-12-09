// BF-704: bind the fourth probe to the three freshly verified transcripts.
import {createHash} from 'node:crypto';
import {combineV3Qualification} from './release-v3-evidence.mjs';
const sha=raw=>createHash('sha256').update(raw).digest('hex');
const need=(ok,code)=>{if(!ok)throw Error(code)};
function browserIds(raw,expected,expectedHash){
 need(Buffer.isBuffer(raw)&&raw.length>0&&raw.length<=1048576&&sha(raw)===expectedHash,'FOUR_PROBE_TRANSCRIPT_DRIFT');
 const text=new TextDecoder('utf-8',{fatal:true}).decode(raw);
 const ids=[];
 for(const line of text.split(/\r?\n/)){
  if(!line.startsWith('QA_OWNED_BROWSER'))continue;
  const prefix='QA_OWNED_BROWSER ';
  need(line.startsWith(prefix),'FOUR_PROBE_BROWSER_ID_INVALID');
  const id=JSON.parse(line.slice(prefix.length));
  need(id&&typeof id==='object'&&Object.keys(id).length===2&&Number.isInteger(id.port)&&id.port>=1&&id.port<=65535&&
   typeof id.browserPath==='string'&&/^\/devtools\/browser\/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id.browserPath),'FOUR_PROBE_BROWSER_ID_INVALID');
  ids.push(id.browserPath.toLowerCase());
 }
 need(ids.length===expected,'FOUR_PROBE_BROWSER_COUNT');
 return ids;
}
export function verifyFourProbeTranscripts({previous,v3,baselineRaw,offlineRaw,trainingRaw,v3Stdout,v3Stderr}){
 const combined=combineV3Qualification(previous,v3);
 need(Buffer.isBuffer(v3Stderr)&&v3Stderr.length<=1048576&&sha(v3Stderr)===v3.stderrSha256,'FOUR_PROBE_TRANSCRIPT_DRIFT');
 const identities=[
  ...browserIds(baselineRaw,4,previous.baselineOutputSha256),
  ...browserIds(offlineRaw,1,previous.offlineOutputSha256),
  ...browserIds(trainingRaw,1,previous.trainingOutputSha256),
  ...browserIds(v3Stdout,1,v3.stdoutSha256)];
 need(identities.length===7&&new Set(identities).size===7,'FOUR_PROBE_BROWSER_REUSED');
 return {...combined,distinctOwnedBrowsers:7,allTranscriptHashesVerified:true};
}
