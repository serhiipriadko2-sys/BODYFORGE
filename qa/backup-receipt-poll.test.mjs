import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

// Execute the actual polling and acceptance code without importing the browser
// launcher. Model a transient unavailable lock on the probe AFTER a valid receipt.
const source = fs.readFileSync(new URL('./backup-help-e2e.mjs', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const pollStart = source.indexOf('async function until(');
const pollEnd = source.indexOf('\nconst shortcut=', pollStart);
const gateStart = source.indexOf("  stage='create-receipt';");
const gateEnd = source.indexOf('\n}\nasync function focusShortcut', gateStart);
assert.ok(pollStart >= 0 && pollEnd > pollStart && gateStart >= 0 && gateEnd > gateStart);
const code = `(async()=>{${source.slice(pollStart, pollEnd)}\n${source.slice(gateStart, gateEnd)}\n})()`;
function execute(answers) {
  let calls = 0, accepted = 0, time = 0;
  const promise = vm.runInNewContext(code, {
    stage: '', Date: { now: () => time },
    pause: async ms => { time += ms; },
    verifyCreatedReceipt: function verifyCreatedReceipt() { return false; },
    js: async (_expression, awaitPromise) => {
      assert.equal(awaitPromise, true, 'receipt promise must settle before acceptance');
      const answer = answers[calls++];
      if (answer instanceof Error) throw answer;
      return answer ?? false;
    },
    check: (value, label) => { assert.equal(value, true, label); accepted++; },
  });
  return { promise, observed: () => ({ calls, accepted }) };
}

test('accepts the verified receipt observation without racing a second lock probe', async () => {
  const run = execute([true, false]);
  await run.promise;
  assert.deepEqual(run.observed(), { calls: 1, accepted: 1 });
});
test('waits through unavailable probes, then asserts the same successful observation', async () => {
  const run = execute([false, false, true, new Error('must not probe again')]);
  await run.promise;
  assert.deepEqual(run.observed(), { calls: 3, accepted: 1 });
});
test('no successful receipt remains a bounded failure, not a pass', async () => {
  const run = execute([]);
  await assert.rejects(run.promise, error => error.code === 'QA_READINESS_TIMEOUT');
  assert.equal(run.observed().accepted, 0);
  assert.ok(run.observed().calls > 0 && run.observed().calls <= 200);
});
test('a rejected receipt probe remains a failure and is never retried into success', async () => {
  const failure = new Error('controlled protocol failure'), run = execute([failure, true]);
  await assert.rejects(run.promise, error => error === failure);
  assert.deepEqual(run.observed(), { calls: 1, accepted: 0 });
});
