# BF-102 / BF-103 - transactional profile candidate and paid-history write fence
Date: 2026-11-30. Status: IMPLEMENTED_LOCAL / CANDIDATE_E2E_PASS / FULL_UNIT_BUILD_PASS / PRODUCTION_ROUTING_BLOCKED / NOT_RELEASED.
Workspace E:\github\BODYFORGE; HEAD a46078e91f3cb3c9020c55492d833c3eba430b4d.
Basis: BODYFORGE_MASTER_ROADMAP_20261124.md, BODYFORGE_EXECUTION_PROMPT_20261124.md, previous read-fence receipt. Desktop only.

## Actual changes
- Added optional scoped storage ports to progression, epoch, and workout journal; old production callers retain their existing defaults. 237/237 compatibility tests passed before subsequent changes.
- Added isolated IndexedDB candidate: generation + sequence compare-and-swap; strict readwrite, exact in-transaction readback, acknowledge only after complete; fail-closed invalid schema, unavailable store, abort, readback mismatch and capacity. No automatic creation on read. No access to production journal database or original user profile.
- Reuse existing reward/session/recovery rules on a private draft. Keep active, settled and quarantined originals, do not claim a rejected draft committed. Separate stage and settlement. Candidate copy plan requires matching captures and a third matching observation + explicit copy decision; checks settled payment proof, refuses contradictory or changed sources, preserves all raw profile, backup, epoch and opaque journal data. Auxiliary settings are observed separately, not copied. This is not a cutover or old-writer-exclusion proof.
- Ordinary production write fence: cannot remove/change established identity, reduce cleared floor, lose owned outfit or remove existing claim days including legacy last-day evidence. Red tests reproduced seven unexpected saved outcomes; green regression passed. No reward rates changed.
- Eye texture regression: same runtime texture generator, direct reference inequality checks avoid expensive assertion diff; added independent backing buffer and mutation independence checks. Pixel data comparisons preserved; timeout unchanged.
- Added qa:profile-transaction and separate typed release evidence gate. Existing source-multitab remains mandatory. A passing candidate cannot represent production-route success.

## Actual gates
| Gate | Result |
|---|---|
| BF-103 red reproduction | 7 fail / 2 pass, expected before patch |
| Shared storage port compatibility | 237/237, 10 files |
| BF-103 and related regressions | 305/305, 15 files |
| Candidate snapshot and migration unit | 13/13, 2 files |
| Eye test after fix | 4/4 in each of 3 runs; test durations 118, 138, 122 ms |
| Candidate real Chrome / IndexedDB | 399 assertions, 30 competing pairs, strict abort, failed readback, ABA, 65 legacy original workouts, explicit migration copy; productionRouting=false; camera=false; exit 0 |
| Candidate parser | 26/26, including negative evidence cases; actual candidate log independently accepted |
| Full Vitest after changes | 165 files passed; 1608 pass / 0 fail / 1 skip, 162.02 s, exit 0 |
| TypeScript/Vite production build | exit 0; index-D-y3DB7i.js |
| Bundle gate | exit 0; entry 396709 B vs 496761 B baseline (-20.1%); camera chunk 154276 B |
| Production preview private paths | 17/17; HTTP 403 + no-store; app HTTP 200; exit 0 |
| Production preview finish-save | 49 assertions, 3 cases, exit 0; exact entry / pose verified; all owned Chrome cleaned |
| Source and dist readback | 519 source files, 82 dist files, zero hash/size mismatches; before/after source manifests identical |
| Intake unrelated files | 37/37 unchanged |
| git diff --check | exit 0; CRLF conversion warnings only |
| Full release runner / current product cross-tab race | NOT RUN as complete release; P0 remains OPEN |

Initial union-type compile errors corrected before final checks. An auxiliary tool command initially failed before execution, and a read-only diagnostic used unavailable rg; corrected with PowerShell. No reliance on failed checks. One test skipped by full suite; no claim it passed. Existing 3D chunk size warning remains. No dependencies installed or lockfile altered by this batch.

## Production boundary / blockers
The production app still uses legacy localStorage + Web Locks + a separate durable journal. The previous confirmed stale-read overwrite is not fixed by an isolated test candidate. The single-record candidate has a 16 Mi UTF-16 code-unit bound and does not provide production history scaling. Unified authority integration, binding prepared-session completion context, all backup/export/import/activity/recovery consumers, old-client exclusion, versioned cutover and interruption/reverse migration remain open. See ADR_CANDIDATE.md. No live profile migration, phone use, commit, push, APK/AAB, deploy, or live verification. Use one tab as a temporary risk reduction only.

