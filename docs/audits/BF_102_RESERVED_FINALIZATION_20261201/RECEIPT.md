# BF-102 - Reserved recovery finalization

Date: 2026-12-01
Status: IMPLEMENTED_LOCAL / VERIFIED_LOCAL_SCOPED. Gameplay admission, BF-102 and overall product release remain OPEN.
Workspace: G:/github/BODYFORGE
ADR: ADR_RESERVED_FINALIZATION.md
Evidence: .bodyforge-qa/bf102-reserved-finalization-20261201/

## Implementation
- Require the inspected original checkpoint, exact reserved anchor and already prepared version-two target. Derive a canonical finalized anchor containing the exact consumed reservation, new generation retirement binding, exact target revision and SHA-256 of the canonical target snapshot.
- Under profile then exclusive journal locking, observe live retirement marker, legacy core, worker inventory, target and anchor. The only possible marker mutation replaces the exact old retirement with the exact derived new retirement; no clearing or blind rollback. Check the target and reservation again before a private single-use version-two anchor CAS, and independently verify the postcondition.
- If the anchor write aborts after the marker moves, retain the exact reservation and new marker. Explicit resume can complete this pair; a concurrent resume reads the one finalized record. A finalized receipt is terminal in the generic anchor transition protocol and cannot authorize recreating a lost target. Both old and new gameplay remain denied in this state, while new-binding diagnostic read/export remains possible.
- Two existing source files changed and three new source/test/QA files added. All 588 other paths from the prior 590-file source inventory preserved. No dependencies, reward formulas, production routes, asset files or owner data modified. No owner migration, APK, deployment or publication.

## Git state
Intake HEAD 64ed7f63cf9ce86428c48e3ee314b6235afa3f77. Final observed HEAD 5b4f2f86cf3f20ebec3dc0f90e93dac01194ca81 is a descendant; an independent commit appeared during QA and included the preceding binding work and intermediate finalization source/test files. This batch did not issue git commit or push. Final source manifest still matched all 593 paths exactly. The final type-corrected unit test, permanent browser test and finalization audit were observed as working-tree changes. No claim that final verified bytes are all committed. No reset, checkout or cleaning was performed.

## Changed source inventory

| Path | Before SHA-256 | After SHA-256 | Bytes |
|---|---|---|---:|
| src/lib/profileRecoveryAnchor.ts | 29756fee3fea95cc16bb77137825a3a4a728948fedeee1e9deed5ddc1aa83d38 | 967d4bda69f0c91d46870ff71b130a4515d65377f3a1bfa47df5e08e1637e5b0 | 9702 |
| src/lib/profileRecoveryAnchorStore.ts | 6b7c5b190563b4f311d7c509218a58660f65fc0d80598e3cf56a2e0f970f33b7 | ec4533b5036d5a0ab2d5674e97678f83e552835df58822da0a85c3e4fd730917 | 39431 |
| src/lib/profileReservedRecoveryFinalization.ts | NEW | ea65860d37cdc2b8e63524588ed856dddf08395cca74a8ad1b63f28d0afa575f | 3330 |
| src/lib/profileReservedRecoveryFinalization.test.ts | NEW | 1bb4c0c7d5097bf8b868b2770c361b1cda148650d3a0a2c94b933aeadab54fc8 | 8380 |
| qa/reserved-finalization-e2e.mjs | NEW | 3c5802dbd478678360eaad05f91340e6cfd4237486423ac77aa7d916b758f906 | 26525 |

Rollback only exact preimages and new files after explicit selection and hash checks; account for intervening Git commit and any other edits. Never downgrade/delete a user's database or automatically roll back an ambiguous marker/anchor transition.

