# BF-702 - fence uncertain tower browser commands

Status: LOCAL scoped QA and build PASS. Hosted CI and integration pending.
Dependency: PR #69 b07079c278e61f65dce6de2be354898f08de35ee (typed navigation protocol reasons). Base main at test start: 161e27a7bb0423c7d5660a3f0fa71e9c6b00381d.

## Contract
Use shared terminal CDP lifecycle for all tower commands, retain only typed infrastructure error metadata and permit read-only observation after exact known navigation interruptions. Do not retry uncertain actions. Do not let a failed optional tracking probe mask the original exception. Preserve existing timeout values, reward assertions and browser cleanup gates.

## Evidence
- Historical hosted run 48354450480: synthetic-backup-help passed, synthetic-tower exit 14, timer location tower20-e2e.mjs:90:70. Underlying hosted timeout cause is not established.
- RED: exact original cmd function in a synthetic VM with controlled timer; first Runtime.evaluate timed out and second Page.enable was still sent; assertion 2 !== 1, exit 1.
- GREEN: 136 focused Node tests passed (including 6 new tower tests).
- Full standalone QA/native discovery: 401 passed, 0 failed, 0 skipped, exit 0.
- npm ci, TypeScript/Vite production build, bundle gate: exit 0; entry 386357 bytes.
- Exact production preview HTTP 200; entry SHA-256 4bac0e2a90dcf37755b867425c3740ddedd0b023a215e0c4822b0f5924c4f99d; index SHA-256 2441cc76b9656f32e86af95b1ca3d11252cac7efaa8ca736d69a97188757f1ff.
- Normal tower/ghost: 66 assertions, exit 0, owned Chrome cleanup PASS, remaining 0.
- Final-floor keyed-v2 game flow: 104 assertions, exit 0, owned Chrome cleanup PASS, remaining 0. Synthetic journal 2 rows, 1 packed, revision 6; XP 360, coins 120, workouts 2. Explicit backup import, rollback, adoption and replay verified without duplicate rewards.
- Joint PR #68 04f7099 / #69 b07079c probe: only conflict qa/pilot-cdp.test.mjs; both append-only blocks retained, auto-merged transport passed all 15 tests; comment in #68.
- git diff --check: pass.

## Tested working-file identity
- qa/release-gate-diagnostics.mjs | 46631 bytes | SHA-256 576c15568ce24d50cfc636dd72353a40cb896ab04738be7a11ea4e23e1d3e4a0
- qa/release-gates.mjs | 31919 bytes | SHA-256 647c95d544ba69156cf4c530596504924307c18a99942548c7ed312738b12194
- qa/tower20-e2e.mjs | 46499 bytes | SHA-256 0d542a3e9b65c13417e2f4fd92556dfd012df7478e9022bd4ee0a1df5d83a5f5
- qa/tower-cdp.mjs | 1325 bytes | SHA-256 85135319148a99e27b68efb9bc63db2d50ef0acefe43c696afc51f18e8aaf176
- qa/tower-cdp.test.mjs | 5301 bytes | SHA-256 1a9e6aa092d0f9b9e19554105269d79ec0382834786d6889937aebd5471807f8

## Limits and rollback
Only QA source changed relative to PR #69; application Vitest suite not rerun. No actual player data, real camera or field device used. Existing Avatar3D size warning remains. No hosted failure root-cause or AAA release claim. Revert this scoped commit if necessary; never clear owner data. Stack the review on PR #69 until dependency and final merged tree are qualified.
