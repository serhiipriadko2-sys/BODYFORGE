# BF-005 / BF-702 - Required browser release gates

Date: 2026-11-28
Status: IMPLEMENTED / TESTED_LOCAL_PINNED (not committed, not deployed, not field-verified)
Base HEAD: 4076980764e7ff25d9b04e45512c69246f20c280

## Change and reason

Added mandatory tower-fixture unit, finish-save, settings-recovery and exercise-catalog gates to the existing release runner. All earlier gates retained. Browser evidence is bounded, line-framed, stream-specific and fail-closed: distinct owned launches, exact verified cleanup counts, ordered cases, single completion reports, minimum assertion counts, settings viewport coverage and three exact optional-module fault receipts. No new dependency or application-feature change.

The first full run failed at synthetic-settings-recovery (exit 12; release exit 1), after 31 passing checks. Diagnostic reproduction observed a rejected module preload followed by a successful second request (HTTP 200) after interception had already been disabled. This was an injection-harness defect, not an established app defect. The repaired test keeps interception active until fallback/recovery navigation is verified; every accepted request must have network failure evidence and no successful response. It bounds requests and rejects unmatched evidence.

The revised parser requires all three network fault proofs. Both test revisions have retained RED and GREEN logs. Targeted green observations: production settings 64, development settings 63, production catalog 52; all owned browser cleanups verified. Each actual targeted module fault had one rejected request. The multi-request handling was not independently observed in a passing browser run. Screenshots are evidence captures, not a visual-art verdict.

## Final full run

Command: node qa/release-gates.mjs (disposable snapshot; existing local JDK supplied to child JAVA_HOME only).
Source manifest SHA256: c9bdd055170ab6d48c584ea6392d5e386fd7d82841a8acf00199d410a2a046d4
Source files: 488; dependency files: 8705; distribution files: 80.
Entry SHA256: bc6b2c87622ebe7388aca024d4d55e3afb197f7518a7c86d1ff07b4c73ed2ead
Result: 35/35 gates PASS; process exit 0; final status tested-local; no mobile replay required.

| Gate | Exit | Result |
| --- | ---: | --- |
| resource-unit | 0 | PASS |
| artifact-unit | 0 | PASS |
| offline-worker-build-unit | 0 | PASS |
| third-party-notices-unit | 0 | PASS |
| third-party-notices | 0 | PASS |
| owned-browser-unit | 0 | PASS |
| tower-fixture-unit | 0 | PASS |
| native-policy-unit | 0 | PASS |
| native-policy | 0 | PASS |
| offline-runtime-unit | 0 | PASS |
| offline-model-unit | 0 | PASS |
| pose-egress-unit | 0 | PASS |
| offline-runtime-pins | 0 | PASS |
| field-metrics-unit | 0 | PASS |
| offline-worker-shell-browser | 0 | PASS |
| owned-browser-recovery | 0 | PASS |
| unit | 0 | PASS |
| types | 0 | PASS |
| artifact | 0 | PASS |
| offline-worker-artifact | 0 | PASS |
| bundle | 0 | PASS |
| pwa-install | 0 | PASS |
| private-path-fixtures | 0 | PASS |
| preview | 0 | PASS |
| privacy | 0 | PASS |
| pose-egress-browser | 0 | PASS |
| synthetic-screen-ownership | 0 | PASS |
| synthetic-screen-content | 0 | PASS |
| synthetic-backup-help | 0 | PASS |
| synthetic-tower | 0 | PASS |
| synthetic-finish-save | 0 | PASS |
| synthetic-settings-recovery | 0 | PASS |
| synthetic-exercise-catalog | 0 | PASS |
| synthetic-mobile | 0 | PASS |
| read-back | 0 | PASS |

New production browser assertions: finish-save 49 (three cases, 3/3 owned browser cleanups); settings 64 (three fault proofs, 1/1 cleanup); catalog 52 (1/1 cleanup). Total 165 assertions across those three gates, not a count of the complete unit suite. Full unit suite and type check exited 0; dedicated diagnostic unit suite on the live files: 15 passed, 0 failed.

