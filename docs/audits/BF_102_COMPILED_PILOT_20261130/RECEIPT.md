# BF-102 — compiled transactional pilot — receipt 2026-11-30

Status: IMPLEMENTED_LOCAL / VERIFIED_LOCAL_SYNTHETIC. Production cutover BLOCKED.
Workspace: E:/github/BODYFORGE. HEAD: 3941ea8d8e2f90cd14290201d7a16056059f425a.
Prior dirty changes preserved. No commit, push, deployment, APK, dependency installation, owner-profile import or physical-camera operation.

## Changes and decisions

- Dedicated compiled V3 pilot, fixed separate loopback origin /pilot, explicit verified-file import and open; missing/foreign/corrupt destination and legacy/worker evidence fail closed. No ordinary application entry change or automatic cutover. No automatic empty profile, reset, overwrite, merge or retry. Auxiliary archive preserved, not applied as settings.
- Exact prior raw primary retained as transactional fallback even for short histories and semantic no-op; exact backup restore. Ordinary legacy port behavior unchanged.
- Mandatory isolated compiled pilot QA in release runner; ordinary multitab gate remains mandatory.
- Initial pilot E2E failed: short-history prior primary was normalized before fallback. Fixed and reran; both subsequent actual compiled runs passed 98 checks. Initial patch attempt stopped at an unmatched anchor before writes; corrected after reading source. Failure log retained. Existing large Avatar3D bundle warning, line-ending warnings and one skipped unit test remain.

## Verified gates

| Gate | Result |
|---|---|
| Focused unit tests | 51 passed |
| Full serial Vitest | 173 suites, 1660 passed, 1 skipped, 0 failed |
| TypeScript and ordinary Vite build | PASS |
| Release evidence parser | 28 passed |
| Ordinary bundle | PASS, entry 396965 B / gzip 122263 B / camera 154276 B, 20.1% smaller than baseline |
| Actual compiled isolated pilot | 98 checks twice after repair, three origins |
| Privacy | 17 checks |
| Finish-save | 49 checks, 3 browser cases |
| Transaction candidate | 824 checks |
| Legacy transfer | 55 checks |
| Dedup recovery | 42 checks |
| Journal | 189 checks, 3 actual renderer crashes |
| Browser regression sequence | exit 0, owned browser and server cleanup complete |
| git diff --check | PASS |

Two tabs on pilot: first legitimate daily claim 135 -> 145 coins; stale second proposal conflicts, exact durable state unchanged. Independent reload and cross-origin candidate-copy restore retain originals. Old-origin synthetic wallet change cannot modify pilot DB. This proves separate-origin isolation and new transaction behavior, not authoritative global cutover or synchronization.

## Integrity

Source scope: 551 files, 39774778 B. Before/after verification manifests identical SHA256 101874420b41a28af6b12fc44442c07409ed4d8439b5cc6d67bb1e05db9e0d3e. 20 batch source paths (12 modified with verified preimages, 8 new); no common secret-pattern hits.
Ordinary dist: 85 files, 36068779 B. Canonical inventory SHA256 11707486b1a82b488c66ecd5bb3865459bf2b277fe8031f48b0eaeb74a0bc265.
Ordinary entry: dist/assets/index-_VTO1np-.js, SHA256 79a2b86b1f6079e332c8e32fe3d4d349ccadcb301f12e71eb731a129bdb4ccb9.
Final pilot: .bodyforge-qa/compiled-pilot-Am98Tu, 85 files, 36067054 B, canonical inventory SHA256 c85fb69ae5df9c035685ff0f2aacc22e142584836851a65efaaeee16fbfe65d8. Second independent build identical inventory. Every final artifact file size/hash verified. Pilot only served by owned temporary QA servers, now stopped.

Evidence directory: .bodyforge-qa/bf102-compiled-pilot-20261130. Source and artifact inventory JSON and originals retained locally. ADR_COMPILED_PILOT.md and ADR_EXACT_FALLBACK.md in this directory.

## Open gates and nonclaims

Prior ordinary localStorage multitab test reproduced stale queued writer despite Web Locks; remains FAIL until production authority protocol is changed and proven. Not rerun as an attempted repair of that unchanged path. Separate origins prevent direct cross-origin DB modification but do not retire old writers, establish freshness or merge diverging histories. Reverse recovery to legacy, auxiliary application, definitive one-authority cutover, field/physical phone and full release suite are not verified. Pilot is not deployed; no user progress copied. No claim of production readiness or overall roadmap completion.

