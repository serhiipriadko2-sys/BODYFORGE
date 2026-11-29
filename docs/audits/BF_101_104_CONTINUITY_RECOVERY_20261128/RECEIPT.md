# BF-101 / BF-104 - timestamp continuity and isolated save recovery

Date: 2026-11-28. Status: IMPLEMENTED / TESTED_LOCAL for three exact QA-file postimages. Full roadmap PARTIAL.
HEAD 4076980764e7ff25d9b04e45512c69246f20c280. Scope: QA only. No app runtime changes, owner profile or camera access, commit, push, deployment, APK or production data activation.

## Changes

- qa/finish-save-e2e.mjs | 21484 bytes | before f26de88104255ef20555970d74b9be02dd11f7292f1026bf957b73266c4f648d | after 6580344c7c432e6b512d1a6792b0f45689897e486d259b8836942fd875bc1edf
- qa/tower-squat-fixture.mjs | 2214 bytes | before 2201c53e64d7ef867c7753f249fe0e0278ed3c98ddb1003361780527165b2ecd | after b009b9a4d3a95b49026cbf37b64cc40cc29de390788f868fa9993758e44081ac
- qa/tower-squat-fixture.test.mjs | 5397 bytes | before c1aa810b96eb5eac04a86f537d15a2f3e9f710edea293607f8e2bcba78bc118b | after 7a0d75bcdbf64ac2bc27f074af01d90022779e581984be0a4a1aac3db48f086e

Finish-save: separate owned disposable browser for each race, quota and conflict case; verify origin, production and pose module digests; bounded CDP; fake media only; no service-worker registration; exact save recovery; verified cleanup.
Fixture: maintain the original 850ms initial stationary calibration margin (counter limit 900ms) and enforce 400ms during motion (counter partial-motion limit unchanged). Interrupted schedules fail closed. Positive and negative boundary tests preserve the original mixed schedules as explicit rejection cases rather than deleting them.

## Retained failures and verification

- Baseline 18/20 under mixed cadence with 500ms gap. First strict candidate: RED 3 failures, GREEN 13/13. Production finish-save 49/49; tower stopped on 534.6ms initial calibration gap (infrastructure block, cleanup verified). Revised candidate: calibration RED 1 failure, GREEN 14/14; active-motion boundary remains unchanged.
- Resource preflight was initially blocked; no OS settings or unrelated processes modified. Later preflight passed. No inference about the exact process responsible for commit pressure.
- Focused Vitest 353/353 in 21 files; TypeScript exit 0; exact artifact-boundary build, offline worker artifact and bundle gate PASS on pinned product snapshot. Entry assets/index-DZxW6t63.js | 392037 bytes | a249e4328d27936c91179b169fbeb64da329898812bc6cf5913700733159e788. QA-only overlay does not change application bytes; exact pinned build reused.
- Final overlay: two preflight rejections, 33/33 ownership+fixture tests, tower keyed v2 77/77, finish-save production 49/49 and dev 46/46, full journal 189/189 with 3 actual isolated renderer crashes, actual live fixture 14/14 and finish-save race 14/14. All 9 final gates passed expected exit; 9 owned browser cleanups verified remaining=0. Servers closed; outer runner exit 0.
- Source snapshot 471 files, physical dependencies 8705 files, production build 80 files, QA overlay 10 files verified. Canon 30/30 PASS. This is not a new whole-project Vitest run, field accuracy study, real-device test or release acceptance.

Current worktree drift versus tested snapshot: qa/local-avatar-foundation-review.ts, src/components/Avatar3D.tsx, src/lib/avatarZoneFoundation.ts, src/lib/muscleZones.ts, src/lib/zoneAssetPins.ts, src/lib/regionalFoundationLidContour.test.ts, src/lib/regionalFoundationLidContour.ts. Concurrent work preserved.
Rollback: restore each exact .before file only after confirming its current SHA-256 still matches recorded after digest.

## Evidence

