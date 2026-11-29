# BF-102 / BF-104 - Deterministic isolated resilience QA and journal regression

Date: 2026-11-28. Status: IMPLEMENTED / TESTED_LOCAL_PINNED. General roadmap: PARTIAL.
HEAD 4076980764e7ff25d9b04e45512c69246f20c280. No runtime product changes, dependency changes, APK, commit, push, deployment, owner profile or physical camera access.

## Changes

- qa/resilience-e2e.mjs | 29608 bytes | before cf93737015a813fda3c4e1c947d9335edce9de8297055316fce855e1b7945390 | after c2ef5370cf69757e390cd76becc4fa60437ed24c85c51281ba6d5b14b8ad8bf1
- qa/resilience-pose-fixture.mjs | 2525 bytes | before new path | after 571f340cb07d4e48628fb4fbc8f24ed793dc3d05dec8589b583a010220600a97
- qa/resilience-pose-fixture.test.mjs | 4258 bytes | before new path | after 4670a724c6d4421e0eeb37e3dee3170662b5fa120e417150bd3feabc9d2a3d4a

Resilience QA now replaces both model initialization and pose inference with a deterministic test-only fixture. The fixture records creation, close, repeated close, stale inference, invalid calls and resolver rejection. The browser test restricts page HTTP(S) requests to the owned loopback origin with Fetch interception, disables external DNS resolution for its own browser and observes the external request count. This is a page-level QA boundary, not a system firewall or proof of app-wide egress policy.

RED: original inference-only fixture under the same isolated-network policy attempted two external runtime loads, was blocked before sending the intercepted requests, and reported explicit initialization failure. Exit 12 as expected, owned browser cleanup verified. The failing baseline is retained. GREEN: 73/73 assertions, 0 intercepted external HTTP(S) requests, no guard error, one owned browser cleanup. Cancel/restart/pagehide closes model instances once; late zoom completion cannot revive obsolete state; resolver rejection creates no model; previous storage and 3D-fallback assertions preserved. Synthetic media only; does not establish real WASM/GPU inference quality or offline readiness of production.

## Verification

- Fixture node:test: 5/5, repeated on live promoted files.
- Multitab: 37/37, exact primary and backup, lock cancellation, purchase retry, no duplicate reward.
- Dedup: 42/42, real IndexedDB, 65 credited identities versus last-60 visible history, quarantine/export and no second payout.
- Full journal: 189/189, 3 actual isolated renderer crashes with recovery and exact read-back, 6 synthetic motion-boundary samples with no timing failure. No physical power-loss proof.
- RED and all 4 targeted browser runs: 5 owned browser cleanups with remaining=0. Dedicated dev server closed. Final full release runner: 35/35 checks, no replay, exit 0. Unit/type/build/bundle, native source policy, privacy, synthetic tower, finish-save, settings, catalog, mobile and source/artifact read-back passed. Total targeted green browser assertions 341 (not distinct product guarantees).
- Frozen source 492 files; dependency manifest 8705 files; production distribution 80 files. Entry SHA256 52530b24c140195869096f9f41e05a2a0ff28c53e97b3e001d509b0bd37e0c1d. Source manifest SHA256 399ae9b1c197d642188b5f345be3b84e4329c7b60983825f442856c8466689c3. Canon 30/30 PASS.

The final full release run used the same frozen source as targeted testing. Release command currently does not include resilience/multitab/journal/dedup as mandatory child gates; these were separate local runs. Do not equate this evidence with clean-commit CI or field acceptance. Screenshots were captured by the test, not independently visually reviewed.

## Live read-back and rollback

Current scoped worktree differs from the tested snapshot in 8 paths (concurrent avatar work preserved):
- qa/local-avatar-foundation-review.ts
- src/components/Avatar3D.tsx
- src/lib/avatarZoneFoundation.ts
- src/lib/muscleZones.ts
- src/lib/regionalFoundationNasalVisibility.ts
- src/lib/zoneAssetPins.ts
- src/lib/regionalFoundationNasalShape.test.ts
- src/lib/regionalFoundationNasalShape.ts

All three promoted target hashes still match. Restore only the original resilience-e2e.mjs bytes from its .before file if current SHA256 still equals after. Remove new fixture files only if their SHA256 still equals the recorded postimage; preserve any concurrent edits. No full worktree reset.

## Evidence