## Verification
- Initial TypeScript check found loss of narrowing in a nested function; corrected by retaining the ready snapshot. Second check found a test-only discriminated-union narrowing error; corrected without changing the product assertions. Both diagnostic logs preserved. Final tsc -b exit 0; empty typecheck-final.log is expected.
- Focused Vitest: 7/7 files, 35/35 tests, five new cases; exit 0. Full npm test -- --maxWorkers=1 --no-file-parallelism: 187/187 files, 1757 passed, 1 skipped, 0 failed, 187.38 seconds; exit 0.
- npm run build and qa:bundle exit 0. Entry 367602 bytes, gzip 113207, camera chunk 154285. Entry-only reduction 26.0% relative to historical baseline 496761 bytes, not a reduction caused by this patch. Existing >500 kB chunk warning remains.
- New permanent reserved finalization Chrome scenario: 93 assertions PASS (repeated after final source/test freeze). Actual IndexedDB, localStorage and Web Locks, disposable synthetic profiles. Paid history, parked preparation and backup bytes exact. Refused staged target, stale file, foreign marker, legacy core drift and unexpected worker inventory; injected marker write failure; actual anchor transaction abort after marker move; old reservation retained; one concurrent finalization and one exact resume; old/new gameplay denied; exact receipt persisted; missing target not recreated. Worker inventory failure in this new scenario is controlled fault injection, not an actual service-worker registration. Earlier compiled cutover regression includes actual worker lifecycle.
- Prior reserved stage/binding 119, controller 90, protected writer 123, version fence 80, original anchor 59. Compiled same-origin cutover 318 and independent anchor presence 120. Eight final scenarios, 1002 browser assertions total (not independent tests). All exit 0, owned cleanup verified, independent compiled cutover inventories identical.
- Exact source freeze before/after final unit/build/bundle/browser; final independently matched inventory of 593 files, 40277731 bytes. Relative paths, duplicates/case-fold collisions and reparse points checked. No credential pattern matches within the five changed files (not repository-wide security audit). git diff --check exit 0.
- The complete commercial release matrix and standalone qa:journal, qa:dedup-recovery and qa:multitab commands were not rerun in this batch. The current patch is not evidence that BF-102 has been closed.

## Artifact identity
SHA-256 of actual manifest bytes / exact entry bytes:
- Source-final.json: 593 files / 40277731 bytes / 7c03fd6b48c00425f93ff6658ddc35d926ffe25ff150bf45d5dfeed198de63bf.
- Distribution: 95 files / 36173305 bytes / c0b9c67c514bc31bd6b7d0f9470eca425eaf767371cf0f30d246d1db9bcf3fa3.
- Entry assets/index-BjiG7fJK.js: 367602 bytes / b9046b7265e909bbaa28c0be88d46fcbe203c6eee319c1f3497e53c48f43fb36.
- Compiled cutover gx2hgR and DxNRey: each 82 files / 36101477 bytes / 06588c687ecd0e746642aeb09eea129ef62294626489539098c31a73ed9a8aa3.
- ADR: 5697 bytes / 8ada38736e633ffef824bd018f67ac9876fa71972cd0b67a69d123f19d0b1ade.

## Remaining boundaries
The finalized generation is not yet admitted for gameplay. Next dependency: explicit protected admission, live retirement/core/worker verification and a generation-specific fresh checkpoint policy, followed by production UI routing and real-device acceptance. The historical pure-legacy stale-read counterexample remains open. Cooperating locks and strict individual database transactions do not establish atomicity across IndexedDB and localStorage or exclude arbitrary historical code. No physical power-loss, whole-origin-loss, physical device/camera, full offline-training, commercial or production readiness claim.

