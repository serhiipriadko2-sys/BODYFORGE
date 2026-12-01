# BF-102 — isolated IndexedDB writer-version barrier

Date: 2026-12-01
Status: IMPLEMENTED_LOCAL / VERIFIED_LOCAL_SCOPED. BF-102 and overall release remain OPEN.
Workspace: G:/github/BODYFORGE
HEAD observed: 3941ea8d8e2f90cd14290201d7a16056059f425a
ADR: ADR_WRITER_VERSION_FENCE.md
Evidence: .bodyforge-qa/bf102-writer-version-fence-20261201/

## Decision and scope

The observed V3 partition adapter opens its database explicitly at IndexedDB version 1. An independent recovery anchor does not by itself fence such older code. The isolated module plans an explicit version-1-to-version-2 transition against an inspected checkpoint and exact physical observation. The plan is bound to the issuing factory and runtime, and a single apply attempt compares the complete physical state inside the exclusive upgrade transaction. No wallet rows are rewritten. The transition is acknowledged only after exact readback at version 2. A missing target, stale revision, same-revision byte drift, incompatible layout, blocked connection or failed upgrade cannot be acknowledged as a verified transition. The prior version-one adapter must refuse opening a surviving version-two database.

The design relies on the documented IndexedDB versionchange transaction and VersionError contract: https://www.w3.org/TR/IndexedDB-3/ and https://developer.mozilla.org/en-US/docs/Web/API/IDBFactory/open . It is not a general protection against arbitrary same-origin code, unversioned opens, old localStorage-only clients, entire-origin loss or an attacker who can rewrite browser storage.

Only three NEW source/QA files were added. All 579 predecessor source files were independently matched against the previous lineage batch manifest before integration. No existing product source, dependency, asset, native configuration, package script or release-pipeline registration was modified by this batch.

| Source | Bytes | SHA-256 |
|---|---:|---|
| src/lib/profileWriterVersionFence.ts | 10766 | 13594fe59458b1bdbe8ac8fd99bc956da7e865d94cdc88dfe97e997dffb0908c |
| src/lib/profileWriterVersionFence.test.ts | 5003 | 13861285e71dd70e7aec35309ccb0e71ff93aa0898a2fa721638c76ebf4b900b |
| qa/writer-version-fence-e2e.mjs | 18405 | a5bab97c32e65d1aa6c2126b3e8ef30b0f0c2e374329199c2510e13dd9106b8b |
| ADR_WRITER_VERSION_FENCE.md | 4418 | c26e67da9e329d5143da5db0f624ca3ec354b40dcc68cdcc3b754081b6750b1c |

The permanent module is byte-identical to the tested candidate. Source rollback, if explicitly selected, is removal of these three new source/QA files only after checking their exact current hashes. Do not reset or clean the worktree, delete a user's database or attempt to downgrade a database version.

## Verification

- Candidate TypeScript strict typecheck: exit 0; typecheck.log is intentionally empty (no diagnostics). First scratch browser invocation failed because the fixture attempted to use the browser's existing window.fence property. The failure log is retained; the fixture was corrected to a unique QA property, without weakening product assertions. A same-length physical-byte corruption fixture replaced the original raw-envelope-specific assumption so the test works with packed rows.
- Candidate browser: 80 assertions PASS, exit 0; actual IndexedDB, disposable Chrome, local isolated Vite server, exact dependency bytes before/after.
- Permanent targeted suite: 49/49 tests across six files, exit 0 (includes six new admission tests). Syntax check on permanent QA script: exit 0.
- Permanent browser: node .bodyforge-qa/bf102-writer-version-fence-20261201/run-integrated-fence-browser.mjs permanent integrated-browser.log : exit 0, 80 assertions PASS. Uses actual src/lib module and qa/writer-version-fence-e2e.mjs, separate loopback-only Vite server, isolated synthetic Chrome profile. Exact physical rows/head preserved; stale revision and same-revision drift refused; missing target not created; delayed upgrade after a blocked request aborted; actual upgrade transaction abort restored version 1 and exact rows; one winner in concurrent upgrade; cooperative connection closed; actual historical adapter read/write refused, callback never invoked, explicit version-one open returned VersionError. Owned browser/server cleanup PASS. Source freeze 582 before/after.
- Full: npm.cmd test -- --maxWorkers=1 --no-file-parallelism: 182/182 files, 1733 passed, 1 skipped, 0 failed, 171.96 seconds, exit 0.
- npm.cmd run build : exit 0; existing >500 kB chunk warning remains.
- npm.cmd run qa:bundle : exit 0; entry 367602 bytes, gzip 113210, camera chunk 154285. Entry reduction 26.0% relative to historical 496761-byte baseline. No reduction is attributed to the isolated fence module.
- Production regression: node .bodyforge-qa/bf102-writer-version-fence-20261201/run-production-browser.mjs : exit 0. Official compiled same-origin cutover 318 assertions PASS; independent anchor presence 120 assertions PASS. Both owned Chrome profiles and servers cleaned up. Production and cutover bytes pinned; source and artifact freezes PASS.
- Final separate inventory: 582 source paths and exact hashes match source-before.json, no extra or missing paths. git diff --check exit 0. All 579 prior source hashes preserved; three new paths added. Final combined snapshot is verified locally, not committed/deployed.

## Artifact identity

