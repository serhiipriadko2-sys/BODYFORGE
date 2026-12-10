import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { createHash, webcrypto } from 'node:crypto';
import * as helpers from './resilience-login-receipt.mjs';
const { resilienceLoginReceiptExpression, installResilienceQuotaFault } = helpers;

const key = 'bodyforge:pilot:v1';
const dbName = 'bodyforge:legacy-profile-revision:v1';
function fixture(coins, { stale = false, busy = false, absent = false, changeBackup = false, loginDay = coins === 70 ? null : "2026-01-02" } = {}) {
  const snapshot = {
    primary: JSON.stringify({ coins, game: { created: true, muscles: { arms: 1 },
      outfit: 'ember', lastLoginDay: loginDay } }),
    backup: 'synthetic-preimage',
    epoch: 'synthetic-epoch',
  };
  const values = new Map([[key, snapshot.primary], [key + ':backup', snapshot.backup],
    [key + ':epoch', snapshot.epoch]]);
  const receipt = createHash('sha256').update(JSON.stringify(stale ?
    { ...snapshot, backup: 'older-preimage' } : snapshot)).digest('hex');
  let opened = 0, closed = 0, writes = 0;
  const context = {
    TextEncoder, setTimeout, clearTimeout, performance, crypto: webcrypto,
    localStorage: { getItem: k => values.get(k) ?? null,
      setItem() { writes++; throw Error('evidence must be read-only'); } },
    navigator: { locks: { async request(name, options, callback) {
      assert.equal(name, key + ':write');
      assert.equal(options.ifAvailable, true);
      return callback(busy ? null : { name });
    } } },
    indexedDB: {
      async databases() { return absent ? [] : [{ name: dbName }]; },
      open(name, version) {
        assert.equal(name, dbName); assert.equal(version, 1); opened++;
        const req = {};
        queueMicrotask(() => {
          req.result = { close() { closed++; }, transaction(store, mode) {
            assert.equal(store, 'revision'); assert.equal(mode, 'readonly');
            const tx = { objectStore() { return { get() {
              queueMicrotask(() => {
                if (changeBackup) values.set(key + ':backup', 'other-preimage');
                tx.oncomplete();
              });
              return { result: receipt };
            } }; } };
            return tx;
          } };
          req.onsuccess();
        });
        return req;
      },
    },
  };
  return { context, counts: () => ({ opened, closed, writes }) };
}
for (const coins of [70, 80, 90]) {
  test('login fixture ' + coins + ' requires exact settled receipt, not just primary balance', async () => {
    for (const [options, expected] of [[{}, true], [{ stale: true }, false],
      [{ busy: true }, false], [{ absent: true }, false], [{ changeBackup: true }, false]]) {
      const f = fixture(coins, options);
      // The former raw-balance check accepts every case, including stale receipt.
      assert.equal(JSON.parse(f.context.localStorage.getItem(key)).coins, coins);
      assert.equal(await vm.runInNewContext(resilienceLoginReceiptExpression(coins), f.context), expected);
      const counts = f.counts();
      assert.equal(counts.writes, 0);
      assert.equal(counts.closed, counts.opened);
      if (options.busy || options.absent) assert.equal(counts.opened, 0);
    }
  });
}
test('invalid expected balance is refused and wrong settled balance never passes', async () => {
  assert.throws(() => resilienceLoginReceiptExpression(71));
  const f = fixture(80);
  assert.equal(await vm.runInNewContext(resilienceLoginReceiptExpression(90), f.context), false);
  assert.deepEqual(f.counts(), { opened: 0, closed: 0, writes: 0 });
});

test('unclaimed 70-coin fixture refuses a claimed or malformed login state', async () => {
  const claimed = fixture(70, { loginDay: '2026-01-02' });
  assert.equal(await vm.runInNewContext(resilienceLoginReceiptExpression(70), claimed.context), false);
  assert.equal(claimed.counts().opened, 0);
  const malformed = fixture(70, { loginDay: false });
  assert.equal(await vm.runInNewContext(resilienceLoginReceiptExpression(70), malformed.context), false);
  assert.equal(malformed.counts().opened, 0);
});
test('quota fault fixture counts only failed wallet writes and restores normal writes when disabled', () => {
  const values = new Map(), writes = [];
  class Storage {
    setItem(key, value) { writes.push(key); values.set(key, value); }
  }
  const window = {}, localStorage = new Storage();
  const context = { Storage, DOMException, window, localStorage };
  vm.runInNewContext('(' + installResilienceQuotaFault.toString() + ')()', context);
  localStorage.setItem(key, 'previous');
  assert.equal(window.__bfQuotaWalletFaults, 0);
  window.__failWrite = true;
  for (const k of [key, key + ':backup', 'unrelated']) {
    assert.throws(() => localStorage.setItem(k, 'blocked'), { name: 'QuotaExceededError' });
  }
  assert.equal(window.__bfQuotaWalletFaults, 2);
  assert.equal(values.get(key), 'previous');
  assert.deepEqual(writes, [key]);
  window.__failWrite = false;
  localStorage.setItem(key, 'recovered');
  assert.equal(values.get(key), 'recovered');
  assert.equal(window.__bfQuotaWalletFaults, 2);
});
