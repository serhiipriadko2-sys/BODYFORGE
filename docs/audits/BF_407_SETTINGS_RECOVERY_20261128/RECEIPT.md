# BF-104 / BF-407 - settings optional-chunk recovery, 2026-11-28

Status: IMPLEMENTED / TESTED_LOCAL for the exact QA-file postimage; full unit gate PASS for pinned source snapshot. Overall roadmap remains PARTIAL. No app runtime source change, owner profile, real camera, APK, commit, push or deployment.
HEAD: 4076980764e7ff25d9b04e45512c69246f20c280. Existing dirty work preserved.

## Change

- qa/settings-recovery-e2e.mjs | 13970 bytes | before 468b48967c54bdf3f0ff9e4f70091d7f13de7d606a67a29dec76b16ee4fb5516 | after e29d57585a5fd59b6d10c76c825022c59a4455e4633c58239a57fad5e3250d6d
- Replace legacy first-page discovery and direct process kill/remove with identity-bound owned browser/page and verified cleanup. Require explicit loopback development origin or measured SHA-256 production entry. Use separate evidence directories, no-overwrite screenshots, bounded CDP waits, error-aware navigation and explicit camera/service-worker-registration guards.
- Preserve the two existing missing-chunk tests and add the currently lazy-loaded OfflineReadinessPanel. Verify the exact requested local script and module-specific visible loading feedback, then inject failure. Verify recoverable navigation, 44 px reload control, actual touch reload, unchanged primary profile bytes, no reward, no camera or registration, and four viewport widths.

## Gates

- Two expected preflight rejections before browser launch; 19/19 owned-browser tests; 291/291 focused tests across 13 files; TypeScript exit 0; exact artifact boundary build and lazy bundle gate PASS.
- Production browser 61/61; dev browser 60/60; actual working QA file on the same production build 61/61. Three fault cases per run; all three browsers verified closed (remaining=0). 21 PNGs verified for file signature, size and digest; independent visual scoring not claimed.
- Full single invocation: 143 files, 1381 tests passed, 3 conditional skips, no unhandled errors, exit 0, no timeout. Existing 300s release cap, unchanged test thresholds. Private asset/optional review cases remain skipped in this portable snapshot.
- Read-back: 469 exact source/QA files, 8705 dependency files, 80 distribution files. Distribution 36039021 bytes; entry assets/index-DhPdT-0W.js SHA-256 4d7a3af3008e4a9d490bb11bc268ecafc614a33892c0a1c4bcff0e95c1d2202a; start JS 392037 bytes (21.1% below historic baseline). Offline worker 52348 bytes, 86 cache entries; registration and inference not exercised in this test. Canon 30/30 PASS.
- First candidate preparation failed on a replacement-string metacharacter before any working QA file was changed. Corrected with a literal replacement callback in V2. Failed runner retained; no app defect inferred.

Current worktree drift versus verified input at final read-back: src/components/Avatar3D.tsx, src/lib/avatarZoneFoundation.ts, src/lib/muscleZones.ts, src/lib/regionalFoundationOptics.test.ts, src/lib/regionalFoundationOptics.ts. No claim of release or live public acceptance.
Rollback: restore exact settings-recovery.before only if the live SHA-256 still matches recorded after digest. Do not revert unrelated work.
Next: migrate remaining independent legacy browser harnesses, verify complete release gate inventory and real-device/field acceptance; do not activate owner migration or distribute without required approval.
Reference: https://developer.chrome.com/docs/devtools/remote-debugging/local-server ; https://chromedevtools.github.io/devtools-protocol/

## Evidence