- .bodyforge-qa/bf104-calibration-integration-20261128/reject-origin.log | 880 bytes | 7bad0793d74ea25cf854b2197f6f0591176ef82e49e783a46e96aba60beb60da
- .bodyforge-qa/bf104-calibration-integration-20261128/reject-sha.log | 776 bytes | ea988ad6599127b17433714612417c47dcfc800ddcaeefdfd30c6ab9ed0b47d6
- .bodyforge-qa/bf104-calibration-integration-20261128/owned-fixture-unit.log | 3215 bytes | 500913fccd43220c0f8b6b5a7395842125b834e7c21bc0a9c13d9e36bdc98b62
- .bodyforge-qa/bf104-calibration-integration-20261128/tower-v2.log | 5097 bytes | d05703faf876518f546c6adce4c88e38ae647e56c26c289a360da4b731629a6f
- .bodyforge-qa/bf104-calibration-integration-20261128/finish-preview.log | 4194 bytes | 6642c69e1e6bc3eff7f4c5f77d7eced15eaccb98aaad09e660aefdfabeb50154
- .bodyforge-qa/bf104-calibration-integration-20261128/finish-dev.log | 3977 bytes | 7e4414fa77f6d9da829df9df78c4f2453d368ce4c5efec0ae3dee8ecc9745ffc
- .bodyforge-qa/bf104-calibration-integration-20261128/journal.log | 12930 bytes | 12ab0fb08624074489439a7c09508b232a7bccc0f3b17862482c3a96156ad4aa
- .bodyforge-qa/bf104-calibration-integration-20261128/fixture-live-unit.log | 1175 bytes | 382711841c829b8e1af287b8697d17916b3588e5ce12de11a16f9ef1456b3430
- .bodyforge-qa/bf104-calibration-integration-20261128/finish-live-race.log | 1534 bytes | 8dfe4cdae88ab7d9314ccf25a7e34e0d48bb1e941288f98914fcabf90cf505bb
- .bodyforge-qa/bf104-calibration-integration-20261128/gates.json | 7594 bytes | 7989f56d1c6a74b495db9dff8084a77cd442f5ad4c3a54caee4d1dc759b17e69
- .bodyforge-qa/bf104-finish-continuity-20261128/reject-origin.log | 816 bytes | fcc821330f9d7430f460d6f63624161005a28cdf70d291b739e6f729e49c5271
- .bodyforge-qa/bf104-finish-continuity-20261128/reject-sha.log | 728 bytes | 856294addbdfba16b27e7c68e23b641289aba505150b4041c8f84ffe04a92a0f
- .bodyforge-qa/bf104-finish-continuity-20261128/owned-fixture-unit.log | 3113 bytes | f488376311e0ad83fd30dd70842e1959deea0f7e7d61a9edaeab0b64d94b62d9
- .bodyforge-qa/bf104-finish-continuity-20261128/unit.log | 2946 bytes | 32b48765501c9fa9e564b9f525685403a24b9e2c9fa9fab886d90491d735798b
- .bodyforge-qa/bf104-finish-continuity-20261128/types.log | 0 bytes | e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855
- .bodyforge-qa/bf104-finish-continuity-20261128/bundle.log | 281 bytes | b06704a94a0991846eefacc6a657b4445a736571a93f79bb4f52352db313c4d9
- .bodyforge-qa/bf104-finish-continuity-20261128/finish-preview.log | 4185 bytes | 0df8aac978d10d90e669b8d7d209d2c3360afbf41c5936b0e94db428d5f4d379
- .bodyforge-qa/bf104-finish-continuity-20261128/tower-v2.log | 1595 bytes | 1a54052cfc1522f89c4c71111a5964ff933c43df1249893bec056f6d9f3d1c56
- .bodyforge-qa/bf104-finish-continuity-20261128/gates.json | 4891 bytes | ea764a8a2990903f70e21bb123e518b4c746a2e4a113734bd10b6f68068d52b5
- .bodyforge-qa/bf104-finish-owned-20261128/reject-origin.log | 800 bytes | 58c7fdf8ac65f1aaa522cb1d51e1b54c4ab5abef9d1fd85e4198cb5a64103871
- .bodyforge-qa/bf104-finish-owned-20261128/reject-sha.log | 716 bytes | b4f551a35e82cecc4cdab31368d92265dfd3802dfb3c55f773425a9b537289e0
- .bodyforge-qa/bf104-finish-owned-20261128/owned-fixture-unit.log | 3876 bytes | 95d337382e687486a525ab0378b6b14025b568df7255d78843432d8129ee1d76
- .bodyforge-qa/bf104-finish-owned-20261128/gates.json | 1438 bytes | c3a667b341db28b2b39943796635f87c22aa5b38269826e7f5c55678eb33b624
- .bodyforge-qa/bf101-fixture-continuity-20261128/red.log | 3781 bytes | 538c01042734fcdf5cb7772198efd6b309ce819a0c970f94b9ffaecf2b312a3d
- .bodyforge-qa/bf101-fixture-continuity-20261128/green.log | 1076 bytes | 69ddccda388f535f60f0345db282a6e07a9c4d88e8c6e760ae5f59fcb99f1a01
- .bodyforge-qa/bf101-fixture-continuity-20261128/unit-gates.json | 330 bytes | 1d39a50c4a34a297eb6c0f9fb4b129a29d9bc322a231ad5014667e2ad1aaad02
- .bodyforge-qa/bf101-fixture-calibration-20261128/red.log | 2206 bytes | 56bb0028299e7b328c56f4cb902f09aaad8a671b6f8ee6fcaf7ec59396ce6552
- .bodyforge-qa/bf101-fixture-calibration-20261128/green.log | 1172 bytes | 3af8fc4f0d86c660afbf67f1fec78f7295d74dfff48c31ff2f8e6bf2d26e3122
- .bodyforge-qa/bf101-fixture-calibration-20261128/unit-gates.json | 330 bytes | 297e0e4cbcb5c1bbf110c69fdeed1ac65e3532e6c1acbe93c2860f05a4325645
- .bodyforge-qa/bf104-calibration-integration-20261128/promotion-receipt.json | 9517 bytes | 2b0bba98ba0ee60343f6ea0374d737cae5fa02d888266c90f77156a3b9a9995e
- .bodyforge-qa/bf104-calibration-integration-20261128/run.mjs | 14102 bytes | f7d15b66f65aa8a9d39d60a54274984512801db5c1e92fa8cb37e68f51e5d674
- .bodyforge-qa/bf104-calibration-integration-20261128/intake.json | 689 bytes | 38ebcbb7592dc1715eb0dc0183fe869ffb68a325f421ef2b9391418094f9fde8
- .bodyforge-qa/bf104-calibration-integration-20261128/overlay-manifest.json | 1497 bytes | 856d6f98338bc318e9e0584c06a998970d03b1f7859b23bc38c925220fe04d3d
- .bodyforge-qa/bf104-calibration-integration-20261128/changes.json | 1414 bytes | cabfb86730780105ac8c85da500628233cd074d50dcbbc467e4598e0e9469354
- .bodyforge-qa/bf104-calibration-integration-20261128/build-before.json | 12490 bytes | 4125498466549481a914b5f1894b3eab78c7be3ae4211f0279d1e2d89f8ed88f
- .bodyforge-qa/bf104-calibration-integration-20261128/live-drift.json | 267 bytes | 2e1d88b05d85eea320aab2db5372bf69d1be54e332327791dd4ebf6c2b74b9b9
- .bodyforge-qa/bf104-finish-continuity-20261128/source-frozen.json | 73021 bytes | 2f0db0449bdcc88af56e94ed0cec20752ad7bc36945a3c15eae0b78d1c7b6b98
- .bodyforge-qa/bf104-finish-continuity-20261128/dependencies.json | 1571260 bytes | 0fdc382c30cb50bb6ab93096a4ad7c9fbbccc2d007e2e898a17fac69db58604e
- .bodyforge-qa/bf104-finish-continuity-20261128/build-before.json | 12490 bytes | 4125498466549481a914b5f1894b3eab78c7be3ae4211f0279d1e2d89f8ed88f
- .bodyforge-qa/bf104-finish-continuity-20261128/worker-artifact.json | 328 bytes | ccd1307f7e88f9f7746c0111c8cad4549764da3ad579730a39884b64d963f843
- .bodyforge-qa/bf104-finish-owned-20261128/resume.mjs | 13280 bytes | 47fc3f8c6e288a80a85717feead0e71269c2d522f65e560078060dcfb2261510
- .bodyforge-qa/bf101-fixture-calibration-20261128/change.json | 984 bytes | a87aa79c9113d7060027c5f74978d4ecb51110af9c7d0f767d161710e575dc04
- .bodyforge-qa/bf101-fixture-continuity-20261128/change.json | 984 bytes | f6ec3345570a14374cfee13a5d0be45f95e70a388f896f908594ac9dc76e947e
- .bodyforge-qa/bf104-finish-owned-20261128/finish-save.before | 18807 bytes | f26de88104255ef20555970d74b9be02dd11f7292f1026bf957b73266c4f648d
- .bodyforge-qa/bf101-fixture-calibration-20261128/tower-squat-fixture.mjs.before | 1738 bytes | 2201c53e64d7ef867c7753f249fe0e0278ed3c98ddb1003361780527165b2ecd
- .bodyforge-qa/bf101-fixture-calibration-20261128/tower-squat-fixture.test.mjs.before | 2348 bytes | c1aa810b96eb5eac04a86f537d15a2f3e9f710edea293607f8e2bcba78bc118b
