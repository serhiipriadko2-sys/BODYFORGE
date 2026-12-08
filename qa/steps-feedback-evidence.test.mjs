// BF-405: release acceptance requires a complete, build-bound feedback trace.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createBrowserEvidence } from './release-gate-diagnostics.mjs';

const kind='steps-feedback';
const build={indexSha256:'a'.repeat(64),entrySha256:'b'.repeat(64)};
const launch='QA_OWNED_BROWSER '+JSON.stringify({port:49001,browserPath:'/devtools/browser/11111111-2222-3333-4444-555555555551'});
const cleanup='QA_OWNED_CLEANUP PASS attempts=1 mode=graceful-windows-verified exactProfileBefore=0 terminated=0 remaining=0';
const feedbackSequence=['draftUnsaved','saved','draftUnsaved','invalidCount','draftUnsaved','writeFailed',
  'saved','draftUnsaved','otherTabDraft','otherTabDraft','saved','none'];
const proof={checks:41,syntheticOnly:true,playerBytesUnchanged:true,cameraCalls:0,uncaughtExceptions:0,
  stepWriteAttempts:4,feedbackSequence,...build};
const report=(value=proof)=>'BF405_STEPS_FEEDBACK_PASS '+JSON.stringify(value);
function parse(lines=[launch,cleanup,report()],errors=[],expected=build){
  const parser=createBrowserEvidence(kind,expected);
  const out=parser.stream('stdout'),err=parser.stream('stderr');
  const raw=lines.join('\r\n');
  for(let i=0;i<raw.length;i+=7)out.push(raw.slice(i,i+7));
  for(const line of errors)err.push(line+'\n');
  out.end();err.end();
  return parser.snapshot();
}
test('BF-405 accepts only a complete build-bound, cleaned browser trace',()=>{
  assert.deepEqual(parse(),{pass:true,expectedBrowsers:1,launched:1,cleaned:1,closedCases:0,reports:1,checks:41});
  assert.throws(()=>createBrowserEvidence(kind));
  assert.throws(()=>createBrowserEvidence(kind,{...build,entrySha256:'bad'}));
});
test('BF-405 rejects contradictory, incomplete, stale or oversized evidence without echoing private data',()=>{
  for(const value of [
    {...proof,checks:40},{...proof,checks:'41'},{...proof,syntheticOnly:false},
    {...proof,playerBytesUnchanged:false},{...proof,cameraCalls:1},{...proof,uncaughtExceptions:1},
    {...proof,stepWriteAttempts:3},{...proof,stepWriteAttempts:5},
    {...proof,feedbackSequence:feedbackSequence.slice(1)},{...proof,feedbackSequence:[...feedbackSequence].reverse()},
    {...proof,feedbackSequence:feedbackSequence.map(s=>s==='writeFailed'?'saved':s)},
    {...proof,indexSha256:'c'.repeat(64)},{...proof,entrySha256:'c'.repeat(64)},
    {...proof,private:'private-canary'},{...proof,private:'private-canary'.repeat(400)},
    {...proof,playerBytesUnchanged:undefined},
  ]){
    const result=parse([launch,cleanup,report(value)]);
    assert.equal(result.pass,false);
    assert.equal(JSON.stringify(result).includes('private-canary'),false);
  }
  assert.equal(parse(undefined,[],{...build,indexSha256:'d'.repeat(64)}).pass,false);
});
test('BF-405 requires the correct channel and cleanup order, and preserves reported failures',()=>{
  for(const lines of [[launch,report()],[cleanup,report()],[launch,report(),cleanup],
    [launch,cleanup,report(),report()],[launch,cleanup,cleanup,report()],
    [launch,cleanup.replace('remaining=0','remaining=1'),report()],
    [launch,cleanup,report().replace('BF405_STEPS_FEEDBACK_PASS','BF107_PULSE_IDENTITY_PASS')]]){
    assert.equal(parse(lines).pass,false);
  }
  assert.equal(parse([launch,cleanup],[report()]).pass,false);
  for(const failure of ['BF405_STEPS_FEEDBACK_FAIL private-canary','BF405_STEPS_FEEDBACK_CLEANUP_UNVERIFIED']){
    const result=parse(undefined,[failure]);
    assert.equal(result.pass,false);assert.equal(result.reason,'reported-failure');
    assert.equal(JSON.stringify(result).includes('private-canary'),false);
  }
});
