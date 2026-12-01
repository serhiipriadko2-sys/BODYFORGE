# BF-102 — reserved recovery target binding preparation — verification receipt

Date: 2026-12-01
Status: IMPLEMENTED_LOCAL / VERIFIED_LOCAL_SCOPED. Activation, BF-102 and product release remain OPEN.
Workspace: G:/github/BODYFORGE
HEAD at intake and final readback: 64ed7f63cf9ce86428c48e3ee314b6235afa3f77
ADR: ADR_RESERVED_BINDING.md
Evidence: .bodyforge-qa/bf102-reserved-binding-20261201/

## Implementation
- The canonical checkpoint, exact version-two reserved anchor, origin and existing staged target determine the only admitted before/after logical snapshots. Historical cutover ID and both legacy digests remain unchanged. The reserved generation receives its generation-specific metadata; every other logical record remains exact.
- The private one-shot factory-bound write permit is issued under the existing exclusive profile lock. A strict version-two partition CAS compares the entire physical preimage, changes one metadata row and the head from sequence zero to one, and verifies all physical records. Independent readback of decoded logical data, target inventory and unchanged reserved anchor precedes acknowledgement.
- Exact prepared-state retries are read-only. Missing, mismatched, old-version or conflicting targets are not recreated or overwritten by this operation. The live retirement marker is not modified and the reservation is never consumed. Neither the old nor the candidate new binding grants gameplay.
- Three existing source/QA files changed; two source/test files added. Exact prior 588-file inventory matched; the previous untracked reserved-stage receipt was left unchanged. No dependencies, actual player data, phone, APK, commit, push or deployment. HEAD did not change during this batch.

## Verification
- TypeScript project check exit 0. Focused Vitest: 48/48 in seven files, four new tests. Full npm test -- --maxWorkers=1 --no-file-parallelism: 186/186 files, 1752 passed, 1 skipped, 0 failed, 172.91 seconds, exit 0.
- npm run build and qa:bundle exit 0. Entry 367602 bytes, gzip budget measurement 113210 bytes, camera chunk 154285. Entry-only reduction 26.0% relative to historical baseline 496761 bytes, not a reduction caused by this patch. Existing >500 kB Avatar3D chunk warning remains.
- Actual reserved-stage/binding Chrome scenario: 119 assertions. A real binding transaction aborted after the put request; the head and all records rolled back. Two independent concurrent resumes gave one prepared result and one already-prepared result for the same reservation. Paid/parked/backup physical rows unchanged. Old and new gameplay ports denied; callback not entered. Exact retry was inert, same-revision drift refused, missing target not created, lock released. No forbidden legacy, worker or camera access.
- Compiled same-origin cutover 318; independent anchor presence 120; protected controller 90; protected writer 123; writer-version fence 80; original anchor 59. All browser commands exit 0, owned cleanup confirmed. Seven scenarios, 909 assertions total, not 909 independent tests. Complete release suite was not rerun here.
- Source freeze before/after tests and build, browser runners and final independent readback: 590 files / 40230836 bytes. Exact scope and preimages verified; no credential pattern matches within the five changed source/QA files (not repository-wide audit). git diff --check PASS, existing LF/CRLF warnings. No concurrent source drift.

## Artifact identity
Canonical inventory digest = SHA-256 of JSON.stringify(sorted [{path,bytes,sha256}]).
- Source inventory: 590 files / 40230836 bytes / a30d1b46d6bef539e775bf1154bed04f3e0bf3c1ad8082cd3ce0158252a9732d.
- Distribution: 95 files / 36173305 bytes / 456ae47bf988e02fa2cc7571bebf0b7882bf7e82dd7840cb54871d2629ac18e8.
- Entry assets/index-B-e9sr7j.js: 367602 bytes / 18a70845d2186697789284c1ee24b38231e9475b1450dbc347a8ba677b09a976.
- Compiled cutover n05KS5 and 3Wxw6Q: each 82 files / 36101477 bytes / 15fab242263c882fecde6e1fe386f3e18fdf41043df759dd36439b669f24d0e6. Both independent inventories verified, matching the prior stage. The new isolated preparation API is not wired into production routes.
- ADR SHA-256: 2c7776783d3d7ecbc623b16860500d9a8976cae835cb28956bd2478f3408c03c.

## Limits and next step
The prepared target remains unavailable for gameplay. Reconciliation of the live retirement marker, legacy core and worker state, a durable generation-specific anchor finalization transition, and safe resume across those separate stores are still required. A strict transaction only covers its own database; a cooperating Web Lock is not a cross-database atomic commit or revocation of arbitrary historical code. No physical power-loss, whole-origin-loss, physical device/camera acceptance, or production activation claim. The earlier pure-legacy stale-read counterexample remains open (BF_102_LEGACY_FRESHNESS_COMPARATOR_20261201). The whole commercial roadmap is not complete.

Next: explicit finalization after live marker/core/inventory verification, preserving the durable reservation until exact postconditions permit new authority. Source rollback, if needed, only via exact checked preimages of the three changed files and exact new files; never revert the entire independent commit or delete an owner's database.

