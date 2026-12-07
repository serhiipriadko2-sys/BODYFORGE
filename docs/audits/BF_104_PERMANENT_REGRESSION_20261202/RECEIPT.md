# BF-104 permanent reward-refusal acceptance and geometry test timing — 2026-12-02

Lifecycle: IMPLEMENTED_LOCAL / FOCUSED_PASS / TYPES_PASS / FINAL_BUILD_BLOCKED_BY_CONCURRENT_QA. No full release or overall BF-104/BF-702 closure.

## Implemented
- Permanent fourth case in qa/finish-save-e2e.mjs: isolated synthetic pending-result startup, visible accessible typed arithmetic refusal, no destructive bypass, retry and real reload, byte-identical primary/fallback/journal and export of exact active IndexedDB original. Existing race, quota and conflict cases retained; quota and conflict must not be mislabeled as arithmetic. No additional camera simulation in the fourth case.
- Mandatory finish-save evidence parser now requires four distinct ordered browser launches and cleanups, four named cases, at least 64 assertions, and all five arithmetic evidence flags. Existing --race-only diagnostic option still executes one case and cannot pass the full release gate.
- Parser regression tests reject historical three-case proof and missing/false arithmetic flags. No reduction of existing gate thresholds or timeout increases.
- Lip repair test compares exact Float32Array bytes with native Buffer.equals using byte offsets and lengths. Same seven cases and geometry algorithm; stronger exact-byte assertion. No model/resource modification.

## Observations
- Reconnected to device after observed system boot at 18:08:47 local. Prior build log was empty and no dist or exit receipt existed. No result attributed to that interrupted build.
- Complete Vitest on previous exact snapshot v2: 196 files, 195 passed / 1 failed; 1876 passed, 1 failed, 1 skipped (1878 total). Failing test exceeded 5000ms in regionalFoundationLipRepair.test.ts (5054ms). Isolated original test file: 7/7 passed, measured 7276ms test execution.
- New release parser contract, RED with prior parser: 41 passed / 2 failed. Candidate and integrated parser GREEN: 43/43.
- Current focused integrated Vitest: 32/32 across three files (7 geometry, 16 economy, 9 recovery reason). Geometry test file measured 31ms, versus original 7276ms. Ratio approximately 235x in these two non-randomized local measurements, not a population benchmark or gameplay performance claim.
- Final v3 typecheck tsc -b exit 0. Frozen 613 files verified. Four new test/infrastructure postimages and original rollback copies independently verified.
- First patch assembly failed count preflight before product writes (PowerShell array handling); corrected. Original isolated test launch first refused competing QA. V3 build attempts refused active independent QA before invoking build. No timeout/threshold bypass, unrelated process termination or real-profile reads/writes. No final production build, compiled browser execution, bundle gate or full v3 regression claimed.
- Sources consulted: React useEffect cleanup https://react.dev/reference/react/useEffect ; Vite output isolation https://vite.dev/config/build-options ; W3C status message technique https://www.w3.org/WAI/WCAG21/Understanding/status-messages . Not a WCAG or production certification.
- GitHub verification remains separate. Last observed PR #4 workflow 46905761033 failed; PR #5 security branch had in-progress verification 46911805324 at read time. No commit/push/merge/deployment or protection bypass.

## Remaining acceptance
Build frozen v3 only after resource/ownership gate allows. Verify distribution and bundle. Run reward-reason-app and updated four-case finish-save against exact compiled bytes; validate parser evidence including four cleanups. Repeat full unit suite on v3. Separately verify transactional actual-browser behavior and outstanding BF-102/702 dependencies. Do not mark complete until evidence is observed.

