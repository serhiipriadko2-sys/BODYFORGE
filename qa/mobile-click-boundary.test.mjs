import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { waitForMobileCondition } from './mobile-cdp.mjs';

const source = fs.readFileSync(new URL('./mobile-e2e.mjs', import.meta.url), 'utf8');
const readHelper = (start, end) => {
  const offset = source.indexOf(start);
  const boundary = source.indexOf(end, offset);
  assert.ok(offset >= 0 && boundary > offset, start);
  return source.slice(offset, boundary);
};
const helpers = readHelper('async function until(', 'async function read(') +
  readHelper('async function click(', 'async function snapshot(');

function probe(states, loseResponse = false, responseDelay = 0) {
  let commands = 0, clicks = 0, time = 0;
  const budgets = [];
  const context = {
    console: { log() {} },
    sleep: async () => {},
    waitForMobileCondition: (probe, label, options) => waitForMobileCondition(probe, label, {
      ...options, now: () => time, pause: async ms => { time += ms; },
    }),
    async js(expression, { timeoutMs } = {}) {
      assert.ok(Number.isInteger(timeoutMs) && timeoutMs > 0 && timeoutMs <= 18000);
      budgets.push(timeoutMs);
      const state = states[commands++];
      assert.notEqual(state, undefined, 'unexpected extra CDP command');
      const document = {
        querySelector: () => state && { ...state, click() { clicks++; } },
      };
      const result = vm.runInNewContext(expression, { document });
      time += responseDelay;
      if (loseResponse) throw new Error('CDP response lost');
      return result;
    },
  };
  return {
    click: () => vm.runInNewContext(helpers + '\nclick("#fixture")', context),
    counts: () => ({ commands, clicks }),
    budgets: () => [...budgets],
  };
}

const ready = { isConnected: true, disabled: false };

test('readiness and click share the same CDP command', async () => {
  const fixture = probe([ready, { ...ready, disabled: true }]);
  await fixture.click();
  assert.deepEqual(fixture.counts(), { commands: 1, clicks: 1 });
});

test('missing, disabled and detached controls leave the action untouched until ready', async () => {
  const fixture = probe([null, { ...ready, disabled: true }, { ...ready, isConnected: false }, ready]);
  await fixture.click();
  assert.deepEqual(fixture.counts(), { commands: 4, clicks: 1 });
});

test('a lost CDP response never redispatches a possibly executed click', async () => {
  const fixture = probe([ready], true);
  await assert.rejects(fixture.click(), /CDP response lost/);
  assert.deepEqual(fixture.counts(), { commands: 1, clicks: 1 });
});

test('a late successful click fails the readiness deadline and never redispatches', async () => {
  const fixture = probe([ready], false, 20000);
  await assert.rejects(fixture.click(), /TIMEOUT enabled #fixture/);
  assert.deepEqual(fixture.counts(), { commands: 1, clicks: 1 });
  assert.deepEqual(fixture.budgets(), [18000]);
});
test('readiness passes the remaining command budget without repeating an executed action', async () => {
  const fixture = probe([null, ready], false, 10000);
  await assert.rejects(fixture.click(), /TIMEOUT enabled #fixture/);
  assert.deepEqual(fixture.counts(), { commands: 2, clicks: 1 });
  assert.deepEqual(fixture.budgets(), [18000, 9850]);
});
