# BF-104 — Protected arithmetic regression integration

Date: 2026-12-07
Workspace: G:\github\BODYFORGE
Base HEAD: 5b4f2f86cf3f20ebec3dc0f90e93dac01194ca81
Scope: integrate and verify the previously prepared BF-104 QA regression and release-gate proof contract; no gameplay or persistence implementation change.

## Changed files

| Path | Bytes | Preimage SHA-256 | Postimage SHA-256 |
|---|---:|---|---|
| qa/protected-controller-e2e.mjs | 28102 | 8af73fea05beb9adebd2fc057266dfc3a933e18aacb8243952a3d09a55e949a7 | b223f11cdc08d3b97f71026360c1e3d5b339fe05e3948a4077c2e9129ed83757 |
| qa/release-gate-diagnostics.mjs | 29099 | ce95c701762e3701652477e29a2a5810072543f19e1619e404182107acc5b277 | c625967c42d831c02b8a2d55a69110c60499b3254583ba3871512bad43ee821d |
| qa/release-gate-diagnostics.test.mjs | 49596 | 9aadd2130c48a5d93a93f3855a3db046bcd9ff0ab542ec77d273369d7c969c11 | 59f7ca0f0b861edfe9209532bb475c89f5e62f9075392b212d247a9feb6e3178 |

Exact preimages retained in ignored .bodyforge-qa/bf104-protected-arithmetic-20261207-integration/preimages.
First guard attempt refused before writing because PowerShell returned an unexpected array shape; corrected guard verified all preimages and postimages before/after integration.
Synthetic scenario: wallet 1e20, 20-repetition result, unsafe arithmetic refusal, unchanged persistence bytes, retry/reopen/export, no lock leakage. Mandatory diagnostic floor 120 and four explicit proof flags.

## Verification

- Baseline full Vitest: 197/197 files; 1881 passed, 1 skipped; exit 0.
- Diagnostic unit tests: 45/45, exit 0; syntax check and ordinary git diff --check pass.
- Protected controller browser run: 141 assertions; disposable loopback browser; proof parser PASS; server and browser cleanup verified.
- TypeScript build: exit 0. Isolated Vite production build and exact public artifact verification: PASS; 97 files, 36,264,619 bytes. Root dist untouched. Existing >500 kB chunk warning remains.
- Distribution manifest SHA-256: a397a4cfa038c0b64218a1af56aee8df1fb41a380af86eaa6a9d76a3b3e3def8 (same as prior validated distribution).
- Entry assets/index-CU7yGC3k.js: 377576 bytes; SHA-256 326110cf26ad7ce9eb8b9e9308a283929d1323dbb3f915fe40e8802701f6f67e.
- Isolated preview HTTP 200; index SHA-256 4eb48bf49fae9574b6fff9dba96d8981a6fe0cfab7cd9b3ff9c47a6998ff277c.
- Finish-save production E2E: 73 assertions, 4/4 cases/launches/cleanups, exit 0; no uncaught exceptions in those cases.
- Source freeze: 621 web source/QA/public paths, manifest SHA-256 508a86e0f5a1503739c78e3ff040fa2919185f6f3bdc32e879e4a2a987d13ec4; rechecked after build and parallel regression.
- Post-patch parallel full Vitest: 196/197 files, 1880 passed, 1 failed, 1 skipped, exit 1. Unchanged src/lib/backupArchive.test.ts:27 exceeded 5000 ms on inflated gzip size-limit test. Isolated rerun 7/7 PASS, affected test 256 ms; cause of intermittent timeout not established. No timeout or source modification.
- Canonical sequential full Vitest: launched; final result recorded below when observed.

## Integration boundary

Ignored incremental.patch: 12525 bytes, SHA-256 f2c148f027a9b27dfc0b39948ae483aee2cbb5358574c3596b163e6e5449dfce; exactly 3 files; git apply --reverse --check PASS; relative to local preimages, not a standalone main patch.
build-proof.json SHA-256: a90dea61b58518c1370cbf85d284aebbf4f42a4e178d43b712120dedd86659d6.
post-unit.log SHA-256: bcfefeb6a936f6c400ecc3b1bc08013df9305923d461c258586024f24304d2d4.

GitHub main initially matched HEAD. PR #4 CI failed (screen ownership/CDP, exit 16); PR #6 CI failed (offline worker shell browser, exit 16). PR #5 old head e042174c81267fdf2f0134f91f731014ef675503 failed finish-save (exit 14); head changed during integration to 4ed58b658165224d2a4d6fdaf0127a2f795a6738, run 47805163292 in progress at last inspection. PR #5 overlaps both diagnostic files and lacks the local protected arithmetic implementation/contract. Dependency-aware reconciliation required before staging or remote merge.

No git commit/push/merge, deploy, APK build, or access to actual player saves. Existing dirty work preserved. VS Code CLI open succeeded; physical display not independently verified. Scoped QA verification only; complete current release gate, Android, device and commercial/AAA qualification remain open.

## Final sequential verification

Canonical Vitest invocation: node node_modules/vitest/vitest.mjs run --maxWorkers=1 --no-file-parallelism --pool=threads --reporter=dot.
197/197 files passed; 1881 tests passed, 1 intentionally skipped (1882 total); exit 0; 291.10 s.
post-unit-serial.log SHA-256: c4f3565348852c783eb492bc0cb15fbe0fedde4292a8b43e8179c91e89619671.
Conclusion: scoped BF-104 QA regression integration PASS; intermittent parallel timeout remains a documented reliability issue, not a proven product defect. Overall release and GitHub merge readiness PARTIAL.
