# BF-102 - Cutover inventory recheck

Date: 2026-12-01
Status: IMPLEMENTED_LOCAL / VERIFIED_LOCAL_SCOPED. BF-102 and whole-game release remain OPEN.
Workspace: G:/github/BODYFORGE
HEAD: 3941ea8d8e2f90cd14290201d7a16056059f425a
Predecessor: docs/audits/BF_102_OFFLINE_AUTHORITY_20261201/RECEIPT.md
Evidence: .bodyforge-qa/bf102-cutover-inventory-recheck-20261201/

## Decision and scope

The initial cutover inventory observation could become invalid while storage reads, legacy captures or hashes were pending. Existing registration serialization protects cooperating clients, but not every historical/out-of-band registration. Seven new fault-injection tests reproduced premature stage/activation or route acknowledgement on the original code. Recheck inventory and exact retirement marker after asynchronous observations, before target creation/retirement/activation, and before returning a verified result. An already committed target or marker is preserved when readback becomes uncertain; no automatic removal or rollback. The checks are observations, not an atomic lease over arbitrary worker registration or a proof that a legacy renderer reads fresh bytes.

Only two previously edited product source/test files were modified. No profile schema, rewards, public assets, dependencies, native build or permissions changed.

| File | Before SHA-256 | After SHA-256 | After bytes |
|---|---|---|---:|
| src/lib/profileCutover.ts | 9a16b4abbe1b3c2e896aafefcd79997d1794265fe766fb98489a0c3145cbf56c | 7044d2240ed85958ecaf6b1bd0ccbe1f77f7bc211a5ba9b158d35ab431523a58 | 15416 |
| src/lib/profileCutover.test.ts | a31a6ec9ac55a7b511c96ab80c4aa7f5d789ad28f7c385beeb495a0a8a626826 | 9ac8b2bf79a49cbaafcf104288c113930f61b5f8cde89c975f55040c3a344ec2 | 18690 |

Rollback: restore only these two exact .before files if both current hashes still match this receipt; never reset or clean the worktree. Preimages verified. The 573-path source inventory agreed with the previous batch's final harness-fix manifest except these two paths. Current source inventory file is source-before.json; all listed bytes were checked after unit/build/bundle and after browser QA. Existing concurrent changes retained.

## Verification

- RED: isolated scratch copy of existing tests plus seven new cases, actual product module imports, original implementation: 7 failures out of 17; exit 1. First PowerShell invocation truncated stderr on native-error handling; full negative log reproduced with exit 1 in red-confirm.log. No assertion weakened.
- GREEN: 61/61 focused tests across five files including offlineClient, profileCutover, recovery, legacy fence and entry gate; exit 0.
- FULL: npm.cmd test -- --maxWorkers=1 --no-file-parallelism: 178 files, 1705 passed, 1 skipped, 0 failed, 168.56 seconds. Exit 0.
- npm.cmd run build: exit 0. Existing >500 kB chunk warning remains.
- npm.cmd run qa:bundle: exit 0. Entry 386461 bytes, gzip 119192, camera chunk 154276, reduction 22.2% from historical entry-only baseline.
- Git diff --check exit 0; exact scoped diffs reviewed against preimages (existing line-ending warnings).
- node --check on scratch browser runners: exit 0. Exact-byte loopback-only production preview; fresh disposable Chrome profiles. Official same-origin cutover E2E: 318 assertions, exit 0, owned cleanup PASS, three owned servers closed.
- Independent late-worker migration browser probe: 54 assertions, exit 0. A controlled pause at actual crypto.subtle.digest allowed an out-of-band real service worker registration while the actual compiled cutover action was in progress. Stage refusal created no target database and left source exact. Activation refusal preserved exact staged snapshot and did not retire the source. After explicit unregister and reopening the isolated documents, explicit activation retry advanced the staged revision exactly once and preserved the original records. No physical camera or uncaught errors. Owned cleanup PASS and owned server closed.
- Browser runner exit 0; source and artifact freeze PASS. Both independently compiled cutover artifacts byte-identical.
- These are local synthetic/browser checks, not field or production validation. The injected digest pause is controlled scheduling, not evidence of its natural frequency. Worker fixture uses local shell manifest, no external training model assets.

## Artifact identity

| Artifact | Files | Bytes | SHA-256 |
|---|---:|---:|---|
| Distribution canonical manifest | 96 | 36172897 | ac503b06d51b6cef0e0243e652f0642935b1a73516edbb41dcc1924b26838d44 |
| Compiled cutover canonical manifest | 86 | 36103296 | 17a2111d8b24698b7c02cd1d3b5c4905924a908ad7f72b42b51bf40d9472d5a6 |
| Production entry assets/index-ChudcQg4.js | 1 | 386461 | e7ef0c3ce2809c3b21121113fb2cc7a9620b686a4c100c1b16afe8848f66c48c |

