# BF-102 - Recovery seal observation stability, integrated rebase

Date: 2026-12-01
Status: IMPLEMENTED_LOCAL / VERIFIED_LOCAL_SCOPED. BF-102 and overall commercial release remain OPEN.
Workspace: G:/github/BODYFORGE
HEAD at intake: 5b4f2f86cf3f20ebec3dc0f90e93dac01194ca81
Evidence directory: .bodyforge-qa/bf102-anchor-stability-rebase-20261201/
Predecessor: docs/audits/BF_102_RESERVED_FINALIZATION_20261201/RECEIPT.md
Prior candidate: .bodyforge-qa/bf102-fenced-writer-coordinator-20261201/RECEIPT.md

## Implementation

Rebased the prior tested binding patch onto the new finalization implementation. Three independent synthetic faults reproduced on the actual original module: caller retirement binding mutation during the second read, reuse of a mutable snapshot during the second read, and reuse/mutation of the first observation during asynchronous digest work. The exact inspected file can no longer be confused with those mutable references. Freeze a scalar binding copy before the first await; normalize and retain the actual first revision and rows before inspection; compare the final read directly with the inspected immutable checkpoint; issue using the pinned binding. No storage schema, economics, authority transitions, finalization states, public routes or player data changed.

Permanent regression file adds three negative cases and a stable positive control. All 593 predecessor paths matched at intake; a later guarded integration attempt detected three concurrent release-gate edits and refused before writing. A fresh scoped pre-write check established that only qa/release-gate-diagnostics.mjs, qa/release-gate-diagnostics.test.mjs and qa/release-gates.mjs had drifted. Preserved these exact independent changes and froze a fresh 593-path intake. Applied only the rebased, pretested candidate and the new test file. No overlapping QA process was observed at the write gate. Existing changes and Git history retained.

| Path | Before SHA-256 | After SHA-256 | Bytes |
|---|---|---|---:|
| src/lib/profileRecoveryAnchor.ts | 967d4bda69f0c91d46870ff71b130a4515d65377f3a1bfa47df5e08e1637e5b0 | c94736050952ed2ab8ea3818f41d17b40f18146a22c70e7b87ce6806ea946775 | 10128 |
| src/lib/profileRecoveryAnchorBinding.test.ts | NEW | f3be49c17b3710f82613fffb271349438b3bb211fa6ca94d1a3786840506233b | 4942 |

Rollback, only if explicitly selected: after checking both current hashes, restore the exact profileRecoveryAnchor.ts.before and remove the newly added test file. Do not reset/clean the tree, downgrade a database or access player data. Rollback reintroduces the identified validation weaknesses.

## Verification

- RED on current preimage: 3 failed / 1 passed, exit 1. The first PowerShell red command ended early on native stderr because ErrorActionPreference was Stop; retained red.log and reran to obtain complete red-complete.log. Candidate GREEN: 15/15 across three test files, exit 0.
- Integrated focused Vitest: 6/6 files, 32/32 passed, exit 0.
- Full Vitest: 188/188 files, 1761 passed, 1 skipped, 0 failed, 197.22 seconds, exit 0. The skipped case is the opt-in bounded shoulder collision sweep controlled by BODYFORGE_QA_SHOULDER_COLLISION_SWEEP, not a skipped recovery check. This extended 3D scenario was not executed.
- npm run build and qa:bundle exit 0, git diff --check exit 0. Existing >500 kB Avatar3D chunk warning (845.34 kB minified) and LF/CRLF warnings remain. Main entry 367602 bytes, gzip 113207 in bundle script, camera chunk 154285. Entry reduction 26% relative to historical 496761-byte baseline, not attributable to this patch. Production dist manifest unchanged versus predecessor. PowerShell printed npm notices on stderr; actual command exits and PASS markers verified.
- Release evidence parser: node --test qa/release-gate-diagnostics.test.mjs, 35/35 passed, exit 0 (tests the preserved parallel release-gate edits, not full release suite).
- New integrated browser fault experiment: 24/24 assertions, exit 0, actual IndexedDB, three faults independently blocked/pinned, no anchor creation; only deliberate synthetic wallet update. Same 594 source hashes before/after, owned Chrome cleanup and owned Vite shutdown verified.
- Six permanent isolated browser regressions: recovery anchor 59, writer version fence 80, protected writer 123, protected controller 90, reserved stage/binding 119, reserved finalization 93 = 564 assertions, all exit 0. Actual browser storage and cooperating Web Locks where reported, owned cleanup, per-run source freeze.
- Independent finalization fault harness replay on new exact snapshot: 114 assertions PASS. Cancellation after marker write, late legacy-core drift and lost commit acknowledgement, concurrent read-only resume. No gameplay admission. This overlaps previous finalization tests; do not treat as independent population samples.
- Exact-byte production preview: official same-origin cutover 318 and independent anchor presence 120 assertions PASS; exit 0. Source/artifact freeze PASS, two identical compiled cutover inventories, owned cleanup verified. All browser checks in this batch: 24 + 564 + 114 + 318 + 120 = 1140 assertions. Not independent samples or field reliability statistics.
- VS Code actual integrated source window title observed. No player wallet opened; all browser profiles/data created and owned by test harnesses.