Sources: W3C Indexed Database API 3.0, transaction scope and abort/durability semantics (https://www.w3.org/TR/IndexedDB-3/); W3C Web Locks API, cooperating exclusive locks (https://www.w3.org/TR/web-locks/). These explain mechanisms, not application correctness.

Delta: generation-specific target binding prepared without granting gameplay; D: exact source, build and synthetic browser proof; Omega: local scoped PASS; Lambda: revise on drift, cross-store interruption counterexample or release failure.

## Changed source inventory


| Path | Before SHA-256 | After SHA-256 | Bytes |
|---|---|---|---:|
| qa/reserved-recovery-stage-e2e.mjs | fc0e1d4cb7656c60c393869552abd7e69ceb89953fee54f7a53b3d85bc9f03a9 | 37e50bef1006a894b79e858c6838454880cc5f11dac14805b0d3069dbde35005 | 29757 |
| src/lib/profilePartitionStore.ts | 93905ea8ff77a34504d83e71e1dcbd0635ae218d0bbbd422064f11f8607c3fd5 | 0e2f22309cf5b3a6dc0a41d468d848e6c1f3d7cc3786e1473933920e8eca51a5 | 14328 |
| src/lib/profileRecoveryAnchorStore.ts | 7e7638be1df913b1b3f97ea65d7cfdf9107e23ff29d249f8ba4b00bbb985333c | 6b7c5b190563b4f311d7c509218a58660f65fc0d80598e3cf56a2e0f970f33b7 | 32575 |
| src/lib/profileReservedRecoveryBinding.test.ts | NEW | 89589fdc97568a5623bf446c14243dd092789492d692489d226732be619af424 | 6302 |
| src/lib/profileReservedRecoveryBinding.ts | NEW | 5f0dd3d90965c2b2239c37bc26c6cf545a0025d1459b14c762cacf12dd93db00 | 3045 |

## Evidence inventory

| File | Bytes | SHA-256 |
|---|---:|---|
| anchor-presence-green.log | 1097 | d56909b6eae5c71bdee6a40312584e266f36e156dd99afe9f667f795b76f3a9a |
| anchor-regression.log | 561 | 107638a629ade47ab9abb62d95cc3e8d0587b2c0301d73752f181cdf947dac0f |
| anchor-regression-run.log | 1314 | 6fae2ecf3bbd347855781b2f208f4a172369c1c7f3288626b3eee41673faf13f |
| batch-source.json | 1109 | 16e10a5515ba43c5f4466133b338b316599b1ad48c54ae7a09c7d5ab0acf4556 |
| binding-browser-01.log | 600 | 4d47cebbead71066dd77f63cec21c02f5f815402b5026b27a61b0c78c859deb3 |
| browser-run-01.log | 1392 | 5306cebdeb2a9cb165196d6f482d592a02ef380842ab0a0c41946fd20b1999c1 |
| browser-status.txt | 78 | dde13efca41ec1cf5f2611f2d3288786f0f4ab0f1e48308c21bb8d80ff37b22e |
| build.log | 9430 | cd0ac49506258946b2511e2259a36074bab4dce929e15867f930064b1472b23e |
| bundle.log | 1430 | 2844373442789f6dfd12671e7e1b2bbf16fa1c6d25aaee1db5ad2afc94986d76 |
| controller-regression.log | 520 | 092a43ab323ff8ea390c6cb559fe6812d00571450871ae3848207bffdfab3b15 |
| controller-regression-run.log | 1232 | c5e300d44e654b5c3eff2e69fd75213f13fe9fc714bdfae1df06c535dccb35bb |
| cutover-green.log | 2052 | 065014121bdfb0efb94ffbcff313418783ba57de09b7a0730b0bdf26205ac449 |
| cutover-manifest.json | 10883 | 15fab242263c882fecde6e1fe386f3e18fdf41043df759dd36439b669f24d0e6 |
| dist-manifest.json | 12608 | 456ae47bf988e02fa2cc7571bebf0b7882bf7e82dd7840cb54871d2629ac18e8 |
| focused-01.log | 2876 | 561074676888165d1d6d097431daf97bd414151b629e3d3ca8107e35ed8245e2 |
| production-browser.log | 1140 | f2ba586ab8a28f65865463e15d20ff9cfea43e6843f7bcabb702b800134d7f85 |
| profilePartitionStore.ts.before | 12907 | 93905ea8ff77a34504d83e71e1dcbd0635ae218d0bbbd422064f11f8607c3fd5 |
| profileRecoveryAnchorStore.ts.before | 26909 | 7e7638be1df913b1b3f97ea65d7cfdf9107e23ff29d249f8ba4b00bbb985333c |
| reserved-recovery-stage-e2e.mjs.before | 24776 | fc0e1d4cb7656c60c393869552abd7e69ceb89953fee54f7a53b3d85bc9f03a9 |
| run-production-browser.mjs | 8349 | b43bdc9f70c3b17ef96dddd64ec3a65e50826fd80f21aa23c79bed390dcb5bb7 |
| run-stage-browser.mjs | 2424 | 82d3abe07adb512214c32cca4f82f36a0303bd62ea0393f31a2174932ae35af8 |
| source-before.json | 77958 | a30d1b46d6bef539e775bf1154bed04f3e0bf3c1ad8082cd3ce0158252a9732d |
| typed-evidence.json | 3881 | cba1547663c8354b6c76b1401953b076a630fc72722ed295c07b93f5a3a710ab |
| types-01.log | 0 | e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855 |
| unit-full.log | 147204 | 1accf7b3213df6aac622eba83cfb375475aa8e399343c44a3c458e3fe670946b |
| version-fence-regression.log | 549 | 3e1ad508fdc77f3ff5258b74ffadeb026e101653c89e13e92fad244000eb4b85 |
| version-fence-regression-run.log | 1290 | 674aa85960c8bb14cc64b951efc38ef74a1ca7e57f9c7c8996ae468fefef5edc |
| writer-regression.log | 577 | 19bcd4c8649acfc5279293ec25b56c8e7f05dafcffc7d96c165e27295cd71e0c |
| writer-regression-run.log | 1346 | 5f33b03f80e990cda9577570d8a1f53e675ee1f56847ce6bd54eceb32c030631 |
