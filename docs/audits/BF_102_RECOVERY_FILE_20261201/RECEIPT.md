# BF-102 — portable V3 recovery checkpoint

Date: 2026-12-01
Status: IMPLEMENTED_LOCAL / VERIFIED_SCOPED; RELEASE_BLOCKED_LEGACY_MULTITAB; BF-102 OPEN.
Workspace: G:\github\BODYFORGE
HEAD: 3941ea8d8e2f90cd14290201d7a16056059f425a

## Implementation
Canonical bounded bodyforge-v3-recovery-checkpoint JSON export and read-only inspection; exact active wallet, backup, epoch, paid history and retirement binding, revision, timestamp, SHA-256. Double read around hashing; invalid, disputed, pending, excessive, stale-during-export and tampered data rejected. File freshness remains unknown. No restore write, automatic wallet activation or database recreation. Settings and missing-target recovery views integrated. Browser release gate raised to 219 assertions with additional recovery proof fields.
Scope: 3 new and 6 modified source/QA files; separate 1-file test-only identity comparison fix. Two unrelated intake changes in qa/interface-polish-e2e.mjs and src/neonPulseV2.css preserved. ADR_RECOVERY_FILE.md SHA-256 2ee07f1ab2f034f7691ef75912bd3b6e4762c06025e6b859716b7e3bd9dbea9e.

## Verification
- Focused Vitest: 16/16; diagnostics parser: 29/29.
- Actual Chrome cutover: 219/219 twice. Files downloaded and independently read after actual synthetic V3 database deletion; both older and latest checkpoints inspected, bad digest rejected; zero storage mutation and database opens in inspection; legacy retained.
- Browser regressions: compiled pilot 251/251, privacy 17/17, finish-save 49/49, settings recovery 64/64, candidate 824/824, legacy transfer 55/55, dedup 42/42.
- Initial owned dev server exited before ready; retry succeeded. Owned QA browsers and servers closed.
- Known legacy multitab failure reproduced (exit 16, after 6 assertions): first writer 110, stale second writer 900, final 900, backup 100. Not fixed. Typed evidence records failure; release blocked.
- Initial full unit run: 1684 passed, 1 failed, 1 skipped. Gradient identity comparison test timeout reproduced separately. Replaced only two identity assertions by equivalent Object.is boolean comparisons; full byte comparison unchanged, no timeout increase or production rendering change. Isolated module: 4 passed, 513 ms total tests.
- Final full unit replay: 177/177 files; 1685 passed, 1 skipped, 0 failed; 165.71 s; exit 0.
- Final build and bundle check exit 0; final dist byte-identical to tested distribution. Main entry 384958 bytes, gzip 118568, reduction 22.5% vs baseline; camera chunk 154276 bytes. Existing >500 kB chunk warning remains.
- Final source readback: 570 files; before/after hashes equal. Diff check passed (line ending warnings). No unrelated source drift during final replay.

## Artifact receipts
Canonical inventory hash = SHA-256(JSON.stringify(sorted path/bytes/sha256 rows)).
- Final dist: 95 files, 36169571 bytes, c98bda35c9223189f97374e5ab4d901d1d494f160ab4b7fbcaea5de7cd9c28ef.
- Cutover build 7gbfwF and hjJ4CF: each 85 files, 36098332 bytes, 1a22afc5e27033a0c7627283fb4bcf0d529301dfe801e58462808cf3b2a388a0.
- Compiled pilot H6T1vA: 85 files, 36107937 bytes, 7e4d3a0000b136c0bafdb51301ce9101e3267df5b8f947641f77eb0e9b0d8d9c.
- Main entry SHA-256 6dc5377c210dcc90f7ba8a0613942d65ebf3edbdef2803cfe6367055236f8c88.
- Source manifest SHA-256 6701420f596a8690e5d0d97eef017d193d240dc086a41ccc1740909594350bff.
- Batch source manifest SHA-256 eebd1d10f6e19ec491ac4c9de128573c90c0536826a03d480c7a522f7c4c3f3a.
- Test-only patch manifest SHA-256 63af3a37153709f711af62a77fb1bf4f2ec88f903322d79347289ffa16e088ea.

