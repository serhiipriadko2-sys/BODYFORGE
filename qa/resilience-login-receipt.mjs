// Read-only gate for the synthetic fighter used by resilience-e2e.
import { inspectMobileWallet } from './mobile-wallet-evidence.mjs';

export function resilienceLoginReceiptExpression(coins) {
  if (coins !== 80 && coins !== 90) throw Error('Unexpected resilience login fixture balance');
  const expected = { coins, arms: 1, outfit: 'ember' };
  return '(' + inspectMobileWallet.toString() + ')(' + JSON.stringify(expected) +
    ').then(status => status === "settled")';
}
