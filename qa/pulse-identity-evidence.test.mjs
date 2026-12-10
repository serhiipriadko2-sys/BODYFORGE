import test from 'node:test';
import assert from 'node:assert/strict';
import { createBrowserEvidence } from './release-gate-diagnostics.mjs';

const kind='pulse-identity';
const build={indexSha256:'a'.repeat(64),entrySha256:'b'.repeat(64)};
const launch='QA_OWNED_BROWSER '+JSON.stringify({port:49001,browserPath:'/devtools/browser/11111111-2222-3333-4444-555555555551'});
const cleanup='QA_OWNED_CLEANUP PASS attempts=1 mode=graceful-windows-verified exactProfileBefore=0 terminated=0 remaining=0';
const proof={checks:19,syntheticOnly:true,playerBytesUnchanged:true,rangeSequence:[7,30,7],
  confirmedSessions:[1,2,1],comparisonWithheld:true,cameraCalls:0,uncaughtExceptions:0,...build};
const report=(value=proof)=>'BF107_PULSE_IDENTITY_PASS '+JSON.stringify(value);
function parse(lines=[launch,cleanup,report()],errors=[],expected=build){
  const parser=createBrowserEvidence(kind,expected);
  const out=parser.stream('stdout'),err=parser.stream('stderr');
  const raw=lines.join('\r\n');
  for(let i=0;i<raw.length;i+=7)out.push(raw.slice(i,i+7));
  for(const line of errors)err.push(line+'\n');
  out.end();err.end();
  return parser.snapshot();
}

test('BF-107 gate accepts only a complete build-bound, cleaned browser observation',()=>{
  assert.deepEqual(parse(),{pass:true,expectedBrowsers:1,launched:1,cleaned:1,closedCases:0,reports:1,checks:19});
  assert.throws(()=>createBrowserEvidence(kind));
  assert.throws(()=>createBrowserEvidence(kind,{...build,entrySha256:'bad'}));
});

test('BF-107 rejects missing, contradictory, stale or private completion evidence',()=>{
  for(const value of [
    {...proof,checks:18},{...proof,checks:'19'},{...proof,syntheticOnly:false},
    {...proof,playerBytesUnchanged:false},{...proof,rangeSequence:[7,30]},
    {...proof,rangeSequence:[30,7,30]},{...proof,confirmedSessions:[1,3,1]},
    {...proof,comparisonWithheld:false},{...proof,cameraCalls:1},{...proof,uncaughtExceptions:1},
    {...proof,indexSha256:'c'.repeat(64)},{...proof,entrySha256:'c'.repeat(64)},
    {...proof,private:'private-canary'},{...proof,playerBytesUnchanged:undefined},
  ]){
    const result=parse([launch,cleanup,report(value)]);
    assert.equal(result.pass,false);
    assert.equal(JSON.stringify(result).includes('private-canary'),false);
  }
  assert.equal(parse(undefined,[],{...build,indexSha256:'d'.repeat(64)}).pass,false);
});

test('BF-107 gate fails closed on missing, unordered, repeated or wrong-channel proof',()=>{
  for(const lines of [
    [launch,report()],[cleanup,report()],[launch,report(),cleanup],
    [launch,cleanup,report(),report()],[launch,cleanup,cleanup,report()],
    [launch,cleanup.replace('remaining=0','remaining=1'),report()],
    [launch,cleanup,'BF107_PULSE_IDENTITY_PASS'],
  ])assert.equal(parse(lines).pass,false);
  assert.equal(parse([launch,cleanup],[report()]).pass,false);
  for(const failure of ['BF107_PULSE_IDENTITY_FAIL private-canary','BF107_PULSE_IDENTITY_CLEANUP_UNVERIFIED']){
    const result=parse(undefined,[failure]);
    assert.equal(result.pass,false);
    assert.equal(result.reason,'reported-failure');
    assert.equal(JSON.stringify(result).includes('private-canary'),false);
  }
});

test('pulse failure diagnostics retain only the first bounded stderr observation',()=>{
  const marker='BF107_PULSE_IDENTITY_FAIL range-30 cdp-timeout 9';
  const expected={stage:'range-30',code:'cdp-timeout',checks:9};
  const parser=createBrowserEvidence(kind,build);
  const out=parser.stream('stdout'),err=parser.stream('stderr');
  out.push(launch+'\n');
  out.push('BF107_PULSE_IDENTITY_FAIL navigate assertion 0\n');
  for(const line of [
    'BF107_PULSE_IDENTITY_FAIL private-canary assertion 0',
    'BF107_PULSE_IDENTITY_FAIL range-30 private-canary 9',
    'BF107_PULSE_IDENTITY_FAIL calendar-recovery assertion 9',
    'BF107_PULSE_IDENTITY_FAIL range-30 assertion 20',
    marker+' private-canary',
    marker+' '.repeat(4500),
  ])err.push(line+'\r\n');
  assert.equal(parser.snapshot().pulseFailure,undefined);
  for(let i=0;i<marker.length;i+=5)err.push(marker.slice(i,i+5));
  err.push('\r\nBF107_PULSE_IDENTITY_FAIL exceptions assertion 18\n');
  err.end();
  out.push(cleanup+'\n'+report());out.end();
  const result=parser.snapshot();
  assert.equal(result.pass,false);
  assert.deepEqual(result.pulseFailure,expected);
  assert.equal(JSON.stringify(result).includes('private-canary'),false);
  result.pulseFailure.stage='private-canary';
  assert.deepEqual(parser.snapshot().pulseFailure,expected);
});

test('calendar failure diagnostics cannot be substituted into the identity gate',()=>{
  const parser=createBrowserEvidence('pulse-calendar',build);
  const err=parser.stream('stderr');
  err.push('BF107_PULSE_IDENTITY_FAIL range-30 assertion 9\n');
  err.push('BF107_PULSE_CALENDAR_FAIL calendar-recovery readiness-timeout 17');
  err.end();
  assert.deepEqual(parser.snapshot().pulseFailure,{stage:'calendar-recovery',code:'readiness-timeout',checks:17});
  assert.equal(parser.snapshot().pass,false);
});
