import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { confirmCreatedReceipt } from './receipt-pair.mjs';

// Execute the actual browser harness acceptance call with the real pair policy.
// A busy lock is not a mismatch; neither a single receipt nor a later mismatch passes.
const source = fs.readFileSync(new URL('./backup-help-e2e.mjs', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const pollStart = source.indexOf('async function until(');
const pollEnd = source.indexOf('\nconst shortcut=', pollStart);
const gateStart = source.indexOf("  stage='create-receipt';");
const gateEnd = source.indexOf('\n}\nasync function focusShortcut', gateStart);
assert.ok(pollStart >= 0 && pollEnd > pollStart && gateStart >= 0 && gateEnd > gateStart);
const code = `(async()=>{${source.slice(pollStart, pollEnd)}\n${source.slice(gateStart, gateEnd)}\n})()`;
function execute(answers, fallback = 'write-busy') {
  let calls = 0, accepted = 0, time = 0;
  const pause = async ms => { time += ms; };
  const promise = vm.runInNewContext(code, {
    stage: '', Date: { now: () => time }, pause,
    verifyCreatedReceipt: function verifyCreatedReceipt() { return 'unsettled'; },
    confirmCreatedReceipt: probe => confirmCreatedReceipt(probe, {
      timeoutMs: 1000, intervalMs: 50, now: () => time, sleep: pause,
    }),
    js: async (_expression, awaitPromise) => {
      assert.equal(awaitPromise, true, 'receipt promise must settle before acceptance');
      time++;
      const answer = answers[calls++] ?? fallback;
      if (answer instanceof Error) throw answer;
      return answer;
    },
    check: (value, label) => { assert.equal(value, true, label); accepted++; },
  });
  return { promise, observed: () => ({ calls, accepted }) };
}

test('requires two settled observations despite intervening lock contention', async () => {
  const run = execute(['settled', 'write-busy', 'settled']);
  await run.promise;
  assert.deepEqual(run.observed(), { calls: 3, accepted: 1 });
});
test('waits for initial settlement then independently confirms it', async () => {
  const run = execute(['unsettled', 'write-busy', 'settled', 'settled']);
  await run.promise;
  assert.deepEqual(run.observed(), { calls: 4, accepted: 1 });
});
test('a mismatch after a first success is not retried into a pass', async () => {
  const run = execute(['settled', 'unsettled', 'settled']);
  await assert.rejects(run.promise, { code: 'ERR_ASSERTION' });
  assert.deepEqual(run.observed(), { calls: 2, accepted: 0 });
});
test('one receipt followed by sustained contention remains a bounded failure', async () => {
  const run = execute(['settled']);
  await assert.rejects(run.promise, { code: 'QA_READINESS_TIMEOUT' });
  assert.equal(run.observed().accepted, 0);
  assert.ok(run.observed().calls > 1 && run.observed().calls <= 21);
});
test('a rejected confirmation is not retried into success', async () => {
  const failure = new Error('controlled protocol failure');
  const run = execute(['settled', failure, 'settled']);
  await assert.rejects(run.promise, error => error === failure);
  assert.deepEqual(run.observed(), { calls: 2, accepted: 0 });
});
test('an unknown truthy probe cannot authorize acceptance', async () => {
  const run = execute([true, 'settled']);
  await assert.rejects(run.promise, /Invalid receipt observation/);
  assert.deepEqual(run.observed(), { calls: 1, accepted: 0 });
});
