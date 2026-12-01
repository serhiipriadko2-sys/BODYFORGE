# BF-102 same-origin V3 cutover candidate — checkpoint receipt

Date: 2026-11-30. Workspace: E:/github/BODYFORGE. HEAD remains 3941ea8d8e2f90cd14290201d7a16056059f425a.
Status: IMPLEMENTED_LOCAL / VERIFIED_LOCAL (synthetic browser and source gates). Production activation: NOT_PERFORMED. BF-102: OPEN at production boundary.

## Scope and design
- Eight new source/QA files and ten modified source/QA files, exact before/after hashes in batch-source.json; existing dirty changes retained. No dependency or lockfile change.
- Separate compiled /cutover candidate stages a complete quiet legacy snapshot with canonical source and core digests. Source and target must match again before retirement and activation. Retired legacy data is retained. The new packed V3 wallet is the only mutable wallet on the candidate route.
- Retirement marker deliberately cannot be interpreted as a replacement operation. Actual current compiled ordinary route on the same origin rejects it. A transaction abort after writing the marker retains the staged receiver; explicit exact-evidence resume is required. No automatic fallback or empty bootstrap.
- Foreign experimental authority, missing target, missing marker, changed source, late legacy drift and stale V3 writers fail closed in the tested scenarios. Storage events cover scoped legacy keys; durable journal changes are re-observed on focus/reopen, not guaranteed immediately.
- No service worker registration in cutover candidate. No production routing, physical camera/phone, actual player data, APK, commit, push or deployment performed. Ordinary dist has no cutover action controls. Ordinary entry remains legacy.
- ADR: ADR_CUTOVER.md (SHA-256 233a4c6029e93edab52f26acab59c2d1d29c21b271e0b71120ff2096132522ca).

## Verification
- Final focused Vitest: 38/38; release evidence parser: 29/29; TypeScript PASS; JS syntax PASS.
- Full serial Vitest: 175/175 files, 1677 passed, 1 skipped, 0 failures, 156.16 s.
- npm run build PASS; qa:bundle PASS, ordinary entry 396965 bytes, gzip 122271, camera chunk 154276, 20.1% below baseline 496761. Existing >500 kB avatar chunk warning persists.
- qa/privacy-server-e2e.mjs: 17 PASS.
- qa/legacy-cutover-e2e.mjs: 119 PASS in each of two independent compiled runs, identical artifact inventories.
- qa/transactional-pilot-e2e.mjs: 251 PASS.
- qa/finish-save-e2e.mjs: 49 PASS, three cases.
- qa/profile-transaction-e2e.mjs: 824 PASS including 1024-row history.
- qa/legacy-transfer-e2e.mjs: 55 PASS.
- qa/journal-e2e.mjs --dedup-only: 42 PASS.
- qa/multitab-e2e.mjs: 37 PASS in this run; A saved 110, B rejected as conflict, final 110, backup 100. Prior stale-read counterexample is NOT refuted by a passing run. Default legacy route still has no strict cross-renderer freshness guarantee.
- All seven typed browser scenario kinds passed; eight reports including repeated cutover. Owned browser cleanup and preview/dev server shutdown confirmed.
- Source manifest before and after identical; final independent readback 563 files, 39933214 bytes. All intended preimages verified, diff check PASS, no tracked secret-pattern hits in this batch. VS Code BODYFORGE window observed.

## Artifact receipts
Canonical inventory digests (sorted path/bytes/file SHA-256):
- Ordinary dist: 85 files, 36068991 bytes, SHA-256 6b89190b2e1b2d0fca3bede354a12e843145df8348677151d670813b07a0a799. Entry index-D-WDD9c-.js SHA-256 c79cc2ae519ea700f3aedae0feb2a7e0bc33acb28719d08ccb3f50c3a74c498d.
- Cutover: .bodyforge-qa/compiled-cutover-jEfMpZ and compiled-cutover-PD1kW3; 85 files each, 36088155 bytes each, SHA-256 094972daf1fa80ef0e06367c45d9ba73c6af79633d3cfb1b767d9cf1b49692c7. Both independent inventories re-read and exactly equal.
- Pilot regression: .bodyforge-qa/compiled-pilot-4EHEdq; 85 files, 36097532 bytes, SHA-256 a3483903d860c282819b53db62718c57a140c59bad9d6ee74dcea1980b00e5b3.
- Source manifest file SHA-256 0becc3c624b8ed342bb006152e76c647a44bbfe2759c5fb5bd16bcb34498afc9.
- Batch manifest file SHA-256 4aaa4e38f074ad4338741cfe010d0ccaad34a8ebe2d0e8a73612f0ad187483c3.