## Boundaries

The patch is verified within its exact scope. The next dependency is explicit protected gameplay admission of the finalized generation, with live retirement/core/worker verification and a generation-specific fresh checkpoint policy. A separate admission-evidence directory was observed during QA; no assumption that admission was implemented or complete. Historical pure-legacy stale-read counterexample remains open. Full commercial release matrix, physical Android/camera, whole-origin loss, OS/power-loss persistence and full offline-training not certified. No actual player migration, recovery activation, APK, commit, push or deployment by this batch. Strict IndexedDB transaction durability and cooperative Web Locks are mechanisms, not cross-database atomicity guarantees.

References: https://www.w3.org/TR/IndexedDB-3/ (transaction durability, completion and abort); https://www.w3.org/TR/web-locks/ (cooperative exclusive lock).

## Artifact identity and evidence inventory

| Artifact | Files | Bytes | SHA-256 |
|---|---:|---:|---|
| source-final.json | 594 | 40290728 | 4430c4819ccdb516bac9efa2862728dd1c11384a7876859d225ca152e9c36309 |
| dist-manifest.json | 95 | 36173305 | c0b9c67c514bc31bd6b7d0f9470eca425eaf767371cf0f30d246d1db9bcf3fa3 |
| cutover-manifest.json | 82 | 36101477 | 06588c687ecd0e746642aeb09eea129ef62294626489539098c31a73ed9a8aa3 |

Evidence files relative to the evidence directory (actual bytes):