## Evidence
- .bodyforge-qa/bf104-permanent-regression-20261202/red.log | bytes=13698 | sha256=1106a158542477a8ad24574f5fa61a6f5184b54997088652b5dbd43e736a57f7
- .bodyforge-qa/bf104-permanent-regression-20261202/green.log | bytes=8446 | sha256=142315fc633b2ea5a5ed1cb1639acace36867a7c1ae02d0837553e7a03e6425d
- .bodyforge-qa/bf104-permanent-regression-20261202/diagnostics-root.log | bytes=8436 | sha256=f79ecb96251227b9a9bd3027c007965f1cfb6919c58580293aca8cf637795783
- .bodyforge-qa/bf104-permanent-regression-20261202/focused-root.log | bytes=1130 | sha256=cea8114c3a94a9150b76c8ace9de41a5adacb821f675f7a08e3741d267623555
- .bodyforge-qa/bf104-permanent-regression-20261202/patch-final.json | bytes=840 | sha256=dfa1ced4d2303684c7f2e12ca4cadb5651f9f78b1bbf9b3d5cdce036bc255aa8
- .bodyforge-qa/bf104-reward-reason-20261202/full-unit-v2.log | bytes=122516 | sha256=26021490e7dd254f23e990441407fcdf9a683dccf8f6695e5c615b7832610acb
- .bodyforge-qa/bf104-reward-reason-20261202/full-unit-v2-status.txt | bytes=21 | sha256=301ec3f3b3511b7d2e070687b4b50d6dafeb81db68c12b6fa2f2532faf7f6871
- .bodyforge-qa/bf104-reward-reason-20261202/lip-original.log | bytes=1630 | sha256=f2b445ddd10740aa7df8c4068fddbca7f32720f3e16d12656e8ad8f31a8bc223
- .bodyforge-qa/bf104-reward-reason-20261202/source-v2.json | bytes=81109 | sha256=3be462a1274810f5c789412a80b8a6af2c6673d6a1e277e982add2f9ff9df95c
- .bodyforge-qa/bf104-reward-reason-20261202/source.json | bytes=81109 | sha256=5d3df01bd18d7d335ec200bdfa1c3aa3565c3152246778694b646a48f73470bc
- .bodyforge-qa/bf104-reward-reason-20261202/typecheck-v3.log | bytes=0 | sha256=e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855
- .bodyforge-qa/bf104-reward-reason-20261202/v3-status.txt | bytes=44 | sha256=623d49889cb938b620c02b89dec65205535ff538e47521d6595934ef06e136b0

## Product read-back
- qa/finish-save-e2e.mjs | bytes=26494 | after=4c6ac97dec6ecf8808ecc83af88335e19d34e9c78d0b2e016c3c14a3d46b925f | before=6580344c7c432e6b512d1a6792b0f45689897e486d259b8836942fd875bc1edf | rollback=.bodyforge-qa/bf104-permanent-regression-20261202/backups/finish-save-e2e.mjs
- qa/release-gate-diagnostics.mjs | bytes=27738 | after=d3e7aa2f6b3df1b48eaaff367d5970e5e1587c1d0ec8ac7205282f8570676057 | before=d7445c42d2d21f826f7a6b9745987c9bda367b93806f884b031df1bf1d54c205 | rollback=.bodyforge-qa/bf104-permanent-regression-20261202/backups/release-gate-diagnostics.mjs
- qa/release-gate-diagnostics.test.mjs | bytes=45874 | after=019e18c54f2e034ef51ad578998058b4dc5275ef7c7a5c6adacbe274fdf08582 | before=79c5e8248c4e69533ebc64941543d0a4dcf0934ac3e0fed197ec3743272b9c68 | rollback=.bodyforge-qa/bf104-permanent-regression-20261202/backups/release-gate-diagnostics.test.mjs
- src/lib/regionalFoundationLipRepair.test.ts | bytes=3357 | after=76d4c7ba0db919c70b67dde5c088025d59bc54f3b4794ba9ae81b966650acc39 | before=3d4f7a357a3d7fc4abe1e281eac1db904b86768d8d7946c9aab84e96787f1844 | rollback=.bodyforge-qa/bf104-permanent-regression-20261202/backups/regionalFoundationLipRepair.test.ts

Rollback only if current hash still matches after. Preserve independent edits.

Root HEAD: 5b4f2f86cf3f20ebec3dc0f90e93dac01194ca81
Frozen scope: 613; root hash drift: 0; inventory drift: 0