## Limits and next dependency
Read-only checkpoint inspection is verified; safe writable restore is not implemented. Need independent latest-revision witness, generation/ABA protection, controlled restore and real stale-client/cache lifecycle tests. Legacy multitab failure remains a release blocker. Full release and full journal crash suites not run. No physical phone, APK, commit, push, deployment or actual player wallet migration. SHA-256 demonstrates integrity, not authenticity or latest-state freshness.

## Evidence file inventory
Relative to .bodyforge-qa/bf102-recovery-file-20261201. Empty stderr logs are retained as logs, not counted as substantive proof.
- batch-source.json | 2269 bytes | eebd1d10f6e19ec491ac4c9de128573c90c0536826a03d480c7a522f7c4c3f3a
- build-01.log | 9434 bytes | a7bad2dc0d6bd822b8d05978e7e1f42459986a2d71ec856ef451b85d03aba555
- build-after-test-fix.log | 9432 bytes | 179a3c97b1ec65750cfa305f4d2e4678012a33d33b909a47d4189344dd115d0b
- build-final.log | 9430 bytes | 9a1245a734da4f8b9e8ef69852f878e73fc34d3fdecbb44d865e1b637fddec41
- bundle-01.log | 1440 bytes | fa253015568590cc84181d2c9e3041f8ef666f806d1b391838baf676b13337a5
- bundle-after-test-fix.log | 1446 bytes | 261f247a3587b2cbfcbde8ddcd460f365f7ab500b1bab1324b7c5dec9ef56025
- bundle-final.log | 1434 bytes | d484cc813eaef6e9dc344ae19c734c24a36e649c342432f221dcb5755ef67d31
- candidate-regression.log | 5682 bytes | 15577d2e7394588d759b7034f8132d3bdd104dee1ff9d83297a785b59de637d7
- concurrent-source.json | 11 bytes | 84b1c14e68260082e3e79edff0a78f4ebf1942cfd6c593246044ec2149cbb87d
- cutover-manifest.json | 13332 bytes | 1e5f1f2df8131cc1f3fb1b93775ac1d1cdefba19633f99fe55702b1ebe0d3963
- dedup-regression.log | 7196 bytes | 7dea74983aa4aecb5ff144e8c63effe45231a2b2a0c453b09729e07fb6511478
- dev-final.stderr.log | 0 bytes | e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855
- dev-final.stdout.log | 0 bytes | e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855
- dev-retry.stderr.log | 0 bytes | e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855
- dev-retry.stdout.log | 160 bytes | 34e2d43cfdc9d2650e4caf1783163647e43ca62679fabffdc0f7819d6732210a
- dist-manifest.json | 14910 bytes | 69e59e4b5c86f0c4ad5b940e9fef1f4a3cbe7399763f1c8384e07343edf048e8
- finish-save-final.log | 8514 bytes | f663e8e9d020c82d1f851d9a264d52dd0f43571a5e702d2988d3533a76b8266e
- focused.log | 1904 bytes | 6bfa50abb88528641ce441c74aab7ecbd9c05ba4a884b5ffa1b07f72d347b9dc
- full-unit.log | 159220 bytes | 70ae0c52fea353dbf386b5f12482927be6b9f30c7735b310f386da942810df70
- full-unit-replay.log | 156382 bytes | 34b24c845fbc8cb17885aa872c5099ec4badbf8ef366950cc0ab280f4f7eec63
- intake-source.json | 102026 bytes | 8d63d43c7202bf48c73868c8ab350552c65a556d21e98cb8127b31b0e8042fed
- isolated-timeout-fixed.log | 1326 bytes | 0e7b2aace65c6fa6c3adfaf4cafa67b45f1290604057569277b6fcddbc311eac
- isolated-timeout-replay.log | 4800 bytes | 38902794fc4aa370e9a3dbe55bef57c284c70cb4014eda1a2c80fe0d349f5d23
- legacy-cutover-e2e.mjs.before | 28067 bytes | 02e6299f9a76d0bf78fd62ab30ddfa11ea69165e724474675b2ea4faf2f63505
- LegacyCutoverRoot.tsx.before | 6704 bytes | 96ebd74500ff3e0a2dc3c6e6083d17e134e4af88af3e86eae0951fada04cc83e
- ordinary-multitab.log | 6832 bytes | c9948770ea2b8218db89f54bf58c9b2e1403e5724aaeeab0a54245e84e661cb1
- parser-01.log | 5852 bytes | c8de8d9de34c3248504328304bb4d9266ec1abc7dddbce3da399e9bd158f2e78
- parser-final.log | 5834 bytes | c82c2c3edc37467c00d14d3030b7fc1712250235b77477a6ba074487c579fb87
- pilot-manifest.json | 13347 bytes | a3c2d2c533b16b48fa2ed6eba581a7cc26c6c99ad0094e9dc14fc9884554a124
- pilot-regression.log | 3766 bytes | c765243d5908d93b173d9cd5118bf11b047632a5bd7f016cec5de2ff18bfa145
- preview01.stderr.log | 0 bytes | e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855
- preview01.stdout.log | 78 bytes | d522513388723e3d0dfec8d076715491e9e5e986b46244db5711624c465bea87
- preview-final.stderr.log | 0 bytes | e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855
- preview-final.stdout.log | 78 bytes | ddc3674b2eb9b3998d68701bacf769b29d619757773c0c925331d6678ea449fe
- privacy-final.log | 2592 bytes | 4e8298965d7be79a6bf3841feb7eb77ca99b87a4c46227a227a1224e8ee333a1
- ProfileEntryRoot.tsx.before | 4464 bytes | ec9c2d5966f8d5a2f92b3392c5690ede5284691f6e4b5bc9adf9eb1c0eed65a3
- recovery-e2e-01.log | 3788 bytes | 2dcd132be691ed5da32b2e3ae948e72c2e0a234b7615e47d9b893f2244d092fb
- recovery-e2e-final.log | 3772 bytes | c58bc6a95dbe3c7687ee932255a656c91f7590d782e8d43ff80c2fd8df6af329
- regionalFoundationDetail.test.ts.before | 5342 bytes | 7b2af30edbcfa3c3be77a645c196e52c5bcd11bcda04af5f0d9538331ed376ae
- release-gate-diagnostics.mjs.before | 18304 bytes | 382e9b4d648a68bd1c9baf02b2e5afa9413da7fda57d71d98fc58cf5ba095d1e
- release-gate-diagnostics.test.mjs.before | 27496 bytes | 1e5be41b32ef497f42352fe90103fb00ea2dfad1e05daa33fa666a675855c168
- replay-source-before.json | 102583 bytes | 6701420f596a8690e5d0d97eef017d193d240dc086a41ccc1740909594350bff
- settings-recovery-final.log | 11502 bytes | 24110486b17e7742c28dc4cc1cda0c697cd980f1b5549a3f55cfccfc2a937ff8
- source-after.json | 102583 bytes | 6701420f596a8690e5d0d97eef017d193d240dc086a41ccc1740909594350bff
- source-before.json | 102583 bytes | 92f44b6e8e25a85b55a2b32c17e80b645e00ddab2456df64213453e03e627abb
- timeout-test-patch.json | 328 bytes | 63af3a37153709f711af62a77fb1bf4f2ec88f903322d79347289ffa16e088ea
- TransactionalAppCandidate.tsx.before | 4684 bytes | 79af82a1ff7fc9c77ab4466b623a85913cc7ba23470fc53bc7cd5b1392b1e7f9
- transfer-regression.log | 1090 bytes | 2e75b2c9aa7e7ed4b87c27cb390f7b78bf6f5dd458a7f48359b3d784ddd4bb7c
- typed-evidence.json | 2045 bytes | 6bd734a1a5f1811403ef210fded6458469137c92721e49e98b5d38864afdc97b