## Source preimages and after hashes
Rollback only this batch: verify current target equals recorded after hash before copying exact basename.before from .bodyforge-qa/bf102-transaction-core-20261130/; verify restored hash. For new files, removal only after exact after-hash and scope checks. No reset/clean of unrelated work.

| Source | Before SHA256 | After SHA256 | After bytes |
|---|---|---|---:|
| package.json | 865953915662f44a4cb59207fdca6743d0fde92e59f9b6c2ac5c24053c977d17 | 8794ff3d1129ec6c84a53d450155c5c384cffc167b2f80a6e59c466f4a88ef1e | 2124 |
| qa/release-gates.mjs | 95fe8f2cec163f42d535bb3743719e6b9c2910e7c89519013223df9e7766c721 | 07ee391949a71e6105212349974c8858125e126efb0404f913dd3b8952969506 | 20657 |
| qa/release-gate-diagnostics.mjs | 5554d10834516c1acefa3a77b3f87c4f263ce8a3939890e230f4effdf7fed0b0 | 1a6312e5d55054b6fa048f409ec036effbb565e98541a945cfcfd41538e20939 | 15494 |
| qa/release-gate-diagnostics.test.mjs | 944c949a0494fdebfbd74f4f74e6c80911ec85dd97bec44f8bbc9a09eccd9777 | 688983cd8b8d202b4d1a75aaaff75a91757de1457161b16054cf99e13f4574f5 | 21648 |
| qa/profile-transaction-e2e.mjs | NEW | 22a86aa1d78b2fabb23cc56eee7c87e66b10452260aeb73265a1643574433e39 | 25881 |
| src/lib/progression.ts | 7a9602b3097c02964757f0901afe9a3eb90385b0a5b329021ccf6d0e08e93c9c | 9bb08aaf24c3d1ccc8cc8262dbe94da0a90f879a46f21b796d7bfeaa055a57a4 | 29384 |
| src/lib/profileEpoch.ts | 15166f9dd9cf5ece1f24f0f54d7cddbd6905489fea2b6a06ec212041565f074c | 856e25d7cc9c3a67cb77315addc88123f2dde919b5880cc26e2b64c848f83351 | 1290 |
| src/lib/workoutJournal.ts | ed352fdd3ee6a3a9f6bf91bb3a6065a30f2dc82ef4e368d345fbf07d6c19ac8a | 9c5ef1131cc8f8386d2db0cea5d1884b517ea1f87917b7fc5bfc92c2b89ef067 | 14563 |
| src/lib/regionalFoundationEyes.test.ts | ac7ada6ed04a20fa3576fb0d2a834899139611264d15340a911701f7a4841e81 | edb1aad9b88ef349437c643b8b251e2d77c1b33a1c9a65890f558b873316ccda | 3085 |
| src/lib/gameHistoryWriteFence.test.ts | NEW | 13ab231f428e6348677d02fcebc33a04e2a30dd1d7e85586f42b2de7ff637a72 | 4032 |
| src/lib/profileTransactionSnapshot.ts | NEW | c083e451f757a6659d370308b7145663fe015186a6d84bc635566d7408ac9a93 | 3549 |
| src/lib/profileTransactionSnapshot.test.ts | NEW | 82a0b10561c714206c4cc082aff6d5d62857569f504df847b7614be15a7b21f2 | 5129 |
| src/lib/profileTransactionStore.ts | NEW | 919819166676ee85cdbc7434ff6ce13aa5f17db09d61e57f1970b85f7606c014 | 10956 |
| src/lib/profileTransactionOperations.ts | NEW | a60c2ab2d1e2651ba8e71986e4310b489fd0e457bc29c8e8c2d1e66566035a42 | 10894 |
| src/lib/profileTransactionMigration.ts | NEW | 08e535c2ee37b9bab6561e07c416b08d8e507683c3dcf2b0061a3a6489105381 | 9730 |
| src/lib/profileTransactionMigration.test.ts | NEW | 90a396aaf44ef7f5fbb19e80878dd7c4a25077d877d10d0d447735820d3aef3d | 8614 |