Next: implement and test reversible single-authority handover with stale-client exclusion and exact recovery of post-cutover history, before changing ordinary routing.

Delta: compiled pilot, exact fallback, mandatory regression.
D: local code and hashed evidence; no external mutation.
Omega: verified for enumerated local synthetic gates only.
Lambda: reopen on any source or artifact drift, failed authority/rollback gate or physical acceptance failure.

## Evidence file hashes

| Name | Bytes | SHA256 |
|---|---:|---|
| batch-source.json | 4860 | ddd824c1e28d19b66cade5ae431e79dcdc4082bd9e3eee11ebfd1e562c9a3c07 |
| candidate-regression.log | 5678 | f9fcbc252a8eb356e151bf78c903a00d1682d7201addcf7e1a17174c89ae70cf |
| dedup-regression.log | 7196 | fd8e4691afcf35199049eaff96362f37dddc8d13cb953d11a9dc61a9ae745a5a |
| dev-final.stderr.log | 0 | e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855 |
| dev-final.stdout.log | 160 | 7336cde9e953cd03b7cc8836aaf6da9457f8f4b27d0acb5594abd226d810db58 |
| dist-manifest.json | 13295 | 0ca5dca55a211e2a2cba871918f438709f7e7f428134dcad3b8eb311e210f597 |
| fallback-unit-01.log | 2584 | 7904f50d20bc0f7fbd47dcd27ac3565871fd00fd3bdcff3b1f923830d4f76a51 |
| finish-save-final.log | 8516 | 5f5c2dd14f0110a07b608b14a931573c9fae98a1589c3ca7826393fb6d9efaec |
| full-unit-serial.log | 155282 | a7f657e7d63b1a1b0e847dc394f31b02df11fabfb022f112ff29864179175bc5 |
| journal-regression.log | 26314 | 8042f13bc0d02528caa96dc7041d48e46e6b43cf120ea53a8246069a5dccd745 |
| ordinary-build-01.log | 7770 | 2f410be3da1e37bd1ded39906a0b86160ea746ceee36764baa54ab10b4077c09 |
| ordinary-build-final.log | 7774 | 6955580dc357f3efbedcfdc56dc5ebf70029be5cc08e8852085ecaffd91deaa7 |
| ordinary-bundle-01.log | 1438 | 43f3d9d0e476c71c34a4856bb6f62269ddd79b82c6d878dc485589c89f12220c |
| ordinary-bundle-final.log | 1446 | a6bbc8a369d1bd7c459aaa2f09d52c4aa73f0916c4805715bbc0e7804ad0b279 |
| package.json.before | 2185 | 620edd2a6c4f7c83f9de75d6449dc2938e4e5e38cb408f5c3e42916891b0a6bb |
| parser.log | 5576 | 63efb794585ff137c469ff9a5c98a8e6fc5c4a63c6be51e6af61a1114c94c012 |
| parser-actual.log | 204 | fcd0cefec393884f4568b2267eb41ce49f3ec68a80884a9d2689115bd43acabc |
| pilot-build-01.log | 1980 | 30926d30f795f706813a07c858f13e78e65e7c29cbf472b9c94bac30dda21730 |
| pilot-e2e-01.log | 6472 | 5eccebba6e15b4c60b847727a6bc2009e613183dfa6ee06de692aa173a01aa78 |
| pilot-e2e-02.log | 3264 | 4c2babb032ad2b3e9cda7044d6b757a42d3308abe468af9bcf1a812b36edfbcf |
| pilot-e2e-final.log | 3264 | 8bdc303cba6a7b92a32c8c4a5f5f127f8a10af066ffdf4507683e31aaeeb711c |
| pilot-manifest.json | 13348 | 5279c029ae09afb4cce209167ccbc963f91d3194e6e0a5c5699cea03b7220425 |
| pilot-unit-01.log | 1892 | 8d9d2cb46f53eba947f2fb9626046e17a975f62439c61a3cfd985e0cfc7baf71 |
| preview.stderr.log | 0 | e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855 |
| preview.stdout.log | 78 | f12bdf3bc435ed318851fc3f9f25d38795e49fbb8e7136be0d6d1098cbdc1abf |
| preview02.stderr.log | 0 | e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855 |
| preview02.stdout.log | 78 | ab6106b1eb34538bf9d183b2fd80e875b26d3e3bc642df62e31eb35fce20f66b |
| preview-final.stderr.log | 0 | e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855 |
| preview-final.stdout.log | 78 | d10eee2c7163bce9800e6bff79089f40e87c163c1de00feb29940e551ed718af |
| privacy-final.log | 2592 | 4e8298965d7be79a6bf3841feb7eb77ca99b87a4c46227a227a1224e8ee333a1 |
| profilePilot.test.ts.before | 12231 | 6ca607a09d58e7e1e6047d7f6ef3d59f533620475daba7a30d2bd572d6c6da8a |
| profilePilot.ts.before | 9608 | 02026d8db1a93a2f93e05560d5f33f6b811af3b447c181901be26d6226160ad4 |
| profileSurface.ts.before | 959 | bd08b4a9ad19b10df111af625f7acba20fcb708b6895abc2f75adc0caaa1b393 |
| profileTransactionOperations.ts.before | 11225 | 75819a6507fadd2129daa3a3310990d81118b54b680d32c8dc590165006d1ab6 |
| profileTransactionSnapshot.test.ts.before | 5129 | 82a0b10561c714206c4cc082aff6d5d62857569f504df847b7614be15a7b21f2 |
| profileTransactionSnapshot.ts.before | 4638 | a3b2c95e7e98ef08c0cee0b03b222ba14744eddfc7f4ac23307996676dd91d8a |
| profileTransactionStore.ts.before | 10937 | 472387b27f9a9352632558ac4104266565aff159c6c894e1d50c08184bff589c |
| progression.ts.before | 29384 | 9bb08aaf24c3d1ccc8cc8262dbe94da0a90f879a46f21b796d7bfeaa055a57a4 |
| release-gate-diagnostics.mjs.before | 16540 | 5325e51f3d6594f971dccc335fdbb7a8b8173b59243c44ec7b0972b9f2d3d5a8 |
| release-gate-diagnostics.test.mjs.before | 23849 | 0aaadf0e99b32e3d42afb51c9c313d1b430a9f07f37414938bffeca2348296ff |
| release-gates.mjs.before | 20816 | d274c9894b0c8b5ad9f9b20d82b486804ce82f8edee93d1e0b4a66a0a7b801fb |
| source-after.json | 99162 | 101874420b41a28af6b12fc44442c07409ed4d8439b5cc6d67bb1e05db9e0d3e |
| source-before.json | 99162 | 101874420b41a28af6b12fc44442c07409ed4d8439b5cc6d67bb1e05db9e0d3e |
| StorageRecovery.tsx.before | 11742 | 65b3628b0563a620d04456c8f58878a567276a440036b61172f57be8dc00e01f |
| TransactionalAppCandidate.tsx.before | 4063 | c8b69b3ee89983ece8411ba9bbcd7a329182d33ee71e75ff0c4c434d4826da1f |
| transactional-pilot-e2e.mjs.before | 22570 | faa43598bae8ab4334a1a24f996f1a28f39e886a447377ed12f370bd1ed1cbd4 |
| transfer-regression.log | 1090 | 4b9004dea50891bbeb38a3de2a6a6c0045f516630f5e36ae45c2587faef84023 |
| typed-candidate-regression.json | 206 | d92efd32f04ddac26e110ed3cff47dd2df862a66c356d9c483dd3083bb746b43 |
| typed-dedup-regression.json | 228 | 3e1c6c33988e4abbabc97f2893ce91aa2cf4b929b23884b3a0302d65611eb5fb |
| typed-finish-save-final.json | 204 | 6423a62711b97437fcc0f158d46d43a860f335feeacc2c9723be28b6f308cde0 |
| typed-journal-regression.json | 230 | 4f13852e225fb9473311aa3b1301c86e6df5846101dcebdfb937ff643746883e |
| typed-pilot-final.json | 104 | ee797eead01d97e79c81ddb66b19bd90bb1f1d3e350f0be8db993f522f2e3433 |
| typed-transfer-regression.json | 204 | 3bd029ae5875be8510aaf8c80332e13c94998d993ce216f561f2803bb6295954 |
| types-01.log | 0 | e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855 |
| types-02.log | 0 | e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855 |
| types-fallback.log | 0 | e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855 |