Compiled cutover entry: assets/legacy-cutover-CRgKUw2f.js. Local shell worker: 95 manifest entries, 36118360 cache bytes, SHA-256 97ed9b4e7379bdaadbceaafc43692eaca21e108328c8ec84557e50ca5d8cc883. The production training-worker installation and actual model runtime were not tested.

## Remaining boundaries

The previously reproduced stale localStorage observation in legacy-only mode remains an open release blocker. The IndexedDB transactional comparator remains a scoped candidate PASS, not permission to migrate the owner's profile. Re-observation is not atomic across independent storage APIs, cannot prove cross-renderer source freshness or revoke arbitrary historical clients. The next step is a reviewed recoverable checkpoint/migration authority boundary that rejects stale generations and missing-target resurrection, with no silent empty wallet and exact historical readback. Do not start automatic owner migration or broaden the current local-only activation boundary. No APK, deployment, commit/push, dependency install, user-data access or field-device acceptance claimed. BF-102 remains open until its acceptance matrix is satisfied.

Sources: WHATWG HTML Web Storage (https://html.spec.whatwg.org/dev/webstorage.html); W3C IndexedDB transaction scheduling (https://www.w3.org/TR/IndexedDB/). Platform transaction isolation supports the V3 design; it does not prove this migration protocol correct.

## Evidence file inventory

Relative to the local evidence directory above; SHA-256 is over actual bytes.

| File | Bytes | SHA-256 |
|---|---:|---|
| profileCutover.ts.before | 14400 | 9a16b4abbe1b3c2e896aafefcd79997d1794265fe766fb98489a0c3145cbf56c |
| profileCutover.test.ts.before | 14732 | a31a6ec9ac55a7b511c96ab80c4aa7f5d789ad28f7c385beeb495a0a8a626826 |
| regression-cases.txt | 3958 | 09073f9b58b63d39ac020f0da3e117c2d13b15e53c2afeed45a1e4698ff7f13b |
| inventory.red.test.ts | 18846 | cae37e779eb1e9bdd28cc068b0a6669f5819ebd1274a8ac0f5234b62054538a9 |
| vitest.config.mjs | 218 | affa76d7cd10082c76a4dc373b58052821b7ea35dd1aed6fadace6ad38f14a1f |
| red-scratch.log | 4912 | a5e302ce668e1c47663af33b63f6c5201512fb4fec57f27d4e30d3315ca7a668 |
| red-confirm.log | 25924 | e530c9ce627b446de0c57703e4690c9e52304b3a38f67b5ca63ac83b725349a6 |
| unit-green.log | 3546 | d05ac4a59c806b79d81c8d6d9c136b1814408daa979d0ed3ba66440f283bfda4 |
| unit-full.log | 145298 | 112dc67d139a6d02cee5c518acb3e69346631dfffb96640fda9708cba16052a1 |
| build.log | 9598 | afa3255daae34bb438e553f940bb5fd9a1263bb20d34eee4a649e91cd894c0ef |
| bundle.log | 1442 | b1af204d5098eb30fd859f10c1d1daa453efa3c97a1a8c6e7a775681b0f6b491 |
| source-before.json | 103115 | 2d5f6514d862e850651963b63470bc0c773ad63072299058f24f315e18f44f4a |
| qa-status.txt | 67 | f05e26bd50bd020032abbb2300ced4850dfce4eb02d806b7c8dcc4aaae05468c |
| run-cutover-browser.mjs | 6773 | 9263579d27c285a55169c453a15703a843da3e5b812e31785eb5a895e0211641 |
| late-worker-migration.mjs | 27083 | ec999a969a5b71533c064acdb8ddd511d660dc4b36e18cbc23f915d770fba66a |
| run-browser-final.mjs | 7817 | 3138bc7e24e782bd9cc02f476056c08e9046c6d632984a2630a9c7df69c90876 |
| cutover-green.log | 2052 | e7a68aa2822fa00aa4d63a02d4be0ab379e890f44bb2fe37575d3c292aaea3bf |
| late-worker-green.log | 1356 | 4f284b67b809d9b9befaf9cebcbe8008af701ac201de312dcef696ed7538439b |
| dist-manifest.json | 12758 | ac503b06d51b6cef0e0243e652f0642935b1a73516edbb41dcc1924b26838d44 |
| cutover-manifest.json | 11423 | 17a2111d8b24698b7c02cd1d3b5c4905924a908ad7f72b42b51bf40d9472d5a6 |
| browser-status.txt | 74 | 4a40a0f879c22cf19376e30f4386c5b5b6dec47df294e815dbc043ba7943d86e |