## Limitations and next dependency
LocalStorage plus cooperative locks cannot revoke every historical/noncooperating client or prove globally fresh source bytes. Late conflicting data is retained and blocks re-open on observation; no automatic merge. Missing retired receiver must not reopen the legacy wallet; safe reverse recovery is not yet implemented. Simultaneous loss of both authority records is not distinguishable from a new environment. Existing worker/cache installation and historical binary coverage need a dedicated production boundary. Full release suite, full journal crash suite and physical phone tests were not run in this batch. No AAA certification or readiness for owner-wallet migration claimed.
Next: explicit production entry authority selection, worker/version fencing and durable recovery proof before any owner-profile activation; leave existing legacy multitab gate mandatory.

Delta: staged same-origin transition and regression gate; D: exact manifests and logs; Omega: local verified only; Lambda: revise if source/target divergence, older binary or cache bypass, missing receiver recovery, or broader release gate fails.

## Evidence file inventory
Relative to .bodyforge-qa/bf102-same-origin-cutover-20261130. SHA-256 hashes of actual files:

- batch-source.json | 4303 bytes | 4aaa4e38f074ad4338741cfe010d0ccaad34a8ebe2d0e8a73612f0ad187483c3
- candidate-regression.log | 5678 bytes | f9b6c8ac1fc79f9c04a1db5513c4ad6f844ade60b3d9139be5184a6fe5b27d87
- cutover-e2e-01.log | 3226 bytes | d21cb2a0d87f160a86842113d6cafd02c105334f4254e5a3ca1a155141a8f139
- cutover-e2e-final.log | 3284 bytes | dfcef158d382ae7252f63d0f2b9875518f776dcee5c5328de894911092f3a9bc
- cutover-e2e-repeat.log | 3284 bytes | b230573a6d80a8e8c89ebfa87ec038797d97d1b41855d2410b3f777a4737230e
- cutover-manifest.json | 13333 bytes | 9c93a472f26ae91632658069db1b5d6b368cc6ae55e6b92e5ece7417c0220903
- dedup-regression.log | 7196 bytes | 94975aa6da7d94ad21d912862ef0f786e29dd280a3294c1f2783d0016019413c
- dev-final.stderr.log | 0 bytes | e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855
- dev-final.stdout.log | 160 bytes | c12973a6c217543946e8c0530fb1fefd4508fd2d9917880548dd32469084b1b2
- dist-manifest.json | 13295 bytes | 9e5505b9896548af2ef21d05c0925dc05786b8893c258508d9bac388b4ae1474
- finish-save-final.log | 8518 bytes | f1a880476e40e7bb079b9417643d8781b759c58da7910912447fc915eef84364
- focused-01.log | 2340 bytes | 11ffd1f6ca97b7a0060aab23459ef72f5a401edba5e3d5dc7bf1b949109fc143
- focused-final.log | 2340 bytes | b28295157ec11d4068b5ea307612d0fb6916f489471264dcf275845c39d100c4
- full-unit-serial.log | 156030 bytes | d8b13d63abfeb7d0b62621167e5d0a1f1359cda92cb9970a5342b199886d5b73
- legacy-cutover-e2e.mjs.before-hardening | 23524 bytes | eba20f30435e71b3c1d9b4776a56494756905e4c4cbd5bc1c1ceafb7cfbcb684
- LegacyCutoverRoot.tsx.before-hardening | 6848 bytes | d3f4a5fc05672ee2b801cdd0508f77ff027664a5570615a62bf36b1287f9967e
- ordinary-build-01.log | 7774 bytes | 956807476c10c236636eb465a720999418caf68c9c86cd2915668e2aabff7e4e
- ordinary-build-final.log | 7774 bytes | dcab32473e014a41f87537060ea0a0fd1d1bdb5173862b061c9a9fb8a863f3f6
- ordinary-bundle-01.log | 1442 bytes | b2b43d5bfcf24ef1a3e2c99578e4db8160d3ca2cf380744ab4f9171a82c2237a
- ordinary-bundle-final.log | 1446 bytes | e2299702b5c17680ebbc4b7cabe781a5e20728fb56259faf8ff195765aca331d
- ordinary-multitab.log | 9636 bytes | b6702351504efcf0755ea9196434b4114ca9c4b3a6f5ad484566250e09459034
- package.json.before | 2325 bytes | 82b6f1e4236a4762af1afe4a7046a154954aaa2f2488c86a4782346165932d63
- parser.log | 5846 bytes | ae0f9e94eb74527d17e52fd0f633abc89ec896c2433c5c694e2bbea7c96f93ae
- pilot-manifest.json | 13348 bytes | 475eaa601ed3c6fdb67110fc9240551d90f4ca1305f92d7e1f2a5b2a8704cb77
- pilot-regression.log | 3766 bytes | 3640f36848f3277bec0f481adc2f3b744975349b1d8899476ef6ec443a23ad8c
- preview01.stderr.log | 0 bytes | e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855
- preview01.stdout.log | 78 bytes | 3f6bc33ba3e28340991194d731cdb51ab0724342cdd88d2146d4571fa543dc61
- preview-final.stderr.log | 0 bytes | e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855
- preview-final.stdout.log | 78 bytes | ce6d2f1a2e490dabc59c7693c3eba8022c11ebf3cc6aeb0474e3c2918c8abf7c
- privacy-final.log | 2592 bytes | 4e8298965d7be79a6bf3841feb7eb77ca99b87a4c46227a227a1224e8ee333a1
- profileCutover.test.ts.before-hardening | 11762 bytes | da80f80e11b0b9735ca79d8b81d20f2c32b2cacc178ba7c71a9aaca2c1644c49
- profileCutover.ts.before-hardening | 13825 bytes | 28a2a9df2c22cd59886b2229171d19db4673665591ac3d8634e3ba5c4d44f4b7
- profileCutoverBrowser.ts.before-hardening | 2834 bytes | 29863becfbae43b7fe1eb446c80e2ff5274fbb93e3d1df405af7f0629e251a61
- profilePackedAdapter.ts.before | 8756 bytes | 0f43aa269d58c12305b3525cdf7b593e62fd788eb836d922259df358199b02eb
- profilePilot.test.ts.before | 12932 bytes | 5116cd974dc5b1f73bb23da321d538448fe056f4360adc7731f4a6e1b73a6673
- profileTransactionSnapshot.ts.before | 4819 bytes | a2cc1e9fbe36778ed25db5e9a46976a453da7214aefac3f899ed926f5a5177e2
- profileTransactionView.ts.before | 4857 bytes | e78726e381baa974d6b3e1f51fde6877df28690cddf548ce09345c632e279293
- release-gate-diagnostics.mjs.before | 17507 bytes | 321ce41ecbfc392c351787386e0234dd6fc8b6be10f409b089055f5dc9c3a828
- release-gate-diagnostics.test.mjs.before | 25979 bytes | 4b0ebeb3ffe775df085caed472bad6cd6a13a49cc26e889d2facc5690b135be1
- release-gates.mjs.before | 20975 bytes | 310513b378df3625d47bb605a7cabbc9a0d1144aa5420dc2cd069c1bf0ed75ae
- source-after.json | 101298 bytes | 0becc3c624b8ed342bb006152e76c647a44bbfe2759c5fb5bd16bcb34498afc9
- source-before.json | 101298 bytes | 0becc3c624b8ed342bb006152e76c647a44bbfe2759c5fb5bd16bcb34498afc9
- TransactionalAppCandidate.tsx.before | 4469 bytes | d8eb6a670698ea13f591f59bc62c8fe2ad9b3b19a106bd8b96207a4e9e82e5f8
- transactional-pilot-build.mjs.before | 8827 bytes | 2986e377524e541267a9c98e144ee1d56e71451906f9288ff2bd28b82d603bbe
- transfer-regression.log | 1090 bytes | fa0b62cbe71d1ebd2a104f11bc58cb242925d90ba3c0fe6799c6c9e0290ea893
- typed-candidate-regression.json | 206 bytes | d92efd32f04ddac26e110ed3cff47dd2df862a66c356d9c483dd3083bb746b43
- typed-cutover-e2e-final.json | 206 bytes | 8cf98a4d677545b2837a2603e58dfc81a55feefbbdda5f1bee948b393cb6aeb6
- typed-cutover-e2e-repeat.json | 206 bytes | 8cf98a4d677545b2837a2603e58dfc81a55feefbbdda5f1bee948b393cb6aeb6
- typed-dedup-regression.json | 228 bytes | 3e1c6c33988e4abbabc97f2893ce91aa2cf4b929b23884b3a0302d65611eb5fb
- typed-finish-save-final.json | 204 bytes | 6423a62711b97437fcc0f158d46d43a860f335feeacc2c9723be28b6f308cde0
- typed-ordinary-multitab.json | 204 bytes | 439a8fdb68c09573a1bff1206cb878b93a405e554afb7b3dacc9da43b7d388ac
- typed-pilot-regression.json | 206 bytes | 19b6f116e2efd402fb4cf5a88e7ab19cd34a0921c45dbba2c2386f573297a41f
- typed-transfer-regression.json | 204 bytes | 3bd029ae5875be8510aaf8c80332e13c94998d993ce216f561f2803bb6295954
- types-01.log | 0 bytes | e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855
- types-02.log | 0 bytes | e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855
- types-final.log | 0 bytes | e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855