| File | Bytes | SHA-256 |
|---|---:|---|
| anchorCandidate.ts | 10200 | d3c101d80d5fa979db0e379e70656f79e23ae21840187955fb5c13f998c989db |
| anchor-presence-green.log | 1097 | 6f305dd6086bcf8b90f378b37ba732977645bf9aaf8589bddebfc232f001a54f |
| binding-race.test.ts | 5026 | ddbfcbcbdb919b21ef55bca101b72450dfd35be0b43746a3f9f64b8d84c49684 |
| binding-stability-browser.log | 396 | d670a9ac1b7db1e1722346f3177c7be175f7645b34bbeee34545218f719bac58 |
| binding-stability-browser.mjs | 13196 | 510277e1d6241e94e67d720ebeb7b2e100b28f3c8bcd32f51b5be929f0774d12 |
| browser-regression-status.txt | 388 | a70c7285dee19487de48e3ab47764ee74efbd58fc7cd7763ccf346a66c28556a |
| browser-runner.log | 984 | ca572d2051f9b446586da9fd4406f5a6b9b59584c0acb6f203dc295b455a3638 |
| browser-status.txt | 78 | dde13efca41ec1cf5f2611f2d3288786f0f4ab0f1e48308c21bb8d80ff37b22e |
| build.log | 9432 | a2a5aaa1372786755447dcad8234d23563c590bb1a8eef2acaeec15eb139c722 |
| bundle.log | 1432 | 973078e731d97f4d785f32de62321883b281c8057d48e012879d8cd9e9447745 |
| candidate.config.mjs | 390 | bad8faec806a72968efe01c3dcbd8ce7ab13d83dda1c502a908aa3ade4776959 |
| candidate.test.ts | 5008 | 22b36d80ca4c5558eac60a83023370d2213ff7b9080cc43d3b8de03cb5b1e1c7 |
| cutover-green.log | 2052 | 03105f3c3aa90c6f5af5cba07ad7aac3cafef88e940b8d253c08cdd4f260c75f |
| cutover-manifest.json | 10883 | 06588c687ecd0e746642aeb09eea129ef62294626489539098c31a73ed9a8aa3 |
| dist-manifest.json | 12608 | c0b9c67c514bc31bd6b7d0f9470eca425eaf767371cf0f30d246d1db9bcf3fa3 |
| focused.log | 1154 | 02a179db23fb15603bc3aac421ed23144a748f7729e1361e2243bd2924a9ea0c |
| green.log | 994 | 2e0b09eaa8cfc7003c8866bff1ee6af90d91fed79e1d550de69bc1c79c8c6f90 |
| independent-finalization.log | 701 | 07780453604c58767d6cf66af2eea294b58cdd6102cad377f11526af5e036b9c |
| independent-finalization-e2e.mjs | 30889 | 1c92c9872bd47e26bf4c3412397eba0e5aa76a22e8e772b8034c05565a67fb7d |
| independent-finalization-runner.log | 1594 | ef0adb8f6dfafbf7eec3ec07c9d0258b371ef28ff19ef61ed7a979fc2714fece |
| production-browser-runner.log | 1140 | e28d37d2399f96b49034396083d7fd1e8a62f48e86822b3ae0434bde6a103021 |
| profileRecoveryAnchor.test.ts | 5876 | a509eb200c6920abeeb3051b7d9efb7135c065d038689d3306785d5515628884 |
| profileRecoveryAnchor.ts.before | 9702 | 967d4bda69f0c91d46870ff71b130a4515d65377f3a1bfa47df5e08e1637e5b0 |
| profileRecoveryAnchor.ts.candidate | 10128 | c94736050952ed2ab8ea3818f41d17b40f18146a22c70e7b87ce6806ea946775 |
| profileRecoveryAnchorBinding.test.ts.candidate | 4942 | f3be49c17b3710f82613fffb271349438b3bb211fa6ca94d1a3786840506233b |
| profileRecoveryAnchorLineage.test.ts | 1753 | 62f535fa3725ef06012667d7b287ac419d38981a45f6d334f55843b2ba2fe30f |
| protected-controller-e2e.log | 520 | 1844b98c72bcc171176e30d1729f7d9a861bbccf63c027685bb513515a724716 |
| protected-controller-e2e-runner.log | 1232 | 63ab2183c112a211161671c5c2f57a5e91ec32d6c2ea5ebfb567cd78cd312686 |
| protected-writer-e2e.log | 577 | 22ab352ae248abe719cd5844f5ca93a6aaf6da97ad697c8c377863261b86f090 |
| protected-writer-e2e-runner.log | 1346 | c412abb6839eaed5582ed4a9da82e066c19488c557713c1d95ab2a48d3505e5f |
| qa-status.txt | 166 | a0c870ac57e8a14cf8e84ba8ad53ad811ffa5940abd99dced4e458b83c329718 |
| recovery-anchor-e2e.log | 561 | c6d82169ca441979e4b53bc6a5a3288b2426ad9b53d63e70ba4ddb503d6a30d4 |
| recovery-anchor-e2e-runner.log | 1314 | 0bf87f8c2de86d4b0e5dc684bd1b3cd4f447632ebf645f894e3c8a5d94b70bff |
| red.log | 1062 | 24d28353d0b09710b1c89c46bf471583de8f508404a4f3bd9912dd4bab14dd38 |
| red-complete.log | 12674 | 805ead527532e18388e1ca2a19296d3909a02769b6cc02dadeadaf37a0d4cff2 |
| release-parser.log | 7116 | d25ec39e84a02df5f96f8ba984d7db8edd77c879b67f6aa97c51b4a0790ebf43 |
| reserved-finalization-e2e.log | 585 | 7ec4cc4e352f36382b7c170c313c1532261b0cc7d0fb48788b08e30df2ebc9b1 |
| reserved-finalization-e2e-runner.log | 1362 | 8ea891063c691f4a74a7423db7d8581b98ecc2282f9990669e24677d4bba410a |
| reserved-recovery-stage-e2e.log | 600 | c49212dc25ee58dc9d771b6138ed2468917683b5215d705de4c237a2d7585631 |
| reserved-recovery-stage-e2e-runner.log | 1392 | f3e2d4ffe63b829daf490cb579d53698e2589fbb6cad908a428f31cd1d7a8ec6 |
| run-binding-stability-browser.mjs | 2260 | 522513fe53ebe21b9add4e95d9acde5c50b8e2fced187ef32a65344881af328c |
| run-final-browser.mjs | 2454 | e05b00bc6b647ef968f5f86f29c4560825d23b6739db0cde6aacc0796bdddf2d |
| run-independent-finalization.mjs | 2603 | d9d26bc1c61cb306a57750ba6af55c5329e5bd7a9ffa7db9f97cc06661fdf86c |
| run-production-browser.mjs | 8348 | b0e1d0231a0e5c3ca39041d1c7c454a0f6ddb9ad21354d6f5246549c82eb80cd |
| source-final.json | 78537 | 4430c4819ccdb516bac9efa2862728dd1c11384a7876859d225ca152e9c36309 |
| source-intake.json | 78391 | caffdb6e5b29bac5b11c98d4157e4e086c04b020e919fc4a073a9f81d598032e |
| unit-full.log | 116818 | bf0921ada06940dc743b8420f9a9b55e1fa36d7f2d881667b358349f296eaafd |
| vitest.config.mjs | 214 | 1159c9f4c3cbb9ce05dfba6c4c8d2c8af10360fca8c4c39628c499fcf93a359e |
| writer-version-fence-e2e.log | 549 | d8d4e9e2639ffef61b10850fca67e94c2bd78c19292bb5ea3bda834ea6e0d657 |
| writer-version-fence-e2e-runner.log | 1290 | f019b1962d2b8b9e93a37f5b6720ce0d47b3d0032fd955580a20206ff6b1b2ed |
