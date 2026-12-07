// Requires a loopback hybrid QA server serving the exact compiled app to document navigations.
process.argv.push('--recovered-ui');
await import('./reserved-finalization-e2e.mjs');
