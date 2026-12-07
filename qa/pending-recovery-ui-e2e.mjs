// Requires the pinned compiled UI shell on the same isolated origin as source fixture setup.
process.argv.push('--pending-recovery-ui');
await import('./reserved-finalization-e2e.mjs');
