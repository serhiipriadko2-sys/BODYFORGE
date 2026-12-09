import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const source = fs.readFileSync(new URL('./mobile-e2e.mjs', import.meta.url), 'utf8');
const readHelper = (start, end) => {
  const offset = source.indexOf(start);
  const boundary = source.indexOf(end, offset);
  assert.ok(offset >= 0 && boundary > offset, start);
  return source.slice(offset, boundary);
};
const helpers = readHelper('async function until(', 'async function read(') +
  readHelper('async function click(', 'async function snapshot(');

function probe(states, loseResponse = false) {
  let commands = 0, clicks = 0;
  const context = {
    console: { log() {} },
    sleep: async () => {},
    async js(expression) {
      const state = states[commands++];
      assert.notEqual(state, undefined, 'unexpected extra CDP command');
      const document = {
        querySelector: () => state && { ...state, click() { clicks++; } },
      };
      const result = vm.runInNewContext(expression, { document });
      if (loseResponse) throw new Error('CDP response lost');
      return result;
    },
  };
  return {
    click: () => vm.runInNewContext(helpers + '\nclick("#fixture")', context),
    counts: () => ({ commands, clicks }),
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
