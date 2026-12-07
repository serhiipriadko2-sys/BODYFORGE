// Reuse the complete isolated recovery fixture, then activate and exercise gameplay.
process.argv.push('--activate-recovered');
await import('./reserved-finalization-e2e.mjs');
