# BF-102 — legacy write authority fence — local verification receipt

Date: 2026-12-01. Workspace G:/github/BODYFORGE. HEAD unchanged 3941ea8d8e2f90cd14290201d7a16056059f425a.
Status: IMPLEMENTED_LOCAL / VERIFIED_LOCAL_SCOPED. BF-102 remains OPEN at production/legacy boundary.

## Implementation
- Independent read-only authority observation inside the existing exclusive profile Web Lock, before cooperating legacy mutations. A staged/active V3 namespace or known retirement marker blocks legacy writes, even when a running legacy document misses storage events. Nonretryable refusal latches in that document.
- Wired ordinary wallet save/replay/recovery, replacement preparation/finalization, and experimental journal schema-changing operations. Read-only diagnostics and cutover coordination retain their own paths. Independently staged immutable finished-workout evidence is preserved, not silently discarded.
- Added user-facing authority refusal status, seven guard unit tests, real replacement-adapter test, two mounted legacy browser scenarios, and mandatory typed release evidence.
- 9 existing source/QA files modified, 2 new; exact preimages verified. ADR_WRITE_FENCE.md SHA-256 94aa57e3d262d6ab46950d87548a8958a1680d04ecf0634c8955c548d304bc8e. No concurrent drift, new dependencies, actual player data, phone, APK, commit, push or deployment.

## Verified
- Focused Vitest 49/49; full serial Vitest 178 files, 1693 passed, 1 skipped, 0 failed, 168.19 s. TypeScript/Vite build and bundle gate PASS.
- Release evidence parser 29/29. Actual compiled Chrome cutover 250/250 in two independent runs: both mounted legacy documents had retirement marker reads masked and invalidation events suppressed; staged and active authority each refused write, zero local/IDB mutation calls, exact legacy and V3 originals preserved. Ordinary route still works before staging.
- Privacy 17; finish-save 49 (3 cases); settings recovery 64 (3 fault cases); resilience 73 (zero external requests, synthetic pose); import preview 51; dedup recovery 42; ordinary multitab 37. Both browser sequence and owned cleanup passed. Total reported checks across these two cutover runs and other scenarios: 833. Seven typed reports passed, two separately checked gates. Full release suite, full journal crash suite and physical acceptance not executed in this batch.
- Ordinary multitab today passed (winner 110, stale writer conflict, final 110, backup 100). Prior reproducible counterexample remains open: previous recovery-file batch ordinary-multitab.log recorded both writers saved, final 900. Do not treat this successful run as a fix or refutation of that counterexample. Pure legacy-only localStorage cross-renderer freshness remains outside this patch.
- Source manifest before/after unit/build identical, final after-browser independent readback all 572 files / 39997634 bytes with zero drift. git diff --check PASS; existing LF/CRLF and >500 kB Avatar3D chunk warnings retained. All exact preimages verified; no secret pattern hits in scoped edits.

## Artifact integrity
Canonical digest = SHA-256 of JSON.stringify(sorted [{path,bytes,sha256}]).
- Ordinary dist 95 files / 36171116 bytes / 365433f15ea2facb551f2a88a41f57a4450200ffc8ccd75202e9435975cb885f.
- Entry index-uQ6WMN1n.js SHA-256 43ed8dca05f5737ebd1f42a4250dc942934c0e78597334126c165dfd563c0565, 387074 bytes, gzip 119279, camera chunk 154276. Entry-only reduction 22.1% against baseline 496761 bytes.
- Independent compiled cutover BYJRAw and TWWZgp: each 85 files / 36101641 bytes / db70b1ceeab4a055c8d4267d5c29c720de7bcf335df5f6d6b586f12ab342305f, exactly identical inventories, verified twice. No experimental migration route/control leakage in ordinary dist.
- Source manifest SHA-256 e8fde1f6c30808a8c959d01de5482028203883a43323697f2cc2883da12d5a36; batch manifest aced7d57f94dd292b4343e53288c3d1ce599714e31e39ac06fa20e796fbe2148.

## Limits
Local cooperative fence, not global revocation or authentication. Older binaries and direct writes are not necessarily fenced. Joint loss of both authority records before observation remains indistinguishable from a clean environment. Pure legacy race, real cached-client lifecycle, authoritative recovery after V3 loss, production migration and full release gates remain open. No user save moved or altered. No AAA certification.
Delta: write authority gate; D: exact source/artifacts and browser evidence; Omega: local scoped PASS; Lambda: reopen on drift, legacy-only race, missing target recovery or full-release failure.

## Evidence file inventory
Relative to .bodyforge-qa/bf102-legacy-write-fence-20261201.

