# BF-102 - Reserved recovery staging

Date: 2026-12-01
Status: IMPLEMENTED_LOCAL / VERIFIED_LOCAL_SCOPED. Activation, BF-102 and overall product release remain OPEN.
Workspace: G:/github/BODYFORGE
HEAD at intake: 3941ea8d8e2f90cd14290201d7a16056059f425a
HEAD at final observation: 64ed7f63cf9ce86428c48e3ee314b6235afa3f77
ADR: ADR_RESERVED_RECOVERY_STAGE.md
Evidence: .bodyforge-qa/bf102-reserved-recovery-stage-20261201/

## Implementation

- Explicit stage/resume/cancel API validates the exact checkpoint, origin, binding, digest and semantic history and packs bounded rows before durable mutation.
- Under the cooperating profile lock, stage requires an actual version-two sealed recovery anchor and absent target. It issues and reads back one reserved generation. Resume requires the exact existing reservation and never issues a second generation.
- Only a genuinely absent target may be created. Schema, generation-specific head at sequence zero and every packed record are created in a single IndexedDB versionchange transaction. Existing databases, even empty ones, are not upgraded, cleared or seeded.
- Independent readback requires the exact reserved revision and all decoded logical checkpoint bytes; the same reserved anchor is checked before acknowledging. Original authority metadata is retained and gameplay remains blocked. No automatic activation or production route is added.

The initial 586-file source manifest was matched. Two existing files changed, two tests were added and all other 584 prior source files retained their exact bytes. Final inventory of 588 source paths matched before and after the unit, build and browser checks. During this batch HEAD advanced independently to the descendant 64ed7f6 (126 changed files in the commit); the four exact stage files and ADR are present in that commit. No commit/push was invoked by this agent. The independently observed commit is not proof of approval or deployment. Its changes did not alter the pinned 588-file test snapshot.

| Source | Before SHA-256 | After SHA-256 | After bytes |
|---|---|---|---:|
| src/lib/profileRecoveryAnchorStore.ts | faab177ce29ebfd4b091911ebea2df3748970699c948ef2911ae0f92f2cb8614 | 7e7638be1df913b1b3f97ea65d7cfdf9107e23ff29d249f8ba4b00bbb985333c | 26909 |
| src/lib/profilePartitionStore.ts | 72aa1fb27d876d76d917da9f5ac25230ce517d98ced6c6cb057df212eede7898 | 93905ea8ff77a34504d83e71e1dcbd0635ae218d0bbbd422064f11f8607c3fd5 | 12907 |
| src/lib/profileReservedRecoveryStage.test.ts | NEW | 682a277c188ff044bd739ffcd95ba23cfb14148c696df0d22e09b3a24659f6a6 | 4286 |
| qa/reserved-recovery-stage-e2e.mjs | NEW | fc0e1d4cb7656c60c393869552abd7e69ceb89953fee54f7a53b3d85bc9f03a9 | 24776 |
| ADR_RESERVED_RECOVERY_STAGE.md | NEW | a9240c02b82d4e6876a53e251a2d4e49828c94827f9b27e1cf0bb77393570d3c | 5894 |

Rollback requires explicit selection and exact current hash checks; use only the two saved preimages and the two exact new tests. The observed HEAD advancement forbids treating a reset/revert of the whole commit as a safe rollback. Never delete or downgrade an owner's database.

## Verification

- tsc -b exit 0. Empty typecheck.log indicates no diagnostics. Permanent focused regression: 78/78 across ten files, exit 0 (four new admission tests).
- Permanent reserved-stage Chrome scenario: 84 assertions PASS; actual IndexedDB and Web Locks, disposable same-origin profile. Real protected reward paid once; parked preparation, paid history and all logical bytes preserved. Missing/old anchor denied; live target preserved; stale and tampered files denied; actual reservation transaction abort leaves seal and absent target; actual target versionchange abort retains reservation but no partially initialized database. Two concurrent resumes name one generation and reservation; one creates, one verifies existing target. Staged state is not admitted for gameplay. Same-revision logical drift, existing empty and version-one target are refused without overwrite. Lost anchor cannot authorize recreation. No forbidden legacy, worker or camera access.
- Previous actual browser regressions: protected controller 90 assertions, protected writer 123, writer fence 80, original anchor 59. All exit 0 and owned browser/server cleanup verified.
- npm.cmd test -- --maxWorkers=1 --no-file-parallelism: 185/185 files, 1748 passed, 1 skipped, 0 failed, 172.97 seconds, exit 0.
- npm.cmd run build : exit 0. Existing >500 kB chunk warning remains.
- npm.cmd run qa:bundle : exit 0. Entry 367602 bytes, gzip 113210, camera chunk 154285. Entry reduction 26.0% relative to historical baseline of 496761 bytes, not a reduction caused by this patch.
- Production regression: compiled same-origin cutover 318 assertions PASS; independent anchor presence 120 assertions PASS. Both compiled cutover manifests identical. Seven browser scenarios in this batch: 874 assertions total, not 874 independent tests. Owned browsers and servers closed.
- Independent final inventory 588 files, matching exact source-before.json hashes, no case-fold collisions/reparse points, git diff --check exit 0. Scoped credential-pattern scan of the four stage files: zero matches; not a repository-wide secret audit. No active QA process remained at final observation.