Sources: W3C Indexed Database API 3.0 (https://www.w3.org/TR/IndexedDB-3/) and Web Locks API (https://www.w3.org/TR/web-locks/). These specify mechanisms, not proof of product correctness.

## Evidence inventory
Relative to evidence directory above; all hashes over exact file bytes. Empty final typecheck diagnostic log is expected.


| File | Bytes | SHA-256 |
|---|---:|---|
| anchor-presence-green.log | 1097 | 101edf5a520dedc2e300e23a1812a2f3e155a97a59deb7b5545e3d9908e754ce |
| anchor-regression.log | 561 | 3d28a2c80bc929906c617bb7f543b4178d3d445604980a01d6c1de0dba3e30fb |
| browser-status.txt | 78 | dde13efca41ec1cf5f2611f2d3288786f0f4ab0f1e48308c21bb8d80ff37b22e |
| build.log | 9432 | 840d98931cdc543d466bf837e0b62e41196305b657ead0440b8ba7699d51e9cd |
| bundle.log | 1438 | 17c3ba5788dd296f3a129d343638b7bf96fb593c65a3267962b25067c0c3724a |
| controller-regression.log | 520 | 008e1abe7d0bcbc1524a01854a63782c424ab54ca0996722b2376e5ecbce64f3 |
| cutover-green.log | 2052 | 56c10808843815987b15db23ac0107ac99da6f9ae6b116599f4857d0b093e2fc |
| cutover-manifest.json | 10883 | 06588c687ecd0e746642aeb09eea129ef62294626489539098c31a73ed9a8aa3 |
| dist-manifest.json | 12608 | c0b9c67c514bc31bd6b7d0f9470eca425eaf767371cf0f30d246d1db9bcf3fa3 |
| finalization.test.ts.before-type-fix | 8272 | ba61ec209f0e5a3bf837bf867fa7a70a90427420efc6b25f3742c2e9072b9d08 |
| finalization-browser-01.log | 585 | 2242ed83f0c58a81bc8820e06e97ec5904ba6be83f1f4f10f11e289ed2e98668 |
| finalization-browser-final.log | 585 | 7776c24e73c437c4f5e5a8a50e23ba75ff4b8882a5f41093fd7d548bb26a1609 |
| focused-01.log | 4446 | 266614c245cf3e25819458e393ae193f1926735c2f2fd40ffd611d9f2af3acdb |
| isolated-browser-status.txt | 187 | 3c8e8f8468f66553f9a7b2715a5e6d34fd1bdda98abb7927fd32b0130afd7738 |
| profileRecoveryAnchor.ts.before | 7898 | 29756fee3fea95cc16bb77137825a3a4a728948fedeee1e9deed5ddc1aa83d38 |
| profileRecoveryAnchorStore.ts.before | 32575 | 6b7c5b190563b4f311d7c509218a58660f65fc0d80598e3cf56a2e0f970f33b7 |
| qa-status.txt | 101 | b53ea6e276cff19ab197b016df09cb062a80568efc937e67f80633c480a8323d |
| run-final-browser.mjs | 2454 | e05b00bc6b647ef968f5f86f29c4560825d23b6739db0cde6aacc0796bdddf2d |
| run-finalization-browser.mjs | 2455 | 518ab44f9da97ca0314d1b175989d1c90d544627680ab51f42503b0f96784d71 |
| run-production-browser.mjs | 8348 | 78788326a440feb5139b1b5e6c35a6e11133fffbe4984c2bfcbb78f733418621 |
| source-before.json | 78391 | 3e10decbb769e7662a34e9da44d3ea57ef58aae825e50d18db8d919c982398ad |
| source-final.json | 78391 | 7c03fd6b48c00425f93ff6658ddc35d926ffe25ff150bf45d5dfeed198de63bf |
| stage-regression.log | 600 | 825866a8da96000cd8245a58b5f99cdb0ca77ec7cc176fa6325a67c6bd12aad9 |
| typecheck.log | 742 | cf7fc1cff6965db608854e6038f080b1d49b242aed90f35ddac317c0e622c9a8 |
| typecheck-final.log | 0 | e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855 |
| typecheck-refined.log | 1928 | 48f398d52f18b343eb8886aec8fa986220c2c15fca51ddf181fb3250b0ef9d69 |
| unit-full.log | 147884 | 7e13856d6a471880876efb5d1d6546b505849daa018350c75c82a7d995739687 |
| version-regression.log | 549 | d7630d6dbef08d2245b7336eeef61d15e819093bd1582736b5c02ce1f8d17a4f |
| writer-regression.log | 577 | a36c4d38452e1f24d68a4e8ddd2783a7dcb8d6a31ee8532400e5a64be229af3a |