- .bodyforge-qa/bf104-offline-resilience-20261128/promotion-receipt.json | 5318 bytes | e9dbbd6ee9df26355f94b8b41d35322ba4e32039b7e19bbefc4b0ec73100a322
- .bodyforge-qa/bf104-offline-resilience-20261128/intake.json | 801 bytes | cf69e0f44f0a8ff3b9447372d11b3b6c89ec22e3ea16dd091b5aa795cf5dd6c4
- .bodyforge-qa/bf104-offline-resilience-20261128/changes.json | 692 bytes | faf561f0a650a2fa9ec1e66db84d91526153f2ceb38367e87201607ba4cd9a3e
- .bodyforge-qa/bf104-offline-resilience-20261128/prepare.mjs | 16857 bytes | 24ecb1ae3818597f1d64c9ffc32b7f38b994aa1c50f02684c75ff8220ceb8230
- .bodyforge-qa/bf104-offline-resilience-20261128/run.mjs | 12748 bytes | 14b2cabd1811a2e033d5564226cf66a735b01cfa8a036ae8b8c2677691aa4000
- .bodyforge-qa/bf104-offline-resilience-20261128/source-live-before.json | 76224 bytes | 90ad37132a85d4000eacceea66c3cc5f88d32f3279ad32a1aca6d202809cc7a0
- .bodyforge-qa/bf104-offline-resilience-20261128/source-frozen.json | 76539 bytes | 5a3b2bd070ca9b04a264b8b02d4f3ab54fce27280fc9e0a2ef186ab3533fee07
- .bodyforge-qa/bf104-offline-resilience-20261128/source-frozen-after.json | 76539 bytes | 5a3b2bd070ca9b04a264b8b02d4f3ab54fce27280fc9e0a2ef186ab3533fee07
- .bodyforge-qa/bf104-offline-resilience-20261128/dependencies.json | 1571260 bytes | 0fdc382c30cb50bb6ab93096a4ad7c9fbbccc2d007e2e898a17fac69db58604e
- .bodyforge-qa/bf104-offline-resilience-20261128/build-after.json | 12490 bytes | 2bb303feb9e6bdc5d9b89708fe29b5e44bdecd80194b74eca15fe885fabaf3c4
- .bodyforge-qa/bf104-offline-resilience-20261128/gates.json | 3649 bytes | 041525fb2e27a91a001656a8f3d5e3bb94a7eb73a6c52f3b07c2dcc3772120fc
- .bodyforge-qa/bf104-offline-resilience-20261128/live-unit.log | 562 bytes | ae224ad64b687be01742e46a51406f57d736fe42ff74f87b3c6a5dcb409b9763
- .bodyforge-qa/bf104-offline-resilience-20261128/live-drift.json | 317 bytes | 5fe7af3863cb7665cd5c2a2b06995e6f63504a2a8cfe7b690ec92b6424045364
- .bodyforge-qa/bf104-offline-resilience-20261128/resilience-e2e.mjs.before | 26489 bytes | cf93737015a813fda3c4e1c947d9335edce9de8297055316fce855e1b7945390
- .bodyforge-qa/bf104-offline-resilience-20261128/fixture-unit.stdout.log | 563 bytes | ff1b72af6e371830bcfaaee1ca827e9cd3d9294198dddeaa22f85dc69ba25c94
- .bodyforge-qa/bf104-offline-resilience-20261128/fixture-unit.stderr.log | 0 bytes | e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855
- .bodyforge-qa/bf104-offline-resilience-20261128/resilience-red.stdout.log | 2495 bytes | 346c345d079401bdf0221864c8ad5a8ebc34f941c4e9f703abfa31fa38b4deee
- .bodyforge-qa/bf104-offline-resilience-20261128/resilience-red.stderr.log | 713 bytes | eb9d0534e3c9c0427cda36c3a401d6f917b3ce5c94ed13a841792781a2b30eca
- .bodyforge-qa/bf104-offline-resilience-20261128/resilience-green.stdout.log | 4664 bytes | 3be0c800681294e1c8757ea2250c996620262c26f114ea8aade6df1d0aa6a22e
- .bodyforge-qa/bf104-offline-resilience-20261128/resilience-green.stderr.log | 0 bytes | e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855
- .bodyforge-qa/bf104-offline-resilience-20261128/multitab.stdout.log | 4775 bytes | 4ba614e5301d5f26ff7c235c1435a9e62582298f91b005ae878c953479c4f8d2
- .bodyforge-qa/bf104-offline-resilience-20261128/multitab.stderr.log | 0 bytes | e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855
- .bodyforge-qa/bf104-offline-resilience-20261128/dedup.stdout.log | 3552 bytes | 98d8a820409fce1fe289669b2a03625629b9cde98d2050fad3f29726de52352e
- .bodyforge-qa/bf104-offline-resilience-20261128/dedup.stderr.log | 0 bytes | e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855
- .bodyforge-qa/bf104-offline-resilience-20261128/journal.stdout.log | 12943 bytes | 165e1337e346b80e5ec83acdf1d289a4c47e521cbd2444c43df11b52c5be419e
- .bodyforge-qa/bf104-offline-resilience-20261128/journal.stderr.log | 0 bytes | e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855
- .bodyforge-qa/bf104-offline-resilience-20261128/release.stdout.log | 25375 bytes | 1f8edb0eb93045de4cfb6efeedb260b391ec5fe41c5e54d4623493a55648f51b
- .bodyforge-qa/bf104-offline-resilience-20261128/release.stderr.log | 2375 bytes | e8f648caf97bea56105027e58a4d925d871be4e6e232b7db07951d222cb272d0

References: https://chromedevtools.github.io/devtools-protocol/tot/Fetch/ ; https://www.w3.org/TR/IndexedDB-3/ .

Delta: isolated reproducible failure-path fixture plus journal and full release regression. Trace: exact RED/GREEN logs and live hashes. Confidence: high in tested local scope. Revisit: current avatar integration, mandatory source-only QA gate, physical-device evidence.