## Artifact identity

| Artifact | Files | Bytes | SHA-256 |
|---|---:|---:|---|
| Distribution canonical manifest | 95 | 36173305 | 456ae47bf988e02fa2cc7571bebf0b7882bf7e82dd7840cb54871d2629ac18e8 |
| Compiled cutover canonical manifest | 82 | 36101477 | 15fab242263c882fecde6e1fe386f3e18fdf41043df759dd36439b669f24d0e6 |
| Production entry assets/index-B-e9sr7j.js | 1 | 367602 | 18a70845d2186697789284c1ee24b38231e9475b1450dbc347a8ba677b09a976 |

Distribution matches the prior protected-controller build; the new staging API is not wired into production routes. Compiled cutover entry assets/legacy-cutover-CK6ixZc-.js. Local offline-shell worker fixture: 94 entries, 36118918 bytes, SHA-256 67390b34f53b0a81854354de69ee0e25252dedb1210f106dd2dc1884bb73c1f6.

## Limits and next step

No owner-profile restoration, activation, deletion, migration, APK, commit/push or release publication invoked. Tests use synthetic data in disposable local Chrome profiles. Actual transaction abort is not a test of physical power loss or OS termination. The two databases do not share an atomic transaction; versionchange durability remains browser-controlled. Cooperative same-origin authority is not protection against arbitrary raw storage edits, complete origin loss or old code recreating a version-one target after loss.

The staged generation cannot be used for gameplay. Explicit activation needs generation-specific authority transition, exact reserved-state validation, durable interruption/resume behavior, reconciliation of the live retirement marker and worker state, and route/UI admission. Physical device/camera acceptance and overall commercial release remain unverified. BF-102 remains OPEN.

Sources: W3C Indexed Database API 3.0 (https://www.w3.org/TR/IndexedDB-3/), upgrade transaction and abort semantics; W3C Web Locks API (https://www.w3.org/TR/web-locks/), cooperating exclusive lock coordination. These explain mechanisms, not product correctness or cross-database atomicity.

## Evidence inventory

Relative to the evidence directory above; all hashes over exact file bytes. The single empty typecheck diagnostic log is expected.


| File | Bytes | SHA-256 |
|---|---:|---|
| anchor-presence-green.log | 1097 | e83f0fcee8318a6f576bb40aafd9f73a646c8371de3c07a2163afae64e338b5e |
| anchor-regression.log | 561 | bde5197884c51edb6b93cc98f4e1d88169d75b432a90a6e43b71559a0386f529 |
| browser-status.txt | 78 | dde13efca41ec1cf5f2611f2d3288786f0f4ab0f1e48308c21bb8d80ff37b22e |
| build.log | 9432 | 5b707f7c9b4fc7c22d6bdbc82933a435561b395c504d5e6d07de8a1fe5a8b74f |
| bundle.log | 1438 | 2536b795382601a57e48bb4acafde729155e80d941dd718b5c6b94d988f0b7a7 |
| controller-regression.log | 520 | 6ab62d740accd4ebbf57bd5fa322eccba4440bc6cd469ca1f9c946397573bedb |
| cutover-green.log | 2052 | 46f60c4ee81ed4d2348d90acf558407162d3b20e544c71425348e0d1901ef060 |
| cutover-manifest.json | 10883 | 15fab242263c882fecde6e1fe386f3e18fdf41043df759dd36439b669f24d0e6 |
| dist-manifest.json | 12608 | 456ae47bf988e02fa2cc7571bebf0b7882bf7e82dd7840cb54871d2629ac18e8 |
| profilePartitionStore.ts.before | 12549 | 72aa1fb27d876d76d917da9f5ac25230ce517d98ced6c6cb057df212eede7898 |
| profileRecoveryAnchorStore.ts.before | 18178 | faab177ce29ebfd4b091911ebea2df3748970699c948ef2911ae0f92f2cb8614 |
| protected-writer-regression.log | 577 | 4ff6fc087fa0584fb14d0dd40cbc089e2fa89508556318e3a5935d2ba735f273 |
| qa-status.txt | 83 | a62392d2e6fd923fbb36b989e3ea6e17f6f5c10d542e085fd9e81644b0bac203 |
| run-production-browser.mjs | 8349 | bb60815fe14e5862cfa28f56d29c6487cee087d0a1a7297888f06ca4f91cfdd3 |
| run-stage-browser.mjs | 2424 | 82d3abe07adb512214c32cca4f82f36a0303bd62ea0393f31a2174932ae35af8 |
| source-before.json | 77669 | 4b54d7188081102ef51c0731c06c2e537edf0fe7e79a0529e79608ff967abcec |
| stage-browser.log | 522 | 9b0b8d7fd5cb08c1c2e80a738c9e612ae0fa7c607885c50db35999b0fa769aed |
| typecheck.log | 0 | e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855 |
| unit-full.log | 146986 | 81ca61660378cff44af9c4f2fae6e856c7eef31f32b9940a7e18bed77f8d1d4c |
| unit-green.log | 5294 | ada84eb057ad9ea1c6d67a5b176c3924945cb936b047f250ccecc28b1e6ad676 |
| writer-fence-regression.log | 549 | 0dcafdedf977ff87c4e944bc5c8182acd7cb0f295ae03077de381744640a7a33 |