- batch-source.json | 2832 bytes | aced7d57f94dd292b4343e53288c3d1ce599714e31e39ac06fa20e796fbe2148
- build-01.log | 9436 bytes | 1c4a181c24e689eb4bf95572e10f4227e5e5d521d34f9a9cff547865d51ef131
- build-final.log | 9432 bytes | 008bf21c07f7812ffcd1c432c5fc8e3eae444616d6df1fdfd909bbcd870306e4
- bundle-01.log | 1440 bytes | 101f93229c770660e12f68e94fd688686c5310978c2208549103c6d23534c10c
- bundle-final.log | 1436 bytes | c6529d84166d9f054084f5cf3c2cac4a4e83516d86e1261f0a7e1a6e226aff59
- concurrent-source.json | 11 bytes | 84b1c14e68260082e3e79edff0a78f4ebf1942cfd6c593246044ec2149cbb87d
- cutover-manifest.json | 13333 bytes | 659b4f6e7b9bc8126fdcef7c4c24a000e7b922c07ba97374245ce5778c19ebc0
- dedup-regression.log | 7196 bytes | fb4d277d8a1b53ba6246a77ac092be4811515975f40437e97b459f4c5a497290
- dev-final.stderr.log | 0 bytes | e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855
- dev-final.stdout.log | 160 bytes | c1f41957c017f63e1e50f3f4956097ee451d0498adabe1bbd6f339aee5f1be8f
- dist-manifest.json | 14910 bytes | 05de71873ebc7a8985e4c98ec2e83e66149a42fc55a203194bc37231d0dcbe59
- durableJournalV2.ts.before | 25721 bytes | 2f5686d31951b2ef640633a245fc14e7491a2e684624dd83d9933099d6341c75
- fence-e2e-01.log | 3904 bytes | d0396ee5aa59668992bed295fbedc9b6bcb5c5369c03d996ad8a71e2664b4156
- fence-e2e-final.log | 3888 bytes | 1e6078ae5e1af0235c52613373ca22b1f3902bfe760ca43367965b225a38f07e
- finish-save-final.log | 8516 bytes | f542c1a2dda1d53df54206247af2fca90c76b38b68f07e4fb52b3fbe1a90b3c3
- focused.log | 2328 bytes | 59af0fb6008ac78c5ba80c997f105484ed3f8e030540d3f30a49e3088879b68f
- focused-final.log | 2328 bytes | 631b67b3b3c39dcbdca61b9b27f8f6a5c8b3ad3c4a3b61bf3bc2e89f0f1315bf
- full-unit.log | 156734 bytes | 5f4272526d70afa1ebd42cd7ceefd42c00538da9196d24d72d45c907fca3a76a
- import-preview-final.log | 6404 bytes | c6dac885259e3d94f824e02b44c4c675e7ae56b38a88ba278ed84566c3a22c54
- legacy-cutover-e2e.mjs.before | 34091 bytes | 4a1aa943a8e8637c17b2664bc1b2bd5cbf9c83cfbfa1630f4f58de0d4eaac8ed
- ordinary-multitab.log | 9636 bytes | 70bd732004237f259fb79049505e4313d6c2b40e83554d51d0e1eb8c7c0c39d8
- parser-01.log | 5846 bytes | 418c1091e599fcbf74ad0c7ef2d7fa58cd7020d739cb87b1e800880318da1cd6
- parser-final.log | 5850 bytes | b9d386601a43ead8b9591dbaa5c0bb564ca666e1bb07746d9158da647266e67e
- preview01.stderr.log | 0 bytes | e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855
- preview01.stdout.log | 78 bytes | 8def37d7898a5c24a222f29dda654b30b680461e4b1bdd27ac2f70a82d7a5cef
- preview-final.stderr.log | 0 bytes | e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855
- preview-final.stdout.log | 78 bytes | 2008101295ec65326f1d4e7443cd29f699ccd9438fe601caf53480231ebbdd97
- privacy-final.log | 2592 bytes | 4e8298965d7be79a6bf3841feb7eb77ca99b87a4c46227a227a1224e8ee333a1
- profileLock.ts.before | 2100 bytes | 6ca5d7959ce739eddb0bd10fd63999134b5f187821f9c75bf7c07855825277ce
- profileReplacementRecovery.test.ts.before | 9262 bytes | 0ae1fd2915f8adc81f7ba4d4726ab23b290b8cea333211f7b3613e3ef850aa15
- profileReplacementRecovery.ts.before | 8695 bytes | b8ca5311e7cd68ba2255aa2ccaf3fa20e498b1e6201412b08f019153ebfeec20
- release-gate-diagnostics.mjs.before | 18480 bytes | 815152e4bf7a512c72644baec672af82251c301e070220bf54f5274d72392035
- release-gate-diagnostics.test.mjs.before | 27626 bytes | b848f8b493b4d21f0db53568c81227ef31bb176ee7500402c40ec415f8453a00
- resilience-final.log | 9414 bytes | 44114ef43f1df1b9b5f3c746d3ae6be1681a06e09b476a63922b83d46fc4f06e
- settings-recovery-final.log | 11502 bytes | 54d4326d896e5dca5b9e11dc559483440c1453e5883fd8a92cae336a4b3d6342
- source-after-unit.json | 102941 bytes | e8fde1f6c30808a8c959d01de5482028203883a43323697f2cc2883da12d5a36
- source-before.json | 102941 bytes | e8fde1f6c30808a8c959d01de5482028203883a43323697f2cc2883da12d5a36
- StorageRecovery.tsx.before | 11783 bytes | e322d3fa022f37aa4fb5b7f136f0d8b0191d8cd93b5368ab5a095c66096b8ecd
- typed-evidence.json | 1569 bytes | 698fd71e99017f770db4447d7ea24e4f218f003371edeb0adadbf9231f97f667
- useProfileStorage.ts.before | 20538 bytes | df6c412dbebe0047d49b0f5fe5ecffd7940b0ed4ffc1e346eccc465eb0391c8d
