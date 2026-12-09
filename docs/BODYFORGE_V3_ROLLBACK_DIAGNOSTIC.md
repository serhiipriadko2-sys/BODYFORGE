# BF-704 - Cross-version V3 cutover and transaction diagnostic

The mandatory compiled same-origin cutover test already exercises actual
IndexedDB abort, explicit activation resume, stale writer refusal and recovery
inspection. The optional BF-704 extension repeats the key authority checks
with the exact CI-matching 6dd8a5f release distribution, on the very same
disposable origin and browser storage, then returns to the current production
build. It does not activate the cutover on any player data.

Set BODYFORGE_QA_CUTOVER_BASELINE_ROOT to the absolute authorized worktree
containing the pinned BF-704 rehearsal manifest and dist. The baseline loader
checks all 102 file lengths and digests before browser startup. The current
preview requires BODYFORGE_QA_ORIGIN, BODYFORGE_QA_EXPECT_ENTRY_SHA256 and
BODYFORGE_QA_EXPECT_INDEX_SHA256. Run node qa/legacy-cutover-e2e.mjs. Without
the baseline environment variable the established release test runs unchanged.

The optional extension checks staged, interrupted, active, paid and
missing-target states on the baseline, performs one actual purchase from that
baseline after a current-version daily reward, and reopens the current app.
It compares exact V3 snapshots, legacy primary/backup/epoch/journal/receipt,
database inventory, authority binding and reward deduplication. No fallback
to legacy gameplay is allowed in blocked states. The typed bounded-pass
receipt is diagnostic only and requires successful process exit and owned
browser/server cleanup. It does not certify live rollback, power-loss
durability, browser-engine portability or physical devices.