- .bodyforge-qa/bf407-settings-owned-v2-20261128/reject-origin.log | 75 bytes | a59d5a02729235841a6489e6af72180cc7f9b85dd827fc5bdd2628c8abc5d6d1
- .bodyforge-qa/bf407-settings-owned-v2-20261128/reject-sha.log | 117 bytes | b3f05647b4b0429f8498e52cd594c3e1aaa645568d07b9226869a58fc0f8d076
- .bodyforge-qa/bf407-settings-owned-v2-20261128/owned-unit.log | 2157 bytes | 784595e31c88d8534a579fff47cf3ec9646b55a78c641536129c2c292cedf257
- .bodyforge-qa/bf407-settings-owned-v2-20261128/unit.log | 2082 bytes | 7ca8c41f6eb601053e96bf9b3a39d54fe199b1fde7e601cc58bd6e9075b6e053
- .bodyforge-qa/bf407-settings-owned-v2-20261128/types.log | 0 bytes | e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855
- .bodyforge-qa/bf407-settings-owned-v2-20261128/bundle.log | 281 bytes | 4f350fe59abf9ee050da2953fd8b2ef05d86ff686124065f96b86ba911aad122
- .bodyforge-qa/bf407-settings-owned-v2-20261128/settings-preview.log | 5442 bytes | c7cc530d72141b2d9a7672cc7daaf89f4999cd40bae6d4a040baf7c086b9004b
- .bodyforge-qa/bf407-settings-owned-v2-20261128/settings-dev.log | 5362 bytes | 31e33d9139fa849a17207de638218520b91fbaab20f4b21514bce62f89661f91
- .bodyforge-qa/bf407-settings-owned-v2-20261128/settings-live.log | 5421 bytes | 75b9c32e89f5248911d6dc950b7909bcbeab16ef448ec851dbcf7e8352943586
- .bodyforge-qa/bf407-settings-owned-v2-20261128/full-unit.log | 68484 bytes | 68f9c79bec6f95859a216eb7e929c98bc19c4d4e7aa11ed80e6312ebc36500f3
- .bodyforge-qa/bf407-settings-owned-v2-20261128/preview-shots/settings-OfflineReadinessPanel-failure.png | 65546 bytes | 769767ba67ab3c80c6c6adfbea4b5b08026abdd2879a57c4c701afe6220a6a96
- .bodyforge-qa/bf407-settings-owned-v2-20261128/preview-shots/settings-ProgressBackupPanel-failure.png | 65546 bytes | 769767ba67ab3c80c6c6adfbea4b5b08026abdd2879a57c4c701afe6220a6a96
- .bodyforge-qa/bf407-settings-owned-v2-20261128/preview-shots/settings-SettingsFaq-failure.png | 65546 bytes | 769767ba67ab3c80c6c6adfbea4b5b08026abdd2879a57c4c701afe6220a6a96
- .bodyforge-qa/bf407-settings-owned-v2-20261128/preview-shots/settings-recovered-320.png | 78980 bytes | c42e3eee12e1326881289628f4e180277af8039603c6366bc3e700dc117ab7c7
- .bodyforge-qa/bf407-settings-owned-v2-20261128/preview-shots/settings-recovered-360.png | 85829 bytes | 01388405df91d4a5511c9d8e2bfeae0730fd78c2e942d6a5575bd51672c7a4e2
- .bodyforge-qa/bf407-settings-owned-v2-20261128/preview-shots/settings-recovered-390.png | 86587 bytes | 51a0d8a9bad2aa2dcfeeaa3f45f6193e6fa9b9aad2b5f79bd9d497d26d561781
- .bodyforge-qa/bf407-settings-owned-v2-20261128/preview-shots/settings-recovered-428.png | 92126 bytes | 0919c8af4ee0abb0e9a616f202a4f1cbf3decf980b789acb0632606ff680becf
- .bodyforge-qa/bf407-settings-owned-v2-20261128/dev-shots/settings-OfflineReadinessPanel-failure.png | 65542 bytes | acae4ddc4d11fa75b631a6f07e693374dc775c4c3079ea2156552d670dea2b08
- .bodyforge-qa/bf407-settings-owned-v2-20261128/dev-shots/settings-ProgressBackupPanel-failure.png | 65542 bytes | acae4ddc4d11fa75b631a6f07e693374dc775c4c3079ea2156552d670dea2b08
- .bodyforge-qa/bf407-settings-owned-v2-20261128/dev-shots/settings-SettingsFaq-failure.png | 65542 bytes | acae4ddc4d11fa75b631a6f07e693374dc775c4c3079ea2156552d670dea2b08
- .bodyforge-qa/bf407-settings-owned-v2-20261128/dev-shots/settings-recovered-320.png | 79031 bytes | 77db9deca919a86095453e748553520c32a583768a0dd612673ceb192d083ea1
- .bodyforge-qa/bf407-settings-owned-v2-20261128/dev-shots/settings-recovered-360.png | 85828 bytes | 5d6da335346b7c0606537060f49162657fcb082afeb629946d97fd40926cb0af
- .bodyforge-qa/bf407-settings-owned-v2-20261128/dev-shots/settings-recovered-390.png | 86585 bytes | d92c953ac04b60008725e35cbeda005b422683c246274bc2417d412d100a8864
- .bodyforge-qa/bf407-settings-owned-v2-20261128/dev-shots/settings-recovered-428.png | 92120 bytes | 6dd014b905da71610675440b71364b011a7a359c5f7e26530034cb493000108d
- .bodyforge-qa/bf407-settings-owned-v2-20261128/live-shots/settings-OfflineReadinessPanel-failure.png | 65546 bytes | 769767ba67ab3c80c6c6adfbea4b5b08026abdd2879a57c4c701afe6220a6a96
- .bodyforge-qa/bf407-settings-owned-v2-20261128/live-shots/settings-ProgressBackupPanel-failure.png | 65546 bytes | 769767ba67ab3c80c6c6adfbea4b5b08026abdd2879a57c4c701afe6220a6a96
- .bodyforge-qa/bf407-settings-owned-v2-20261128/live-shots/settings-SettingsFaq-failure.png | 66018 bytes | 249271549e8be96a3fbc71b4b9fda8edec2ea008cfe00dea941f84dd0d619bee
- .bodyforge-qa/bf407-settings-owned-v2-20261128/live-shots/settings-recovered-320.png | 78980 bytes | c42e3eee12e1326881289628f4e180277af8039603c6366bc3e700dc117ab7c7
- .bodyforge-qa/bf407-settings-owned-v2-20261128/live-shots/settings-recovered-360.png | 85829 bytes | 01388405df91d4a5511c9d8e2bfeae0730fd78c2e942d6a5575bd51672c7a4e2
- .bodyforge-qa/bf407-settings-owned-v2-20261128/live-shots/settings-recovered-390.png | 86587 bytes | 51a0d8a9bad2aa2dcfeeaa3f45f6193e6fa9b9aad2b5f79bd9d497d26d561781
- .bodyforge-qa/bf407-settings-owned-v2-20261128/live-shots/settings-recovered-428.png | 92126 bytes | 0919c8af4ee0abb0e9a616f202a4f1cbf3decf980b789acb0632606ff680becf
- .bodyforge-qa/bf407-settings-owned-v2-20261128/run.mjs | 25592 bytes | fdc307031bc97cc95c4e67ac41bf2e82cd99ef3b26954eb0e1e161dcd5fea3ea
- .bodyforge-qa/bf407-settings-owned-v2-20261128/full-unit.mjs | 3936 bytes | 124a12ff7c6a3648b957bcc3f544e5cc0ca67cc595a1fec213787a73d324257e
- .bodyforge-qa/bf407-settings-owned-v2-20261128/intake.json | 647 bytes | 51e71a00119563ea9834173d000188ddf0437b4bbc28c8f7b5d6329f4670961c
- .bodyforge-qa/bf407-settings-owned-v2-20261128/change.json | 700 bytes | b2f67208130392e33dc3c13266d228e38e0bc5f998480542590a4335fc23b8d2
- .bodyforge-qa/bf407-settings-owned-v2-20261128/settings-recovery.before | 10751 bytes | 468b48967c54bdf3f0ff9e4f70091d7f13de7d606a67a29dec76b16ee4fb5516
- .bodyforge-qa/bf407-settings-owned-v2-20261128/settings-recovery-e2e.mjs | 13970 bytes | e29d57585a5fd59b6d10c76c825022c59a4455e4633c58239a57fad5e3250d6d
- .bodyforge-qa/bf407-settings-owned-v2-20261128/source-live-before.json | 72695 bytes | d3ba12b3026bd64ab2bf9ed7a4fe9fc3f38df624dd2af62acf59675fa4c4aecb
- .bodyforge-qa/bf407-settings-owned-v2-20261128/source-frozen.json | 72695 bytes | b0ba1040009890034ab06dacfd42eb13b25e0806c3d02d34bce05d5242193122
- .bodyforge-qa/bf407-settings-owned-v2-20261128/source-frozen-after.json | 72695 bytes | b0ba1040009890034ab06dacfd42eb13b25e0806c3d02d34bce05d5242193122
- .bodyforge-qa/bf407-settings-owned-v2-20261128/dependencies.json | 1571260 bytes | 0fdc382c30cb50bb6ab93096a4ad7c9fbbccc2d007e2e898a17fac69db58604e
- .bodyforge-qa/bf407-settings-owned-v2-20261128/test-scope.json | 503 bytes | 446cdc794e500ad7a3d648c74414a7b2cb48d25af3a7cf640a53abdaefa686b3
- .bodyforge-qa/bf407-settings-owned-v2-20261128/build-before.json | 12490 bytes | 9524a11163d2e4bfc81902383df1b756de7a93ca81f46380629f8c42eefbbd6a
- .bodyforge-qa/bf407-settings-owned-v2-20261128/build-after.json | 12490 bytes | 9524a11163d2e4bfc81902383df1b756de7a93ca81f46380629f8c42eefbbd6a
- .bodyforge-qa/bf407-settings-owned-v2-20261128/worker-artifact.json | 328 bytes | e051111cda1ce3ac2161ad201251e3adedac6d497d94f8d2f2118e0a07de868a
- .bodyforge-qa/bf407-settings-owned-v2-20261128/gates.json | 4964 bytes | e8340f8d497945d285b03acc84089bcc085df747d69c5561de7ef470a17afbee
- .bodyforge-qa/bf407-settings-owned-v2-20261128/promotion-receipt.json | 6054 bytes | 67f2b02e0a4f7fd53f7af7d56659d52bb6b280b1cc4ad39265c1b66add1d2d66
- .bodyforge-qa/bf407-settings-owned-v2-20261128/full-unit-gate.json | 601 bytes | 3afa4260c13a2d4b969b1102cac3554439fa04a4fa7260fdff47af5e4d1f8aab
- .bodyforge-qa/bf407-settings-owned-v2-20261128/live-drift.json | 2 bytes | 4f53cda18c2baa0c0354bb5f9a3ecbe5ed12ab4d8e11ba873c2f11161202b945
- .bodyforge-qa/bf407-settings-owned-20261128/run.mjs | 25585 bytes | b1283fb33070613f4e947265d9eb52753d184c788e171bd3bbcfc0ce6018749d
