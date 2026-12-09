// Read-only gate for the synthetic fighter used by resilience-e2e.
import { inspectMobileWallet } from './mobile-wallet-evidence.mjs';

export function resilienceLoginReceiptExpression(coins) {
  if (coins !== 70 && coins !== 80 && coins !== 90) throw Error('Unexpected resilience login fixture balance');
  const expected = { coins, arms: 1, outfit: 'ember', loginClaimed: coins !== 70 };
  return '(' + inspectMobileWallet.toString() + ')(' + JSON.stringify(expected) +
    ').then(status => status === "settled")';
}

// The fault is injected only after the disposable document has loaded its
// fixture. Counting the failed wallet setItem proves we actually exercised
// quota handling, rather than a failure in the earlier authority/IDB gate.
export function installResilienceQuotaFault() {
  const set = Storage.prototype.setItem;
  window.__failWrite = false;
  window.__bfQuotaWalletFaults = 0;
  Storage.prototype.setItem = function(key, value) {
    if (window.__failWrite) {
      if (key === 'bodyforge:pilot:v1' || key === 'bodyforge:pilot:v1:backup') {
        window.__bfQuotaWalletFaults++;
      }
      throw new DOMException('full', 'QuotaExceededError');
    }
    return set.call(this, key, value);
  };
}