| Artifact | Files | Bytes | SHA-256 of canonical manifest / entry |
|---|---:|---:|---|
| Distribution | 95 | 36173136 | a6f21a6728af82cbd1920d23b670542e092e4665cb7968ed678faa5c4001454d |
| Compiled cutover | 82 | 36101355 | 29e30b6792e4f565ac287edaf177225bb9ba4787305a7c1caca40ead66fcb324 |
| Production entry assets/index-CMXTcBQm.js | 1 | 367602 | d139dab60fb0b3015139ead9ae9600beeedcc99f8fcaa583f2caa02be2366d30 |

The distribution and cutover manifests match the predecessor's pinned manifests. The new isolated version-fence module is not connected to production gameplay. The compiled cutover test uses a local offline-shell fixture; this is not physical-phone, camera-model or full offline-training validation.

## Remaining boundaries

No actual owner wallet version transition, migration, restoration, APK build, publication, commit/push or automatic activation was performed. All database changes in the new browser scenario were confined to synthetic data in disposable owned profiles. Version 2 has no production gameplay writer or recovery coordinator in this batch. The next acceptance step is a safe version-two read/write coordinator that integrates anchor revocation before each possible cooperating mutation, reserves recovery generations, and verifies explicit activation and crash/abort recovery without silent empty state. Legacy-only stale-renderer writes remain a separate unresolved release blocker. The isolated version barrier cannot establish latest-checkpoint freshness or authorize restoring a file. Overall BF-102 remains OPEN.

## Evidence inventory

Relative to the evidence directory above; SHA-256 is over actual bytes. The one empty diagnostic log records a successful no-diagnostics typecheck; it is not an empty deliverable.


| File | Bytes | SHA-256 |
|---|---:|---|
| anchor-presence-green.log | 1097 | eb7e6ccd1fdd1c08b7cf2f0cd810fd093aa027f9f67beb13f5f708d9e41b01e9 |
| browser-status.txt | 78 | dde13efca41ec1cf5f2611f2d3288786f0f4ab0f1e48308c21bb8d80ff37b22e |
| build.log | 9332 | 44e0a1335d0ab49fa97b0cd56cbbb4ead54383e60afcf3f38c3a7e152b7ced7b |
| bundle.log | 1352 | f5179498834c7772789c14e4cf796ea76ec941dd63d41077da83b4b2157f3bc7 |
| candidate-browser.log | 625 | d8054daabb10144a9513120f25ac3f4984b3c52ef104af7e504b29b6d0a249f3 |
| candidate-browser-v3.log | 549 | 571ad859eaa5466a715f226f79316fbe9080bc2b2b48af6c6e7e3748fa1fa186 |
| cutover-green.log | 2052 | 3b6deb5066ab0d3f0b37348782d262ccbadbaa3a45c7fb2cf238f129516a50b9 |
| cutover-manifest.json | 10883 | 29e30b6792e4f565ac287edaf177225bb9ba4787305a7c1caca40ead66fcb324 |
| dependencies.json | 1446 | 15756fc81a6f1f1e618d6b8f6e93474d8e48d30db72b9aad9d55433c323e7b1b |
| dist-manifest.json | 12608 | a6f21a6728af82cbd1920d23b670542e092e4665cb7968ed678faa5c4001454d |
| integrated-browser.log | 549 | 84e9b36ddfe537d31adc48fab757698a7c106fe84ff7d767b97ec12da056094f |
| profileWriterVersionFence.ts.candidate | 10766 | 13594fe59458b1bdbe8ac8fd99bc956da7e865d94cdc88dfe97e997dffb0908c |
| qa-status.txt | 67 | f05e26bd50bd020032abbb2300ced4850dfce4eb02d806b7c8dcc4aaae05468c |
| run-fence-browser.mjs | 2284 | ff5f99b99df2921a3dc13f5c4a71a3347267375848c52e93170c5372e2694ff3 |
| run-integrated-fence-browser.mjs | 2289 | 75dbd8562b40b630d43067f13919cf58bd8b41dff45db228c4d1600f4115eed0 |
| run-production-browser.mjs | 8349 | 2fec21e6858399c362eb8829631745ade7248541fdc1c7895f55d08315171858 |
| source-before.json | 76843 | 1250e9a209173c53c7eb2f8126448f8d7a4df72e724f786c535bae045cff22c4 |
| typecheck.log | 0 | e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855 |
| unit-full.log | 146208 | 8c85c57c17a1b22d1c0ad700b57f35f97fba57d5d62c2d9de416e94543122a79 |
| unit-green.log | 3980 | ae6cdfc7a83a8dd7ba253eb4ad7c725169fde1a9b7a204bc74eb4afa43d46293 |
| versionFenceCandidate.ts | 10850 | 1a6a28e3753bb763288b51eb443f2972874fd715f51feb60c6b2e4b49ab5d773 |
| writer-version-fence-browser.mjs | 18432 | c012a999212abe37a737fedf2895df243f605bb3c9cbaf1e93d3695838c9b763 |
| writer-version-fence-browser-v2.mjs | 18412 | 9feaab62d6765f0f4a764dad0a9774bed904ae84dab3d767fe6d70a0a7224080 |
| writer-version-fence-browser-v3.mjs | 18475 | f2885ec4e48a46b883a8629372838801e7620f6737b01ae36296be7f6f696726 |