## Evidence files
| Local evidence | Bytes | SHA256 |
|---|---:|---|
| intake-dirty.json | 4502 | 09d74b58eb5b3f7c268b230df42479abe31b43580007b35cbee94a50a5cf5f95 |
| port-legacy-tests.log | 1894 | 7d67ac8db5834a8286cb176aa45fa59d04e258959f7ab5c933bd98ce94f7d4cb |
| bf103-red.log | 8052 | c29059d9f106c459f717bc7ec1f76ad6bca4bc3b1d9cb694d12e4bf7fdc10e0d |
| bf103-green.log | 2490 | 3836d70169188f78363419c01568079ba59e0f49a97b98c76a412402a890c115 |
| migration-unit.log | 642 | a14b7559cd1bacad93e4df8003316e266f308e23c0a9f17d67b82d56b0e327f5 |
| eye-benchmark-before.log | 1650 | 108076ac9349105cb6a2ac2dd45e16c57d3d18e092d04eb99aab5f20b4e1c18f |
| eye-repro.log | 776 | 467fb860f62e18bce6f646eea382504158c71da45dbc3a82d4ff675f4e63e131 |
| eye-test-after-1.log | 502 | 6e36d5c36c1764e5be06e7e2b8b9cbab039450dcf2c52e7fc1c5082b095c684f |
| eye-test-after-2.log | 500 | 8c3c0aba71cb522e8c670c4016b805d9b60708a5ab2f4158332a35b014852378 |
| eye-test-after-3.log | 500 | f64311e07b209c933ca03f91b77b0eda04a612572be949b2b4ef7054dd499806 |
| transaction-e2e-01.log | 1470 | 020ec3e16ddf67b5d4e894a99885b1f47eb56525dbc17c6b927d01248375de8b |
| transaction-e2e-02.log | 1718 | 5754a8de89ca583269e014a7373f2ffdc22c8d10769076cbf87235dd83b8e7f7 |
| candidate-release-parser.log | 5192 | 2b45fc6c403609f6475f49f3211dd60415463432210fc422283e29ce5f8ea110 |
| build-final.log | 7202 | a9e28e7e6d641686a36cb3f4d3a6a369c6f4ac87072d9bc2617e7b127d277f43 |
| bundle-final.log | 1452 | cc36c1a4c95a7b46aad164c6c67cd71a98bc2038acd1f5986f2947581bbf0738 |
| unit-full-final.log | 84120 | 379b80a83c050cfb43778bfc2e8eb6909361b85c33111a13067440c9bc21f347 |
| source-before-full.json | 68368 | 514ab9d95e25a59af5bef6e67cdc713c3007c4dc499e007b63cb84f3fbcbcf9b |
| source-after-full.json | 68368 | 514ab9d95e25a59af5bef6e67cdc713c3007c4dc499e007b63cb84f3fbcbcf9b |
| dist-final.json | 11247 | 1445f4bf5e5e7ccd8753153d9ed2404fd99b5f75494c41478b84410ee9aa834c |
| privacy-final.log | 2592 | 4e8298965d7be79a6bf3841feb7eb77ca99b87a4c46227a227a1224e8ee333a1 |
| finish-save-final.log | 8518 | ca1b48c8dfd931dd8006429e2ae5fbc627fdb459f4d774c4cca09c36c8589fa4 |
| ADR_CANDIDATE.md | 6795 | eb07c08ea374a3be7b1b15980ec6983afa0553b418653c189adba19edb9f29ef |

## Evidence boundary
Evidence directory is ignored by Git: .bodyforge-qa/bf102-transaction-core-20261130/. Source manifest covers src, public, qa and named build configs, not all private workspace data. Logs are local synthetic QA; no export of actual user profile. Production entry SHA256 ecfd796147f9ae5c618d8ca0cc4eea095eadf7e850d4ea4deb3bf9fcefa6f74c. Production index SHA256 d2b1767eb35bebefdbefab608be3d508b1efcfed30e17887f8cdf73be38fb435. Source manifest SHA256 514ab9d95e25a59af5beF6e67cdc713c3007c4dc499e007b63cb84f3fbcbcf9b (case-insensitive). Dist manifest SHA256 1445f4bf5e5e7ccd8753153d9ed2404fd99b5f75494c41478b84410ee9aa834c.
Delta: implemented local candidate and monotonic progression fence; added repeatable release gate and fixed test performance.
D: exact local files, verified source manifest, real IndexedDB evidence, final production-preview smoke and rollback preimages.
Omega: local scoped test/build PASS; integration and release BLOCKED.
Lambda: only reclassify after one authoritative production route, verified migration/rollback, old-client handling, stable full mandatory release gates, and separate device field validation.
