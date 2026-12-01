# BF-102 - Legacy cross-renderer freshness comparator

Date: 2026-12-01
Status: OPEN / PRODUCT_COUNTEREXAMPLE_CONFIRMED / candidate comparison scoped PASS.
Workspace: G:/github/BODYFORGE
HEAD observed: 3941ea8d8e2f90cd14290201d7a16056059f425a
No commit, push, publication, installation, or player-data access.

## Context and hypothesis

The existing exclusive profile Web Lock serializes cooperating callbacks. It does not establish a fresh localStorage view in a different renderer. The recovery-file batch already recorded an uninstrumented ordinary-multitab failure: winner 110 coins, stale writer 900 coins, both saved, stale renderer observed 100. A subsequent ordinary run passed. Preserve both observations; do not infer a failure frequency.

Sources: WHATWG HTML, Web Storage (https://html.spec.whatwg.org/dev/webstorage.html); MDN Web Locks API (https://developer.mozilla.org/en-US/docs/Web/API/Web_Locks_API). The product counterexample is independently grounded in local browser evidence, not in documentation alone.

## Implemented QA

Two independent executable scratch probes were created in .bodyforge-qa/bf102-legacy-freshness-probe-20261201/. They use current actual Vite-served production library modules, both writers calling withLegacyProfileWriteLock, an independently verified disposable Chrome profile, and a private loopback-only Vite server without HMR/config/env loading. No product source changes; no new dependencies. The second probe adds the actual packed V3 store and saveTransactionalProfile as a comparison, not a production migration.

The fault replaces getItem observations of the synthetic primary and backup in one disposable renderer with the pre-winner values until that renderer writes each corresponding key. It does not mock the lock or the save implementation, nor replace actual localStorage writes. It models the observed historical failure mechanism; it is not a measurement of native browser staleness probability.

## Results

Commands from the workspace:
- node --check .bodyforge-qa/bf102-legacy-freshness-probe-20261201/freshness-probe.mjs : exit 0.
- node .bodyforge-qa/bf102-legacy-freshness-probe-20261201/freshness-probe.mjs : exit 16, deliberate product counterexample, 8 assertions.
- node --check .bodyforge-qa/bf102-legacy-freshness-probe-20261201/freshness-comparator.mjs : exit 0.
- node .bodyforge-qa/bf102-legacy-freshness-probe-20261201/freshness-comparator.mjs : exit 16, deliberate legacy failure, 14 assertions.

| Case | First write | Stale writer | Fresh readback coins | Backup coins |
|---|---|---|---:|---:|
| Ordinary legacy (both runs) | saved | conflict | 110 | 100 |
| Legacy stale read injection (both runs) | saved | saved | 900 | 100 |
| Packed transactional V3 isolated comparator | committed | conflict | 110 | 100 |

In both injected legacy runs: six stale reads; two writes (backup and primary); winning bytes lost. In V3: same initial balance, stale expected revision rejected; fresh reader observed exact winning snapshot; legacy bytes unchanged; zero legacy wallet reads/writes by the instrumented losing client. Scope: one browser and synthetic fixture, sequential stale expected-revision conflict. Not proof against every crash, arbitrary old clients, stale source at migration, or production/Android origin behavior.

Both probes checked selected source hashes before and after; both owned Chrome cleanups PASS (zero remaining), both owned Vite servers closed. The natural and fault runs are not independent population samples. No production build claim from scratch Vite probes.

## Integration boundary and next acceptance

Keep the existing packed V3 transactional authority as the preferred candidate. Do not invent a second durable wallet authority, equate a sleep/read retry with correctness, automatically retire a real legacy wallet, or broaden the current local-only migration allowlist without a reviewed ADR and synthetic/field acceptance.

Production BF-102 remains open: require stale-read fault refusal before any primary/backup mutation, including migration freshness; exact winner and settled history readback; crash/abort/partial-write/restore cases; old-client and storage compatibility boundaries. The experimental comparator alone cannot authorize production cutover.

Separate parallel offline-authority batch was still under verification during these probes. Its observed combined full unit result: 178 files, 1698 passed, 1 skipped; build/bundle passed. The first 318-check browser pass was followed by an activation-click failure and a subsequent 318-check replay pass. Do not claim final combined closure while that batch's repeat/receipt remains outstanding. Do not edit its source inventory during the run.

## Evidence inventory

Relative to .bodyforge-qa/bf102-legacy-freshness-probe-20261201/. Hashes are over actual file bytes.

| File | Bytes | SHA-256 |
|---|---:|---|
| freshness-probe.mjs | 10522 | 8035d3999dfffde4584e9bc47565a4eb2787eece6c4a6f2295e9c4c8c9777d16 |
| probe.log | 4306 | d7790284e5cd094816f722369ef022a556d42fd6b35f9ced12ae9d055ecc2876 |
| freshness-comparator.mjs | 13988 | 42fcb835fe3294effae8caf4e140546fd0fbc916f102efc02a89ae7824290d0e |
| comparator.log | 5612 | bc557766c75d8f9151f39ec22f3db731dcdf8644a452ce459f4a864375c7a3a8 |
