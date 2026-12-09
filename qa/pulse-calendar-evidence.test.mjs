import test from 'node:test';
import assert from 'node:assert/strict';
import { createBrowserEvidence } from './release-gate-diagnostics.mjs';

const kind='pulse-calendar';
const build={indexSha256:'a'.repeat(64),entrySha256:'b'.repeat(64)};
const launch='QA_OWNED_BROWSER '+JSON.stringify({port:49001,browserPath:'/devtools/browser/11111111-2222-3333-4444-555555555551'});
const cleanup='QA_OWNED_CLEANUP PASS attempts=1 mode=graceful-windows-verified exactProfileBefore=0 terminated=0 remaining=0';
const recovery={identityCount:3,day:'2026-12-09',sessions:2,reps:40,priorSessions:0,delta:2,exact:true};
const proof={checks:23,syntheticOnly:true,playerBytesUnchanged:true,rangeSequence:[7,30,7],
  confirmedSessions:[1,2,1],comparisonWithheld:true,cameraCalls:0,uncaughtExceptions:0,...build,recovery};
const report=(value=proof)=>'BF107_PULSE_CALENDAR_PASS '+JSON.stringify(value);
function parse(lines=[launch,cleanup,report()],errors=[],expected=build){
  const parser=createBrowserEvidence(kind,expected);
  const out=parser.stream('stdout'),err=parser.stream('stderr');
  const raw=lines.join('\r\n');
  for(let i=0;i<raw.length;i+=7)out.push(raw.slice(i,i+7));
  for(const line of errors)err.push(line+'\n');
  out.end();err.end();
  return parser.snapshot();
}
test('calendar gate requires both the uncertain and the recovered state of the exact build',()=>{
  assert.deepEqual(parse(),{pass:true,expectedBrowsers:1,launched:1,cleaned:1,closedCases:0,reports:1,checks:23});
  assert.throws(()=>createBrowserEvidence(kind));
  assert.equal(parse(undefined,[],{...build,indexSha256:'c'.repeat(64)}).pass,false);
});
test('calendar gate rejects missing, stale, malformed or contradictory observations',()=>{
  for(const value of [
    {...proof,checks:22},{...proof,recovery:undefined},{...proof,recovery:null},
    {...proof,playerBytesUnchanged:false},{...proof,comparisonWithheld:false},
    {...proof,confirmedSessions:[1,2,2]},{...proof,cameraCalls:1},{...proof,uncaughtExceptions:1},
    ...Object.entries({identityCount:4,day:'2026-12-08',sessions:1,reps:20,priorSessions:1,delta:1,exact:false,private:'private-canary'})
      .map(([k,v])=>({...proof,recovery:{...recovery,[k]:v}})),
    {...proof,private:'private-canary'},
  ]){
    const result=parse([launch,cleanup,report(value)]);
    assert.equal(result.pass,false);
    assert.equal(JSON.stringify(result).includes('private-canary'),false);
  }
});
test('calendar evidence cannot be substituted by identity-only proof, or bypass owned cleanup',()=>{
  for(const lines of [[launch,report()],[cleanup,report()],[launch,report(),cleanup],
    [launch,cleanup,report(),report()],[launch,cleanup.replace('remaining=0','remaining=1'),report()],
    [launch,cleanup,report().replace('BF107_PULSE_CALENDAR_PASS','BF107_PULSE_IDENTITY_PASS')]]){
    assert.equal(parse(lines).pass,false);
  }
  assert.equal(parse([launch,cleanup],[report()]).pass,false);
  for(const failure of ['BF107_PULSE_CALENDAR_FAIL private-canary','BF107_PULSE_CALENDAR_CLEANUP_UNVERIFIED']){
    const result=parse(undefined,[failure]);
    assert.equal(result.pass,false);assert.equal(result.reason,'reported-failure');
    assert.equal(JSON.stringify(result).includes('private-canary'),false);
  }
});
