# BF-604 - maintenance confirmation and independent read-back

Status: scoped local verification PASS. Full Vitest run started; final result not yet observed at receipt creation. Hosted verification and merge not approved.
Base: 3197ee8ea1645ef7af5a92808a347cbac540016d.

## Contract
Require a known current-version cache and at least one other reserved version before dispatching maintenance; recheck cache inventory after registration verification. The worker remains responsible for proving ownership from content and serializing deletion. A reply with counts cannot prove completion unless a fresh cache inventory corroborates the remaining count. Missing optional inventory does not change ordinary ready observation; it blocks maintenance.

## Verified
- RED: original client, 4 new regression tests failed and 32 passed.
- GREEN: offlineClient, offlineObservation, offlineCache, offlineWorker: 82 passed, 0 failed.
- TypeScript and Vite production build: exit 0. Bundle gate: exit 0; entry 386357 bytes.
- Exact production preview HTTP 200; entry SHA-256 d26df9d928e853f11230ada90871549b9cfaac1545e1140a7758208c030a4c9d; index SHA-256 372c1d73d1461dbc3616c6d4b0fd93b08ece302d4d6776bddfe62514ea51079e.
- backup-help browser: 65 checks, including disappearance of retired fixture cache after confirmation and no worker mutation; synthetic player bytes unchanged; owned Chrome cleanup PASS.
- catalog browser: 84 checks, no real camera acquisition, synthetic storage unchanged, owned Chrome cleanup PASS.
- git diff --check: pass.

## Tested source files
- qa/backup-help-e2e.mjs | base blob 0530f6cf4d498a8b5151ea9dcef7214c795c7de8 | 34405 bytes | tested working-file SHA-256 3373552c971dfda2ea462b2ec6b672b182eac8ac3aa349a53f985db9bbc1359d
- src/lib/offlineClient.test.ts | base blob 2dedc880068ed30e15c81007468679371b3fd9ad | 19788 bytes | tested working-file SHA-256 9971ea5caf05cdd179a571306410ec76073dff5558c1b764b961755e18fba711
- src/lib/offlineClient.ts | base blob abbce49eb11883f2b3549d08e6340a8d71b025e0 | 15225 bytes | tested working-file SHA-256 ad45a159a43bc5ce997b2211618eb309e688884924ee235ab7c0b5c10d5742c5

## Limits
No real player data, real camera, or physical device tested. Existing full hosted CI on the parent failed later at synthetic-tower, not synthetic-backup-help. No claim that this patch fixes that independent blocker. Rollback: revert this scoped commit, never clear player storage.