## Promoted working files

| File | Bytes | Before SHA256 | After SHA256 |
| --- | ---: | --- | --- |
| qa/release-gates.mjs | 15096 | e84ea13698367a7d91c779bd0d13952a87e561ef76515c8c9c09119bee2be6d7 | 2f1b34b4074e6b6e57971255dbd8cd67cbe4f5dc4f388bdf41e7e9b49cc93527 |
| qa/release-gate-diagnostics.mjs | 10435 | 5a3551fdbc24f8911b5a73a425b358d1cf970b7527cb0ee3c1f6cebe7c1f993c | af04a033395fe3fa5b1617555de9b8c09501812304f18c02f38fe4952a1c3f16 |
| qa/release-gate-diagnostics.test.mjs | 11501 | 691a29e5367106297cdfa193fb09d0c68cf09629fc20589b76a212bf27ea7538 | 06a7ba201b3ac5724e95c7650ddce9e53e0d4965941b5444d26b69dea65dc5c9 |
| qa/settings-recovery-e2e.mjs | 16387 | e29d57585a5fd59b6d10c76c825022c59a4455e4633c58239a57fad5e3250d6d | 339ba2f43e662330d87e6d5fcc7c86c41878d270a0f3ca7e98689d7e6a16eb23 |

All four live hashes re-read; scoped git diff --check passed. Original bytes retained under .bodyforge-qa/bf702-complete-browser-gates-20261128/*.before. To roll back, first confirm the current hash equals the recorded after hash; restore only the matching original bytes. Never overwrite another editor's work.

## Boundary and residual work

The final run reused the same pinned product snapshot as the initial full run with only the four QA changes. Concurrent avatar work was not overwritten. Current scoped tree differs from the tested snapshot in 7 paths:
- qa/local-avatar-foundation-review.ts
- src/components/Avatar3D.tsx
- src/lib/avatarZoneFoundation.ts
- src/lib/muscleZones.ts
- src/lib/zoneAssetPins.ts
- src/lib/regionalFoundationNasalVisibility.test.ts
- src/lib/regionalFoundationNasalVisibility.ts

No claim that this newer full live working tree passed the complete gate. No production deployment, commit/push, APK packaging, real-device field execution, owner save access, global environment changes, or permission escalation. Canon integrity verified (30 files); live memory and external invocation are not verified.

Roadmap BF-702 remains partial overall: clean-commit CI/release candidate and BF-703 field acceptance require separate evidence. Next scope: BF-102 journal/dedup/multitab and BF-104 resilience regression, then integration on the current tree. No future work implied by this receipt.

## Evidence inventory

| Relative path | Bytes | SHA256 |
| --- | ---: | --- |
| .bodyforge-qa/bf702-complete-browser-gates-20261128/promotion-receipt.json | 5138 | e1fced109ee1f8bd5bf661f5a65d54a83592c5c3509568e5c7abc32e7e8d4ae3 |
| .bodyforge-qa/bf702-complete-browser-gates-20261128/release-exit.json | 304 | 79fe27d65b230e4e527489a8cdcdf119f2ce2f465a0dce283203332cc5cbe12c |
| .bodyforge-qa/bf702-complete-browser-gates-20261128/release.stdout.json | 25375 | 69a042a1e7ed333ad95c799d6540330a82314d8e1b343c462075c9ff59513e2a |
| .bodyforge-qa/bf702-complete-browser-gates-20261128/release.stderr.log | 2375 | e8f648caf97bea56105027e58a4d925d871be4e6e232b7db07951d222cb272d0 |
| .bodyforge-qa/bf702-complete-browser-gates-20261128/source-frozen.json | 75881 | 0ab1902eb353a9a02f7674e4c882a0a82de31975c497e019df363d0343279014 |
| .bodyforge-qa/bf702-complete-browser-gates-20261128/source-frozen-after.json | 75881 | 0ab1902eb353a9a02f7674e4c882a0a82de31975c497e019df363d0343279014 |
| .bodyforge-qa/bf702-complete-browser-gates-20261128/dependencies.json | 1571260 | 0fdc382c30cb50bb6ab93096a4ad7c9fbbccc2d007e2e898a17fac69db58604e |
| .bodyforge-qa/bf702-complete-browser-gates-20261128/build-after.json | 12490 | 688bd060e2a855f01c26d2bbf3c73fd40a1a999638ef7cc006c3780c5c5196a1 |
| .bodyforge-qa/bf702-complete-browser-gates-20261128/unit-gates.json | 330 | a4b5f170017f5d97df92c4b745020f71b727c55b398acbfe88235025c4d93f00 |
| .bodyforge-qa/bf702-complete-browser-gates-20261128/red.log | 3816 | 93ab6881f66b9afc59f10823956e64a87abfadb742009cbfa145d60633e1c804 |
| .bodyforge-qa/bf702-complete-browser-gates-20261128/green.log | 1516 | c05c1e8b1073ffbcfea12de933760f990b4a9a7a40338b684cc9e1b9bfe1f18e |
| .bodyforge-qa/bf702-complete-browser-gates-20261128/live-unit.log | 1511 | 9fbe08819b37e50c3f2e35009273104a17c761d5a2cc813aab493e22f7829b7c |
| .bodyforge-qa/bf702-complete-browser-gates-20261128/live-drift.json | 277 | e4cfe3aff15d75ec0e3545d9992bb9f7584314a23fc734f83eac011a6a0a4086 |
| .bodyforge-qa/bf702-required-browser-gates-20261128/release-exit.json | 316 | 10bb826820821701874833c7bfce92fb39e8ac108af4c3abe6d2cd6d3f367e4c |
| .bodyforge-qa/bf702-required-browser-gates-20261128/release.stdout.json | 24567 | b3646b02b49cf180a00dc5162c7bc2f18dbb31ab0edab0e7de2f6a8bb7af4079 |
| .bodyforge-qa/bf702-required-browser-gates-20261128/release.stderr.log | 2210 | 2d9d2e6e2aeb3bf7ff0f7122fe096d77bf4b71baee0f1780d4e9e16ebaa2f7ab |
| .bodyforge-qa/bf702-required-browser-gates-20261128/settings-network-diagnostic.log | 1740 | 3f67dea4a7011695d83b10e2b4194534e8a70c9adf01b71278f45edfb00a082f |
| .bodyforge-qa/bf407-preload-retry-20261128/gates.json | 2342 | 4314385a36ed6fe42571c417ac69c504bd1795ea8f926b187100e75960ff4a5b |
| .bodyforge-qa/bf407-preload-retry-20261128/settings-preview.stdout.log | 5957 | d0b15743f787cb0c2b453a2e54716ce413a23fa8d66b8b7a92606d3a79cd17ab |
| .bodyforge-qa/bf407-preload-retry-20261128/settings-preview.stderr.log | 0 | e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855 |
| .bodyforge-qa/bf407-preload-retry-20261128/catalog-preview.stdout.log | 2147 | 5b964324f00c1dc51a3024c4928069867e5f4be079bf44a4449c0db21a4a0207 |
| .bodyforge-qa/bf407-preload-retry-20261128/catalog-preview.stderr.log | 0 | e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855 |
| .bodyforge-qa/bf407-preload-retry-20261128/settings-dev.stdout.log | 5877 | 5d54e1a1ee0624c348a9efd6e8cd0c9713efc168920e77c2da4e130dce012856 |
| .bodyforge-qa/bf407-preload-retry-20261128/settings-dev.stderr.log | 0 | e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855 |

Technical references: https://nodejs.org/api/child_process.html ; https://chromedevtools.github.io/devtools-protocol/tot/Fetch/ ; https://vite.dev/guide/features .

Delta: required release gates and truthful browser fault evidence. D: final local release, exact manifests, live read-back. Omega: high for the pinned local scope; field/live unknown. Lambda: new source drift, gate failure, or field evidence.
