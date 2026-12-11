# BF-604 - contradictory cache observation

Status: LOCAL PASS on the tested snapshot; hosted CI and merge pending.
Tested base: 52eb36e266f0dfd89c9db1c7e03d8b9ca7e69aa1.

## Contract
After a valid worker ready reply, a later cache inventory explicitly missing the current version invalidates readiness and prevents retired-cache maintenance. An unavailable optional inventory is not treated as a contradiction. No automatic registration, repair, save mutation or network permission change.

## Verification (Windows / pinned dependencies)
- npm ci --prefer-offline --no-audit --no-fund: exit 0.
- RED: offlineClient.test.ts, 29 pass / 3 fail on the original production implementation.
- GREEN: offlineClient, offlineObservation, offlineCache, offlineWorker: 78 pass / 0 fail.
- Full Vitest --maxWorkers=1 --no-file-parallelism: 208 files, 2115 pass, 3 skipped, 0 fail.
- npm run build (tsc -b && vite build): exit 0.
- npm run qa:bundle: exit 0; entry 386357 bytes, gzip 118964 bytes.
- Exact production preview: HTTP 200; index SHA-256 57e5b18a4cdaf976f17e603f8377a72871687234a0201dcb010df828d7ebcf62; entry SHA-256 3eaafa757fee9c6c506a0bb3a305a158a34e9eda44eed8c2d1965f4cc5f6b508.
- qa/backup-help-e2e.mjs: 62 checks, including contradiction and explicit recovery, actual browser CacheStorage names with synthetic worker status; synthetic player bytes unchanged; no worker registration or real camera; verified owned browser cleanup.
- qa/eight-exercise-catalog-e2e.mjs: 84 checks, exact entry, 8 exercises; synthetic storage unchanged, no uncaught exceptions, verified owned browser cleanup.
- git diff --check: pass.

## Source identity
Base Git blob IDs and tested working-file SHA-256 (line endings may be normalized by Git):

- qa/backup-help-e2e.mjs | base blob a949f3e58d81e22031a2a396c16543d3cf058aa3 | 33244 bytes | tested SHA-256 7890a6a2a737f0bcea6bca3d9e6755a193f5fef78750d11453dba6ff1874b335
- src/lib/offlineClient.test.ts | base blob 09af5b7dd1d1c8bfac37be3f7cf17e09924d15d0 | 17548 bytes | tested SHA-256 70bb5d54270e1e9138e0f757b7e38d9aef90c4952ca0ca4025402c41be35b4bd
- src/lib/offlineClient.ts | base blob c69d4e445938af31904ae9884267fb0bbc8215e3 | 14836 bytes | tested SHA-256 e2a59f9de6a61b7ba94f28049f08b170cd96c0f058e1a12b0606ff74f09af718

## Limits and rollback
Synthetic evidence only: no field device, real camera inference, network distribution or full hosted release qualification. The existing Avatar3D chunk warning remains. If the regression appears, revert the scoped change as a normal Git revert; do not clear user storage. Next gate: fresh hosted CI on exact PR revision and merge-base review.
Main advanced to 161e27a7bb0423c7d5660a3f0fa71e9c6b00381d after these tests, with only finish-save QA and documentation changes. The new base requires additional QA verification before promotion.
